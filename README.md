# shchn

Turns live speech, requirements text or source code into a YAML model of entities, their properties and the relations between them. The model is updated while the input is still coming in: talk about a data structure and watch it take shape.

```yaml
entities:
  Client:
    properties:
      name: {}
      email: {}
      orders: { ref: Order, many: true }
  Order:
    properties:
      client: { ref: Client }
      total: {}
      items: { ref: OrderItem, many: true }
```

A property with `ref` is a relation to another entity, like a foreign key; `many: true` means it holds several. Types are ignored for now.

## Setup

Needs Node 22+, and ffmpeg for live mode (macOS: `brew install ffmpeg`). On macOS the microphone is read by a small Swift helper (`native/mic-capture.swift`, built on first use with the Xcode command line tools), because ffmpeg's macOS capture loses about 6% of the audio and drifts behind. Use `./shchn mic` to check levels and pick `--channel` on a multi-input interface, and keep the interface at 48 kHz: at 192 kHz capture breaks. If live mode misbehaves, see [docs/debugging.md](docs/debugging.md).

```bash
npm install
cp .env.example .env
```

Then fill in `.env`: `ANTHROPIC_API_KEY`, plus `SONIOX_API_KEY` (default) or `DEEPGRAM_API_KEY` for live speech. `npm run set-key` (or `npm run set-key -- SONIOX_API_KEY`) asks for a key with hidden input and writes it to `.env`, keeping it out of shell history; for the Anthropic key it also checks that the key works. On macOS the terminal app asks for microphone access the first time.

## Usage

```bash
# Talk; the model updates as you speak. Ctrl+C to stop.
./shchn live --view

# Simulate a live session from a transcript, then score the result.
./shchn replay examples/tracker.ru.txt --view --expect examples/tracker.ru.expected.yaml

# Requirements documents or code.
./shchn file docs/requirements.md src/models/*.ts

# Any text stream, e.g. another transcriber.
some-transcriber | ./shchn stdin
```

Every session writes:

- `model.yaml`, rewritten on each change (atomically, so editors and `watch cat model.yaml` never see half a file).
- `model.ops.jsonl`, every edit with the text it came from and the timing of each call.
- `model.transcript.txt` for `live` and `stdin` sessions, so a real session can be replayed later with other settings.
- `model.audio.wav` for `live` sessions run with `--save-audio`, to replay the exact audio with `live --audio`.

Live mode with a microphone waits for Enter before it starts listening. After 20 seconds without recognized speech it turns the microphone off and pauses until you press Enter again, in case someone walks away and leaves it running (`--pause-after <seconds>`, `0` turns this off). `--resume` continues from an existing `model.yaml`. `./shchn --help` lists every option.

## Web version (early)

```bash
npm run web    # then open http://localhost:5173 in Chrome
```

The same engine in the browser, built for Chrome. Talk into the microphone, play a recording as if spoken, paste a transcript (or load one of the examples) to have it played at speaking speed, or drop requirements and code files. Watch the model take shape as YAML or as a diagram of entities and their relations, with what's new highlighted.

Keys go in Settings: the Anthropic one, and Soniox (or Deepgram) for speech. They're kept in that browser only, and each is sent only to its own service: audio goes straight from the browser to speech-to-text and text straight to Claude, with no server in between. Like `live` in the terminal, the microphone turns off after 20 s without speech (Settings → Auto-pause) until you press **Resume listening**, and sessions keep running in a background tab.

Every session is saved in the browser as it runs, in the same files the command line writes (`model.yaml`, `model.ops.jsonl`, `model.transcript.txt`, and `model.audio.wav` if Settings → Keep the audio is on). **Sessions** lists them: open one to look at it or continue it, download its files or save them to a folder for `./shchn replay` and `live --audio`, or import files the command line wrote. The last session reopens when the page loads. **Compare…** scores the model against an expected one, like `--expect`; loading an example compares with its expected model automatically. ⌘↩ (Ctrl+Enter) starts and stops.

`npm run web:build` writes a static site to `dist/web`, which any static host can serve.

## How it works

```
mic ─► speech-to-text ─┐
replay / stdin / files ┴─► engine ─► Claude ─► edits ─► model ─► model.yaml
                           (batches      ▲                 │
                            sentences)   └─ current model ─┘
                    every 45 s: review pass over the whole transcript ─► edits
```

- **Edits, not regeneration.** Claude never rewrites the YAML. Each call returns a short list of edits (`upsert_property`, `rename_entity`, `merge_entities`, …) that the code checks and applies. Output stays a few dozen tokens however big the model gets, and the YAML only changes where something changed.
- **Each call gets the current model, the last ~1,500 characters of text and the new text.** The model itself is the memory, so calls stay small and every call sees the exact current state. The response is a JSON schema-constrained stream; each edit is applied the moment its closing brace arrives.
- **One call at a time, nothing queues.** Complete sentences are sent as soon as they end; after a pause (reported by speech-to-text) the rest goes too. Fragments shorter than three meaningful words wait for the next phrase, filler alone ("э-э", "um") is never sent, and 1.5 s of quiet sends whatever is left. Text that arrives during a call goes out together with the next one, so a slow call never builds up a backlog.
- **A review pass** reads the whole transcript every 45 seconds of live input, and once at the end. It merges duplicates, fixes relations and catches what the fast calls missed. Its edits are applied between calls, never in the middle of one.
- **Pauses release the text.** During continuous speech Soniox holds back confirmed text for about 4.7 s. shchn spots short pauses (~200 ms) in the audio and asks it to confirm what it heard, which cuts that to about 0.2 s.
- **Speech-to-text** streams over WebSocket. Soniox (`stt-rt-v6`) is the default because it handles Russian with English terms mid-sentence; Deepgram Nova-3 (`--stt deepgram`) is the alternative. Both use the standard WebSocket API, so the same adapters run in the web version too.
- **Claude settings:** `claude-opus-5-5` at `--effort low` by default. A declined request is retried server-side on Anthropic's recommended fallback model (`fallbacks: "default"`).

## Measuring speed and quality

`replay` plays a transcript at speaking speed and reports how long it took from the end of each sentence to the model update, how long calls took, tokens and an approximate cost. With `--expect` it also scores the final model against a hand-written one: entities, plain attributes, and relation links (scored as Order → Client regardless of the property's name).

Compare settings on the same transcript:

```bash
./shchn replay examples/shop.en.txt --expect examples/shop.en.expected.yaml
./shchn replay examples/shop.en.txt --expect examples/shop.en.expected.yaml --fast
./shchn replay examples/shop.en.txt --expect examples/shop.en.expected.yaml --model claude-sonnet-5-5 --thinking off
./shchn replay examples/shop.en.txt --expect examples/shop.en.expected.yaml --model claude-haiku-5-5
```

Speed varies by the hour, so compare runs made one after another. Your own recorded sessions (the saved transcripts) are a better test set than the examples.

To test the full speech path without speaking, stream a recording: `./shchn live --audio talk.m4a --view`. On macOS `say -v Milena "У User есть email и список orders" -o talk.aiff` makes one.

## Layout

`src/core/` runs anywhere: in Node, in a browser and in a Web Worker. `src/cli/` adds everything that needs Node, `src/web/` everything that needs a browser.

| Path | What's there |
|---|---|
| `src/core/model/` | The model store, edit operations, name normalization, YAML in and out |
| `src/core/extract/` | System prompt, the streaming Claude call, the incremental JSON reader, per-model settings |
| `src/core/engine/` | Batching, scheduling and the review pass |
| `src/core/input/` | Pause detection, transcript replay, the audio clock, Soniox and Deepgram adapters |
| `src/core/eval/` | Scoring against an expected model |
| `src/core/session.ts` | One session from input to model, with the platform's parts passed in |
| `src/cli/` | The command line: options, audio capture, the mic check, file writers, the WAV recorder, the terminal view |
| `src/web/` | The web app: the page (React, CodeMirror, the diagram), the worker that runs and saves sessions, and the audio worklet that captures the microphone |
| `native/` | The macOS microphone helper, compiled on first use |
| `scripts/` | `set-key.sh`, behind `npm run set-key` |
| `shchn` | The launcher: runs a single process so Ctrl+C reaches the session (`npm run` doesn't wait) |
| `examples/` | Two transcripts (English; Russian with English terms) with expected models |
| `tools/` | Debugging tools (`npm run debug:…`): mic speed, speech-to-text timing, recordings, session reports |
| `docs/` | [Development](docs/development.md) and [debugging](docs/debugging.md) guides |

```bash
npm test            # unit tests, no API calls
npm run typecheck   # also checks that src/core uses nothing from Node, and the web app
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). [docs/development.md](docs/development.md) covers setup, the code layout and how to measure a change; [docs/debugging.md](docs/debugging.md) covers the tools and the problems they've already caught (no audio, late updates, wrong transcripts, Ctrl+C).
