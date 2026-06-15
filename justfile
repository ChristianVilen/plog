binary := "plog"

# List available recipes.
default:
    @just --list

# Build everything: frontend first (embedded), then the Go binary.
all: build

# Build the Svelte frontend into web/dist (embedded via go:embed).
# vite empties web/dist on build, so restore the tracked .gitkeep that keeps
# `go:embed all:dist` compilable on a fresh checkout.
web:
    npm --prefix web ci
    npm --prefix web run build
    @touch web/dist/.gitkeep

# Build the self-contained binary. Builds the frontend first.
build: web
    go build -o {{binary}} .

# Build then open the UI (feed it logs via a pipe, e.g. `your-app | just run`).
run: build
    ./{{binary}} --open

# Frontend dev server with hot reload, proxying /api to a local binary on :3001.
# Run the binary (fed by your logs) in another shell first.
dev:
    npm --prefix web run dev

# Run go vet and build to check the backend compiles.
check:
    go vet ./...
    go build ./...

clean:
    rm -f {{binary}}
    rm -rf web/dist/assets web/dist/index.html web/dist/favicon.svg
