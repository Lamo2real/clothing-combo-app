"""In-memory stand-ins for DynamoDB, S3 and SQS. No network.

``FakeTable`` runs the real expressions ``wardrobe_api`` builds and is deliberately strict where DynamoDB is:
numbers come back as ``Decimal``, floats are refused, unused or missing expression names and values are errors,
a transaction cannot touch one item twice, and every attribute name except the key names must be aliased.
Anything it does not understand raises, so a new expression shape is noticed instead of silently passing.
Every operation holds one lock, as DynamoDB applies each request atomically.
"""

from __future__ import annotations

import copy
import io
import re
import threading
from collections.abc import Callable, Mapping
from decimal import Decimal
from typing import Any

from botocore.exceptions import ClientError

Item = dict[str, Any]
Key = tuple[str, str]

KEY_NAMES = ("pk", "sk", "gsi1pk", "gsi1sk")
INDEXES = {"gsi1": ("gsi1pk", "gsi1sk")}


def client_error(code: str, **extra: Any) -> ClientError:
    response: Any = {"Error": {"Code": code, "Message": code}, **extra}
    return ClientError(response, "op")


def invalid(why: str) -> ClientError:
    return client_error(f"ValidationException: {why}")


def stored(value: Any) -> Any:
    """What DynamoDB would hand back for a value that was written."""
    if value is None or isinstance(value, str | bool | bytes | Decimal):
        return value
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, dict):
        return {k: stored(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [stored(v) for v in value]
    if isinstance(value, set):
        if not value:
            raise invalid("an empty set cannot be stored")
        return {stored(v) for v in value}
    raise TypeError(f"Unsupported type {type(value).__name__}: floats must be Decimal")


# --- expressions -----------------------------------------------------------------------------------------------------

_TOKEN = re.compile(r"\s*(<>|<=|>=|[=<>(),.+-]|:[A-Za-z0-9_]+|#?[A-Za-z_][A-Za-z0-9_]*)")
_MISSING = object()
Path = list[str]


class _Expression:
    def __init__(self, text: str, names: Mapping[str, str], values: Mapping[str, Any], used: set[str]) -> None:
        self.tokens: list[str] = []
        position = 0
        while position < len(text.rstrip()):
            match = _TOKEN.match(text, position)
            if not match:
                raise invalid(f"cannot read expression at {text[position:]!r}")
            self.tokens.append(match.group(1))
            position = match.end()
        self.at = 0
        self.names = names
        self.values = values
        self.used = used

    def peek(self) -> str:
        return self.tokens[self.at] if self.at < len(self.tokens) else ""

    def take(self, expected: str | None = None) -> str:
        token = self.peek()
        if not token or (expected is not None and token.upper() != expected):
            raise invalid(f"expected {expected}, found {token!r}")
        self.at += 1
        return token

    def word(self, expected: str) -> bool:
        if self.peek().upper() != expected:
            return False
        self.at += 1
        return True

    def name(self) -> str:
        token = self.take()
        if token.startswith("#"):
            if token not in self.names:
                raise invalid(f"{token} has no name")
            self.used.add(token)
            return self.names[token]
        if token not in KEY_NAMES:
            raise invalid(f"attribute {token!r} must be written as an expression name")
        return token

    def path(self) -> Path:
        path = [self.name()]
        while self.word("."):
            path.append(self.name())
        return path

    def value(self) -> Any:
        token = self.take()
        if token not in self.values:
            raise invalid(f"{token} has no value")
        self.used.add(token)
        return stored(self.values[token])

    # --- conditions ---

    def condition(self, item: Item | None) -> bool:
        out = self._and(item)
        while self.word("OR"):
            right = self._and(item)
            out = out or right
        return out

    def _and(self, item: Item | None) -> bool:
        out = self._not(item)
        while self.word("AND"):
            right = self._not(item)
            out = out and right
        return out

    def _not(self, item: Item | None) -> bool:
        if self.word("NOT"):
            return not self._not(item)
        if self.word("("):
            out = self.condition(item)
            self.take(")")
            return out
        function = self.peek()
        if function in {"attribute_exists", "attribute_not_exists", "begins_with", "contains"}:
            self.take()
            self.take("(")
            found = _lookup(item, self.path())
            argument = None
            if function in {"begins_with", "contains"}:
                self.take(",")
                argument = self.value()
            self.take(")")
            if function == "attribute_exists":
                return found is not _MISSING
            if function == "attribute_not_exists":
                return found is _MISSING
            if found is _MISSING:
                return False
            return str(found).startswith(str(argument)) if function == "begins_with" else argument in found
        left = self._operand(item)
        if self.word("BETWEEN"):
            low = self._operand(item)
            self.take("AND")
            high = self._operand(item)
            return left is not _MISSING and low <= left <= high
        if self.word("IN"):
            self.take("(")
            options = [self._operand(item)]
            while self.word(","):
                options.append(self._operand(item))
            self.take(")")
            return left in options
        operator = self.take()
        return _compare(left, operator, self._operand(item))

    def _operand(self, item: Item | None) -> Any:
        if self.peek().startswith(":"):
            return self.value()
        if self.peek() == "size":
            self.take()
            self.take("(")
            found = _lookup(item, self.path())
            self.take(")")
            return _MISSING if found is _MISSING else Decimal(len(found))
        return _lookup(item, self.path())

    # --- updates ---

    def update(self, before: Item, after: Item) -> None:
        """Apply SET, REMOVE, ADD and DELETE. Right-hand sides see the item as it was."""
        while self.peek():
            clause = self.take().upper()
            while True:
                if clause == "SET":
                    path = self.path()
                    self.take("=")
                    value = self._term(before)
                    if self.peek() in {"+", "-"}:
                        sign = 1 if self.take() == "+" else -1
                        value = value + sign * self._term(before)
                    _assign(after, path, value)
                elif clause == "REMOVE":
                    _remove(after, self.path())
                elif clause in {"ADD", "DELETE"}:
                    path = self.path()
                    amount = self.value()
                    current = _lookup(after, path)
                    if isinstance(amount, set):
                        have = set() if current is _MISSING else current
                        result = have | amount if clause == "ADD" else have - amount
                        if result:
                            _assign(after, path, result)
                        else:
                            _remove(after, path)
                    elif clause == "ADD" and isinstance(amount, Decimal):
                        _assign(after, path, (Decimal(0) if current is _MISSING else current) + amount)
                    else:
                        raise invalid("ADD needs a number or a set")
                else:
                    raise invalid(f"unknown clause {clause}")
                if not self.word(","):
                    break

    def _term(self, item: Item) -> Any:
        if self.peek().startswith(":"):
            return self.value()
        if self.peek() == "if_not_exists":
            self.take()
            self.take("(")
            found = _lookup(item, self.path())
            self.take(",")
            fallback = self._term(item)
            self.take(")")
            return fallback if found is _MISSING else found
        if self.peek() == "list_append":
            self.take()
            self.take("(")
            first = self._term(item)
            self.take(",")
            second = self._term(item)
            self.take(")")
            return [*first, *second]
        found = _lookup(item, self.path())
        if found is _MISSING:
            raise invalid("an attribute in the update does not exist")
        return found


def _lookup(item: Item | None, path: Path) -> Any:
    current: Any = item if item is not None else _MISSING
    for part in path:
        current = current.get(part, _MISSING) if isinstance(current, dict) else _MISSING
    return current


def _assign(item: Item, path: Path, value: Any) -> None:
    target = _lookup(item, path[:-1])
    if not isinstance(target, dict):
        raise invalid("the document path does not exist")
    target[path[-1]] = copy.deepcopy(value)


def _remove(item: Item, path: Path) -> None:
    target = _lookup(item, path[:-1])
    if isinstance(target, dict):
        target.pop(path[-1], None)


def _compare(left: Any, operator: str, right: Any) -> bool:
    if left is _MISSING or right is _MISSING:
        return False
    if operator == "=":
        return bool(left == right)
    if operator == "<>":
        return bool(left != right)
    if type(left) is not type(right):
        return False
    checks: dict[str, Callable[[], bool]] = {
        "<": lambda: left < right,
        "<=": lambda: left <= right,
        ">": lambda: left > right,
        ">=": lambda: left >= right,
    }
    if operator not in checks:
        raise invalid(f"unknown operator {operator}")
    return checks[operator]()


def _check_maps(kw: Mapping[str, Any]) -> None:
    for name in ("ExpressionAttributeNames", "ExpressionAttributeValues"):
        if name in kw and not kw[name]:
            raise invalid(f"{name} must not be empty")


def _check_used(kw: Mapping[str, Any], used: set[str]) -> None:
    given = set(kw.get("ExpressionAttributeNames", {})) | set(kw.get("ExpressionAttributeValues", {}))
    if given - used:
        raise invalid(f"unused expression names or values: {sorted(given - used)}")


def _evaluator(text: str, kw: Mapping[str, Any], used: set[str]) -> _Expression:
    return _Expression(text, kw.get("ExpressionAttributeNames", {}), kw.get("ExpressionAttributeValues", {}), used)


# --- the table -------------------------------------------------------------------------------------------------------


class FakeTableClient:
    """``Table.meta.client``: transactions and batch reads."""

    def __init__(self, table: FakeTable) -> None:
        self.table = table

    def transact_write_items(self, TransactItems: list[dict[str, Any]]) -> dict[str, Any]:
        table = self.table
        table.run_hook("transact_write_items")
        with table.lock:
            if not 1 <= len(TransactItems) <= 100:
                raise invalid("a transaction holds 1 to 100 actions")
            planned: list[tuple[Key, Item | None]] = []
            reasons: list[str] = []
            for action in TransactItems:
                ((kind, body),) = action.items()
                request = {k: v for k, v in body.items() if k != "TableName"}
                if body["TableName"] != table.name:
                    raise invalid("unknown table")
                key, new, passed = table.plan(kind, request)
                planned.append((key, new))
                reasons.append("None" if passed else "ConditionalCheckFailed")
            if len({key for key, _ in planned}) != len(planned):
                raise invalid("a transaction cannot include multiple operations on one item")
            if "ConditionalCheckFailed" in reasons:
                raise client_error("TransactionCanceledException", CancellationReasons=[{"Code": r} for r in reasons])
            for key, new in planned:
                table.write(key, new)
        return {}

    def batch_get_item(self, RequestItems: dict[str, Any]) -> dict[str, Any]:
        table = self.table
        with table.lock:
            keys = [(k["pk"], k["sk"]) for k in RequestItems[table.name]["Keys"]]
            if len(keys) > 100 or len(set(keys)) != len(keys):
                raise invalid("a batch read takes up to 100 different keys")
            found = [copy.deepcopy(table.items[k]) for k in keys if k in table.items]
        return {"Responses": {table.name: found}, "UnprocessedKeys": {}}


class _Meta:
    def __init__(self, client: FakeTableClient) -> None:
        self.client = client


class FakeTable:
    name = "wardrobe-test-data"

    def __init__(self) -> None:
        self.items: dict[Key, Item] = {}
        self.lock = threading.RLock()
        self.meta = _Meta(FakeTableClient(self))
        self.page_size: int | None = None  # set to force query pagination, as DynamoDB's 1 MB pages do
        self.hook: Callable[[str], None] | None = None  # called before each operation, to line up threads

    def run_hook(self, operation: str) -> None:
        if self.hook:
            self.hook(operation)

    def item(self, pk: str, sk: str) -> Item | None:
        """For tests: the raw stored item."""
        return copy.deepcopy(self.items.get((pk, sk)))

    def write(self, key: Key, item: Item | None) -> None:
        if item is None:
            self.items.pop(key, None)
        else:
            self.items[key] = item

    def plan(self, kind: str, kw: dict[str, Any]) -> tuple[Key, Item | None, bool]:
        """(key, the item afterwards or None, whether the condition held). Changes nothing."""
        _check_maps(kw)
        if kind == "Put":
            new = stored(kw["Item"])
            if not all(isinstance(new.get(k), str) and new[k] for k in ("pk", "sk")):
                raise invalid("an item needs pk and sk")
            key = (new["pk"], new["sk"])
        else:
            key = (kw["Key"]["pk"], kw["Key"]["sk"])
        old = self.items.get(key)
        used: set[str] = set()
        passed = True
        if "ConditionExpression" in kw:
            expression = _evaluator(kw["ConditionExpression"], kw, used)
            passed = expression.condition(old)
            if expression.peek():
                raise invalid(f"unexpected {expression.peek()!r} in a condition")
        if kind == "Update":
            before = copy.deepcopy(old) if old is not None else {"pk": key[0], "sk": key[1]}
            new = copy.deepcopy(before)
            # A failed condition means DynamoDB never evaluates the update.
            if passed:
                _evaluator(kw["UpdateExpression"], kw, used).update(before, new)
                if (new.get("pk"), new.get("sk")) != key:
                    raise invalid("the key cannot be changed")
        elif kind == "Delete":
            new = None
        elif kind != "Put":
            raise invalid(f"unknown action {kind}")
        if passed:
            _check_used(kw, used)
        return key, new, passed

    def _single(self, kind: str, kw: dict[str, Any]) -> tuple[Item | None, Item | None]:
        with self.lock:
            key, new, passed = self.plan(kind, kw)
            if not passed:
                raise client_error("ConditionalCheckFailedException")
            old = copy.deepcopy(self.items.get(key))
            self.write(key, new)
            return old, copy.deepcopy(new)

    # --- boto3 Table API ---

    def get_item(self, Key: dict[str, str], ConsistentRead: bool = False) -> dict[str, Any]:
        self.run_hook("get_item")
        with self.lock:
            found = self.items.get((Key["pk"], Key["sk"]))
            return {} if found is None else {"Item": copy.deepcopy(found)}

    def put_item(self, **kw: Any) -> dict[str, Any]:
        self.run_hook("put_item")
        self._single("Put", kw)
        return {}

    def update_item(self, ReturnValues: str = "NONE", **kw: Any) -> dict[str, Any]:
        self.run_hook("update_item")
        _, new = self._single("Update", kw)
        return {"Attributes": new} if ReturnValues == "ALL_NEW" else {}

    def delete_item(self, ReturnValues: str = "NONE", **kw: Any) -> dict[str, Any]:
        self.run_hook("delete_item")
        old, _ = self._single("Delete", kw)
        return {"Attributes": old} if ReturnValues == "ALL_OLD" and old is not None else {}

    def query(self, **kw: Any) -> dict[str, Any]:
        self.run_hook("query")
        _check_maps(kw)
        allowed = {
            "KeyConditionExpression", "ExpressionAttributeNames", "ExpressionAttributeValues", "IndexName",
            "ConsistentRead", "Limit", "ExclusiveStartKey", "ScanIndexForward",
        }  # fmt: skip
        if set(kw) - allowed:
            raise invalid(f"the fake does not support {sorted(set(kw) - allowed)}")
        index = kw.get("IndexName")
        if index and kw.get("ConsistentRead"):
            raise invalid("an index cannot be read consistently")
        hash_name, range_name = INDEXES[index] if index else ("pk", "sk")
        used: set[str] = set()
        matched = []
        # Read once against nothing, so the names count as used even when no item is in the index.
        _evaluator(kw["KeyConditionExpression"], kw, used).condition(None)
        with self.lock:
            # An item is in the index only when it has both index keys.
            for item in [i for i in self.items.values() if hash_name in i and range_name in i]:
                expression = _evaluator(kw["KeyConditionExpression"], kw, used)
                if expression.condition(item):
                    matched.append(copy.deepcopy(item))
        _check_used(kw, used)

        def order(entry: Mapping[str, Any]) -> tuple[str, str, str]:
            return (entry[range_name], entry["pk"], entry["sk"])

        forward = kw.get("ScanIndexForward", True)
        matched.sort(key=order, reverse=not forward)
        if start := kw.get("ExclusiveStartKey"):
            matched = [i for i in matched if (order(i) > order(start) if forward else order(i) < order(start))]
        limit = min(kw.get("Limit") or len(matched) + 1, self.page_size or len(matched) + 1)
        page = matched[:limit]
        out: dict[str, Any] = {"Items": page, "Count": len(page)}
        if len(page) == limit:  # like DynamoDB, a full page says "there may be more" even when there is not
            out["LastEvaluatedKey"] = {name: page[-1][name] for name in {"pk", "sk", hash_name, range_name}}
        return out


# --- S3 and SQS ------------------------------------------------------------------------------------------------------


class FakeS3:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.posts: list[dict[str, Any]] = []
        self.fail_deletes = False

    def generate_presigned_post(
        self, Bucket: str, Key: str, Fields: dict[str, str], Conditions: list[Any], ExpiresIn: int
    ) -> dict[str, Any]:
        self.posts.append({"Key": Key, "Fields": Fields, "Conditions": Conditions, "ExpiresIn": ExpiresIn})
        return {"url": f"https://{Bucket}.s3.test.invalid/", "fields": {**Fields, "key": Key, "policy": "p"}}

    def put_object(self, Bucket: str, Key: str, Body: bytes = b"", **_: Any) -> dict[str, Any]:
        self.objects[Key] = Body
        return {}

    def head_object(self, Bucket: str, Key: str) -> dict[str, Any]:
        if Key not in self.objects:
            raise client_error("404")
        return {"ContentLength": len(self.objects[Key])}

    def get_object(self, Bucket: str, Key: str) -> dict[str, Any]:
        if Key not in self.objects:
            raise client_error("NoSuchKey")
        return {"Body": io.BytesIO(self.objects[Key]), "ContentLength": len(self.objects[Key])}

    def delete_object(self, Bucket: str, Key: str) -> dict[str, Any]:
        self.delete_objects(Bucket, {"Objects": [{"Key": Key}]})
        return {}

    def delete_objects(self, Bucket: str, Delete: dict[str, Any]) -> dict[str, Any]:
        if not 1 <= len(Delete["Objects"]) <= 1000:
            raise client_error("MalformedXML")
        if self.fail_deletes:
            raise client_error("InternalError")
        for entry in Delete["Objects"]:
            self.objects.pop(entry["Key"], None)
        return {}

    def list_objects_v2(
        self, Bucket: str, Prefix: str, MaxKeys: int = 1000, ContinuationToken: str | None = None
    ) -> dict[str, Any]:
        found = sorted(
            k for k in self.objects if k.startswith(Prefix) and (not ContinuationToken or k > ContinuationToken)
        )
        page = found[:MaxKeys]
        out: dict[str, Any] = {"Contents": [{"Key": k} for k in page], "IsTruncated": len(found) > len(page)}
        if out["IsTruncated"]:
            out["NextContinuationToken"] = page[-1]
        return out


class FakeSQS:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []
        self.fail = False

    def send_message(self, QueueUrl: str, MessageBody: str, **_: Any) -> dict[str, Any]:
        if self.fail:
            raise client_error("InternalError")
        self.sent.append((QueueUrl, MessageBody))
        return {"MessageId": str(len(self.sent))}

    def bodies(self, queue_url: str) -> list[str]:
        return [body for url, body in self.sent if url == queue_url]
