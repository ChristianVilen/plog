<script>
    import { formatTime, formatLogLevel } from "./format.js";
    import { segmentMsg } from "./query.js";

    let { rec, onclick, flash = false, highlight = null, terms = [], onpkg = null } = $props();

    let o = $derived(rec.o);
    let isUnstructured = $derived(rec.pkgKey === "not-json");
    let level = $derived(formatLogLevel(o.level));
    // Only visible rows render, so this stays O(screenful) per filter change.
    let segments = $derived(
        terms.length > 0 ? segmentMsg(o.msg == null ? "" : String(o.msg), terms) : null,
    );

    function pkgClick(e) {
        e.stopPropagation();
        onpkg?.(rec.pkgKey);
    }
</script>

{#snippet msg(cls)}
    {#if segments}
        <span class={cls}>{#each segments as s, i (i)}{#if s.hit}<span class="bg-amber-400/40 rounded-[3px]">{s.text}</span>{:else}{s.text}{/if}{/each}</span>
    {:else}
        <span class={cls}>{o.msg}</span>
    {/if}
{/snippet}

<button
    type="button"
    {onclick}
    class="block w-full text-left truncate px-4 font-mono text-[13px] leading-6 hover:bg-green-900/60 cursor-pointer transition-colors duration-500 {flash
        ? 'bg-amber-400/30'
        : ''}"
    style="height: 24px;{highlight && !flash ? ` background-color: ${highlight};` : ''}"
    title={o.msg ?? ""}
>
    {#if isUnstructured}
        <span class="text-stone-500">{formatTime(o.time)}</span>
        <span class="text-stone-600"> · </span>
        {@render msg("text-stone-400")}
    {:else}
        <span class="text-stone-500">{formatTime(o.time)}</span>
        <span class={level.class}> {level.label}</span>
        <span class="text-stone-600">: </span>
        <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
        {#if o.package}<span
                class="text-sky-400{onpkg ? ' hover:underline decoration-dotted' : ''}"
                title="Show only this component"
                onclick={onpkg ? pkgClick : undefined}
            >[{o.package}]</span>{/if}
        {@render msg("text-green-300")}
    {/if}
</button>
