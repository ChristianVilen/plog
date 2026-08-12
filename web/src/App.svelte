<script>
    import { onMount, untrack } from "svelte";
    import { LogStore } from "./lib/logstore.svelte.js";
    import { connect } from "./lib/stream.js";
    import { formatCount } from "./lib/format.js";
    import Sidebar from "./lib/Sidebar.svelte";
    import VirtualList from "./lib/VirtualList.svelte";
    import LogRow from "./lib/LogRow.svelte";
    import Modal from "./lib/Modal.svelte";
    import HelpOverlay from "./lib/HelpOverlay.svelte";
    import RulesBar from "./lib/RulesBar.svelte";
    import StatsStrip from "./lib/StatsStrip.svelte";

    const store = new LogStore();

    let list = $state(null);
    let openRec = $state(null);
    let showHelp = $state(false);

    onMount(() => {
        const disconnect = connect({
            onBatch: (batch) => store.add(batch),
            onState: (s) => (store.connection = s),
            onConfig: (cfg) => store.setMaxEntries(cfg.maxBuffer),
            onEof: () => (store.ended = true),
        });
        return disconnect;
    });

    function navigate(offset) {
        if (!openRec) return;
        const i = store.visibleIndexOf(openRec);
        if (i === -1) return;
        const next = store.visibleAt(i + offset);
        if (next) openRec = next;
    }

    function hideOlder(time) {
        const iso = new Date(time).toISOString();
        store.setSince(iso);
        openRec = null;
    }

    function hideSimilar(msg) {
        store.addRule(msg, "exclude");
        openRec = null;
    }

    // Click-to-filter from the detail view: AND the clause onto the query
    // and close the modal so the filtered list is immediately visible.
    function addFilterClause(clause) {
        store.appendClause(clause);
        openRec = null;
    }

    // "N new entries" while scrolled up: snapshot the visible count when the
    // view unpins from the bottom; the badge shows what arrived since.
    let follow = $state(true);
    let unpinnedCount = $state(0);
    $effect(() => {
        if (!follow) unpinnedCount = untrack(() => store.visibleCount);
    });
    let missed = $derived(follow ? 0 : Math.max(0, store.visibleCount - unpinnedCount));

    // Error jumping: n/p (and the side buttons) walk the visible list between
    // entries at level >= 50, briefly flashing the target row.
    let errorCursor = -1;
    let flashId = $state(null);
    let flashTimer;
    function jumpError(dir) {
        const count = store.visibleCount;
        if (count === 0) return;
        let from = errorCursor;
        if (from < 0 || from >= count) from = dir > 0 ? -1 : count;
        let i = store.findLevelIndex(from, dir);
        if (i === -1) {
            // Wrap around once so n/p always cycle through all errors.
            i = store.findLevelIndex(dir > 0 ? -1 : count, dir);
        }
        if (i === -1) return;
        errorCursor = i;
        list?.scrollToIndex(i);
        flashId = store.visibleAt(i).id;
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => (flashId = null), 900);
    }

    function onKeydown(e) {
        if (showHelp) {
            if (e.key === "Escape" || e.key === "?") showHelp = false;
            return;
        }
        if (openRec) {
            if (e.key === "Escape") openRec = null;
            else if (e.key === "ArrowUp" || e.key === "k") navigate(-1);
            else if (e.key === "ArrowDown" || e.key === "j") navigate(1);
            return;
        }
        const t = e.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
        if (e.key === "n") jumpError(1);
        else if (e.key === "p") jumpError(-1);
        else if (e.key === "?") showHelp = true;
    }
</script>

<svelte:window onkeydown={onKeydown} />

{#if openRec}
    <Modal
        rec={openRec}
        onclose={() => (openRec = null)}
        onnav={navigate}
        onhideolder={hideOlder}
        onhidesimilar={hideSimilar}
        onfilter={addFilterClause}
    />
{/if}

{#if showHelp}
    <HelpOverlay onclose={() => (showHelp = false)} />
{/if}

<main class="h-screen flex items-stretch">
    <Sidebar {store} />

    <div class="relative flex-grow bg-green-950 text-stone-100 min-w-0 flex flex-col">
        <StatsStrip {store} />
        <RulesBar {store} />

        <div class="flex-grow min-h-0">
            <VirtualList
                bind:this={list}
                bind:follow
                count={store.visibleCount}
                rowHeight={24}
                item={(i) => store.visibleAt(i)}
                trimmed={store.trimmedVisible}
            >
                {#snippet row(rec)}
                    {#if rec}
                        <LogRow
                            {rec}
                            flash={flashId === rec.id}
                            highlight={store.highlightOf(rec)}
                            terms={store.searchTerms}
                            onpkg={(k) => store.setPackage(k)}
                            onclick={() => (openRec = rec)}
                        />
                    {/if}
                {/snippet}
            </VirtualList>
        </div>

        <div class="absolute right-8 bottom-6 flex flex-col items-center gap-2">
            {#each [{ dir: -1, label: "↑!", title: "Previous error (p)" }, { dir: 1, label: "↓!", title: "Next error (n)" }] as jump (jump.dir)}
                <button
                    type="button"
                    onclick={() => jumpError(jump.dir)}
                    class="w-9 h-9 rounded-full bg-red-700/80 hover:bg-red-600 text-white text-sm flex items-center justify-center shadow-lg"
                    title={jump.title}
                    aria-label={jump.title}
                >
                    {jump.label}
                </button>
            {/each}
            <div class="relative">
                <button
                    type="button"
                    onclick={() => list?.scrollToBottom()}
                    class="w-12 h-12 rounded-full bg-blue-500 hover:bg-blue-400 text-white text-2xl flex items-center justify-center shadow-lg"
                    title="Scroll to bottom"
                    aria-label="Scroll to bottom"
                >
                    ↓
                </button>
                {#if missed > 0}
                    <span
                        class="absolute -top-1.5 -right-1.5 min-w-5 px-1 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-bold text-center leading-none pointer-events-none"
                        title="New entries since you scrolled up"
                    >
                        {formatCount(missed)}
                    </span>
                {/if}
            </div>
            <button
                type="button"
                onclick={() => (showHelp = true)}
                class="w-9 h-9 rounded-full bg-stone-700/80 hover:bg-stone-600 text-stone-200 text-sm font-bold flex items-center justify-center shadow-lg"
                title="Keyboard shortcuts (?)"
                aria-label="Keyboard shortcuts"
            >
                ?
            </button>
        </div>
    </div>
</main>
