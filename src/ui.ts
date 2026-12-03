// ============ UI 小工具 ============

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) e.append(c);
  return e;
}

export function fmt(v: number, d = 1): string {
  return v.toLocaleString('zh-CN', { maximumFractionDigits: d, minimumFractionDigits: 0 });
}

export function toast(msg: string, ms = 2200) {
  let t = document.querySelector<HTMLDivElement>('.toast');
  if (!t) { t = el('div', { class: 'toast' }); document.body.append(t); }
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t!.classList.remove('show'), ms);
}

export interface Page {
  destroy?: () => void;
}
