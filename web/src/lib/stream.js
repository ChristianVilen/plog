// EventSource client for the /api/stream SSE endpoint.
//
// The browser's EventSource handles reconnection automatically and replays the
// Last-Event-ID header on reconnect, so the server resumes from the last
// delivered sequence without re-sending the whole history. Each message's data
// is a JSON array of log objects (a coalesced batch).

export function connect({ onBatch, onState, onConfig, onEof }) {
    let es;
    let closed = false;

    const open = () => {
        if (closed) return;
        es = new EventSource("/api/stream");

        es.onopen = () => onState("open");

        // Server settings (e.g. max-buffer), sent once per connection.
        es.addEventListener("config", (ev) => {
            try {
                onConfig(JSON.parse(ev.data));
            } catch {
                // Ignore a malformed config; defaults apply.
            }
        });

        // Stdin reached EOF server-side; no more entries will arrive.
        es.addEventListener("eof", () => onEof());

        es.onmessage = (ev) => {
            // A heartbeat is an SSE comment and never reaches onmessage, so any
            // message here carries a batch.
            let batch;
            try {
                batch = JSON.parse(ev.data);
            } catch {
                return;
            }
            if (batch.length) onBatch(batch);
        };

        es.onerror = () => {
            // EventSource auto-reconnects; surface the gap to the UI meanwhile.
            onState("reconnecting");
        };
    };

    onState("connecting");
    open();

    return () => {
        closed = true;
        es?.close();
    };
}
