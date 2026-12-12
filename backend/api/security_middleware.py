# backend/api/security_middleware.py

"""
Two small ASGI middlewares (Phase 7), written as plain ASGI so they add no per-request overhead
beyond their own work and never interfere with WebSockets (they only touch HTTP requests).

  SecurityHeadersMiddleware  adds browser-hardening headers to every response. They are the right
                             defaults for a JSON API: nothing here should be sniffed, framed,
                             cached or leaked through the Referer header.
  BodySizeLimitMiddleware    refuses a request body over a ceiling before the application reads
                             it. A declared Content-Length over the limit gets 413; a body that
                             turns out bigger than it declared (or arrives chunked) is cut off.
                             The policy upload route gets a larger ceiling, because the route
                             itself caps the file at 10 MB.
"""

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}

DEFAULT_MAX_BODY_BYTES = 1_000_000
UPLOAD_PATH = "/policy/documents"
UPLOAD_MAX_BODY_BYTES = 11 * 1024 * 1024


class SecurityHeadersMiddleware:

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                message.setdefault("headers", [])
                headers = MutableHeaders(scope=message)
                for name, value in SECURITY_HEADERS.items():
                    headers.setdefault(name, value)
            await send(message)

        await self.app(scope, receive, send_with_headers)


class BodySizeLimitMiddleware:

    def __init__(self, app, max_bytes: int = DEFAULT_MAX_BODY_BYTES, upload_max_bytes: int = UPLOAD_MAX_BODY_BYTES):
        self.app = app
        self._max_bytes = max_bytes
        self._upload_max_bytes = upload_max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        is_upload = scope["method"] == "POST" and scope["path"] == UPLOAD_PATH
        limit = self._upload_max_bytes if is_upload else self._max_bytes

        declared = Headers(scope=scope).get("content-length")
        if declared is not None:
            try:
                too_big = int(declared) > limit
            except ValueError:
                too_big = False
            if too_big:
                response = JSONResponse({"detail": "Request body too large"}, status_code=413)
                await response(scope, receive, send)
                return

        received = 0

        async def counted_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    return {"type": "http.disconnect"}   # the client sent more than it said it would
            return message

        await self.app(scope, counted_receive, send)