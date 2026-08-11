<script>
    import { formatCount, HIGHLIGHT_COLORS } from "./format.js";

    let { store } = $props();

    // Manual-add input with a mode toggle: hide (exclude) or mark (highlight).
    let draft = $state("");
    let draftMode = $state("exclude");
    function onDraftKeydown(e) {
        if (e.key === "Enter" && draft.trim()) {
            store.addRule(draft, draftMode);
            draft = "";
        } else if (e.key === "Escape") {
            draft = "";
        }
    }

    // Inline pill editing (one rule at a time).
    let editing = $state(null); // the rule object being edited
    let editText = $state("");
    function startEdit(rule) {
        editing = rule;
        editText = rule.pattern;
    }
    function commitEdit() {
        if (editing === null) return;
        const [rule, newPattern] = [editing, editText];
        editing = null;
        store.editRule(rule, newPattern);
    }
    function onEditKeydown(e) {
        if (e.key === "Enter") commitEdit();
        else if (e.key === "Escape") editing = null;
    }

    function focusOnMount(node) {
        node.focus();
        node.select();
    }

    function dotColor(rule) {
        return HIGHLIGHT_COLORS[rule.colorIdx % HIGHLIGHT_COLORS.length].dot;
    }
</script>

<div class="flex flex-wrap items-center gap-1.5 px-4 py-1.5 border-b border-green-900 bg-green-950/80 flex-shrink-0 max-h-24 overflow-y-auto">
    <button
        type="button"
        onclick={() => (draftMode = draftMode === "exclude" ? "highlight" : "exclude")}
        class="text-xs font-mono bg-green-900/50 text-stone-300 hover:text-stone-100 rounded px-2 py-1"
        title={draftMode === "exclude"
            ? "Enter hides matching lines — click to switch to highlighting"
            : "Enter highlights matching lines — click to switch to hiding"}
        aria-label="Toggle between hide and highlight mode"
    >
        {draftMode === "exclude" ? "🚫 hide" : "🖍 mark"}
    </button>
    <input
        type="text"
        bind:value={draft}
        onkeydown={onDraftKeydown}
        placeholder={draftMode === "exclude" ? "Hide matching…" : "Highlight matching…"}
        aria-label="Add rule pattern"
        class="w-44 text-xs font-mono bg-green-900/50 text-stone-200 placeholder-stone-500 rounded px-2 py-1 outline-none focus:ring-1 focus:ring-green-600"
    />

    {#each store.rules as rule (rule.mode + ":" + rule.pattern)}
        {#if editing === rule}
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
                    onclick={() => store.toggleRule(rule)}
                    class="inline-flex items-center gap-1.5 min-w-0 max-w-full"
                    aria-pressed={rule.enabled}
                    title={rule.mode === "highlight"
                        ? rule.enabled
                            ? "Highlighting matching lines — click to disable"
                            : "Disabled — click to enable"
                        : rule.enabled
                          ? "Hiding matching lines — click to disable"
                          : "Disabled — click to enable"}
                >
                    {#if rule.mode === "highlight"}
                        <span
                            class="w-2.5 h-2.5 rounded-full flex-shrink-0"
                            style="background-color: {rule.enabled ? dotColor(rule) : 'rgb(87,83,78)'};"
                        ></span>
                    {:else}
                        <span>{rule.enabled ? "✓" : "○"}</span>
                    {/if}
                    <span class="truncate min-w-0">{rule.pattern}</span>
                    <span class="tabular-nums opacity-60">({formatCount(rule.count)})</span>
                </button>
                <button
                    type="button"
                    onclick={() => startEdit(rule)}
                    class="opacity-60 hover:opacity-100"
                    title="Edit pattern"
                    aria-label="Edit pattern {rule.pattern}"
                >✎</button>
                <button
                    type="button"
                    onclick={() => store.removeRule(rule)}
                    class="opacity-60 hover:opacity-100"
                    title="Remove"
                    aria-label="Remove pattern {rule.pattern}"
                >✕</button>
            </span>
        {/if}
    {/each}
</div>
