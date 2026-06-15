<script>
    import { onDestroy } from "svelte";
    import { relativeTime } from "./format.js";

    let { rec, onclose, onnav, onhideolder, onhidesimilar } = $props();

    let now = $state(Date.now());
    const timer = setInterval(() => (now = Date.now()), 1000);
    onDestroy(() => clearInterval(timer));

    let pretty = $derived(JSON.stringify(rec.o, null, 4));
    let html = $derived(highlight(pretty));
    let copied = $state(false);

    async function copyJson() {
        await navigator.clipboard.writeText(pretty);
        copied = true;
        setTimeout(() => (copied = false), 1500);
    }

    const escapeHtml = (s) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    // Token-based JSON syntax highlighting -> safe HTML.
    function highlight(json) {
        return escapeHtml(json).replace(
            /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
            (match) => {
                let cls = "text-amber-300";
                if (/^"/.test(match)) {
                    cls = /:$/.test(match) ? "text-sky-300" : "text-green-300";
                } else if (/^(?:true|false)$/.test(match)) {
                    cls = "text-red-300 font-bold";
                } else if (match === "null") {
                    cls = "text-stone-400 font-bold";
                } else {
                    cls = "text-blue-300";
                }
                return `<span class="${cls}">${match}</span>`;
            },
        );
    }
</script>

<div class="fixed inset-0 z-10 flex items-center justify-center p-4">
    <div class="absolute inset-0 bg-black/60" onclick={onclose} aria-hidden="true"></div>

    <div class="relative w-full max-w-5xl bg-white rounded-lg shadow-2xl flex flex-col max-h-[85vh]">
        <header class="px-6 py-3 bg-stone-100 border-b border-stone-200 rounded-t-lg flex items-center">
            <h3 class="text-lg font-semibold text-stone-700">🪵 Entry details</h3>
            <span class="ml-auto text-sm text-stone-500">
                {relativeTime(now - new Date(rec.o.time).getTime())}
            </span>
        </header>

        <div class="overflow-auto bg-green-950 p-6">
            <pre class="font-mono text-[13px] leading-6 whitespace-pre-wrap break-words">{@html html}</pre>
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
