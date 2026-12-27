# Deploy

The site is static: GitHub Pages serves it, and tables run in the browsers of the
people playing. `.github/workflows/pages.yml` checks, builds and publishes it on
every push to `main` (or by hand from the Actions tab).

Once, in the repository's Settings → Pages: set **Source** to **GitHub Actions**.
Pages needs a public repository, or a paid GitHub plan for a private one.

`npm run build:pages` makes the same site in `client/dist-pages`; any static host
with https will do, in a folder or at the root. If it moves, change the preview
image's address in `client/index.html`.

The site keeps itself on the device (`client/sw.js`, written into each build with the list of
its files). The page always comes from the network when there is one, so a push reaches
everyone on their next load. `npm run test:pwa` checks that, and playing offline.

## How a table works without a server

- The browser that made the link **hosts**: it runs the server's own game code
  (`server/src/game.ts`) and holds the deal. Friends' browsers connect to it over
  WebRTC (`client/src/lib/p2p.ts`).
- Browsers can't find each other alone. The public [PeerJS](https://peerjs.com)
  broker introduces them by the table's random id, and sees their addresses; the
  game itself doesn't pass through it. A build with `VITE_BROKER=host:port` uses
  another broker.
- Some networks refuse direct connections (mobile data, strict routers). Only a TURN
  relay, which carries the encrypted traffic, gets through those, and PeerJS's free ones
  no longer exist. Name one in the repository secret `VITE_TURN`, as
  `turn:host:port[,turns:host:port]|user|password`; it ends up in the published page, so
  use a key with a limit on it. Without one, that friend is told the network can't
  reach the host.
- The table lives in the host's tab. If the host reloads, it comes back as it was
  and friends reconnect. While the host is away, or their phone is asleep, the
  table waits. It is kept in that browser for two days.
- The host's browser knows every tile, so a host who goes looking can cheat. Play
  with people you trust to host.
- Players' addresses are visible to the host, as in any direct connection.

## With a server instead

`npm run build:client && npm start` still runs everything from one Node process over
WebSockets (`Dockerfile` does the same). There the server holds the deal, so nobody
can look. Set `DATA_DIR` to keep tables across restarts. Tunables: `CLOCK_BASE_MS`,
`CLOCK_BANK_MS`, `AWAY_AFTER`, `AWAY_DISCONNECT_MS`, `RESULT_MS`, `BOT_MIN_MS`.
