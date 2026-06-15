// Package ingest reads log lines from an io.Reader (typically stdin), splits
// them on newlines with proper buffering for arbitrarily long lines, and
// normalizes each line into a single-line JSON object ready to forward to
// clients verbatim.
package ingest

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"time"
)

// initialBuf is the starting scan buffer size; it grows as needed for long
// lines (e.g. logs with large embedded payloads).
const initialBuf = 64 * 1024

// maxLine caps a single line at 16 MiB to bound memory against pathological
// input.
const maxLine = 16 * 1024 * 1024

// Now is the clock used to timestamp non-JSON lines. Overridable in tests.
var Now = func() int64 { return time.Now().UnixMilli() }

// Run reads lines from r until EOF. For each line it calls emit with a
// normalized, single-line JSON object (caller takes ownership of the bytes). If
// passthrough is non-nil, each original line is also written to it verbatim
// (with a trailing newline). Run returns the first read error, or nil on EOF.
func Run(r io.Reader, emit func([]byte), passthrough io.Writer) error {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, initialBuf), maxLine)
	for sc.Scan() {
		line := sc.Bytes()
		if passthrough != nil {
			passthrough.Write(line)
			passthrough.Write([]byte{'\n'})
		}
		trimmed := bytes.TrimSpace(line)
		if len(trimmed) == 0 {
			continue
		}
		// Normalize returns freshly-allocated bytes, so reusing the scanner's
		// internal buffer on the next Scan is safe.
		emit(Normalize(trimmed))
	}
	return sc.Err()
}

// Normalize turns a raw line into a single-line JSON object. A valid JSON
// object is returned as a compact copy; otherwise the largest `{...}` span that
// parses is used; failing that, the line is wrapped as an unstructured entry.
func Normalize(line []byte) []byte {
	if obj := compactIfObject(line); obj != nil {
		return obj
	}
	// Fall back to the first '{' .. last '}' span, mirroring pino-preview's
	// lenient extraction for lines with a prefix.
	if open := bytes.IndexByte(line, '{'); open >= 0 {
		if close := bytes.LastIndexByte(line, '}'); close > open {
			if obj := compactIfObject(line[open : close+1]); obj != nil {
				return obj
			}
		}
	}
	return wrapUnstructured(line)
}

// compactIfObject returns a compacted copy of b if it is a valid JSON object,
// else nil.
func compactIfObject(b []byte) []byte {
	if len(b) == 0 || b[0] != '{' || !json.Valid(b) {
		return nil
	}
	var buf bytes.Buffer
	buf.Grow(len(b))
	// json.Compact strips insignificant whitespace so every entry is one line.
	if err := json.Compact(&buf, b); err != nil {
		return nil
	}
	return buf.Bytes()
}

type unstructured struct {
	Time    int64  `json:"time"`
	Package string `json:"package"`
	Msg     string `json:"msg"`
}

func wrapUnstructured(line []byte) []byte {
	out, _ := json.Marshal(unstructured{
		Time:    Now(),
		Package: "not-json",
		Msg:     string(line),
	})
	return out
}
