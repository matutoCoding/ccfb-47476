// ============ 全局工况状态(localStorage 持久化) ============
import type { AppState } from './types.js';
import { DEFAULT_STATE } from './types.js';

const KEY = 'ladleSim.state.v1';

function clone<T>(v: T): T { return JSON.parse(JSON.stringify(v)); }

export const state: AppState = load();

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.ladle && s.plugs && s.regime) return s as AppState;
    }
  } catch { /* 忽略损坏数据 */ }
  return clone(DEFAULT_STATE);
}

export function saveState() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function resetState() {
  Object.assign(state, clone(DEFAULT_STATE));
  saveState();
}

// 简单的订阅机制,工况变化时通知(仿真页热更新参数)
type Listener = () => void;
const listeners = new Set<Listener>();
export function onStateChange(fn: Listener) { listeners.add(fn); }
export function notifyStateChange() { listeners.forEach(f => f()); }
