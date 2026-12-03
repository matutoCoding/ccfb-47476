// ============ 全局类型定义 ============

/** 钢包参数 */
export interface LadleConfig {
  capacityT: number;   // 公称容量 t(仅标识用,实际吨位由几何计算)
  diameter: number;    // 内径 m
  level: number;       // 钢液面高度 m(自包底)
  slagThk: number;     // 渣层厚度 m
}

/** 透气砖(底吹元件) */
export interface Plug {
  id: number;
  r: number;        // 距包底中心径向距离 m
  angleDeg: number; // 方位角
  share: number;    // 流量分配比例 0~1(全部砖归一化)
}

/** 吹氩制度:一个时间段 */
export interface Segment {
  startMin: number;
  endMin: number;
  flow: number;     // NL/min
}

/** 仿真用到的全部工况 */
export interface AppState {
  ladle: LadleConfig;
  plugs: Plug[];
  regime: Segment[];
}

/** 炉次记录 */
export interface HeatRecord {
  id?: number;            // IndexedDB 自增
  heatNo: string;         // 炉号
  date: string;           // ISO 日期
  grade: string;          // 钢种
  ladle: LadleConfig;
  plugs: Plug[];
  regime: Segment[];
  avgFlow: number;        // 时间加权平均流量 NL/min
  maxFlow: number;
  durationMin: number;
  mixingTimeMeas: number | null;  // 实测混匀时间 s(仿真测定)
  mixingTimeCorr: number;         // 经验式混匀时间 s
  removalRatio: number;           // 夹杂物去除率 0~1
  recontam: number;               // 卷渣二次污染的夹杂物当量 0~1
  slagEyeMax: number;             // 最大渣眼半径 m
  utResult: '合格' | '改判';       // 探伤结果
  utGrade: string;                // 探伤等级/改判原因
  note?: string;
}

export const DEFAULT_STATE: AppState = {
  ladle: { capacityT: 100, diameter: 3.0, level: 2.2, slagThk: 0.08 },
  plugs: [
    { id: 1, r: 0.95, angleDeg: 90,  share: 0.5 },
    { id: 2, r: 0.95, angleDeg: 270, share: 0.5 },
  ],
  regime: [
    { startMin: 0, endMin: 3,  flow: 500 },
    { startMin: 3, endMin: 9,  flow: 300 },
    { startMin: 9, endMin: 12, flow: 120 },
  ],
};
