# WaggySoft Games

Source for [waggysoft.net](https://waggysoft.net), deployed with Cloudflare Workers (static assets).

| Path | What |
| --- | --- |
| `/` | Homepage (`index.html`) |
| `/jellybean-jar/` | Jellybean Jar |
| `/nucleus/` | Nucleus |
| `404.html` | Not-found page |
| `assets/` | Logo and favicons |

Every push to `main` redeploys the site. No build step: Cloudflare serves the files as they are.

To add a game, give it its own folder with an `index.html` inside.
