# BTD Newsletter Studio

A newsletter-writing studio for **Matthew Brown** (BeingThinkingDoing).
Local demo build — no API key required.

## What this is

A web app that takes a topic, a format, one or two podcast guests, and a working concept — and assembles a tailored prompt that produces a newsletter draft **indistinguishable from Matthew's own writing**.

The app doesn't call an LLM itself (yet). It builds the perfect prompt, you paste it into Claude / Claude Code, paste the response back, and the app renders it as a finished newsletter.

## Running locally

Requirements: Node 18+ (you have v22, you're fine).

```bash
npm run dev
```

Open <http://localhost:3000>.

That's it. No install step — there are no dependencies.

If you ever change something in `corpus/` (new transcript, new past newsletter), rebuild the bundled data:

```bash
npm run build
```

## Demo flow (for Matthew)

1. **Open** the app at <http://localhost:3000>.
2. **Pick a topic** — or click the circular arrow for a suggestion.
3. **Pick a format** — the monthly "Three Things" is the default and matches his existing voice.
4. **Pick one or two guests** — their full podcast transcript will be bundled into the prompt.
5. **Pick a working concept** (optional) — e.g. "Saying No", "Pre-mortems", etc.
6. **Add a specific angle** (optional) — anything Matthew wants to lead with.
7. Click **Assemble prompt**.
8. Click **Copy prompt** → open Claude (claude.ai or Claude Code) → paste → hit enter.
9. Copy Claude's response → paste into the **Preview draft** box in the app.
10. The newsletter renders beautifully, ready to publish.

## Pre-made samples (to show Matthew *before* generating live)

Two polished sample newsletters live in `samples/`:

- `sample-01-neil-laughton-mission-clarity.md`
- `sample-02-steve-chapman-evidence-vs-story.md`

These were written against the voice profile and real transcripts. Show these first — they demonstrate the bar the tool is aiming for.

## Project structure

```
Matthew's Newsletter App/
├── corpus/                  # source content — edit these to change the voice corpus
│   ├── bio/about-matthew.md
│   ├── newsletters/         # past newsletters (.md) — voice examples
│   └── transcripts/         # podcast transcripts (.txt) — source material
├── samples/                 # pre-generated sample newsletters for demo
├── scripts/
│   ├── build-data.mjs       # bundles corpus/ into web/data.json
│   └── serve.mjs            # tiny local HTTP server
├── web/
│   ├── index.html
│   ├── styles.css
│   ├── prompt.js            # prompt-assembly logic (edit to tune the voice)
│   ├── app.js               # UI + markdown rendering
│   └── data.json            # (generated) bundled corpus
├── package.json
└── README.md
```

## Tuning the voice

If a draft ever drifts from Matthew's tone, the system prompt lives in `web/prompt.js` in the `assemble()` function. Edit the voice rules, examples, or structural instructions there, rerun `npm run dev`, and try again.

If you add **new past newsletters** (Matthew will keep writing), drop them into `corpus/newsletters/` as `.md` files, add an entry to `NEWSLETTER_META` in `scripts/build-data.mjs`, and run `npm run build`.

If you add **new transcripts**, drop the `.txt` into `corpus/transcripts/` and add the guest to `GUEST_META` in the same build script.

## Adding live API generation (later)

When Matthew is ready, we can drop in the Anthropic API to skip the copy/paste step. It's a ~30-line change:

1. Add `@anthropic-ai/sdk` as a dependency.
2. Create `scripts/api.mjs` with a `/api/generate` endpoint that takes `{ system, user }` and returns the draft. Use **prompt caching** on the system block — the corpus is big and static, so caching cuts cost by ~90% after the first call.
3. Replace the "Copy prompt" button with a "Generate" button in `app.js`.

For now, the copy-paste flow is faster to demo and costs nothing.
