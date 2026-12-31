"""Weather from MET Norway, Locationforecast 2.0 compact. Terms: https://api.met.no/doc/TermsOfService

What the terms ask and this keeps: a User-Agent that names the app and its site (never an email address), at most
one decimal of position here, no new request before the answer's ``Expires``, ``If-Modified-Since``, and credit
under CC BY 4.0. One forecast per place is kept in SYSTEM/WEATHER#lat,lon and shared by everyone.
"""

from __future__ import annotations

import gzip
import json
import math
import urllib.error
import urllib.request
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any

from . import db, keys
from .clients import Clients
from .errors import busy
from .log import log

URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
ATTRIBUTION = "Based on data from MET Norway (CC BY 4.0)"
CACHE_S = 60 * 60
HOURS_AHEAD = 6
RAIN_MM = 0.2  # in any one hour: enough to matter for suede
KEPT_HOURS = 48
KEEP_S = 2 * 24 * 60 * 60
RETRY_S = 60
REFUSED_RETRY_S = 10 * 60
TIMEOUT_S = 5
MAX_BYTES = 2 * 1024 * 1024


@dataclass(frozen=True)
class Fetched:
    status: int
    body: bytes
    headers: Mapping[str, str]  # names lower-cased


def fetch(url: str, headers: Mapping[str, str]) -> Fetched:
    request = urllib.request.Request(url, headers=dict(headers))  # noqa: S310 (the address is fixed above)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as answer:  # noqa: S310
            found = {k.lower(): v for k, v in answer.headers.items()}
            body = answer.read(MAX_BYTES)
            if found.get("content-encoding") == "gzip":
                body = gzip.decompress(body)
            return Fetched(answer.status, body, found)
    except urllib.error.HTTPError as e:  # includes 304
        return Fetched(e.code, b"", {k.lower(): v for k, v in e.headers.items()})


def feels_like(temp: float, wind: float, humidity: float) -> float:
    """Apparent temperature in the shade (Steadman, as the Australian Bureau of Meteorology uses it): degrees C from
    air temperature, wind at 10 m in m/s and relative humidity in percent."""
    vapour = humidity / 100 * 6.105 * math.exp(17.27 * temp / (237.7 + temp))
    return temp + 0.33 * vapour - 0.70 * wind - 4.0


def parse(body: bytes, now: int) -> list[list[float]]:
    """[start of the hour, feels-like, millimetres of rain] for the hours from now on."""
    out: list[list[float]] = []
    for entry in json.loads(body)["properties"]["timeseries"]:
        at = int(datetime.fromisoformat(entry["time"]).timestamp())
        if not now - 3600 < at <= now + KEPT_HOURS * 3600:
            continue
        data = entry["data"]
        air = data["instant"]["details"]
        felt = feels_like(air["air_temperature"], air.get("wind_speed", 0), air.get("relative_humidity", 50))
        if "next_1_hours" in data:
            rain = data["next_1_hours"]["details"]["precipitation_amount"]
        else:
            rain = data.get("next_6_hours", {}).get("details", {}).get("precipitation_amount", 0) / 6
        out.append([at, round(felt, 1), round(rain, 1)])
    if not out:
        raise ValueError("the forecast has no coming hours")
    return out


def summary(series: list[list[float]], now: int) -> dict[str, Any] | None:
    """The next hours: the average feels-like temperature, and whether it rains in any of them."""
    coming = [hour for hour in series if now - 3600 < hour[0] < now + HOURS_AHEAD * 3600]
    if not coming:
        return None
    return {
        "tempC": round(sum(hour[1] for hour in coming) / len(coming)),
        "rain": any(hour[2] >= RAIN_MM for hour in coming),
    }


def _expires(headers: Mapping[str, str], now: int) -> int:
    try:
        return int(parsedate_to_datetime(headers["expires"]).timestamp())
    except (KeyError, TypeError, ValueError):
        return now + CACHE_S


def _refresh(clients: Clients, lat: float, lon: float, item: db.Item, now: int) -> db.Item:
    """A newer forecast, or ``item`` unchanged when there is none to be had."""
    store, sk = clients.store, keys.weather_sk(lat, lon)
    # One asker at a time, and after a failure nobody asks again until retryAt.
    claimed = store.update(
        keys.SYSTEM_PK,
        sk,
        {"retryAt": now + RETRY_S, "ttl": now + KEEP_S},
        condition="attribute_not_exists(#r) OR #r <= :now",
        names={"#r": "retryAt"},
        values={":now": now},
    )
    if claimed is None:
        return item
    headers = {
        "User-Agent": f"wardrobe/{clients.env.get('APP_VERSION', 'dev')} {clients.env['APP_ORIGIN']}",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    }
    if item.get("lastModified") and summary(item.get("series") or [], now):
        headers["If-Modified-Since"] = item["lastModified"]
    try:
        got = fetch(f"{URL}?lat={lat:.1f}&lon={lon:.1f}", headers)
        if got.status == 304:
            fresh = dict(item)
        elif got.status in {200, 203}:  # 203: this product version is being retired
            if got.status == 203:
                log("warning", "weather.deprecated")
            fresh = {"series": parse(got.body, now), "lastModified": got.headers.get("last-modified")}
        else:
            log("warning", "weather.refused", status=got.status)
            if got.status in {403, 429}:
                store.update(keys.SYSTEM_PK, sk, {"retryAt": now + REFUSED_RETRY_S})
            return item
    except Exception as e:
        log("warning", "weather.failed", error=type(e).__name__)
        return item
    fresh.pop("retryAt", None)
    fresh.update(pk=keys.SYSTEM_PK, sk=sk, fetchedAt=now, expiresAt=_expires(got.headers, now), ttl=now + KEEP_S)
    store.put(fresh)
    return fresh


def current(clients: Clients, lat: float, lon: float) -> dict[str, Any]:
    """A ``WeatherNow`` (web/src/shared/api.ts) for a place already rounded to one decimal."""
    now = int(clients.now().timestamp())
    item = clients.store.get(keys.SYSTEM_PK, keys.weather_sk(lat, lon)) or {}
    if now >= max(item.get("fetchedAt", 0) + CACHE_S, item.get("expiresAt", 0)):
        item = _refresh(clients, lat, lon, item, now)
    found = summary(item.get("series") or [], now)
    if found is None:
        raise busy("The weather is not available right now. Choose it by hand.")
    at = db.iso(datetime.fromtimestamp(item["fetchedAt"], UTC))
    return {**found, "source": "met-norway", "at": at, "attribution": ATTRIBUTION}
