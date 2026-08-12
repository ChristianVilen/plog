<script>
    // Recursive JSON tree for the detail modal. Compared to a flat
    // pretty-print: objects/arrays collapse, multi-line strings (stack
    // traces) render with real newlines, the top-level `time` field gets a
    // readable timestamp comment, and clicking a value filters on
    // `path=value`.
    import Self from "./JsonTree.svelte";
    import { formatTime } from "./format.js";
    import { filterClause } from "./query.js";

    let { value, keyName = null, path = [], last = true, onfilter } = $props();

    let isArr = $derived(Array.isArray(value));
    let isObj = $derived(value !== null && typeof value === "object" && !isArr);
    let entries = $derived(
        isObj ? Object.entries(value) : isArr ? value.map((v, i) => [i, v]) : [],
    );
    let multiline = $derived(typeof value === "string" && value.includes("\n"));
    let collapsed = $state(false);

    let open = $derived(isArr ? "[" : "{");
    let close = $derived(isArr ? "]" : "}");
    let summary = $derived.by(() => {
        const noun = isArr ? "item" : "key";
        const n = entries.length;
        return `… ${n} ${noun}${n === 1 ? "" : "s"}`;
    });

    let clause = $derived(
        path.length > 0 && !isObj && !isArr && !multiline ? filterClause(path, value) : null,
    );
    let clickable = $derived(clause !== null && Boolean(onfilter));
    // Only the root pino `time` field is known to be epoch milliseconds.
    let isRootTime = $derived(
        path.length === 1 && keyName === "time" && typeof value === "number",
    );

    function valueClass(v) {
        if (typeof v === "string") return "text-green-300";
        if (typeof v === "number") return "text-blue-300";
        if (typeof v === "boolean") return "text-red-300 font-bold";
        return "text-stone-400 font-bold"; // null
    }

    function display(v) {
        return typeof v === "string" ? `"${v}"` : JSON.stringify(v);
    }
</script>

{#snippet key()}{#if keyName !== null}<span class="text-sky-300">"{keyName}"</span>{": "}{/if}{/snippet}

{#if isObj || isArr}
    <div>
        <button
            type="button"
            class="inline-block w-4 text-left text-stone-500 hover:text-stone-200 select-none"
            onclick={() => (collapsed = !collapsed)}
            title={collapsed ? "Expand" : "Collapse"}
            aria-label="{collapsed ? 'Expand' : 'Collapse'} {keyName ?? 'root'}"
        >{collapsed ? "▸" : "▾"}</button>{@render key()}{open}
        {#if collapsed}
            <button
                type="button"
                class="text-stone-500 hover:text-stone-300"
                onclick={() => (collapsed = false)}
            >{summary}</button>
            {close}{#if !last},{/if}
        {/if}
    </div>
    {#if !collapsed}
        <div class="pl-6">
            {#each entries as [k, v], i (k)}
                <Self
                    value={v}
                    keyName={isArr ? null : String(k)}
                    path={[...path, String(k)]}
                    last={i === entries.length - 1}
                    {onfilter}
                />
            {/each}
        </div>
        <div><span class="inline-block w-4"></span>{close}{#if !last},{/if}</div>
    {/if}
{:else if multiline}
    <div>
        <span class="inline-block w-4"></span>{@render key()}
        <div class="ml-6 my-0.5 pl-3 border-l-2 border-green-800/70 whitespace-pre-wrap break-words text-green-300">{value}</div>
    </div>
{:else}
    <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
    <div class="break-words">
        <span class="inline-block w-4"></span>{@render key()}<span
            class="{valueClass(value)}{clickable ? ' cursor-pointer hover:underline decoration-dotted' : ''}"
            title={clickable ? `Filter: ${clause}` : undefined}
            onclick={clickable ? () => onfilter(clause) : undefined}
        >{display(value)}</span>{#if !last},{/if}{#if isRootTime}<span class="text-stone-500 select-none">  ⇢ {formatTime(value)}</span>{/if}
    </div>
{/if}
