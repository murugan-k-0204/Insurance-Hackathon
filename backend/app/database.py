from __future__ import annotations

import subprocess
import time
from pathlib import Path
from typing import AsyncGenerator

import psycopg
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


class Base(DeclarativeBase):
    pass


def _wait_until_accepting_connections(timeout_s: float = 90.0) -> None:
    """Block until the server accepts connections (covers crash recovery after an unclean stop)."""
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with psycopg.connect("postgresql://postgres@127.0.0.1:5432/postgres", connect_timeout=2):
                return
        except Exception:
            time.sleep(0.5)


def ensure_postgres_running() -> str:
    """Ensure local PostgreSQL 16 cluster is running on 127.0.0.1:5432 and bancs_velocity exists."""
    raw_pg_uri = settings.sync_database_url.replace("+psycopg", "").replace("+asyncpg", "")
    try:
        with psycopg.connect(raw_pg_uri, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT version();")
                ver = cur.fetchone()[0]
                return ver
    except Exception:
        pass

    backend_dir = settings.backend_dir
    pg_bin = backend_dir / ".venv" / "Lib" / "site-packages" / "pgserver" / "pginstall" / "bin"
    pg_cluster = backend_dir / ".pgcluster"
    pg_cluster.mkdir(parents=True, exist_ok=True)

    initdb_exe = pg_bin / "initdb.exe"
    pg_ctl_exe = pg_bin / "pg_ctl.exe"
    createdb_exe = pg_bin / "createdb.exe"

    if initdb_exe.exists() and not (pg_cluster / "PG_VERSION").exists():
        subprocess.run(
            [str(initdb_exe), "-D", str(pg_cluster), "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-locale"],
            check=True,
            capture_output=True,
        )
        conf_path = pg_cluster / "postgresql.conf"
        with open(conf_path, "a", encoding="utf-8") as f:
            f.write("\nlisten_addresses = '127.0.0.1'\nport = 5432\nmax_connections = 100\n")

    if pg_ctl_exe.exists():
        status = subprocess.run([str(pg_ctl_exe), "-D", str(pg_cluster), "status"], capture_output=True)
        if status.returncode != 0:
            # Keep the server log OUTSIDE the data directory: on Windows the open log handle causes a
            # sharing violation (30s stall) when crash recovery fsyncs every file in the data dir.
            log_dir = backend_dir / ".pglogs"
            log_dir.mkdir(parents=True, exist_ok=True)
            log_file = log_dir / "postgres.log"
            creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
            subprocess.Popen(
                [str(pg_ctl_exe), "-D", str(pg_cluster), "-l", str(log_file), "start"],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=creationflags,
            )
        _wait_until_accepting_connections()

    # Ensure database bancs_velocity exists
    try:
        with psycopg.connect("postgresql://postgres@127.0.0.1:5432/postgres", connect_timeout=3) as conn:
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM pg_database WHERE datname = 'bancs_velocity'")
                if not cur.fetchone():
                    if createdb_exe.exists():
                        subprocess.run(
                            [str(createdb_exe), "-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "bancs_velocity"],
                            check=True,
                            capture_output=True,
                        )
                    else:
                        cur.execute("CREATE DATABASE bancs_velocity")
    except Exception:
        pass

    with psycopg.connect(raw_pg_uri, connect_timeout=5) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT version();")
            return cur.fetchone()[0]


engine = create_async_engine(
    settings.database_url,
    echo=False,
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
