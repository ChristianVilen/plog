<script>
    import { onDestroy } from "svelte";
    import { relativeTime, formatTime, formatLogLevel } from "./format.js";
    import JsonTree from "./JsonTree.svelte";

    let { rec, onclose, onnav, onhideolder, onhidesimilar, onfilter } = $props();

    let now = $state(Date.now());
    const timer = setInterval(() => (now = Date.now()), 1000);
    onDestroy(() => clearInterval(timer));

    let pretty = $derived(JSON.stringify(rec.o, null, 4));
    let copied = $state(false);

    let level = $derived(rec.o.level !== undefined ? formatLogLevel(rec.o.level) : null);
    let timeMs = $derived.by(() => {
        const t = new Date(rec.o.time).getTime();
        return Number.isNaN(t) ? null : t;
    });

    async function copyJson() {
        await navigator.clipboard.writeText(pretty);
        copied = true;
        setTimeout(() => (copied = false), 1500);
    }
</script>

<div class="fixed inset-0 z-10 flex items-center justify-center p-4">
    <div class="absolute inset-0 bg-black/60" onclick={onclose} aria-hidden="true"></div>

    <div class="relative w-full max-w-5xl bg-white rounded-lg shadow-2xl flex flex-col max-h-[85vh]">
        <header class="px-6 py-3 bg-stone-100 border-b border-stone-200 rounded-t-lg flex items-center gap-3 min-w-0">
            <span class="text-lg" aria-hidden="true">🪵</span>
            {#if level}
                <span class="px-2 py-0.5 rounded text-xs font-bold text-white flex-shrink-0 {level.badge}">
                    {level.label.trim()}
                </span>
            {/if}
            <h3
                class="text-sm font-semibold text-stone-700 truncate min-w-0 flex-grow"
                title={rec.o.msg ?? ""}
            >
                {rec.o.msg ?? "Entry details"}
            </h3>
            {#if timeMs !== null}
                <span class="text-sm text-stone-500 flex-shrink-0" title="UTC · click a value below to filter on it">
                    {formatTime(timeMs)} · {relativeTime(now - timeMs)}
                </span>
            {/if}
        </header>

        <div class="overflow-auto bg-green-950 p-6 font-mono text-[13px] leading-6 text-stone-300">
            <JsonTree value={rec.o} {onfilter} />
        </div>

        <footer class="px-6 py-3 bg-stone-50 border-t border-stone-200 rounded-b-lg flex flex-wrap gap-2 items-center">
            <button class="modal-btn" onclick={() => onnav(-1)}>↑ Previous</button>
            <button class="modal-btn" onclick={() => onnav(1)}>↓ Next</button>
            <div class="flex-grow"></div>
            <button
                class="modal-btn"
                onclick={() => onhidesimilar(rec.o.msg)}
                disabled={rec.o.msg == null || String(rec.o.msg).trim() === ""}
                title="Hide every entry whose msg contains this one"
            >Hide similar</button>
            <button class="modal-btn" onclick={() => onhideolder(rec.o.time)}>Hide older</button>
            <button class="modal-btn" onclick={copyJson}>{copied ? "Copied!" : "Copy JSON"}</button>
            <button class="modal-btn" onclick={onclose}>Close</button>
        </footer>
    </div>
</div>

<style>
    @reference "../app.css";
    .modal-btn {
        @apply inline-flex justify-center rounded-md border border-stone-300 shadow-sm px-4 py-2 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white;
    }
</style>
