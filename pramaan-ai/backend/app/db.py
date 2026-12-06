from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path

import asyncpg

from app.config import Settings

logger = logging.getLogger("apex.db")


async def _init_connection(conn: asyncpg.Connection) -> None:
    # pgvector lives in the `extensions` schema (Supabase convention); the
    # operators must be on the search path for `<=>` and friends to resolve.
    await conn.execute("set search_path to public, extensions")
    await conn.set_type_codec(
        "json",
        encoder=json.dumps,
        decoder=json.loads,
        schema="pg_catalog",
    )
    await conn.set_type_codec(
        "jsonb",
        encoder=json.dumps,
        decoder=json.loads,
        schema="pg_catalog",
    )


async def create_pool(settings: Settings) -> asyncpg.Pool:
    last_error: Exception | None = None
    for attempt in range(1, 16):
        try:
            return await asyncpg.create_pool(
                settings.database_url,
                min_size=1,
                max_size=10,
                command_timeout=45,
                init=_init_connection,
                # Applied as session defaults at connection startup, so the
                # pgvector operators still resolve after asyncpg's DISCARD ALL
                # reset when a pooled connection is reused.
                server_settings={"search_path": "public,extensions"},
            )
        except (OSError, asyncpg.PostgresError) as exc:  # pragma: no cover - startup only
            last_error = exc
            wait = min(attempt * 0.5, 4.0)
            logger.warning("database not ready (attempt %s): %s", attempt, exc)
            await asyncio.sleep(wait)
    raise RuntimeError(f"Could not connect to Postgres at startup: {last_error}")


async def apply_migrations(pool: asyncpg.Pool, directory: Path) -> None:
    files = sorted(await asyncio.to_thread(lambda: list(directory.glob("*.sql"))))
    if not files:
        logger.warning("no migrations found in %s", directory)
        return
    async with pool.acquire() as conn:
        for path in files:
            logger.info("applying migration %s", path.name)
            sql = await asyncio.to_thread(path.read_text, encoding="utf-8")
            await conn.execute(sql)


async def seed_if_empty(pool: asyncpg.Pool, seed_file: Path) -> None:
    if not await asyncio.to_thread(seed_file.exists):
        logger.warning("seed file missing: %s", seed_file)
        return
    async with pool.acquire() as conn:
        count = await conn.fetchval("select count(*) from concepts")
        if count:
            logger.info("seed skipped: %s concepts already present", count)
            return
        logger.info("seeding curriculum from %s", seed_file.name)
        sql = await asyncio.to_thread(seed_file.read_text, encoding="utf-8")
        await conn.execute(sql)


async def init_database(pool: asyncpg.Pool, settings: Settings) -> None:
    if settings.auto_migrate:
        await apply_migrations(pool, settings.migrations_dir)
    if settings.auto_seed:
        await seed_if_empty(pool, settings.seed_file)
