# Deploy

The app is one Node process that serves the built client and the game WebSocket.
It is deploy-ready; everything below the final `fly deploy` has been verified
in-sandbox (served client loads over WS with zero console errors; the live server
plays a full game to completion). The only steps that need *your* account/machine
are the three commands in step 2.

## 0. One-time: install the Fly CLI

```bash
curl -L https://fly.io/install.sh | sh     # adds flyctl to ~/.fly/bin
export FLYCTL_INSTALL="$HOME/.fly"
export PATH="$FLYCTL_INSTALL/bin:$PATH"     # add to your shell profile too
fly version                                 # confirm
```

## 1. Authenticate (interactive — only you can do this)

```bash
fly auth login        # opens a browser; sign up / log in to your Fly account
```

## 2. Launch + deploy

```bash
cd /path/to/mahjong
fly launch --no-deploy   # detects fly.toml + Dockerfile; pick an app name/region
fly deploy               # builds the image on Fly's REMOTE builders (no local Docker needed)
```

`fly deploy` reads `Dockerfile` (multi-stage: `npm ci` → `npm run build:client` →
start) and `fly.toml` (internal port 8080, one warm machine so paused in-memory
games survive). When it finishes:

```bash
fly open                 # opens https://<app>.fly.dev
fly logs                 # tail server logs
```

Share `https://<app>.fly.dev/#<anything>` with three friends — the game starts
when four join.

## Notes / troubleshooting

- **WebSockets:** `[http_service]` on port 8080 handles WS automatically on Fly;
  the client connects to `wss://<host>/ws` based on `window.location`, so no extra
  config is needed.
- **Keep games alive:** `fly.toml` sets `auto_stop_machines = false` +
  `min_machines_running = 1` so a paused game isn't lost when idle. If you prefer
  scale-to-zero (cheaper, but drops in-memory games on stop), flip those — SQLite
  persistence would be the follow-up to make scale-to-zero safe.
- **Env vars** (optional): `CLAIM_MS` (claim-window timeout, default 8000),
  `HAND_END_MS` (result pause, default 7000), `DATA_DIR` (snapshot dir). Set with
  `fly secrets set KEY=value` or in `fly.toml [env]`.
- **Build fails on `npm ci`:** ensure `package-lock.json` is committed (it is) and
  matches `package.json`.
- **Paste me any error** from `fly deploy` and I'll fix it with you.

## Verifying locally first (optional)

```bash
npm ci && npm run build:client
npm start                                   # serves on :8787
node tools/verify-prod.mjs http://localhost:8787    # browser smoke (needs chromium)
```
