// AEROLAB CF-X1000 · Web-model recipe tracer
// Runs the web app's own three.js + cad.js + assembly.js in a Node VM, intercepts every geometry
// constructor / transform / merge, and writes cad_solidworks/SW_Native/web_parts.json:
//   geos  : unique part geometries, each a flat list of leaf solids {type, params, m(4x4 column-major)}
//   parts : every assembly instance {geo, name, group, sub, pos, quat, color, cutaway, outerShell}
// build_sw_web_parts.py turns that into native SolidWorks features.
// Usage: node trace_web_parts.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'SW_Native', 'web_parts.json');

const sb = { console, Math, Date, Array, Float32Array, Float64Array, Uint16Array, Uint32Array, Uint8Array, Int32Array,
  DataView, ArrayBuffer, JSON, Object, Number, String, Boolean, RegExp, Error, Map, Set, WeakMap, Symbol,
  parseFloat, parseInt, isNaN, isFinite, Reflect, Proxy, Promise };
sb.window = sb; sb.self = sb; sb.document = { createElement: () => ({ getContext: () => null, style: {} }) };
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'three.min.js'), 'utf8'), sb);
const THREE = sb.THREE;

// ---------------------------------------------------------------- recipe bookkeeping
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) { // column-major 4x4: returns a*b
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
  }
  return o;
}
const RC = new WeakMap(); // geometry -> recipe node {type, params, m} | {type:'merge', children, m}
const setRC = (g, node) => { RC.set(g, node); return g; };
const getRC = g => RC.get(g) || { type: 'raw', m: I4() };
const deep = o => JSON.parse(JSON.stringify(o));

const BG = THREE.BufferGeometry.prototype;
const origApply = BG.applyMatrix4;
BG.applyMatrix4 = function (m) {
  const r = RC.get(this);
  if (r) r.m = mul(Array.from(m.elements), r.m);
  return origApply.call(this, m);
};
const origClone = BG.clone;
BG.clone = function () { const c = origClone.call(this); if (RC.get(this)) RC.set(c, deep(RC.get(this))); return c; };
const origToNI = BG.toNonIndexed;
BG.toNonIndexed = function () { const c = origToNI.call(this); if (RC.get(this)) RC.set(c, deep(RC.get(this))); return c; };

function wrapCtor(name, mk) {
  const Orig = THREE[name];
  const W = class extends Orig {
    constructor(...a) { super(...a); if (a.length) { try { RC.set(this, Object.assign({ m: I4() }, mk(...a))); } catch (e) { /* clone() path */ } } }
  };
  try { THREE[name] = W; } catch (e) { Object.defineProperty(THREE, name, { value: W, writable: true }); }
  if (THREE[name] !== W) Object.defineProperty(THREE, name, { value: W, writable: true, configurable: true });
}
wrapCtor('BoxGeometry', (w = 1, h = 1, d = 1) => ({ type: 'box', params: { w, h, d } }));
wrapCtor('CylinderGeometry', (rt = 1, rb = 1, h = 1, seg = 32, hs = 1, open = false) => ({ type: 'cyl', params: { rt, rb, h, seg, open } }));
wrapCtor('ConeGeometry', (r = 1, h = 1, seg = 32) => ({ type: 'cyl', params: { rt: 0, rb: r, h, seg, open: false } }));
wrapCtor('SphereGeometry', (r = 1) => ({ type: 'sphere', params: { r } }));
wrapCtor('TorusGeometry', (R = 1, tube = 0.4, rs = 12, ts = 48, arc = Math.PI * 2) => ({ type: 'torus', params: { R, r: tube, arc } }));
wrapCtor('TubeGeometry', (curve, ts = 64, r = 1, rs = 8, closed = false) => ({
  type: 'tube', params: {
    r, closed,
    pts: curve.points ? curve.points.map(p => [p.x, p.y, p.z]) : curve.getPoints(24).map(p => [p.x, p.y, p.z]),
    curveType: curve.curveType || 'centripetal', tension: curve.tension === undefined ? 0.5 : curve.tension,
    sample: curve.getPoints(32).map(p => [p.x, p.y, p.z])
  }
}));
wrapCtor('ExtrudeGeometry', (shape, o = {}) => {
  const sh = Array.isArray(shape) ? shape[0] : shape;
  return { type: 'extrude', params: { pts: sh.getPoints(12).map(p => [p.x, p.y]), depth: o.depth === undefined ? 1 : o.depth,
    bevel: !!o.bevelEnabled, bevelSize: o.bevelSize || 0 } };
});
wrapCtor('LatheGeometry', (pts = [], seg = 12, p0 = 0, len = Math.PI * 2) => ({ type: 'lathe', params: { pts: pts.map(p => [p.x, p.y]), p0, len } }));

// ---------------------------------------------------------------- instrument cad.js (local calls too)
let cadSrc = fs.readFileSync(path.join(ROOT, 'src_pro', 'cad.js'), 'utf8');
const hooks = ['mergeGeos', 'revolveX', 'sculptedBlade', 'lobedMixer', 'sculptedChevron'];
hooks.forEach(fn => {
  const re = new RegExp('function ' + fn + '\\(');
  if (!re.test(cadSrc)) throw new Error('hook target missing: ' + fn);
  cadSrc = cadSrc.replace(re, 'function ' + fn + '__orig(');
});
cadSrc = cadSrc.replace('const TAU = Math.PI * 2;', 'const TAU = Math.PI * 2;\n' + hooks.map(fn =>
  `  const ${fn} = (...a) => window.__TR.${fn}(${fn}__orig, a);`).join('\n'));
sb.__TR = {
  mergeGeos(orig, [list]) {
    const children = list.map(g => deep(getRC(g)));
    return setRC(orig(list), { type: 'merge', children, m: I4() });
  },
  revolveX(orig, [profile, opts]) {
    opts = opts || {};
    return setRC(orig(profile, opts), { type: 'revolve', params: { profile: profile.map(p => [p[0], p[1]]),
      p0: opts.p0 || 0, p1: opts.p1 !== undefined ? opts.p1 : Math.PI * 2 }, m: I4() });
  },
  sculptedBlade(orig, [p]) {
    const g = orig(p);
    const nS = p.ns || 14, N = 16, M = 2 * N;
    const prof = [];
    for (let i = 0; i <= N; i++) {
      const xc = (1 - Math.cos(Math.PI * i / N)) * 0.5;
      const yt = 5 * p.t * (0.2969 * Math.sqrt(xc) - 0.1260 * xc - 0.3516 * xc * xc + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
      prof.push([xc, p.cam * 4 * xc * (1 - xc), yt]);
    }
    const ring = [];
    for (let i = 0; i <= N; i++) ring.push([prof[i][0], prof[i][1] + prof[i][2]]);
    for (let i = N - 1; i >= 1; i--) ring.push([prof[i][0], prof[i][1] - prof[i][2]]);
    const sections = [];
    for (let j = 0; j < nS; j++) {
      const fr = j / (nS - 1);
      const ch = p.c0 + (p.c1 - p.c0) * Math.pow(fr, p.chordPow || 0.85);
      const tw = p.tw0 + (p.tw1 - p.tw0) * Math.pow(fr, 0.9);
      const sw = p.sCurve ? p.sweep * (1.55 * fr * fr - 0.68 * fr ** 3 - 0.14 * fr) : (p.sweep || 0) * fr * fr;
      const lean = (p.lean || 0) * Math.sin(fr * Math.PI);
      const ct = Math.cos(tw), st = Math.sin(tw);
      sections.push({ y: p.span * fr, pts: ring.map(([a, b]) => { const u = (a - 0.46) * ch + sw, v = b * ch + lean; return [u * ct + v * st, p.span * fr, -u * st + v * ct]; }) });
    }
    const airfoil = { type: 'loft', params: { kind: 'blade', sections: sections.map(s => s.pts) }, m: I4() };
    const rc = RC.get(g);
    if (rc && rc.type === 'merge') rc.children = rc.children.map(c => c.type === 'raw' ? airfoil : c);
    else setRC(g, airfoil);
    return g;
  },
  lobedMixer(orig, a) {
    const [x0, x1, rMean, amp0, amp1, lobes, thick, p0, p1] = a;
    return setRC(orig(...a), { type: 'mixer', params: { x0, x1, rMean, amp0, amp1, lobes, thick, p0: p0 || 0, p1: p1 === undefined ? Math.PI * 2 : p1 }, m: I4() });
  },
  sculptedChevron(orig, a) {
    const [len, halfArcRad, r0, r1, thick] = a;
    return setRC(orig(...a), { type: 'chevron', params: { len, halfArcRad, r0, r1, thick }, m: I4() });
  }
};
vm.runInContext(cadSrc, sb);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src_pro', 'thermo.js'), 'utf8'), sb);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src_pro', 'assembly.js'), 'utf8'), sb);
const A = sb.AeroAssembly;

// ---------------------------------------------------------------- flatten recipes to leaf lists
function flatten(node, parentM, out) {
  const M = mul(parentM, node.m || I4());
  if (node.type === 'merge') node.children.forEach(c => flatten(c, M, out));
  else out.push({ type: node.type, params: node.params || {}, m: M.map(v => +v.toFixed(7)) });
  return out;
}
const geoIds = new Map(), geos = [];
const parts = A.parts.map(p => {
  let id = geoIds.get(p.geo);
  if (id === undefined) {
    id = geos.length; geoIds.set(p.geo, id);
    p.geo.computeBoundingBox(); const bb = p.geo.boundingBox;
    geos.push({ id, firstName: p.name, group: p.g.id, bbox: [bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z],
      leaves: flatten(getRC(p.geo), I4(), []) });
  }
  return { geo: id, name: p.name, group: p.g.id, sub: p.sub.name, pos: [p.pos.x, p.pos.y, p.pos.z], quat: [p.quat.x, p.quat.y, p.quat.z, p.quat.w],
    color: [p.col.r, p.col.g, p.col.b], matKey: p.matKey, cutaway: p.cutaway, outerShell: p.outerShell, kin: p.kin, spin: p.spin };
});
const groups = A.GROUPS.map(g => ({ id: g.id, code: g.code, name: g.name, en: g.en, color: g.color }));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ unitMeters: 0.5, groups, geos, parts }));

// stats
const leafTypes = {};
geos.forEach(g => g.leaves.forEach(l => { leafTypes[l.type] = (leafTypes[l.type] || 0) + 1; }));
console.log('parts', parts.length, 'unique geos', geos.length, 'leaf solids (unique)', geos.reduce((s, g) => s + g.leaves.length, 0));
console.log('leaf types', leafTypes);
const raw = geos.filter(g => g.leaves.some(l => l.type === 'raw'));
console.log('geos with untraced leaves:', raw.map(g => g.firstName).slice(0, 20));

// ---------------------------------------------------------------- self-check: recipe bbox vs real geometry bbox
function app(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; }
function samples(l) {
  const P = l.params, out = [], A = 48;
  const ring = (y, r, seg) => { for (let i = 0; i < seg; i++) { const t = i / seg * Math.PI * 2; out.push([r * Math.sin(t), y, r * Math.cos(t)]); } };
  switch (l.type) {
    case 'box': for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) out.push([a * P.w / 2, b * P.h / 2, c * P.d / 2]); break;
    case 'cyl': ring(P.h / 2, P.rt, P.seg); ring(-P.h / 2, P.rb, P.seg); break;
    case 'sphere': for (const a of [-1, 1]) { out.push([a * P.r, 0, 0], [0, a * P.r, 0], [0, 0, a * P.r]); } break;
    case 'torus': for (let i = 0; i < A; i++) { const t = i / A * P.arc; for (const d of [-1, 1]) out.push([(P.R + d * P.r) * Math.cos(t), (P.R + d * P.r) * Math.sin(t), 0]); out.push([P.R * Math.cos(t), P.R * Math.sin(t), P.r], [P.R * Math.cos(t), P.R * Math.sin(t), -P.r]); } break;
    case 'revolve': P.profile.forEach(([x, r]) => { for (let i = 0; i <= A; i++) { const t = P.p0 + (P.p1 - P.p0) * i / A; out.push([x, r * Math.cos(t), r * Math.sin(t)]); } }); break;
    case 'loft': P.sections.forEach(s => s.forEach(p => out.push(p))); break;
    case 'tube': P.sample.forEach(p => { for (const d of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) out.push([p[0] + d[0] * P.r, p[1] + d[1] * P.r, p[2] + d[2] * P.r]); }); break;
    case 'extrude': P.pts.forEach(([x, y]) => { out.push([x, y, 0], [x, y, P.depth]); }); break;
    case 'lathe': P.pts.forEach(([x, y]) => { for (let i = 0; i <= A; i++) { const t = P.p0 + P.len * i / A; out.push([x * Math.sin(t), y, x * Math.cos(t)]); } }); break;
    case 'mixer': for (let u = 0; u <= 1.0001; u += 0.25) { const x = P.x0 + (P.x1 - P.x0) * u, amp = P.amp0 + (P.amp1 - P.amp0) * u ** 1.25, rm = P.rMean - 0.03 * u; for (let j = 0; j <= 192; j++) { const th = P.p0 + (P.p1 - P.p0) * j / 192; for (const s of [0.5, -0.5]) { const r = rm + amp * Math.cos(P.lobes * th) + s * P.thick; out.push([x, r * Math.cos(th), r * Math.sin(th)]); } } } break;
    case 'chevron': for (let i = 0; i <= 6; i++) { const u = i / 6, wf = (1 - u) ** 0.82; for (const s of [0.5, -0.5]) { const rb = P.r0 + (P.r1 - P.r0) * u - 0.022 * u * u + s * P.thick; for (let j = 0; j <= 6; j++) { const th = (j / 3 - 1) * P.halfArcRad * wf; out.push([P.len * u, rb * Math.cos(th) - P.r0, rb * Math.sin(th)]); } } } break;
  }
  return out.map(p => app(l.m, p));
}
let bad = 0;
const firstGeo = new Map(); A.parts.forEach(p => { if (!firstGeo.has(geoIds.get(p.geo))) firstGeo.set(geoIds.get(p.geo), p.geo); });
geos.forEach(g => {
  const geo = firstGeo.get(g.id); geo.computeBoundingBox(); const bb = geo.boundingBox;
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  g.leaves.forEach(l => samples(l).forEach(p => { for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } }));
  const real = [bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z], est = [...mn, ...mx];
  const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
  const err = Math.max(...real.map((v, i) => Math.abs(v - est[i]))) / size;
  if (err > 0.03) { bad++; if (bad <= 12) console.log('bbox mismatch', g.firstName, (err * 100).toFixed(1) + '%', real.map(v => v.toFixed(3)).join(','), '|', est.map(v => v.toFixed(3)).join(',')); }
});
console.log('bbox check:', geos.length - bad, '/', geos.length, 'geos within 3%');
