# WaggySoft Games

Source for [waggysoft.net](https://waggysoft.net), deployed with Cloudflare Workers (static assets).

| Path | What |
| --- | --- |
| `/` | Homepage (`index.html`) |
| `/jellybean-jar/` | Jellybean Jar |
| `/nucleus/` | Nucleus |
| `/wordslinger/` | Wordslinger |
| `/leaderboards/` | Public leaderboards for every game |
| `/admin/` | Internal play stats (needs the admin key) |
| `404.html` | Not-found page |
| `assets/` | Logo and favicons |

## Leaderboards and play stats

`src/worker.js` answers `/api/*`; every other address is a plain file. It stores rounds in a
Cloudflare D1 database called `waggysoft` (created on the first deploy, tables created on first use).

- Each game calls `WS.start()` when a round starts and `WS.post()` when it ends (`assets/lb.js`).
  The score and stats are sent when the round ends; the player can only add a name (1–8 characters).
- Players are counted with a random ID kept in the browser. IP addresses are never stored, only a
  hash that changes daily, used to slow down spam.
- The dashboard at `/admin/` needs a secret called `ADMIN_KEY` (Workers & Pages → waggysoftgames →
  Settings → Variables and Secrets → Add → Secret). From there you can hide any leaderboard name.

Every push to `main` redeploys the site. No build step: Cloudflare serves the files as they are.

To add a game, give it its own folder with an `index.html` inside.
