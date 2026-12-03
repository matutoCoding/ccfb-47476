// ============ 页面 4:搅拌仿真(羽流 / 环流 / 速度矢量 / 混匀测定) ============
import { state } from '../state.js';
import { Sim } from '../gpu/sim.js';
import { slagEyeRadius, criticalFlow, mixingTimeCorr, flowAt, regimeDuration, makeFieldParams, velocityAt, ladleGeom, } from '../physics.js';
import { el, fmt, toast } from '../ui.js';
import { lineChart } from '../charts.js';
export function renderSim(root) {
    const gpuCanvas = el('canvas', { class: 'gpu-canvas' });
    const vecCanvas = el('canvas', { style: 'width:100%;height:300px' });
    const mixChart = el('canvas', { style: 'width:100%;height:180px' });
    const timeStat = el('b', {}, '0.0 s');
    const eyeStat = el('b', {}, '—');
    const flowStat = el('b', {}, '—');
    const warnBox = el('div', { class: 'warn-box' });
    const mixResult = el('div', { class: 'mix-result' }, '尚未测定');
    // ---------- 流量控制 ----------
    const followChk = el('input', { type: 'checkbox' });
    followChk.checked = true;
    const timeSlider = el('input', { type: 'range', min: '0', max: '1000', value: '0', style: 'width:100%' });
    const flowSlider = el('input', { type: 'range', min: '50', max: '600', step: '10', value: String(state.regime[0]?.flow ?? 300) });
    const flowInput = el('input', { type: 'number', step: '10', value: flowSlider.value });
    const btnPlay = el('button', { class: 'btn' }, '⏸ 暂停');
    const speedSel = el('select', { class: 'select' }, ...[1, 2, 4, 8].map(s => el('option', { value: String(s) }, `×${s}`)));
    const btnReset = el('button', { class: 'btn' }, '↺ 重置粒子');
    const btnMix = el('button', { class: 'btn primary' }, '▶ 开始混匀测定');
    let sim = null;
    let destroyed = false;
    let currentFlow = -1;
    // 混匀测定状态
    let measuring = false;
    let mixT0 = 0;
    let devSeries = [];
    let calmCount = 0;
    let measuredTau = null;
    function applyFlow(q) {
        const qr = Math.round(q);
        if (qr === currentFlow || !sim)
            return;
        currentFlow = qr;
        sim.setFlow(qr);
        sim.setEyeRadius(slagEyeRadius(qr, state.ladle));
        flowStat.textContent = `${qr} NL/min`;
        eyeStat.textContent = `${fmt(slagEyeRadius(qr, state.ladle), 2)} m`;
        const qc = criticalFlow(state.ladle);
        warnBox.innerHTML = '';
        if (qr > qc)
            warnBox.append(el('div', { class: 'warn' }, `⚠ 流量超过卷渣临界 ${fmt(qc, 0)} NL/min —— 渣眼过大,钢水翻腾卷渣!`));
        if (qr < 120)
            warnBox.append(el('div', { class: 'warn soft' }, '流量偏低:搅拌弱,夹杂物上浮慢'));
        if (!followChk.checked) {
            flowSlider.value = String(qr);
            flowInput.value = String(qr);
        }
    }
    // ---------- 混匀测定 ----------
    btnMix.onclick = () => {
        if (!sim)
            return;
        sim.resetParticles();
        sim.paused = false;
        btnPlay.textContent = '⏸ 暂停';
        sim.injectTracer();
        sim.setMeasuring(true);
        measuring = true;
        mixT0 = 0;
        devSeries = [];
        calmCount = 0;
        measuredTau = null;
        mixResult.textContent = '测定中…示踪剂已注入';
        mixResult.className = 'mix-result running';
    };
    function onProbes(counts) {
        if (!measuring || !sim)
            return;
        const t = sim.simTime - mixT0;
        if (t < 1.5)
            return; // 等累计窗口
        const cs = [];
        for (let k = 0; k < 8; k++) {
            const tot = counts[k], tr = counts[8 + k];
            if (tot > 100)
                cs.push(tr / tot);
        }
        if (cs.length < 6)
            return;
        const mean = cs.reduce((s, v) => s + v, 0) / cs.length;
        if (mean < 1e-6)
            return;
        const dev = Math.max(...cs.map(c => Math.abs(c / mean - 1)));
        devSeries.push([t, dev * 100]);
        window.__devSeries = devSeries;
        if (devSeries.length > 400)
            devSeries.shift();
        drawMixChart();
        if (dev < 0.06) {
            calmCount++;
            if (calmCount >= 2 && measuredTau === null) {
                measuredTau = t;
                measuring = false;
                sim.setMeasuring(false);
                const corr = mixingTimeCorr(currentFlow, state.ladle, state.plugs);
                mixResult.innerHTML =
                    `混匀时间(仿真测定):<b>${fmt(measuredTau, 1)} s</b><br>` +
                        `<span class="dim">经验关联式参考:${fmt(corr, 0)} s @ ${currentFlow} NL/min</span>`;
                mixResult.className = 'mix-result done';
                toast(`混匀时间测定完成:${fmt(measuredTau, 1)} s`);
            }
        }
        else {
            calmCount = 0;
        }
        if (t > 400 && measuredTau === null) {
            measuring = false;
            sim.setMeasuring(false);
            mixResult.textContent = '400 s 内未混匀 —— 流量过低或制度不合理';
            mixResult.className = 'mix-result fail';
        }
    }
    function drawMixChart() {
        lineChart(mixChart, [
            { name: '探头浓度最大偏差', points: devSeries, color: '#4fc3f7' },
            { name: '±6% 判据', points: devSeries.length ? [[devSeries[0][0], 6], [devSeries[devSeries.length - 1][0], 6]] : [], color: '#ef5350', dash: true },
        ], { xLabel: '时间 s', yLabel: '偏差 %', yMin: 0 });
    }
    // ---------- 速度矢量(过 1 号砖的纵截面) ----------
    function drawVectors() {
        const dpr = window.devicePixelRatio || 1;
        const w = vecCanvas.clientWidth || 600, h = 300;
        vecCanvas.width = w * dpr;
        vecCanvas.height = h * dpr;
        const ctx = vecCanvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const { R, H } = ladleGeom(state.ladle);
        const fp = makeFieldParams(state.ladle, state.plugs, Math.max(currentFlow, 1));
        const ang = (state.plugs[0]?.angleDeg ?? 0) * Math.PI / 180;
        const ux = Math.cos(ang), uz = Math.sin(ang);
        const padL = 40, padR = 16, padT = 14, padB = 26;
        const sx = (w - padL - padR) / (2 * R), sy = (h - padT - padB) / H;
        const sc = Math.min(sx, sy);
        const X = (s) => padL + (s + R) * (w - padL - padR) / (2 * R);
        const Y = (y) => padT + (H - y) * (h - padT - padB) / H;
        // 包壁
        ctx.strokeStyle = '#54627a';
        ctx.strokeRect(X(-R), Y(H), X(R) - X(-R), Y(0) - Y(H));
        // 渣眼
        const eye = slagEyeRadius(Math.max(currentFlow, 1), state.ladle);
        ctx.strokeStyle = '#ef5350';
        ctx.beginPath();
        ctx.moveTo(X(-eye), Y(H));
        ctx.lineTo(X(eye), Y(H));
        ctx.stroke();
        // 透气砖投影
        ctx.fillStyle = '#4fc3f7';
        for (const p of state.plugs) {
            const a = p.angleDeg * Math.PI / 180;
            const s = p.r * Math.cos(a - ang);
            ctx.fillRect(X(s) - 5, Y(0) - 3, 10, 5);
        }
        // 矢量箭头
        const nx = 26, ny = 16;
        let vmax = 0;
        const vs = [];
        for (let i = 0; i < nx; i++) {
            for (let j = 0; j < ny; j++) {
                const s = -R + 2 * R * (i + 0.5) / nx;
                const y = H * (j + 0.5) / ny;
                const [vx, vy, vz] = velocityAt(fp, ux * s, y, uz * s);
                const us = vx * ux + vz * uz; // 截面内水平分量
                vs.push([s, y, us, vy]);
                vmax = Math.max(vmax, Math.hypot(us, vy));
            }
        }
        for (const [s, y, us, vy] of vs) {
            const mag = Math.hypot(us, vy);
            const L = (mag / vmax) * Math.min((2 * R / nx) * sc, (H / ny) * sc) * 0.85;
            const x0 = X(s), y0 = Y(y);
            const dx = mag > 1e-6 ? us / mag : 0, dy = mag > 1e-6 ? -vy / mag : 0;
            const t = mag / vmax;
            ctx.strokeStyle = `hsl(${210 - t * 180}, 85%, ${45 + t * 15}%)`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(x0 - dx * L / 2, y0 - dy * L / 2);
            ctx.lineTo(x0 + dx * L / 2, y0 + dy * L / 2);
            // 箭头
            const ah = 4;
            ctx.moveTo(x0 + dx * L / 2, y0 + dy * L / 2);
            ctx.lineTo(x0 + dx * L / 2 - ah * (dx * 0.866 - dy * 0.5), y0 + dy * L / 2 - ah * (dy * 0.866 + dx * 0.5));
            ctx.moveTo(x0 + dx * L / 2, y0 + dy * L / 2);
            ctx.lineTo(x0 + dx * L / 2 - ah * (dx * 0.866 + dy * 0.5), y0 + dy * L / 2 - ah * (dy * 0.866 - dx * 0.5));
            ctx.stroke();
        }
        ctx.fillStyle = '#8fa0b8';
        ctx.font = '11px sans-serif';
        ctx.fillText(`纵截面速度矢量(过 1 号砖方位)| vmax ≈ ${fmt(vmax, 2)} m/s`, padL, h - 8);
    }
    // ---------- 装配 ----------
    const panel = el('div', { class: 'card side-panel' }, el('h2', {}, '吹氩控制'), el('label', { class: 'chk' }, followChk, el('span', {}, '跟随吹氩制度时间轴')), timeSlider, el('div', { class: 'flow-row' }, el('span', {}, '手动流量'), flowSlider, flowInput, el('em', {}, 'NL/min')), el('div', { class: 'btn-row' }, btnPlay, speedSel, btnReset), el('div', { class: 'stat-row' }, el('div', { class: 'stat' }, timeStat, el('span', {}, '仿真时间')), el('div', { class: 'stat' }, flowStat, el('span', {}, '当前流量')), el('div', { class: 'stat' }, eyeStat, el('span', {}, '渣眼半径'))), warnBox, el('hr'), el('h2', {}, '混匀时间测定'), el('p', { class: 'hint' }, '向液面附近注入示踪剂,8 个探头监测浓度,最大偏差进入 ±6% 即判混匀。'), btnMix, mixResult, mixChart, el('hr'), el('h2', {}, '速度矢量'), vecCanvas);
    const view = el('div', { class: 'card sim-view' }, gpuCanvas, el('div', { class: 'hint overlay-hint' }, '拖动旋转 · 滚轮缩放 · 橙色=夹杂物粒子(10 万) 青色=示踪剂 白点=气泡 红圈=渣眼'));
    root.append(el('div', { class: 'sim-layout' }, view, panel));
    // ---------- 事件 ----------
    btnPlay.onclick = () => {
        if (!sim)
            return;
        sim.paused = !sim.paused;
        btnPlay.textContent = sim.paused ? '▶ 继续' : '⏸ 暂停';
    };
    speedSel.onchange = () => { if (sim)
        sim.stepsPerFrame = parseInt(speedSel.value); };
    btnReset.onclick = () => { sim?.resetParticles(); measuring = false; sim?.setMeasuring(false); mixResult.textContent = '尚未测定'; mixResult.className = 'mix-result'; devSeries = []; drawMixChart(); };
    flowSlider.oninput = flowInput.onchange = () => {
        followChk.checked = false;
        applyFlow(parseFloat(flowSlider.value || flowInput.value));
    };
    timeSlider.oninput = () => {
        if (!followChk.checked || !sim)
            return;
        const dur = regimeDuration(state.regime);
        sim.simTime = parseInt(timeSlider.value) / 1000 * dur * 60;
    };
    // ---------- 启动 ----------
    let vecTimer = 0;
    (async () => {
        sim = await Sim.create(gpuCanvas, {
            onProbes,
            onFrame: (t) => {
                if (destroyed || !sim)
                    return;
                timeStat.textContent = `${fmt(t, 1)} s`;
                if (followChk.checked) {
                    const dur = regimeDuration(state.regime);
                    const tMin = (t / 60) % Math.max(dur, 0.1);
                    applyFlow(flowAt(state.regime, tMin));
                    timeSlider.value = String(Math.round(tMin / Math.max(dur, 0.1) * 1000));
                }
                if (++vecTimer % 20 === 0)
                    drawVectors();
            },
        });
        if (destroyed) {
            sim?.destroy();
            return;
        }
        if (!sim) {
            view.prepend(el('div', { class: 'warn' }, '当前浏览器不支持 WebGPU。请使用 Chrome / Edge 113+ 并确认已启用硬件加速。'));
            return;
        }
        sim.removalEnabled = false;
        sim.configure(state.ladle, state.plugs, 300);
        sim.resetParticles();
        applyFlow(flowAt(state.regime, 0));
        drawVectors();
        drawMixChart();
    })();
    return {
        destroy() { destroyed = true; sim?.destroy(); },
    };
}
//# sourceMappingURL=sim.js.map