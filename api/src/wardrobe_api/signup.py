"""Cognito's PreSignUp and PostConfirmation triggers for self sign-up (docs/CONTRACTS.md sections 4.3 and 4.4).

Cognito's SignUp is a public API, so the checks live here and not in the web form. PreSignUp refuses unless the
switch is on, the sign-up carries today's consent, today's places are not all taken and today's attempts have room;
any error refuses too. A place is taken only when the account is confirmed: PostConfirmation counts it, makes the
profile and keeps the consent proof. It never fails a confirmation, because the first signed-in call makes the
profile as well. The email address is never read or logged.

A refusal has to be raised: that is the only way Cognito gives the app its code, and Lambda counts it as an error.
It is logged as ``signup.refused`` at info level, and a real failure at error level, so an alarm can tell them apart.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from . import clients as clients_mod
from . import db, keys, limits
from .clients import Clients
from .config import load_config
from .log import log

CONSENT_ATTRIBUTE = "custom:consent"
# The version of the words a person agrees to. Change it together with the words on the sign-up screen.
CONSENT_VERSION = "2026-12-31"


class Refused(Exception):
    """The sign-up is refused; the message is a code the app can read in Cognito's error: SIGNUP_CLOSED,
    SIGNUP_NO_CONSENT, SIGNUP_FULL (today's places are taken), SIGNUP_BUSY (too many tries today) or SIGNUP_ERROR."""


def _attributes(event: Mapping[str, Any]) -> Mapping[str, Any]:
    return (event.get("request") or {}).get("userAttributes") or {}


def _pre_sign_up(store: db.Store, event: Mapping[str, Any]) -> None:
    source = event["triggerSource"]
    if source == "PreSignUp_AdminCreateUser":
        return  # the owner's own invitation: already behind IAM, not counted
    if source != "PreSignUp_SignUp":
        raise Refused("SIGNUP_CLOSED")  # no outside identity providers
    config = load_config(store)
    if not config.switches.signup:
        raise Refused("SIGNUP_CLOSED")
    if _attributes(event).get(CONSENT_ATTRIBUTE) != CONSENT_VERSION:
        raise Refused("SIGNUP_NO_CONSENT")
    if limits.signups_full(store, config.limits):
        raise Refused("SIGNUP_FULL")
    # Last, so a refused sign-up never uses up an attempt.
    if not limits.reserve_signup_attempt(store, config.limits):
        raise Refused("SIGNUP_BUSY")


def _post_confirmation(store: db.Store, event: Mapping[str, Any]) -> None:
    attributes = _attributes(event)
    sub = str(attributes.get("sub") or "")
    if not sub:
        return
    db.ensure_profile(store, sub)
    changes: db.Item = {"confirmedAt": db.iso(store.now())}
    if version := attributes.get(CONSENT_ATTRIBUTE):
        changes["consent"] = {"version": str(version), "at": changes["confirmedAt"]}
    confirm = store.update_action(
        keys.user_pk(sub),
        keys.PROFILE_SK,
        changes,
        condition="attribute_exists(pk) AND attribute_not_exists(#c)",
        names={"#c": "confirmedAt"},
    )
    try:
        store.transact([confirm, limits.signup_count_action(store)])
    except db.TransactionFailed:
        return  # a repeated event: counted already, and the first proof and its date stay


def respond(event: dict[str, Any], clients: Clients) -> dict[str, Any]:
    source = str(event.get("triggerSource") or "")
    if source.startswith("PreSignUp_"):
        try:
            _pre_sign_up(clients.store, event)
        except Refused as e:
            log("info", "signup.refused", reason=str(e))
            raise
        except Exception as e:
            log("error", "signup.pre_failed", error=type(e).__name__)
            raise Refused("SIGNUP_ERROR") from None
    elif source == "PostConfirmation_ConfirmSignUp":  # not the forgot-password confirmation
        try:
            _post_confirmation(clients.store, event)
        except Exception as e:
            log("error", "signup.post_failed", error=type(e).__name__)
    return event


def handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    return respond(event, clients_mod.default())
