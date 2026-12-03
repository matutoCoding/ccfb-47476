// ============ 页面 2:透气砖布置 ============
import { state, saveState, notifyStateChange } from '../state.js';
import { ladleGeom, plugFactor } from '../physics.js';
import { el, fmt, toast } from '../ui.js';
export function renderPlugs(root) {
    let selected = 0;
    let nextId = Math.max(0, ...state.plugs.map(p => p.id)) + 1;
    const canvas = el('canvas', { class: 'plug-view', height: '420' });
    const listDiv = el('div', { class: 'plug-list' });
    const info = el('div', { class: 'stat-row' });
    const btnAdd = el('button', { class: 'btn' }, '+ 增加透气砖');
    const btnDel = el('button', { class: 'btn danger' }, '− 移除选中');
    btnAdd.onclick = () => {
        if (state.plugs.length >= 4) {
            toast('最多 4 块透气砖');
            return;
        }
        const angle = state.plugs.length * 137;
        state.plugs.push({ id: nextId++, r: ladleGeom(state.ladle).R * 0.63, angleDeg: angle, share: 1 });
        normalizeShares();
        selected = state.plugs.length - 1;
        commit();
    };
    btnDel.onclick = () => {
        if (state.plugs.length <= 1) {
            toast('至少保留 1 块透气砖');
            return;
        }
        state.plugs.splice(selected, 1);
        selected = Math.max(0, selected - 1);
        normalizeShares();
        commit();
    };
    function normalizeShares() {
        const each = 1 / state.plugs.length;
        state.plugs.forEach(p => p.share = each);
    }
    function commit() {
        saveState();
        notifyStateChange();
        draw();
        renderList();
        renderInfo();
    }
    // ---------- 俯视图 ----------
    function toCanvas(p, w, h) {
        const { R } = ladleGeom(state.ladle);
        const scale = (Math.min(w, h) / 2 - 30) / R;
        const a = p.angleDeg * Math.PI / 180;
        return [w / 2 + p.r * Math.cos(a) * scale, h / 2 - p.r * Math.sin(a) * scale, scale];
    }
    function draw() {
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || 480, h = 420;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const { R } = ladleGeom(state.ladle);
        const scale = (Math.min(w, h) / 2 - 30) / R;
        // 包底圆
        ctx.strokeStyle = '#54627a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, R * scale, 0, 7);
        ctx.stroke();
        // 0.63R 参考圆(推荐布置半径)
        ctx.strokeStyle = '#2f4a3a';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, R * 0.63 * scale, 0, 7);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#4a7a5e';
        ctx.font = '11px sans-serif';
        ctx.fillText('推荐 0.63R', w / 2 + R * 0.63 * scale * 0.72, h / 2 - R * 0.63 * scale * 0.72 - 6);
        // 透气砖
        state.plugs.forEach((p, i) => {
            const [x, y] = toCanvas(p, w, h);
            ctx.beginPath();
            ctx.arc(x, y, 13, 0, 7);
            ctx.fillStyle = i === selected ? '#4fc3f7' : '#2a6a8a';
            ctx.fill();
            ctx.strokeStyle = i === selected ? '#bfe9ff' : '#4fc3f7';
            ctx.stroke();
            ctx.fillStyle = '#04121c';
            ctx.font = 'bold 12px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(i + 1), x, y);
            ctx.fillStyle = '#c9d4e3';
            ctx.font = '11px sans-serif';
            ctx.fillText(`${(p.share * 100).toFixed(0)}%`, x, y + 24);
        });
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#8fa0b8';
        ctx.fillText('拖动圆点调整位置(限制在包底内)', 12, h - 12);
    }
    // 拖动
    let dragging = false;
    canvas.addEventListener('pointerdown', e => {
        const [px, py] = pick(e);
        const hit = state.plugs.findIndex(p => {
            const [x, y] = toCanvas(p, canvas.clientWidth, 420);
            return Math.hypot(x - px, y - py) < 18;
        });
        if (hit >= 0) {
            selected = hit;
            dragging = true;
            canvas.setPointerCapture(e.pointerId);
            draw();
            renderList();
        }
    });
    canvas.addEventListener('pointermove', e => {
        if (!dragging)
            return;
        const [px, py] = pick(e);
        const w = canvas.clientWidth, h = 420;
        const { R } = ladleGeom(state.ladle);
        const scale = (Math.min(w, h) / 2 - 30) / R;
        const dx = px - w / 2, dy = -(py - h / 2);
        const r = Math.min(Math.hypot(dx, dy) / scale, R * 0.92);
        const ang = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
        const p = state.plugs[selected];
        p.r = Math.round(r * 100) / 100;
        p.angleDeg = Math.round(ang);
        draw();
        renderList();
    });
    canvas.addEventListener('pointerup', () => { if (dragging) {
        dragging = false;
        commit();
    } });
    function pick(e) {
        const rect = canvas.getBoundingClientRect();
        return [e.clientX - rect.left, e.clientY - rect.top];
    }
    // ---------- 列表 ----------
    function renderList() {
        listDiv.innerHTML = '';
        const { R } = ladleGeom(state.ladle);
        state.plugs.forEach((p, i) => {
            const row = el('div', { class: 'plug-row' + (i === selected ? ' sel' : '') });
            row.onclick = () => { selected = i; draw(); renderList(); };
            const rInp = el('input', { type: 'number', step: '0.05', min: '0', max: fmt(R * 0.95, 2), value: String(p.r) });
            const aInp = el('input', { type: 'number', step: '5', value: String(p.angleDeg) });
            const sInp = el('input', { type: 'range', min: '5', max: '100', value: String(Math.round(p.share * 100)) });
            const sVal = el('em', {}, `${Math.round(p.share * 100)}%`);
            rInp.onchange = () => { p.r = Math.min(parseFloat(rInp.value) || 0, R * 0.95); commit(); };
            aInp.onchange = () => { p.angleDeg = ((parseFloat(aInp.value) || 0) % 360 + 360) % 360; commit(); };
            sInp.oninput = () => { sVal.textContent = `${sInp.value}%`; };
            sInp.onchange = () => { p.share = parseInt(sInp.value) / 100; commit(); };
            row.append(el('b', {}, `砖 ${i + 1}`), el('label', {}, el('span', {}, '半径 m'), rInp), el('label', {}, el('span', {}, '角度°'), aInp), el('label', {}, el('span', {}, '流量比'), sInp, sVal));
            listDiv.append(row);
        });
        // 流量份额归一提示
        const sum = state.plugs.reduce((s, p) => s + p.share, 0);
        if (Math.abs(sum - 1) > 0.01) {
            const b = el('button', { class: 'btn small' }, `流量比合计 ${(sum * 100).toFixed(0)}%,点击归一化`);
            b.onclick = () => { state.plugs.forEach(p => p.share /= sum); commit(); };
            listDiv.append(b);
        }
    }
    function renderInfo() {
        const { R } = ladleGeom(state.ladle);
        info.innerHTML = '';
        const items = [
            ['透气砖数量', String(state.plugs.length)],
            ['布置因子', fmt(plugFactor(state.plugs, R), 2)],
            ['平均 r/R', fmt(state.plugs.reduce((s, p) => s + p.r / R, 0) / state.plugs.length, 2)],
        ];
        for (const [k, v] of items)
            info.append(el('div', { class: 'stat' }, el('b', {}, v), el('span', {}, k)));
    }
    const left = el('div', { class: 'card' }, el('h2', {}, '包底俯视(拖动调整)'), canvas, info);
    const right = el('div', { class: 'card' }, el('h2', {}, '透气砖参数'), el('div', { class: 'btn-row' }, btnAdd, btnDel), listDiv, el('p', { class: 'hint' }, '双砖 180° 对称布置于 0.63R 处混匀效果最好;过于偏心或过于靠中心都会延长混匀时间。'));
    root.append(el('div', { class: 'two-col' }, left, right));
    draw();
    renderList();
    renderInfo();
}
//# sourceMappingURL=plugs.js.map