#!/bin/bash
# Uploads this checkout to the VM and deploys an atomic release.
#   ./deploy/deploy.sh azureuser@my-name.westeurope.cloudapp.azure.com
set -euo pipefail
TARGET=${1:?usage: deploy.sh USER@HOST}
cd "$(dirname "$0")/.."
[[ -f external/glm/glm/glm.hpp && -f external/enet/host.c ]] || git submodule update --init

SHA=$(git rev-parse --short HEAD 2>/dev/null || echo "manual")
RELEASE_ID=${RELEASE_ID:-"$(date -u +%Y%m%d-%H%M%S)-${SHA}"}
DOMAIN=${DOMAIN:-"${TARGET#*@}"}

ssh "$TARGET" 'command -v rsync >/dev/null || (sudo apt-get update -q && sudo apt-get install -qy rsync); mkdir -p shawnty-src'
rsync -az --delete --exclude .git --exclude node_modules --exclude dist --exclude venv --exclude /obj --exclude /bin \
    --exclude /release --exclude /asan --exclude '*.log' --exclude logs.txt --exclude .env --exclude 'database.sqlite*' \
    --exclude /cloud/backend/uploads --exclude /cloud/backend/runtime ./ "$TARGET:shawnty-src/"

SSH_OPTS=()
[[ -t 0 && -t 1 ]] && SSH_OPTS+=(-t)
ssh "${SSH_OPTS[@]}" "$TARGET" "sudo DOMAIN='$DOMAIN' RELEASE_ID='$RELEASE_ID' bash shawnty-src/deploy/setup-vm.sh"
