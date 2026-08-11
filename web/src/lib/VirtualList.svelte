<script>
    import { tick } from "svelte";

    // A windowed list for fixed-height rows. Renders only the rows in view
    // (plus a small overscan), so a million entries cost the same as a screenful.
    let {
        count, // total number of rows
        rowHeight = 24,
        item, // (index) => record
        row, // snippet(record) for a single row
        follow = $bindable(true), // whether the view is pinned to the bottom
        trimmed = 0, // cumulative rows dropped from the front (memory cap)
    } = $props();

    const overscan = 8;

    let viewport = $state(null);
    let clientHeight = $state(0);
    let scrollTop = $state(0);

    let start = $derived(Math.max(0, Math.floor(scrollTop / rowHeight) - overscan));
    let perScreen = $derived(Math.ceil(clientHeight / rowHeight) + overscan * 2);
    let end = $derived(Math.min(count, start + perScreen));

    let rows = $derived.by(() => {
        const out = [];
        for (let i = start; i < end; i++) out.push({ i, rec: item(i) });
        return out;
    });

    function onScroll() {
        scrollTop = viewport.scrollTop;
        const dist = viewport.scrollHeight - (viewport.scrollTop + viewport.clientHeight);
        follow = dist < rowHeight * 2;
    }

    export function scrollToBottom() {
        if (viewport) viewport.scrollTop = viewport.scrollHeight;
    }

    // Center row i in the viewport and unpin from the bottom.
    export function scrollToIndex(i) {
        if (!viewport) return;
        follow = false;
        viewport.scrollTop = Math.max(0, i * rowHeight - (viewport.clientHeight - rowHeight) / 2);
    }

    // When the memory cap drops rows from the front, everything above shifts
    // up; pull scrollTop back by the same distance so a reader who scrolled
    // up keeps looking at the same lines. Pinned-to-bottom needs no help.
    // The first run only records the baseline (null guard), so a remount
    // after earlier trimming doesn't cause a spurious jump.
    let lastTrimmed = null;
    $effect(() => {
        const t = trimmed;
        if (lastTrimmed !== null && t > lastTrimmed && viewport && !follow) {
            viewport.scrollTop = Math.max(0, viewport.scrollTop - (t - lastTrimmed) * rowHeight);
        }
        lastTrimmed = t;
    });

    // Keep the view pinned to the newest entries while following.
    $effect(() => {
        count; // track new arrivals
        if (follow && viewport) {
            tick().then(() => {
                if (viewport) viewport.scrollTop = viewport.scrollHeight;
            });
        }
    });
</script>

<div
    class="relative h-full overflow-auto"
    bind:this={viewport}
    bind:clientHeight
    onscroll={onScroll}
>
    <div style="height: {count * rowHeight}px; position: relative;">
        {#each rows as { i, rec } (rec ? rec.id : i)}
            <div
                style="position: absolute; top: {i * rowHeight}px; left: 0; right: 0; height: {rowHeight}px;"
            >
                {@render row(rec)}
            </div>
        {/each}
    </div>
</div>
