binary := "plog"

# List available recipes.
default:
    @just --list

# Build everything: frontend first (embedded), then the Go binary.
all: build

# Build the Svelte frontend into web/dist (embedded via go:embed).
# vite empties web/dist on build, so restore the tracked .gitkeep that keeps
# `go:embed all:dist` compilable on a fresh checkout.
# Use `cd web`, not `pnpm --dir web`: corepack reads the pnpm version pin from the
# current folder, and the wrong version refuses to run.
web:
    cd web && pnpm install --frozen-lockfile
    cd web && pnpm run build
    @touch web/dist/.gitkeep

# Build the self-contained binary. Builds the frontend first.
build: web
    go build -o {{binary}} .

# Build then open the UI (feed it logs via a pipe, e.g. `your-app | just run`).
run: build
    ./{{binary}} --open

# Build the frontend, then install the binary onto PATH (GOBIN, ~/go/bin by default).
install: web
    go install .

# Frontend dev server with hot reload, proxying /api to a local binary on :3001.
# Run the binary (fed by your logs) in another shell first.
dev:
    cd web && pnpm run dev

# Run the backend (Go) and frontend (vitest) test suites.
test:
    go test ./...
    cd web && pnpm run test

# Run go vet, a compile check, and both test suites.
check: test
    go vet ./...
    go build ./...

clean:
    rm -f {{binary}}
    rm -rf web/dist/assets web/dist/index.html web/dist/favicon.svg
