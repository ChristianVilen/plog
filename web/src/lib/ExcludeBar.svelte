<script>
    import { formatCount } from "./format.js";

    let { store } = $props();

    // Manual-add input.
    let draft = $state("");
    function onDraftKeydown(e) {
        if (e.key === "Enter" && draft.trim()) {
            store.addExclude(draft);
            draft = "";
        } else if (e.key === "Escape") {
            draft = "";
        }
    }

    // Inline pill editing (one at a time, keyed by pattern text).
    let editing = $state(null);
    let editText = $state("");
    function startEdit(pattern) {
        editing = pattern;
        editText = pattern;
    }
    function commitEdit() {
        if (editing === null) return;
        const [oldP, newP] = [editing, editText];
        editing = null;
        store.editExclude(oldP, newP);
    }
    function onEditKeydown(e) {
        if (e.key === "Enter") commitEdit();
        else if (e.key === "Escape") editing = null;
    }

    function focusOnMount(node) {
        node.focus();
        node.select();
    }
</script>

<div class="flex flex-wrap items-center gap-1.5 px-4 py-1.5 border-b border-green-900 bg-green-950/80 flex-shrink-0 max-h-24 overflow-y-auto">
    <input
        type="text"
        bind:value={draft}
        onkeydown={onDraftKeydown}
        placeholder="Hide matching…"
        aria-label="Add exclude pattern"
        class="w-44 text-xs font-mono bg-green-900/50 text-stone-200 placeholder-stone-500 rounded px-2 py-1 outline-none focus:ring-1 focus:ring-green-600"
    />

    {#each store.excludes as rule (rule.pattern)}
        {#if editing === rule.pattern}
            <input
                type="text"
                bind:value={editText}
                onkeydown={onEditKeydown}
                onblur={commitEdit}
                use:focusOnMount
                aria-label="Edit pattern text"
                class="text-xs font-mono bg-green-900 text-stone-100 rounded-full px-2.5 py-0.5 outline-none ring-1 ring-green-500"
                style="width: {Math.min(60, Math.max(8, editText.length + 4))}ch;"
            />
        {:else}
            <span
                class="inline-flex items-center gap-1.5 rounded-full text-xs font-mono px-2.5 py-0.5 max-w-md min-w-0"
                class:bg-green-800={rule.enabled}
                class:text-green-100={rule.enabled}
                class:bg-green-900={!rule.enabled}
                class:text-stone-500={!rule.enabled}
            >
                <button
                    type="button"
                    onclick={() => store.toggleExclude(rule.pattern)}
                    class="inline-flex items-center gap-1.5 min-w-0 max-w-full"
                    aria-pressed={rule.enabled}
                    title={rule.enabled
                        ? "Hiding matching lines — click to disable"
                        : "Disabled — click to enable"}
                >
                    <span>{rule.enabled ? "✓" : "○"}</span>
                    <span class="truncate min-w-0">{rule.pattern}</span>
                    <span class="tabular-nums opacity-60">({formatCount(rule.count)})</span>
                </button>
                <button
                    type="button"
                    onclick={() => startEdit(rule.pattern)}
                    class="opacity-60 hover:opacity-100"
                    title="Edit pattern"
                    aria-label="Edit pattern {rule.pattern}"
                >✎</button>
                <button
                    type="button"
                    onclick={() => store.removeExclude(rule.pattern)}
                    class="opacity-60 hover:opacity-100"
                    title="Remove"
                    aria-label="Remove pattern {rule.pattern}"
                >✕</button>
            </span>
        {/if}
    {/each}
</div>
