# syntax=docker/dockerfile:1.7

FROM python:3.13-slim AS base
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# --- Build layer: resolve dependencies into a venv -------------------------
FROM base AS builder
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /uvx /bin/
WORKDIR /app
ENV UV_PROJECT_ENVIRONMENT=/opt/venv
COPY pyproject.toml uv.lock* ./
RUN uv sync --no-dev --no-install-project

# --- Runtime ---------------------------------------------------------------
FROM base AS runtime
RUN groupadd --system --gid 1001 aegis \
    && useradd --system --uid 1001 --gid aegis --create-home aegis
WORKDIR /app

COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY --chown=aegis:aegis app ./app
COPY --chown=aegis:aegis alembic ./alembic
COPY --chown=aegis:aegis alembic.ini ./alembic.ini
COPY --chown=aegis:aegis pyproject.toml ./

USER aegis
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=2).status == 200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
