# backend/core/request_context.py

"""
The id of the request being handled (Phase 7), visible to any code running on its behalf, including the
worker threads FastAPI uses for plain `def` routes (the context is copied into them).

api/request_id_middleware.py sets it. RequestIdFilter copies it onto every log record so each log line can
be tied to one request, and the same id goes back to the caller in the X-Request-ID header.
"""

import logging
from contextvars import ContextVar

NO_REQUEST = "-"
request_id_var: ContextVar[str] = ContextVar("request_id", default=NO_REQUEST)


class RequestIdFilter(logging.Filter):

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_var.get()
        return True