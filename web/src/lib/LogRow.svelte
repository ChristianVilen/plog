<script>
    import { formatTime, formatLogLevel } from "./format.js";

    let { rec, onclick, flash = false, highlight = null } = $props();

    let o = $derived(rec.o);
    let isUnstructured = $derived(rec.pkgKey === "not-json");
    let level = $derived(formatLogLevel(o.level));
</script>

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
        <span class="text-stone-400">{o.msg}</span>
    {:else}
        <span class="text-stone-500">{formatTime(o.time)}</span>
        <span class={level.class}> {level.label}</span>
        <span class="text-stone-600">: </span>
        {#if o.package}<span class="text-sky-400">[{o.package}]</span>{/if}
        <span class="text-green-300">{o.msg}</span>
    {/if}
</button>
