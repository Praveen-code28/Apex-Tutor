# ── Apex Tutor backend image ────────────────────────────────────────────
# Build context is the repository root so the image can also carry the SQL
# migrations and seed file the API applies at startup.
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_DEFAULT_TIMEOUT=120 \
    PIP_RETRIES=10

WORKDIR /srv/apex-tutor

# Install dependencies from pyproject (the wheel also contains `app`).
COPY backend/pyproject.toml backend/pyproject.toml
COPY backend/app backend/app
RUN pip install ./backend

COPY backend/scripts backend/scripts
COPY supabase supabase

WORKDIR /srv/apex-tutor/backend
# Import the source tree, not the copy installed in site-packages, so
# PROJECT_ROOT resolves to /srv/apex-tutor and the migrations are found.
ENV PYTHONPATH=/srv/apex-tutor/backend \
    APP_ENV=production \
    API_PORT=8000 \
    MIGRATIONS_DIR=/srv/apex-tutor/supabase/migrations \
    SEED_FILE=/srv/apex-tutor/supabase/seed.sql

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=4)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
