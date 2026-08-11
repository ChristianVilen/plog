<script>
    import { onMount } from "svelte";
    import { formatCount, formatLogLevel } from "./format.js";

    let { store } = $props();

    // Once per second, diff the store's cumulative counters into a rolling
    // 60-sample window. The hot ingest path never touches any of this.
    const WINDOW = 60;
    const W = 180;
    const H = 26;
    const PAD = 2;

    // Series colors, validated as a pair for colorblind separation on a dark
    // surface (dataviz palette check): entries blue, errors red.
    const ENTRY_COLOR = "#3987e5";
    const ERROR_COLOR = "#e66767";

    let samples = $state([]); // [{rate, errRate}] newest last
    let levels = $state([]); // [{label, class, count}] for levels seen so far
    let hover = $state(null); // {i, px} while the pointer is over the plot

    onMount(() => {
        let last = store.statsCounters();
        const id = setInterval(() => {
            const cur = store.statsCounters();
            samples.push({ rate: cur.total - last.total, errRate: cur.errors - last.errors });
            if (samples.length > WINDOW) samples.shift();
            last = cur;

            const totals = store.levelTotals();
            const out = [];
            for (const lv of [60, 50, 40, 30, 20, 10]) {
                const n = totals.get(lv);
                if (n) out.push({ ...formatLogLevel(lv), count: n });
            }
            levels = out;
        }, 1000);
        return () => clearInterval(id);
    });

    let maxRate = $derived(samples.reduce((m, s) => Math.max(m, s.rate), 1));
    let current = $derived(samples.length ? samples[samples.length - 1] : { rate: 0, errRate: 0 });

    // Newest sample is anchored to the right edge; history grows leftwards.
    function x(i) {
        return PAD + ((WINDOW - samples.length + i) / (WINDOW - 1)) * (W - 2 * PAD);
    }
    function y(v) {
        return H - PAD - (v / maxRate) * (H - 2 * PAD);
    }
    function points(key) {
        let out = "";
        for (let i = 0; i < samples.length; i++) {
            out += `${x(i).toFixed(1)},${y(samples[i][key]).toFixed(1)} `;
        }
        return out;
    }

    function onMove(e) {
        const rect = e.currentTarget.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const i = Math.round(((px - PAD) / (W - 2 * PAD)) * (WINDOW - 1) - (WINDOW - samples.length));
        hover = i >= 0 && i < samples.length ? { i, px: x(i) } : null;
    }
</script>

<div
    class="flex items-center gap-3 px-4 py-1 border-b border-green-900 bg-green-950/80 flex-shrink-0 text-xs font-mono text-stone-400"
>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="relative" onmousemove={onMove} onmouseleave={() => (hover = null)}>
        <svg width={W} height={H} aria-label="Entries per second over the last minute">
            {#if samples.length > 1}
                <polyline
                    points={points("rate")}
                    fill="none"
                    stroke={ENTRY_COLOR}
                    stroke-width="2"
                    stroke-linejoin="round"
                />
                <polyline
                    points={points("errRate")}
                    fill="none"
                    stroke={ERROR_COLOR}
                    stroke-width="2"
                    stroke-linejoin="round"
                />
            {/if}
            {#if hover}
                <line x1={hover.px} y1="0" x2={hover.px} y2={H} stroke="rgba(255,255,255,0.35)" />
            {/if}
        </svg>
        {#if hover}
            <div
                class="absolute bottom-full mb-1 px-2 py-0.5 rounded bg-stone-900 text-stone-200 whitespace-nowrap pointer-events-none z-10"
                style="left: {Math.min(hover.px, W - 60)}px;"
            >
                {samples[hover.i].rate}/s · {samples[hover.i].errRate} err ·
                {samples.length - 1 - hover.i}s ago
            </div>
        {/if}
    </div>

    <!-- Legend + current rates: colored dot carries identity, text stays neutral. -->
    <span class="flex items-center gap-1" title="Entries per second">
        <span class="w-2 h-2 rounded-full" style="background-color: {ENTRY_COLOR};"></span>
        {current.rate}/s
    </span>
    <span class="flex items-center gap-1" title="Errors (level ≥ 50) per second">
        <span class="w-2 h-2 rounded-full" style="background-color: {ERROR_COLOR};"></span>
        {current.errRate} err/s
    </span>

    <span class="ml-auto flex items-center gap-2">
        {#each levels as l (l.label)}
            <span title="{l.label.trim()}: {l.count} total">
                <span class={l.class}>●</span>
                {formatCount(l.count)}
            </span>
        {/each}
    </span>
</div>
