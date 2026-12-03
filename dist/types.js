// ============ 全局类型定义 ============
export const DEFAULT_STATE = {
    ladle: { capacityT: 100, diameter: 3.0, level: 2.2, slagThk: 0.08 },
    plugs: [
        { id: 1, r: 0.95, angleDeg: 90, share: 0.5 },
        { id: 2, r: 0.95, angleDeg: 270, share: 0.5 },
    ],
    regime: [
        { startMin: 0, endMin: 3, flow: 500 },
        { startMin: 3, endMin: 9, flow: 300 },
        { startMin: 9, endMin: 12, flow: 120 },
    ],
};
//# sourceMappingURL=types.js.map