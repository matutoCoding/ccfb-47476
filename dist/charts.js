// ============ 轻量 Canvas 图表(无第三方依赖) ============
const COLORS = { fg: '#c9d4e3', grid: '#2a3648', axis: '#54627a' };
function setup(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 600, h = canvas.clientHeight || 300;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
    return { ctx, w, h };
}
export function lineChart(canvas, series, opt = {}) {
    const { ctx, w, h } = setup(canvas);
    const padL = 52, padR = 14, padT = 14, padB = 30;
    const iw = w - padL - padR, ih = h - padT - padB;
    let xs = [], ys = [];
    for (const s of series)
        for (const p of s.points) {
            xs.push(p[0]);
            ys.push(p[1]);
        }
    if (!xs.length)
        return;
    let x0 = opt.xMin ?? Math.min(...xs), x1 = opt.xMax ?? Math.max(...xs);
    let y0 = opt.yMin ?? Math.min(...ys), y1 = opt.yMax ?? Math.max(...ys);
    if (opt.logY) {
        y0 = Math.log10(Math.max(y0, 1e-3));
        y1 = Math.log10(Math.max(y1, 1e-3));
    }
    if (opt.logX) {
        x0 = Math.log10(Math.max(x0, 1e-3));
        x1 = Math.log10(Math.max(x1, 1e-3));
    }
    if (y1 - y0 < 1e-9) {
        y1 += 1;
        y0 -= 1;
    }
    const yPad = (y1 - y0) * 0.08;
    y0 -= yPad;
    y1 += yPad;
    const tx = (v) => padL + ((opt.logX ? Math.log10(Math.max(v, 1e-3)) : v) - x0) / (x1 - x0) * iw;
    const ty = (v) => padT + ih - ((opt.logY ? Math.log10(Math.max(v, 1e-3)) : v) - y0) / (y1 - y0) * ih;
    // 网格与刻度
    ctx.strokeStyle = COLORS.grid;
    ctx.fillStyle = COLORS.fg;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
        const gy = padT + ih * i / 5;
        ctx.beginPath();
        ctx.moveTo(padL, gy);
        ctx.lineTo(padL + iw, gy);
        ctx.stroke();
        const val = opt.logY ? Math.pow(10, y1 - (y1 - y0) * i / 5) : y1 - (y1 - y0) * i / 5;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(fmtTick(val), padL - 6, gy);
    }
    for (let i = 0; i <= 6; i++) {
        const gx = padL + iw * i / 6;
        ctx.beginPath();
        ctx.moveTo(gx, padT);
        ctx.lineTo(gx, padT + ih);
        ctx.stroke();
        const val = opt.logX ? Math.pow(10, x0 + (x1 - x0) * i / 6) : x0 + (x1 - x0) * i / 6;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(fmtTick(val), gx, padT + ih + 5);
    }
    ctx.strokeStyle = COLORS.axis;
    ctx.strokeRect(padL, padT, iw, ih);
    // 数据
    for (const s of series) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.8;
        ctx.setLineDash(s.dash ? [5, 4] : []);
        ctx.beginPath();
        s.points.forEach((p, i) => { const X = tx(p[0]), Y = ty(p[1]); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
        ctx.stroke();
        ctx.setLineDash([]);
        if (s.points.length <= 60) {
            ctx.fillStyle = s.color;
            for (const p of s.points) {
                ctx.beginPath();
                ctx.arc(tx(p[0]), ty(p[1]), 2.4, 0, 7);
                ctx.fill();
            }
        }
    }
    // 轴标签
    ctx.fillStyle = COLORS.fg;
    ctx.textAlign = 'center';
    if (opt.xLabel)
        ctx.fillText(opt.xLabel, padL + iw / 2, h - 6);
    if (opt.yLabel) {
        ctx.save();
        ctx.translate(10, padT + ih / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(opt.yLabel, 0, 0);
        ctx.restore();
    }
    // 图例
    if (opt.legend !== false && series.length > 1) {
        let lx = padL + 8;
        const ly = padT + 12;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        for (const s of series) {
            ctx.strokeStyle = s.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(lx, ly);
            ctx.lineTo(lx + 18, ly);
            ctx.stroke();
            ctx.fillStyle = COLORS.fg;
            ctx.fillText(s.name, lx + 23, ly);
            lx += 30 + ctx.measureText(s.name).width + 14;
        }
    }
}
function fmtTick(v) {
    if (Math.abs(v) >= 1000)
        return v.toFixed(0);
    if (Math.abs(v) >= 100)
        return v.toFixed(0);
    if (Math.abs(v) >= 10)
        return v.toFixed(1);
    return v.toFixed(2);
}
/** 幂律拟合 y = a·x^b(对数域线性回归),返回拟合曲线点 */
export function powerFit(xs, ys, n = 60) {
    const lx = xs.map(Math.log), ly = ys.map(Math.log);
    const mx = lx.reduce((s, v) => s + v, 0) / lx.length;
    const my = ly.reduce((s, v) => s + v, 0) / ly.length;
    let sxy = 0, sxx = 0;
    for (let i = 0; i < lx.length; i++) {
        sxy += (lx[i] - mx) * (ly[i] - my);
        sxx += (lx[i] - mx) ** 2;
    }
    const b = sxy / sxx, a = Math.exp(my - b * mx);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const pts = [];
    for (let i = 0; i < n; i++) {
        const x = x0 + (x1 - x0) * i / (n - 1);
        pts.push([x, a * Math.pow(x, b)]);
    }
    return { pts, a, b };
}
/** 吹氩制度时间轴(阶梯流量图) */
export function regimeChart(canvas, regime, qCrit) {
    const dur = Math.max(...regime.map(s => s.endMin), 1);
    const pts = [];
    for (const s of regime) {
        pts.push([s.startMin, s.flow], [s.endMin, s.flow]);
    }
    const series = [{ name: '流量', points: pts, color: '#4fc3f7' }];
    if (qCrit)
        series.push({ name: '卷渣临界', points: [[0, qCrit], [dur, qCrit]], color: '#ef5350', dash: true });
    lineChart(canvas, series, { xLabel: '时间 min', yLabel: '流量 NL/min', yMin: 0 });
}
//# sourceMappingURL=charts.js.map