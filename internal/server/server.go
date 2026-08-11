// Package server exposes the log buffer over HTTP: a Server-Sent Events stream
// for live tailing, a snapshot export, and the embedded web UI.
package server

import (
	"io/fs"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"plog/internal/buffer"
)

// Server wires the hub and static assets to HTTP handlers.
type Server struct {
	hub         *Hub
	ring        *buffer.Ring
	staticFS    fs.FS
	configFrame []byte
	dbg         *log.Logger
}

// New builds the server. dbg receives plog's own diagnostics (connection
// lifecycle, slow-subscriber drops); pass a logger writing to io.Discard to
// silence it.
func New(ring *buffer.Ring, staticFS fs.FS, maxBuffer int, dbg *log.Logger) *Server {
	return &Server{
		hub:      NewHub(ring, dbg),
		ring:     ring,
		staticFS: staticFS,
		dbg:      dbg,
		// Sent once per connection so the client can size its own retention
		// to match the server's.
		configFrame: []byte("event: config\ndata: {\"maxBuffer\":" + strconv.Itoa(maxBuffer) + "}\n\n"),
	}
}

// Publish forwards a normalized entry into the hub.
func (s *Server) Publish(raw []byte) { s.hub.Publish(raw) }

// NotifyEOF tells connected clients that stdin has ended.
func (s *Server) NotifyEOF() { s.hub.NotifyEOF() }

// Handler returns the root HTTP handler.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/stream", s.handleStream)
	mux.HandleFunc("/api/export", s.handleExport)
	mux.Handle("/", s.staticHandler())
	return mux
}

// staticHandler serves the embedded frontend, with a friendly fallback when the
// UI hasn't been built into the binary (e.g. a bare `go build` without first
// building web/dist).
func (s *Server) staticHandler() http.Handler {
	files := http.FileServer(http.FS(s.staticFS))
	if _, err := fs.Stat(s.staticFS, "index.html"); err != nil {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusServiceUnavailable)
			w.Write([]byte("plog UI is not built into this binary.\n" +
				"Build the frontend first: `just web` (or `pnpm --dir web run build`), then rebuild.\n"))
		})
	}
	return files
}

func (s *Server) handleStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("Connection", "keep-alive")
	// Disable proxy buffering (e.g. nginx) so events flush immediately.
	h.Set("X-Accel-Buffering", "no")

	since := lastEventID(r)
	backlog, eof, ch, cancel := s.hub.subscribe(since)
	defer cancel()
	s.dbg.Printf("stream client %s connected (resume from seq %d)", r.RemoteAddr, since)
	defer s.dbg.Printf("stream client %s disconnected", r.RemoteAddr)

	// Suggest a fast client retry on disconnect.
	w.Write([]byte("retry: 1000\n\n"))
	w.Write(s.configFrame)
	if backlog != nil {
		w.Write(backlog)
	}
	if eof {
		w.Write(eofFrame)
	}
	flusher.Flush()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case frame, open := <-ch:
			if !open {
				// Dropped as a slow consumer; let the client reconnect.
				return
			}
			if _, err := w.Write(frame); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

// lastEventID reads the resume cursor from the Last-Event-ID header, falling
// back to a query parameter (handy for manual testing). Returns 0 if absent or
// unparseable, meaning "send the full backlog".
func lastEventID(r *http.Request) uint64 {
	v := r.Header.Get("Last-Event-ID")
	if v == "" {
		v = r.URL.Query().Get("lastEventId")
	}
	n, err := strconv.ParseUint(strings.TrimSpace(v), 10, 64)
	if err != nil {
		return 0
	}
	return n
}

func (s *Server) handleExport(w http.ResponseWriter, r *http.Request) {
	entries, _ := s.ring.Since(0)
	filename := "plog_export_" + time.Now().UTC().Format("2006-01-02T15-04-05Z") + ".jsonl"
	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Content-Disposition", "attachment; filename=\""+filename+"\"")
	for _, e := range entries {
		w.Write(e.Raw)
		w.Write([]byte{'\n'})
	}
}
