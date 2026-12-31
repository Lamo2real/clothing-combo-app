from __future__ import annotations

import gzip
import json
import threading
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import pytest

from service_fakes import ServiceWorld
from support import B
from wardrobe_api import keys, weather

START = datetime(2026, 12, 31, 10, 0, tzinfo=UTC)
PATH = "/v1/weather"
OSLO = {"lat": "59.9", "lon": "10.8"}


def forecast(hours: int = 30, temp: float = 12.0, rain_at: dict[int, float] | None = None) -> bytes:
    series = []
    for n in range(hours):
        series.append(
            {
                "time": (START + timedelta(hours=n)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "data": {
                    "instant": {"details": {"air_temperature": temp, "wind_speed": 3.0, "relative_humidity": 50.0}},
                    "next_1_hours": {"details": {"precipitation_amount": (rain_at or {}).get(n, 0.0)}},
                },
            }
        )
    return json.dumps({"type": "Feature", "properties": {"timeseries": series}}).encode()


class Met:
    """Answers the queued responses, then repeats the last one."""

    def __init__(self, world: ServiceWorld) -> None:
        self.world = world
        self.asked: list[tuple[str, dict[str, str]]] = []
        self.answers: list[Any] = [self.answer()]

    def answer(self, status: int = 200, body: bytes | None = None, expires_in: int = 1800) -> weather.Fetched:
        expires = format_datetime(self.world.at + timedelta(seconds=expires_in), usegmt=True)
        body = forecast() if body is None and status in {200, 203} else (body or b"")
        headers = {"expires": expires, "last-modified": "Thu, 31 Dec 2026 09:30:00 GMT"}
        return weather.Fetched(status, body, headers)

    def __call__(self, url: str, headers: Mapping[str, str]) -> weather.Fetched:
        self.asked.append((url, dict(headers)))
        got: weather.Fetched | Exception = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(got, Exception):
            raise got
        return got


@pytest.fixture
def world() -> ServiceWorld:
    return ServiceWorld()


@pytest.fixture
def met(world: ServiceWorld, monkeypatch: pytest.MonkeyPatch) -> Met:
    fake = Met(world)
    monkeypatch.setattr(weather, "fetch", fake)
    return fake


def ask(world: ServiceWorld, **query: str) -> Any:
    return world.ok("GET", PATH, query=query or OSLO)


def test_answer_shape_identification_and_credit(world: ServiceWorld, met: Met) -> None:
    out = ask(world)
    assert out == {
        "tempC": 8,  # 12 C, 50 % and 3 m/s feel like about 8
        "rain": False,
        "source": "met-norway",
        "at": "2026-12-31T10:00:00.000Z",
        "attribution": "Based on data from MET Norway (CC BY 4.0)",
    }
    url, headers = met.asked[0]
    assert url == "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=59.9&lon=10.8"
    assert headers["User-Agent"] == "wardrobe/test https://app.test.invalid"
    assert "@" not in headers["User-Agent"]
    assert "If-Modified-Since" not in headers


def test_feels_like_counts_wind_and_damp() -> None:
    assert weather.feels_like(0, 8, 80) < weather.feels_like(0, 0, 80) < 0
    assert weather.feels_like(30, 0, 90) > weather.feels_like(30, 0, 20) > 25


@pytest.mark.parametrize(("hour", "amount", "wet"), [(0, 0.2, True), (5, 1.0, True), (3, 0.1, False), (7, 9.0, False)])
def test_rain_means_any_of_the_next_hours(world: ServiceWorld, met: Met, hour: int, amount: float, wet: bool) -> None:
    met.answers = [met.answer(body=forecast(rain_at={hour: amount}))]
    assert ask(world)["rain"] is wet


def test_only_one_decimal_leaves_and_one_forecast_serves_everyone(world: ServiceWorld, met: Met) -> None:
    ask(world, lat="59.91273", lon="10.74609")
    world.ok("GET", PATH, query={"lat": "59.93", "lon": "10.71"}, user=B)
    assert [url.split("?")[1] for url, _ in met.asked] == ["lat=59.9&lon=10.7"]
    assert [sk for pk, sk in world.table.items] == ["WEATHER#59.9,10.7"]
    assert ask(world, lat="-0.01", lon="0")["source"] == "met-norway"
    assert met.asked[-1][0].endswith("lat=0.0&lon=0.0")


def test_cached_for_an_hour_then_asked_with_if_modified_since(world: ServiceWorld, met: Met) -> None:
    ask(world)
    world.wait(3599)
    ask(world)
    assert len(met.asked) == 1
    world.wait(1)
    met.answers = [met.answer(304)]
    assert ask(world)["at"] == "2026-12-31T11:00:00.000Z"
    assert met.asked[1][1]["If-Modified-Since"] == "Thu, 31 Dec 2026 09:30:00 GMT"
    world.wait(60)
    ask(world)
    assert len(met.asked) == 2


def test_never_asked_again_before_expires(world: ServiceWorld, met: Met) -> None:
    met.answers = [met.answer(expires_in=3 * 3600)]
    ask(world)
    world.wait(2 * 3600)
    ask(world)
    assert len(met.asked) == 1
    world.wait(3600)
    ask(world)
    assert len(met.asked) == 2


@pytest.mark.parametrize(("status", "pause"), [(500, 60), (429, 600), (403, 600)])
def test_a_failure_serves_the_old_forecast_and_backs_off(
    world: ServiceWorld, met: Met, status: int, pause: int
) -> None:
    ask(world)
    world.wait(3600)
    met.answers = [met.answer(status)]
    assert ask(world)["at"] == "2026-12-31T10:00:00.000Z"
    world.wait(pause - 1)
    ask(world)
    assert len(met.asked) == 2
    world.wait(1)
    ask(world)
    assert len(met.asked) == 3


@pytest.mark.parametrize("broken", [OSError("down"), weather.Fetched(200, b"<html>", {})])
def test_nothing_to_show_is_a_503_that_does_not_hammer(world: ServiceWorld, met: Met, broken: Any) -> None:
    met.answers = [broken]
    for _ in range(3):
        status, body = world.call("GET", PATH, query=OSLO)
        assert (status, body["error"]["code"]) == (503, "busy")
    assert len(met.asked) == 1
    assert world.counter(keys.SYSTEM_PK, keys.weather_sk(59.9, 10.8), "retryAt") > 0


def test_a_forecast_that_has_run_out_is_not_shown(world: ServiceWorld, met: Met) -> None:
    ask(world)
    world.wait(40 * 3600)
    met.answers = [OSError("down")]
    assert world.call("GET", PATH, query=OSLO)[0] == 503


@pytest.mark.parametrize(
    "query",
    [None, {"lat": "59.9"}, {"lat": "x", "lon": "1"}, {"lat": "nan", "lon": "1"}, {"lat": "91", "lon": "1"},
     {"lat": "1", "lon": "inf"}],
)  # fmt: skip
def test_bad_positions_are_refused(world: ServiceWorld, met: Met, query: dict[str, str] | None) -> None:
    assert world.call("GET", PATH, query=query)[0] == 400
    assert met.asked == []


def test_the_real_fetch_sends_headers_unpacks_gzip_and_reports_304() -> None:
    seen: list[str | None] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            seen.append(self.headers.get("User-Agent"))
            unchanged = "If-Modified-Since" in self.headers
            self.send_response(304 if unchanged else 200)
            self.send_header("Expires", "Thu, 31 Dec 2026 11:00:00 GMT")
            if not unchanged:
                self.send_header("Content-Encoding", "gzip")
            self.end_headers()
            if not unchanged:
                self.wfile.write(gzip.compress(b"forecast"))

        def log_message(self, *_: Any) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{server.server_port}/"
        first = weather.fetch(url, {"User-Agent": "wardrobe/test"})
        second = weather.fetch(url, {"User-Agent": "wardrobe/test", "If-Modified-Since": "x"})
    finally:
        server.shutdown()
        server.server_close()
    assert (first.status, first.body) == (200, b"forecast")
    assert first.headers["expires"] == "Thu, 31 Dec 2026 11:00:00 GMT"
    assert (second.status, second.body) == (304, b"")
    assert seen == ["wardrobe/test", "wardrobe/test"]


def test_weather_needs_sign_in(world: ServiceWorld, met: Met) -> None:
    assert world.call("GET", PATH, query=OSLO, user=None)[0] == 401
    assert met.asked == []
