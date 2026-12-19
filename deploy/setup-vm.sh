#!/bin/bash
# Sets up or atomically updates ShawntyEngine Cloud on one Debian 12 / Ubuntu VM.
# Builds into /opt/shawnty/releases/<RELEASE_ID> before flipping /opt/shawnty/current,
# and automatically rolls back if the post-deploy health check fails.
#   sudo DOMAIN=mygame.westeurope.cloudapp.azure.com [RELEASE_ID=20261219-abc123] ./deploy/setup-vm.sh
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run as root" >&2; exit 1; }
: "${DOMAIN:?Set DOMAIN to the public DNS name of this VM}"
[[ $DOMAIN =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Bad DOMAIN" >&2; exit 1; }
SRC=$(cd "$(dirname "$0")/.." && pwd)
APP=/opt/shawnty
RELEASES=$APP/releases
CURRENT=$APP/current
DATA=/var/lib/shawnty
NODE_MAJOR=24
KEEP_RELEASES=${KEEP_RELEASES:-5}

RELEASE_ID=${RELEASE_ID:-"$(date -u +%Y%m%d-%H%M%S)"}
[[ $RELEASE_ID =~ ^[A-Za-z0-9._-]{1,80}$ ]] || { echo "Bad RELEASE_ID" >&2; exit 1; }
REL="$RELEASES/$RELEASE_ID"

# Limits for each game, and how many fit on this VM. Override through the environment.
GAME_CPU=${GAME_CPU:-50%}
mem_mb=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
cpus=$(nproc)

# On 1 GiB free-tier VMs (e.g. B2ats_v2 / B1s), add a 2 GiB swapfile for C++/Vite builds
# and use tighter per-game memory limits so editor + Caddy + games fit comfortably.
if (( mem_mb < 1600 )); then
    if [[ ! -f /swapfile ]]; then
        fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
        chmod 600 /swapfile
        mkswap /swapfile >/dev/null
    fi
    swapon /swapfile 2>/dev/null || true
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    GAME_MEMORY_MB=${GAME_MEMORY_MB:-256}
    games_mem_mb=$(( mem_mb > 600 ? mem_mb - 340 : 256 ))
    BACKEND_MEM_MAX=${BACKEND_MEM_MAX:-480M}
    MAKE_JOBS=1
else
    GAME_MEMORY_MB=${GAME_MEMORY_MB:-384}
    # Leave 1 GB of memory and a quarter of the CPU for the OS, editor and database
    games_mem_mb=$(( mem_mb - 1024 ))
    BACKEND_MEM_MAX=${BACKEND_MEM_MAX:-900M}
    MAKE_JOBS=$cpus
fi
(( games_mem_mb >= GAME_MEMORY_MB )) || { echo "This VM is too small: needs at least $((450 + GAME_MEMORY_MB)) MB" >&2; exit 1; }
games_cpu=$(( cpus * 75 ))
MAX_GAME_SERVERS=${MAX_GAME_SERVERS:-$(( games_mem_mb / GAME_MEMORY_MB ))}
(( MAX_GAME_SERVERS >= 1 )) || MAX_GAME_SERVERS=1
(( MAX_GAME_SERVERS <= 20 )) || MAX_GAME_SERVERS=20   # matches the 20 ports opened in create-vm.sh

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy build-essential pkg-config libglfw3-dev libgl1-mesa-dev libfreetype6-dev libcurl4-openssl-dev \
    python3-dev pybind11-dev python3-pybind11 imagemagick caddy nftables rsync curl xz-utils sudo openssl sqlite3

case $(uname -m) in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) echo "Unsupported CPU" >&2; exit 1 ;; esac
if ! node --version 2>/dev/null | grep -q "^v$NODE_MAJOR\."; then
    tmp=$(mktemp -d)
    url=https://nodejs.org/dist/latest-v$NODE_MAJOR.x
    curl -fsSL "$url/SHASUMS256.txt" -o "$tmp/sums"
    tarball=$(awk '{print $2}' "$tmp/sums" | grep "linux-$arch.tar.xz$")
    curl -fsSL "$url/$tarball" -o "$tmp/$tarball"
    (cd "$tmp" && grep " $tarball\$" sums | sha256sum -c -)
    tar -xJf "$tmp/$tarball" -C /usr/local --strip-components=1 --no-same-owner
    rm -rf "$tmp"
fi

id shawnty >/dev/null 2>&1 || useradd --system --home-dir $DATA --shell /usr/sbin/nologin shawnty
id shawnty-game >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin shawnty-game
install -d -o shawnty -g shawnty -m 0750 $DATA
install -d -m 0755 /etc/shawnty /var/empty /var/empty/shawnty $APP $RELEASES /var/backups/shawnty

# Remember the previously active release so we can roll back automatically on failure
PREV_REL=$(readlink -f "$CURRENT" 2>/dev/null || true)

# Build the new release cleanly while the previous version keeps serving traffic!
rm -rf "$REL"
install -d -m 0755 "$REL"
cleanup_failed_release() {
    echo "Build failed for release $RELEASE_ID; leaving previous release untouched." >&2
    rm -rf "$REL"
}
trap cleanup_failed_release ERR

rsync -a --delete --chown=root:root --exclude .git --exclude node_modules --exclude /obj --exclude /bin --exclude /release \
    --exclude 'database.sqlite*' --exclude /cloud/backend/uploads --exclude /cloud/backend/runtime --exclude .env "$SRC/" "$REL/"
(cd "$REL" && make -j"$MAKE_JOBS" BUILD=release)
(cd "$REL/cloud/frontend" && npm ci && npm run build)
(cd "$REL/cloud/backend" && npm ci --omit=dev)
chmod -R go+rX "$REL"
trap - ERR

# Settings. The secret is generated once and kept across updates.
if [[ ! -f /etc/shawnty/secret.env ]]; then
    (umask 077; echo "JWT_SECRET=$(openssl rand -hex 32)" > /etc/shawnty/secret.env)
fi
cat > /etc/shawnty/backend.env <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=3001
TRUST_PROXY=1
DATA_DIR=$DATA
ENGINE_BIN=$CURRENT/release/framework
GAME_SERVERS_ENABLED=true
GAME_LAUNCHER=systemd
PUBLIC_GAME_HOST=$DOMAIN
GAME_PORT_BASE=7777
RELOAD_PORT_BASE=9091
MAX_GAME_SERVERS=$MAX_GAME_SERVERS
EOF
cat > /etc/shawnty/games.conf <<EOF
DATA_DIR=$DATA
ENGINE_BIN=$CURRENT/release/framework
GAME_PORT_BASE=7777
RELOAD_PORT_BASE=9091
MAX_GAME_SERVERS=$MAX_GAME_SERVERS
GAME_CPU=$GAME_CPU
GAME_MEMORY=${GAME_MEMORY_MB}M
EOF

install -o root -g root -m 0755 "$REL/deploy/shawnty-game" /usr/local/sbin/shawnty-game
install -o root -g root -m 0755 "$REL/deploy/backup.sh" /usr/local/sbin/shawnty-backup
install -o root -g root -m 0755 "$REL/deploy/rollback.sh" /usr/local/sbin/shawnty-rollback

cat > /etc/sudoers.d/shawnty.new <<'EOF'
shawnty ALL=(root) NOPASSWD: /usr/local/sbin/shawnty-game
EOF
chmod 0440 /etc/sudoers.d/shawnty.new
visudo -cf /etc/sudoers.d/shawnty.new
mv /etc/sudoers.d/shawnty.new /etc/sudoers.d/shawnty

# Games may answer players but never open connections: not to localhost, the internet,
# or the Azure metadata service.
cat > /etc/nftables.conf <<EOF
#!/usr/sbin/nft -f
table inet shawnty
delete table inet shawnty
table inet shawnty {
    chain output {
        type filter hook output priority 0; policy accept;
        meta skuid $(id -u shawnty-game) ct state established,related accept
        meta skuid $(id -u shawnty-game) counter reject
    }
}
EOF
systemctl enable nftables
systemctl restart nftables

# Ceiling for all games together
cat > /etc/systemd/system/shawnty-games.slice <<EOF
[Unit]
Description=Shawnty game servers

[Slice]
CPUQuota=${games_cpu}%
CPUWeight=50
MemoryMax=${games_mem_mb}M
MemorySwapMax=0
TasksMax=1024
EOF

cat > /etc/systemd/system/shawnty.service <<EOF
[Unit]
Description=Shawnty cloud editor
After=network-online.target nftables.service
Wants=network-online.target

[Service]
User=shawnty
WorkingDirectory=$CURRENT/cloud/backend
EnvironmentFile=/etc/shawnty/backend.env
EnvironmentFile=/etc/shawnty/secret.env
ExecStartPre=+-/usr/local/sbin/shawnty-game stop-all
ExecStart=/usr/local/bin/node server.js
ExecStopPost=+-/usr/local/sbin/shawnty-game stop-all
Restart=always
RestartSec=3
UMask=0022
CPUWeight=200
MemoryMax=$BACKEND_MEM_MAX
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=full
# NoNewPrivileges must stay off: the backend starts games through sudo

[Install]
WantedBy=multi-user.target
EOF

# Nightly SQLite + uploads backup timer
cat > /etc/systemd/system/shawnty-backup.service <<EOF
[Unit]
Description=ShawntyEngine nightly database and uploads backup

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/shawnty-backup
EOF

cat > /etc/systemd/system/shawnty-backup.timer <<EOF
[Unit]
Description=Run ShawntyEngine backup daily

[Timer]
OnCalendar=daily
RandomizedDelaySec=15m
Persistent=true

[Install]
WantedBy=timers.target
EOF

cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
    encode gzip
    reverse_proxy 127.0.0.1:3001
}
EOF

# Atomically switch /opt/shawnty/current symlink to the newly built release
ln -sfn "$REL" "$APP/current.new"
mv -Tf "$APP/current.new" "$CURRENT"

systemctl daemon-reload
systemctl enable shawnty caddy shawnty-backup.timer
systemctl start shawnty-backup.timer
systemctl restart shawnty caddy

# Health check with automatic rollback to PREV_REL if the new release fails to come up
HEALTHY=0
for _ in $(seq 20); do
    if curl -fsS http://127.0.0.1:3001/api/health >/dev/null 2>&1; then
        HEALTHY=1
        break
    fi
    sleep 1
done

if [[ $HEALTHY -ne 1 ]]; then
    echo "ERROR: Release $RELEASE_ID failed /api/health!" >&2
    journalctl -u shawnty -n 40 --no-pager >&2 || true
    if [[ -n "$PREV_REL" && -d "$PREV_REL" && "$PREV_REL" != "$REL" ]]; then
        echo "Rolling back automatically to $(basename "$PREV_REL")..." >&2
        ln -sfn "$PREV_REL" "$APP/current.new"
        mv -Tf "$APP/current.new" "$CURRENT"
        install -o root -g root -m 0755 "$PREV_REL/deploy/shawnty-game" /usr/local/sbin/shawnty-game
        systemctl restart shawnty
    fi
    exit 1
fi

# Prune older releases, keeping the newest KEEP_RELEASES
mapfile -t all_releases < <(ls -1dt "$RELEASES"/* 2>/dev/null || true)
if (( ${#all_releases[@]} > KEEP_RELEASES )); then
    for old in "${all_releases[@]:KEEP_RELEASES}"; do
        [[ "$old" == "$REL" ]] && continue
        rm -rf "$old"
    done
fi

echo "Ready: https://$DOMAIN (release $RELEASE_ID) - up to $MAX_GAME_SERVERS games, each $GAME_CPU of a CPU and ${GAME_MEMORY_MB} MB; ${games_cpu}% CPU and ${games_mem_mb} MB in total"
