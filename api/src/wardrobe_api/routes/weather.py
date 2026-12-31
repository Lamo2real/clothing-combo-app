"""The weather for a rough position."""

from __future__ import annotations

from .. import models, weather
from ..clients import Clients
from ..errors import bad_request
from ..http import Request, Response, ok, route


def _degrees(value: str | None, limit: int, what: str) -> float:
    try:
        parsed = float(value or "")
    except ValueError as e:
        raise bad_request(f"Send the {what} as a number.") from e
    # One decimal only (about 11 km), whatever was sent. Adding 0.0 turns -0.0 into 0.0.
    return round(models.number(parsed, -limit, limit, what), 1) + 0.0


@route("GET", "/v1/weather")
def get_weather(clients: Clients, request: Request) -> Response:
    lat = _degrees(request.query.get("lat"), 90, "latitude")
    lon = _degrees(request.query.get("lon"), 180, "longitude")
    return ok(weather.current(clients, lat, lon))
