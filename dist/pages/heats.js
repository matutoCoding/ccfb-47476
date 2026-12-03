// ============ 页面 6:炉次记录(与探伤结果关联) ============
import { getAllHeats, deleteHeat, clearHeats } from '../db.js';
import { seedIfEmpty, generateSeedHeats } from '../seed.js';
import { addHeat } from '../db.js';
import { lineChart, powerFit, regimeChart } from '../charts.js';
import { el, fmt, toast } from '../ui.js';
export function renderHeats(root) {
    const summaryRow = el('div', { class: 'stat-row' });
    const trendCanvas = el('canvas', { style: 'width:100%;height:300px' });
    const fitInfo = el('div', { class: 'hint' });
    const utCanvas = el('canvas', { style: 'width:100%;height:220px' });
    const utHint = el('div', { class: 'hint' });
    const tableWrap = el('div', { class: 'table-wrap' });
    const detail = el('div', { class: 'card detail-card', style: 'display:none' });
    let heats = [];
    async function reload() {
        heats = (await getAllHeats()).sort((a, b) => a.heatNo.localeCompare(b.heatNo));
        renderSummary();
        renderTrend();
        renderUT();
        renderTable();
    }
    // ---------- 汇总 ----------
    function renderSummary() {
        summaryRow.innerHTML = '';
        const ok = heats.filter(h => h.utResult === '合格').length;
        const taus = heats.map(h => h.mixingTimeMeas ?? h.mixingTimeCorr);
        const items = [
            ['炉次数', String(heats.length)],
            ['探伤合格率', heats.length ? `${fmt(ok / heats.length * 100, 1)}%` : '—'],
            ['平均混匀时间', taus.length ? `${fmt(taus.reduce((s, v) => s + v, 0) / taus.length, 0)} s` : '—'],
            ['平均去除率', heats.length ? `${fmt(heats.reduce((s, h) => s + h.removalRatio, 0) / heats.length * 100, 1)}%` : '—'],
            ['卷渣炉次', String(heats.filter(h => h.recontam > 0.02).length)],
        ];
        for (const [k, v] of items)
            summaryRow.append(el('div', { class: 'stat' }, el('b', {}, v), el('span', {}, k)));
    }
    // ---------- 混匀时间-流量趋势(核心) ----------
    function renderTrend() {
        const pts = heats
            .filter(h => h.avgFlow > 0)
            .map(h => [h.avgFlow, h.mixingTimeMeas ?? h.mixingTimeCorr])
            .sort((a, b) => a[0] - b[0]);
        if (pts.length < 3) {
            fitInfo.textContent = '数据不足';
            return;
        }
        const fit = powerFit(pts.map(p => p[0]), pts.map(p => p[1]));
        lineChart(trendCanvas, [
            { name: '炉次实测', points: pts, color: '#4fc3f7' },
            { name: '幂律拟合', points: fit.pts, color: '#ffb74d' },
        ], { xLabel: '平均吹氩流量 NL/min', yLabel: '混匀时间 s' });
        fitInfo.textContent =
            `拟合式:τ = ${fmt(fit.a, 1)} · Q^(${fmt(fit.b, 2)}) —— 指数约 -0.45 为正常范围;` +
                `流量翻倍,混匀时间约缩短 ${fmt((1 - Math.pow(2, fit.b)) * 100, 0)}%。`;
    }
    // ---------- 去除率 × 探伤结果 ----------
    function renderUT() {
        // 按去除率分桶统计合格率
        const bins = [0, 0.85, 0.9, 0.93, 0.96, 1.01];
        const labels = ['<85%', '85~90', '90~93', '93~96', '>96%'];
        const okRate = [];
        const cnt = [];
        for (let i = 0; i < 5; i++) {
            const inBin = heats.filter(h => h.removalRatio - h.recontam >= bins[i] && h.removalRatio - h.recontam < bins[i + 1]);
            const ok = inBin.filter(h => h.utResult === '合格').length;
            okRate.push([i, inBin.length ? ok / inBin.length * 100 : 0]);
            cnt.push([i, inBin.length]);
        }
        lineChart(utCanvas, [
            { name: '探伤合格率', points: okRate, color: '#66bb6a' },
            { name: '炉数×10', points: cnt.map(p => [p[0], p[1] * 10]), color: '#8fa0b8', dash: true },
        ], { xLabel: '纯净度区间(去除率−卷渣)→', yLabel: '合格率 %', yMin: 0, yMax: 105, xMin: -0.4, xMax: 4.4 });
        utHint.textContent = `纯净度区间:${labels.join(' | ')} —— 纯净度低于 0.90 的炉次几乎全部改判。`;
    }
    // ---------- 表格 ----------
    function renderTable() {
        tableWrap.innerHTML = '';
        const table = el('table', { class: 'data-table heats' });
        table.append(el('thead', {}, el('tr', {}, ...['炉号', '日期', '钢种', '平均流量', '最大流量', '时长', '混匀时间 s', '去除率', '卷渣', '渣眼 m', '探伤', '等级/原因', ''].map(t => el('th', {}, t)))));
        const body = el('tbody');
        for (const h of heats) {
            const tr = el('tr', { class: h.utResult === '改判' ? 'row-bad' : '' }, el('td', {}, h.heatNo), el('td', {}, h.date), el('td', {}, h.grade), el('td', {}, `${fmt(h.avgFlow, 0)}`), el('td', {}, `${fmt(h.maxFlow, 0)}`), el('td', {}, `${fmt(h.durationMin, 0)} min`), el('td', {}, h.mixingTimeMeas != null ? fmt(h.mixingTimeMeas, 0) : `~${fmt(h.mixingTimeCorr, 0)}`), el('td', {}, `${fmt(h.removalRatio * 100, 1)}%`), el('td', {}, h.recontam > 0.005 ? `${fmt(h.recontam * 100, 1)}%` : '—'), el('td', {}, fmt(h.slagEyeMax, 2)), el('td', { class: h.utResult === '合格' ? 'ok-text' : 'bad-text' }, h.utResult), el('td', {}, h.utGrade), el('td', {}));
            const del = el('button', { class: 'btn small danger' }, '删');
            del.onclick = async (e) => {
                e.stopPropagation();
                if (h.id != null)
                    await deleteHeat(h.id);
                await reload();
            };
            tr.lastElementChild.append(del);
            tr.style.cursor = 'pointer';
            tr.onclick = () => showDetail(h);
            body.append(tr);
        }
        table.append(body);
        tableWrap.append(table);
    }
    // ---------- 详情 ----------
    function showDetail(h) {
        detail.style.display = '';
        detail.innerHTML = '';
        const close = el('button', { class: 'btn small' }, '收起');
        close.onclick = () => detail.style.display = 'none';
        const regCanvas = el('canvas', { style: 'width:100%;height:200px' });
        detail.append(el('h2', {}, `炉次 ${h.heatNo} · ${h.grade} · ${h.date} `, close), el('div', { class: 'stat-row' }, el('div', { class: 'stat' }, el('b', {}, `${fmt(h.avgFlow, 0)}`), el('span', {}, '平均流量 NL/min')), el('div', { class: 'stat' }, el('b', {}, `${fmt(h.mixingTimeMeas ?? h.mixingTimeCorr, 0)} s`), el('span', {}, h.mixingTimeMeas != null ? '混匀时间(实测)' : '混匀时间(关联式)')), el('div', { class: 'stat' }, el('b', {}, `${fmt(h.removalRatio * 100, 1)}%`), el('span', {}, '去除率')), el('div', { class: 'stat' }, el('b', { class: h.utResult === '合格' ? 'ok-text' : 'bad-text' }, h.utResult), el('span', {}, `探伤 · ${h.utGrade}`))), h.note ? el('p', { class: 'warn' }, h.note) : '', el('h3', {}, '吹氩制度'), regCanvas, el('h3', {}, '透气砖布置'), el('p', { class: 'hint' }, h.plugs.map((p, i) => `砖${i + 1}: r=${fmt(p.r, 2)}m ∠${fmt(p.angleDeg, 0)}° 流量比${fmt(p.share * 100, 0)}%`).join(' · ')));
        regimeChart(regCanvas, h.regime);
        detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    // ---------- 工具按钮 ----------
    const btnReseed = el('button', { class: 'btn' }, '↻ 重新生成 30 炉测试数据');
    btnReseed.onclick = async () => {
        await clearHeats();
        for (const h of generateSeedHeats(30))
            await addHeat(h);
        await reload();
        toast('已重新生成 30 炉测试数据');
    };
    const btnCSV = el('button', { class: 'btn' }, '⬇ 导出 CSV');
    btnCSV.onclick = () => {
        const head = '炉号,日期,钢种,平均流量,最大流量,时长min,混匀时间s,去除率,卷渣,渣眼m,探伤,等级';
        const rows = heats.map(h => [h.heatNo, h.date, h.grade, h.avgFlow, h.maxFlow, h.durationMin,
            h.mixingTimeMeas ?? h.mixingTimeCorr, h.removalRatio, h.recontam, h.slagEyeMax, h.utResult, h.utGrade].join(','));
        const blob = new Blob(['﻿' + head + '\n' + rows.join('\n')], { type: 'text/csv' });
        const a = el('a', { href: URL.createObjectURL(blob), download: '炉次记录.csv' });
        a.click();
        URL.revokeObjectURL(a.href);
    };
    root.append(el('div', { class: 'card wide' }, el('h2', {}, '炉次记录与探伤关联'), el('div', { class: 'btn-row' }, btnReseed, btnCSV), summaryRow), el('div', { class: 'two-col' }, el('div', { class: 'card' }, el('h2', {}, '混匀时间 − 流量趋势'), trendCanvas, fitInfo), el('div', { class: 'card' }, el('h2', {}, '纯净度 − 探伤合格率'), utCanvas, utHint)), detail, el('div', { class: 'card wide' }, el('h2', {}, `全部炉次`), tableWrap));
    seedIfEmpty().then(seeded => { if (seeded)
        toast('已生成 30 炉测试数据'); }).then(reload);
}
//# sourceMappingURL=heats.js.map