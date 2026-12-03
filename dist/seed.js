import { state } from './state.js';
import { mixingTimeCorr, removalFraction, slagEntrainment, slagEyeRadius, avgFlow, regimeDuration, criticalFlow, } from './physics.js';
import { countHeats, addHeat } from './db.js';
/** mulberry32 确定性随机数 */
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const GRADES = ['Q345B', 'Q235B', '45#', 'SPHC', '08Al', 'Q355B'];
function makeRegime(rand) {
    // 典型制度:强搅 → 正常 → 软吹,流量在 120~580 之间
    const hi = 380 + Math.round(rand() * 40) * 5; // 380~580
    const mid = 220 + Math.round(rand() * 24) * 5; // 220~340
    const soft = 100 + Math.round(rand() * 12) * 5; // 100~160
    const t1 = 2 + Math.round(rand() * 3); // 2~5 min
    const t2 = t1 + 5 + Math.round(rand() * 4); // +5~9
    const t3 = t2 + 2 + Math.round(rand() * 3); // +2~5
    return [
        { startMin: 0, endMin: t1, flow: hi },
        { startMin: t1, endMin: t2, flow: mid },
        { startMin: t2, endMin: t3, flow: soft },
    ];
}
export function generateSeedHeats(n = 30) {
    const rand = rng(20261204);
    const heats = [];
    const ladle = { ...state.ladle };
    const plugs = state.plugs.map(p => ({ ...p }));
    const qCrit = criticalFlow(ladle);
    const now = new Date('2026-12-03T08:00:00');
    for (let i = 0; i < n; i++) {
        const regime = makeRegime(rand);
        const avg = avgFlow(regime);
        const maxF = Math.max(...regime.map(s => s.flow));
        const dur = regimeDuration(regime);
        const grade = GRADES[Math.floor(rand() * GRADES.length)];
        // 混匀时间:经验式 × 实测涨落(±8%)
        const corr = mixingTimeCorr(avg, ladle, plugs);
        const meas = corr * (0.92 + rand() * 0.16);
        // 去除率:按平均流量一级动力学 + 少量涨落
        const removal = Math.min(0.995, removalFraction(avg, dur * 60) * (0.97 + rand() * 0.04));
        // 卷渣:最大流量超临界 → 二次污染
        const recontam = slagEntrainment(maxF, ladle) * (0.8 + rand() * 0.4);
        // 纯净度指数 → 探伤判定
        const cleanliness = removal - recontam - (rand() * 0.03);
        const utResult = cleanliness >= 0.90 ? '合格' : '改判';
        let utGrade;
        if (utResult === '合格') {
            utGrade = cleanliness > 0.95 ? 'Ⅰ级' : 'Ⅱ级';
        }
        else {
            utGrade = recontam > 0.05 ? '卷渣超标' : (removal < 0.88 ? '夹杂物超标' : '边部探伤不合');
        }
        const d = new Date(now.getTime() - (n - i) * 86400000 * (1.2 + rand() * 0.6));
        heats.push({
            heatNo: `F${String(i + 1).padStart(3, '0')}`,
            date: d.toISOString().slice(0, 10),
            grade,
            ladle, plugs, regime,
            avgFlow: Math.round(avg),
            maxFlow: maxF,
            durationMin: dur,
            mixingTimeMeas: Math.round(meas * 10) / 10,
            mixingTimeCorr: Math.round(corr * 10) / 10,
            removalRatio: Math.round(removal * 1000) / 1000,
            recontam: Math.round(recontam * 1000) / 1000,
            slagEyeMax: Math.round(slagEyeRadius(maxF, ladle) * 100) / 100,
            utResult, utGrade,
            note: maxF > qCrit ? '强搅段超临界流量,注意卷渣' : '',
        });
    }
    return heats;
}
/** 数据库为空时写入 30 炉测试数据 */
export async function seedIfEmpty() {
    const c = await countHeats();
    if (c > 0)
        return false;
    for (const h of generateSeedHeats(30))
        await addHeat(h);
    return true;
}
//# sourceMappingURL=seed.js.map