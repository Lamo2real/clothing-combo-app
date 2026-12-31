"""CloudFront signed cookies that open one user's images for 12 hours (docs/CONTRACTS.md section 4).

The policy is a custom one: it names ``{APP_ORIGIN}/img/{sub}/*`` and an end time, and is signed with the RSA key
Terraform keeps in SSM. The key is read once per warm container.
"""

from __future__ import annotations

import base64
import json
import re
from typing import TYPE_CHECKING
from weakref import WeakKeyDictionary

from . import keys
from .clients import Clients

if TYPE_CHECKING:
    from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey

LIFETIME_S = 12 * 60 * 60
NAMES = ("CloudFront-Policy", "CloudFront-Signature", "CloudFront-Key-Pair-Id", "CloudFront-Hash-Algorithm")
_ATTRIBUTES = "Path=/img; Secure; HttpOnly; SameSite=Strict"
# A "*" or "?" in the id would be a wildcard in the policy and reach other users' images.
_SUB = re.compile(r"[A-Za-z0-9-]{1,64}")
_loaded: WeakKeyDictionary[Clients, RSAPrivateKey] = WeakKeyDictionary()


def _private_key(clients: Clients) -> RSAPrivateKey:
    key = _loaded.get(clients)
    if key is None:
        from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey
        from cryptography.hazmat.primitives.serialization import load_pem_private_key

        out = clients.ssm.get_parameter(Name=clients.env["CDN_PRIVATE_KEY_PARAM"], WithDecryption=True)
        loaded = load_pem_private_key(out["Parameter"]["Value"].encode("ascii"), password=None)
        if not isinstance(loaded, RSAPrivateKey):
            raise TypeError("the signing key is not an RSA key")
        key = _loaded[clients] = loaded
    return key


def _encode(data: bytes) -> str:
    """CloudFront's URL-safe form of base64."""
    return base64.b64encode(data).decode("ascii").translate(str.maketrans("+=/", "-_~"))


def policy(origin: str, sub: str, expires: int) -> bytes:
    if not _SUB.fullmatch(sub):
        raise ValueError("unsafe user id")
    resource = f"{origin.rstrip('/')}{keys.media_path_prefix(sub)}*"
    statement = {"Resource": resource, "Condition": {"DateLessThan": {"AWS:EpochTime": expires}}}
    return json.dumps({"Statement": [statement]}, separators=(",", ":")).encode("ascii")


def signed(clients: Clients, sub: str) -> list[str]:
    """The Set-Cookie values for this user's images."""
    from cryptography.hazmat.primitives.asymmetric.padding import PKCS1v15
    from cryptography.hazmat.primitives.hashes import SHA256

    document = policy(clients.env["APP_ORIGIN"], sub, int(clients.now().timestamp()) + LIFETIME_S)
    signature = _private_key(clients).sign(document, PKCS1v15(), SHA256())
    values = (_encode(document), _encode(signature), clients.env["CDN_KEY_PAIR_ID"], "SHA256")
    return [f"{name}={value}; {_ATTRIBUTES}" for name, value in zip(NAMES, values, strict=True)]


def cleared() -> list[str]:
    return [f"{name}=; Max-Age=0; {_ATTRIBUTES}" for name in NAMES]
