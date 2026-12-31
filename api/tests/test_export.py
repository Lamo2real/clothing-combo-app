from __future__ import annotations

import io
import json
import zipfile
from typing import Any

import pytest

from service_fakes import ServiceWorld
from support import A, B, gid
from wardrobe_api import account, keys

JPEG = b"\xff\xd8\xff\xe0original"


@pytest.fixture
def world() -> ServiceWorld:
    made = ServiceWorld()
    made.cognito.users = {A: "enabled", B: "enabled"}
    for user in (A, B):
        made.garment(1, user=user)
        made.s3.objects[keys.upload_key(user, gid(1), "front", "u1")] = JPEG + user.encode()
        made.s3.objects[keys.image_key(user, gid(1), "thumb", "1")] = b"webp-" + user.encode()
    made.ok("PUT", f"/v1/outfits/marks/{gid(1)}", {"opinion": "liked"})
    made.ok("PUT", "/v1/wear/2026-12-30", {"pieceIds": [gid(1)]})
    return made


def work(world: ServiceWorld) -> None:
    account.run(world.lambda_.jobs[-1], world.clients)


def zipped(world: ServiceWorld, export_id: str) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(world.s3.objects[keys.export_key(A, export_id, account.EXPORT_NAME)]))


def test_the_zip_holds_this_users_records_and_images_only(world: ServiceWorld) -> None:
    job = world.ok("POST", "/v1/export")
    assert job == {"id": job["id"], "status": "working"}
    assert world.lambda_.jobs == [{"job": "export", "userId": A, "username": A, "exportId": job["id"]}]
    work(world)

    done = world.ok("GET", f"/v1/export/{job['id']}")
    assert done["status"] == "ready"
    assert done["url"].endswith(f"export/{A}/{job['id']}/wardrobe-export.zip?signed")
    assert world.s3.links[-1]["ExpiresIn"] == 900
    assert "attachment" in world.s3.links[-1]["ResponseContentDisposition"]

    archive = zipped(world, job["id"])
    assert archive.testzip() is None
    assert sorted(archive.namelist()) == [
        f"images/{gid(1)}/thumb-1.webp",
        f"photos/{gid(1)}/front/u1.jpg",
        "wardrobe.json",
    ]
    assert archive.read(f"photos/{gid(1)}/front/u1.jpg") == JPEG + A.encode()
    records = json.loads(archive.read("wardrobe.json"))
    assert records["email"] == f"{A}@example.invalid"
    assert records["profile"]["garments"] == 1
    assert [g["id"] for g in records["garments"]] == [gid(1)]
    assert records["marks"][0]["opinion"] == "liked"
    assert records["wear"][0]["pieceIds"] == [gid(1)]
    assert B not in archive.read("wardrobe.json").decode()


def test_a_large_export_goes_up_in_parts(world: ServiceWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(account, "PART_BYTES", 1000)
    for n in range(5):
        world.s3.objects[keys.image_key(A, gid(1), f"big{n}", "1")] = bytes([n]) * 900
    job = world.ok("POST", "/v1/export")
    work(world)
    assert len(world.s3.part_sizes) > 3
    assert set(world.s3.part_sizes[:-1]) == {1000}
    archive = zipped(world, job["id"])
    assert archive.testzip() is None
    assert archive.read(f"images/{gid(1)}/big4-1.webp") == bytes([4]) * 900


def test_one_export_a_day_and_asking_twice_gives_the_same_one(world: ServiceWorld) -> None:
    first = world.ok("POST", "/v1/export")
    assert world.ok("POST", "/v1/export")["id"] == first["id"]
    assert len(world.lambda_.jobs) == 1
    work(world)
    again = world.ok("POST", "/v1/export")
    assert (again["id"], again["status"]) == (first["id"], "ready")
    assert world.counter(keys.user_pk(A), keys.usage_sk("2026-12-31"), "exports") == 1
    world.wait(24 * 3600)
    assert world.ok("POST", "/v1/export")["id"] != first["id"]


def test_the_limit_is_reserved_before_the_work(world: ServiceWorld) -> None:
    world.config(exportsPerDay=0)
    status, body = world.call("POST", "/v1/export")
    assert (status, body["error"]["code"]) == (409, "limit")
    assert world.lambda_.jobs == []


def test_a_failed_start_can_be_asked_again_without_using_another(world: ServiceWorld) -> None:
    world.lambda_.fail = True
    assert world.call("POST", "/v1/export")[0] == 503
    world.lambda_.fail = False
    assert world.ok("POST", "/v1/export")["status"] == "working"
    assert world.counter(keys.user_pk(A), keys.usage_sk("2026-12-31"), "exports") == 1


def test_a_failed_run_leaves_no_half_upload_and_can_be_run_again(
    world: ServiceWorld, capsys: pytest.CaptureFixture[str]
) -> None:
    job = world.ok("POST", "/v1/export")
    world.s3.fail_parts = True
    with pytest.raises(RuntimeError, match="the account job failed"):
        work(world)
    assert (world.s3.aborted, world.s3.uploads) == (1, {})
    assert world.ok("GET", f"/v1/export/{job['id']}")["status"] == "working"  # Lambda will try again
    assert "example.invalid" not in capsys.readouterr().out
    world.s3.fail_parts = False
    work(world)
    assert world.ok("GET", f"/v1/export/{job['id']}")["status"] == "ready"


def test_a_job_that_never_finished_reads_as_failed_and_starts_over(world: ServiceWorld) -> None:
    job = world.ok("POST", "/v1/export")
    world.wait(3601)
    assert world.ok("GET", f"/v1/export/{job['id']}") == {"id": job["id"], "status": "failed"}
    assert world.ok("POST", "/v1/export") == {"id": job["id"], "status": "working"}
    assert len(world.lambda_.jobs) == 2


def test_the_link_ends_after_a_day(world: ServiceWorld) -> None:
    job = world.ok("POST", "/v1/export")
    work(world)
    world.wait(24 * 3600)
    assert world.call("GET", f"/v1/export/{job['id']}")[0] == 404


def test_another_users_export_and_odd_ids_are_404(world: ServiceWorld) -> None:
    job = world.ok("POST", "/v1/export")
    work(world)
    links = len(world.s3.links)
    for export_id in (job["id"], "x", "..", "0" * 32):
        assert world.call("GET", f"/v1/export/{export_id}", user=B)[0] == 404
    assert len(world.s3.links) == links


def test_nothing_is_left_when_the_account_is_deleted_during_an_export(world: ServiceWorld) -> None:
    job = world.ok("POST", "/v1/export")
    done: list[Any] = []

    def delete_meanwhile(operation: str) -> None:
        if operation == "query" and not done:
            done.append(True)
            account.block(world.clients.store, A)

    world.table.hook = delete_meanwhile
    work(world)
    assert keys.export_key(A, job["id"], account.EXPORT_NAME) not in world.s3.objects
    assert world.call("POST", "/v1/export")[0] == 403
