// ============ 页面 5:夹杂物去除 ============
import { state } from '../state.js';
import { Sim } from '../gpu/sim.js';
import { slagEyeRadius, criticalFlow, flowAt, regimeDuration, avgFlow, mixingTimeCorr, removalFraction, } from '../physics.js';
import { el, fmt, toast } from '../ui.js';
import { lineChart } from '../charts.js';
import { addHeat, countHeats } from '../db.js';
export function renderInclusions(root) {
    const gpuCanvas = el('canvas', { class: 'gpu-canvas' });
    const chart = el('canvas', { style: 'width:100%;height:220px' });
    const timeStat = el('b', {}, '0 s');
    const remStat = el('b', {}, '0.0 %');
    const rebStat = el('b', {}, '0');
    const eyeStat = el('b', {}, '—');
    const warnBox = el('div', { class: 'warn-box' });
    const resultBox = el('div', { class: 'mix-result' }, '尚未运行');
    const followChk = el('input', { type: 'checkbox' });
    followChk.checked = true;
    const flowSlider = el('input', { type: 'range', min: '50', max: '600', step: '10', value: '300' });
    const btnPlay = el('button', { class: 'btn' }, '⏸ 暂停');
    const btnReset = el('button', { class: 'btn' }, '↺ 重置');
    const speedSel = el('select', { class: 'select' }, ...[1, 4, 10, 30].map(s => el('option', { value: String(s) }, `×${s}`)));
    speedSel.value = '4';
    const btnFast = el('button', { class: 'btn primary' }, '⏩ 快速跑完整个制度');
    const btnSave = el('button', { class: 'btn' }, '💾 保存为炉次');
    let sim = null;
    let destroyed = false;
    let currentFlow = -1;
    let removed = 0, reborn = 0;
    let series = [];
    let fastMode = false;
    function removalRatio() { return Math.max(0, (removed - reborn) / (sim?.particleCount ?? 100000)); }
    function applyFlow(q) {
        const qr = Math.round(q);
        if (qr === currentFlow || !sim)
            return;
        currentFlow = qr;
        sim.setFlow(qr);
        sim.setEyeRadius(slagEyeRadius(qr, state.ladle));
        eyeStat.textContent = `${fmt(slagEyeRadius(qr, state.ladle), 2)} m`;
        const qc = criticalFlow(state.ladle);
        warnBox.innerHTML = '';
        if (qr > qc)
            warnBox.append(el('div', { class: 'warn' }, `⚠ 超过卷渣临界 ${fmt(qc, 0)} NL/min:渣面被吹开,卷渣会把夹杂物重新带回钢液`));
        if (!followChk.checked)
            flowSlider.value = String(qr);
    }
    function drawChart() {
        lineChart(chart, [
            { name: '去除率(仿真)', points: series, color: '#66bb6a' },
        ], { xLabel: '时间 s', yLabel: '去除率 %', yMin: 0, yMax: 100 });
    }
    function finalReport() {
        if (!sim)
            return;
        const ratio = removalRatio();
        const recontamRatio = reborn / sim.particleCount;
        const cleanliness = ratio - recontamRatio;
        const ut = cleanliness >= 0.90 ? '合格' : '改判';
        resultBox.innerHTML =
            `吹氩结束 · 去除率 <b>${fmt(ratio * 100, 1)}%</b>` +
                ` · 卷渣回带 <b>${fmt(recontamRatio * 100, 1)}%</b><br>` +
                `纯净度指数 ${fmt(cleanliness, 3)} → 预计探伤:<b class="${ut === '合格' ? 'ok-text' : 'bad-text'}">${ut}</b>`;
        resultBox.className = 'mix-result done';
    }
    btnFast.onclick = () => {
        if (!sim)
            return;
        sim.resetParticles();
        removed = 0;
        reborn = 0;
        series = [];
        sim.paused = false;
        btnPlay.textContent = '⏸ 暂停';
        speedSel.value = '30';
        sim.stepsPerFrame = 30;
        fastMode = true;
        toast('快速模拟中…');
    };
    btnReset.onclick = () => {
        if (!sim)
            return;
        sim.resetParticles();
        removed = 0;
        reborn = 0;
        series = [];
        fastMode = false;
        resultBox.textContent = '尚未运行';
        resultBox.className = 'mix-result';
        drawChart();
    };
    btnSave.onclick = async () => {
        if (!sim)
            return;
        const ratio = removalRatio();
        const recontamRatio = reborn / sim.particleCount;
        const cleanliness = ratio - recontamRatio;
        const n = await countHeats();
        const dur = regimeDuration(state.regime);
        const avg = avgFlow(state.regime);
        const maxF = Math.max(...state.regime.map(s => s.flow));
        const heat = {
            heatNo: `F${String(n + 1).padStart(3, '0')}`,
            date: new Date().toISOString().slice(0, 10),
            grade: '仿真炉次',
            ladle: { ...state.ladle },
            plugs: state.plugs.map(p => ({ ...p })),
            regime: state.regime.map(s => ({ ...s })),
            avgFlow: Math.round(avg),
            maxFlow: maxF,
            durationMin: dur,
            mixingTimeMeas: null,
            mixingTimeCorr: Math.round(mixingTimeCorr(avg, state.ladle, state.plugs) * 10) / 10,
            removalRatio: Math.round(ratio * 1000) / 1000,
            recontam: Math.round(recontamRatio * 1000) / 1000,
            slagEyeMax: Math.round(slagEyeRadius(maxF, state.ladle) * 100) / 100,
            utResult: cleanliness >= 0.90 ? '合格' : '改判',
            utGrade: cleanliness >= 0.90 ? '仿真判定' : (recontamRatio > 0.05 ? '卷渣超标' : '夹杂物超标'),
            note: '由夹杂物去除仿真保存',
        };
        await addHeat(heat);
        toast(`已保存炉次 ${heat.heatNo},可在「炉次记录」查看`);
    };
    const panel = el('div', { class: 'card side-panel' }, el('h2', {}, '去除模拟控制'), el('label', { class: 'chk' }, followChk, el('span', {}, '跟随吹氩制度时间轴')), el('div', { class: 'flow-row' }, el('span', {}, '手动流量'), flowSlider, el('em', {}, 'NL/min')), el('div', { class: 'btn-row' }, btnPlay, speedSel, btnReset), el('div', { class: 'btn-row' }, btnFast), el('div', { class: 'stat-row' }, el('div', { class: 'stat' }, timeStat, el('span', {}, '仿真时间')), el('div', { class: 'stat' }, remStat, el('span', {}, '去除率')), el('div', { class: 'stat' }, rebStat, el('span', {}, '卷渣回带')), el('div', { class: 'stat' }, eyeStat, el('span', {}, '渣眼半径'))), warnBox, el('hr'), el('h2', {}, '去除率曲线'), chart, resultBox, el('hr'), btnSave, el('p', { class: 'hint' }, '粒子到达渣面即有一定概率被吸收;流量越大循环越快、去除越快,但超过临界流量后卷渣会造成二次污染。' +
        `理论参考:按当前制度平均流量,${fmt(regimeDuration(state.regime) * 60, 0)} s 后去除率约 ` +
        `${fmt(removalFraction(avgFlow(state.regime), regimeDuration(state.regime) * 60) * 100, 1)}%。`));
    const view = el('div', { class: 'card sim-view' }, gpuCanvas, el('div', { class: 'hint overlay-hint' }, '夹杂物粒子被羽流带至渣面即被吸收;超临界流量时可见粒子被重新卷回'));
    root.append(el('div', { class: 'sim-layout' }, view, panel));
    btnPlay.onclick = () => {
        if (!sim)
            return;
        sim.paused = !sim.paused;
        btnPlay.textContent = sim.paused ? '▶ 继续' : '⏸ 暂停';
    };
    speedSel.onchange = () => { if (sim) {
        sim.stepsPerFrame = parseInt(speedSel.value);
        fastMode = false;
    } };
    flowSlider.oninput = () => { followChk.checked = false; applyFlow(parseFloat(flowSlider.value)); };
    (async () => {
        sim = await Sim.create(gpuCanvas, {
            onStats: (rm, rb) => {
                removed = rm;
                reborn = rb;
                if (!sim)
                    return;
                remStat.textContent = `${fmt(removalRatio() * 100, 1)} %`;
                rebStat.textContent = `${rb} 个`;
                const t = sim.simTime;
                series.push([t, removalRatio() * 100]);
                if (series.length > 600)
                    series.shift();
                drawChart();
                if (fastMode && t >= regimeDuration(state.regime) * 60) {
                    fastMode = false;
                    sim.paused = true;
                    btnPlay.textContent = '▶ 继续';
                    finalReport();
                }
            },
            onFrame: (t) => {
                if (destroyed || !sim)
                    return;
                timeStat.textContent = `${fmt(t, 0)} s`;
                if (followChk.checked) {
                    const dur = regimeDuration(state.regime);
                    const tMin = (t / 60) % Math.max(dur, 0.1);
                    applyFlow(flowAt(state.regime, tMin));
                }
            },
        });
        if (destroyed) {
            sim?.destroy();
            return;
        }
        if (!sim) {
            view.prepend(el('div', { class: 'warn' }, '当前浏览器不支持 WebGPU,无法运行去除模拟。'));
            return;
        }
        sim.removalEnabled = true;
        sim.stepsPerFrame = 4;
        window.__sim = sim;
        sim.configure(state.ladle, state.plugs, 300);
        sim.resetParticles();
        applyFlow(flowAt(state.regime, 0));
        drawChart();
    })();
    return { destroy() { destroyed = true; sim?.destroy(); } };
}
//# sourceMappingURL=inclusions.js.map