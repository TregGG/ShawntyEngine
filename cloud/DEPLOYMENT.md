# Deploying to one Azure VM

**First deployment: work through [deploy/PRE_DEPLOY.md](../deploy/PRE_DEPLOY.md).**

The editor, database and every game server run on one Debian 12 VM.

```bash
az login
./deploy/create-vm.sh my-unique-name westeurope Standard_B2s   # creates the VM: billing starts
./deploy/deploy.sh azureuser@my-unique-name.westeurope.cloudapp.azure.com
```

Run `deploy.sh` again to update; it builds into `/opt/shawnty/releases/<RELEASE_ID>` before
flipping `/opt/shawnty/current` atomically and rolls back automatically if `/api/health` fails.
To roll back manually at any time: `sudo /usr/local/sbin/shawnty-rollback [RELEASE_ID]`.
Without local Azure CLI, run `create-vm.sh` in Cloud Shell with `SSH_FROM=<your IP>/32` and your own SSH key.

## Automatic GitHub Actions CI/CD

Pushes to `production` run `.github/workflows/ci-deploy.yml`:
1. **Test job:** builds C++ (debug + release), runs `--server --test`, runs `make BUILD=asan nettest`, lints & builds the React frontend, and runs the full Node + sandboxed game-server backend test suite.
2. **Deploy job (only if all tests pass on `production`):** syncs the repo to the VM, builds a fresh atomic release in `/opt/shawnty/releases/<timestamp>-<sha>`, flips `/opt/shawnty/current`, restarts `shawnty`, verifies `https://$DOMAIN/api/health`, and automatically rolls back if health fails.

### Required GitHub Repository Secrets
Add these under **GitHub → Settings → Secrets and variables → Actions**:
- `DEPLOY_HOST` — VM public hostname or IP (e.g. `mygame.westeurope.cloudapp.azure.com`)
- `DEPLOY_SSH_KEY` — Private SSH key authorized for `DEPLOY_USER` on the VM (generate a dedicated keypair with `ssh-keygen -t ed25519 -f shawnty_deploy -N ""` and append `shawnty_deploy.pub` to `~/.ssh/authorized_keys` on the VM)
- `DEPLOY_USER` *(optional, default `azureuser`)* — SSH username with passwordless `sudo`
- `DEPLOY_DOMAIN` *(optional, default `DEPLOY_HOST`)* — Public HTTPS domain served by Caddy
- `DEPLOY_PORT` *(optional, default `22`)* — SSH port
- `DEPLOY_SSH_KNOWN_HOSTS` *(optional)* — Output of `ssh-keyscan -H <DEPLOY_HOST>` to pin the VM host key

> **Firewall note:** `create-vm.sh` restricts port 22 to your IP (`SSH_FROM`). For GitHub-hosted runners to SSH into the VM, allow SSH from GitHub Actions (or set `SSH_FROM=0.0.0.0/0` with **SSH key-only auth** / `PasswordAuthentication no` in `/etc/ssh/sshd_config`), or install a GitHub self-hosted runner on the VM.

## Nightly Backups

`setup-vm.sh` installs `/usr/local/sbin/shawnty-backup` and enables `shawnty-backup.timer` (daily).
It performs a WAL-safe `sqlite3 .backup` of `/var/lib/shawnty/database.sqlite` plus `uploads/`,
writes compressed archives to `/var/backups/shawnty` (14-day retention), and optionally uploads
them to Azure Blob Storage if you create `/etc/shawnty/backup.env`:

```bash
AZURE_BACKUP_SAS_URL="https://<account>.blob.core.windows.net/<container>?<sas-token>"
```

| | Limit |
|---|---|
| One game | 50% of one CPU, 384 MB, 32 threads, 12 hours (`GAME_CPU`, `GAME_MEMORY_MB`) |
| All games together | 75% of the CPUs, all memory except 1 GB |
| Number of games | As many as fit in that memory, at most 20 (`MAX_GAME_SERVERS`) |

To change these, run `setup-vm.sh` on the VM with the variables set. Each game is a systemd
unit (`systemctl status 'shawnty-game-*'`, `systemd-cgtop`) under its own user, and cannot see
the database or secrets. A firewall rule lets games answer players but not open connections.
Games stop after five minutes without players and restart when the project is next opened.

Players enter `host:port/CODE` in the game client, or run `framework --connect host:port/CODE`.
The editor toolbar shows the address. The code can be replaced with `POST /api/projects/ID/join-code`.
Game traffic, including the code, is not encrypted. Player login will replace codes later.

The server sends players the project's data files, never scripts. Saving in the editor updates
connected players; a change with a script error is rejected and shown in the editor console.
To check a server without a window: `framework --probe host:port/CODE --seconds 5`.

Logs: `journalctl -u shawnty`. Back up `/var/lib/shawnty`. Health check: `/api/health`.

## Accounts

```bash
sudo -u shawnty env $(sudo cat /etc/shawnty/backend.env /etc/shawnty/secret.env | xargs) \
    sh -c 'cd /opt/shawnty/cloud/backend && node admin.js list-users'
```

Other commands: `reset-password EMAIL|--all` (prints a new password and signs the user out) and
`rotate-token PROJECT_ID|--all`.

## Moving an existing database

`database.sqlite` is no longer tracked by git. **Pulling that commit deletes the file
from any other checkout that still tracks it.** On a live host, before pulling:

```bash
sudo mkdir -p /var/lib/shawnty        # owned by the service user
cp -p cloud/backend/database.sqlite /var/lib/shawnty/
cp -rp cloud/backend/uploads /var/lib/shawnty/
```

## Development game servers

`GAME_SERVERS_ENABLED=true` with the default `GAME_LAUNCHER=bwrap` needs `bwrap` and `prlimit`.
That mode does **not** limit CPU or block outgoing connections. Don't use it on a public host.

## Tests

```bash
cd cloud/backend && npm test
./bin/framework --server --test    # from the repository root
make BUILD=asan nettest            # sync and packet fuzzing under sanitizers
tools/netbench.sh                  # traffic and lag measurements (make BUILD=release first)
```
