<script>
    import { onMount } from "svelte";
    import { LogStore } from "./lib/logstore.svelte.js";
    import { connect } from "./lib/stream.js";
    import Sidebar from "./lib/Sidebar.svelte";
    import VirtualList from "./lib/VirtualList.svelte";
    import LogRow from "./lib/LogRow.svelte";
    import Modal from "./lib/Modal.svelte";
    import ExcludeBar from "./lib/ExcludeBar.svelte";

    const store = new LogStore();

    let list = $state(null);
    let openRec = $state(null);

    onMount(() => {
        const disconnect = connect({
            onBatch: (batch) => store.add(batch),
            onState: (s) => (store.connection = s),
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
        store.addExclude(msg);
        openRec = null;
    }

    function onKeydown(e) {
        if (!openRec) return;
        if (e.key === "Escape") openRec = null;
        else if (e.key === "ArrowUp" || e.key === "k") navigate(-1);
        else if (e.key === "ArrowDown" || e.key === "j") navigate(1);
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
    />
{/if}

<main class="h-screen flex items-stretch">
    <Sidebar {store} />

    <div class="relative flex-grow bg-green-950 text-stone-100 min-w-0 flex flex-col">
        <ExcludeBar {store} />

        <div class="flex-grow min-h-0">
            <VirtualList
                bind:this={list}
                count={store.visibleCount}
                rowHeight={24}
                item={(i) => store.visibleAt(i)}
            >
                {#snippet row(rec)}
                    {#if rec}
                        <LogRow {rec} onclick={() => (openRec = rec)} />
                    {/if}
                {/snippet}
            </VirtualList>
        </div>

        <button
            type="button"
            onclick={() => list?.scrollToBottom()}
            class="absolute right-8 bottom-6 w-12 h-12 rounded-full bg-blue-500 hover:bg-blue-400 text-white text-2xl flex items-center justify-center shadow-lg"
            title="Scroll to bottom"
            aria-label="Scroll to bottom"
        >
            ↓
        </button>
    </div>
</main>
