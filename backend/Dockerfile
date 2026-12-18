# backend/Dockerfile
#
# The GovernAI backend. Build context: backend/. One process, as the app requires.

FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
RUN useradd --create-home --uid 10001 governai

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .
# /data holds the SQLite database (a volume); /app/logs holds the rotating log file.
RUN mkdir -p /data /app/logs && chown -R governai:governai /data /app/logs

USER governai
EXPOSE 8001

# Ready means the database and Redis answer (the AI model is deliberately not part of it).
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=6 \
  CMD python -c "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8001/readyz', timeout=3).status == 200 else 1)"

# --forwarded-allow-ips "*" trusts the X-Forwarded-For header from any peer. That is safe ONLY because
# this port is never published: the compose file lets just the proxy container reach it.
CMD ["python", "-m", "uvicorn", "api.bootstrap:build_app", "--factory", \
     "--host", "0.0.0.0", "--port", "8001", \
     "--ws-max-size", "4096", "--timeout-graceful-shutdown", "15", \
     "--proxy-headers", "--forwarded-allow-ips", "*"]