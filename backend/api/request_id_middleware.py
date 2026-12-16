# backend/api/request_id_middleware.py

"""
Gives every HTTP request an id (Phase 7), so one request can be followed through the logs and a caller
can quote it when something goes wrong.

An id sent by the caller in X-Request-ID is kept if it is 1 to 64 letters, digits or . _ : - ; anything
else is replaced, so a caller cannot put arbitrary text into the logs. The id is stored in a context
variable (core/request_context.py) for the duration of the request and returned in the response header,
also on error responses. Plain ASGI, and it only touches HTTP, so WebSockets are unaffected.
"""

import re
import uuid

from starlette.datastructures import Headers, MutableHeaders

from core.request_context import request_id_var

HEADER = "X-Request-ID"
_VALID = re.compile(r"[A-Za-z0-9._:-]{1,64}")


class RequestIdMiddleware:

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        supplied = Headers(scope=scope).get(HEADER)
        request_id = supplied if supplied and _VALID.fullmatch(supplied) else uuid.uuid4().hex
        token = request_id_var.set(request_id)

        async def send_with_id(message):
            if message["type"] == "http.response.start":
                message.setdefault("headers", [])
                MutableHeaders(scope=message)[HEADER] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            request_id_var.reset(token)