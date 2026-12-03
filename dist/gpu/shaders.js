// ============ WGSL 着色器 ============
// 速度场公式与 src/physics.ts 中 velocityAt(TS 版)保持一致。
export const COMPUTE_WGSL = /* wgsl */ `
struct Params {
  R: f32, H: f32, dt: f32, time: f32,
  w0: f32, sigma: f32, removal: f32, recontam: f32,
  count: u32, nPlugs: u32, inject: u32, measure: u32,
  seed: u32, spawnStart: u32, spawnCount: u32, pad: f32,
  plugs: array<vec4f, 4>,   // x,z = 平面位置; z = 流量份额
  probes: array<vec4f, 8>,  // xyz = 位置; w = 半径
  injPos: vec4f,            // xyz = 位置; w = 半径
};

struct CountersA { v: array<atomic<u32>, 8> };   // 0=累计去除 1=累计卷渣重生
struct CountersB { v: array<atomic<u32>, 16> };  // 0..7 探头粒子数 8..15 探头示踪数

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> rngStates: array<u32>;
@group(0) @binding(3) var<storage, read_write> countersA: CountersA;
@group(0) @binding(4) var<storage, read_write> countersB: CountersB;

const INV2_24: f32 = 5.960464477539063e-08;
const PI: f32 = 3.14159265359;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn randf(st: u32) -> f32 { return f32(st >> 8u) * INV2_24; }

// 速度场:羽流上浮 + 近壁回流 + 径向环流 + 弱旋流
fn velocityAt(p: vec3f) -> vec3f {
  let r = length(p.xz);
  let b = 0.12 + 0.13 * p.y;
  var vy = 0.0;
  var flux = 0.0;
  for (var i = 0u; i < params.nPlugs; i++) {
    let pl = params.plugs[i];
    let d = distance(p.xz, pl.xy);
    let w = params.w0 * sqrt(pl.z);
    vy += w * exp(-(d * d) / (b * b));
    flux += w * PI * b * b;
  }
  let gshape = 0.15 + (r / params.R) * (r / params.R);
  let gint = 2.0 * PI * params.R * params.R * 0.325;
  vy -= flux / gint * gshape;
  let rr = r / params.R;
  let ur = -0.35 * params.w0 * cos(PI * p.y / params.H) * rr * (1.0 - rr * rr) * 2.0;
  var v = vec3f(0.0, vy, 0.0);
  if (r > 1e-4) {
    let dir = p.xz / r;
    v = vec3f(v.x + dir.x * ur, v.y, v.z + dir.y * ur);
    let sw = 0.08 * params.w0 * sin(PI * p.y / params.H) * rr;
    v = vec3f(v.x - dir.y * sw, v.y, v.z + dir.x * sw);
  }
  return v;
}

@compute @workgroup_size(256)
fn advect(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.count) { return; }
  var st = pcg(rngStates[i] ^ params.seed);
  var p = particles[i];

  if (p.y > -1.0) {
    // RK2 平流
    let v1 = velocityAt(p.xyz);
    let pm = p.xyz + v1 * params.dt * 0.5;
    let v2 = velocityAt(pm);
    var q = p.xyz + v2 * params.dt;
    // 湍流扩散
    st = pcg(st); let r1 = randf(st);
    st = pcg(st); let r2 = randf(st);
    st = pcg(st); let r3 = randf(st);
    let jamp = params.sigma * sqrt(params.dt);
    q += vec3f(r1 - 0.5, r2 - 0.5, r3 - 0.5) * 2.0 * jamp;
    // 圆柱边界
    let rr = length(q.xz);
    if (rr > params.R * 0.995) {
      let s = params.R * 0.995 / rr;
      q = vec3f(q.x * s, q.y, q.z * s);
    }
    if (q.y < 0.02) { q.y = 0.02; }
    // 顶面:被渣层吸收 or 沿液面折返
    if (q.y >= params.H) {
      st = pcg(st);
      if (params.removal > 0.0 && randf(st) < params.removal * params.dt) {
        q.y = -10.0;
        atomicAdd(&countersA.v[0], 1u);
      } else {
        q.y = params.H - 0.01;
      }
    }
    // 示踪剂注入
    if (params.inject == 1u && q.y > -1.0) {
      if (distance(q, params.injPos.xyz) < params.injPos.w) { p.w = 1.0; }
    }
    // 混匀探头统计
    if (params.measure == 1u && q.y > -1.0) {
      for (var k = 0u; k < 8u; k++) {
        if (distance(q, params.probes[k].xyz) < params.probes[k].w) {
          atomicAdd(&countersB.v[k], 1u);
          if (p.w > 0.5) { atomicAdd(&countersB.v[8u + k], 1u); }
        }
      }
    }
    p = vec4f(q, p.w);
  } else if (params.recontam > 0.0) {
    // 卷渣:已去除夹杂物被重新卷入钢液
    st = pcg(st);
    if (randf(st) < params.recontam * params.dt) {
      st = pcg(st); let a = randf(st) * 2.0 * PI;
      st = pcg(st); let rad = params.R * 0.9 * sqrt(randf(st));
      st = pcg(st); let yy = 0.1 + (params.H - 0.2) * randf(st);
      p = vec4f(rad * cos(a), yy, rad * sin(a), 0.0);
      atomicAdd(&countersA.v[1], 1u);
    }
  }
  particles[i] = p;
  rngStates[i] = st;
}
`;
export const BUBBLE_WGSL = /* wgsl */ `
struct Params {
  R: f32, H: f32, dt: f32, time: f32,
  w0: f32, sigma: f32, removal: f32, recontam: f32,
  count: u32, nPlugs: u32, inject: u32, measure: u32,
  seed: u32, spawnStart: u32, spawnCount: u32, pad: f32,
  plugs: array<vec4f, 4>,
  probes: array<vec4f, 8>,
  injPos: vec4f,
};
struct Bubble { pos: vec4f, info: vec4f } // pos.w=剩余寿命; info.x=直径
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> bubbles: array<Bubble>;

const PI: f32 = 3.14159265359;
const INV2_24: f32 = 5.960464477539063e-08;
const NB: u32 = 8192u;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn randf(st: u32) -> f32 { return f32(st >> 8u) * INV2_24; }

fn velocityAt(p: vec3f) -> vec3f {
  let r = length(p.xz);
  let b = 0.12 + 0.13 * p.y;
  var vy = 0.0;
  var flux = 0.0;
  for (var i = 0u; i < params.nPlugs; i++) {
    let pl = params.plugs[i];
    let d = distance(p.xz, pl.xy);
    let w = params.w0 * sqrt(pl.z);
    vy += w * exp(-(d * d) / (b * b));
    flux += w * PI * b * b;
  }
  let gshape = 0.15 + (r / params.R) * (r / params.R);
  let gint = 2.0 * PI * params.R * params.R * 0.325;
  vy -= flux / gint * gshape;
  return vec3f(0.0, vy, 0.0);
}

@compute @workgroup_size(256)
fn bubbleStep(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= NB) { return; }
  var b = bubbles[i];

  // 生成窗口(环形)
  let rel = (i + NB - params.spawnStart) % NB;
  if (rel < params.spawnCount) {
    var st = pcg(i ^ (params.seed * 7919u));
    st = pcg(st); let pick = randf(st);
    var acc = 0.0;
    var px = 0.0; var pz = 0.0;
    for (var k = 0u; k < params.nPlugs; k++) {
      acc += params.plugs[k].z;
      if (pick <= acc) { px = params.plugs[k].x; pz = params.plugs[k].y; break; }
    }
    st = pcg(st); let a = randf(st) * 2.0 * PI;
    st = pcg(st); let rr = sqrt(randf(st)) * 0.09;
    st = pcg(st); let size = 0.012 + randf(st) * 0.038;
    st = pcg(st); let life = params.H * (0.9 + 0.4 * randf(st));
    b.pos = vec4f(px + rr * cos(a), 0.03, pz + rr * sin(a), life);
    b.info = vec4f(size, 0.0, 0.0, 0.0);
    bubbles[i] = b;
    return;
  }

  if (b.pos.w <= 0.0) { return; }
  let v = velocityAt(b.pos.xyz);
  var q = b.pos.xyz;
  q.y += (0.8 + b.info.x * 5.0 + max(v.y, 0.0) * 0.6) * params.dt;
  let wob = sin(params.time * 4.0 + f32(i) * 1.7) * 0.12 * params.dt;
  q.x += wob;
  q.z += wob * 0.7;
  var life = b.pos.w - params.dt;
  if (q.y >= params.H || life <= 0.0) {
    b.pos = vec4f(0.0, -5.0, 0.0, 0.0);
    b.info.x = 0.0;
  } else {
    b.pos = vec4f(q, life);
  }
  bubbles[i] = b;
}
`;
export const RENDER_WGSL = /* wgsl */ `
struct Cam {
  mvp: mat4x4f,
  right: vec4f,
  up: vec4f,
  misc: vec4f, // x=粒子尺寸 y=H z=R w=time
};
@group(0) @binding(0) var<uniform> cam: Cam;
@group(0) @binding(1) var<storage, read> particles: array<vec4f>;

struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) tracer: f32,
};

@vertex fn vsParticle(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VSOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let c = corners[vi];
  let p = particles[ii];
  var out: VSOut;
  if (p.y < -1.0) {
    out.pos = vec4f(0.0, 0.0, -3.0, 1.0);
    out.uv = c;
    out.tracer = 0.0;
    return out;
  }
  let world = p.xyz + (cam.right.xyz * c.x + cam.up.xyz * c.y) * cam.misc.x;
  out.pos = cam.mvp * vec4f(world, 1.0);
  out.uv = c;
  out.tracer = p.w;
  return out;
}

@fragment fn fsParticle(in: VSOut) -> @location(0) vec4f {
  let d = length(in.uv);
  if (d > 1.0) { discard; }
  let a = 1.0 - d * d;
  let base = select(vec3f(1.0, 0.60, 0.16), vec3f(0.30, 0.85, 1.0), in.tracer > 0.5);
  return vec4f(base * a, a * 0.5);
}
`;
export const BUBBLE_RENDER_WGSL = /* wgsl */ `
struct Cam {
  mvp: mat4x4f,
  right: vec4f,
  up: vec4f,
  misc: vec4f,
};
struct Bubble { pos: vec4f, info: vec4f };
@group(0) @binding(0) var<uniform> cam: Cam;
@group(0) @binding(1) var<storage, read> bubbles: array<Bubble>;

struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex fn vsBubble(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VSOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let c = corners[vi];
  let b = bubbles[ii];
  var out: VSOut;
  if (b.pos.w <= 0.0) {
    out.pos = vec4f(0.0, 0.0, -3.0, 1.0);
    out.uv = c;
    return out;
  }
  let world = b.pos.xyz + (cam.right.xyz * c.x + cam.up.xyz * c.y) * b.info.x;
  out.pos = cam.mvp * vec4f(world, 1.0);
  out.uv = c;
  return out;
}

@fragment fn fsBubble(in: VSOut) -> @location(0) vec4f {
  let d = length(in.uv);
  if (d > 1.0) { discard; }
  let ring = smoothstep(1.0, 0.55, d);
  return vec4f(vec3f(0.75, 0.9, 1.0) * ring, ring * 0.65);
}
`;
export const LINE_WGSL = /* wgsl */ `
struct Cam {
  mvp: mat4x4f,
  right: vec4f,
  up: vec4f,
  misc: vec4f,
};
@group(0) @binding(0) var<uniform> cam: Cam;

struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec3f,
};

@vertex fn vsLine(@location(0) pos: vec3f, @location(1) color: vec3f) -> VSOut {
  var out: VSOut;
  out.pos = cam.mvp * vec4f(pos, 1.0);
  out.color = color;
  return out;
}

@fragment fn fsLine(in: VSOut) -> @location(0) vec4f {
  return vec4f(in.color, 0.9);
}
`;
//# sourceMappingURL=shaders.js.map