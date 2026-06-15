import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
    plugins: [svelte(), tailwindcss()],
    server: {
        // `npm run dev` proxies the API to a locally running plog binary.
        proxy: {
            "/api": {
                target: "http://localhost:3001",
                ws: false,
            },
        },
    },
    build: {
        // Built assets are embedded into the Go binary via go:embed (web/dist).
        outDir: "dist",
        emptyOutDir: true,
    },
});
