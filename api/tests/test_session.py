from __future__ import annotations

import base64
import fnmatch
import json
from functools import cache
from typing import Any

import pytest
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.hashes import SHA256

from service_fakes import ServiceWorld
from support import A, B
from wardrobe_api import cookies, keys

ORIGIN = "https://app.test.invalid"


@cache
def signing_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def world_with_key() -> ServiceWorld:
    pem = signing_key().private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    return ServiceWorld(pem.decode())


def parsed(set_cookies: list[str]) -> dict[str, tuple[str, set[str]]]:
    out = {}
    for line in set_cookies:
        pair, *attributes = line.split("; ")
        name, _, value = pair.partition("=")
        out[name] = (value, set(attributes))
    return out


def decode(value: str) -> bytes:
    assert not set("+=/") & set(value)
    return base64.b64decode(value.translate(str.maketrans("-_~", "+=/")), validate=True)


def cloudfront_allows(jar: dict[str, tuple[str, set[str]]], url: str, at: float) -> bool:
    """What CloudFront checks: the signature over the policy, the end time and the resource wildcard."""
    document = decode(jar["CloudFront-Policy"][0])
    signature = decode(jar["CloudFront-Signature"][0])
    try:
        signing_key().public_key().verify(signature, document, padding.PKCS1v15(), SHA256())
    except InvalidSignature:
        return False
    statement = json.loads(document)["Statement"][0]
    return at < statement["Condition"]["DateLessThan"]["AWS:EpochTime"] and fnmatch.fnmatchcase(
        url, statement["Resource"]
    )


def start(world: ServiceWorld, user: str = A) -> dict[str, tuple[str, set[str]]]:
    out = world.raw("POST", "/v1/session/media", user=user)
    assert (out["statusCode"], out["body"]) == (204, "")
    return parsed(out["cookies"])


def test_cookies_open_this_users_images_for_twelve_hours_and_nothing_else() -> None:
    world = world_with_key()
    jar = start(world)
    now = world.now().timestamp()
    mine = f"{ORIGIN}/img/{A}/01J/thumb-1.webp"
    assert cloudfront_allows(jar, mine, now)
    assert cloudfront_allows(jar, mine, now + 12 * 3600 - 1)
    assert not cloudfront_allows(jar, mine, now + 12 * 3600)
    for other in (
        f"{ORIGIN}/img/{B}/01J/thumb-1.webp",
        f"{ORIGIN}/img/{A}-2/x.webp",
        f"{ORIGIN}/img/",
        f"{ORIGIN}/in/{A}/x",
        f"{ORIGIN}/v1/me",
        f"https://elsewhere.invalid/img/{A}/x.webp",
    ):
        assert not cloudfront_allows(jar, other, now), other


def test_the_cookie_values_and_attributes() -> None:
    world = world_with_key()
    jar = start(world)
    assert set(jar) == set(cookies.NAMES)
    assert jar["CloudFront-Key-Pair-Id"][0] == "KTESTKEY"
    assert jar["CloudFront-Hash-Algorithm"][0] == "SHA256"
    for _, attributes in jar.values():
        assert attributes == {"Path=/img", "Secure", "HttpOnly", "SameSite=Strict"}
    assert json.loads(decode(jar["CloudFront-Policy"][0])) == {
        "Statement": [
            {
                "Resource": f"{ORIGIN}/img/{A}/*",
                "Condition": {"DateLessThan": {"AWS:EpochTime": int(world.now().timestamp()) + 43200}},
            }
        ]
    }


def test_a_changed_policy_does_not_verify() -> None:
    world = world_with_key()
    jar = start(world)
    widened = cookies.policy(ORIGIN, B, int(world.now().timestamp()) + 43200)
    jar["CloudFront-Policy"] = (cookies._encode(widened), jar["CloudFront-Policy"][1])
    assert not cloudfront_allows(jar, f"{ORIGIN}/img/{B}/x.webp", world.now().timestamp())


def test_the_key_is_read_once_per_container() -> None:
    world = world_with_key()
    start(world)
    start(world, B)
    assert world.ssm.reads == 1


@pytest.mark.parametrize("sub", ["*", "a*", "a?", "a/b", "..", ""])
def test_an_id_that_could_widen_the_policy_is_never_signed(sub: str) -> None:
    with pytest.raises(ValueError, match="unsafe"):
        cookies.policy(ORIGIN, sub, 1)


def test_sign_out_clears_the_same_cookies_even_while_deleting() -> None:
    world = world_with_key()
    world.table.put_item(Item={"pk": keys.user_pk(A), "sk": keys.PROFILE_SK, "deleting": "x"})
    out = world.raw("DELETE", "/v1/session/media")
    jar = parsed(out["cookies"])
    assert out["statusCode"] == 204
    assert set(jar) == set(cookies.NAMES)
    for value, attributes in jar.values():
        assert value == ""
        assert {"Max-Age=0", "Path=/img", "Secure", "HttpOnly"} <= attributes


def test_a_deleted_accounts_token_gets_no_new_cookies() -> None:
    world = world_with_key()
    world.table.put_item(Item={"pk": keys.user_pk(A), "sk": keys.PROFILE_SK, "deleting": "x"})
    status, body = world.call("POST", "/v1/session/media")
    assert (status, body["error"]["code"]) == (403, "forbidden")
    assert world.ssm.reads == 0


def test_no_key_in_the_logs_or_the_error(capsys: pytest.CaptureFixture[str]) -> None:
    world = ServiceWorld("-----BEGIN PRIVATE KEY-----\nSECRETSECRET\n-----END PRIVATE KEY-----\n")
    answer: Any = world.call("POST", "/v1/session/media")
    assert answer[0] == 500
    logged = capsys.readouterr().out
    assert "SECRET" not in logged + json.dumps(answer[1])
