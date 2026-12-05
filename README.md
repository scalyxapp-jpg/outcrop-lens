# Outcrop Lens

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**[Try it →](https://scalyxapp-jpg.github.io/outcrop-lens/)**

Point your phone at a rock, plant or object; a Pollinations vision model explains the frame in plain language and suggests three follow-up questions, paid from your own Pollen.

## How it works

1. **Connect** — the Pollinations device flow gives your browser a scoped `sk_` key. The app has no key of its own; nothing is stored in the repo or on a server.
2. **Capture** — `getUserMedia` opens the rear camera (`facingMode: environment`). On desktop you can use a photo file instead. The frame is downscaled to at most 1024 px and encoded as a JPEG data URI.
3. **Explain** — the JPEG is sent inline as an `image_url` part in `POST https://gen.pollinations.ai/v1/chat/completions` with `openai/gpt-5.4-nano`. The reply is cleaned into a short explanation plus three tappable follow-up questions. Tapping one pre-fills the question field for the next look.
4. **Hear it** — optional browser text-to-speech reads the answer aloud.
5. **Field notebook** — every explanation is saved in the browser with a small
   thumbnail. Reopening a saved look, or explaining the exact same frame and
   note again, uses the cached answer and spends **no Pollen**. `Ask the model
again` forces a fresh call when you want one.

The camera frame is never uploaded to an app server or a third-party image host. It leaves the device only inside the Pollinations API request you initiate. Notebook entries stay on your device; the last 20 are kept.

## Paying for it

Every call uses the key you authorised, so the Pollen comes from your own budget. The app requests no app key (`pk_`) and keeps no secret in source; the device code and key live only in the browser tab.

## Run locally

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080/`. Two localhost-only development hooks exist: `?key=sk_yourkey` skips the sign-in round trip, and `?demo=1` shows a sample frame and answer for UI checks. Neither works on the deployed site.

## Tests

```bash
node --test
```

Pure logic only: prompt construction, JSON request shape, response cleanup,
device-flow error handling, and the notebook cache keys and storage limits.

## Stack

Vanilla HTML and ES modules, no build step, no npm dependencies. Camera via `getUserMedia`, answers via the Pollinations chat-completions API.

## License

MIT
