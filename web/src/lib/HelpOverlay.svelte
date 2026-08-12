<script>
    let { onclose } = $props();

    const SHORTCUTS = [
        { keys: ["n", "p"], what: "Next / previous error" },
        { keys: ["↓ j", "↑ k"], what: "Next / previous entry (details open)" },
        { keys: ["Esc"], what: "Close details or this help" },
        { keys: ["?"], what: "Toggle this help" },
    ];
</script>

<div class="fixed inset-0 z-20 flex items-center justify-center p-4">
    <div class="absolute inset-0 bg-black/60" onclick={onclose} aria-hidden="true"></div>
    <div class="relative w-80 bg-stone-800 text-stone-200 rounded-lg shadow-2xl p-6">
        <h3 class="text-sm font-bold mb-4">Keyboard shortcuts</h3>
        <dl class="flex flex-col gap-2.5 text-sm">
            {#each SHORTCUTS as s (s.what)}
                <div class="flex items-center gap-2">
                    <dt class="flex gap-1">
                        {#each s.keys as k (k)}
                            <kbd class="px-1.5 py-0.5 rounded bg-stone-700 border border-stone-600 font-mono text-xs">{k}</kbd>
                        {/each}
                    </dt>
                    <dd class="text-stone-400 ml-auto text-right">{s.what}</dd>
                </div>
            {/each}
        </dl>
    </div>
</div>
