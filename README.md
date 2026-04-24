# BTD Newsletter Studio

A newsletter-writing studio for **Matthew Brown** (BeingThinkingDoing).

Pick a topic, a format, one or two podcast guests, a working concept — click **Generate draft** and get a newsletter in Matthew's voice, streamed into a live preview.

## What's under the hood

- **Voice corpus**: Matthew's bio + 6 past newsletters + 7 podcast transcripts, bundled at build time.
- **Prompt assembly**: `web/prompt.js` stitches the brief, format rules, voice profile, and selected transcripts into a single prompt engineered for voice fidelity.
- **Generation**: the server (`scripts/serve.mjs`) forwards the prompt to Claude (Sonnet 4.5 by default) and streams the response back via Server-Sent Events.
- **Fallback**: if no `ANTHROPIC_API_KEY` is set, the Generate button hides itself and users can still copy the raw prompt to run it manually in any LLM.

## Running locally

Requires Node 18+.

```bash
npm install              # installs @anthropic-ai/sdk (only dep)
npm run build            # bundles corpus/ → web/data.js
ANTHROPIC_API_KEY=sk-ant-... npm start
```

Open <http://localhost:3000>.

Without the key set, the app still works in copy-prompt mode — useful for inspecting the assembled prompt without burning credits.

## Deploying to Render

1. Push to GitHub (already done: `drgregs/matthews-newsletter-bot`).
2. On Render, **New → Blueprint** → select this repo. Render reads `render.yaml` and provisions the Web Service.
3. In **Environment**, set `ANTHROPIC_API_KEY` to your key from <https://console.anthropic.com>.
4. First deploy takes ~90s. Subsequent pushes to `main` auto-deploy.

Free tier sleeps after 15 min idle (≈15s cold start). Upgrade to Starter ($7/mo) for always-on.

## Demo flow (for Matthew)

1. Pick a **topic** — or click the arrow for a suggestion.
2. Pick a **format** (monthly "Three Things" is default).
3. Pick one or two **guests** — their transcripts feed the prompt.
4. Pick a **working concept** + optional **angle**.
5. Click **Generate draft** — the newsletter streams into the preview pane.
6. Edit the markdown, hit **Copy markdown** or **Copy as HTML**, paste into his publishing tool.

## Tuning the voice

The system prompt lives in `web/prompt.js` — voice rules, quality bar, structural signatures, output format. Edit and redeploy.

**Adding a new past newsletter:** drop the `.md` in `corpus/newsletters/`, add an entry to `NEWSLETTER_META` in `scripts/build-data.mjs`, run `npm run build`.

**Adding a new transcript:** drop the `.txt` in `corpus/transcripts/`, add a guest to `GUEST_META` in the same build script.

## Project structure

```
Matthew's Newsletter App/
├── corpus/                  # source content — edit to change the voice corpus
│   ├── bio/about-matthew.md
│   ├── newsletters/         # past newsletters (.md)
│   └── transcripts/         # podcast transcripts (.txt)
├── samples/                 # pre-generated demo newsletters
├── scripts/
│   ├── build-data.mjs       # bundles corpus/ → web/data.js
│   └── serve.mjs            # static + API server (POST /api/generate)
├── web/
│   ├── index.html
│   ├── styles.css
│   ├── prompt.js            # prompt assembly
│   ├── app.js               # UI + streaming client
│   └── data.js              # (generated, gitignored)
├── render.yaml              # Render Blueprint
└── package.json
```

## Cost notes

- Each newsletter generation: ~$0.10–0.30 (prompt is large due to transcripts).
- Render free tier: free, but cold-starts after idle.
- Optional hardening: add **prompt caching** on the system block to cut cost ~90% after the first call per cache window.

## Rate limiting

Default: 30 generations per hour per IP. Tune via `RATE_LIMIT_PER_HOUR` env var.
