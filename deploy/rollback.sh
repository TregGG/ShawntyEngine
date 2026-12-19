#!/bin/bash
# Roll back /opt/shawnty/current to the previous release (or a specific release name).
#   sudo /opt/shawnty/current/deploy/rollback.sh [RELEASE_ID]
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run as root" >&2; exit 1; }

APP=/opt/shawnty
RELEASES=$APP/releases
CURRENT=$(readlink -f "$APP/current" 2>/dev/null || true)

if [[ -n "${1:-}" ]]; then
    TARGET="$RELEASES/$1"
else
    # Pick the newest release that is not the currently active one
    TARGET=""
    while IFS= read -r dir; do
        [[ -n "$dir" && "$dir" != "$CURRENT" ]] || continue
        TARGET="$dir"
        break
    done < <(ls -1dt "$RELEASES"/* 2>/dev/null || true)
fi

[[ -n "$TARGET" && -d "$TARGET" ]] || { echo "No previous release found in $RELEASES" >&2; exit 1; }
[[ -x "$TARGET/release/framework" ]] || { echo "Target release missing binary: $TARGET/release/framework" >&2; exit 1; }

echo "Rolling back: ${CURRENT:-none} -> $TARGET"
ln -sfn "$TARGET" "$APP/current.new"
mv -Tf "$APP/current.new" "$APP/current"
install -o root -g root -m 0755 "$TARGET/deploy/shawnty-game" /usr/local/sbin/shawnty-game
systemctl restart shawnty

for _ in $(seq 20); do
    if curl -fsS http://127.0.0.1:3001/api/health >/dev/null 2>&1; then
        echo "Rollback healthy: $(basename "$TARGET")"
        exit 0
    fi
    sleep 1
done

echo "ERROR: Rolled-back release failed health check!" >&2
journalctl -u shawnty -n 40 --no-pager >&2 || true
exit 1
