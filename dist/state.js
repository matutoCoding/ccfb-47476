import { DEFAULT_STATE } from './types.js';
const KEY = 'ladleSim.state.v1';
function clone(v) { return JSON.parse(JSON.stringify(v)); }
export const state = load();
function load() {
    try {
        const raw = localStorage.getItem(KEY);
        if (raw) {
            const s = JSON.parse(raw);
            if (s && s.ladle && s.plugs && s.regime)
                return s;
        }
    }
    catch { /* 忽略损坏数据 */ }
    return clone(DEFAULT_STATE);
}
export function saveState() {
    localStorage.setItem(KEY, JSON.stringify(state));
}
export function resetState() {
    Object.assign(state, clone(DEFAULT_STATE));
    saveState();
}
const listeners = new Set();
export function onStateChange(fn) { listeners.add(fn); }
export function notifyStateChange() { listeners.forEach(f => f()); }
//# sourceMappingURL=state.js.map