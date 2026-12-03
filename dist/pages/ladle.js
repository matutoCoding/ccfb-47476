// ============ 页面 1:钢包参数 ============
import { state, saveState, notifyStateChange } from '../state.js';
import { ladleGeom } from '../physics.js';
import { el, fmt } from '../ui.js';
export function renderLadle(root) {
    const l = state.ladle;
    const card = el('div', { class: 'card' });
    card.append(el('h2', {}, '钢包参数'));
    const form = el('div', { class: 'form-grid' });
    const mkInput = (label, key, step, unit, min = '0') => {
        const inp = el('input', { type: 'number', step, min, value: String(l[key]) });
        inp.addEventListener('change', () => {
            const v = parseFloat(inp.value);
            if (isFinite(v) && v > 0) {
                l[key] = v;
                saveState();
                notifyStateChange();
                update();
            }
        });
        form.append(el('label', {}, el('span', {}, label), inp, el('em', {}, unit)));
        return inp;
    };
    mkInput('公称容量', 'capacityT', '5', 't');
    mkInput('钢包内径', 'diameter', '0.05', 'm');
    mkInput('液面高度', 'level', '0.05', 'm');
    mkInput('渣层厚度', 'slagThk', '0.01', 'm');
    const stats = el('div', { class: 'stat-row' });
    const canvas = el('canvas', { class: 'schematic', height: '340' });
    function update() {
        const g = ladleGeom(l);
        stats.innerHTML = '';
        const items = [
            ['钢液净重', `${fmt(g.tonnage, 1)} t`],
            ['熔池半径', `${fmt(g.R, 2)} m`],
            ['钢液体积', `${fmt(g.volume, 1)} m³`],
            ['高径比', fmt(g.H / l.diameter, 2)],
            ['熔池表面积', `${fmt(Math.PI * g.R * g.R, 1)} m²`],
        ];
        for (const [k, v] of items)
            stats.append(el('div', { class: 'stat' }, el('b', {}, v), el('span', {}, k)));
        draw();
    }
    function draw() {
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || 520, h = 340;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const g = ladleGeom(l);
        // 按比例画剖面
        const margin = 60;
        const scale = Math.min((w - margin * 2) / l.diameter, (h - margin * 1.4) / (g.H * 1.25));
        const lw = l.diameter * scale, lh = g.H * scale;
        const x0 = (w - lw) / 2, y0 = h - margin * 0.7 - lh;
        // 包壁(梯形外壳)
        ctx.strokeStyle = '#54627a';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0, y0, lw, lh);
        ctx.strokeStyle = '#3a4a63';
        ctx.strokeRect(x0 - 8, y0 - 8, lw + 16, lh + 8);
        // 钢液
        ctx.fillStyle = 'rgba(255, 120, 30, 0.25)';
        ctx.fillRect(x0, y0, lw, lh);
        // 渣层
        const slagH = Math.max(3, l.slagThk * scale);
        ctx.fillStyle = 'rgba(120, 120, 110, 0.55)';
        ctx.fillRect(x0, y0, lw, slagH);
        // 标注
        ctx.fillStyle = '#c9d4e3';
        ctx.font = '12px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`内径 ${fmt(l.diameter, 2)} m`, w / 2, y0 + lh + 22);
        ctx.save();
        ctx.translate(x0 - 30, y0 + lh / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(`液面高 ${fmt(l.level, 2)} m`, 0, 0);
        ctx.restore();
        ctx.textAlign = 'left';
        ctx.fillText('渣层', x0 + 6, y0 + slagH / 2 + 4);
        ctx.fillStyle = '#ff9a4a';
        ctx.fillText(`钢液 ${fmt(g.tonnage, 0)} t`, x0 + 6, y0 + lh / 2);
    }
    card.append(form, el('hr'), stats);
    const right = el('div', { class: 'card' }, el('h2', {}, '剖面示意'), canvas);
    root.append(el('div', { class: 'two-col' }, card, right));
    update();
}
//# sourceMappingURL=ladle.js.map