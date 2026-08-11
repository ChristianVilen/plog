package ingest

import (
	"encoding/json"
	"testing"
)

const esc = "\x1b"

func TestStripANSI(t *testing.T) {
	cases := []struct {
		name, in, want string
	}{
		{"plain text untouched", "hello world", "hello world"},
		{"sgr color", esc + "[31mred" + esc + "[0m", "red"},
		{"sgr multi-param", esc + "[1;32;40mbold green" + esc + "[0m done", "bold green done"},
		{"cursor control", esc + "[2Jcleared", "cleared"},
		{"osc title bel", esc + "]0;my title\a rest", " rest"},
		{"osc hyperlink st", esc + "]8;;http://example.com" + esc + `\link text`, "link text"},
		{"charset designation", esc + "(Btext", "text"},
		{"trailing unfinished csi dropped", "abc" + esc + "[", "abc"},
		{"lone trailing esc dropped", "abc" + esc, "abc"},
		{"empty", "", ""},
		{"only escapes", esc + "[31m" + esc + "[0m", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := string(stripANSI([]byte(c.in)))
			if got != c.want {
				t.Errorf("stripANSI(%q) = %q, want %q", c.in, got, c.want)
			}
		})
	}
}

// fields unmarshals a normalized entry and returns its msg and package fields.
func fields(t *testing.T, b []byte) (msg, pkg string) {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("normalized output is not valid JSON: %q (%v)", b, err)
	}
	msg, _ = m["msg"].(string)
	pkg, _ = m["package"].(string)
	return msg, pkg
}

func TestNormalize(t *testing.T) {
	restore := Now
	Now = func() int64 { return 1234 }
	defer func() { Now = restore }()

	t.Run("valid object is compacted verbatim", func(t *testing.T) {
		got := string(Normalize([]byte(`{ "a": 1,  "b": "x" }`)))
		if got != `{"a":1,"b":"x"}` {
			t.Errorf("got %q", got)
		}
	})

	t.Run("prefixed line extracts the object", func(t *testing.T) {
		got := string(Normalize([]byte(`INFO  {"a":1}`)))
		if got != `{"a":1}` {
			t.Errorf("got %q", got)
		}
	})

	t.Run("non-json line is wrapped with timestamp", func(t *testing.T) {
		out := Normalize([]byte("plain text line"))
		msg, pkg := fields(t, out)
		if msg != "plain text line" || pkg != "not-json" {
			t.Errorf("got msg=%q pkg=%q", msg, pkg)
		}
		var m map[string]any
		_ = json.Unmarshal(out, &m)
		if m["time"] != float64(1234) {
			t.Errorf("time = %v, want 1234", m["time"])
		}
	})

	t.Run("invalid braces fall back to wrap", func(t *testing.T) {
		msg, pkg := fields(t, Normalize([]byte(`{not json}`)))
		if msg != `{not json}` || pkg != "not-json" {
			t.Errorf("got msg=%q pkg=%q", msg, pkg)
		}
	})

	t.Run("wrapped line has ansi stripped", func(t *testing.T) {
		msg, _ := fields(t, Normalize([]byte(esc+"[31merror:"+esc+"[0m boom")))
		if msg != "error: boom" {
			t.Errorf("got msg=%q", msg)
		}
	})
}
