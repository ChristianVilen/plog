// Package pretty renders normalized log entries as human-readable terminal
// lines: time, level, component, and message, mirroring the web UI's row
// format. Full structured data stays available in the UI and in raw mode.
package pretty

import (
	"encoding/json"
	"fmt"
	"time"
)

const (
	reset = "\x1b[0m"
	dim   = "\x1b[90m"
	cyan  = "\x1b[36m"
)

// levelLabels are padded to a fixed 5 characters so messages align.
var levelLabels = map[int]struct{ label, color string }{
	60: {"FATAL", "\x1b[31m"},
	50: {"ERROR", "\x1b[31m"},
	40: {"WARN ", "\x1b[33m"},
	30: {"INFO ", "\x1b[32m"},
	20: {"DEBUG", "\x1b[34m"},
	10: {"TRACE", "\x1b[90m"},
}

type entry struct {
	Time    float64 `json:"time"`
	Level   *int    `json:"level"`
	Package string  `json:"package"`
	Msg     string  `json:"msg"`
}

// Format renders one normalized JSON entry as a single line (no trailing
// newline). color toggles ANSI escapes. Anything that fails to parse is
// returned as-is.
func Format(raw []byte, color bool) string {
	var e entry
	if err := json.Unmarshal(raw, &e); err != nil {
		return string(raw)
	}

	paint := func(code, s string) string {
		if !color || s == "" {
			return s
		}
		return code + s + reset
	}

	var clock string
	if e.Time > 0 {
		clock = time.UnixMilli(int64(e.Time)).UTC().Format("15:04:05")
	}

	// Unstructured lines (wrapped by ingest) render dimmed, without a level.
	if e.Package == "not-json" {
		return join(paint(dim, clock), paint(dim, "·"), paint(dim, e.Msg))
	}

	var level, pkg string
	if e.Level != nil {
		if l, ok := levelLabels[*e.Level]; ok {
			level = paint(l.color, l.label)
		} else {
			level = paint(dim, fmt.Sprintf("%-5d", *e.Level))
		}
	}
	if e.Package != "" {
		pkg = paint(cyan, "["+e.Package+"]")
	}
	return join(paint(dim, clock), level, pkg, e.Msg)
}

// join concatenates non-empty parts with single spaces.
func join(parts ...string) string {
	out := ""
	for _, p := range parts {
		if p == "" {
			continue
		}
		if out != "" {
			out += " "
		}
		out += p
	}
	return out
}
