// ============================================================================
// AEROLAB CF-X1000 · 1080p 60FPS Deterministic Promo Film Director & HUD Engine
// Uses C2-continuous Quintic Track Blending (Bolt CineBot style) for zero-jerk
// camera transitions, synchronized kinematics, anamorphic flares & kinetic HUD!
// ============================================================================
(function () {
  'use strict';
  THREE.ColorManagement.legacyMode = false;

  const W = 1920, H = 1080, FPS = 60, TOTAL_SEC = 40.0, TOTAL_FRAMES = Math.round(TOTAL_SEC * FPS);
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const AX = new V3(1, 0, 0), AY = new V3(0, 1, 0), AZ = new V3(0, 0, 1);
  const TAU = Math.PI * 2;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  // C1 cubic & C2 quintic smootherstep (zero velocity AND zero acceleration at boundaries!)
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const qstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

  const SHD = window.AeroShaders;
  const CAD = window.AeroCAD;
  const ASM = window.AeroAssembly;
  const { GROUPS, parts, trays, coreR, nacR, hubR, coneR } = ASM;

  // 1. Setup Offscreen 1920x1080 WebGL Renderer + 2D HUD Master Compositor Canvas
  const glCanvas = document.createElement('canvas');
  glCanvas.width = W; glCanvas.height = H;
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.setClearColor(0x000000, 0);

  const post = SHD.createPostPipeline(renderer, W, H);
  post.setSize(W, H, 1);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = W; outCanvas.height = H;
  outCanvas.style.cssText = 'width:100vw;height:100vh;display:block;object-fit:contain;background:#000';
  document.body.appendChild(outCanvas);
  const ctx2d = outCanvas.getContext('2d');

  // 2. Build 3D Scene (Identical Sculpted CAD Fidelity to AEROLAB ULTIMATE)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, W / H, 0.08, 280);
  scene.environment = CAD.createStudioEnvironment(renderer);

  const keyLight = new THREE.DirectionalLight(0xfffcf5, 1.12);
  keyLight.position.set(6, 11, 9);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xc7dcff, 0.50);
  fillLight.position.set(-9, 3, -7);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffe8cc, 0.48);
  rimLight.position.set(4, -6, -9);
  scene.add(rimLight);

  scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x334155, 0.38));

  const combLight = new THREE.PointLight(0xff6a1a, 1.8, 4.6, 1.8);
  combLight.position.set(2.52, 0.32, 0.32);
  scene.add(combLight);

  const sparkLight = new THREE.PointLight(0x60c5ff, 0.0, 4.2, 2.0);
  sparkLight.position.set(2.22, 0.0, 0.68);
  scene.add(sparkLight);

  const sparkMeshGroup = new THREE.Group();
  [1.65, 4.95].forEach(ang => {
    const spMat = new THREE.MeshBasicMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false });
    const s1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), spMat);
    s1.scale.set(2.5, 0.36, 0.36);
    const s2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), spMat);
    s2.scale.set(0.36, 2.5, 0.36);
    const g = new THREE.Group();
    g.add(s1, s2);
    g.position.set(2.24, Math.cos(ang) * 0.68, Math.sin(ang) * 0.68);
    sparkMeshGroup.add(g);
  });
  scene.add(sparkMeshGroup);

  const shadowBlob = (function () {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(128, 128, 8, 128, 128, 126);
    g.addColorStop(0, 'rgba(12, 22, 38, 0.44)');
    g.addColorStop(0.52, 'rgba(12, 22, 38, 0.16)');
    g.addColorStop(1, 'rgba(12, 22, 38, 0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(1.8, -3.02, 0);
    m.scale.set(19.5, 6.6, 1);
    m.renderOrder = -2;
    scene.add(m);
    return m;
  })();

  const testStand = CAD.buildTestCellStandGroup();
  scene.add(testStand);

  const brushedNorm = SHD.makeBrushedMetalNormalMap();
  const carbonTex = SHD.makeCarbonTitaniumBladeTexture();
  const carbonRough = SHD.makeCarbonTitaniumRoughnessMap();
  const perfTex = CAD.makePerforatedBumpTexture(22, 12, '#c8d0dc', '#232a36');
  const linerTex = CAD.makePerforatedBumpTexture(28, 16, '#8f9eb2', '#1e2633');
  const cascadeTex = CAD.makeCascadeGridTexture();
  const spinnerTex = CAD.makeSpinnerTexture();

  const matDefs = {
    carbonBlade:    { metalness: 0.58, roughness: 1.0, map: carbonTex, roughnessMap: carbonRough, envMapIntensity: 1.34 },
    titanium:       { metalness: 0.88, roughness: 0.23, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.16, 0.16), envMapIntensity: 1.20 },
    chrome:         { metalness: 0.97, roughness: 0.09, envMapIntensity: 1.46 },
    steel:          { metalness: 0.85, roughness: 0.29, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.14, 0.14), envMapIntensity: 1.14 },
    superalloy:     { metalness: 0.88, roughness: 0.30, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.15, 0.15), envMapIntensity: 1.14 },
    combustor:      { metalness: 0.78, roughness: 0.34, envMapIntensity: 1.08 },
    combustorLiner: { metalness: 0.75, roughness: 0.38, map: perfTex, bumpMap: perfTex, bumpScale: 0.012, emissive: new THREE.Color(0xff4800), emissiveIntensity: 0.16 },
    turbineHot:     { metalness: 0.89, roughness: 0.27, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.14, 0.14), emissive: new THREE.Color(0xff3300), emissiveIntensity: 0.0, envMapIntensity: 1.16 },
    turbineWarm:    { metalness: 0.87, roughness: 0.30, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 1.12 },
    brassSteel:     { metalness: 0.92, roughness: 0.21, envMapIntensity: 1.25 },
    exhaust:        { metalness: 0.86, roughness: 0.31, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.18, 0.18), envMapIntensity: 1.15 },
    nacelle:        { metalness: 0.24, roughness: 0.29, envMapIntensity: 1.08 },
    spinner:        { metalness: 0.32, roughness: 0.24, map: spinnerTex, envMapIntensity: 1.10 },
    acousticLiner:  { metalness: 0.55, roughness: 0.44, map: linerTex, bumpMap: linerTex, bumpScale: 0.015 },
    cascade:        { metalness: 0.65, roughness: 0.35, map: cascadeTex, bumpMap: cascadeTex, bumpScale: 0.02 },
    accessory:      { metalness: 0.48, roughness: 0.35, envMapIntensity: 1.08 }
  };

  const baseMats = {}, shellMats = {};
  Object.keys(matDefs).forEach(k => {
    const cfg = Object.assign({ color: 0xffffff, side: THREE.DoubleSide }, matDefs[k]);
    baseMats[k] = SHD.injectSectionAndBlueprintShader(new THREE.MeshStandardMaterial(cfg));
    shellMats[k] = SHD.injectSectionAndBlueprintShader(new THREE.MeshStandardMaterial(cfg));
  });

  const meshes = [], batches = new Map();
  parts.forEach(p => {
    const key = p.geo.uuid + '|' + p.matKey + '|' + (p.outerShell ? 'S' : 'C');
    let arr = batches.get(key);
    if (!arr) { arr = []; batches.set(key, arr); }
    arr.push(p);
  });
  batches.forEach(list => {
    const p0 = list[0];
    const im = new THREE.InstancedMesh(p0.geo, p0.outerShell ? shellMats[p0.matKey] : baseMats[p0.matKey], list.length);
    im.frustumCulled = false;
    list.forEach((p, i) => { p.mesh = im; p.inst = i; im.setColorAt(i, p.col); });
    scene.add(im);
    meshes.push(im);
  });

  // Combustor Flame + Exhaust Plume + Bento Trays + Streamlines
  const flameGroup = new THREE.Group();
  (function () {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const ctx = c.getContext('2d');
    const grd = ctx.createLinearGradient(0, 0, 256, 0);
    grd.addColorStop(0.0, 'rgba(56, 189, 248, 0.0)');
    grd.addColorStop(0.14, 'rgba(59, 130, 246, 0.90)');
    grd.addColorStop(0.36, 'rgba(255, 205, 85, 1.0)');
    grd.addColorStop(0.66, 'rgba(255, 95, 20, 0.82)');
    grd.addColorStop(1.0, 'rgba(239, 68, 68, 0.0)');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, 256, 128);
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 28; i++) {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(0, (i * 19) % 128, 256, 3);
    }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    [0.61, 0.69].forEach((r, idx) => {
      const geo = new THREE.CylinderGeometry(r - 0.04, r, 0.94, 40, 1, true);
      geo.rotateZ(-Math.PI / 2); geo.translate(2.52, 0, 0);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.userData.dir = idx === 0 ? 1 : -1.35;
      flameGroup.add(m);
    });
    scene.add(flameGroup);
  })();

  const exhaustPlume = (function () {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0.0, 'rgba(255, 145, 55, 0.55)');
    g.addColorStop(0.28, 'rgba(96, 165, 250, 0.28)');
    g.addColorStop(0.68, 'rgba(255, 120, 40, 0.12)');
    g.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 64);
    const geo = new THREE.CylinderGeometry(0.56, 0.74, 3.8, 36, 1, true);
    geo.rotateZ(-Math.PI / 2); geo.translate(9.1, 0, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(m);
    return m;
  })();

  const trayGroup = new THREE.Group(), trayMats = [];
  trays.forEach(tr => {
    const cw = 640, ch = Math.max(220, Math.round(640 * (tr.h / tr.w)));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#141e2e'; ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(0, 0, cw, 44);
    ctx.fillStyle = tr.g.badge || '#10b981'; ctx.fillRect(0, 0, 8, 44);
    ctx.font = 'bold 21px "Microsoft YaHei","Segoe UI",sans-serif';
    ctx.fillStyle = '#f8fafc'; ctx.fillText(tr.g.code + ' · ' + tr.g.name, 18, 29);
    ctx.font = 'bold 17px "Segoe UI",sans-serif'; ctx.fillStyle = '#94a3b8';
    const cntTxt = tr.g.parts.length + ' PCS';
    ctx.fillText(cntTxt, cw - ctx.measureText(cntTxt).width - 16, 29);
    ctx.strokeStyle = 'rgba(148,163,184,0.40)'; ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, cw - 3, ch - 3);
    const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false });
    trayMats.push(mat);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(tr.w, tr.h), mat);
    plane.position.set(tr.cx, tr.cy, -0.22); plane.renderOrder = -1;
    trayGroup.add(plane);
  });
  scene.add(trayGroup);

  const NL = 1900, lp = new Float32Array(NL * 6), lc = new Float32Array(NL * 6), ld = [];
  let sRng = 98765;
  const detRand = () => { sRng = (sRng * 1664525 + 1013904223) >>> 0; return sRng / 4294967296; };
  for (let i = 0; i < NL; i++) {
    ld.push({ x: -5.2 + detRand() * 14.5, u: detRand(), ph: detRand() * TAU, v: 0.76 + detRand() * 0.48, revT: 0 });
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
  const flowMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false });
  const flowLines = new THREE.LineSegments(lg, flowMat);
  flowLines.frustumCulled = false;
  scene.add(flowLines);

  function flowRadius(x, u) {
    const cf = 0.26;
    const hFn = xx => (xx > 6.15 ? Math.max(coneR(xx) + 0.03, 0.04) : hubR(xx));
    const inEngine = xx => (u < cf
      ? hFn(xx) + (coreR(xx) - hFn(xx)) * (u / cf) * 0.90 + 0.02
      : coreR(xx) + 0.06 + (nacR(xx) - coreR(xx) - 0.12) * ((u - cf) / (1 - cf)));
    if (x < -3.1) {
      const rFree = 2.02 * Math.sqrt(u) + 0.04;
      return rFree + (inEngine(-3.1) - rFree) * sstep(-5.2, -3.1, x);
    }
    return inEngine(x);
  }
  function flowColor(x, u, isRev, out) {
    if (isRev) { out[0] = 1.0; out[1] = 0.66; out[2] = 0.14; return; }
    if (u >= 0.26) { out[0] = 0.18; out[1] = 0.68; out[2] = 1.0; return; }
    if (x < -2.5) { out[0] = 0.18; out[1] = 0.60; out[2] = 0.98; return; }
    if (x < 1.95) { const k = (x + 2.5) / 4.45; out[0] = 0.16 + 0.26 * k; out[1] = 0.54 + 0.24 * k; out[2] = 0.98; return; }
    if (x < 3.25) { const k = (x - 1.95) / 1.3; out[0] = 1.0; out[1] = 0.78 - 0.34 * k; out[2] = 0.18; return; }
    const k = Math.min(1, (x - 3.25) / 5.2);
    out[0] = 0.98 - 0.18 * k; out[1] = 0.38 - 0.12 * k; out[2] = 0.14 + 0.12 * k;
  }

  // Thermal color blending helper (supports smooth 0..1 continuous blend from PBR metal into Infrared Thermal!)
  const THERM_STOPS = [
    [0.00, [0.11, 0.30, 0.85]], [0.18, [0.02, 0.71, 0.83]], [0.36, [0.13, 0.77, 0.37]],
    [0.56, [0.92, 0.70, 0.05]], [0.78, [0.98, 0.38, 0.08]], [1.00, [1.00, 0.92, 0.78]]
  ];
  const tmpC = new THREE.Color(), thC = new THREE.Color();
  function updatePartColors(thermBlend, n2Load) {
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (thermBlend <= 0.002) {
        p.mesh.setColorAt(p.inst, p.col);
        continue;
      }
      let norm;
      if (p.bypassZone) norm = 0.05 * n2Load;
      else if (p.stationX < -2.4) norm = 0.04 + 0.05 * n2Load;
      else if (p.stationX < 1.9) norm = (0.06 + 0.34 * ((p.stationX + 2.4) / 4.3)) * n2Load;
      else if (p.stationX < 3.15) norm = (0.78 + 0.22 * Math.sin(((p.stationX - 1.9) / 1.25) * Math.PI)) * n2Load;
      else if (p.stationX < 6.1) norm = (0.82 - 0.42 * ((p.stationX - 3.15) / 2.95)) * n2Load;
      else norm = (0.38 - 0.12 * Math.min(1, (p.stationX - 6.1) / 2.2)) * n2Load;

      const t = clamp(norm, 0, 1);
      for (let k = 1; k < THERM_STOPS.length; k++) {
        if (t <= THERM_STOPS[k][0]) {
          const a = THERM_STOPS[k - 1], b = THERM_STOPS[k], u = (t - a[0]) / (b[0] - a[0]);
          thC.setRGB(lerp(a[1][0], b[1][0], u), lerp(a[1][1], b[1][1], u), lerp(a[1][2], b[1][2], u));
          break;
        }
      }
      tmpC.copy(p.col).lerp(thC, thermBlend);
      p.mesh.setColorAt(p.inst, tmpC);
    }
    meshes.forEach(m => { if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }

  // ==========================================================================
  // 3. EIGHT-ACT CONTINUOUS CINEBOT CAMERA TRACKS (C2 Quintic Blended!)
  // ==========================================================================
  // Each Act defines a continuously moving camera function track(t) -> { yaw, pitch, dist, tx, ty, tz }
  // Adjacent tracks are blended across a 1.3s window with qstep() so position, velocity & acceleration are 100% smooth!
  const ACTS = [
    {
      // ACT 1 [0.0 .. 4.8s]: Dark Studio Awakening · Macro Sweep across Carbon-Titanium Fan & Spinner
      t0: 0.0, t1: 4.8,
      cam: t => {
        const u = t / 4.8;
        return { yaw: lerp(-1.46, -1.04, u), pitch: lerp(0.04, 0.16, u), dist: lerp(6.4, 10.6, sstep(0, 4.8, t)), tx: lerp(-2.75, -1.65, u), ty: lerp(-0.08, 0.04, u), tz: 0 };
      },
      kicker: 'ACT 01 · CARBON & TITANIUM',
      title: 'AEROLAB  CF-X1000',
      sub: '第四代三维编织碳纤维宽弦风扇 · 镜面钛合金前缘护套 · 涵道比 8.6 : 1'
    },
    {
      // ACT 2 [4.8 .. 10.2s]: Laser Angular Reveal + High-Energy Ignition Sparks & 1680°C Combustor Light-Off!
      t0: 4.8, t1: 10.2,
      cam: t => {
        const u = (t - 4.8) / 5.4;
        return { yaw: lerp(0.72, 0.34, u), pitch: lerp(0.24, 0.19, u), dist: lerp(13.8, 8.2, sstep(4.8, 9.8, t)), tx: lerp(1.1, 2.25, u), ty: lerp(0.05, 0.08, u), tz: 0 };
      },
      kicker: 'ACT 02 · IGNITION & LIGHT-OFF',
      title: '1,680°C  烈焰核心统治力',
      sub: '双电嘴高能电弧点火 · 18 路锻造弯杆雾化喷嘴 · 72 路动态 VSV 防喘联动'
    },
    {
      // ACT 3 [10.2 .. 15.8s]: Grand 1,889-Part 3D Symphonic Explosion Orbit in Crisp Light Studio
      t0: 10.2, t1: 15.8,
      cam: t => {
        const u = (t - 10.2) / 5.6;
        return { yaw: lerp(0.32, 0.84, u), pitch: lerp(0.20, 0.27, u), dist: lerp(23.5, 25.8, Math.sin(u * Math.PI)), tx: lerp(1.9, 2.35, u), ty: 0.02, tz: 0 };
      },
      kicker: 'ACT 03 · PRECISION ARCHITECTURE',
      title: '1,889  精雕航空级零件',
      sub: '反向异速双同心花键轴 · 中央 90° 啮合锥齿轮 · 五腔差速行星滚柱轴承'
    },
    {
      // ACT 4 [15.8 .. 20.8s]: Full 10-Module Bento Specimen Wall Panorama -> Lightning Snap Re-Assembly at 19.6s!
      t0: 15.8, t1: 20.8,
      cam: t => {
        if (t < 19.3) {
          const u = (t - 15.8) / 3.5;
          return { yaw: lerp(0.04, -0.03, u), pitch: lerp(0.02, -0.01, u), dist: lerp(57.5, 48.0, sstep(15.8, 19.3, t)), tx: lerp(-0.8, 0.8, u), ty: lerp(0.2, -0.1, u), tz: 0 };
        }
        const u2 = qstep(19.3, 20.8, t);
        return { yaw: lerp(-0.03, -0.66, u2), pitch: lerp(-0.01, 0.24, u2), dist: lerp(48.0, 15.2, u2), tx: lerp(0.8, 1.4, u2), ty: 0.04, tz: 0 };
      },
      kicker: 'ACT 04 · MODULAR ENGINEERING',
      title: '十大核心模组 · 毫厘不妥协',
      sub: 'BENTO SPECIMEN MATRIX · 燕尾榫根 / 篦齿气封 / 陶瓷隔热瓦全量独立建模'
    },
    {
      // ACT 5 [20.8 .. 26.2s]: Oblique Front-3/4 View Directly Into Glowing Plasma Laser CT Cross-Section & Blueprint!
      t0: 20.8, t1: 26.2,
      cam: t => {
        const u = (t - 20.8) / 5.4;
        return { yaw: lerp(-0.66, -0.46, u), pitch: lerp(0.24, 0.20, u), dist: lerp(15.2, 13.6, u), tx: lerp(1.4, 2.0, u), ty: 0.05, tz: 0 };
      },
      kicker: 'ACT 05 · DIGITAL TWIN TOMOGRAPHY',
      title: '实时激光 CT 剖切 & 工程蓝图',
      sub: '逐级透视盘腔咬合间隙、中央锥齿轮、轴承滚道与三维气动曲面网格'
    },
    {
      // ACT 6 [26.2 .. 31.4s]: 100% TOGA Full Power Climax · Thermal Infrared Map & 16-Lobe Exhaust Plume!
      t0: 26.2, t1: 31.4,
      cam: t => {
        const u = (t - 26.2) / 5.2;
        return { yaw: lerp(0.45, 2.18, qstep(26.2, 31.2, t)), pitch: lerp(0.22, 0.15, u), dist: lerp(16.8, 12.6, u), tx: lerp(2.1, 4.4, u), ty: 0.04, tz: 0 };
      },
      kicker: 'ACT 06 · MAXIMUM TAKEOFF THRUST',
      title: '340 kN  狂暴起飞净推力',
      sub: '41.5 : 1 总压比 · 全机动态热力红外场 · 16 瓣三维波瓣混合与锯齿降噪尾喷'
    },
    {
      // ACT 7 [31.4 .. 36.2s]: Working Thrust Reverser Braking -> Front-3/4 Symmetrical 62° Gull-Wing Cowls!
      t0: 31.4, t1: 36.2,
      cam: t => {
        if (t < 33.7) {
          const u = (t - 31.4) / 2.3;
          return { yaw: lerp(0.68, 0.48, u), pitch: lerp(0.22, 0.25, u), dist: lerp(17.4, 16.5, u), tx: 1.85, ty: 0.06, tz: 0 };
        }
        const u2 = qstep(33.7, 34.9, t);
        return { yaw: lerp(0.48, -1.42, u2), pitch: lerp(0.25, 0.26, u2), dist: lerp(16.5, 16.2, u2), tx: lerp(1.85, -0.35, u2), ty: lerp(0.06, 0.32, u2), tz: 0 };
      },
      kicker: 'ACT 07 · ACTIVE FLIGHT MECHANISMS',
      title: '可动反推制动 & 鸥翼机务开舱',
      sub: '平移外罩联动 12 块翻转阻流门折返冷流 · 双侧 62° 液压撑杆检修展翅'
    },
    {
      // ACT 8 [36.2 .. 40.0s]: Hero Dark Studio Cutaway Finale & Brand End-Slate
      t0: 36.2, t1: 40.01,
      cam: t => {
        const u = (t - 36.2) / 3.8;
        return { yaw: lerp(0.52, 0.66, sstep(36.2, 40.0, t)), pitch: lerp(0.22, 0.25, u), dist: lerp(15.6, 17.8, sstep(36.2, 40.0, t)), tx: 1.95, ty: 0.04, tz: 0 };
      },
      kicker: 'AEROLAB ULTIMATE EDITION',
      title: '澎湃航空之心 · 尽在掌控',
      sub: 'CF-X1000 INTERACTIVE 3D TURBOFAN DIGITAL TWIN LABORATORY'
    }
  ];

  function evaluateSmoothCamera(t) {
    let idx = ACTS.length - 1;
    for (let i = 0; i < ACTS.length; i++) {
      if (t < ACTS[i].t1) { idx = i; break; }
    }
    const cur = ACTS[idx].cam(t);
    // Blend smoothly into next act across a 1.30s transition window centered on t1!
    const BLEND_HALF = 0.68;
    if (idx < ACTS.length - 1 && t > ACTS[idx].t1 - BLEND_HALF) {
      const nxt = ACTS[idx + 1].cam(t);
      const w = qstep(ACTS[idx].t1 - BLEND_HALF, ACTS[idx].t1 + BLEND_HALF, t);
      return {
        yaw: lerp(cur.yaw, nxt.yaw, w),
        pitch: lerp(cur.pitch, nxt.pitch, w),
        dist: lerp(cur.dist, nxt.dist, w),
        tx: lerp(cur.tx, nxt.tx, w),
        ty: lerp(cur.ty, nxt.ty, w),
        tz: lerp(cur.tz, nxt.tz, w),
        actIdx: w > 0.5 ? idx + 1 : idx
      };
    }
    if (idx > 0 && t < ACTS[idx].t0 + BLEND_HALF) {
      const prv = ACTS[idx - 1].cam(t);
      const w = qstep(ACTS[idx].t0 - BLEND_HALF, ACTS[idx].t0 + BLEND_HALF, t);
      return {
        yaw: lerp(prv.yaw, cur.yaw, w),
        pitch: lerp(prv.pitch, cur.pitch, w),
        dist: lerp(prv.dist, cur.dist, w),
        tx: lerp(prv.tx, cur.tx, w),
        ty: lerp(prv.ty, cur.ty, w),
        tz: lerp(prv.tz, cur.tz, w),
        actIdx: w > 0.5 ? idx : idx - 1
      };
    }
    cur.actIdx = idx;
    return cur;
  }

  // ==========================================================================
  // 4. DETERMINISTIC FRAME STEPPER (Advances physics by exact dt = 1/60s!)
  // ==========================================================================
  const P = new V3(), Qa = new Q(), Sc = new V3(), spinQ = new Q(), kinQ = new Q(), hingeQ = new Q(), M = new THREE.Matrix4();
  const cRGB = [0, 0, 0];
  let spinN1 = 0, spinN2 = 0, spinRDS = 0, lastTherm = -1;

  function renderFrameAt(frameIdx) {
    const dt = 1 / FPS;
    const t = frameIdx / FPS;

    // 1. Choreographed Engine RPM & Operating State Timeline
    let n1, n2, isLit = true;
    if (t < 5.8) {
      isLit = false;
      n1 = 0.08 + 0.10 * sstep(0.2, 5.8, t);
      n2 = 0.14 + 0.16 * sstep(0.2, 5.8, t);
    } else if (t < 6.28) {
      isLit = false;
      n1 = 0.18; n2 = 0.30;
    } else if (t < 10.2) {
      const u = sstep(6.28, 9.8, t);
      n1 = lerp(0.18, 0.64, u);
      n2 = lerp(0.30, 0.80, u);
    } else if (t < 26.2) {
      n1 = 0.64; n2 = 0.80;
    } else if (t < 34.0) {
      const u = sstep(26.2, 27.6, t);
      n1 = lerp(0.64, 1.00, u);
      n2 = lerp(0.80, 1.00, u);
    } else {
      const u = sstep(34.0, 38.5, t);
      n1 = lerp(1.00, 0.62, u);
      n2 = lerp(1.00, 0.78, u);
    }

    spinN1 += dt * n1 * 15.5;
    spinN2 -= dt * n2 * 24.0;
    spinRDS += dt * n2 * 28.8;

    // 2. Choreographed Mechanical Transformations (Explode, Flat Bento, Cutaway, Reverser, Gull-Wing Cowls, Laser CT, Shaders)
    const expAmt = qstep(10.3, 12.2, t) * (1 - qstep(15.6, 17.0, t)) * 1.12;
    const flatAmt = qstep(15.8, 17.3, t) * (1 - qstep(19.45, 20.45, t));
    const revAmt = qstep(31.5, 32.15, t) * (1 - qstep(33.6, 34.2, t));
    const cowlAmt = qstep(34.05, 34.85, t) * (1 - qstep(36.05, 36.85, t));

    // Cutaway state: closed in Act 1 (0..4.8s), sweeps open via laser angular cut (4.8..5.6s), stays cutaway except when Gull-Wing Cowls open!
    let hideCutawaySector = (t >= 5.65) && (cowlAmt < 0.05) && (flatAmt < 0.45);

    // Laser CT Section Shader Timeline
    if (t >= 4.75 && t < 5.65) {
      // Act 2 opening: Golden Laser Angular Sweep slices open the 125-deg front-upper cutaway window!
      SHD.sectionUniforms.uSecActive.value = 2.0;
      SHD.sectionUniforms.uSecAngle.value = lerp(0.19, 2.18, qstep(4.75, 5.62, t));
    } else if (t >= 20.8 && t < 25.9) {
      // Act 5: Cyan Plasma Axial CT Tomography scan across Fan Dovetails, Bevel Gear & HPC (-3.6m -> +1.85m)!
      SHD.sectionUniforms.uSecActive.value = 1.0;
      const scanIn = qstep(20.85, 24.4, t);
      const scanOut = qstep(24.8, 25.85, t);
      SHD.sectionUniforms.uSecX.value = lerp(-3.75, 1.85, scanIn) * (1 - scanOut) + (-4.3) * scanOut;
    } else {
      SHD.sectionUniforms.uSecActive.value = 0.0;
    }

    // Shader & Backdrop Mode Timeline
    const blueAmt = sstep(22.5, 23.2, t) * (1 - sstep(25.1, 25.8, t));
    SHD.sectionUniforms.uBlueprint.value = blueAmt > 0.5 ? 1.0 : 0.0;

    const thermAmt = sstep(26.2, 26.9, t) * (1 - sstep(30.7, 31.35, t));
    if (Math.abs(thermAmt - lastTherm) > 0.004 || thermAmt > 0.01) {
      updatePartColors(thermAmt, n2);
      lastTherm = thermAmt;
    }

    // Dark Studio in Acts 1, 2, 6, 8; Crisp Light Studio in Acts 3, 4, 7; Blueprint in mid-Act 5!
    const isDarkStudio = (t < 10.2) || (t >= 26.2 && t < 31.4) || (t >= 36.2);
    post.compUniforms.uBgMode.value = blueAmt > 0.5 ? 2.0 : (isDarkStudio ? 1.0 : 0.0);

    // Camera Evaluation
    const cm = evaluateSmoothCamera(t);
    camera.position.set(
      cm.tx + cm.dist * Math.sin(cm.yaw) * Math.cos(cm.pitch),
      cm.ty + cm.dist * Math.sin(cm.pitch),
      cm.tz + cm.dist * Math.cos(cm.yaw) * Math.cos(cm.pitch)
    );
    camera.lookAt(cm.tx, cm.ty, cm.tz);
    camera.updateMatrixWorld();

    // Update All 1,889 Part Matrices
    const vsvAngleRad = -(1 - Math.min(1, n2)) * 0.42;
    const spinFade = Math.max(0, 1 - flatAmt * 1.4);

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      let vis = true;
      if (hideCutawaySector && p.cutaway) vis = false;
      // During Act 2 angular laser sweep (4.75..5.65s), only clip outerShell/cutaway parts or let shader slice cleanly; hide cutaway after sweep finishes!
      if (p.kin === 'cowlStrut' && cowlAmt < 0.06 && flatAmt < 0.45) vis = false;

      if (!vis) {
        M.makeScale(0, 0, 0);
        p.mesh.setMatrixAt(p.inst, M);
        continue;
      }

      const kin = p.kin;
      let ang = 0;
      if (p.spin) {
        const raw = (p.spin === 'n1' ? spinN1 : spinN2) * spinFade;
        ang = (kin === 'epiCage' || kin === 'epiBall' || kin === 'epiRoller') ? raw * 0.42 : raw;
      }
      spinQ.setFromAxisAngle(AX, ang);
      Qa.copy(spinQ).multiply(p.quat);
      P.copy(p.pos).applyQuaternion(spinQ);

      if (flatAmt < 0.99) {
        const mf = 1 - flatAmt;
        if (kin === 'rdsSpin') {
          kinQ.setFromAxisAngle(AY, spinRDS * spinFade);
          Qa.multiply(kinQ);
        } else if (kin === 'epiRoller' || kin === 'epiBall') {
          kinQ.setFromAxisAngle(AX, -(p.spin === 'n1' ? spinN1 : spinN2) * 3.1 * spinFade);
          Qa.multiply(kinQ);
        } else if (kin === 'vsvVane' || kin === 'vsvArm') {
          kinQ.setFromAxisAngle(AY, vsvAngleRad * mf);
          Qa.multiply(kinQ);
        } else if (kin === 'vsvRing') {
          P.x -= 0.04 * (1 - n2) * mf;
          kinQ.setFromAxisAngle(AX, vsvAngleRad * 0.12 * mf);
          Qa.premultiply(kinQ);
        } else if (kin === 'revSleeve') {
          P.x += 1.02 * revAmt * mf;
        } else if (kin === 'revRod') {
          P.x += 0.52 * revAmt * mf;
        } else if (kin === 'blockerDoor' && revAmt > 0.002) {
          kinQ.setFromAxisAngle(AZ, -0.94 * revAmt * mf);
          Qa.multiply(kinQ);
        }

        if (cowlAmt > 0.002 && p.cowlSide !== 0 && p.kin !== 'cowlStrut') {
          const hY = 2.22, hZ = p.cowlSide * 0.16;
          const hAng = -1.08 * p.cowlSide * cowlAmt * mf;
          const ch = Math.cos(hAng), sh = Math.sin(hAng);
          const dy = P.y - hY, dz = P.z - hZ;
          P.y = hY + dy * ch - dz * sh;
          P.z = hZ + dy * sh + dz * ch;
          hingeQ.setFromAxisAngle(AX, hAng);
          Qa.premultiply(hingeQ);
        }
      }

      if (expAmt > 0.0005) {
        const dirA = p.th + ang;
        P.x += p.ex * expAmt;
        P.y += p.er * expAmt * Math.cos(dirA);
        P.z += p.er * expAmt * Math.sin(dirA);
      }
      let sc = 1;
      if (flatAmt > 0.0005) {
        P.lerp(p.flatP, flatAmt);
        Qa.slerp(p.flatQ, flatAmt);
        sc = 1 + (p.flatS - 1) * flatAmt;
      }
      Sc.set(sc, sc, sc);
      M.compose(P, Qa, Sc);
      p.mesh.setMatrixAt(p.inst, M);
    }
    for (let i = 0; i < meshes.length; i++) meshes[i].instanceMatrix.needsUpdate = true;

    // Trays, Stand, Sparks & Combustor Flame
    trayGroup.visible = flatAmt > 0.02;
    if (trayGroup.visible) {
      const op = Math.pow(flatAmt, 1.4) * 0.96;
      for (let i = 0; i < trayMats.length; i++) trayMats[i].opacity = op;
    }
    testStand.visible = flatAmt < 0.12 && expAmt < 0.35;
    shadowBlob.visible = flatAmt < 0.95;
    shadowBlob.material.opacity = Math.max(0, 1 - flatAmt * 1.3);

    // High-energy Igniter Spark Flashes at 5.65..6.25s!
    const sparkOn = (t >= 5.62 && t <= 6.26) && (Math.sin(t * 52) > 0.25);
    sparkMeshGroup.visible = sparkOn;
    if (sparkOn) sparkMeshGroup.children.forEach(g => { g.rotation.x += 0.8; g.rotation.z += 0.6; });
    sparkLight.intensity = sparkOn ? 5.2 : 0.0;

    const lightOffSurge = (t >= 6.28 && t < 7.6) ? Math.sin(((t - 6.28) / 1.32) * Math.PI) * 0.85 : 0;
    const flameInt = (isLit && flatAmt < 0.2) ? (0.28 + 0.72 * n2 + lightOffSurge) : 0;
    flameGroup.visible = flameInt > 0.02 && expAmt < 0.7;
    if (flameGroup.visible) {
      flameGroup.children.forEach(ch => {
        ch.rotation.x += dt * 10.0 * ch.userData.dir * (0.4 + n2);
        ch.material.opacity = Math.min(0.88, (0.22 + 0.36 * flameInt) * (1 - expAmt / 0.7));
      });
    }
    combLight.intensity = flameInt * 2.1;
    baseMats.combustorLiner.emissiveIntensity = (thermAmt > 0.4 || blueAmt > 0.4) ? 0 : (0.05 + 0.42 * flameInt);
    baseMats.turbineHot.emissiveIntensity = (thermAmt < 0.4 && isLit && n2 > 0.82) ? ((n2 - 0.82) * 1.6) : 0;

    exhaustPlume.visible = isLit && n1 > 0.75 && flatAmt < 0.1 && expAmt < 0.2 && revAmt < 0.3;
    if (exhaustPlume.visible) exhaustPlume.material.opacity = (n1 - 0.75) * 0.72;

    // Streamlines (paused briefly during Blueprint scan so glowing cyan laser CT cross-section stands out razor-sharp!)
    flowLines.visible = isLit && flatAmt < 0.2 && expAmt < 0.45 && blueAmt < 0.5;
    if (flowLines.visible) {
      flowMat.opacity = 0.88 * (1 - expAmt / 0.45) * (1 - flatAmt / 0.2) * sstep(6.28, 7.1, t);
      const stepX = (0.7 + n1 * 4.4) * dt;
      const streak = 0.12 + n1 * 0.52;
      for (let i = 0; i < NL; i++) {
        const d = ld[i];
        const isBypass = d.u >= 0.26;
        if (isBypass && revAmt > 0.40 && (d.revT > 0 || d.x >= 1.15)) {
          if (d.revT === 0 && d.x > 2.3) { d.x = -5.2; d.revT = 0; }
          else {
            d.revT += dt * (2.1 + n1 * 2.8);
            if (d.revT > 1.55) { d.x = -5.2; d.u = detRand(); d.ph = detRand() * TAU; d.revT = 0; }
          }
        } else {
          d.revT = 0;
          const accel = d.x < -3.0 ? 0.9 : (d.x > 3.1 ? 1.55 : 1.15);
          d.x += stepX * d.v * accel;
          if (d.x > 9.2) { d.x = -5.2; d.u = detRand(); d.ph = detRand() * TAU; }
        }
        for (let v = 0; v < 2; v++) {
          let xx, rr, aa;
          if (d.revT > 0) {
            const rt = Math.max(0, d.revT - v * 0.16);
            const xExit = 0.72 + (d.u - 0.26) * 1.1;
            xx = xExit - rt * 2.15;
            rr = nacR(xExit) + 0.06 + rt * 2.25;
            aa = d.ph;
          } else {
            xx = d.x - v * streak * d.v;
            rr = flowRadius(xx, d.u);
            const swirl = (xx > -3.0 && !isBypass) ? (xx + 3.0) * 0.16 : (xx > -3.0 ? (xx + 3.0) * 0.03 : 0);
            aa = d.ph + swirl;
          }
          const j = i * 6 + v * 3;
          lp[j] = xx; lp[j + 1] = Math.cos(aa) * rr; lp[j + 2] = Math.sin(aa) * rr;
          flowColor(xx, d.u, d.revT > 0, cRGB);
          const tailFade = v === 1 ? 0.22 : 1.0;
          const bgMix = (isDarkStudio || blueAmt > 0.5) ? 0.08 : 0.88;
          lc[j]     = cRGB[0] * tailFade + (1 - tailFade) * bgMix;
          lc[j + 1] = cRGB[1] * tailFade + (1 - tailFade) * bgMix;
          lc[j + 2] = cRGB[2] * tailFade + (1 - tailFade) * bgMix;
        }
      }
      lg.attributes.position.needsUpdate = true;
      lg.attributes.color.needsUpdate = true;
    }

    // Render 3D + HDR Bloom
    post.render(scene, camera);

    // ========================================================================
    // 5. COMPOSITE 2D CINEMATIC LETTERBOX, ANAMORPHIC FLARES & KINETIC HUD!
    // ========================================================================
    ctx2d.clearRect(0, 0, W, H);
    ctx2d.drawImage(glCanvas, 0, 0, W, H);

    // Subtle Anamorphic Horizontal Lens Flare Streak on Major Cues (6.28s Light-Off, 10.2s Explode, 19.6s Snap, 26.2s TOGA)
    const flarePeaks = [
      [6.30, 0.55, '255,165,70'],
      [10.20, 0.42, '180,225,255'],
      [19.62, 0.52, '52,211,153'],
      [26.22, 0.48, '255,140,50']
    ];
    flarePeaks.forEach(fp => {
      const distT = Math.abs(t - fp[0]);
      if (distT < 0.45) {
        const a = Math.pow(1 - distT / 0.45, 2.2) * fp[1];
        const fg = ctx2d.createRadialGradient(W * 0.5, H * 0.5, 10, W * 0.5, H * 0.5, W * 0.65);
        fg.addColorStop(0, 'rgba(' + fp[2] + ',' + a + ')');
        fg.addColorStop(1, 'rgba(' + fp[2] + ',0)');
        ctx2d.fillStyle = fg;
        ctx2d.fillRect(0, H * 0.46, W, H * 0.08);
      }
    });

    // Sleek 2.20:1 Widescreen Cinema Letterbox Bars (top & bottom 58px)
    const BAR_H = 58;
    ctx2d.fillStyle = '#070b12';
    ctx2d.fillRect(0, 0, W, BAR_H);
    ctx2d.fillRect(0, H - BAR_H, W, BAR_H);

    // Top Cinema Telemetry Header inside Letterbox Bar
    ctx2d.fillStyle = '#10b981';
    ctx2d.fillRect(56, 20, 6, 18);
    ctx2d.font = '800 15px "Segoe UI",sans-serif';
    ctx2d.fillStyle = '#f8fafc';
    ctx2d.fillText('AEROLAB  ULTIMATE', 72, 34);
    ctx2d.font = '600 13px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx2d.fillStyle = '#94a3b8';
    ctx2d.fillText('CF-X1000 HIGH-BYPASS TURBOFAN · 1,889 SCULPTED PARTS DIGITAL TWIN', 256, 34);

    // Top-right Timecode & Frame Counter
    const tcSec = Math.floor(t), tcFr = frameIdx % 60;
    const tcStr = 'REC  00:' + String(tcSec).padStart(2, '0') + ':' + String(tcFr).padStart(2, '0') + '  [1080P 60FPS HDR]';
    ctx2d.font = '700 13px Consolas,monospace';
    ctx2d.fillStyle = '#38bdf8';
    ctx2d.fillText(tcStr, W - ctx2d.measureText(tcStr).width - 56, 34);

    // Bottom Cinema Live Telemetry Strip inside Bottom Letterbox Bar!
    const rawThrust = isLit ? (4 + 336 * Math.pow(n1, 2.15)) : 0;
    const dispThrust = revAmt > 0.5 ? (-rawThrust * 0.44) : rawThrust * (1 - revAmt * 1.44);
    const dispTIT = Math.round(25 + (isLit ? (1635 * Math.pow(n2, 1.65) + lightOffSurge * 220) : n2 * 110));
    const dispOPR = (1 + 40.5 * Math.pow(n2, 1.68)).toFixed(1);
    const metrics = [
      ['N1 FAN', (n1 * 100).toFixed(1) + '%  (' + Math.round(n1 * 3150) + ' RPM)', '#10b981'],
      ['N2 CORE', (n2 * 100).toFixed(1) + '%  (' + Math.round(n2 * 12600) + ' RPM)', '#38bdf8'],
      ['NET THRUST', (dispThrust >= 0 ? '' : '') + dispThrust.toFixed(0) + ' kN' + (revAmt > 0.5 ? ' [REV]' : ''), revAmt > 0.5 ? '#f59e0b' : '#f8fafc'],
      ['TURBINE TIT', dispTIT + ' °C', dispTIT > 1400 ? '#f97316' : '#f8fafc'],
      ['OPR', dispOPR + ' : 1', '#cbd5e1']
    ];
    let mx = 56;
    metrics.forEach(m => {
      ctx2d.font = '700 11px "Segoe UI",sans-serif';
      ctx2d.fillStyle = '#64748b';
      ctx2d.fillText(m[0], mx, H - 34);
      ctx2d.font = '800 15px Consolas,"Segoe UI",sans-serif';
      ctx2d.fillStyle = m[2];
      ctx2d.fillText(m[1], mx, H - 15);
      mx += 305;
    });

    // Progress Line along bottom bar top edge
    ctx2d.fillStyle = 'rgba(148,163,184,0.18)';
    ctx2d.fillRect(0, H - BAR_H, W, 2);
    ctx2d.fillStyle = '#10b981';
    ctx2d.fillRect(0, H - BAR_H, W * (t / TOTAL_SEC), 2);

    // Kinetic Act Lower-Third Title Card (smooth slide & fade in/out per Act!)
    const act = ACTS[cm.actIdx];
    const actAlpha = sstep(act.t0 + 0.15, act.t0 + 0.75, t) * sstep(act.t1 - 0.10, act.t1 - 0.65, t);
    if (actAlpha > 0.01 && t < 37.6) {
      const slideX = (1 - actAlpha) * -26;
      ctx2d.save();
      ctx2d.globalAlpha = actAlpha;
      ctx2d.translate(64 + slideX, H - BAR_H - 122);

      // Glassmorphic dark pill backdrop so text is 100% razor-legible on both light and dark scenes!
      ctx2d.fillStyle = 'rgba(10, 17, 28, 0.74)';
      ctx2d.beginPath();
      ctx2d.roundRect(0, 0, 740, 96, 12);
      ctx2d.fill();
      ctx2d.strokeStyle = 'rgba(56, 189, 248, 0.32)';
      ctx2d.lineWidth = 1.5;
      ctx2d.stroke();

      ctx2d.fillStyle = '#10b981';
      ctx2d.fillRect(0, 16, 4, 64);

      ctx2d.font = '800 12px "Segoe UI",sans-serif';
      ctx2d.fillStyle = '#34d399';
      ctx2d.fillText(act.kicker, 20, 26);

      ctx2d.font = '800 30px "Microsoft YaHei","Segoe UI",sans-serif';
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fillText(act.title, 20, 61);

      ctx2d.font = '600 14px "Microsoft YaHei","Segoe UI",sans-serif';
      ctx2d.fillStyle = '#cbd5e1';
      ctx2d.fillText(act.sub, 20, 84);
      ctx2d.restore();
    }

    // Grand Hero Finale Center Title Card (37.4s .. 40.0s) & Smooth Fade-in/out!
    if (t >= 37.4) {
      const endA = sstep(37.4, 38.2, t);
      ctx2d.save();
      ctx2d.globalAlpha = endA * 0.58;
      ctx2d.fillStyle = '#050911';
      ctx2d.fillRect(0, BAR_H, W, H - BAR_H * 2);
      ctx2d.globalAlpha = endA;
      ctx2d.textAlign = 'center';
      ctx2d.font = '900 54px "Segoe UI",sans-serif';
      ctx2d.fillStyle = '#f8fafc';
      ctx2d.fillText('A E R O L A B   U L T I M A T E', W * 0.5, H * 0.46);
      ctx2d.font = '700 22px "Microsoft YaHei","Segoe UI",sans-serif';
      ctx2d.fillStyle = '#34d399';
      ctx2d.fillText('CF-X1000 高涵道比涡扇发动机 · 全零件动态数字孪生实验室', W * 0.5, H * 0.53);
      ctx2d.font = '600 14px "Segoe UI",sans-serif';
      ctx2d.fillStyle = '#94a3b8';
      ctx2d.fillText('1,889 SCULPTED CAD PARTS  ·  CARBON-TITANIUM FAN  ·  ACTIVE REVERSER & VSV  ·  HDR PBR', W * 0.5, H * 0.58);
      ctx2d.restore();
    }

    // Smooth Opening Fade-from-Black & Closing Fade-to-Black
    const blackFade = Math.max(1 - sstep(0.0, 0.55, t), sstep(39.45, 39.98, t));
    if (blackFade > 0.005) {
      ctx2d.fillStyle = 'rgba(0,0,0,' + blackFade.toFixed(3) + ')';
      ctx2d.fillRect(0, 0, W, H);
    }
  }

  // ==========================================================================
  // 6. STREAM ALL 2,400 FRAMES TO NODE -> FFMPEG PIPE!
  // ==========================================================================
  async function runOfflineRender() {
    try {
      const BATCH = 10;
      for (let f = 0; f < TOTAL_FRAMES; f += BATCH) {
        const partsBuf = [];
        let totalLen = 0;
        for (let b = 0; b < BATCH && (f + b) < TOTAL_FRAMES; b++) {
          renderFrameAt(f + b);
          const blob = await new Promise(res => outCanvas.toBlob(res, 'image/jpeg', 0.95));
          const ab = new Uint8Array(await blob.arrayBuffer());
          const hdr = new Uint8Array(4);
          new DataView(hdr.buffer).setUint32(0, ab.byteLength, true);
          partsBuf.push(hdr, ab);
          totalLen += 4 + ab.byteLength;
        }
        const merged = new Uint8Array(totalLen);
        let off = 0;
        for (let k = 0; k < partsBuf.length; k++) {
          merged.set(partsBuf[k], off);
          off += partsBuf[k].byteLength;
        }
        await fetch('/batch?f=' + f, { method: 'POST', body: merged });
      }
      await fetch('/done', { method: 'POST' });
    } catch (err) {
      await fetch('/error?msg=' + encodeURIComponent(err && err.stack ? err.stack : String(err)), { method: 'POST' });
    }
  }

  window.addEventListener('load', () => {
    setTimeout(runOfflineRender, 120);
  });
})();
