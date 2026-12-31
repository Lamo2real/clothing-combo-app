"""The one DynamoDB table: conditional writes, transactions, and the two items several functions share.

Numbers go in as ``Decimal`` and come out as ``int`` or ``float``. Every attribute name is aliased, so reserved
words (``name``, ``status``, ``ttl``) are never a problem. Every change to a garment goes through
``put_garment_action`` or ``mutate_garment`` so its version and sync position move with it.
"""

from __future__ import annotations

import random
import time
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from botocore.exceptions import ClientError

from . import keys
from .errors import busy, forbidden, not_found

Item = dict[str, Any]

_ATTEMPTS = 6


def iso(at: datetime) -> str:
    """Fixed width, so timestamps sort as text."""
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.") + f"{at.microsecond // 1000:03d}Z"


def to_db(value: Any) -> Any:
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, Mapping):
        return {k: to_db(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [to_db(v) for v in value]
    return value


def from_db(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, dict):
        return {k: from_db(v) for k, v in value.items()}
    if isinstance(value, list):
        return [from_db(v) for v in value]
    return value


def error_code(e: BaseException) -> str:
    response = getattr(e, "response", None)
    return str(response.get("Error", {}).get("Code", "")) if isinstance(response, dict) else ""


class TransactionFailed(Exception):
    """``failed`` holds the positions of the actions whose condition did not hold."""

    def __init__(self, failed: set[int]) -> None:
        super().__init__("transaction condition failed")
        self.failed = failed


def _expression_args(condition: str | None, names: Mapping[str, str], values: Mapping[str, Any]) -> dict[str, Any]:
    args: dict[str, Any] = {}
    if condition:
        args["ConditionExpression"] = condition
    # DynamoDB rejects empty maps.
    if names:
        args["ExpressionAttributeNames"] = dict(names)
    if values:
        args["ExpressionAttributeValues"] = to_db(values)
    return args


def _update_args(
    set_: Mapping[str, Any] | None,
    add: Mapping[str, int] | None,
    condition: str | None,
    names: Mapping[str, str] | None,
    values: Mapping[str, Any] | None,
) -> dict[str, Any]:
    """``set_`` maps attribute to new value; a value of None removes the attribute."""
    all_names = dict(names or {})
    all_values = dict(values or {})
    sets: list[str] = []
    removes: list[str] = []
    adds: list[str] = []
    for i, (name, value) in enumerate((set_ or {}).items()):
        all_names[f"#s{i}"] = name
        if value is None:
            removes.append(f"#s{i}")
        else:
            sets.append(f"#s{i} = :s{i}")
            all_values[f":s{i}"] = value
    for i, (name, amount) in enumerate((add or {}).items()):
        all_names[f"#a{i}"] = name
        all_values[f":a{i}"] = amount
        adds.append(f"#a{i} :a{i}")
    clauses = [
        f"{word} {', '.join(parts)}" for word, parts in (("SET", sets), ("REMOVE", removes), ("ADD", adds)) if parts
    ]
    return {"UpdateExpression": " ".join(clauses), **_expression_args(condition, all_names, all_values)}


class Store:
    def __init__(self, table: Any, now: Callable[[], datetime] = lambda: datetime.now(UTC)) -> None:
        self.table = table
        self.now = now

    # --- single items -----------------------------------------------------------------------------------------------

    def get(self, pk: str, sk: str) -> Item | None:
        found = self.table.get_item(Key={"pk": pk, "sk": sk}, ConsistentRead=True).get("Item")
        return None if found is None else dict(from_db(found))

    def put(self, item: Item, *, if_absent: bool = False) -> bool:
        """False when ``if_absent`` and the item was already there."""
        args: dict[str, Any] = {"Item": to_db(item)}
        if if_absent:
            args.update(ConditionExpression="attribute_not_exists(pk)")
        return self._conditional(lambda: self.table.put_item(**args)) is not None

    def update(
        self,
        pk: str,
        sk: str,
        set_: Mapping[str, Any] | None = None,
        *,
        add: Mapping[str, int] | None = None,
        condition: str | None = None,
        names: Mapping[str, str] | None = None,
        values: Mapping[str, Any] | None = None,
    ) -> Item | None:
        """The item after the change, or None when the condition did not hold."""
        args = _update_args(set_, add, condition, names, values)
        out = self._conditional(
            lambda: self.table.update_item(Key={"pk": pk, "sk": sk}, ReturnValues="ALL_NEW", **args)
        )
        return None if out is None else dict(from_db(out["Attributes"]))

    def delete(
        self, pk: str, sk: str, *, condition: str | None = None, names: Mapping[str, str] | None = None
    ) -> Item | None:
        """The item that was removed, or None when there was none or the condition did not hold."""
        args = _expression_args(condition, names or {}, {})
        out = self._conditional(
            lambda: self.table.delete_item(Key={"pk": pk, "sk": sk}, ReturnValues="ALL_OLD", **args)
        )
        old = (out or {}).get("Attributes")
        return None if old is None else dict(from_db(old))

    @staticmethod
    def _conditional(call: Callable[[], Any]) -> Any:
        try:
            return call()
        except ClientError as e:
            if error_code(e) == "ConditionalCheckFailedException":
                return None
            raise

    # --- many items -------------------------------------------------------------------------------------------------

    def query(
        self,
        pk: str,
        *,
        prefix: str | None = None,
        between: tuple[str, str] | None = None,
        after: str | None = None,
        index: bool = False,
        limit: int | None = None,
    ) -> list[Item]:
        """A whole partition or a range of it, following DynamoDB's pages up to ``limit``.

        ``index`` queries the sync index, where ``pk`` is gsi1pk and the range is on gsi1sk.
        """
        pk_name, sk_name = ("gsi1pk", "gsi1sk") if index else ("pk", "sk")
        names = {"#pk": pk_name}
        values: dict[str, Any] = {":pk": pk}
        condition = "#pk = :pk"
        if prefix is not None or between is not None or after is not None:
            names["#sk"] = sk_name
        if prefix is not None:
            condition += " AND begins_with(#sk, :prefix)"
            values[":prefix"] = prefix
        elif between is not None:
            condition += " AND #sk BETWEEN :low AND :high"
            values[":low"], values[":high"] = between
        elif after is not None:
            condition += " AND #sk > :after"
            values[":after"] = after
        args: dict[str, Any] = {
            "KeyConditionExpression": condition,
            "ExpressionAttributeNames": names,
            "ExpressionAttributeValues": values,
        }
        if index:
            args["IndexName"] = keys.GSI1
        else:
            args["ConsistentRead"] = True
        out: list[Item] = []
        while True:
            if limit is not None:
                args["Limit"] = limit - len(out)
            page = self.table.query(**args)
            out.extend(dict(from_db(item)) for item in page["Items"])
            start = page.get("LastEvaluatedKey")
            if not start or (limit is not None and len(out) >= limit):
                return out
            args["ExclusiveStartKey"] = start

    def batch_get(self, wanted: Sequence[tuple[str, str]]) -> list[Item]:
        out: list[Item] = []
        client = self.table.meta.client
        for start in range(0, len(wanted), 100):
            request: Any = {
                self.table.name: {
                    "Keys": [{"pk": pk, "sk": sk} for pk, sk in wanted[start : start + 100]],
                    "ConsistentRead": True,
                }
            }
            for attempt in range(_ATTEMPTS):
                page = client.batch_get_item(RequestItems=request)
                out.extend(dict(from_db(item)) for item in page["Responses"].get(self.table.name, []))
                request = page.get("UnprocessedKeys")
                if not request:
                    break
                time.sleep(0.05 * 2**attempt)
            else:
                raise busy()
        return out

    # --- transactions -----------------------------------------------------------------------------------------------

    def put_action(
        self,
        item: Item,
        *,
        condition: str | None = None,
        names: Mapping[str, str] | None = None,
        values: Mapping[str, Any] | None = None,
    ) -> Item:
        args = _expression_args(condition, names or {}, values or {})
        return {"Put": {"TableName": self.table.name, "Item": to_db(item), **args}}

    def update_action(
        self,
        pk: str,
        sk: str,
        set_: Mapping[str, Any] | None = None,
        *,
        add: Mapping[str, int] | None = None,
        condition: str | None = None,
        names: Mapping[str, str] | None = None,
        values: Mapping[str, Any] | None = None,
    ) -> Item:
        args = _update_args(set_, add, condition, names, values)
        return {"Update": {"TableName": self.table.name, "Key": {"pk": pk, "sk": sk}, **args}}

    def delete_action(self, pk: str, sk: str) -> Item:
        return {"Delete": {"TableName": self.table.name, "Key": {"pk": pk, "sk": sk}}}

    def transact(self, actions: list[Item]) -> None:
        """All or nothing. Raises ``TransactionFailed`` when a condition did not hold."""
        for attempt in range(_ATTEMPTS):
            try:
                self.table.meta.client.transact_write_items(TransactItems=actions)
                return
            except ClientError as e:
                if error_code(e) != "TransactionCanceledException":
                    raise
                reasons = [r.get("Code") for r in e.response.get("CancellationReasons", [])]
                failed = {i for i, code in enumerate(reasons) if code == "ConditionalCheckFailed"}
                if failed:
                    raise TransactionFailed(failed) from None
                # Two writers touched the same counter at once, or throttling: wait a moment and send it again.
                time.sleep(random.uniform(0, 0.05 * 2**attempt))  # noqa: S311
        raise busy()


# --- the profile ----------------------------------------------------------------------------------------------------

DEFAULT_SETTINGS: Item = {"theme": "auto", "sounds": True, "haptics": True, "occasion": "everyday", "place": None}


def get_profile(store: Store, sub: str) -> Item | None:
    return store.get(keys.user_pk(sub), keys.PROFILE_SK)


def is_deleting(store: Store, sub: str) -> bool:
    """The account function sets ``deleting`` on the profile; from then on nothing is written or re-created."""
    return bool((get_profile(store, sub) or {}).get("deleting"))


def ensure_profile(store: Store, sub: str) -> Item:
    profile = get_profile(store, sub)
    if profile is None:
        created: Item = {
            "pk": keys.user_pk(sub),
            "sk": keys.PROFILE_SK,
            "style": None,
            "onboarded": False,
            "settings": DEFAULT_SETTINGS,
            "garments": 0,
            "createdAt": iso(store.now()),
        }
        profile = created if store.put(created, if_absent=True) else get_profile(store, sub)
        if profile is None:
            raise busy()
    if profile.get("deleting"):
        raise forbidden("This account is being deleted.")
    return profile


# --- garments -------------------------------------------------------------------------------------------------------


def stamp_garment(store: Store, sub: str, item: Item) -> Item:
    """Set the fields that change with every write: updatedAt and the sync index keys."""
    updated = iso(store.now())
    return {**item, "updatedAt": updated, "gsi1pk": keys.user_pk(sub), "gsi1sk": keys.sync_sk(updated, item["id"])}


def get_garment(store: Store, sub: str, garment_id: str) -> Item | None:
    """A live garment of this user; None for a tombstone, a missing id or someone else's id."""
    item = store.get(keys.user_pk(sub), keys.garment_sk(garment_id))
    return None if item is None or item.get("deletedAt") else item


def require_garment(store: Store, sub: str, garment_id: str) -> Item:
    item = get_garment(store, sub, garment_id)
    if item is None:
        raise not_found()
    return item


def put_garment_action(store: Store, sub: str, item: Item, *, seen: int) -> Item:
    """Replace a garment inside a transaction, only if it is still at version ``seen``."""
    replaced = stamp_garment(store, sub, {**item, "version": seen + 1})
    return store.put_action(replaced, condition="#v = :seen", names={"#v": "version"}, values={":seen": seen})


def mutate_garment(store: Store, sub: str, garment_id: str, change: Callable[[Item], Item | None]) -> Item:
    """Read, decide, write if nobody else wrote in between; otherwise read again.

    ``change`` gets the current item and returns the attributes to set (None removes one), or None to leave the
    item alone. It may raise to refuse. A deleted or missing garment raises 404. The API, the cut-out step and the
    tagger all change garments through here.
    """
    for _ in range(_ATTEMPTS):
        item = require_garment(store, sub, garment_id)
        changes = change(item)
        if changes is None:
            return item
        seen = int(item["version"])
        stamped = stamp_garment(store, sub, {**changes, "id": garment_id, "version": seen + 1})
        del stamped["id"]
        updated = store.update(
            item["pk"], item["sk"], stamped, condition="#v = :seen", names={"#v": "version"}, values={":seen": seen}
        )
        if updated is not None:
            return updated
    raise busy()
