#!/usr/bin/env python3
"""One-shot, UAT-only transaction cleanup used by the deploy workflow."""

from __future__ import annotations

import os
import re
import stat
import shutil
import subprocess
import uuid
from pathlib import Path, PurePosixPath


APP_DIR = Path("/srv/gms/app")
APP_SERVICES = {"nginx", "frontend", "api-master", "backend-api-auth", "backend-api-inventory"}
EXPECTED_STORAGE = {
    "GMS_STORAGE_HOST_PATH": Path("/srv/gms/storage"),
    "GMS_INVENTORY_STORAGE_HOST_PATH": Path("/srv/gms/inventory-storage"),
}
KEY_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]*(?:/[a-z0-9][a-z0-9_.-]*)+$")


def read_compose_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.lstrip().startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        if value.startswith("'") and value.endswith("'"):
            value = value[1:-1].replace("\\'", "'").replace("\\\\", "\\")
        values[name] = value
    return values


def compose_base() -> list[str]:
    return [
        "docker", "compose", "-p", "gms", "--env-file", str(APP_DIR / ".env"),
        "-f", str(APP_DIR / "docker-compose.yml"), "-f", str(APP_DIR / "docker-compose.uat.yml"),
    ]


def psql(sql: str) -> str:
    command = compose_base() + [
        "exec", "-T", "postgres", "sh", "-c",
        "psql -X -qAt -F '|' -v ON_ERROR_STOP=1 -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\"",
    ]
    result = subprocess.run(command, input=sql, text=True, capture_output=True, check=True, cwd=APP_DIR)
    return result.stdout


def checked_target(root: Path, bucket: str, key: str) -> Path | None:
    if bucket != "files" or not KEY_RE.fullmatch(key) or "\\" in key:
        raise RuntimeError("A transaction attachment had an unsafe bucket or object key; no cleanup was performed.")
    relative = PurePosixPath(key)
    if any(part in ("", ".", "..") for part in relative.parts):
        raise RuntimeError("A transaction attachment had an unsafe object path; no cleanup was performed.")

    root = root.resolve(strict=True)
    base = root / bucket
    target = base.joinpath(*relative.parts)
    if not target.resolve(strict=False).is_relative_to(base):
        raise RuntimeError("A transaction attachment resolved outside its storage bucket; no cleanup was performed.")

    current = base
    for part in relative.parts:
        current = current / part
        try:
            info = current.lstat()
        except FileNotFoundError:
            return None
        if stat.S_ISLNK(info.st_mode):
            raise RuntimeError("A transaction attachment path contains a symbolic link; no cleanup was performed.")
    if not target.is_file():
        raise RuntimeError("A transaction attachment path is not a regular file; no cleanup was performed.")
    return target


def main() -> None:
    if os.geteuid() != 0:
        raise SystemExit("Transaction cleanup must run as the root deployment account.")
    env_path = APP_DIR / ".env"
    if not env_path.is_file():
        raise SystemExit("UAT Compose environment file is missing; no cleanup was performed.")
    env = read_compose_env(env_path)
    if env.get("GMS_PUBLIC_HOST") != "uat.gms-stone.com" or env.get("POSTGRES_DB") != "gms_system":
        raise SystemExit("Transaction cleanup refused: the host or database is not the configured UAT target.")

    storage_roots: dict[str, Path] = {}
    for name, expected in EXPECTED_STORAGE.items():
        configured = Path(env.get(name, ""))
        if configured != expected:
            raise SystemExit(f"Transaction cleanup refused: {name} is not the UAT storage path.")
        if not expected.is_dir() or expected.is_symlink():
            raise SystemExit(f"Transaction cleanup refused: {name} is not a regular storage directory.")
        storage_roots["partner" if name == "GMS_STORAGE_HOST_PATH" else "inventory"] = expected

    subprocess.run(compose_base() + ["config", "--quiet"], cwd=APP_DIR, check=True)
    running = set(subprocess.run(
        compose_base() + ["ps", "--status", "running", "--services"],
        cwd=APP_DIR, check=True, text=True, capture_output=True,
    ).stdout.split())
    if running & APP_SERVICES:
        raise SystemExit("Transaction cleanup refused: application services are still running.")
    if "postgres" not in running:
        raise SystemExit("Transaction cleanup refused: the UAT PostgreSQL service is not running.")

    db_name = psql("SELECT current_database();\n").strip()
    if db_name != "gms_system":
        raise SystemExit("Transaction cleanup refused: PostgreSQL did not report the UAT database.")

    keys = psql((APP_DIR / "docker/maintenance/list-uat-transaction-files.sql").read_text(encoding="utf-8"))
    objects: list[tuple[str, Path]] = []
    seen: set[tuple[str, str]] = set()
    for row in keys.splitlines():
        if not row:
            continue
        parts = row.split("|", 2)
        if len(parts) != 3 or parts[0] not in storage_roots:
            raise SystemExit("Transaction cleanup refused: attachment inventory returned an invalid row.")
        service, bucket, object_key = parts
        identity = (service, object_key)
        if identity in seen:
            continue
        seen.add(identity)
        target = checked_target(storage_roots[service], bucket, object_key)
        if target is not None:
            objects.append((service, target))

    run_id = uuid.uuid4().hex
    moved: list[tuple[Path, Path]] = []
    quarantine_roots: set[Path] = set()
    try:
        for service, target in objects:
            root = storage_roots[service].resolve(strict=True)
            quarantine = root / f".uat-transaction-reset-{run_id}" / "files" / target.relative_to(root / "files")
            quarantine.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            os.replace(target, quarantine)
            moved.append((target, quarantine))
            quarantine_roots.add(root / f".uat-transaction-reset-{run_id}")

        psql((APP_DIR / "docker/maintenance/reset-uat-transactions.sql").read_text(encoding="utf-8"))
    except Exception:
        for original, quarantined in reversed(moved):
            if quarantined.exists():
                original.parent.mkdir(parents=True, exist_ok=True)
                os.replace(quarantined, original)
        for quarantine in quarantine_roots:
            if quarantine.exists():
                shutil.rmtree(quarantine, ignore_errors=True)
        raise

    for quarantine in quarantine_roots:
        shutil.rmtree(quarantine)

    partner_count = sum(1 for service, _ in objects if service == "partner")
    inventory_count = sum(1 for service, _ in objects if service == "inventory")
    print(f"UAT transaction cleanup committed; removed {partner_count} partner and {inventory_count} inventory attachment files.")
    print("Users, authorization/license data, master/setup data, document numbering, and Stock ID issuance history were not targeted.")


if __name__ == "__main__":
    main()
