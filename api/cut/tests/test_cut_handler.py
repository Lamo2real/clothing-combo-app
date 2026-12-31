"""The cut function end to end on the API's in-memory AWS: register through the API, upload, deliver events."""

from __future__ import annotations

import io
import json
from typing import Any
from urllib.parse import quote_plus

import pytest
from PIL import Image

import drawn
from support import A, World, gid, photo
from wardrobe_api import db, keys
from wardrobe_cut import cutout, handler, segment
from wardrobe_cut import photo as photos


class Counting(segment.ClassicalSegmenter):
    def __init__(self) -> None:
        self.calls = 0
        self.fail: list[Exception] = []
        self.during: Any = None

    def mask(self, image: Image.Image) -> Any:
        self.calls += 1
        if self.during:
            action, self.during = self.during, None
            action()
        if self.fail:
            raise self.fail.pop(0)
        return super().mask(image)


class Cutting:
    def __init__(self) -> None:
        self.world = World()
        self.model = Counting()

    def register(self, n: int = 1, *sides: str, body: bytes | None = None, **kw: Any) -> list[str]:
        """Register through the API and upload a drawn photo per side. Returns the upload keys."""
        names = sides or ("front",)
        result = self.world.register(n, *[photo(s, f"{n}-{s}") for s in names], **kw)
        assert result["ok"], result
        for upload in result["uploads"]:
            colour = drawn.NAVY if upload["side"] == "front" else (95, 34, 44)
            self.world.upload(upload["post"], drawn.jpeg(colour) if body is None else body)
        return [u["post"]["fields"]["key"] for u in result["uploads"]]

    def deliver(self, *upload_keys: str, receive: int = 1) -> list[str]:
        records = [{"s3": {"object": {"key": quote_plus(k, safe="/")}}} for k in upload_keys]
        return self.send(json.dumps({"Records": records}), receive)

    def send(self, body: str, receive: int = 1) -> list[str]:
        record = {"messageId": "m1", "body": body, "attributes": {"ApproximateReceiveCount": str(receive)}}
        out = handler.run({"Records": [record]}, self.world.clients, lambda: self.model)
        return [f["itemIdentifier"] for f in out["batchItemFailures"]]

    def item(self, n: int = 1) -> dict[str, Any]:
        return self.world.item(n)

    def tags(self) -> list[dict[str, str]]:
        return [json.loads(b) for b in self.world.sqs.bodies("tag-queue")]

    def outputs(self) -> list[str]:
        return sorted(k for k in self.world.s3.objects if k.startswith(keys.media_path_prefix(A)[1:]))


@pytest.fixture
def step() -> Cutting:
    return Cutting()


def test_one_photo_is_cut_and_passed_on(step: Cutting) -> None:
    [key] = step.register()
    assert step.deliver(key) == []
    item = step.item()
    entry = item["sides"]["front"]
    assert (item["status"], entry["done"]) == ("processing", True)
    assert not {"claim", "tries"} & entry.keys()
    cut = Image.open(io.BytesIO(step.world.s3.objects[item["images"]["front"]]))
    assert cut.mode == "RGBA"
    assert entry["tagImage"] in step.world.s3.objects
    assert len(entry["phash"]) == 16
    assert item["hex"] == entry["hex"] != "#75787c"
    assert step.tags() == [{"userId": A, "garmentId": gid(1)}]
    seen = step.world.ok("GET", "/v1/garments")["garments"][0]
    assert seen["images"] == {"front": f"/{item['images']['front']}"}


def test_the_tagger_waits_for_every_side_in_any_order(step: Cutting) -> None:
    front, back = step.register(1, "front", "back")
    step.deliver(back)
    assert (step.tags(), step.item()["status"], step.item()["hex"]) == ([], "processing", "#75787c")
    step.deliver(front)
    assert len(step.tags()) == 1
    item = step.item()
    assert item["hex"] == item["sides"]["front"]["hex"] != item["sides"]["back"]["hex"]
    assert sorted(item["images"]) == ["back", "front"]


def test_a_back_only_item_takes_its_colour(step: Cutting) -> None:
    [key] = step.register(1, "back")
    step.deliver(key)
    assert step.item()["hex"] != "#75787c"


def test_a_duplicate_event_is_not_paid_for_again(step: Cutting) -> None:
    [key] = step.register()
    step.deliver(key)
    before = step.item()
    assert step.deliver(key) == []
    assert (step.model.calls, step.item()) == (1, before)
    step.world.set_status(1, "review")
    step.deliver(key)
    assert len(step.tags()) == 2, "asked again only while the item still waited for tags"


def test_a_duplicate_during_the_work_is_left_to_the_first_worker(step: Cutting) -> None:
    [key] = step.register()
    step.model.during = lambda: step.deliver(key)
    step.deliver(key)
    assert (step.model.calls, len(step.tags())) == (1, 1)


def test_the_colour_the_user_chose_stays(step: Cutting) -> None:
    [key] = step.register(given={"hex": "#ff0000"})
    step.deliver(key)
    assert step.item()["hex"] == "#ff0000"


def test_an_event_for_a_replaced_photo_is_ignored(step: Cutting) -> None:
    [old] = step.register()
    step.world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo(content="new")]})
    before = step.item()
    assert step.deliver(old) == []
    assert (step.model.calls, step.item()) == (0, before)


def test_a_photo_replaced_during_the_work_leaves_nothing_behind(step: Cutting) -> None:
    [old] = step.register()
    step.model.during = lambda: step.world.ok(
        "POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo(content="new")]}
    )
    assert step.deliver(old) == []
    assert step.outputs() == []
    assert step.item()["status"] == "queued"
    assert not step.item().get("images")


def test_replacing_a_cut_photo_removes_the_old_cut_out(step: Cutting) -> None:
    [old] = step.register()
    step.deliver(old)
    first = step.outputs()
    again = step.world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo(content="new")]})
    step.world.upload(again["uploads"][0]["post"], drawn.jpeg(shape=drawn.TROUSERS))
    step.deliver(again["uploads"][0]["post"]["fields"]["key"])
    assert len(step.outputs()) == 2
    assert not set(first) & set(step.outputs())


def test_an_upload_after_delete_is_removed(step: Cutting) -> None:
    [key] = step.register()
    step.world.ok("DELETE", f"/v1/garments/{gid(1)}")
    step.world.s3.put_object(Bucket="media", Key=key, Body=drawn.jpeg())  # the presigned post still works
    assert step.deliver(key) == []
    assert step.world.s3.objects == {}
    assert step.model.calls == 0


def test_delete_during_the_work_leaves_nothing_behind(step: Cutting) -> None:
    [key] = step.register()
    step.model.during = lambda: step.world.ok("DELETE", f"/v1/garments/{gid(1)}")
    assert step.deliver(key) == []
    assert step.world.s3.objects == {}
    assert step.tags() == []


def test_nothing_is_processed_for_an_account_being_deleted(step: Cutting) -> None:
    [key] = step.register()
    step.world.clients.store.update(keys.user_pk(A), keys.PROFILE_SK, {"deleting": True})
    assert step.deliver(key) == []
    assert (step.model.calls, step.world.s3.objects) == (0, {})


@pytest.mark.parametrize(
    ("body", "problem"),
    [
        (b"not a picture", photos.UNREADABLE),
        (drawn.encode(Image.new("RGB", (300, 300), (250, 250, 250))), cutout.NOT_FOUND),
        (b"\xff\xd8\xff" + bytes(3 * 1024 * 1024), photos.TOO_LARGE),
    ],
    ids=["junk", "blank", "too-big"],
)
def test_a_bad_photo_fails_at_once_with_a_plain_problem(step: Cutting, body: bytes, problem: str) -> None:
    [key] = step.register(body=body)
    assert step.deliver(key) == [], "no point in delivering it again"
    assert (step.item()["status"], step.item()["problem"]) == ("failed", problem)
    assert step.tags() == []


def test_a_retry_for_a_photo_that_never_arrived_fails_plainly(step: Cutting) -> None:
    key = step.register()[0]
    del step.world.s3.objects[key]
    step.deliver(key)
    assert step.item()["problem"] == handler.NOT_ARRIVED


def test_one_bad_side_keeps_the_item_failed_and_retry_finishes_it(step: Cutting) -> None:
    front, back = step.register(1, "front", "back")
    good = step.world.s3.objects[front]
    step.world.s3.objects[front] = b"junk"
    step.deliver(front)
    step.deliver(back)
    assert (step.item()["status"], step.tags()) == ("failed", [])
    step.world.s3.objects[front] = good
    step.world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    [message] = step.world.sqs.bodies("cut-queue")
    assert step.send(message) == []
    assert (step.item()["status"], len(step.tags())) == ("processing", 1)


def test_a_retry_does_not_pay_again_for_a_side_that_still_has_its_reservation(step: Cutting) -> None:
    front = step.register(1, "front", "back")[0]
    good = step.world.s3.objects[front]
    step.world.s3.objects[front] = b"junk"
    step.deliver(front)  # the back has not been delivered yet
    step.world.s3.objects[front] = good
    step.world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    assert photos_used(step) == 3, "the two photos and one retry"
    for message in step.world.sqs.bodies("cut-queue"):
        step.send(message)
    assert (step.item()["status"], step.model.calls, photos_used(step)) == ("processing", 2, 3)


@pytest.mark.parametrize("front_first", [True, False])
def test_a_retry_while_a_photo_is_still_uploading_leaves_it_its_reservation(step: Cutting, front_first: bool) -> None:
    front, back = step.register(1, "front", "back")
    good, late = step.world.s3.objects[front], step.world.s3.objects.pop(back)
    step.world.s3.objects[front] = b"junk"
    step.deliver(front)
    step.world.s3.objects[front] = good
    step.world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    messages = step.world.sqs.bodies("cut-queue")
    for message in messages if front_first else reversed(messages):
        step.send(message)
    step.world.s3.objects[back] = late
    assert step.deliver(back) == []
    assert step.item()["sides"]["back"]["done"]
    assert (step.item()["status"], len(step.tags()), photos_used(step)) == ("processing", 1, 3)


def test_the_switch_stops_the_work_and_retry_brings_it_back(step: Cutting) -> None:
    [key] = step.register()
    step.world.config(cutEnabled=False)
    step.deliver(key)
    assert (step.item()["status"], step.item()["problem"], step.model.calls) == ("failed", handler.PAUSED, 0)
    step.world.config(cutEnabled=True)
    step.world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    step.send(step.world.sqs.bodies("cut-queue")[0])
    assert step.item()["sides"]["front"]["done"]


def test_a_passing_error_is_retried(step: Cutting) -> None:
    [key] = step.register()
    step.model.fail = [MemoryError()]
    assert step.deliver(key) == ["m1"]
    assert step.item()["status"] == "processing"
    assert step.deliver(key, receive=2) == []
    assert step.item()["sides"]["front"]["done"]


def test_a_poison_photo_ends_as_failed(step: Cutting) -> None:
    [key] = step.register()
    step.model.fail = [RuntimeError(), RuntimeError()]
    assert step.deliver(key, receive=1) == ["m1"]
    assert step.deliver(key, receive=2) == ["m1"]
    assert step.deliver(key, receive=3) == []
    assert (step.item()["status"], step.item()["problem"], step.model.calls) == ("failed", handler.GAVE_UP, 2)


def test_a_worker_that_keeps_dying_is_not_paid_for_a_third_time(step: Cutting) -> None:
    """Out of memory and timeouts run no error handling: only the claim and its count are left behind."""
    [key] = step.register()

    def dead(tries: int) -> None:
        entry = step.item()["sides"]["front"]
        claim = {**entry, "claim": int(step.world.now().timestamp()) + handler.LEASE_S, "tries": tries}
        db.mutate_garment(step.world.clients.store, A, gid(1), lambda _: {"sides": {"front": claim}})

    dead(1)
    assert step.deliver(key) == []
    assert step.model.calls == 0, "still claimed"
    step.world.wait(360)
    dead(2)
    step.world.wait(360)
    assert step.deliver(key, receive=3) == []
    assert (step.item()["status"], step.item()["problem"], step.model.calls) == ("failed", handler.GAVE_UP, 0)


def test_the_last_delivery_marks_the_item_and_keeps_the_message_for_the_alarm(step: Cutting) -> None:
    [key] = step.register()
    step.model.fail = [RuntimeError()]
    assert step.deliver(key, receive=3) == ["m1"]
    assert (step.item()["status"], step.item()["problem"]) == ("failed", handler.GAVE_UP)


def test_a_lost_message_to_the_tagger_is_sent_on_redelivery(step: Cutting) -> None:
    [key] = step.register()
    step.world.sqs.fail = True
    assert step.deliver(key) == ["m1"]
    step.world.sqs.fail = False
    assert step.deliver(key, receive=2) == []
    assert (step.model.calls, len(step.tags())) == (1, 1)


def test_if_the_tagger_can_never_be_reached_the_item_fails(step: Cutting) -> None:
    [key] = step.register()
    step.world.sqs.fail = True
    step.deliver(key)
    step.deliver(key, receive=3)
    assert (step.item()["status"], step.item()["problem"]) == ("failed", handler.NOT_STARTED)


def test_one_failing_message_does_not_hold_back_the_others(step: Cutting) -> None:
    [key] = step.register()
    good = json.dumps({"Records": [{"s3": {"object": {"key": key}}}]})
    records = [
        {"messageId": "bad", "body": "{", "attributes": {"ApproximateReceiveCount": "3"}},
        {"messageId": "good", "body": good, "attributes": {"ApproximateReceiveCount": "1"}},
    ]
    out = handler.run({"Records": records}, step.world.clients, lambda: step.model)
    assert out == {"batchItemFailures": [{"itemIdentifier": "bad"}]}
    assert step.item()["sides"]["front"]["done"]


def test_messages_that_are_not_about_uploads_are_dropped(step: Cutting) -> None:
    assert step.send(json.dumps({"Service": "Amazon S3", "Event": "s3:TestEvent"})) == []
    assert step.deliver("img/x/y/front-1.webp", "in/too/short") == []


BLANK = drawn.encode(Image.new("RGB", (300, 300), (250, 250, 250)))


def photos_used(step: Cutting) -> int:
    return step.world.counter(f"USER#{A}", "USAGE#2026-12-31", "photos")


def test_posting_a_failed_picture_again_never_runs_the_model_again(step: Cutting) -> None:
    [key] = step.register(body=BLANK)
    step.deliver(key)
    for n in range(20):
        step.world.s3.put_object(Bucket="media", Key=key, Body=BLANK)  # the first link still works
        assert step.deliver(key, receive=1 + n % 3) == []
    again = step.world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo(content="1-front")]})
    step.world.upload(again["uploads"][0]["post"], BLANK)  # a new link for the same photo, which costs nothing
    assert step.deliver(again["uploads"][0]["post"]["fields"]["key"]) == []
    assert (step.model.calls, photos_used(step)) == (1, 1)
    assert (step.item()["status"], step.item()["problem"]) == ("failed", cutout.NOT_FOUND)


def test_each_retry_pays_for_one_run(step: Cutting) -> None:
    [key] = step.register(body=BLANK)
    step.deliver(key)
    step.world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    [message] = step.world.sqs.bodies("cut-queue")
    step.send(message)
    step.send(message)
    step.deliver(key)
    assert (step.model.calls, photos_used(step)) == (2, 2)


def test_another_run_after_a_passing_error_is_paid_for_anew(step: Cutting) -> None:
    [key] = step.register()
    step.model.fail = [MemoryError()]
    step.deliver(key)
    assert photos_used(step) == 1
    step.deliver(key, receive=2)
    assert (step.model.calls, photos_used(step)) == (2, 2)


def test_no_reservation_left_means_no_further_run(step: Cutting) -> None:
    step.world.config(photosPerUserDay=1)
    [key] = step.register()
    step.model.fail = [MemoryError()]
    step.deliver(key)
    assert step.deliver(key, receive=2) == []
    assert (step.model.calls, step.item()["status"]) == (1, "failed")
    assert "photos a day" in step.item()["problem"]
    step.deliver(key)
    assert step.model.calls == 1


def test_replacing_one_side_leaves_a_failed_other_side_to_retry(step: Cutting) -> None:
    front, back = step.register(1, "front", "back", body=BLANK)
    step.deliver(front)
    again = step.world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("back", "new-back")]})
    step.world.upload(again["uploads"][0]["post"], drawn.jpeg())
    step.deliver(again["uploads"][0]["post"]["fields"]["key"])
    item = step.item()
    assert (item["status"], item["problem"], item["sides"]["back"]["done"]) == ("failed", cutout.NOT_FOUND, True)
    step.world.s3.objects[front] = drawn.jpeg(shape=drawn.TROUSERS)
    step.world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    assert step.send(step.world.sqs.bodies("cut-queue")[0]) == []
    assert (step.item()["status"], len(step.tags())) == ("processing", 1)
    assert step.deliver(back) == []


def test_logs_hold_no_user_ids_or_keys(step: Cutting, capsys: pytest.CaptureFixture[str]) -> None:
    [key] = step.register()
    step.model.fail = [RuntimeError(key)]
    step.deliver(key, receive=3)
    step.deliver(key)
    out = capsys.readouterr().out
    assert "step.failed" in out
    assert A not in out
    assert key not in out


def test_a_photo_that_arrives_after_it_was_given_up_still_counts(step: Cutting) -> None:
    result = step.world.register(1)
    step.world.wait(901)
    step.world.ok("POST", f"/v1/garments/{gid(1)}/retry")
    assert step.item()["status"] == "failed"
    post = result["uploads"][0]["post"]
    step.world.upload(post, drawn.jpeg(drawn.NAVY))
    assert step.deliver(post["fields"]["key"]) == []
    assert step.item()["status"] == "processing"
    assert "problem" not in step.item()
    assert len(step.tags()) == 1


def test_a_finished_retake_forgets_the_photo_it_replaced(step: Cutting) -> None:
    [key] = step.register()
    step.deliver(key)
    r = step.world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo("front", "new")]})
    post = r["uploads"][0]["post"]
    assert "previous" in step.item()["sides"]["front"]
    step.world.upload(post, drawn.jpeg(drawn.NAVY))
    step.deliver(post["fields"]["key"])
    assert "previous" not in step.item()["sides"]["front"]


def test_a_photo_processed_on_a_later_day_counts_on_that_day(step: Cutting) -> None:
    """Otherwise reservations saved up over several days could all run on one, past the daily limits."""
    step.world.config(photosPerUserDay=1, photosPerDay=1)
    [first] = step.register(1)
    step.world.wait(24 * 60 * 60)
    [second] = step.register(2)
    step.world.wait(24 * 60 * 60)
    day = keys.day_sk(step.world.at.strftime("%Y-%m-%d"))
    step.deliver(first)
    step.deliver(second)
    assert step.model.calls == 1
    assert step.world.counter(keys.SYSTEM_PK, day, "photos") == 1
    assert step.item(1)["status"] == "processing"
    assert (step.item(2)["status"], step.item(2)["problem"]) == (
        "failed",
        "You can add 1 photos a day. Try again tomorrow.",
    )


def _retake(step: Cutting, content: str) -> str:
    [upload] = step.world.ok("POST", f"/v1/garments/{gid(1)}/uploads", {"sides": [photo(content=content)]})["uploads"]
    step.world.upload(upload["post"], drawn.jpeg(drawn.NAVY))
    return str(upload["post"]["fields"]["key"])


def test_a_replaced_original_is_deleted_once_the_new_photo_is_cut(step: Cutting) -> None:
    [old] = step.register()
    step.deliver(old)
    new = _retake(step, "retake")
    step.deliver(old)
    assert old in step.world.s3.objects, "kept while the item can still go back to it"
    step.deliver(new)
    assert old not in step.world.s3.objects
    assert new in step.world.s3.objects


def test_a_replaced_original_that_was_never_cut_is_deleted_at_once(step: Cutting) -> None:
    [bad] = step.register(body=b"junk")
    step.deliver(bad)
    new = _retake(step, "retake")
    assert bad not in step.world.s3.objects
    step.world.upload({"fields": {"key": bad}}, b"junk")  # its link still works for a while
    step.deliver(bad)
    assert bad not in step.world.s3.objects
    assert new in step.world.s3.objects
