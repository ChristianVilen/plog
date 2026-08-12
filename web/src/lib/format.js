// Shared, dependency-free formatting helpers.

// `class` colors text on the dark log surface; `badge` is a solid fill for
// the light modal header.
const LEVELS = {
    60: { label: "FATAL", class: "text-red-400", badge: "bg-red-700" },
    50: { label: "ERROR", class: "text-red-400", badge: "bg-red-600" },
    40: { label: "WARN ", class: "text-yellow-500", badge: "bg-amber-500" },
    30: { label: "INFO ", class: "text-green-400", badge: "bg-green-600" },
    20: { label: "DEBUG", class: "text-blue-400", badge: "bg-blue-500" },
    10: { label: "TRACE", class: "text-gray-500", badge: "bg-stone-400" },
};

export function formatLogLevel(level) {
    return (
        LEVELS[level] ?? { label: String(level ?? ""), class: "text-stone-400", badge: "bg-stone-500" }
    );
}

export const LEVEL_CHOICES = [
    { value: null, label: "All" },
    { value: 60, label: "Fatal" },
    { value: 50, label: "Error" },
    { value: 40, label: "Warn" },
    { value: 30, label: "Info" },
    { value: 20, label: "Debug" },
    { value: 10, label: "Trace" },
];

export function formatTime(time) {
    const d = new Date(time);
    if (Number.isNaN(d.getTime())) return "(invalid time)";
    return d.toISOString().replace(/\.\d{3}/, "").replace("T", " ").replace("Z", "");
}

export function relativeTime(ms) {
    if (ms < 0) ms = 0;
    if (ms < 60_000) return `${Math.round(ms / 1000)}s ago`;
    if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m ago`;
    return `${Math.round(ms / 3_600_000)}h ago`;
}

// Label for a package/component key. null means "no component field".
export function packageLabel(key) {
    if (key === null) return "(no component)";
    if (key === "not-json") return "unstructured";
    return key;
}

// Colors for highlight rules, cycled by colorIdx: a solid dot for the pill
// and a translucent row tint. Colorblind-validated as a set in this order
// (adjacent-pair CVD ΔE >= 8.4 on a dark surface) — change only as a set.
export const HIGHLIGHT_COLORS = [
    { dot: "rgb(57,135,229)", bg: "rgba(57,135,229,0.25)" }, // blue
    { dot: "rgb(217,89,38)", bg: "rgba(217,89,38,0.25)" }, // orange
    { dot: "rgb(25,158,112)", bg: "rgba(25,158,112,0.25)" }, // aqua
    { dot: "rgb(201,133,0)", bg: "rgba(201,133,0,0.25)" }, // yellow
    { dot: "rgb(213,81,129)", bg: "rgba(213,81,129,0.25)" }, // magenta
    { dot: "rgb(0,131,0)", bg: "rgba(0,131,0,0.35)" }, // green
];

// Compact count for tight UI: 999 -> "999", 1234 -> "1.2K", 1200000 -> "1.2M".
const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export function formatCount(n) {
    return COMPACT.format(Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
}
