#!/usr/bin/env bash
# Restores a backup into a FRESH database and/or FRESH RustFS volume by default.
# Refuses to overwrite non-empty targets unless explicitly forced with --force-target.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PROJECT_NAME="${PROJECT_NAME:-flockai}"
COMPOSE_FILES="${COMPOSE_FILES:-compose.prod.yaml}"
ENV_FILE="${ENV_FILE:-}"
BACKUP_DIR="${BACKUP_DIR:-}"
TARGET_DB_NAME="${TARGET_DB_NAME:-flockai_restore}"
TARGET_RUSTFS_VOLUME="${TARGET_RUSTFS_VOLUME:-${PROJECT_NAME}_rustfs_restore}"
[[ "$TARGET_DB_NAME" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]] || { echo "Invalid TARGET_DB_NAME" >&2; exit 2; }
[[ "$TARGET_RUSTFS_VOLUME" =~ ^[a-zA-Z0-9_.-]+$ ]] || { echo "Invalid TARGET_RUSTFS_VOLUME" >&2; exit 2; }
FORCE_TARGET=0

usage() {
  echo "Usage: BACKUP_DIR=<dir> $0 --yes [--force-target]" >&2
  exit 2
}

for arg in "$@"; do
  case "$arg" in
    --yes) CONFIRMED=1 ;;
    --force-target) FORCE_TARGET=1 ;;
    *) usage ;;
  esac
done
[[ "${CONFIRMED:-0}" == "1" ]] || usage
[[ -n "$BACKUP_DIR" && -f "$BACKUP_DIR/postgres.dump" && -f "$BACKUP_DIR/rustfs-data.tar" ]] || usage

if [[ -f "$BACKUP_DIR/postgres.dump.sha256" ]]; then
  echo "Verifying backup checksums..."
  (cd "$BACKUP_DIR" && { shasum -a 256 -c postgres.dump.sha256 rustfs-data.tar.sha256 2>/dev/null || sha256sum -c postgres.dump.sha256 rustfs-data.tar.sha256; }) >/dev/null
fi

compose_args=(-p "$PROJECT_NAME")
if [[ -n "$ENV_FILE" ]]; then
  compose_args+=(--env-file "$ENV_FILE")
fi
IFS=' ' read -r -a files <<< "$COMPOSE_FILES"
for f in "${files[@]}"; do
  compose_args+=(-f "$f")
done

postgres_cid="$(docker compose "${compose_args[@]}" ps -q postgres)"
[[ -n "$postgres_cid" ]] || { echo "Target project postgres is not running" >&2; exit 1; }

if [[ "$FORCE_TARGET" -eq 0 ]]; then
  exists="$(docker compose "${compose_args[@]}" exec -T postgres psql -U flockai -d postgres -At -c "SELECT 1 FROM pg_database WHERE datname = '$TARGET_DB_NAME'")"
  if [[ "$exists" == "1" ]]; then
    tables="$(docker compose "${compose_args[@]}" exec -T postgres psql -U flockai -d "$TARGET_DB_NAME" -At -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'flockai'")"
    if [[ "$tables" != "0" ]]; then
      echo "Refusing to restore into non-empty database $TARGET_DB_NAME without --force-target" >&2
      exit 1
    fi
  fi
  if docker volume inspect "$TARGET_RUSTFS_VOLUME" >/dev/null 2>&1; then
    non_empty="$(docker run --rm -v "$TARGET_RUSTFS_VOLUME:/source:ro" oven/bun:1.4.5 sh -c 'ls -A /source | head -n 1')"
    if [[ -n "$non_empty" ]]; then
      echo "Refusing to overwrite non-empty RustFS volume $TARGET_RUSTFS_VOLUME without --force-target" >&2
      exit 1
    fi
  fi
fi

echo "Preparing target database: $TARGET_DB_NAME"
docker compose "${compose_args[@]}" exec -T postgres psql -U flockai -d postgres -c \
  "DROP DATABASE IF EXISTS \"$TARGET_DB_NAME\" WITH (FORCE)" >/dev/null
docker compose "${compose_args[@]}" exec -T postgres createdb -U flockai -O flockai "$TARGET_DB_NAME"

echo "Restoring PostgreSQL dump..."
docker compose "${compose_args[@]}" exec -T postgres \
  pg_restore -U flockai -d "$TARGET_DB_NAME" --no-owner --role=flockai \
  < "$BACKUP_DIR/postgres.dump"

echo "Preparing fresh RustFS volume: $TARGET_RUSTFS_VOLUME"
docker volume create "$TARGET_RUSTFS_VOLUME" >/dev/null
docker run --rm -v "$TARGET_RUSTFS_VOLUME:/target" -v "$BACKUP_DIR:/backup:ro" \
  oven/bun:1.4.5 sh -c 'cd /target && tar -xf /backup/rustfs-data.tar'

echo "Restored row counts in $TARGET_DB_NAME:"
docker compose "${compose_args[@]}" exec -T postgres psql -U flockai -d "$TARGET_DB_NAME" -At -c \
  "SELECT 'users=' || (SELECT count(*) FROM flockai.users) || ' messages=' || (SELECT count(*) FROM flockai.messages) || ' attachments=' || (SELECT count(*) FROM flockai.attachments)"

echo "Restore complete into isolated targets. Point a test server at $TARGET_DB_NAME and mount $TARGET_RUSTFS_VOLUME to verify."
