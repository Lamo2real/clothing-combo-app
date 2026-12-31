"""What was worn on which day: one item per day."""

from __future__ import annotations

from .. import db, keys, models
from ..clients import Clients
from ..http import Request, Response, no_content, ok, route
from .marks import require_pieces


@route("GET", "/v1/wear")
def get_wear(clients: Clients, request: Request) -> Response:
    since = models.day(request.query["from"]) if request.query.get("from") else "2000-01-01"
    items = clients.store.query(
        keys.user_pk(request.user_id), between=(keys.wear_sk(since), keys.wear_sk("9999-12-31"))
    )
    return ok({"events": [{"day": i["day"], "pieceIds": i["pieceIds"]} for i in items]})


@route("PUT", "/v1/wear/{day}")
def put_wear(clients: Clients, request: Request) -> Response:
    sub, when = request.user_id, models.day(request.params["day"])
    ids = models.wear(request.json())
    require_pieces(clients, sub, ids)
    item: db.Item = {"pk": keys.user_pk(sub), "sk": keys.wear_sk(when), "day": when, "pieceIds": ids}
    clients.store.put(item)
    return ok({"day": when, "pieceIds": ids})


@route("DELETE", "/v1/wear/{day}")
def delete_wear(clients: Clients, request: Request) -> Response:
    clients.store.delete(keys.user_pk(request.user_id), keys.wear_sk(models.day(request.params["day"])))
    return no_content()
