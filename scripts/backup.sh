#!/usr/bin/env bash
# Consistent offline-consistent backup: archives RustFS objects first, then pg_dump.
# Writers (server, worker) are paused briefly so no new attachment row can reference
# an object created after the RustFS archive.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PROJECT_NAME="${PROJECT_NAME:-flockai}"
COMPOSE_FILES="${COMPOSE_FILES:-compose.prod.yaml}"
ENV_FILE="${ENV_FILE:-}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups/$STAMP}"

compose_args=(-p "$PROJECT_NAME")
if [[ -n "$ENV_FILE" ]]; then
  compose_args+=(--env-file "$ENV_FILE")
fi
IFS=' ' read -r -a files <<< "$COMPOSE_FILES"
for f in "${files[@]}"; do
  compose_args+=(-f "$f")
done

VOLUME_NAME="${RUSTFS_VOLUME:-${PROJECT_NAME}_rustfs-data}"
docker volume inspect "$VOLUME_NAME" >/dev/null 2>&1 || {
  echo "RustFS volume not found: $VOLUME_NAME" >&2
  exit 1
}

mkdir -p "$BACKUP_DIR"
restarted=0
restart_writers() {
  if [[ "$restarted" -eq 0 ]]; then
    restarted=1
    docker compose "${compose_args[@]}" start server worker >/dev/null || true
  fi
}
trap restart_writers EXIT

echo "Pausing server and worker for a consistent snapshot..."
docker compose "${compose_args[@]}" stop server worker >/dev/null

echo "Archiving RustFS volume ($VOLUME_NAME)..."
docker run --rm -v "$VOLUME_NAME:/source:ro" oven/bun:1.4.5 \
  sh -c 'cd /source && tar -cf - .' > "$BACKUP_DIR/rustfs-data.tar"

echo "Dumping PostgreSQL database (flockai)..."
docker compose "${compose_args[@]}" exec -T postgres \
  pg_dump -U flockai -d flockai -Fc > "$BACKUP_DIR/postgres.dump"

restart_writers

checksum() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1"
  else
    sha256sum "$1"
  fi
}

(
  cd "$BACKUP_DIR"
  checksum postgres.dump > postgres.dump.sha256
  checksum rustfs-data.tar > rustfs-data.tar.sha256
)

cat > "$BACKUP_DIR/manifest.json" <<EOF
{
  "createdAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "project": "$PROJECT_NAME",
  "postgresFormat": "pg_dump-custom",
  "rustfsArchive": "tar-uncompressed"
}
EOF

echo "Backup complete: $BACKUP_DIR"
