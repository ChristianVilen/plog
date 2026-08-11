# plog 🌲

A fast web viewer for structured JSON logs. Pipe in [pino](https://github.com/pinojs/pino)-format
output and tail it live in the browser, with filtering by text, level, timestamp, and component.

It's a single static Go binary with the UI embedded — no Node runtime, no `node_modules`,
nothing else to install at runtime.

> Experimental. Don't point it at untrusted input.

## Usage

Pipe any log-producing command into `plog`:

```shell
./run-your-app.sh | plog --open
```

By default it serves on <http://localhost:3001> (`--port` or `PORT` to change),
bound to `127.0.0.1` only (`--host` to expose it). `--open` launches your browser.
Filter from the sidebar; while you're scrolled to the bottom the view auto-follows
new entries. When the piped process exits, the header shows "Stream ended" and the
buffered logs stay viewable until you Ctrl-C.

### In the UI

- **Search** accepts space-separated terms (AND-combined): plain text,
  `"quoted phrase"`, `-negation`, `field=value` (dotted paths like `req.url=login`;
  `field=` alone means "has this field"), and `/regex/`.
- **Pills** above the log list either *hide* matching lines (flood control) or
  *highlight* them in a color; patterns match on `msg`, persist in the browser,
  and can be toggled, edited, or removed. "Hide similar" in the entry view adds one.
- **Stats strip**: entries/sec and errors/sec over the last minute, plus per-level
  totals.
- **Error jumping**: `n`/`p` (or the red buttons) cycle through entries at
  level ≥ 50.
- **Download filtered** exports only what the current filters show;
  **Download snapshot** exports everything in the buffer.

By default plog also renders the logs in your terminal (time, level, component,
message — colored when stdout is a terminal), so you keep a live tail next to
the web UI. `--output raw` forwards stdin byte-for-byte instead (e.g. to chain
into `pino-pretty` or `grep`), and `--output quiet` keeps stdout silent:

```shell
./run-your-app.sh | plog                            # web UI + pretty terminal tail
./run-your-app.sh | plog --output raw | pino-pretty # web UI + your own formatter
./run-your-app.sh | plog --output quiet             # web UI only
```

plog's own messages always go to stderr, so stdout stays pure log output;
`--debug` adds diagnostics there (client connects, slow-subscriber drops, EOF).

### Flags

| Flag                | Default     | Description                                              |
| ------------------- | ----------- | -------------------------------------------------------- |
| `--host`            | `127.0.0.1` | Interface to bind (`0.0.0.0` to expose on the network).  |
| `--port`            | `3001`      | HTTP port (or set `PORT`).                               |
| `--open`            | `false`     | Open the UI in the default browser.                      |
| `--output`          | `pretty`    | Stdout mode: `pretty` (rendered lines), `raw` (verbatim passthrough), `quiet`. |
| `--debug`           | `false`     | Log plog's own diagnostics to stderr.                    |
| `--max-buffer`      | `100000`    | Max entries retained in memory (oldest dropped first; the browser applies the same cap). |

## How it works

- **Backend (Go):** reads stdin line by line, normalizes each into a single-line JSON
  object (non-JSON lines are wrapped, with ANSI escape codes stripped), and keeps a
  bounded ring buffer. New entries are coalesced and pushed to browsers over
  **Server-Sent Events**. Reconnecting clients send `Last-Event-ID`, so the server
  resumes from the last delivered entry instead of re-sending the whole history.
- **Frontend (Svelte 5 + Vite):** a windowed virtual list renders only what's on screen.
  Incoming batches are filtered incrementally (only the new entries are tested), so cost
  scales with the batch size, not the total log count.

## Development

Requires Go, Node with [`pnpm`](https://pnpm.io), and [`just`](https://github.com/casey/just).

```shell
just build      # build the frontend, embed it, and compile the binary
just run        # build, then launch with --open
just install    # build the frontend, then `go install` the binary onto PATH
just dev        # frontend dev server with hot reload (proxies /api to :3001)
just test       # go tests + vitest
just check      # tests + go vet + build
```

For `just dev`, run a `plog` binary fed by your logs in another shell first — the
Vite dev server proxies `/api` to it on port 3001.
