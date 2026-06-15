// Package buffer provides a bounded, sequence-numbered ring buffer of log
// entries. Each appended entry gets a monotonic sequence id, which clients use
// (via the SSE Last-Event-ID header) to resume a stream without re-receiving
// the entire history.
package buffer

import "sync"

// Entry is a single log line held in the buffer. Raw is the verbatim bytes that
// will be forwarded to clients (already valid, single-line JSON), so the hot
// path never re-marshals.
type Entry struct {
	Seq uint64 `json:"seq"`
	Raw []byte `json:"-"`
}

// Ring is a fixed-capacity ring buffer. When full, appending overwrites the
// oldest entry. It is safe for concurrent use.
type Ring struct {
	mu      sync.RWMutex
	entries []Entry
	head    int    // index of the oldest entry
	count   int    // number of entries currently stored
	nextSeq uint64 // sequence id to assign to the next appended entry
}

// New creates a ring buffer that retains at most capacity entries. A capacity
// below 1 is treated as 1.
func New(capacity int) *Ring {
	if capacity < 1 {
		capacity = 1
	}
	return &Ring{
		entries: make([]Entry, capacity),
		nextSeq: 1,
	}
}

// Append stores raw and returns the assigned entry. The caller must not mutate
// raw after the call; ownership transfers to the ring.
func (r *Ring) Append(raw []byte) Entry {
	r.mu.Lock()
	defer r.mu.Unlock()

	e := Entry{Seq: r.nextSeq, Raw: raw}
	r.nextSeq++

	capacity := len(r.entries)
	if r.count < capacity {
		r.entries[(r.head+r.count)%capacity] = e
		r.count++
	} else {
		// Full: overwrite the oldest and advance head.
		r.entries[r.head] = e
		r.head = (r.head + 1) % capacity
	}
	return e
}

// Since returns, in order, every retained entry with Seq > sinceSeq, along with
// the highest sequence id currently assigned. Pass 0 to get the full buffer.
func (r *Ring) Since(sinceSeq uint64) (entries []Entry, lastSeq uint64) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	lastSeq = r.nextSeq - 1
	if r.count == 0 {
		return nil, lastSeq
	}

	capacity := len(r.entries)
	out := make([]Entry, 0, r.count)
	for i := 0; i < r.count; i++ {
		e := r.entries[(r.head+i)%capacity]
		if e.Seq > sinceSeq {
			out = append(out, e)
		}
	}
	return out, lastSeq
}
