from __future__ import annotations

from typing import Any

import pytest

from service_fakes import ServiceWorld
from support import A
from wardrobe_api import clients as clients_mod
from wardrobe_api import keys, signup

EMAIL = "someone@example.invalid"
DAY = keys.day_sk("2026-12-31")


def sign_up(source: str = "PreSignUp_SignUp", changes: dict[str, Any] | None = None) -> dict[str, Any]:
    given = {"email": EMAIL, signup.CONSENT_ATTRIBUTE: signup.CONSENT_VERSION, **(changes or {})}
    given = {k: v for k, v in given.items() if v is not None}
    return {"triggerSource": source, "userName": A, "request": {"userAttributes": given}, "response": {}}


def confirmed(source: str = "PostConfirmation_ConfirmSignUp") -> dict[str, Any]:
    return sign_up(source, {"sub": A})


def refused(world: ServiceWorld, event: dict[str, Any]) -> str:
    with pytest.raises(signup.Refused) as e:
        signup.respond(event, world.clients)
    return str(e.value)


def used(world: ServiceWorld) -> int:
    """Places taken: confirmed accounts."""
    return world.counter(keys.SYSTEM_PK, DAY, "signups")


def tries(world: ServiceWorld) -> int:
    return world.counter(keys.SYSTEM_PK, DAY, "signupAttempts")


def confirm(world: ServiceWorld, user: str) -> None:
    signup.respond(sign_up("PostConfirmation_ConfirmSignUp", {"sub": user}), world.clients)


def test_an_accepted_sign_up_takes_no_place_until_it_is_confirmed() -> None:
    world = ServiceWorld()
    out = signup.respond(sign_up(), world.clients)
    assert out["response"] == {}
    assert (tries(world), used(world)) == (1, 0)
    assert world.table.item(keys.user_pk(A), keys.PROFILE_SK) is None  # not until the email is confirmed
    confirm(world, A)
    confirm(world, A)  # a repeated event is not counted twice
    assert used(world) == 1


def test_the_daily_cap_holds_and_opens_again_the_next_day() -> None:
    world = ServiceWorld()
    world.config(signupsPerDay=2)
    for n in range(2):
        signup.respond(sign_up(), world.clients)
        confirm(world, f"user-{n}")
    assert refused(world, sign_up()) == "SIGNUP_FULL"
    assert (tries(world), used(world)) == (2, 2)
    world.wait(24 * 60 * 60)
    signup.respond(sign_up(), world.clients)


def test_the_default_cap_is_twenty() -> None:
    world = ServiceWorld()
    for n in range(20):
        signup.respond(sign_up(), world.clients)
        confirm(world, f"user-{n}")
    assert refused(world, sign_up()) == "SIGNUP_FULL"


def test_unconfirmed_tries_have_their_own_larger_cap() -> None:
    world = ServiceWorld()
    for _ in range(30):
        signup.respond(sign_up(), world.clients)
    assert refused(world, sign_up()) == "SIGNUP_BUSY"
    assert (tries(world), used(world)) == (30, 0)
    world.config(signupAttemptsPerDay=31)
    signup.respond(sign_up(), world.clients)


def test_an_account_is_counted_even_when_the_cap_is_full() -> None:
    """A confirmation cannot be refused, so the count tells the truth."""
    world = ServiceWorld()
    world.config(signupsPerDay=1)
    confirm(world, "user-1")
    confirm(world, "user-2")
    assert used(world) == 2


@pytest.mark.parametrize("source", ["PreSignUp_SignUp", "PreSignUp_ExternalProvider"])
def test_a_refusal_is_logged_apart_from_a_failure(source: str, capsys: pytest.CaptureFixture[str]) -> None:
    world = ServiceWorld()
    refused(world, sign_up(source, {signup.CONSENT_ATTRIBUTE: None}))
    out = capsys.readouterr().out
    assert '"signup.refused"' in out
    assert '"level": "error"' not in out


@pytest.mark.parametrize("value", [None, "", "yes", "2020-01-01"])
def test_without_todays_consent_no_place_is_used(value: str | None) -> None:
    world = ServiceWorld()
    assert refused(world, sign_up(changes={signup.CONSENT_ATTRIBUTE: value})) == "SIGNUP_NO_CONSENT"
    assert used(world) == 0


@pytest.mark.parametrize("switch", [False, "true", 1])
def test_the_switch_stops_sign_up(switch: object) -> None:
    world = ServiceWorld()
    world.config(signupEnabled=switch)
    assert refused(world, sign_up()) == "SIGNUP_CLOSED"
    assert used(world) == 0


def test_outside_providers_are_refused_and_an_invitation_is_not_counted() -> None:
    world = ServiceWorld()
    assert refused(world, sign_up("PreSignUp_ExternalProvider")) == "SIGNUP_CLOSED"
    signup.respond(sign_up("PreSignUp_AdminCreateUser", {signup.CONSENT_ATTRIBUTE: None}), world.clients)
    assert used(world) == 0


@pytest.mark.parametrize("operation", ["get_item", "update_item"])
def test_any_failure_refuses_without_logging_the_address(operation: str, capsys: pytest.CaptureFixture[str]) -> None:
    world = ServiceWorld()

    def fail(called: str) -> None:
        if called == operation:
            raise RuntimeError(f"table is down for {EMAIL}")

    world.table.hook = fail
    assert refused(world, sign_up()) == "SIGNUP_ERROR"
    assert EMAIL not in capsys.readouterr().out


def test_a_missing_table_name_refuses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(clients_mod, "_default", clients_mod.Clients(env={}))
    with pytest.raises(signup.Refused, match="SIGNUP_ERROR"):
        signup.handler(sign_up())


def test_confirmation_makes_the_profile_and_keeps_the_first_consent_proof(capsys: pytest.CaptureFixture[str]) -> None:
    world = ServiceWorld()
    signup.respond(confirmed(), world.clients)
    profile = world.table.item(keys.user_pk(A), keys.PROFILE_SK)
    assert profile is not None
    proof = {"version": signup.CONSENT_VERSION, "at": "2026-12-31T10:00:00.000Z"}
    assert profile["consent"] == proof
    world.wait(60)
    signup.respond(confirmed(), world.clients)
    again = world.table.item(keys.user_pk(A), keys.PROFILE_SK)
    assert again is not None
    assert again["consent"] == proof
    assert EMAIL not in str(world.table.items)
    assert EMAIL not in capsys.readouterr().out
    assert world.ok("GET", "/v1/me")["onboarded"] is False


def test_a_forgot_password_confirmation_makes_nothing() -> None:
    world = ServiceWorld()
    signup.respond(confirmed("PostConfirmation_ConfirmForgotPassword"), world.clients)
    assert world.table.items == {}


def test_confirmation_never_fails_and_never_revives_a_deleted_account() -> None:
    world = ServiceWorld()

    def fail(_: str) -> None:
        raise RuntimeError("table is down")

    world.table.hook = fail
    assert signup.respond(confirmed(), world.clients)["response"] == {}
    world.table.hook = None
    marker = {"pk": keys.user_pk(A), "sk": keys.PROFILE_SK, "deleting": "2026-12-31T09:00:00.000Z"}
    world.table.put_item(Item=marker)
    signup.respond(confirmed(), world.clients)
    assert world.table.item(keys.user_pk(A), keys.PROFILE_SK) == marker
