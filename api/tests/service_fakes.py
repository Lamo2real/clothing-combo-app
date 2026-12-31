"""Stand-ins for what only sign-up, the account function, weather and the cookies use: Cognito, Lambda, SSM and the
S3 operations of an export. No network."""

from __future__ import annotations

import json
from typing import Any

from fakes import FakeS3, client_error
from support import ENV, A, World, event
from wardrobe_api import http
from wardrobe_api.clients import Clients

SERVICE_ENV = {
    **ENV,
    "USER_POOL_ID": "pool",
    "ACCOUNT_FUNCTION": "wardrobe-test-account",
    "APP_ORIGIN": "https://app.test.invalid",
    "CDN_KEY_PAIR_ID": "KTESTKEY",
    "CDN_PRIVATE_KEY_PARAM": "/test/cdn/private-key",
}


class ExportS3(FakeS3):
    """Adds multipart uploads and download links."""

    def __init__(self) -> None:
        super().__init__()
        self.uploads: dict[str, tuple[str, dict[int, bytes]]] = {}
        self.part_sizes: list[int] = []
        self.aborted = 0
        self.fail_parts = False
        self.links: list[dict[str, Any]] = []

    def create_multipart_upload(self, Bucket: str, Key: str, ContentType: str) -> dict[str, Any]:
        upload_id = f"upload-{len(self.uploads) + 1}"
        self.uploads[upload_id] = (Key, {})
        return {"UploadId": upload_id}

    def upload_part(self, Bucket: str, Key: str, UploadId: str, PartNumber: int, Body: bytes) -> dict[str, Any]:
        if self.fail_parts:
            raise client_error("InternalError")
        self.uploads[UploadId][1][PartNumber] = Body
        return {"ETag": f"etag-{PartNumber}"}

    def complete_multipart_upload(
        self, Bucket: str, Key: str, UploadId: str, MultipartUpload: dict[str, Any]
    ) -> dict[str, Any]:
        stored_key, parts = self.uploads.pop(UploadId)
        listed = MultipartUpload["Parts"]
        assert stored_key == Key
        assert [p["PartNumber"] for p in listed] == list(range(1, len(parts) + 1))
        assert all(p["ETag"] == f"etag-{p['PartNumber']}" for p in listed)
        self.part_sizes = [len(parts[n]) for n in sorted(parts)]
        self.objects[Key] = b"".join(parts[n] for n in sorted(parts))
        return {}

    def abort_multipart_upload(self, Bucket: str, Key: str, UploadId: str) -> dict[str, Any]:
        del self.uploads[UploadId]
        self.aborted += 1
        return {}

    def generate_presigned_url(self, operation: str, Params: dict[str, str], ExpiresIn: int) -> str:
        self.links.append({"operation": operation, **Params, "ExpiresIn": ExpiresIn})
        return f"https://{Params['Bucket']}.s3.test.invalid/{Params['Key']}?signed"


class FakeCognito:
    def __init__(self) -> None:
        self.users: dict[str, str] = {}  # username to state
        self.calls: list[tuple[str, str]] = []
        self.failing: set[str] = set()

    def _user(self, operation: str, UserPoolId: str, Username: str) -> None:
        assert UserPoolId == "pool"
        self.calls.append((operation, Username))
        if operation in self.failing:
            raise client_error("InternalErrorException")
        if Username not in self.users:
            raise client_error("UserNotFoundException")

    def admin_user_global_sign_out(self, UserPoolId: str, Username: str) -> dict[str, Any]:
        self._user("sign_out", UserPoolId, Username)
        return {}

    def admin_disable_user(self, UserPoolId: str, Username: str) -> dict[str, Any]:
        self._user("disable", UserPoolId, Username)
        self.users[Username] = "disabled"
        return {}

    def admin_delete_user(self, UserPoolId: str, Username: str) -> dict[str, Any]:
        self._user("delete", UserPoolId, Username)
        del self.users[Username]
        return {}

    def admin_get_user(self, UserPoolId: str, Username: str) -> dict[str, Any]:
        self._user("get", UserPoolId, Username)
        return {"UserAttributes": [{"Name": "email", "Value": f"{Username}@example.invalid"}]}


class FakeLambda:
    def __init__(self) -> None:
        self.jobs: list[dict[str, Any]] = []
        self.fail = False

    def invoke(self, FunctionName: str, InvocationType: str, Payload: bytes) -> dict[str, Any]:
        assert (FunctionName, InvocationType) == ("wardrobe-test-account", "Event")
        if self.fail:
            raise client_error("ServiceException")
        self.jobs.append(json.loads(Payload))
        return {"StatusCode": 202}


class FakeSSM:
    def __init__(self, pem: str = "") -> None:
        self.pem = pem
        self.reads = 0

    def get_parameter(self, Name: str, WithDecryption: bool) -> dict[str, Any]:
        assert (Name, WithDecryption) == ("/test/cdn/private-key", True)
        self.reads += 1
        return {"Parameter": {"Value": self.pem}}


class ServiceWorld(World):
    s3: ExportS3

    def __init__(self, pem: str = "") -> None:
        super().__init__()
        self.s3 = ExportS3()
        self.cognito = FakeCognito()
        self.lambda_ = FakeLambda()
        self.ssm = FakeSSM(pem)
        self.clients = Clients(
            env=SERVICE_ENV,
            now=self.now,
            table=self.table,
            s3=self.s3,
            sqs=self.sqs,
            cognito=self.cognito,
            lambda_=self.lambda_,
            ssm=self.ssm,
        )

    def signed_in(self, method: str, path: str, *, user: str = A, **claims: Any) -> dict[str, Any]:
        """A request whose token carries more than ``sub``. API Gateway passes every claim as text."""
        sent = event(method, path, user=user)
        sent["requestContext"]["authorizer"]["jwt"]["claims"].update({k: str(v) for k, v in claims.items()})
        return http.dispatch(sent, self.clients)
