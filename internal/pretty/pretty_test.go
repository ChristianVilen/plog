package pretty

import (
	"strings"
	"testing"
)

// 1700000000000 ms = 2023-11-14 22:13:20 UTC.
const ts = `1700000000000`

func TestFormatPlain(t *testing.T) {
	cases := []struct {
		name, in, want string
	}{
		{
			"full structured entry",
			`{"level":30,"time":` + ts + `,"package":"api","msg":"hello"}`,
			"22:13:20 INFO  [api] hello",
		},
		{
			"error level",
			`{"level":50,"time":` + ts + `,"package":"api","msg":"boom"}`,
			"22:13:20 ERROR [api] boom",
		},
		{
			"no package",
			`{"level":30,"time":` + ts + `,"msg":"hello"}`,
			"22:13:20 INFO  hello",
		},
		{
			"no level",
			`{"time":` + ts + `,"msg":"hello"}`,
			"22:13:20 hello",
		},
		{
			"no time",
			`{"level":30,"package":"api","msg":"hello"}`,
			"INFO  [api] hello",
		},
		{
			"unknown numeric level",
			`{"level":35,"time":` + ts + `,"msg":"hello"}`,
			"22:13:20 35    hello",
		},
		{
			"unstructured line",
			`{"time":` + ts + `,"package":"not-json","msg":"raw text"}`,
			"22:13:20 · raw text",
		},
		{
			"invalid json returned as-is",
			`not json at all`,
			"not json at all",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := Format([]byte(c.in), false)
			if got != c.want {
				t.Errorf("Format(%q) = %q, want %q", c.in, got, c.want)
			}
		})
	}
}

func TestFormatColor(t *testing.T) {
	got := Format([]byte(`{"level":50,"time":`+ts+`,"package":"api","msg":"boom"}`), true)
	for _, want := range []string{
		"\x1b[90m22:13:20\x1b[0m", // dim time
		"\x1b[31mERROR\x1b[0m",    // red level
		"\x1b[36m[api]\x1b[0m",    // cyan package
		"boom",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("colored output %q missing %q", got, want)
		}
	}

	if plain := Format([]byte(`{"level":30,"msg":"x"}`), false); strings.Contains(plain, "\x1b") {
		t.Errorf("plain output contains escape codes: %q", plain)
	}
}
