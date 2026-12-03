// ============ 页面 3:吹氩制度 ============
import { state, saveState, notifyStateChange } from '../state.js';
import { avgFlow, regimeDuration, mixingTimeCorr, criticalFlow, slagEyeRadius, ladleGeom } from '../physics.js';
import { regimeChart } from '../charts.js';
import { el, fmt, toast } from '../ui.js';
const PRESETS = {
    '三级制度(强-中-软)': [
        { startMin: 0, endMin: 3, flow: 500 }, { startMin: 3, endMin: 9, flow: 300 }, { startMin: 9, endMin: 12, flow: 120 },
    ],
    '恒流量': [{ startMin: 0, endMin: 10, flow: 300 }],
    '强搅拌(短流程)': [
        { startMin: 0, endMin: 4, flow: 550 }, { startMin: 4, endMin: 8, flow: 250 },
    ],
    '软吹为主(钙处理后)': [
        { startMin: 0, endMin: 2, flow: 350 }, { startMin: 2, endMin: 10, flow: 130 },
    ],
};
export function renderRegime(root) {
    const table = el('table', { class: 'data-table' });
    const chart = el('canvas', { style: 'width:100%;height:260px' });
    const stats = el('div', { class: 'stat-row' });
    const warn = el('div', { class: 'warn-box' });
    function commit() { saveState(); notifyStateChange(); renderAll(); }
    function renderTable() {
        table.innerHTML = '';
        const head = el('tr', {}, el('th', {}, '段'), el('th', {}, '开始 min'), el('th', {}, '结束 min'), el('th', {}, '流量 NL/min'), el('th', {}, '氩耗 NL'), el('th', {}, ''));
        table.append(el('thead', {}, head));
        const body = el('tbody');
        state.regime.forEach((s, i) => {
            const mkNum = (v, step, cb) => {
                const inp = el('input', { type: 'number', step, value: String(v) });
                inp.onchange = () => { const x = parseFloat(inp.value); if (isFinite(x)) {
                    cb(x);
                    commit();
                } };
                return inp;
            };
            const del = el('button', { class: 'btn small danger' }, '删');
            del.onclick = () => { state.regime.splice(i, 1); commit(); };
            body.append(el('tr', {}, el('td', {}, String(i + 1)), el('td', {}, mkNum(s.startMin, '0.5', x => s.startMin = x)), el('td', {}, mkNum(s.endMin, '0.5', x => s.endMin = x)), el('td', {}, mkNum(s.flow, '10', x => s.flow = Math.max(0, x))), el('td', {}, fmt(s.flow * (s.endMin - s.startMin), 0)), el('td', {}, del)));
        });
        table.append(body);
    }
    function renderStats() {
        const dur = regimeDuration(state.regime);
        const avg = avgFlow(state.regime);
        const total = state.regime.reduce((s, x) => s + x.flow * (x.endMin - x.startMin), 0);
        const qCrit = criticalFlow(state.ladle);
        const maxF = Math.max(0, ...state.regime.map(s => s.flow));
        const tau = mixingTimeCorr(avg, state.ladle, state.plugs);
        const { R } = ladleGeom(state.ladle);
        stats.innerHTML = '';
        const items = [
            ['总时长', `${fmt(dur, 1)} min`],
            ['平均流量', `${fmt(avg, 0)} NL/min`],
            ['总氩耗', `${fmt(total, 0)} NL`],
            ['预计混匀时间', `${fmt(tau, 0)} s`],
            ['卷渣临界流量', `${fmt(qCrit, 0)} NL/min`],
            ['最大渣眼半径', `${fmt(slagEyeRadius(maxF, state.ladle), 2)} m`],
        ];
        for (const [k, v] of items)
            stats.append(el('div', { class: 'stat' }, el('b', {}, v), el('span', {}, k)));
        warn.innerHTML = '';
        // 校验
        let sorted = true;
        for (let i = 1; i < state.regime.length; i++)
            if (state.regime[i].startMin < state.regime[i - 1].endMin)
                sorted = false;
        if (!sorted)
            warn.append(el('div', { class: 'warn' }, '⚠ 时间段存在重叠,请检查起止时间'));
        if (maxF > qCrit)
            warn.append(el('div', { class: 'warn' }, `⚠ 最大流量 ${fmt(maxF, 0)} NL/min 超过卷渣临界 ${fmt(qCrit, 0)} NL/min,渣眼占熔池半径 ${fmt(slagEyeRadius(maxF, state.ladle) / R * 100, 0)}%,存在卷渣风险`));
        if (avg < 150)
            warn.append(el('div', { class: 'warn' }, '⚠ 平均流量偏低,夹杂物上浮驱动力不足,混匀时间偏长'));
    }
    function renderAll() {
        renderTable();
        renderStats();
        regimeChart(chart, state.regime, criticalFlow(state.ladle));
    }
    const btnAdd = el('button', { class: 'btn' }, '+ 增加时间段');
    btnAdd.onclick = () => {
        const last = state.regime[state.regime.length - 1];
        const t0 = last ? last.endMin : 0;
        state.regime.push({ startMin: t0, endMin: t0 + 2, flow: 200 });
        commit();
    };
    const sel = el('select', { class: 'select' }, el('option', {}, '载入预设制度…'), ...Object.keys(PRESETS).map(k => el('option', {}, k)));
    sel.onchange = () => {
        const p = PRESETS[sel.value];
        if (p) {
            state.regime = p.map(s => ({ ...s }));
            commit();
            toast(`已载入:${sel.value}`);
        }
        sel.value = '载入预设制度…';
    };
    root.append(el('div', { class: 'card wide' }, el('h2', {}, '吹氩制度(分时段流量)'), el('div', { class: 'btn-row' }, btnAdd, sel), table, warn, stats, chart));
    renderAll();
}
//# sourceMappingURL=regime.js.map