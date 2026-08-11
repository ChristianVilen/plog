package server

import (
	"bytes"
	"log"
	"strconv"
	"sync"
	"time"

	"plog/internal/buffer"
)

// flushInterval is how often accumulated entries are coalesced into a single
// SSE frame and broadcast. Batching keeps the number of browser-side events
// (and DOM updates) low under high log volume.
const flushInterval = 25 * time.Millisecond

// heartbeatInterval is how often a comment is sent to keep idle connections and
// intermediary proxies from timing out.
const heartbeatInterval = 15 * time.Second

// subChanDepth bounds how many frames may queue for a single client before it
// is considered too slow and dropped. A dropped client reconnects via
// EventSource and resumes from its Last-Event-ID, so no data is lost.
const subChanDepth = 64

type subscriber struct {
	ch     chan []byte
	closed bool
}

// Hub fans out log entries to SSE subscribers. It owns the retention ring
// buffer and coalesces entries into batched frames.
type Hub struct {
	mu      sync.Mutex
	ring    *buffer.Ring
	subs    map[*subscriber]struct{}
	pending []buffer.Entry
	eof     bool // stdin has ended; new subscribers are told immediately
	stop    chan struct{}
	dbg     *log.Logger
}

// eofFrame is a named SSE event announcing that stdin reached EOF. The UI
// switches from "Live" to "stream ended" on receipt.
var eofFrame = []byte("event: eof\ndata: {}\n\n")

func NewHub(ring *buffer.Ring, dbg *log.Logger) *Hub {
	h := &Hub{
		ring: ring,
		subs: make(map[*subscriber]struct{}),
		stop: make(chan struct{}),
		dbg:  dbg,
	}
	go h.loop()
	return h
}

// Publish stores raw in the ring and queues it for the next broadcast.
func (h *Hub) Publish(raw []byte) {
	h.mu.Lock()
	e := h.ring.Append(raw)
	h.pending = append(h.pending, e)
	h.mu.Unlock()
}

// NotifyEOF marks the stream as ended and tells every connected subscriber.
// Pending entries are flushed first so the eof event arrives in order.
func (h *Hub) NotifyEOF() {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.eof {
		return
	}
	h.eof = true
	h.flushLocked()
	for s := range h.subs {
		h.sendLocked(s, eofFrame)
	}
}

func (h *Hub) loop() {
	flush := time.NewTicker(flushInterval)
	beat := time.NewTicker(heartbeatInterval)
	defer flush.Stop()
	defer beat.Stop()
	for {
		select {
		case <-h.stop:
			return
		case <-flush.C:
			h.mu.Lock()
			h.flushLocked()
			h.mu.Unlock()
		case <-beat.C:
			h.broadcast([]byte(": ping\n\n"))
		}
	}
}

// flushLocked builds a frame from pending entries and sends it to all current
// subscribers, then clears pending. Caller must hold h.mu.
func (h *Hub) flushLocked() {
	if len(h.pending) == 0 {
		return
	}
	frame := buildFrame(h.pending)
	for s := range h.subs {
		h.sendLocked(s, frame)
	}
	h.pending = h.pending[:0]
}

// broadcast sends a pre-built frame to all subscribers.
func (h *Hub) broadcast(frame []byte) {
	h.mu.Lock()
	for s := range h.subs {
		h.sendLocked(s, frame)
	}
	h.mu.Unlock()
}

// sendLocked attempts a non-blocking send; a subscriber whose buffer is full is
// dropped. Caller must hold h.mu.
func (h *Hub) sendLocked(s *subscriber, frame []byte) {
	if s.closed {
		return
	}
	select {
	case s.ch <- frame:
	default:
		h.dropLocked(s)
	}
}

func (h *Hub) dropLocked(s *subscriber) {
	if s.closed {
		return
	}
	s.closed = true
	close(s.ch)
	delete(h.subs, s)
	h.dbg.Printf("dropped a subscriber (%d left)", len(h.subs))
}

// subscribe registers a new client. It returns the initial backlog frame
// (entries with seq > sinceSeq, may be nil), whether stdin has already ended,
// the subscriber's frame channel, and an unsubscribe func. Flushing pending
// before snapshotting ensures the backlog and the live stream neither gap nor
// overlap.
func (h *Hub) subscribe(sinceSeq uint64) (backlog []byte, eof bool, ch chan []byte, cancel func()) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.flushLocked()
	entries, _ := h.ring.Since(sinceSeq)
	if len(entries) > 0 {
		backlog = buildFrame(entries)
	}

	s := &subscriber{ch: make(chan []byte, subChanDepth)}
	h.subs[s] = struct{}{}
	return backlog, h.eof, s.ch, func() {
		h.mu.Lock()
		h.dropLocked(s)
		h.mu.Unlock()
	}
}

// buildFrame encodes entries as one SSE frame: an id line carrying the last
// sequence (for Last-Event-ID resume) and a single data line holding a JSON
// array of the verbatim entry bodies.
func buildFrame(entries []buffer.Entry) []byte {
	var buf bytes.Buffer
	buf.WriteString("id: ")
	buf.WriteString(strconv.FormatUint(entries[len(entries)-1].Seq, 10))
	buf.WriteString("\ndata: [")
	for i, e := range entries {
		if i > 0 {
			buf.WriteByte(',')
		}
		buf.Write(e.Raw)
	}
	buf.WriteString("]\n\n")
	return buf.Bytes()
}
