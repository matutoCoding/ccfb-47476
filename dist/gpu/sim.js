import { ladleGeom, plumeVelocity, slagEntrainment } from '../physics.js';
import { COMPUTE_WGSL, BUBBLE_WGSL, RENDER_WGSL, BUBBLE_RENDER_WGSL, LINE_WGSL } from './shaders.js';
const BUBBLE_N = 8192;
const PARAM_FLOATS = 68; // 272 字节
// ---------- 4x4 矩阵(列主序) ----------
function mat4Perspective(fovY, aspect, near, far) {
    const f = 1 / Math.tan(fovY / 2), m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = 2 * far * near / (near - far);
    return m;
}
function mat4Mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++) {
            let s = 0;
            for (let k = 0; k < 4; k++)
                s += a[k * 4 + r] * b[c * 4 + k];
            o[c * 4 + r] = s;
        }
    return o;
}
function mat4View(eye, center, up) {
    const zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    const zl = Math.hypot(zx, zy, zz);
    const z = [zx / zl, zy / zl, zz / zl];
    let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
    const xl = Math.hypot(x[0], x[1], x[2]);
    x = [x[0] / xl, x[1] / xl, x[2] / xl];
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const m = new Float32Array(16);
    m.set([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
        -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]),
        -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]),
        -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1]);
    return m;
}
export class Sim {
    canvas;
    device;
    ctx;
    format;
    particleBuf;
    rngBuf;
    countersA;
    countersB;
    rbA;
    rbB;
    bubbleBuf;
    paramsUBO;
    camUBO;
    lineVB = null;
    lineVerts = 0;
    advectPipe;
    bubblePipe;
    particleRenderPipe;
    bubbleRenderPipe;
    linePipe;
    bindAdvect;
    bindBubble;
    bindParticleRender;
    bindBubbleRender;
    bindLine;
    particleCount = 100000;
    stepsPerFrame = 1;
    paused = false;
    removalEnabled = false;
    simTime = 0;
    flow = 300; // NL/min
    eyeRadius = 0.3;
    ladle;
    plugs = [];
    paramsF = new Float32Array(PARAM_FLOATS);
    paramsU = new Uint32Array(this.paramsF.buffer);
    frameNo = 0;
    spawnHead = 0;
    injectSteps = 0;
    measuring = false;
    readbackBusy = false;
    raf = 0;
    destroyed = false;
    cb;
    resizeObs = null;
    // 相机
    yaw = 0.9;
    pitch = 0.35;
    dist = 6.5;
    constructor(canvas, cb) {
        this.canvas = canvas;
        this.cb = cb;
    }
    static async create(canvas, cb = {}) {
        if (!navigator.gpu)
            return null;
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter)
            return null;
        const device = await adapter.requestDevice();
        const sim = new Sim(canvas, cb);
        sim.device = device;
        sim.init();
        return sim;
    }
    configure(ladle, plugs, flow) {
        this.ladle = { ...ladle };
        this.plugs = plugs.map(p => ({ ...p }));
        this.flow = flow;
        this.rebuildLines();
        this.writeStaticParams();
    }
    setFlow(q) { this.flow = q; this.writeStaticParams(); this.rebuildLines(); }
    setEyeRadius(r) { this.eyeRadius = r; this.rebuildLines(); }
    resetParticles() {
        const { R, H } = ladleGeom(this.ladle);
        const n = this.particleCount;
        const pos = new Float32Array(n * 4);
        const rng = new Uint32Array(n);
        let s = 1234567;
        const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2, rr = R * 0.98 * Math.sqrt(rnd());
            pos[i * 4] = rr * Math.cos(a);
            pos[i * 4 + 1] = 0.03 + (H - 0.06) * rnd();
            pos[i * 4 + 2] = rr * Math.sin(a);
            pos[i * 4 + 3] = 0;
            rng[i] = (i * 2654435761) >>> 0;
        }
        this.device.queue.writeBuffer(this.particleBuf, 0, pos);
        this.device.queue.writeBuffer(this.rngBuf, 0, rng);
        this.device.queue.writeBuffer(this.countersA, 0, new Uint32Array(8));
        this.device.queue.writeBuffer(this.countersB, 0, new Uint32Array(16));
        this.simTime = 0;
        this.measuring = false;
    }
    injectTracer() { this.injectSteps = 3; }
    setMeasuring(on) {
        this.measuring = on;
        if (on)
            this.device.queue.writeBuffer(this.countersB, 0, new Uint32Array(16));
    }
    // ---------------- 初始化 ----------------
    init() {
        const device = this.device;
        this.ctx = this.canvas.getContext('webgpu');
        this.format = navigator.gpu.getPreferredCanvasFormat();
        this.ctx.configure({ device, format: this.format, alphaMode: 'opaque' });
        const n = this.particleCount;
        this.particleBuf = device.createBuffer({ size: n * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        this.rngBuf = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        this.countersA = device.createBuffer({ size: 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        this.countersB = device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        this.rbA = device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        this.rbB = device.createBuffer({ size: 64, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        this.bubbleBuf = device.createBuffer({ size: BUBBLE_N * 32, usage: GPUBufferUsage.STORAGE });
        this.paramsUBO = device.createBuffer({ size: PARAM_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.camUBO = device.createBuffer({ size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const modCompute = device.createShaderModule({ code: COMPUTE_WGSL });
        const modBubble = device.createShaderModule({ code: BUBBLE_WGSL });
        const modRender = device.createShaderModule({ code: RENDER_WGSL });
        const modBubbleRender = device.createShaderModule({ code: BUBBLE_RENDER_WGSL });
        const modLine = device.createShaderModule({ code: LINE_WGSL });
        this.advectPipe = device.createComputePipeline({
            layout: 'auto',
            compute: { module: modCompute, entryPoint: 'advect' },
        });
        this.bubblePipe = device.createComputePipeline({
            layout: 'auto',
            compute: { module: modBubble, entryPoint: 'bubbleStep' },
        });
        const blend = {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        };
        this.particleRenderPipe = device.createRenderPipeline({
            layout: 'auto',
            vertex: { module: modRender, entryPoint: 'vsParticle' },
            fragment: { module: modRender, entryPoint: 'fsParticle', targets: [{ format: this.format, blend }] },
            primitive: { topology: 'triangle-list' },
        });
        this.bubbleRenderPipe = device.createRenderPipeline({
            layout: 'auto',
            vertex: { module: modBubbleRender, entryPoint: 'vsBubble' },
            fragment: { module: modBubbleRender, entryPoint: 'fsBubble', targets: [{ format: this.format, blend }] },
            primitive: { topology: 'triangle-list' },
        });
        this.linePipe = device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module: modLine, entryPoint: 'vsLine',
                buffers: [{
                        arrayStride: 24,
                        attributes: [
                            { shaderLocation: 0, offset: 0, format: 'float32x3' },
                            { shaderLocation: 1, offset: 12, format: 'float32x3' },
                        ],
                    }],
            },
            fragment: { module: modLine, entryPoint: 'fsLine', targets: [{ format: this.format, blend }] },
            primitive: { topology: 'line-list' },
        });
        this.bindAdvect = device.createBindGroup({
            layout: this.advectPipe.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: this.paramsUBO } },
                { binding: 1, resource: { buffer: this.particleBuf } },
                { binding: 2, resource: { buffer: this.rngBuf } },
                { binding: 3, resource: { buffer: this.countersA } },
                { binding: 4, resource: { buffer: this.countersB } },
            ],
        });
        this.bindBubble = device.createBindGroup({
            layout: this.bubblePipe.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: this.paramsUBO } },
                { binding: 1, resource: { buffer: this.bubbleBuf } },
            ],
        });
        this.bindParticleRender = device.createBindGroup({
            layout: this.particleRenderPipe.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: this.camUBO } },
                { binding: 1, resource: { buffer: this.particleBuf } },
            ],
        });
        this.bindBubbleRender = device.createBindGroup({
            layout: this.bubbleRenderPipe.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: this.camUBO } },
                { binding: 1, resource: { buffer: this.bubbleBuf } },
            ],
        });
        this.bindLine = device.createBindGroup({
            layout: this.linePipe.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: this.camUBO } }],
        });
        this.attachCamera();
        this.resizeObs = new ResizeObserver(() => this.fitCanvas());
        this.resizeObs.observe(this.canvas);
        this.fitCanvas();
        this.raf = requestAnimationFrame(() => this.frame());
    }
    fitCanvas() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
        if (w && h) {
            this.canvas.width = Math.round(w * dpr);
            this.canvas.height = Math.round(h * dpr);
        }
    }
    attachCamera() {
        let dragging = false, lx = 0, ly = 0;
        this.canvas.addEventListener('pointerdown', e => { dragging = true; lx = e.clientX; ly = e.clientY; this.canvas.setPointerCapture(e.pointerId); });
        this.canvas.addEventListener('pointermove', e => {
            if (!dragging)
                return;
            this.yaw += (e.clientX - lx) * 0.006;
            this.pitch = Math.max(-1.4, Math.min(1.5, this.pitch + (e.clientY - ly) * 0.006));
            lx = e.clientX;
            ly = e.clientY;
        });
        this.canvas.addEventListener('pointerup', () => dragging = false);
        this.canvas.addEventListener('wheel', e => {
            e.preventDefault();
            this.dist = Math.max(2.5, Math.min(20, this.dist * (1 + Math.sign(e.deltaY) * 0.1)));
        }, { passive: false });
    }
    // ---------------- 参数 ----------------
    writeStaticParams() {
        const { R, H } = ladleGeom(this.ladle);
        const f = this.paramsF, u = this.paramsU;
        const w0 = plumeVelocity(this.flow);
        const flowNorm = this.flow / 300;
        f[0] = R;
        f[1] = H;
        f[2] = 1 / 30;
        f[3] = this.simTime;
        f[4] = w0;
        f[5] = 0.22 * w0;
        f[6] = this.removalEnabled ? 2.5 * Math.pow(flowNorm, 0.6) : 0;
        f[7] = 0.08 * slagEntrainment(this.flow, this.ladle);
        u[8] = this.particleCount;
        u[9] = Math.min(this.plugs.length, 4);
        u[10] = this.injectSteps > 0 ? 1 : 0;
        u[11] = this.measuring ? 1 : 0;
        // 透气砖
        for (let i = 0; i < 4; i++) {
            const o = 16 + i * 4;
            if (i < this.plugs.length) {
                const p = this.plugs[i], a = p.angleDeg * Math.PI / 180;
                f[o] = p.r * Math.cos(a);
                f[o + 1] = p.r * Math.sin(a);
                f[o + 2] = p.share;
                f[o + 3] = 0;
            }
            else {
                f[o] = 0;
                f[o + 1] = 0;
                f[o + 2] = 0;
                f[o + 3] = 0;
            }
        }
        // 8 个混匀探头
        const probes = [
            [0, 0.15 * H, 0], [0.7 * R, 0.15 * H, 0], [-0.7 * R, 0.15 * H, 0],
            [0.7 * R, 0.5 * H, 0], [-0.7 * R, 0.5 * H, 0],
            [0.85 * R, 0.85 * H, 0], [-0.85 * R, 0.85 * H, 0], [0, 0.5 * H, 0.85 * R],
        ];
        for (let i = 0; i < 8; i++) {
            const o = 32 + i * 4;
            f[o] = probes[i][0];
            f[o + 1] = probes[i][1];
            f[o + 2] = probes[i][2];
            f[o + 3] = 0.3;
        }
        // 示踪剂注入区(液面附近、偏离羽流)
        f[64] = 0.5 * R;
        f[65] = 0.9 * H;
        f[66] = 0;
        f[67] = 0.55;
    }
    // ---------------- 线框几何 ----------------
    rebuildLines() {
        if (!this.device || !this.ladle)
            return;
        const { R, H } = ladleGeom(this.ladle);
        const verts = [];
        const grey = [0.42, 0.5, 0.62], red = [0.95, 0.3, 0.25], cyan = [0.3, 0.85, 0.9];
        const circle = (y, r, c) => {
            const N = 48;
            for (let i = 0; i < N; i++) {
                const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2;
                verts.push(r * Math.cos(a0), y, r * Math.sin(a0), ...c);
                verts.push(r * Math.cos(a1), y, r * Math.sin(a1), ...c);
            }
        };
        circle(0, R, grey);
        circle(H, R, grey);
        for (let i = 0; i < 8; i++) {
            const a = i / 8 * Math.PI * 2;
            verts.push(R * Math.cos(a), 0, R * Math.sin(a), ...grey);
            verts.push(R * Math.cos(a), H, R * Math.sin(a), ...grey);
        }
        if (this.eyeRadius > 0.02)
            circle(H + 0.002, this.eyeRadius, red);
        for (const p of this.plugs) {
            const a = p.angleDeg * Math.PI / 180;
            const px = p.r * Math.cos(a), pz = p.r * Math.sin(a);
            const N = 16, pr = 0.12;
            for (let i = 0; i < N; i++) {
                const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2;
                verts.push(px + pr * Math.cos(a0), 0.01, pz + pr * Math.sin(a0), ...cyan);
                verts.push(px + pr * Math.cos(a1), 0.01, pz + pr * Math.sin(a1), ...cyan);
            }
        }
        const data = new Float32Array(verts);
        this.lineVerts = data.length / 6;
        if (this.lineVB)
            this.lineVB.destroy();
        this.lineVB = this.device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
        this.device.queue.writeBuffer(this.lineVB, 0, data);
    }
    // ---------------- 主循环 ----------------
    frame() {
        if (this.destroyed)
            return;
        this.raf = requestAnimationFrame(() => this.frame());
        const device = this.device;
        const dt = 1 / 30;
        const steps = this.paused ? 0 : this.stepsPerFrame;
        // 更新每帧参数
        this.paramsF[3] = this.simTime;
        this.paramsU[10] = this.injectSteps > 0 ? 1 : 0;
        this.paramsU[11] = this.measuring ? 1 : 0;
        this.paramsU[12] = (this.frameNo * 2654435761) >>> 0;
        const flowNorm = this.flow / 300;
        const spawn = Math.min(200, Math.round(flowNorm * 30));
        this.paramsU[13] = this.spawnHead;
        this.paramsU[14] = steps > 0 ? spawn : 0;
        device.queue.writeBuffer(this.paramsUBO, 0, this.paramsF);
        // 相机
        const { H } = ladleGeom(this.ladle);
        const target = [0, H * 0.5, 0];
        const eye = [
            target[0] + this.dist * Math.cos(this.pitch) * Math.cos(this.yaw),
            target[1] + this.dist * Math.sin(this.pitch),
            target[2] + this.dist * Math.cos(this.pitch) * Math.sin(this.yaw),
        ];
        const fwd = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
        const fl = Math.hypot(...fwd);
        fwd[0] /= fl;
        fwd[1] /= fl;
        fwd[2] /= fl;
        const right = [fwd[2], 0, -fwd[0]];
        const rl = Math.hypot(...right) || 1;
        right[0] /= rl;
        right[2] /= rl;
        const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
        const aspect = this.canvas.width / Math.max(1, this.canvas.height);
        const mvp = mat4Mul(mat4Perspective(0.8, aspect, 0.1, 100), mat4View(eye, target, [0, 1, 0]));
        const cam = new Float32Array(28);
        cam.set(mvp, 0);
        cam.set([right[0], right[1], right[2], 0], 16);
        cam.set([up[0], up[1], up[2], 0], 20);
        cam.set([0.014, H, this.dist, this.simTime], 24);
        device.queue.writeBuffer(this.camUBO, 0, cam);
        const encoder = device.createCommandEncoder();
        if (steps > 0) {
            const pass = encoder.beginComputePass();
            pass.setPipeline(this.advectPipe);
            pass.setBindGroup(0, this.bindAdvect);
            for (let s = 0; s < steps; s++) {
                pass.dispatchWorkgroups(Math.ceil(this.particleCount / 256));
                if (this.injectSteps > 0)
                    this.injectSteps--;
            }
            pass.setPipeline(this.bubblePipe);
            pass.setBindGroup(0, this.bindBubble);
            pass.dispatchWorkgroups(BUBBLE_N / 256);
            pass.end();
            this.simTime += dt * steps;
            this.spawnHead = (this.spawnHead + spawn) % BUBBLE_N;
            // 注入窗口结束后更新 uniform 标志
            if (this.injectSteps === 0 && this.paramsU[10] !== 0) {
                this.paramsU[10] = 0;
            }
        }
        const doReadback = this.frameNo % 15 === 0 && !this.readbackBusy;
        if (doReadback) {
            encoder.copyBufferToBuffer(this.countersA, 0, this.rbA, 0, 32);
            encoder.copyBufferToBuffer(this.countersB, 0, this.rbB, 0, 64);
        }
        const view = this.ctx.getCurrentTexture().createView();
        const rp = encoder.beginRenderPass({
            colorAttachments: [{
                    view, loadOp: 'clear', storeOp: 'store',
                    clearValue: { r: 0.05, g: 0.07, b: 0.1, a: 1 },
                }],
        });
        rp.setPipeline(this.particleRenderPipe);
        rp.setBindGroup(0, this.bindParticleRender);
        rp.draw(6, this.particleCount);
        rp.setPipeline(this.bubbleRenderPipe);
        rp.setBindGroup(0, this.bindBubbleRender);
        rp.draw(6, BUBBLE_N);
        if (this.lineVB) {
            rp.setPipeline(this.linePipe);
            rp.setBindGroup(0, this.bindLine);
            rp.setVertexBuffer(0, this.lineVB);
            rp.draw(this.lineVerts);
        }
        rp.end();
        device.queue.submit([encoder.finish()]);
        if (doReadback) {
            this.readbackBusy = true;
            Promise.all([this.rbA.mapAsync(GPUMapMode.READ), this.rbB.mapAsync(GPUMapMode.READ)])
                .then(() => {
                const a = new Uint32Array(this.rbA.getMappedRange().slice(0));
                const b = new Uint32Array(this.rbB.getMappedRange().slice(0));
                this.rbA.unmap();
                this.rbB.unmap();
                this.readbackBusy = false;
                this.cb.onStats?.(a[0], a[1]);
                if (this.measuring && this.cb.onProbes) {
                    this.cb.onProbes(b);
                    // 窗口式测量:读回后清零重新累计
                    device.queue.writeBuffer(this.countersB, 0, new Uint32Array(16));
                }
            })
                .catch(() => { this.readbackBusy = false; });
        }
        this.frameNo++;
        this.cb.onFrame?.(this.simTime);
    }
    destroy() {
        this.destroyed = true;
        cancelAnimationFrame(this.raf);
        this.resizeObs?.disconnect();
        this.device.destroy();
    }
}
//# sourceMappingURL=sim.js.map