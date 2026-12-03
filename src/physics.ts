// ============ 物理模型与经验关联式 ============
// 说明:速度场公式与 src/gpu/shaders.ts 中 WGSL 的 velocityAt 保持一致,
// 修改任一处时请同步另一处。

import type { LadleConfig, Plug, Segment } from './types.js';

export const RHO_STEEL = 7.0;      // t/m³
export const Q_REF = 300;          // 参考流量 NL/min

/** 钢液几何 */
export function ladleGeom(l: LadleConfig) {
  const R = l.diameter / 2;
  const volume = Math.PI * R * R * l.level;      // m³
  const tonnage = volume * RHO_STEEL;            // t
  return { R, H: l.level, volume, tonnage };
}

/** 羽流特征速度 m/s(水模型量级,随流量开平方) */
export function plumeVelocity(qNLmin: number): number {
  return 1.15 * Math.sqrt(Math.max(qNLmin, 1) / Q_REF);
}

/** 透气砖布置对混匀的影响因子(0.63R 偏心布置最优) */
export function plugFactor(plugs: Plug[], R: number): number {
  if (plugs.length === 0) return 1.5;
  let f = 1;
  const meanDev = plugs.reduce((s, p) => s + Math.abs(p.r / R - 0.63), 0) / plugs.length;
  f += 0.6 * meanDev;
  if (plugs.length === 1) f += 0.12;          // 单砖混匀偏差
  return f;
}

/**
 * 混匀时间经验关联式(趋势核心):
 * τ ∝ Q^-0.45 · H^0.4 · D^0.8 · 布置因子
 * 100t 钢包、300 NL/min、双砖 0.63R 时约 80 s
 */
export function mixingTimeCorr(qNLmin: number, ladle: LadleConfig, plugs: Plug[]): number {
  const { R, H } = ladleGeom(ladle);
  const q = Math.max(qNLmin, 20);
  return 80 * Math.pow(q / Q_REF, -0.45)
       * Math.pow(H / 2.2, 0.4)
       * Math.pow(ladle.diameter / 3.0, 0.8)
       * plugFactor(plugs, R);
}

/** 渣眼半径 m(随流量单调增大,受液面高度抑制) */
export function slagEyeRadius(qNLmin: number, ladle: LadleConfig): number {
  const { R, H } = ladleGeom(ladle);
  const r = 0.14 + 0.62 * Math.pow(Math.max(qNLmin, 0) / 500, 0.55)
          * Math.pow(2.2 / H, 0.3);
  return Math.min(r, 0.85 * R);
}

/** 渣眼半径占钢包半径比超过此值 → 卷渣风险 */
export const EYE_CRIT_RATIO = 0.45;

/** 临界流量:渣眼/半径比达到临界值时的流量 NL/min */
export function criticalFlow(ladle: LadleConfig): number {
  const { R, H } = ladleGeom(ladle);
  const target = EYE_CRIT_RATIO * R;
  // 反解 slagEyeRadius: target = 0.14 + 0.62*(Q/500)^0.55*(2.2/H)^0.3
  const t = (target - 0.14) / (0.62 * Math.pow(2.2 / H, 0.3));
  if (t <= 0) return 100;
  return 500 * Math.pow(t, 1 / 0.55);
}

/** 卷渣强度 0~1(超过临界流量后二次方增长) */
export function slagEntrainment(qNLmin: number, ladle: LadleConfig): number {
  const qc = criticalFlow(ladle);
  if (qNLmin <= qc) return 0;
  const x = (qNLmin - qc) / qc;
  return Math.min(0.35, 0.35 * Math.pow(x, 1.6));
}

/** 夹杂物去除一级动力学速率 1/s */
export function removalRate(qNLmin: number): number {
  return 0.006 * Math.pow(Math.max(qNLmin, 1) / Q_REF, 0.6);
}

/** 吹氩 t 秒后的累计去除率(不含卷渣) */
export function removalFraction(qNLmin: number, tSec: number): number {
  return 1 - Math.exp(-removalRate(qNLmin) * tSec);
}

/** 制度的时间加权平均流量 */
export function avgFlow(regime: Segment[]): number {
  let sum = 0, dur = 0;
  for (const s of regime) { sum += s.flow * (s.endMin - s.startMin); dur += s.endMin - s.startMin; }
  return dur > 0 ? sum / dur : 0;
}

export function regimeDuration(regime: Segment[]): number {
  return regime.reduce((m, s) => Math.max(m, s.endMin), 0);
}

/** 某时刻(分钟)的制度流量 */
export function flowAt(regime: Segment[], tMin: number): number {
  for (const s of regime) if (tMin >= s.startMin && tMin < s.endMin) return s.flow;
  return regime.length ? regime[regime.length - 1].flow : 0;
}

// ----------------------------------------------------------------
// 速度场(TS 版,供速度矢量显示;与 WGSL velocityAt 公式一致)
// ----------------------------------------------------------------
export interface FieldParams {
  R: number; H: number; w0: number;
  plugs: { x: number; z: number; share: number }[];
}

export function makeFieldParams(ladle: LadleConfig, plugs: Plug[], qNLmin: number): FieldParams {
  const { R, H } = ladleGeom(ladle);
  return {
    R, H, w0: plumeVelocity(qNLmin),
    plugs: plugs.map(p => {
      const a = p.angleDeg * Math.PI / 180;
      return { x: p.r * Math.cos(a), z: p.r * Math.sin(a), share: p.share };
    }),
  };
}

/** 返回 [vx, vy, vz] m/s */
export function velocityAt(fp: FieldParams, px: number, py: number, pz: number): [number, number, number] {
  const { R, H, w0 } = fp;
  const r = Math.hypot(px, pz);
  let vy = 0, flux = 0;
  const b = 0.12 + 0.13 * py;
  for (const pl of fp.plugs) {
    const d = Math.hypot(px - pl.x, pz - pl.z);
    const w = w0 * Math.sqrt(pl.share);
    vy += w * Math.exp(-(d * d) / (b * b));
    flux += w * Math.PI * b * b;
  }
  // 回流(质量守恒,近壁下行强)
  const gshape = 0.15 + (r / R) ** 2;
  const gint = 2 * Math.PI * R * R * 0.325;
  vy -= flux / gint * gshape;
  // 径向环流:表层向外、底层向内
  const ur = -0.35 * w0 * Math.cos(Math.PI * py / H) * (r / R) * (1 - (r / R) ** 2) * 2;
  let vx = 0, vz = 0;
  if (r > 1e-4) {
    const dx = px / r, dz = pz / r;
    vx += dx * ur; vz += dz * ur;
    const sw = 0.08 * w0 * Math.sin(Math.PI * py / H) * (r / R);
    vx += -dz * sw; vz += dx * sw;
  }
  return [vx, vy, vz];
}
