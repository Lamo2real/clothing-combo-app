from __future__ import annotations

import json
from typing import Any

import pytest

from support import A, World, gid, photo, sha
from wardrobe_api import db, keys, models

DAY = "2026-12-31"


def patch(world: World, n: int, **changes: Any) -> tuple[int, Any]:
    changes.setdefault("version", int(world.item(n)["version"]))
    return world.call("PATCH", f"/v1/garments/{gid(n)}", changes)


# --- registering ------------------------------------------------------------------------------------------------------


def test_register_reserves_and_signs(world: World) -> None:
    result = world.register(1, photo("front", "f"), photo("back", "b"))
    assert result["ok"]
    assert [u["side"] for u in result["uploads"]] == ["front", "back"]
    post = result["uploads"][0]["post"]
    assert post["fields"]["key"].startswith(f"in/{A}/{gid(1)}/front/")
    assert post["expiresAt"] == "2026-12-31T10:10:00.000Z"
    assert ["content-length-range", 1, 3 * 1024 * 1024] in world.s3.posts[0]["Conditions"]
    assert {"Content-Type": "image/jpeg"} in world.s3.posts[0]["Conditions"]
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1
    assert world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos") == 2
    assert world.counter("SYSTEM", f"DAY#{DAY}", "photos") == 2
    assert world.table.item(f"USER#{A}", f"HASH#{sha('f')}") == {
        "pk": f"USER#{A}", "sk": f"HASH#{sha('f')}", "garmentId": gid(1),
    }  # fmt: skip
    stored = world.item(1)
    assert (stored["status"], stored["version"], stored["gsi1pk"]) == ("queued", 1, f"USER#{A}")
    assert stored["gsi1sk"] == f"U#{stored['updatedAt']}#{gid(1)}"


def test_the_same_id_again_creates_and_reserves_nothing(world: World) -> None:
    first = world.register(1)
    again = world.register(1)
    assert again["ok"]
    assert again["uploads"][0]["post"]["fields"]["key"] == first["uploads"][0]["post"]["fields"]["key"]
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1
    assert world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos") == 1
    other = world.register(1, photo(content="different"))
    assert (other["ok"], other["code"]) == (False, "invalid")


def test_a_photo_already_added_is_a_duplicate(world: World) -> None:
    world.register(1, photo(content="same"))
    result = world.register(2, photo(content="same"))
    assert result == {
        "id": gid(2), "ok": False, "code": "duplicate", "duplicateOf": gid(1),
        "message": "You have already added this photo.",
    }  # fmt: skip
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1


def test_bad_entries_do_not_stop_the_good_ones(world: World) -> None:
    good = {"id": gid(1), "sides": [photo()]}
    entries: list[Any] = [
        good,
        {"id": "nope", "sides": [photo(content="2")]},
        {"id": gid(3), "sides": []},
        {"id": gid(4), "sides": [photo("front", "x"), photo("front", "y")]},
        {"id": gid(5), "sides": [photo("front", "x"), photo("back", "x")]},
        {"id": gid(6), "sides": [photo(size=4 * 1024 * 1024)]},
        {"id": gid(7), "sides": [{**photo(), "contentType": "image/heic"}]},
        {"id": gid(8), "sides": [{**photo(), "sha256": "abc"}]},
        {"id": gid(9), "sides": [photo()], "given": {"slot": "shoes", "sub": "jeans"}},
        {"id": gid(10), "sides": [photo()], "userId": "user-b"},
        "text",
    ]
    results = world.ok("POST", "/v1/garments/batch", {"garments": entries})["results"]
    assert [r["ok"] for r in results] == [True] + [False] * 10
    assert {r["code"] for r in results[1:]} == {"invalid"}


@pytest.mark.parametrize("body", [{}, {"garments": []}, {"garments": [{}] * 26}, {"garments": [], "x": 1}])
def test_batch_shape(world: World, body: dict[str, Any]) -> None:
    assert world.call("POST", "/v1/garments/batch", body)[0] == 400


def test_given_details_are_kept_and_locked(world: World) -> None:
    world.register(1, given={"name": "Navy chinos", "sub": "chinos", "hex": "#1F2A44"})
    stored = world.item(1)
    assert (stored["slot"], stored["sub"], stored["hex"], stored["name"]) == (
        "bottom",
        "chinos",
        "#1f2a44",
        "Navy chinos",
    )
    assert (stored["formality"], stored["warmth"]) == (3, 2)
    assert stored["given"] == ["hex", "name", "slot", "sub"]
    tags = {"slot": "base", "sub": "t-shirt", "hex": "#000000", "formality": 2, "name": "Shirt", "pattern": "check"}
    assert models.unlocked_tags(stored, tags) == {"formality": 2, "pattern": "check"}


def test_tags_never_split_slot_and_type() -> None:
    item = {"slot": "bottom", "sub": "jeans", "given": [], "edited": []}
    assert models.unlocked_tags(item, {"slot": "shoes", "sub": "derby"}) == {"slot": "shoes", "sub": "derby"}
    assert models.unlocked_tags(item, {"slot": "shoes", "sub": "jeans"}) == {}
    assert models.unlocked_tags(item, {"slot": "shoes"}) == {}
    assert models.unlocked_tags({**item, "given": ["slot"]}, {"slot": "shoes", "sub": "derby"}) == {}


def test_wardrobe_limit(world: World) -> None:
    world.config(garmentsPerUser=1)
    assert world.register(1)["ok"]
    result = world.register(2)
    assert (result["ok"], result["code"]) == (False, "limit")
    assert "full" in result["message"]
    assert world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos") == 1  # nothing else was reserved


@pytest.mark.parametrize(
    ("values", "words"), [({"photosPerUserDay": 3}, "photos a day"), ({"photosPerDay": 3}, "for today")]
)
def test_photo_limits(world: World, values: dict[str, int], words: str) -> None:
    world.config(**values)
    assert world.register(1, photo("front", "1"), photo("back", "2"))["ok"]
    result = world.register(2, photo("front", "3"), photo("back", "4"))
    assert (result["ok"], result["code"]) == (False, "limit")
    assert words in result["message"]
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1
    assert world.register(3)["ok"]  # one still fits
    world.wait(24 * 3600)
    assert world.register(2, photo("front", "3"), photo("back", "4"))["ok"]


def test_a_limit_of_zero_allows_nothing(world: World) -> None:
    world.config(photosPerDay=0)
    assert world.register(1)["code"] == "limit"
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 0


# --- signing again and replacing ------------------------------------------------------------------------------------


def test_sign_again_costs_nothing(world: World) -> None:
    first = world.register(1, photo(content="f"))
    world.wait(3600)
    uploads = world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo(content="f")]})["uploads"]
    assert uploads[0]["post"]["fields"]["key"] == first["uploads"][0]["post"]["fields"]["key"]
    assert world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos") == 1
    assert world.item(1)["version"] == 1


def test_add_and_replace_a_side(world: World) -> None:
    world.register(1, photo(content="f"))
    world.set_status(1, "ready", problem=None)
    uploads = world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("back", "b")]})["uploads"]
    assert uploads[0]["side"] == "back"
    assert world.item(1)["status"] == "queued"
    assert world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos") == 2
    old = world.item(1)["sides"]["front"]["uploadId"]
    world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("front", "g")]})
    assert world.item(1)["sides"]["front"]["uploadId"] != old
    assert world.table.item(f"USER#{A}", f"HASH#{sha('f')}") is None
    assert world.table.item(f"USER#{A}", f"HASH#{sha('g')}") is not None
    assert world.register(2, photo(content="f"))["ok"]  # the replaced photo can be used again


def test_replacing_with_someone_elses_photo_of_mine_is_a_duplicate(world: World) -> None:
    world.register(1, photo(content="f"))
    world.register(2, photo(content="g"))
    status, body = world.call("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("back", "g")]})
    assert (status, body["error"]["code"]) == (409, "duplicate")
    assert world.call("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("back", "f")]})[0] == 400


def test_replacing_respects_the_photo_limit(world: World) -> None:
    world.config(photosPerUserDay=1)
    world.register(1)
    status, body = world.call("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("back", "b")]})
    assert (status, body["error"]["code"]) == (409, "limit")
    assert list(world.item(1)["sides"]) == ["front"]


# --- corrections ----------------------------------------------------------------------------------------------------


def test_patch_corrects_and_remembers(world: World) -> None:
    world.garment(1)
    status, body = patch(
        world, 1, sub="derby", slot="shoes", hex="#402C20", favourite=True, scale=None,
        landmarks={"front": {"neck": {"x": 0.5, "y": 0.1}}},
    )  # fmt: skip
    assert status == 200
    assert (body["sub"], body["hex"], body["favourite"], body["version"]) == ("derby", "#402c20", True, 3)
    assert body["edited"] == ["hex", "landmarks", "scale", "slot", "sub"]  # clearing a value is a correction too
    assert body["landmarks"]["front"]["neck"] == {"x": 0.5, "y": 0.1}
    assert "scale" not in body
    status, body = patch(world, 1, setId="suit-1", scale="large")
    assert (body["setId"], body["scale"]) == ("suit-1", "large")
    status, body = patch(world, 1, setId=None, unavailable=True)
    assert "setId" not in body
    assert body["unavailable"] is True
    assert "unavailable" not in body["edited"]


def test_a_stale_version_is_a_409_with_the_current_item(world: World) -> None:
    world.garment(1)
    status, body = patch(world, 1, version=1, name="Late")
    assert (status, body["error"]["code"]) == (409, "conflict")
    assert body["garment"]["version"] == 2
    assert body["garment"]["name"] == "New item"


def test_a_write_between_read_and_save_is_not_lost(world: World) -> None:
    world.garment(1)

    def pipeline_writes(operation: str) -> None:
        if operation == "update_item":
            world.table.hook = None
            db.mutate_garment(world.clients.store, A, gid(1), lambda _: {"pattern": "check"})

    world.table.hook = pipeline_writes
    status, body = patch(world, 1, version=2, name="Mine")
    assert (status, body["error"]["code"]) == (409, "conflict")
    assert (world.item(1)["name"], world.item(1)["pattern"]) == ("New item", "check")


@pytest.mark.parametrize(
    "changes",
    [
        {"name": ""},
        {"name": "x" * 81},
        {"name": "a\u0000b"},
        {"name": "\ud800"},
        {"sub": "derby"},
        {"formality": 6},
        {"formality": 2.5},
        {"warmth": True},
        {"hex": "red"},
        {"fit": None},
        {"favourite": "yes"},
        {"status": "ready"},
        {"images": {}},
        {"landmarks": {"front": {"neck": {"x": 2, "y": 0}}}},
        {},
    ],
)
def test_patch_rejects_bad_input(world: World, changes: dict[str, Any]) -> None:
    world.garment(1)
    assert patch(world, 1, **changes)[0] == 400
    assert world.item(1)["version"] == 2


def test_missing_items_are_404(world: World) -> None:
    for method, path, body in [
        ("PATCH", f"/v1/garments/{gid(1)}", {"version": 1, "name": "x"}),
        ("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo()]}),
        ("POST", f"/v1/garments/{gid(1)}/bake", None),
        ("POST", f"/v1/garments/{gid(1)}/retry", None),
        ("DELETE", f"/v1/garments/{gid(1)}", None),
    ]:
        assert world.call(method, path, body)[0] == 404, path


# --- baking ---------------------------------------------------------------------------------------------------------


def bake(world: World, n: int, hex_: str = "#AABBCC") -> tuple[dict[str, Any], dict[str, Any]]:
    offer = world.ok("POST", f"/v1/garments/{gid(n)}/bake")
    world.upload(offer["atlas"])
    world.upload(offer["thumb"])
    body = {"bakeId": offer["bakeId"], "landmarks": {"front": {"neck": {"x": 0.5, "y": 0}}}, "hex": hex_}
    return offer, body


def test_bake_makes_the_item_ready(world: World) -> None:
    world.garment(1)
    offer, body = bake(world, 1)
    assert offer["atlas"]["fields"]["key"] == f"img/{A}/{gid(1)}/atlas-{offer['bakeId']}.webp"
    assert offer["thumb"]["fields"]["Cache-Control"] == "public, max-age=31536000, immutable"
    assert world.item(1)["version"] == 2  # asking to bake changes nothing other devices can see
    garment = world.ok("POST", f"/v1/garments/{gid(1)}/baked", body)
    assert (garment["status"], garment["hex"], garment["version"]) == ("ready", "#aabbcc", 3)
    assert garment["images"]["thumb"] == f"/img/{A}/{gid(1)}/thumb-{offer['bakeId']}.webp"
    assert world.ok("POST", f"/v1/garments/{gid(1)}/baked", body) == garment  # a repeated call changes nothing

    again, next_body = bake(world, 1)
    garment = world.ok("POST", f"/v1/garments/{gid(1)}/baked", next_body)
    assert offer["atlas"]["fields"]["key"] not in world.s3.objects
    assert again["atlas"]["fields"]["key"] in world.s3.objects


def test_baked_keeps_a_corrected_colour(world: World) -> None:
    world.garment(1)
    patch(world, 1, hex="#111111")
    _, body = bake(world, 1)
    assert world.ok("POST", f"/v1/garments/{gid(1)}/baked", body)["hex"] == "#111111"


def test_baked_needs_the_latest_bake_and_both_files(world: World) -> None:
    world.garment(1)
    offer = world.ok("POST", f"/v1/garments/{gid(1)}/bake")
    body = {"bakeId": offer["bakeId"], "landmarks": {}, "hex": "#000000"}
    world.upload(offer["atlas"])
    assert world.call("POST", f"/v1/garments/{gid(1)}/baked", body)[0] == 409
    world.upload(offer["thumb"])
    world.ok("POST", f"/v1/garments/{gid(1)}/bake")
    assert world.call("POST", f"/v1/garments/{gid(1)}/baked", body)[0] == 409
    assert world.item(1)["status"] == "review"
    assert world.call("POST", f"/v1/garments/{gid(1)}/baked", {**body, "bakeId": "../x"})[0] == 400


def stored(world: World, n: int) -> list[str]:
    return sorted(k for k in world.s3.objects if k.startswith(f"img/{A}/{gid(n)}/"))


def test_bakes_are_limited_per_garment_and_day(world: World) -> None:
    world.garment(1)
    world.garment(2)
    for _ in range(30):
        world.ok("POST", f"/v1/garments/{gid(1)}/bake")
    status, body = world.call("POST", f"/v1/garments/{gid(1)}/bake")
    assert (status, body["error"]["code"]) == (409, "limit")
    assert "today" in body["error"]["message"]
    world.ok("POST", f"/v1/garments/{gid(2)}/bake")  # each garment has its own count
    world.wait(24 * 3600)
    world.ok("POST", f"/v1/garments/{gid(1)}/bake")


def test_an_unconfirmed_bake_is_cleaned_up(world: World) -> None:
    world.garment(1)
    first, _ = bake(world, 1)
    second, body = bake(world, 1)
    assert stored(world, 1) == sorted(second[n]["fields"]["key"] for n in ("atlas", "thumb"))
    world.upload(first["atlas"])  # the older link still works for a few minutes
    world.ok("POST", f"/v1/garments/{gid(1)}/baked", body)
    assert stored(world, 1) == sorted(second[n]["fields"]["key"] for n in ("atlas", "thumb"))

    bake(world, 1)  # abandoned: the confirmed pictures stay
    third = world.ok("POST", f"/v1/garments/{gid(1)}/bake")
    assert stored(world, 1) == sorted(second[n]["fields"]["key"] for n in ("atlas", "thumb"))
    assert third["bakeId"] != second["bakeId"]


def test_replacing_a_photo_drops_the_unconfirmed_bake(world: World) -> None:
    world.garment(1)
    bake(world, 1)
    world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("back", "b")]})
    assert stored(world, 1) == []


def test_a_cleanup_that_fails_does_not_stop_the_bake(world: World) -> None:
    world.garment(1)
    bake(world, 1)
    world.s3.fail_deletes = True
    _, body = bake(world, 1)
    assert world.ok("POST", f"/v1/garments/{gid(1)}/baked", body)["status"] == "ready"


def test_a_slot_alone_leaves_the_type_open(world: World) -> None:
    world.register(1, given={"slot": "shoes"})
    assert world.item(1)["given"] == ["slot"]


def test_bake_waits_for_the_pipeline(world: World) -> None:
    world.register(1)
    assert world.call("POST", f"/v1/garments/{gid(1)}/bake")[0] == 409
    world.set_status(1, "review")
    _, body = bake(world, 1)
    world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("back", "b")]})
    assert world.call("POST", f"/v1/garments/{gid(1)}/baked", body)[0] == 409


# --- retry ----------------------------------------------------------------------------------------------------------


def test_retry_sends_the_uncut_photos_again(world: World) -> None:
    result = world.register(1, photo("front", "f"), photo("back", "b"))
    sides = world.item(1)["sides"]
    sides["front"]["done"] = True
    world.set_status(1, "failed", problem="Could not read the photo.", sides=sides)
    garment = world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    assert garment["status"] == "queued"
    assert "problem" not in garment
    (message,) = world.sqs.bodies("cut-queue")
    record = json.loads(message)["Records"][0]["s3"]
    assert record["bucket"]["name"] == "media"
    assert record["object"]["key"] == result["uploads"][1]["post"]["fields"]["key"]
    assert keys.parse_upload_key(record["object"]["key"]) is not None
    assert world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos") == 3
    assert world.item(1)["retries"] == 1
    assert world.sqs.bodies("tag-queue") == []


def test_retry_of_tagging(world: World) -> None:
    world.register(1)
    sides = world.item(1)["sides"]
    sides["front"]["done"] = True
    world.set_status(1, "failed", sides=sides)
    assert world.ok("POST", f"/v1/garments/{gid(1)}/retry")["status"] == "processing"
    assert [json.loads(b) for b in world.sqs.bodies("tag-queue")] == [{"userId": A, "garmentId": gid(1)}]
    assert world.sqs.bodies("cut-queue") == []


def test_retry_limits_and_switches(world: World) -> None:
    world.register(1)
    assert world.call("POST", f"/v1/garments/{gid(1)}/retry")[0] == 409  # not failed
    world.config(retriesPerGarment=1, cutEnabled=False)
    world.set_status(1, "failed")
    status, body = world.call("POST", f"/v1/garments/{gid(1)}/retry")
    assert (status, body["error"]["code"]) == (409, "paused")
    assert world.sqs.sent == []
    world.config(retriesPerGarment=1)
    world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    world.set_status(1, "failed")
    status, body = world.call("POST", f"/v1/garments/{gid(1)}/retry")
    assert (status, body["error"]["code"]) == (409, "limit")
    assert len(world.sqs.sent) == 1


def test_retry_respects_the_daily_photo_limit(world: World) -> None:
    world.register(1)
    world.set_status(1, "failed")
    world.config(photosPerDay=1)
    assert world.call("POST", f"/v1/garments/{gid(1)}/retry")[1]["error"]["code"] == "limit"
    assert world.item(1)["status"] == "failed"
    assert world.sqs.sent == []


def test_retry_that_cannot_start_goes_back_to_failed(world: World) -> None:
    world.register(1)
    world.set_status(1, "failed")
    world.sqs.fail = True
    assert world.call("POST", f"/v1/garments/{gid(1)}/retry")[0] == 500
    assert (world.item(1)["status"], world.item(1)["problem"]) == ("failed", "It did not start. Try again.")
    used = photos_used(world)
    world.sqs.fail = False
    world.ok("POST", f"/v1/garments/{gid(1)}/retry")  # the reservation of the retry that never ran pays for this one
    assert (photos_used(world), world.item(1)["sides"]["front"]["paid"]) == (used, 1)


# --- delete ---------------------------------------------------------------------------------------------------------


def test_delete_leaves_a_tombstone_for_90_days(world: World) -> None:
    result = world.register(1, photo(content="f"))
    world.upload(result["uploads"][0]["post"])
    world.set_status(1, "review")
    _, body = bake(world, 1)
    world.ok("POST", f"/v1/garments/{gid(1)}/baked", body)
    world.register(2)
    world.upload(
        world.ok("POST", f"/v1/garments/{gid(2)}/uploads", {"sides": [photo(content="photo-2")]})["uploads"][0]["post"]
    )

    assert world.call("DELETE", f"/v1/garments/{gid(1)}") == (204, None)
    stored = world.item(1)
    assert set(stored) == {"pk", "sk", "id", "deletedAt", "updatedAt", "version", "ttl", "gsi1pk", "gsi1sk"}
    assert int(stored["ttl"]) == int(world.at.timestamp()) + 90 * 86400
    assert [k for k in world.s3.objects if gid(1) in k] == []
    assert [k for k in world.s3.objects if gid(2) in k]
    assert world.table.item(f"USER#{A}", f"HASH#{sha('f')}") is None
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1

    assert world.call("DELETE", f"/v1/garments/{gid(1)}") == (204, None)  # again, without counting twice
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1
    assert patch(world, 1, name="x")[0] == 404
    assert world.register(1, photo(content="f"))["code"] == "invalid"  # the id is spent
    assert world.register(3, photo(content="f"))["ok"]  # the photo is not


def test_a_delete_that_fails_half_way_is_finished_by_the_next(world: World) -> None:
    result = world.register(1)
    world.upload(result["uploads"][0]["post"])
    world.s3.fail_deletes = True
    assert world.call("DELETE", f"/v1/garments/{gid(1)}")[0] == 500
    world.s3.fail_deletes = False
    world.ok("DELETE", f"/v1/garments/{gid(1)}")
    assert world.s3.objects == {}


# --- photos that never arrive ---------------------------------------------------------------------------------------


def cut_done(world: World, side: str, n: int = 1) -> None:
    """The upload arrived and the cut step finished it."""
    item = world.item(n)
    entry = {k: v for k, v in item["sides"][side].items() if k not in {"paid", "previous"}}
    world.s3.objects[keys.upload_key(A, gid(n), side, entry["uploadId"])] = b"x"
    sides = {**item["sides"], side: {**entry, "done": True, "tagImage": "t", "hex": "#000000"}}
    world.set_status(n, "processing", sides=sides)


def photos_used(world: World) -> int:
    return world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos")


def retake(world: World, *sides: dict[str, Any]) -> None:
    world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": list(sides)})


def ready_with_two_sides(world: World) -> dict[str, Any]:
    world.register(1, photo("front", "f"), photo("back", "b"))
    cut_done(world, "front")
    cut_done(world, "back")
    world.set_status(1, "ready")
    sides: dict[str, Any] = world.item(1)["sides"]
    return sides


def test_removing_a_retake_goes_back_without_a_model_run(world: World) -> None:
    old = ready_with_two_sides(world)
    retake(world, photo("front", "f2"), photo("back", "b2"))
    garment = world.ok("DELETE", f"/v1/garments/{gid(1)}/uploads")
    assert garment["status"] == "ready"
    assert {n: e["uploadId"] for n, e in world.item(1)["sides"].items()} == {n: e["uploadId"] for n, e in old.items()}
    assert world.table.item(f"USER#{A}", f"HASH#{sha('f')}") is not None
    assert world.table.item(f"USER#{A}", f"HASH#{sha('f2')}") is None
    assert world.sqs.sent == []
    # The two reservations that were never used pay for the next two photos, once.
    retake(world, photo("front", "f3"), photo("back", "b3"))
    assert photos_used(world) == 4
    retake(world, photo("front", "f4"))
    cut_done(world, "front")
    retake(world, photo("front", "f5"))
    assert photos_used(world) == 5


def test_removing_half_a_retake_keeps_what_arrived(world: World) -> None:
    old = ready_with_two_sides(world)
    retake(world, photo("front", "f2"), photo("back", "b2"))
    cut_done(world, "front")
    assert world.ok("DELETE", f"/v1/garments/{gid(1)}/uploads")["status"] == "processing"
    assert world.item(1)["sides"]["back"]["uploadId"] == old["back"]["uploadId"]
    assert len(world.sqs.bodies("tag-queue")) == 1
    assert photos_used(world) == 4


def test_a_retake_that_never_arrives_can_be_retried_after_a_while(world: World) -> None:
    ready_with_two_sides(world)
    retake(world, photo("front", "f2"), photo("back", "b2"))
    cut_done(world, "front")
    assert world.call("POST", f"/v1/garments/{gid(1)}/retry")[0] == 409  # it may still be on its way
    world.wait(901)
    assert world.ok("POST", f"/v1/garments/{gid(1)}/retry")["status"] == "processing"
    assert world.item(1)["retries"] == 0
    assert photos_used(world) == 4


def test_a_first_upload_drops_the_side_that_never_arrived(world: World) -> None:
    world.register(1, photo("front", "f"), photo("back", "b"))
    cut_done(world, "front")
    world.wait(901)
    assert world.ok("POST", f"/v1/garments/{gid(1)}/retry")["status"] == "processing"
    assert list(world.item(1)["sides"]) == ["front"]
    assert len(world.sqs.bodies("tag-queue")) == 1
    retake(world, photo("back", "b"))  # the phone was only slow
    assert photos_used(world) == 2


@pytest.mark.parametrize("arrived", [(), ("back",)])
def test_without_its_front_an_item_asks_for_the_photo(world: World, arrived: tuple[str, ...]) -> None:
    world.register(1, photo("front", "f"), photo("back", "b"))
    for side in arrived:
        cut_done(world, side)
    world.wait(901)
    garment = world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    assert (garment["status"], garment["problem"]) == ("failed", models.NOT_ARRIVED)
    status, body = world.call("POST", f"/v1/garments/{gid(1)}/retry")
    assert (status, body["error"]["message"]) == (409, models.NOT_ARRIVED)
    assert world.sqs.sent == []
    retake(world, photo("front", "f2"))
    assert world.item(1)["status"] == "queued"
    assert photos_used(world) == 2  # the reservation of the lost photo paid for this one


def test_a_photo_that_arrived_and_was_not_cut_is_asked_again_for_free(world: World) -> None:
    result = world.register(1)
    world.upload(result["uploads"][0]["post"])
    world.wait(901)
    assert world.ok("POST", f"/v1/garments/{gid(1)}/retry")["status"] == "queued"
    assert len(world.sqs.bodies("cut-queue")) == 1
    assert photos_used(world) == 1
    assert world.call("POST", f"/v1/garments/{gid(1)}/retry")[0] == 409


@pytest.mark.parametrize("drop", ["delete", "replace", "cancel"])
def test_a_photo_record_of_another_item_is_left_alone(world: World, drop: str) -> None:
    """Item 1 gave up a photo, item 2 took it, and item 1 went back to it: the record stays item 2's."""
    assert world.register(1, photo(content="p"))["ok"]
    cut_done(world, "front")
    retake(world, photo(content="q"))
    assert world.register(2, photo(content="p"))["ok"]
    world.ok("DELETE", f"/v1/garments/{gid(1)}/uploads")
    if drop == "delete":
        world.ok("DELETE", f"/v1/garments/{gid(1)}")
    elif drop == "replace":
        retake(world, photo(content="r"))
    else:  # the same photo moves to the back, and that upload is cancelled once the new front is cut
        retake(world, photo("front", "r"), photo("back", "p"))
        cut_done(world, "front")
        world.ok("DELETE", f"/v1/garments/{gid(1)}/uploads")
        assert list(world.item(1)["sides"]) == ["front"]
    assert world.register(3, photo(content="p"))["duplicateOf"] == gid(2)


def test_a_picture_uploaded_after_the_delete_is_removed(world: World) -> None:
    world.garment(1)
    posts, body = bake(world, 1)
    world.ok("DELETE", f"/v1/garments/{gid(1)}")
    for name in ("atlas", "thumb"):
        world.upload(posts[name])
    assert world.call("POST", f"/v1/garments/{gid(1)}/baked", body)[0] == 404
    assert world.s3.objects == {}


@pytest.mark.parametrize("dropped", ["replaced", "given up"])
def test_a_reservation_of_an_earlier_day_does_not_pay_for_a_new_photo(world: World, dropped: str) -> None:
    world.register(1, photo("front", "f"), photo("back", "b"))
    if dropped == "given up":
        cut_done(world, "front")
    world.wait(24 * 60 * 60)
    if dropped == "given up":
        world.ok("DELETE", f"/v1/garments/{gid(1)}/uploads")
    retake(world, photo("back", "b2"))
    assert world.counter(f"USER#{A}", "USAGE#2027-01-01", "photos") == 1
