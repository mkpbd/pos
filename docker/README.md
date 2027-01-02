# Enterprise POS in Docker

The whole POS in containers: PostgreSQL 18, Redis 7, the Laravel API (PHP 8.4-FPM), a queue worker, the scheduler
and Nginx serving the built React frontend. The database can be reached from other computers on your local
network (pgAdmin, DBeaver, Excel/Power BI, another app).

| Service | What it runs | Reachable at |
|---|---|---|
| `web` | Nginx: back office `/admin`, storefront `/`, API `/api` | `http://localhost:8088` (this PC) |
| `app` | PHP-FPM; on start: migrations, role refresh, config cache | inside Docker only |
| `worker` | `queue:work redis` | — |
| `scheduler` | `schedule:work` | — |
| `postgres` | PostgreSQL 18, database `pos`, owner `pos_app` | `<this PC's IP>:5433` (LAN), `127.0.0.1:5433` |
| `redis` | Redis (queue, cache, sessions) | inside Docker only |

Data lives in Docker volumes `pos_pgdata`, `pos_redisdata` and `pos_storage` (uploaded files). They survive
`down`, `up` and image rebuilds; only `docker compose down -v` deletes them.

## First start

Needs Docker Desktop (running) and PowerShell 7. From the repository root:

```powershell
pwsh -File docker/scripts/setup.ps1          # build, copy your local DB + uploads, start everything
pwsh -File docker/scripts/allow-lan-db.ps1   # once: firewall rule so other PCs reach port 5433 (asks for admin)
```

`setup.ps1` creates `docker/.env` (random PostgreSQL passwords, `APP_KEY` copied from `backend/.env` — the same key
is required to read the imported two-factor, payment-gateway and SMS secrets), builds the images, copies the
native database `pos` with `pg_dump`/`pg_restore` (only into an empty container database) and the files under
`backend/storage/app`, then starts the stack. `-SkipImport` starts from an empty database instead. Nothing secret is
printed.

## Everyday commands

Run them from the **repository root** (the build context must sit inside the working folder):

```powershell
docker compose -f docker/compose.yaml up -d            # start
docker compose -f docker/compose.yaml ps               # status
docker compose -f docker/compose.yaml logs -f app      # logs (app, worker, web, postgres …)
docker compose -f docker/compose.yaml down             # stop (data kept)
docker compose -f docker/compose.yaml up -d --build    # after pulling new code: rebuild, migrations run on start
docker compose -f docker/compose.yaml exec app php artisan tinker
```

Tip: `$env:COMPOSE_FILE = 'docker/compose.yaml'` in your PowerShell profile lets you drop the `-f`.

## Connecting to the database from another computer

| Setting | Value |
|---|---|
| Host | this PC's LAN address (`ipconfig` → IPv4, e.g. `192.168.211.25`) |
| Port | `5433` (`POS_DB_PORT`) |
| Database | `pos` |
| User | `pos_app` |
| Password | `POS_DB_PASSWORD` in `docker/.env` |
| SSL | off (local network only) |

`pos_app` owns the database: a client can change data, so give it only to people who need that. The
`postgres` superuser (`POS_DB_ADMIN_PASSWORD`) is for administration. Checklist when a connection fails:

1. `docker compose -f docker/compose.yaml ps` shows `postgres` healthy and `0.0.0.0:5433->5432/tcp`.
2. The firewall rule exists: `Get-NetFirewallRule -DisplayName 'Enterprise POS PostgreSQL (Docker)'`.
3. Both computers are on the same subnet (the rule only admits `LocalSubnet`).
4. `Test-NetConnection <ip> -Port 5433` from the other computer.

To keep the database on this PC only, set `POS_DB_BIND=127.0.0.1` in `docker/.env` and run `up -d` again.
Do not forward port 5433 on your router: the internet needs TLS, a firewall allow-list and a separate,
limited role first.

## Opening the back office to the network too

Set `POS_HTTP_BIND=0.0.0.0` and `POS_EXTRA_STATEFUL_DOMAINS=,192.168.211.25:8088` (your IP and port) in
`docker/.env`, run `up -d`, and allow TCP 8088 in the firewall like `allow-lan-db.ps1 -Port 8088`. The
storefront is chosen by host name: `localhost` shows `STOREFRONT_DEFAULT_HOST`; an IP address shows a store only
if that address is added as a storefront domain.

## Courier webhooks over HTTPS

Steadfast and Pathao send delivery updates to `https://<public host>/api/v1/courier-webhooks/<courier id>`. They
need a public HTTPS address; this PC has none, so a Cloudflare Tunnel gives one without opening a port or a
router rule. The tunnel only reaches `webhook-gate`, a small nginx that passes on `POST` to that one path and
answers 404 to everything else, so the back office, the storefront and the rest of the API stay private.

**Permanent (use this for real orders).** Needs a free Cloudflare account and a domain whose DNS is on Cloudflare.

1. Cloudflare dashboard → **Zero Trust → Networks → Tunnels → Create a tunnel** → Cloudflared → name it `pos`.
   Copy the token from the install command (the long string after `--token`).
2. In the tunnel, **Public hostname → Add**: subdomain `hooks`, your domain, service type `HTTP`,
   URL `webhook-gate:8080`.
3. Put the token in `docker/.env`: `CF_TUNNEL_TOKEN=<token>`.
4. Start it: `docker compose -f docker/compose.yaml --profile webhook up -d`
   (check: `docker compose -f docker/compose.yaml --profile webhook logs cloudflared` shows "Registered tunnel
   connection").

**Quick test (no account).** `docker compose -f docker/compose.yaml --profile webhook-quick up -d`, then
`docker compose -f docker/compose.yaml --profile webhook-quick logs cloudflared-quick` and copy the
`https://….trycloudflare.com` address. It changes on every start and has no uptime guarantee; do not give it to
the courier for live orders.

**Tell the courier.** In the back office open **ONLINE STORE → Delivery & payment → Couriers**, edit the courier
and look under **Courier API (optional)**. The **Webhook URL** shown there starts with `http://localhost:8088`;
replace that part with your public address, for example
`https://hooks.example.com/api/v1/courier-webhooks/<courier id>`. Paste it, with the **Webhook token** (Steadfast)
or **Webhook secret** (Pathao) from the same dialog, into the courier's merchant panel. The scheduler's
`orders:courier-sync` still checks statuses every 30 minutes, so a missed webhook is caught later.

Check from outside: `curl -i https://hooks.example.com/admin/` must give 404, and a `POST` to the webhook address
without the token must give 401. Stop the tunnel with `docker compose -f docker/compose.yaml --profile webhook
stop cloudflared webhook-gate`; the default `up -d` never starts these services.

## Notes

- Runs as `APP_ENV=production`, `APP_DEBUG=false`, plain HTTP. Put a TLS proxy in front before any wider use (the
  webhook tunnel above publishes only the courier webhook path).
- The native dev setup (`php artisan serve` on 8080, Vite on 5173, PostgreSQL on 5432) is untouched and can run
  side by side; the two databases are separate copies.
- PDF exports use the image's Chromium. In-app backups are switched off in the container (`POS_BACKUP_ENABLED: "false"`
  in `compose.yaml`; the image has no `pg_dump`); back up with `docker compose -f docker/compose.yaml exec postgres pg_dump -U postgres -Fc -f /tmp/pos.dump pos`
  then `docker compose -f docker/compose.yaml cp postgres:/tmp/pos.dump .` (PowerShell `>` would corrupt the file).
