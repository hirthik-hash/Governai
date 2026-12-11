# backend/api/routes/ws.py

"""
Live updates over a WebSocket (Phase 6).

Protocol:
  1. The client connects to /ws. A browser always sends an Origin header, and it
     must be on the CORS allow-list, so another website cannot open this socket
     with your logged-in browser. Clients that send no Origin (scripts, tests)
     are not a cross-site risk and are let through to step 2.
  2. The client's FIRST message must be {"type": "auth", "token": "<access token>"}
     within a few seconds. The token is never put in the URL, where logs keep it.
  3. The server answers {"type": "ready"}. From then on it pushes
        {"type": "event", "topic": ..., "action": ..., "request_id": ...}
     and {"type": "resync"} if the client fell behind. The client refetches the
     data it cares about through the normal REST routes.
  4. Every heartbeat the server re-checks the token (expiry, role, user still
     exists) and sends {"type": "ping"}. A failed check closes the socket.

Close codes: 4400 bad first message, 4401 not authenticated or session ended,
4403 origin not allowed.

Events carry no decision data. Nothing here can change a decision.
"""

import asyncio
import json
from typing import Optional

from fastapi import APIRouter, WebSocket
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketDisconnect

from auth.errors import AuthenticationError
from auth.service import Principal

router = APIRouter(tags=["live"])

AUTH_TIMEOUT_SECONDS = 5.0
HEARTBEAT_SECONDS = 25.0

CLOSE_BAD_MESSAGE = 4400
CLOSE_UNAUTHENTICATED = 4401
CLOSE_BAD_ORIGIN = 4403


async def _close(websocket: WebSocket, code: int) -> None:
    try:
        await websocket.close(code=code)
    except Exception:   # the client may already be gone
        pass


async def _read_auth(websocket: WebSocket, auth_service, timeout: float) -> Optional[Principal]:
    """Reads and checks the first message. Closes the socket and returns None on any problem."""
    try:
        raw = await asyncio.wait_for(websocket.receive_text(), timeout=timeout)
    except asyncio.TimeoutError:
        await _close(websocket, CLOSE_UNAUTHENTICATED)
        return None
    except WebSocketDisconnect:
        return None
    except (KeyError, TypeError):   # a binary frame instead of text
        await _close(websocket, CLOSE_BAD_MESSAGE)
        return None

    try:
        message = json.loads(raw)
    except ValueError:
        message = None
    token = message.get("token") if isinstance(message, dict) and message.get("type") == "auth" else None
    if not isinstance(token, str) or not token:
        await _close(websocket, CLOSE_BAD_MESSAGE)
        return None

    try:
        return await run_in_threadpool(auth_service.authenticate_principal, token)
    except AuthenticationError:
        await _close(websocket, CLOSE_UNAUTHENTICATED)
        return None


async def _watch_client(websocket: WebSocket) -> None:
    """Finishes when the client disconnects. Anything else it sends is ignored."""
    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                return
    except Exception:
        return


async def _next(queue: asyncio.Queue, watcher: asyncio.Future, timeout: float):
    getter = asyncio.ensure_future(queue.get())
    try:
        done, _ = await asyncio.wait({getter, watcher}, timeout=timeout, return_when=asyncio.FIRST_COMPLETED)
    except BaseException:
        getter.cancel()
        raise
    if watcher in done:
        getter.cancel()
        return "closed", None
    if getter in done:
        return "item", getter.result()
    getter.cancel()
    return "timeout", None


@router.websocket("/ws")
async def live_updates(websocket: WebSocket) -> None:
    app = websocket.app
    origin = websocket.headers.get("origin")
    if origin is not None and origin not in getattr(app.state, "allowed_origins", []):
        await _close(websocket, CLOSE_BAD_ORIGIN)
        return

    await websocket.accept()
    auth_service = app.state.auth_service
    principal = await _read_auth(websocket, auth_service, getattr(app.state, "ws_auth_timeout", AUTH_TIMEOUT_SECONDS))
    if principal is None:
        return

    heartbeat = getattr(app.state, "ws_heartbeat_seconds", HEARTBEAT_SECONDS)
    hub = app.state.event_hub
    connection = hub.register(principal.user.id, principal.is_admin)
    watcher = asyncio.ensure_future(_watch_client(websocket))
    try:
        await websocket.send_json({"type": "ready"})
        while True:
            kind, item = await _next(connection.queue, watcher, heartbeat)
            if kind == "closed":
                break
            if kind == "item":
                await websocket.send_json(item)
                continue
            try:
                principal = await run_in_threadpool(auth_service.authenticate_principal, principal.token)
            except AuthenticationError:
                await _close(websocket, CLOSE_UNAUTHENTICATED)
                break
            connection.is_admin = principal.is_admin
            await websocket.send_json({"type": "ping"})
    except (WebSocketDisconnect, RuntimeError):
        pass   # the client went away while we were sending
    finally:
        watcher.cancel()
        hub.unregister(connection)