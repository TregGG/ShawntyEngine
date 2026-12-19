#!/bin/bash
# WAL-safe nightly backup of SQLite + uploads, with optional Azure Blob Storage upload.
# Installed to /usr/local/sbin/shawnty-backup and run by shawnty-backup.timer.
set -euo pipefail

DATA=${DATA_DIR:-/var/lib/shawnty}
BACKUP_DIR=${BACKUP_DIR:-/var/backups/shawnty}
RETENTION_DAYS=${RETENTION_DAYS:-14}
# Optional: create /etc/shawnty/backup.env with AZURE_BACKUP_SAS_URL="https://acct.blob.core.windows.net/backups?sv=..."
[[ -f /etc/shawnty/backup.env ]] && . /etc/shawnty/backup.env

install -d -m 0750 "$BACKUP_DIR"
STAMP=$(date -u +%Y%m%d-%H%M%S)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

if [[ -f "$DATA/database.sqlite" ]]; then
    # .backup acquires a safe shared lock and includes WAL transactions atomically
    sqlite3 "$DATA/database.sqlite" ".timeout 10000" ".backup '$TMP/database.sqlite'"
fi
if [[ -d "$DATA/uploads" ]]; then
    cp -a "$DATA/uploads" "$TMP/uploads"
fi

ARCHIVE="$BACKUP_DIR/shawnty-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$TMP" .
chmod 0640 "$ARCHIVE"
echo "Created backup: $ARCHIVE ($(du -h "$ARCHIVE" | awk '{print $1}'))"

# Optional off-box upload to Azure Blob Storage (container SAS URL with write/create permission)
if [[ -n "${AZURE_BACKUP_SAS_URL:-}" ]]; then
    BASE="${AZURE_BACKUP_SAS_URL%%\?*}"
    QUERY="${AZURE_BACKUP_SAS_URL#*\?}"
    DEST="${BASE%/}/shawnty-$STAMP.tar.gz?${QUERY}"
    curl -fsS -X PUT -H "x-ms-blob-type: BlockBlob" --data-binary "@$ARCHIVE" "$DEST" >/dev/null
    echo "Uploaded backup to Azure Blob Storage: shawnty-$STAMP.tar.gz"
fi

# Prune old local archives
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'shawnty-*.tar.gz' -mtime "+$RETENTION_DAYS" -delete
