"""Messages to the cut-out and tagging steps, when the API has to start them itself (a retry)."""

from __future__ import annotations

import json

from .clients import Clients


def send_cut(clients: Clients, upload_keys: list[str]) -> None:
    """The same shape as an S3 event notification, so the cut-out step reads one kind of message."""
    bucket = clients.env["MEDIA_BUCKET"]
    for key in upload_keys:
        record = {"eventSource": "aws:s3", "s3": {"bucket": {"name": bucket}, "object": {"key": key}}}
        clients.sqs.send_message(QueueUrl=clients.env["CUT_QUEUE_URL"], MessageBody=json.dumps({"Records": [record]}))


def send_tag(clients: Clients, sub: str, garment_id: str) -> None:
    """``{"userId", "garmentId"}``: what the cut-out step sends when a garment's sides are all done."""
    body = json.dumps({"userId": sub, "garmentId": garment_id})
    clients.sqs.send_message(QueueUrl=clients.env["TAG_QUEUE_URL"], MessageBody=body)
