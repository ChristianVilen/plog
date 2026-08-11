// Command plog is a near-real-time web viewer for structured (pino) JSON
// logs. It reads logs from stdin, retains a bounded history, and streams new
// entries to a browser UI over Server-Sent Events.
//
// Usage:
//
//	./run-your-app.sh | plog --open
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strconv"
	"syscall"
	"time"

	"plog/internal/buffer"
	"plog/internal/ingest"
	"plog/internal/pretty"
	"plog/internal/server"
	"plog/web"
)

func main() {
	var (
		host      = flag.String("host", "127.0.0.1", "interface to bind (use 0.0.0.0 to expose on the network)")
		port      = flag.Int("port", envInt("PORT", 3001), "HTTP port to listen on")
		open      = flag.Bool("open", false, "open the web UI in the default browser")
		output    = flag.String("output", "pretty", `what to print to stdout: "pretty" (rendered log lines), "raw" (verbatim passthrough, e.g. for pino-pretty), or "quiet"`)
		debug     = flag.Bool("debug", false, "log plog's own diagnostics to stderr")
		maxBuffer = flag.Int("max-buffer", 100_000, "maximum number of log entries to retain in memory")
	)
	flag.Parse()

	// plog's own messages go to stderr only — stdout belongs to the logs.
	dbg := log.New(io.Discard, "", 0)
	if *debug {
		dbg = log.New(os.Stderr, "[plog] ", log.Ltime)
	}

	ring := buffer.New(*maxBuffer)
	srv := server.New(ring, web.Assets(), *maxBuffer, dbg)

	publish := srv.Publish
	var passthrough *os.File
	switch *output {
	case "pretty":
		color := stdoutIsTerminal()
		publish = func(b []byte) {
			fmt.Println(pretty.Format(b, color))
			srv.Publish(b)
		}
	case "raw":
		passthrough = os.Stdout
	case "quiet":
	default:
		fmt.Fprintf(os.Stderr, "\x1b[31m[plog] unknown --output %q (want pretty, raw, or quiet)\x1b[0m\n", *output)
		os.Exit(2)
	}

	// Ingest stdin in the background; the process stays up after EOF so the
	// buffered logs remain viewable until the user exits. Either way the
	// stream is over, so tell connected UIs.
	go func() {
		if err := ingest.Run(os.Stdin, publish, passthrough); err != nil {
			fmt.Fprintf(os.Stderr, "\x1b[31m[plog] stdin read error: %v\x1b[0m\n", err)
		}
		dbg.Println("stdin EOF")
		srv.NotifyEOF()
	}()

	addr := net.JoinHostPort(*host, strconv.Itoa(*port))
	httpSrv := &http.Server{Addr: addr, Handler: srv.Handler()}

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		fmt.Fprintf(os.Stderr, "\x1b[31m[plog] cannot listen on %s: %v\x1b[0m\n", addr, err)
		os.Exit(1)
	}

	urlHost := *host
	if urlHost == "" || urlHost == "0.0.0.0" || urlHost == "::" {
		urlHost = "localhost"
	}
	url := fmt.Sprintf("http://%s", net.JoinHostPort(urlHost, strconv.Itoa(*port)))
	fmt.Fprintf(os.Stderr, "\x1b[32m[plog] App available at \x1b[1m%s\x1b[0m\x1b[32m — Press Ctrl-C to exit\x1b[0m\n", url)
	if *open {
		openBrowser(url)
	}

	go func() {
		if err := httpSrv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fmt.Fprintf(os.Stderr, "\x1b[31m[plog] server error: %v\x1b[0m\n", err)
			os.Exit(1)
		}
	}()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	httpSrv.Shutdown(shutdownCtx)
}

// stdoutIsTerminal reports whether stdout is a character device, so pretty
// output only uses colors when a human is looking at it.
func stdoutIsTerminal() bool {
	fi, err := os.Stdout.Stat()
	return err == nil && fi.Mode()&os.ModeCharDevice != 0
}

func envInt(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

func openBrowser(url string) {
	var cmd string
	var args []string
	switch runtime.GOOS {
	case "darwin":
		cmd = "open"
	case "windows":
		cmd, args = "cmd", []string{"/c", "start"}
	default:
		cmd = "xdg-open"
	}
	_ = exec.Command(cmd, append(args, url)...).Start()
}
