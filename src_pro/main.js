// ============================================================================
// AEROLAB ULTIMATE · HDR PBR + Bloom Engine, Full Mechanical Kinematics
// (Working Thrust Reverser, Gull-Wing Maintenance Cowls, Active VSV Pitch,
// Epicyclic Bearings, Bevel-Gear RDS, Laser CT Section, Auto-Start & Surge!)
// ============================================================================
(function () {
  'use strict';
  THREE.ColorManagement.legacyMode = false;

  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const AX = new V3(1, 0, 0), AY = new V3(0, 1, 0), AZ = new V3(0, 0, 1);
  const TAU = Math.PI * 2;
  const qx = a => new Q().setFromAxisAngle(AX, a);
  const qy = a => new Q().setFromAxisAngle(AY, a);
  const qz = a => new Q().setFromAxisAngle(AZ, a);
  const $ = id => document.getElementById(id);

  const SHD = window.AeroShaders;
  const AUD = window.AeroAudio;
  const THERMO = window.AeroThermo;
  const LBM = window.AeroLBM;
  const CFDIMP = window.AeroCFDImport;
  const CAD = window.AeroCAD;
  const ASM = window.AeroAssembly;
  const { GROUPS, parts, trays, layoutBounds, coreR, nacR, hubR, coneR } = ASM;

  $('cntBadge').textContent = '精雕零件 ' + parts.length.toLocaleString();

  // ==========================================================================
  // 1. RENDERER, HDR BLOOM PIPELINE, STUDIO ENVIRONMENT & TEST STAND
  // ==========================================================================
  const cv = $('gl');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const renderer = new THREE.WebGLRenderer({
    canvas: cv,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const post = SHD.createPostPipeline(renderer, window.innerWidth * dpr, window.innerHeight * dpr);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.08, 260);
  scene.environment = CAD.createStudioEnvironment(renderer);

  const keyLight = new THREE.DirectionalLight(0xfffcf5, 1.08);
  keyLight.position.set(6, 11, 9);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xc7dcff, 0.48);
  fillLight.position.set(-9, 3, -7);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffe8cc, 0.44);
  rimLight.position.set(4, -6, -9);
  scene.add(rimLight);

  scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x334155, 0.38));

  const combLight = new THREE.PointLight(0xff6a1a, 1.6, 4.4, 1.8);
  combLight.position.set(2.52, 0.32, 0.32);
  scene.add(combLight);

  // High-Energy Igniter Spark PointLight + 3D Electric Arc Starbursts!
  const sparkLight = new THREE.PointLight(0x60c5ff, 0.0, 3.6, 2.0);
  sparkLight.position.set(2.22, 0.0, 0.68);
  scene.add(sparkLight);

  const sparkMeshGroup = new THREE.Group();
  [1.65, 4.95].forEach(ang => {
    const spMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const s1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), spMat);
    s1.scale.set(2.2, 0.35, 0.35);
    const s2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), spMat);
    s2.scale.set(0.35, 2.2, 0.35);
    const g = new THREE.Group();
    g.add(s1, s2);
    g.position.set(2.24, Math.cos(ang) * 0.68, Math.sin(ang) * 0.68);
    sparkMeshGroup.add(g);
  });
  sparkMeshGroup.visible = false;
  scene.add(sparkMeshGroup);

  // Studio Shadow + Calibrated Engine Test-Cell Rail Stand
  const shadowBlob = (function () {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(128, 128, 8, 128, 128, 126);
    g.addColorStop(0, 'rgba(12, 22, 38, 0.42)');
    g.addColorStop(0.52, 'rgba(12, 22, 38, 0.15)');
    g.addColorStop(1, 'rgba(12, 22, 38, 0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(1.8, -3.02, 0);
    m.scale.set(19.5, 6.6, 1);
    m.renderOrder = -2;
    scene.add(m);
    return m;
  })();

  const testStand = CAD.buildTestCellStandGroup();
  scene.add(testStand);

  // ==========================================================================
  // 2. ANISOTROPIC BRUSHED PBR MATERIALS + CARBON-TITANIUM BLADE + LASER HOOK
  // ==========================================================================
  const brushedNorm = SHD.makeBrushedMetalNormalMap();
  const carbonTex = SHD.makeCarbonTitaniumBladeTexture();
  const carbonRough = SHD.makeCarbonTitaniumRoughnessMap();
  const perfTex = CAD.makePerforatedBumpTexture(22, 12, '#c8d0dc', '#232a36');
  const linerTex = CAD.makePerforatedBumpTexture(28, 16, '#8f9eb2', '#1e2633');
  const cascadeTex = CAD.makeCascadeGridTexture();
  const spinnerTex = CAD.makeSpinnerTexture();

  const matDefs = {
    carbonBlade:    { metalness: 0.58, roughness: 1.0, map: carbonTex, roughnessMap: carbonRough, envMapIntensity: 1.30 },
    titanium:       { metalness: 0.88, roughness: 0.23, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.16, 0.16), envMapIntensity: 1.18 },
    chrome:         { metalness: 0.97, roughness: 0.09, envMapIntensity: 1.42 },
    steel:          { metalness: 0.85, roughness: 0.29, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.14, 0.14), envMapIntensity: 1.12 },
    superalloy:     { metalness: 0.88, roughness: 0.30, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.15, 0.15), envMapIntensity: 1.12 },
    combustor:      { metalness: 0.78, roughness: 0.34, envMapIntensity: 1.08 },
    combustorLiner: { metalness: 0.75, roughness: 0.38, map: perfTex, bumpMap: perfTex, bumpScale: 0.012, emissive: new THREE.Color(0xff4800), emissiveIntensity: 0.14 },
    turbineHot:     { metalness: 0.89, roughness: 0.27, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.14, 0.14), emissive: new THREE.Color(0xff3300), emissiveIntensity: 0.0, envMapIntensity: 1.15 },
    turbineWarm:    { metalness: 0.87, roughness: 0.30, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 1.12 },
    brassSteel:     { metalness: 0.92, roughness: 0.21, envMapIntensity: 1.24 },
    exhaust:        { metalness: 0.86, roughness: 0.31, normalMap: brushedNorm, normalScale: new THREE.Vector2(0.18, 0.18), envMapIntensity: 1.14 },
    nacelle:        { metalness: 0.22, roughness: 0.30, envMapIntensity: 1.08 },
    spinner:        { metalness: 0.32, roughness: 0.25, map: spinnerTex, envMapIntensity: 1.08 },
    acousticLiner:  { metalness: 0.55, roughness: 0.44, map: linerTex, bumpMap: linerTex, bumpScale: 0.015 },
    cascade:        { metalness: 0.65, roughness: 0.35, map: cascadeTex, bumpMap: cascadeTex, bumpScale: 0.02 },
    accessory:      { metalness: 0.48, roughness: 0.35, envMapIntensity: 1.08 }
  };

  const baseMats = {};
  const shellMats = {};
  Object.keys(matDefs).forEach(k => {
    const cfg = Object.assign({ color: 0xffffff, side: THREE.DoubleSide }, matDefs[k]);
    baseMats[k] = SHD.injectSectionAndBlueprintShader(new THREE.MeshStandardMaterial(cfg));
    shellMats[k] = SHD.injectSectionAndBlueprintShader(new THREE.MeshStandardMaterial(cfg));
  });

  const meshes = [];
  const batches = new Map();
  parts.forEach(p => {
    const key = p.geo.uuid + '|' + p.matKey + '|' + (p.outerShell ? 'S' : 'C');
    let arr = batches.get(key);
    if (!arr) { arr = []; batches.set(key, arr); }
    arr.push(p);
  });

  batches.forEach(list => {
    const p0 = list[0];
    const mat = p0.outerShell ? shellMats[p0.matKey] : baseMats[p0.matKey];
    const im = new THREE.InstancedMesh(p0.geo, mat, list.length);
    im.frustumCulled = false;
    im.userData.parts = list;
    list.forEach((p, i) => {
      p.mesh = im;
      p.inst = i;
      im.setColorAt(i, p.col);
    });
    scene.add(im);
    meshes.push(im);
  });

  // ==========================================================================
  // 3. VOLUMETRIC COMBUSTOR FLAME, EXHAUST HEAT CONE & BENTO SPECIMEN TRAYS
  // ==========================================================================
  const flameGroup = new THREE.Group();
  (function buildCombustorFlame() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const ctx = c.getContext('2d');
    const grd = ctx.createLinearGradient(0, 0, 256, 0);
    grd.addColorStop(0.0, 'rgba(56, 189, 248, 0.0)');
    grd.addColorStop(0.14, 'rgba(59, 130, 246, 0.85)');
    grd.addColorStop(0.36, 'rgba(255, 200, 75, 0.98)');
    grd.addColorStop(0.66, 'rgba(255, 95, 20, 0.78)');
    grd.addColorStop(1.0, 'rgba(239, 68, 68, 0.0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 256, 128);
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = 'rgba(0,0,0,' + (0.15 + Math.random() * 0.35) + ')';
      ctx.fillRect(0, Math.random() * 128, 256, 2 + Math.random() * 5);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;

    [0.61, 0.69].forEach((r, idx) => {
      const geo = new THREE.CylinderGeometry(r - 0.04, r, 0.94, 40, 1, true);
      geo.rotateZ(-Math.PI / 2);
      geo.translate(2.52, 0, 0);
      const mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0.45,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
      });
      const m = new THREE.Mesh(geo, mat);
      m.userData.dir = idx === 0 ? 1 : -1.35;
      flameGroup.add(m);
    });
    scene.add(flameGroup);
  })();

  // Subtle High-Power Exhaust Plume Thermal Cone (glows gently at TOGA!)
  const exhaustPlume = (function () {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0.0, 'rgba(255, 135, 45, 0.42)');
    g.addColorStop(0.28, 'rgba(96, 165, 250, 0.22)');
    g.addColorStop(0.65, 'rgba(255, 120, 40, 0.10)');
    g.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.CylinderGeometry(0.56, 0.73, 3.6, 36, 1, true);
    geo.rotateZ(-Math.PI / 2);
    geo.translate(9.0, 0, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    }));
    scene.add(m);
    return m;
  })();

  const trayGroup = new THREE.Group();
  const trayMats = [];
  (function buildBentoTrays() {
    trays.forEach(tr => {
      const cw = 640, ch = Math.max(220, Math.round(640 * (tr.h / tr.w)));
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#162030';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = 'rgba(148,163,184,0.11)';
      for (let y = 54; y < ch - 12; y += 22) {
        for (let x = 18; x < cw - 12; x += 22) ctx.fillRect(x, y, 2, 2);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(0, 0, cw, 42);
      ctx.fillStyle = tr.g.badge || '#10b981';
      ctx.fillRect(0, 0, 7, 42);
      ctx.font = 'bold 20px "Microsoft YaHei","Segoe UI",sans-serif';
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(tr.g.code + ' · ' + tr.g.name, 16, 28);
      ctx.font = 'bold 16px "Segoe UI",sans-serif';
      ctx.fillStyle = '#94a3b8';
      const cntTxt = tr.g.parts.length + ' PCS';
      ctx.fillText(cntTxt, cw - ctx.measureText(cntTxt).width - 16, 28);
      ctx.strokeStyle = 'rgba(148,163,184,0.36)';
      ctx.lineWidth = 3;
      ctx.strokeRect(1.5, 1.5, cw - 3, ch - 3);

      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false });
      trayMats.push(mat);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(tr.w, tr.h), mat);
      plane.position.set(tr.cx, tr.cy, -0.22);
      plane.renderOrder = -1;
      trayGroup.add(plane);
    });
    trayGroup.visible = false;
    scene.add(trayGroup);
  })();

  // ==========================================================================
  // 4. 3D STREAMLINES WITH THRUST-REVERSER FORWARD DEFLECTION & SURGE BACKFLOW!
  // ==========================================================================
  const NL = 1800;
  const lp = new Float32Array(NL * 6);
  const lc = new Float32Array(NL * 6);
  const ld = [];
  for (let i = 0; i < NL; i++) {
    ld.push({ x: -5.2 + Math.random() * 14.5, u: Math.random(), ph: Math.random() * TAU, v: 0.76 + Math.random() * 0.48, revT: 0 });
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
  const flowMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.84, depthWrite: false });
  const flowLines = new THREE.LineSegments(lg, flowMat);
  flowLines.frustumCulled = false;
  scene.add(flowLines);

  const sstep = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  function flowRadius(x, u) {
    const cf = 0.26;
    const hFn = xx => (xx > 6.15 ? Math.max(coneR(xx) + 0.03, 0.04) : hubR(xx));
    const inEngine = xx => (u < cf
      ? hFn(xx) + (coreR(xx) - hFn(xx)) * (u / cf) * 0.90 + 0.02
      : coreR(xx) + 0.06 + (nacR(xx) - coreR(xx) - 0.12) * ((u - cf) / (1 - cf)));
    if (x < -3.1) {
      const rFree = 2.02 * Math.sqrt(u) + 0.04;
      return rFree + (inEngine(-3.1) - rFree) * sstep((x + 5.2) / 2.1);
    }
    return inEngine(x);
  }
  function flowColor(x, u, isRevDeflected, out) {
    if (isRevDeflected) { out[0] = 0.98; out[1] = 0.65; out[2] = 0.12; return; }
    if (u >= 0.26) { out[0] = 0.16; out[1] = 0.65; out[2] = 0.98; return; }
    if (x < -2.5) { out[0] = 0.18; out[1] = 0.58; out[2] = 0.96; return; }
    if (x < 1.95) {
      const k = (x + 2.5) / 4.45;
      out[0] = 0.15 + 0.25 * k; out[1] = 0.52 + 0.24 * k; out[2] = 0.96; return;
    }
    if (x < 3.25) {
      const k = (x - 1.95) / 1.3;
      out[0] = 1.0; out[1] = 0.75 - 0.34 * k; out[2] = 0.16; return;
    }
    const k = Math.min(1, (x - 3.25) / 5.2);
    out[0] = 0.98 - 0.18 * k; out[1] = 0.36 - 0.12 * k; out[2] = 0.14 + 0.12 * k;
  }

  // ==========================================================================
  // 5. SIMULATION STATE, AUTO-START SEQUENCE & THERMAL COLORMAP
  // ==========================================================================
  const S = {
    mode: 'asm',          // 'asm' | 'exp' | 'flat'
    shell: 'cut',         // 'cut' | 'cowl' | 'xray' | 'full'
    vis: 'pbr',           // 'pbr' | 'therm' | 'blue'
    expAmt: 0,
    expTarget: 0,
    expDir: 'all',
    flatAmt: 0,
    flatTarget: 0,
    revOpen: false,       // Working Thrust Reverser state
    revAmt: 0,
    cowlOpenAmt: 0,       // Hinged Gull-Wing Maintenance Cowl Doors 0..1
    laserOn: false,
    laserMode: 1,
    laserVal: -1.2,
    standOn: true,
    bloomOn: true,
    dark: false,
    flow: true,
    labels: true,
    run: true,
    autoRot: false,
    solo: false,
    surge: false,         // Compressor Surge test mode
    startSeq: null,       // { t: 0..6.5 } when Auto-Start sequence is active
    thr: 0.55,
    n1: 0.48,
    n2: 0.56,
    altM: 0,              // Flight altitude (m, ISA standard atmosphere)
    Ma0: 0.0,             // Flight Mach number
    B: 8.6,               // Bypass ratio
    etaC: 0.89,           // Compressor isentropic efficiency
    sciOpen: false,
    sciDocked: false,
    sciPage: 'cfd',       // 'cfd' | 'aero' | 'fvm'
    fvmCase: 'diamonds',  // 'diamonds' | 'cascade'
    fvmField: 'mach',     // 'mach' | 'schlieren' | 'press'
    fvmMesh: true,
    insituCFD: false,     // 3D In-Situ Meridional LBM-CFD Cut-Plane Slice!
    insituField: 'speed',
    insituAlpha: 0.88,
    lbmField: 'speed',    // 'speed' | 'vorticity' | 'pressure'
    cfdColorBy: 'temperature',
    spin: { n1: 0, n2: 0, rds: 0 },
    selG: null,
    selS: null,
    selP: null,
    hov: null,
    shellAlpha: 1.0
  };

  const cam = {
    yaw: 0.62, pitch: 0.24, dist: 19.4, tx: 2.45, ty: 0.05, tz: 0,
    yawG: 0.62, pitchG: 0.24, distG: 19.4, txG: 2.45, tyG: 0.05, tzG: 0
  };
  const setCam = g => Object.assign(cam, g);

  function computeFlatCameraDist() {
    const usableFracW = Math.max(0.45, (window.innerWidth - 610) / window.innerWidth);
    const usableFracH = Math.max(0.55, (window.innerHeight - 160) / window.innerHeight);
    const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360);
    const aspect = window.innerWidth / window.innerHeight;
    const dH = (layoutBounds.h * 0.54) / (tanHalfFov * usableFracH);
    const dW = (layoutBounds.w * 0.54) / (tanHalfFov * aspect * usableFracW);
    return Math.max(dH, dW) + 0.6;
  }

  const THERM_STOPS = [
    [0.00, [0.11, 0.30, 0.85]],
    [0.18, [0.02, 0.71, 0.83]],
    [0.36, [0.13, 0.77, 0.37]],
    [0.56, [0.92, 0.70, 0.05]],
    [0.78, [0.98, 0.38, 0.08]],
    [1.00, [1.00, 0.92, 0.78]]
  ];
  let lastCycle = THERMO.solveCycle({ altM: 0, Ma0: 0, thr: 0.55, B: 8.6, etaC: 0.89, running: true });

  function evalPartTempC(p) {
    const st = lastCycle.stations;
    const T0 = st[0].Tt - 273.15;
    if (p.bypassZone) return Math.round((st[2].Tt - 273.15));
    const x = p.stationX;
    let Tk;
    if (x < -2.4) Tk = st[1].Tt;
    else if (x < -0.6) { const u = (x + 2.4) / 1.8; Tk = st[1].Tt + (st[3].Tt - st[1].Tt) * u; }
    else if (x < 1.9)  { const u = (x + 0.6) / 2.5; Tk = st[3].Tt + (st[4].Tt - st[3].Tt) * u; }
    else if (x < 3.15) { const u = (x - 1.9) / 1.25; Tk = st[4].Tt + (st[5].Tt - st[4].Tt) * Math.pow(u, 0.72); }
    else if (x < 4.15) { const u = (x - 3.15) / 1.0; Tk = st[5].Tt + (st[6].Tt - st[5].Tt) * u; }
    else if (x < 6.15) { const u = (x - 4.15) / 2.0; Tk = st[6].Tt + (st[7].Tt - st[6].Tt) * u; }
    else Tk = st[8].Tt;
    // Hot-section parts are film/impingement cooled with HPC exit air (St.3), so the metal runs well below
    // the gas: T_metal = T_gas − φ·(T_gas − T_cool). φ ≈ 0.55 for liner/HPT, tapering to 0 through the LPT.
    let phi = 0;
    if (x >= 1.9 && x < 4.15) phi = 0.55;
    else if (x >= 4.15 && x < 5.2) phi = 0.55 * (1 - (x - 4.15) / 1.05);
    if (phi > 0) Tk = Tk - phi * Math.max(0, Tk - st[4].Tt);
    return Math.round(Math.max(T0, Tk - 273.15));
  }

  const tmpC = new THREE.Color(), ACC_COL = new THREE.Color(0xff6b00), GHOST_COL = new THREE.Color(0xcbd5e1);
  function setThermalColor(tempC, outCol) {
    const t = Math.max(0, Math.min(1, (tempC + 20) / 1700));
    for (let i = 1; i < THERM_STOPS.length; i++) {
      if (t <= THERM_STOPS[i][0]) {
        const a = THERM_STOPS[i - 1], b = THERM_STOPS[i];
        const u = (t - a[0]) / (b[0] - a[0]);
        outCol.setRGB(a[1][0] + (b[1][0] - a[1][0]) * u, a[1][1] + (b[1][1] - a[1][1]) * u, a[1][2] + (b[1][2] - a[1][2]) * u);
        return outCol;
      }
    }
    return outCol.setRGB(1, 0.92, 0.78);
  }

  function isPartInSelection(p) {
    if (S.selP) return p === S.selP;
    if (S.selS) return p.sub === S.selS;
    if (S.selG) return p.g === S.selG;
    return true;
  }

  function repaintColors() {
    const hasSel = !!(S.selG || S.selS || S.selP);
    const isTherm = S.vis === 'therm';
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (isTherm) setThermalColor(evalPartTempC(p), tmpC);
      else tmpC.copy(p.col);

      if (hasSel && !S.solo) {
        if (!isPartInSelection(p)) tmpC.lerp(GHOST_COL, 0.72);
        else if (S.selP && p === S.selP) tmpC.lerp(ACC_COL, 0.78);
      }
      if (S.hov && p === S.hov) tmpC.lerp(ACC_COL, 0.45);
      p.mesh.setColorAt(p.inst, tmpC);
    }
    meshes.forEach(m => { if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }

  // ==========================================================================
  // 6. UI CONTROLS, TABS, TREE EXPLORER, AUTO-START & LAB EXPERIMENTS
  // ==========================================================================
  document.querySelectorAll('.rtabs button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('.rtabs button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      const isPart = b.dataset.tab === 'part';
      $('tabPart').style.display = isPart ? 'block' : 'none';
      $('tabLab').style.display = isPart ? 'none' : 'block';
    };
  });

  const listEl = $('list');
  function buildTree(filterStr) {
    const q = (filterStr || '').trim().toLowerCase();
    listEl.innerHTML = '';
    GROUPS.forEach(g => {
      const matchG = !q || g.name.toLowerCase().includes(q) || g.en.toLowerCase().includes(q);
      const matchedSubs = g.subs.filter(s => matchG || s.name.toLowerCase().includes(q) || s.parts.some(pt => pt.name.toLowerCase().includes(q)));
      if (q && matchedSubs.length === 0) return;

      const wrap = document.createElement('div');
      wrap.className = 'g' + (S.selG === g ? ' on' : '') + ((S.selG === g || !!q) ? ' open' : '') + (!g.visible ? ' hid' : '');

      const hd = document.createElement('div');
      hd.className = 'gh';
      hd.innerHTML =
        '<i class="dot" style="background:' + g.badge + '"></i>' +
        '<span class="gn">' + g.name + '</span>' +
        '<span class="cnt">' + g.parts.length + '</span>' +
        '<button class="eye" title="显示/隐藏此模块">' + (g.visible ? '👁' : '🚫') + '</button>';

      hd.querySelector('.eye').onclick = ev => {
        ev.stopPropagation();
        g.visible = !g.visible;
        buildTree($('searchInp').value);
      };
      hd.onclick = () => {
        if (S.selG === g && !S.selS && !S.selP) selectTarget(null, null, null);
        else selectTarget(g, null, null);
      };

      const subsDiv = document.createElement('div');
      subsDiv.className = 'subs';
      matchedSubs.forEach(s => {
        const sEl = document.createElement('div');
        sEl.className = 's' + (S.selS === s ? ' on' : '');
        sEl.innerHTML = '<span>' + s.name + '</span><em>' + s.parts.length + '</em>';
        sEl.onclick = ev => {
          ev.stopPropagation();
          if (S.selS === s && !S.selP) selectTarget(g, null, null);
          else selectTarget(g, s, s.parts.length === 1 ? s.parts[0] : null);
        };
        subsDiv.appendChild(sEl);
      });

      wrap.appendChild(hd);
      wrap.appendChild(subsDiv);
      listEl.appendChild(wrap);
    });
  }

  $('searchInp').oninput = e => {
    const v = e.target.value;
    $('searchClr').style.display = v ? 'block' : 'none';
    buildTree(v);
  };
  $('searchClr').onclick = () => {
    $('searchInp').value = '';
    $('searchClr').style.display = 'none';
    buildTree('');
  };
  $('lkShowAll').onclick = () => {
    GROUPS.forEach(g => { g.visible = true; });
    S.solo = false;
    updateBanner();
    syncModeUI();
    buildTree($('searchInp').value);
  };
  $('lkCollapse').onclick = () => selectTarget(null, null, null);

  function updateInspector() {
    const g = S.selG, s = S.selS, p = S.selP;
    $('bSolo').classList.toggle('on', S.solo);
    if (!g) {
      $('infoCode').textContent = 'SYSTEM OVERVIEW';
      $('infoTitle').textContent = 'CF-X1000 高涵道比涡扇发动机';
      $('infoSub').textContent = '碳纤钛包边风扇 · 全可动反推/开舱/VSV · ' + parts.length.toLocaleString() + ' 件精雕零件';
      $('kvMat').textContent = '3D编织碳纤 / Ti-6Al-4V / CMSX-4单晶';
      $('kvTemp').textContent = '环境 ~ ' + Math.round(160 + 1480 * Math.pow(S.n2, 1.7)) + ' ℃';
      $('kvSpin').textContent = 'N1 / N2 反向双转子 + 行星轴承 + RDS锥齿轮';
      $('kvStat').textContent = '10 大模组 · 涵道比 8.6 : 1';
      $('infoDesc').textContent = '点击任意零件查看专属工程档案，或切换至“动态机构与试车实验”体验可动反推力展开、鸥翼机务开舱、冷机点火电弧序列、激光 CT 扫描与压气机喘振实验。';
      $('infoBullets').innerHTML =
        '<li>碳纤编织风扇叶片镶嵌镜面钛合金前缘护套与燕尾榫根</li>' +
        '<li>可动平移反推外罩 + 12 块翻转阻流门 + 实时折返制动流场</li>' +
        '<li>中央 90° 锥齿轮副驱动径向传动轴，5 组主轴承真实差速公转自转</li>';
      return;
    }
    const samplePart = p || (s ? s.parts[0] : g.parts[0]);
    $('infoCode').textContent = g.code + ' · ' + g.en;
    $('infoTitle').textContent = p ? p.name : (s ? s.name : g.name);
    $('infoSub').textContent = p ? (g.name + ' › ' + p.sub.name) : (s ? (g.name + ' · 子组件 (' + s.parts.length + ' 件)') : ('模块总成 · 共 ' + g.parts.length + ' 件精雕零件'));
    $('kvMat').textContent = g.mat;
    $('kvTemp').textContent = evalPartTempC(samplePart) + ' ℃ (实时估算)';
    const spinMode = samplePart.spin;
    $('kvSpin').textContent = samplePart.kin === 'rdsSpin'
      ? '随径向传动轴高速自转 (' + Math.round(S.n2 * 15120) + ' RPM)'
      : spinMode === 'n1'
        ? '随低压转子 N1 (' + Math.round(S.n1 * 3150) + ' RPM)'
        : spinMode === 'n2'
          ? '随高压转子 N2 反向旋转 (' + Math.round(S.n2 * 12600) + ' RPM)'
          : (samplePart.kin === 'revSleeve' || samplePart.kin === 'blockerDoor')
            ? '液压反推力作动机构'
            : '静子 / 承力固定结构';
    $('kvStat').textContent = g.stage;
    $('infoDesc').textContent = g.desc;
    $('infoBullets').innerHTML = g.bullets.map(b => '<li>' + b + '</li>').join('');
  }

  function selectTarget(g, s, p) {
    S.selG = g; S.selS = s; S.selP = p;
    if (!g && S.solo) S.solo = false;
    buildTree($('searchInp').value);
    repaintColors();
    updateInspector();
    updateBanner();
    syncModeUI();
  }

  const _wPos = new V3(), _wScale = new V3(), _mat4 = new THREE.Matrix4(), _box = new THREE.Box3(), _pt = new V3();
  function focusSelection(tight) {
    const targetParts = S.selP ? [S.selP] : S.selS ? S.selS.parts : S.selG ? S.selG.parts : null;
    if (!targetParts || targetParts.length === 0) { syncModeUI(); return; }
    _box.makeEmpty();
    targetParts.forEach(p => {
      p.mesh.getMatrixAt(p.inst, _mat4);
      if (!p.geo.boundingBox) p.geo.computeBoundingBox();
      const bb = p.geo.boundingBox;
      const c = bb.getCenter(_pt).applyMatrix4(_mat4);
      const rad = bb.getSize(_wScale).length() * 0.5 * (S.flatTarget > 0.5 ? p.flatS : 1);
      _box.expandByPoint(_wPos.copy(c).addScalar(rad));
      _box.expandByPoint(_wPos.copy(c).addScalar(-rad));
    });
    const center = _box.getCenter(new V3());
    const radius = Math.max(0.22, _box.getSize(new V3()).length() * 0.5);
    setCam({ txG: center.x, tyG: center.y, tzG: center.z, distG: Math.max(1.1, radius * (tight ? 2.3 : 3.0)) });
    if (S.flatTarget > 0.5) { cam.yawG = 0; cam.pitchG = 0.05; }
  }

  $('bFocus').onclick = () => focusSelection(true);
  $('bSolo').onclick = () => {
    if (!S.selG && !S.selS && !S.selP) {
      // Default to Carbon-Titanium Fan Blade #01 so user immediately marvels at woven carbon + Ti dovetail!
      selectTarget(GROUPS[0], GROUPS[0].subs[2], GROUPS[0].subs[2].parts[0]);
    }
    S.solo = !S.solo;
    repaintColors();
    updateInspector();
    updateBanner();
    syncModeUI();
    if (S.solo) setTimeout(() => focusSelection(true), 40);
    else setPrimaryMode(S.mode);
  };

  $('bExportSTL').onclick = () => {
    const targetParts = S.selP ? [S.selP] : S.selS ? S.selS.parts : S.selG ? S.selG.parts : parts.filter(p => p.g.visible && !p.cutaway && p.kin !== 'cowlStrut');
    const label = S.selP ? S.selP.name : S.selS ? S.selS.name : S.selG ? S.selG.code + '_' + S.selG.en : 'CFX1000_Cutaway_Assembly';
    const nTri = CFDIMP.exportBinarySTL(targetParts, label);
    const btn = $('bExportSTL');
    btn.textContent = '✓ 已导出 (' + (nTri >= 1000 ? (nTri / 1000).toFixed(1) + 'k' : nTri) + '面)';
    btn.classList.add('on');
    setTimeout(() => { btn.textContent = '📦 导出STL'; btn.classList.remove('on'); }, 2200);
  };

  $('bExportJSON').onclick = () => {
    const targetParts = S.selP ? [S.selP] : S.selS ? S.selS.parts : S.selG ? S.selG.parts : parts;
    const label = S.selP ? S.selP.name : S.selS ? S.selS.name : S.selG ? S.selG.code + '_' + S.selG.en : 'CFX1000_Full_1889Parts_BOM';
    const cnt = CFDIMP.exportCADAndBOMJSON(targetParts, GROUPS, label, evalPartTempC);
    const btn = $('bExportJSON');
    btn.textContent = '✓ JSON (' + cnt + '件)';
    btn.classList.add('on');
    setTimeout(() => { btn.textContent = '📄 导出JSON'; btn.classList.remove('on'); }, 2200);
  };

  function updateBanner() {
    const b = $('banner');
    if (S.startSeq) {
      b.style.display = 'flex';
      $('bannerBtn').textContent = '跳过起动';
      return;
    }
    $('bannerBtn').textContent = '退出并恢复';
    if (S.surge) {
      $('bannerTxt').textContent = '⚠️ 压气机喘振演示进行中（预设扰动）：HPC 高压气流周期性倒流 · 燃烧室回火脉动与转速震荡';
      b.style.display = 'flex';
    } else if (S.solo) {
      const label = S.selP ? S.selP.name : S.selS ? S.selS.name : S.selG ? S.selG.name : '';
      $('bannerTxt').textContent = '孤立微距检视模式：' + label + ' · 拖动鼠标 360° 细看零件几何与材质工艺';
      b.style.display = 'flex';
    } else if (S.mode === 'flat') {
      $('bannerTxt').textContent = '全部 ' + parts.length.toLocaleString() + ' 个精雕零件已按 10 大模组陈列于工程标本托盘 · 滚轮缩放或双击零件微距查看';
      b.style.display = 'flex';
    } else {
      b.style.display = 'none';
    }
  }

  $('bannerBtn').onclick = () => {
    if (S.startSeq) { S.startSeq = null; S.run = true; setThrottle(22); }
    else if (S.surge) { S.surge = false; $('bSurgeLab').classList.remove('danger-on'); }
    else if (S.solo) { S.solo = false; repaintColors(); updateInspector(); setPrimaryMode(S.mode); }
    else { setPrimaryMode('asm'); }
    updateBanner();
    syncModeUI();
  };

  function setPrimaryMode(m) {
    S.mode = m;
    S.solo = false;
    if (m === 'asm') {
      S.expTarget = 0; S.flatTarget = 0;
      $('expSlider').value = 0; $('expPct').textContent = '0%';
      setCam({ yawG: 0.62, pitchG: 0.24, distG: 19.4, txG: 2.45, tyG: 0.05, tzG: 0 });
    } else if (m === 'exp') {
      S.expTarget = 1.0; S.flatTarget = 0;
      $('expSlider').value = 100; $('expPct').textContent = '100%';
      setCam({ yawG: 0.58, pitchG: 0.22, distG: 28.4, txG: 2.8, tyG: 0.0, tzG: 0 });
    } else if (m === 'flat') {
      S.flatTarget = 1.0; S.expTarget = 0;
      S.laserOn = false;
      SHD.sectionUniforms.uSecActive.value = 0;
      $('bLaser').classList.remove('on');
      $('expSlider').value = 0; $('expPct').textContent = '0%';
      setCam({ yawG: 0, pitchG: 0, distG: computeFlatCameraDist(), txG: 1.15, tyG: -0.22, tzG: 0 });
    }
    syncModeUI();
    updateBanner();
  }

  function syncModeUI() {
    document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
    document.querySelectorAll('#shellSeg button').forEach(b => b.classList.toggle('on', b.dataset.shell === S.shell));
    document.querySelectorAll('#visSeg button').forEach(b => b.classList.toggle('on', b.dataset.vis === S.vis));
    $('bCowlLab').classList.toggle('on', S.shell === 'cowl');
    $('bRev').classList.toggle('warn-on', S.revOpen);
    $('bRevLab').classList.toggle('warn-on', S.revOpen);
    $('bRevLab').textContent = S.revOpen ? '收起反推力 (REV)' : '开启反推力 (REV)';

    const hideTopFloat = S.mode === 'flat' || S.solo || S.surge || !!S.startSeq;
    $('topFloatBar').style.display = hideTopFloat ? 'none' : 'flex';
    $('laserBar').style.display = (S.laserOn && S.mode !== 'flat') ? 'flex' : 'none';
    $('thermalLegend').style.display = S.vis === 'therm' ? 'flex' : 'none';

    const shellNames = { cut: '半剖立体视口', cowl: '鸥翼双侧机务开舱', xray: 'X光透视视口', full: '完整气动短舱' };
    $('subStatus').textContent = 'CF-X1000 HIGH-BYPASS TURBOFAN · ' + (S.mode === 'flat' ? '10 模组标本平铺矩阵' : shellNames[S.shell]) + (S.revOpen ? ' · 反推已展开' : '');
  }

  document.querySelectorAll('#modeSeg button').forEach(b => { b.onclick = () => setPrimaryMode(b.dataset.mode); });
  document.querySelectorAll('#shellSeg button').forEach(b => {
    b.onclick = () => {
      S.shell = b.dataset.shell;
      if (S.shell === 'cowl' && S.mode === 'asm') {
        setCam({ yawG: -1.12, pitchG: 0.26, distG: 17.5, txG: 0.6, tyG: 0.38, tzG: 0 });
      }
      syncModeUI();
    };
  });
  document.querySelectorAll('#visSeg button').forEach(b => {
    b.onclick = () => {
      S.vis = b.dataset.vis;
      SHD.sectionUniforms.uBlueprint.value = S.vis === 'blue' ? 1.0 : 0.0;
      post.compUniforms.uBgMode.value = S.vis === 'blue' ? 2.0 : (S.dark ? 1.0 : 0.0);
      repaintColors();
      syncModeUI();
    };
  });

  // Working Thrust Reverser Toggle!
  function toggleReverser() {
    S.revOpen = !S.revOpen;
    if (S.revOpen) {
      if (S.mode === 'flat') setPrimaryMode('asm');
      if (S.thr < 0.65) setThrottle(78);
    }
    syncModeUI();
  }
  $('bRev').onclick = toggleReverser;
  $('bRevLab').onclick = toggleReverser;

  $('bCowlLab').onclick = () => {
    S.shell = S.shell === 'cowl' ? 'cut' : 'cowl';
    if (S.shell === 'cowl') setCam({ yawG: -1.12, pitchG: 0.26, distG: 17.5, txG: 0.6, tyG: 0.38, tzG: 0 });
    syncModeUI();
  };

  // Cold-Engine Auto-Start Ignition Sequence!
  function triggerAutoStartSequence() {
    if (S.mode === 'flat') setPrimaryMode('asm');
    if (S.shell === 'full') S.shell = 'cut';
    S.revOpen = false;
    S.surge = false;
    $('bSurgeLab').classList.remove('danger-on');
    S.n1 = 0.0;
    S.n2 = 0.0;
    S.run = true;
    S.startSeq = { t: 0, sparked: 0, lit: false };
    setCam({ yawG: 0.48, pitchG: 0.22, distG: 13.5, txG: 1.95, tyG: 0.05, tzG: 0 });
    syncModeUI();
    syncDockUI();
    updateBanner();
  }
  $('bAutoStart').onclick = triggerAutoStartSequence;
  $('bAutoStartLab').onclick = triggerAutoStartSequence;

  // Compressor Surge Experiment!
  $('bSurgeLab').onclick = () => {
    S.surge = !S.surge;
    $('bSurgeLab').classList.toggle('danger-on', S.surge);
    if (S.surge) {
      S.run = true;
      if (S.thr < 0.7) setThrottle(85);
      if (S.shell === 'full') S.shell = 'cut';
    }
    updateBanner();
    syncModeUI();
  };

  // Laser CT Cross-Section Plane!
  function updateLaserUniforms() {
    if (!S.laserOn || S.mode === 'flat') {
      SHD.sectionUniforms.uSecActive.value = 0.0;
      return;
    }
    SHD.sectionUniforms.uSecActive.value = S.laserMode;
    if (S.laserMode === 1) {
      SHD.sectionUniforms.uSecX.value = S.laserVal;
      $('laserVal').textContent = (S.laserVal >= 0 ? '+' : '') + S.laserVal.toFixed(2) + 'm';
    } else {
      const ang = ((S.laserVal + 4.2) / 12.4) * 5.6 + 0.3;
      SHD.sectionUniforms.uSecAngle.value = ang;
      $('laserVal').textContent = Math.round((ang * 180) / Math.PI) + '°';
    }
  }
  $('bLaser').onclick = () => {
    S.laserOn = !S.laserOn;
    $('bLaser').classList.toggle('on', S.laserOn);
    if (S.laserOn && S.mode === 'flat') setPrimaryMode('asm');
    updateLaserUniforms();
    syncModeUI();
  };
  $('laserSlider').oninput = e => {
    S.laserVal = Number(e.target.value) / 100;
    updateLaserUniforms();
  };
  $('laserType').onchange = e => {
    S.laserMode = Number(e.target.value);
    updateLaserUniforms();
  };

  $('bStand').onclick = () => {
    S.standOn = !S.standOn;
    $('bStand').classList.toggle('on', S.standOn);
  };
  $('bBloom').onclick = () => {
    S.bloomOn = !S.bloomOn;
    $('bBloom').classList.toggle('on', S.bloomOn);
    post.compUniforms.uBloomStrength.value = S.bloomOn ? 0.44 : 0.0;
  };

  $('bReset').onclick = () => {
    GROUPS.forEach(g => { g.visible = true; });
    S.solo = false;
    S.revOpen = false;
    S.surge = false;
    S.startSeq = null;
    S.laserOn = false;
    S.shell = 'cut';
    S.vis = 'pbr';
    SHD.sectionUniforms.uSecActive.value = 0;
    SHD.sectionUniforms.uBlueprint.value = 0;
    post.compUniforms.uBgMode.value = S.dark ? 1.0 : 0.0;
    $('bLaser').classList.remove('on');
    $('bSurgeLab').classList.remove('danger-on');
    selectTarget(null, null, null);
    setPrimaryMode('asm');
  };

  $('expSlider').oninput = e => {
    const v = Number(e.target.value);
    $('expPct').textContent = v + '%';
    S.expTarget = v / 100;
    S.flatTarget = 0;
    S.mode = v > 5 ? 'exp' : 'asm';
    syncModeUI();
  };
  $('expMode').onchange = e => { S.expDir = e.target.value; };

  $('bTheme').onclick = () => {
    S.dark = !S.dark;
    document.body.classList.toggle('dark', S.dark);
    $('bTheme').classList.toggle('on', S.dark);
    $('bTheme').textContent = S.dark ? '浅色影棚' : '暗房';
    if (S.vis !== 'blue') post.compUniforms.uBgMode.value = S.dark ? 1.0 : 0.0;
  };

  // High-Resolution Clean Poster PNG Export!
  $('bShot').onclick = () => {
    post.render(scene, camera);
    const a = document.createElement('a');
    a.download = 'AEROLAB-CFX1000-' + Date.now() + '.png';
    a.href = cv.toDataURL('image/png');
    a.click();
  };

  // Camera Presets
  document.querySelectorAll('#camBar button').forEach(b => {
    b.onclick = () => {
      if (S.mode === 'flat') setPrimaryMode('asm');
      const k = b.dataset.cam;
      if (k === 'iso') setCam({ yawG: 0.62, pitchG: 0.24, distG: 19.4, txG: 2.45, tyG: 0.05, tzG: 0 });
      else if (k === 'front') setCam({ yawG: -1.34, pitchG: 0.09, distG: 11.2, txG: -1.8, tyG: 0, tzG: 0 });
      else if (k === 'side') setCam({ yawG: 0.0, pitchG: 0.06, distG: 18.2, txG: 2.3, tyG: 0.0, tzG: 0 });
      else if (k === 'comb') { S.shell = 'cut'; syncModeUI(); setCam({ yawG: 0.35, pitchG: 0.22, distG: 5.8, txG: 2.35, tyG: 0.12, tzG: 0 }); }
      else if (k === 'gear') {
        S.shell = 'xray';
        selectTarget(ASM.gById.shaft, null, null);
        syncModeUI();
        setCam({ yawG: 0.42, pitchG: 0.16, distG: 4.6, txG: -1.05, tyG: -0.18, tzG: 0 });
      }
      else if (k === 'rear') setCam({ yawG: 2.35, pitchG: 0.16, distG: 12.2, txG: 5.2, tyG: 0, tzG: 0 });
    };
  });

  function setThrottle(pct) {
    S.thr = pct / 100;
    $('thr').value = pct;
    $('thv').textContent = pct + '%';
    if (pct === 0) S.run = false;
    else if (!S.run) S.run = true;
    syncPresetUI();
    syncDockUI();
  }
  // Keep throttle preset highlight in step with the real throttle (slider, env buttons, surge, reverser, auto-start)
  function syncPresetUI() {
    const pct = Math.round(S.thr * 100);
    document.querySelectorAll('.preset-row button').forEach(x => x.classList.toggle('on', Number(x.dataset.thr) === pct));
  }
  $('thr').oninput = e => {
    S.startSeq = null;
    updateBanner();
    syncModeUI();
    setThrottle(Number(e.target.value));
  };
  document.querySelectorAll('.preset-row button').forEach(b => {
    b.onclick = () => {
      S.startSeq = null;
      updateBanner();
      syncModeUI();
      setThrottle(Number(b.dataset.thr));
    };
  });
  $('bRun').onclick = () => { S.startSeq = null; S.run = !S.run; updateBanner(); syncDockUI(); };
  $('bFlow').onclick = () => { S.flow = !S.flow; syncDockUI(); };
  $('bLab').onclick = () => { S.labels = !S.labels; syncDockUI(); };
  $('bRot').onclick = () => { S.autoRot = !S.autoRot; syncDockUI(); };
  $('bAudio').onclick = () => {
    const on = AUD.toggle();
    $('bAudio').classList.toggle('on', on);
    $('bAudio').textContent = on ? '🔊 声效开' : '🔊 声效';
  };

  // Keyboard Shortcuts
  window.addEventListener('keydown', e => {
    if (document.activeElement === $('searchInp')) return;
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); $('bRun').click(); }
    else if (k === 'r') toggleReverser();
    else if (k === 'm') $('bCowlLab').click();
    else if (k === 'f') focusSelection(true);
    else if (k === '1') setPrimaryMode('asm');
    else if (k === '2') setPrimaryMode('exp');
    else if (k === '3') setPrimaryMode('flat');
  });

  function syncDockUI() {
    $('bRun').classList.toggle('paused', !S.run);
    $('bRun').textContent = S.run ? '▶ 运行中' : '⏸ 已停机';
    $('bFlow').classList.toggle('on', S.flow);
    $('bLab').classList.toggle('on', S.labels);
    $('bRot').classList.toggle('on', S.autoRot);
  }

  const CALLOUTS = [
    { txt: '碳纤钛包边风扇 & 螺旋鼻锥', pos: new V3(-3.15, 2.25, 0), g: 'fan' },
    { txt: '三级低压增压级 (LPC)', pos: new V3(-1.40, 1.12, 0), g: 'lpc' },
    { txt: '高压压气机 & 动态 VSV 环', pos: new V3(0.45, 1.08, 0), g: 'hpc' },
    { txt: '环形燃烧室 & 隔热瓦', pos: new V3(2.45, 0.98, 0), g: 'comb' },
    { txt: '单晶气冷高压涡轮', pos: new V3(3.55, 0.92, 0), g: 'hpt' },
    { txt: '四级低压涡轮 (LPT)', pos: new V3(5.05, 1.12, 0), g: 'lpt' },
    { txt: '16瓣波瓣混合器 & 锯齿喷口', pos: new V3(6.85, 1.02, 0), g: 'noz' },
    { txt: '中央锥齿轮 & 附件齿轮箱', pos: new V3(-1.02, -1.46, 0), g: 'pipe' }
  ];
  const calloutEls = CALLOUTS.map(c => {
    const d = document.createElement('div');
    d.className = 'lb';
    d.innerHTML = '<span>' + c.txt + '</span>';
    $('labels').appendChild(d);
    return { el: d, pos: c.pos, gid: c.g };
  });

  // ==========================================================================
  // 7. POINTER INTERACTION & LASER-AWARE RAYCAST PICKING
  // ==========================================================================
  const tipEl = $('tip');
  const raycaster = new THREE.Raycaster();
  const mouseNDC = new THREE.Vector2();
  let drag = null, lastHoverT = 0;

  function pickPart(ev) {
    mouseNDC.set((ev.clientX / window.innerWidth) * 2 - 1, -(ev.clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(mouseNDC, camera);
    const hits = raycaster.intersectObjects(meshes, false);
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const p = h.object.userData.parts[h.instanceId];
      if (!p || !p.g.visible) continue;
      if (S.solo && !isPartInSelection(p)) continue;
      if (S.shell === 'cut' && p.cutaway && S.flatAmt < 0.4 && S.cowlOpenAmt < 0.1) continue;
      if (p.kin === 'cowlStrut' && S.cowlOpenAmt < 0.1 && S.flatAmt < 0.4) continue;
      if (S.shellAlpha < 0.35 && p.outerShell && S.flatAmt < 0.4) continue;
      if (S.laserOn && S.mode !== 'flat') {
        if (S.laserMode === 1 && h.point.x < S.laserVal) continue;
      }
      return p;
    }
    return null;
  }

  cv.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, y: e.clientY, moved: false, btn: e.button };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      drag.x = e.clientX; drag.y = e.clientY;
      if (drag.moved) {
        if (drag.btn === 2 || e.shiftKey || (S.mode === 'flat' && drag.btn === 1)) {
          const panK = cam.dist * 0.0012;
          cam.txG -= dx * panK * Math.cos(cam.yaw);
          cam.tzG += dx * panK * Math.sin(cam.yaw);
          cam.tyG += dy * panK;
        } else {
          cam.yawG -= dx * 0.0058;
          cam.pitchG = Math.max(-1.46, Math.min(1.46, cam.pitchG + dy * 0.0058));
        }
      }
      return;
    }
    const now = performance.now();
    if (now - lastHoverT < 42) return;
    lastHoverT = now;
    const hit = pickPart(e);
    if (hit !== S.hov) { S.hov = hit; repaintColors(); }
    if (hit) {
      cv.style.cursor = 'pointer';
      tipEl.style.display = 'block';
      tipEl.style.left = Math.min(window.innerWidth - 230, e.clientX + 14) + 'px';
      tipEl.style.top = (e.clientY + 14) + 'px';
      tipEl.textContent = hit.name + '  [' + hit.g.name + ']';
    } else {
      cv.style.cursor = 'grab';
      tipEl.style.display = 'none';
    }
  });
  cv.addEventListener('pointerup', e => {
    if (drag && !drag.moved && drag.btn === 0) {
      const hit = pickPart(e);
      if (hit) selectTarget(hit.g, hit.sub, hit);
      else if (!S.solo) selectTarget(null, null, null);
    }
    drag = null;
  });
  cv.addEventListener('dblclick', e => {
    const hit = pickPart(e);
    if (hit) { selectTarget(hit.g, hit.sub, hit); focusSelection(true); }
  });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    cam.distG = Math.max(0.95, Math.min(72, cam.distG * (1 + Math.sign(e.deltaY) * 0.10)));
  }, { passive: false });

  window.addEventListener('resize', () => {
    const ndpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(ndpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight, ndpr);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    if (S.mode === 'flat' && !S.solo) cam.distG = computeFlatCameraDist();
    viewFitK = computeViewFitK();
  });

  // Ratio between the visible gap (screen minus left/right panels) at the 1536×864 reference layout and now.
  // > 1 means the engine would be clipped by the panels, so the camera backs off by that factor.
  function computeViewFitK() {
    const W = window.innerWidth, H = window.innerHeight;
    const lEl = $('left'), rEl = $('right');
    const lW = lEl && lEl.offsetParent ? lEl.getBoundingClientRect().right : 0;
    const rW = rEl && rEl.offsetParent ? W - rEl.getBoundingClientRect().left : 0;
    const usable = Math.max(0.25, (W - lW - rW) / W);
    const refUsable = (1536 - 274 - 320) / 1536;
    const k = ((1536 / 864) * refUsable) / ((W / H) * usable);
    panelEdgeL = lW;
    panelEdgeR = W - rW;
    return Math.max(1, Math.min(1.75, k));
  }
  let panelEdgeL = 274, panelEdgeR = window.innerWidth - 320;
  let viewFitK = computeViewFitK();

  // ==========================================================================
  // 8. SCIENTIFIC WORKBENCH: BRAYTON T-s, VELOCITY TRIANGLES, HPC SURGE MAP,
  //    2D/3D IN-SITU MOVING-BOUNDARY D2Q9 LBM CFD & FLUENT CSV IMPORTER
  // ==========================================================================
  const lbmSolver = LBM.createSolver(220, 100, ASM);
  const lbmCanvas = $('lbmCanvas');

  // Dedicated 1:1 Meridional Solver for 3D In-Situ Engine Cut-Plane Slice!
  const insituSolver = LBM.createSolver(240, 96, ASM);
  insituSolver.rebuildGeometry('meridional', 0);
  for (let w = 0; w < 140; w++) insituSolver.step();

  const insituCanvas = document.createElement('canvas');
  insituCanvas.width = 520; insituCanvas.height = 224;
  const insituTex = new THREE.CanvasTexture(insituCanvas);
  insituTex.encoding = THREE.sRGBEncoding;
  insituTex.minFilter = THREE.LinearFilter;
  const insituMat = new THREE.MeshBasicMaterial({
    map: insituTex, transparent: true, opacity: 0.88,
    side: THREE.DoubleSide, depthWrite: false
  });
  const insituSliceMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(LBM.X_MAX - LBM.X_MIN, LBM.R_MAX * 2),
    insituMat
  );
  insituSliceMesh.position.set((LBM.X_MIN + LBM.X_MAX) * 0.5, 0, 0);
  insituSliceMesh.visible = false;
  insituSliceMesh.renderOrder = 3;
  scene.add(insituSliceMesh);

  let cfdVectorMesh = null;
  let activeCFDDataset = null;

  // 3D In-Situ CFD Cut-Plane Controls
  $('bInsituCFD').onclick = () => {
    S.insituCFD = !S.insituCFD;
    $('bInsituCFD').classList.toggle('on', S.insituCFD);
    $('insituBar').style.display = S.insituCFD ? 'flex' : 'none';
    if (S.insituCFD) {
      if (S.mode === 'flat') setPrimaryMode('asm');
      if (S.shell === 'full') { S.shell = 'cut'; syncModeUI(); }
    }
  };
  document.querySelectorAll('#insituFldSeg button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#insituFldSeg button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      S.insituField = b.dataset.ifld;
    };
  });
  $('insituAlpha').oninput = e => {
    S.insituAlpha = Number(e.target.value) / 100;
    insituMat.opacity = S.insituAlpha;
  };

  // Render Turbomachinery Stage Velocity Triangles SVG (C1, W1, U & C2, W2, U)!
  function renderVelocityTriangleSVG(vsvDeg, surgeOsc) {
    const sk = $('vtStageSel').value;
    const vt = THERMO.solveStageVelocityTriangles(sk, S.n1, S.n2, vsvDeg, surgeOsc);
    $('vtU').textContent = vt.U.toFixed(0);
    $('vtWork').textContent = (vt.isTurbine ? '输出 ' : '耗功 ') + vt.eulerWorkKJ.toFixed(1);
    $('vtReact').textContent = vt.reaction.toFixed(2);
    $('vtAng1').textContent = vt.alpha1.toFixed(0) + '° / ' + vt.beta1.toFixed(0) + '°';
    $('vtAng2').textContent = vt.alpha2.toFixed(0) + '° / ' + vt.beta2.toFixed(0) + '°';
    $('vtDF').textContent = vt.diffFactor.toFixed(2) + (vt.diffFactor > 0.58 && !vt.isTurbine ? ' ⚠️失速' : '');

    // Scale vectors cleanly into 400x205 SVG (Left half: Inlet 1, Right half: Rotor Exit 2)
    const maxMag = Math.max(220, vt.U, vt.C1, vt.W1, vt.C2, vt.W2);
    const sc = 72 / maxMag;

    const drawTri = (ox, oy, label, Ca, Cu, Wu, U) => {
      // Origin at top-center (ox, oy); axial +Ca goes DOWN (+y), tangential +Cu/+U goes RIGHT (+x)
      const tipCx = ox + Cu * sc, tipCy = oy + Ca * sc;
      const baseWx = tipCx - Wu * sc, baseWy = tipCy - Ca * sc; // equals (ox + U*sc, oy) check: Cu - Wu = U -> tipCx - Wu*sc = ox + U*sc! Wait: C = W + U => tipC = origin + C; W starts at (origin + U*0)?
      // Vector addition: C = W + U -> Starting both C and U from (ox, oy)? If U goes from (ox, oy) to (ox + U*sc, oy), then W goes from (ox + U*sc, oy) to (ox + Cu*sc, oy + Ca*sc) because U + Wu = Cu!
      const uxEnd = ox + U * sc;
      return (
        '<text x="' + ox + '" y="20" fill="#94a3b8" font-size="10.5" font-weight="700" text-anchor="middle">' + label + '</text>' +
        // Axial reference dashed line
        '<line x1="' + ox + '" y1="' + oy + '" x2="' + ox + '" y2="' + (oy + Ca * sc + 12) + '" stroke="rgba(148,163,184,0.28)" stroke-dasharray="3,3"/>' +
        // Blade speed vector U (Gold, horizontal from ox,oy to uxEnd,oy)
        '<line x1="' + ox + '" y1="' + oy + '" x2="' + uxEnd.toFixed(1) + '" y2="' + oy + '" stroke="#eab308" stroke-width="2.4" marker-end="url(#arrU)"/>' +
        '<text x="' + ((ox + uxEnd) * 0.5).toFixed(1) + '" y="' + (oy - 5) + '" fill="#eab308" font-size="9.5" font-weight="700" text-anchor="middle">U=' + U.toFixed(0) + '</text>' +
        // Relative velocity W (Emerald, from uxEnd,oy to tipCx,tipCy)
        '<line x1="' + uxEnd.toFixed(1) + '" y1="' + oy + '" x2="' + tipCx.toFixed(1) + '" y2="' + tipCy.toFixed(1) + '" stroke="#10b981" stroke-width="2.4" marker-end="url(#arrW)"/>' +
        '<text x="' + ((uxEnd + tipCx) * 0.5 + 14).toFixed(1) + '" y="' + ((oy + tipCy) * 0.5 + 4).toFixed(1) + '" fill="#34d399" font-size="9.5" font-weight="700">W</text>' +
        // Absolute velocity C (Cyan-Blue, from ox,oy to tipCx,tipCy)
        '<line x1="' + ox + '" y1="' + oy + '" x2="' + tipCx.toFixed(1) + '" y2="' + tipCy.toFixed(1) + '" stroke="#38bdf8" stroke-width="2.6" marker-end="url(#arrC)"/>' +
        '<text x="' + ((ox + tipCx) * 0.5 - 14).toFixed(1) + '" y="' + ((oy + tipCy) * 0.5 + 4).toFixed(1) + '" fill="#38bdf8" font-size="9.5" font-weight="700">C</text>'
      );
    };

    $('vtSvg').innerHTML =
      '<defs>' +
      '<marker id="arrC" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#38bdf8"/></marker>' +
      '<marker id="arrW" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#10b981"/></marker>' +
      '<marker id="arrU" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#eab308"/></marker>' +
      '</defs>' +
      '<line x1="200" y1="12" x2="200" y2="188" stroke="rgba(148,163,184,0.16)"/>' +
      drawTri(82, 46, '转子进口速度三角形 (Stn.1)', vt.Ca, vt.Cu1, vt.Wu1, vt.U) +
      drawTri(276, 46, '转子出口速度三角形 (Stn.2)', vt.Ca, vt.Cu2, vt.Wu2, vt.U) +
      '<text x="200" y="196" fill="#94a3b8" font-size="9.5" text-anchor="middle">矢量关系: 绝对速度 C (蓝) = 相对速度 W (绿) + 牵连圆周速度 U (金)</text>';
  }

  // Render High-Pressure Compressor (HPC) Map with Constant-Speed Lines, Surge Line & Live Operating Point!
  function renderHPCMapSVG(cy) {
    const sm = cy.surgeMarginPct;
    const smEl = $('smBadge');
    if (sm < 5 || S.surge) {
      smEl.textContent = '⚠️ 越过喘振线 SM ' + sm.toFixed(1) + '%';
      smEl.style.background = 'rgba(239,68,68,.18)';
      smEl.style.color = '#ef4444';
    } else {
      smEl.textContent = '喘振裕度 SM ' + sm.toFixed(1) + '%';
      smEl.style.background = 'rgba(16,185,129,.15)';
      smEl.style.color = '#10b981';
    }

    const mapX = m => 44 + Math.max(0, Math.min(1.12, m)) * 285;
    const mapY = pr => 186 - Math.max(0, Math.min(24, pr - 1)) * 7.0;

    // Surge boundary curve & Steady Operating line
    const surgePts = [], opPts = [];
    for (let i = 0; i <= 20; i++) {
      const m = 0.12 + (i / 20) * 0.92;
      const prS = 1.6 + 21.8 * Math.pow(m, 1.32);
      const prO = 1.0 + 16.5 * Math.pow(m, 1.58);
      surgePts.push(mapX(m).toFixed(1) + ',' + mapY(prS).toFixed(1));
      opPts.push(mapX(m).toFixed(1) + ',' + mapY(prO).toFixed(1));
    }

    // Constant corrected-speed lines (60%, 75%, 88%, 100% N2c)
    const speedLines = [0.42, 0.62, 0.82, 1.0].map((mc, idx) => {
      const pts = [];
      const prTop = 1.5 + 21.2 * Math.pow(mc, 1.32);
      for (let j = 0; j <= 10; j++) {
        const u = j / 10;
        const m = mc * (0.86 + 0.20 * u);
        const pr = prTop * (1 - 0.36 * Math.pow(u, 2.3));
        pts.push(mapX(m).toFixed(1) + ',' + mapY(pr).toFixed(1));
      }
      const lblPct = [65, 78, 90, 100][idx];
      return '<polyline fill="none" stroke="rgba(148,163,184,0.34)" stroke-width="1.2" points="' + pts.join(' ') + '"/>' +
             '<text x="' + mapX(mc * 1.07).toFixed(1) + '" y="' + mapY(prTop * 0.65).toFixed(1) + '" fill="#64748b" font-size="8.5">' + lblPct + '%</text>';
    }).join('');

    const opX = mapX(cy.mDotHPC_corr).toFixed(1);
    const opY = mapY(cy.piHPC).toFixed(1);
    const ptCol = (sm < 5 || S.surge) ? '#ef4444' : '#34d399';

    $('hpcMapSvg').innerHTML =
      '<line x1="44" y1="186" x2="360" y2="186" stroke="rgba(148,163,184,.45)"/>' +
      '<line x1="44" y1="16" x2="44" y2="186" stroke="rgba(148,163,184,.45)"/>' +
      speedLines +
      // Efficiency islands (ellipses)
      '<ellipse cx="235" cy="108" rx="68" ry="26" transform="rotate(-24 235 108)" fill="none" stroke="rgba(56,189,248,0.22)" stroke-dasharray="3,2"/>' +
      '<ellipse cx="242" cy="105" rx="36" ry="13" transform="rotate(-24 242 105)" fill="none" stroke="rgba(56,189,248,0.38)"/>' +
      '<text x="242" y="108" fill="#38bdf8" font-size="8.5" text-anchor="middle">η=89%</text>' +
      // Surge Line (Red) & Steady Operating Line (Cyan)
      '<polyline fill="none" stroke="#ef4444" stroke-width="2.2" stroke-dasharray="5,3" points="' + surgePts.join(' ') + '"/>' +
      '<text x="155" y="54" fill="#ef4444" font-size="9.5" font-weight="700">喘振边界线 Surge Line</text>' +
      '<polyline fill="none" stroke="#0ea5e9" stroke-width="2.0" points="' + opPts.join(' ') + '"/>' +
      '<text x="285" y="138" fill="#38bdf8" font-size="9" font-weight="600">共同工作线</text>' +
      // Live Operating Point!
      '<circle cx="' + opX + '" cy="' + opY + '" r="8" fill="' + ptCol + '" opacity="0.28"/>' +
      '<circle cx="' + opX + '" cy="' + opY + '" r="4.5" fill="' + ptCol + '" stroke="#fff" stroke-width="1.5"/>' +
      '<text x="200" y="204" fill="#94a3b8" font-size="9.5" text-anchor="middle">折合流量 ṁ√θ/δ (Normalized) →</text>' +
      '<text x="15" y="102" fill="#94a3b8" font-size="9.5" text-anchor="middle" transform="rotate(-90 15 102)">HPC 压比 πc →</text>';
  }

  function renderSciCycleUI(cy, vsvDeg, surgeOsc) {
    // Use target envelope throttle when user drags altitude/Mach sliders so UI updates instantaneously!
    $('atmSummary').textContent = 'T₀=' + cy.atm.T0.toFixed(1) + 'K · P₀=' + (cy.atm.P0 / 1000).toFixed(1) + 'kPa · ρ₀=' + cy.atm.rho0.toFixed(2);
    $('kFs').textContent = cy.specificThrust.toFixed(0);
    $('kTsfc').textContent = cy.tsfc > 0 ? cy.tsfc.toFixed(1) : '—';
    $('kEth').textContent = (cy.etaTh * 100).toFixed(1) + '%';
    $('kEp').textContent = cy.V0 > 1 ? (cy.etaP * 100).toFixed(1) + '%' : '静态(V₀=0)';
    $('kCoreNoz').textContent = cy.coreNoz.choked ? '壅塞 Ma=1.00' : ('亚音 Ma=' + cy.coreNoz.Me.toFixed(2));
    $('kBypNoz').textContent  = cy.bypNoz.choked  ? '壅塞 Ma=1.00' : ('亚音 Ma=' + cy.bypNoz.Me.toFixed(2));

    const tb = $('stTbody');
    tb.innerHTML = cy.stations.map(s =>
      '<tr><td>St.' + s.id + '</td><td>' + s.name + '</td><td>' + s.Tt.toFixed(0) + '</td><td>' + (s.Pt / 1000).toFixed(1) + '</td><td>' + (s.Ma || 0).toFixed(2) + '</td></tr>'
    ).join('');

    const coreIdx = [0, 1, 3, 4, 5, 6, 7, 8];
    const maxS = Math.max(800, ...cy.stations.map(s => s.s + 120));
    const minS = Math.min(-40, ...cy.stations.map(s => s.s - 30));
    const mapX = s => 38 + ((s - minS) / Math.max(100, maxS - minS)) * 302;
    const mapY = T => 93 - ((Math.max(180, T) - 180) / 1950) * 80;

    $('tsCoreLine').setAttribute('points', coreIdx.map(i => mapX(cy.stations[i].s).toFixed(1) + ',' + mapY(cy.stations[i].Tt).toFixed(1)).join(' '));
    $('tsBypLine').setAttribute('points', [1, 2].map(i => mapX(cy.stations[i].s).toFixed(1) + ',' + mapY(cy.stations[i].Tt).toFixed(1)).join(' '));
    $('tsDots').innerHTML = [0, 2, 4, 5, 7, 8].map(i => {
      const st = cy.stations[i];
      const cx = mapX(st.s).toFixed(1), cyP = mapY(st.Tt).toFixed(1);
      const col = i === 2 ? '#0ea5e9' : (i === 5 ? '#ef4444' : '#f97316');
      return '<circle cx="' + cx + '" cy="' + cyP + '" r="3.2" fill="' + col + '"/><text x="' + (Number(cx) + 4) + '" y="' + (Number(cyP) - 3) + '" font-size="8.5" font-weight="700" fill="' + col + '">' + st.id + '</text>';
    }).join('');

    if (S.sciPage === 'aero') {
      renderVelocityTriangleSVG(vsvDeg || 0, surgeOsc || 0);
      renderHPCMapSVG(cy);
    } else if (S.sciPage === 'fvm') {
      renderFVMTab();
    }
  }

  // ==========================================================================
  // 8B. 2ND-ORDER COMPRESSIBLE EULER / RANS FVM SHOCK & MACH-DIAMOND VIEWER
  // ==========================================================================
  function decodeFVMB64(fieldObj) {
    if (fieldObj._arr) return fieldObj._arr;
    const bin = atob(fieldObj.b64);
    const n = bin.length >> 1;
    const out = new Float32Array(n);
    const span = fieldObj.max - fieldObj.min;
    for (let i = 0; i < n; i++) {
      const u16 = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
      out[i] = fieldObj.min + (u16 / 65535.0) * span;
    }
    fieldObj._arr = out;
    return out;
  }

  function fvmColorMap(mode, t, rgbOut) {
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    if (mode === 'schlieren') {
      // High-contrast Optical Schlieren (Obsidian -> Slate -> Crisp Silver-White -> Incandescent Shock Amber)
      if (t < 0.45) {
        const k = t / 0.45;
        rgbOut[0] = Math.round(14 + 96 * k);
        rgbOut[1] = Math.round(22 + 112 * k);
        rgbOut[2] = Math.round(38 + 132 * k);
      } else if (t < 0.80) {
        const k = (t - 0.45) / 0.35;
        rgbOut[0] = Math.round(110 + 135 * k);
        rgbOut[1] = Math.round(134 + 114 * k);
        rgbOut[2] = Math.round(170 + 78 * k);
      } else {
        const k = (t - 0.80) / 0.20;
        rgbOut[0] = 255;
        rgbOut[1] = Math.round(248 - 64 * k);
        rgbOut[2] = Math.round(248 - 175 * k);
      }
      return;
    }
    if (mode === 'press') {
      // Cool-Warm Compressible Pressure Ratio
      if (t < 0.35) {
        const k = t / 0.35;
        rgbOut[0] = Math.round(16 + 34 * k);
        rgbOut[1] = Math.round(52 + 138 * k);
        rgbOut[2] = Math.round(165 + 78 * k);
      } else if (t < 0.68) {
        const k = (t - 0.35) / 0.33;
        rgbOut[0] = Math.round(50 + 195 * k);
        rgbOut[1] = Math.round(190 + 42 * k);
        rgbOut[2] = Math.round(243 - 165 * k);
      } else {
        const k = (t - 0.68) / 0.32;
        rgbOut[0] = Math.round(245 + 10 * k);
        rgbOut[1] = Math.round(232 - 165 * k);
        rgbOut[2] = Math.round(78 - 58 * k);
      }
      return;
    }
    // Turbo / Jet Aerodynamic Mach Colormap
    if (t < 0.25) {
      const k = t / 0.25;
      rgbOut[0] = Math.round(18 + 18 * k);
      rgbOut[1] = Math.round(42 + 138 * k);
      rgbOut[2] = Math.round(138 + 108 * k);
    } else if (t < 0.52) {
      const k = (t - 0.25) / 0.27;
      rgbOut[0] = Math.round(36 + 82 * k);
      rgbOut[1] = Math.round(180 + 62 * k);
      rgbOut[2] = Math.round(246 - 132 * k);
    } else if (t < 0.78) {
      const k = (t - 0.52) / 0.26;
      rgbOut[0] = Math.round(118 + 132 * k);
      rgbOut[1] = Math.round(242 - 64 * k);
      rgbOut[2] = Math.round(114 - 88 * k);
    } else {
      const k = (t - 0.78) / 0.22;
      rgbOut[0] = 255;
      rgbOut[1] = Math.round(178 - 132 * k);
      rgbOut[2] = Math.round(26 + 65 * k);
    }
  }

  function renderFVMTab() {
    const FVM = window.AeroFVMData;
    if (!FVM) return;
    const ds = FVM[S.fvmCase];
    const fldObj = ds[S.fvmField];
    const arr = decodeFVMB64(fldObj);
    const nx = ds.nx, ny = ds.ny;

    $('fvmTitle').textContent = ds.title;
    const unitLbl = S.fvmField === 'mach' ? 'Ma ' : (S.fvmField === 'press' ? 'P/P∞ ' : '|∇ρ| ');
    $('fvmRangeBadge').textContent = unitLbl + fldObj.min.toFixed(2) + ' ~ ' + fldObj.max.toFixed(2);
    $('fvmMetaL').textContent = 'FVM Grid: ' + nx + '×' + ny + ' · MUSCL-VanAlbada + Roe-HLL + SSP-RK2';
    $('fvmMetaR').textContent = 'ParaView: ' + ds.vtk;
    $('fvmProfTitle').textContent = ds.profLabel;

    const cvFvm = $('fvmCanvas');
    const ctx = cvFvm.getContext('2d');
    const W = cvFvm.width, H = cvFvm.height;
    const img = ctx.createImageData(W, H);
    const px = img.data;
    const rgb = [0, 0, 0];
    const vmin = fldObj.min, span = Math.max(1e-6, fldObj.max - vmin);
    const isCasc = S.fvmCase === 'cascade';
    const yMinDom = isCasc ? -0.04 : ds.yRange[0];
    const yMaxDom = isCasc ? 0.90 : ds.yRange[1];

    for (let py = 0; py < H; py++) {
      const yPhys = yMaxDom - (py / (H - 1)) * (yMaxDom - yMinDom);
      for (let pxi = 0; pxi < W; pxi++) {
        const uNorm = pxi / (W - 1);
        const gx = uNorm * (nx - 1);
        const i0 = Math.min(nx - 2, Math.max(0, gx | 0));
        const tx = gx - i0;

        let gy;
        let inWall = false;
        if (isCasc) {
          const yb = ds.yBot[i0] * (1 - tx) + ds.yBot[i0 + 1] * tx;
          const yt = ds.yTop[i0] * (1 - tx) + ds.yTop[i0 + 1] * tx;
          if (yPhys < yb || yPhys > yt) {
            inWall = true;
          } else {
            const eta = (yPhys - yb) / Math.max(1e-5, yt - yb);
            gy = eta * (ny - 1);
          }
        } else {
          const eta = (yPhys - ds.yRange[0]) / (ds.yRange[1] - ds.yRange[0]);
          gy = eta * (ny - 1);
        }

        const off = (py * W + pxi) * 4;
        if (inWall) {
          px[off] = 42; px[off + 1] = 54; px[off + 2] = 72; px[off + 3] = 255;
          continue;
        }
        const j0 = Math.min(ny - 2, Math.max(0, gy | 0));
        const ty = gy - j0;
        const v00 = arr[j0 * nx + i0], v10 = arr[j0 * nx + i0 + 1];
        const v01 = arr[(j0 + 1) * nx + i0], v11 = arr[(j0 + 1) * nx + i0 + 1];
        const val = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
        const t = (val - vmin) / span;
        fvmColorMap(S.fvmField, t, rgb);

        // Crisp iso-contour bands on Mach & Pressure for shock jump clarity
        if (S.fvmField !== 'schlieren') {
          const iso = (t * 14) - Math.floor(t * 14);
          if (iso < 0.045) {
            rgb[0] = Math.max(0, rgb[0] - 28);
            rgb[1] = Math.max(0, rgb[1] - 28);
            rgb[2] = Math.max(0, rgb[2] - 28);
          }
        }
        px[off] = rgb[0]; px[off + 1] = rgb[1]; px[off + 2] = rgb[2]; px[off + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Overlay Finite-Volume Structured / Curvilinear Mesh Wireframe!
    if (S.fvmMesh) {
      ctx.save();
      ctx.strokeStyle = S.fvmField === 'schlieren' ? 'rgba(56,189,248,0.22)' : 'rgba(255,255,255,0.20)';
      ctx.lineWidth = 0.65;
      const mapPY = yP => ((yMaxDom - yP) / (yMaxDom - yMinDom)) * H;

      // J-lines (streamwise grid lines)
      const stepJ = Math.max(2, Math.round(ny / 14));
      for (let j = 0; j <= ny; j += stepJ) {
        const eta = j / ny;
        ctx.beginPath();
        for (let i = 0; i <= nx; i += 2) {
          const xPx = (i / nx) * W;
          const yP = isCasc ? (ds.yBot[i] + (ds.yTop[i] - ds.yBot[i]) * eta) : (ds.yRange[0] + (ds.yRange[1] - ds.yRange[0]) * eta);
          if (i === 0) ctx.moveTo(xPx, mapPY(yP)); else ctx.lineTo(xPx, mapPY(yP));
        }
        ctx.stroke();
      }
      // I-lines (transverse FVM cell faces)
      const stepI = Math.max(3, Math.round(nx / 34));
      for (let i = 0; i <= nx; i += stepI) {
        const xPx = (i / nx) * W;
        const y0 = isCasc ? ds.yBot[i] : ds.yRange[0];
        const y1 = isCasc ? ds.yTop[i] : ds.yRange[1];
        ctx.beginPath();
        ctx.moveTo(xPx, mapPY(y0));
        ctx.lineTo(xPx, mapPY(y1));
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw physical wall / nozzle lip highlights
    ctx.save();
    const mapPY = yP => ((yMaxDom - yP) / (yMaxDom - yMinDom)) * H;
    if (isCasc) {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.6;
      [ds.yBot, ds.yTop].forEach(arrY => {
        ctx.beginPath();
        for (let i = 0; i <= nx; i++) {
          const xPx = (i / nx) * W;
          if (i === 0) ctx.moveTo(xPx, mapPY(arrY[i])); else ctx.lineTo(xPx, mapPY(arrY[i]));
        }
        ctx.stroke();
      });
    } else {
      // Nozzle exit lip markers at x=0, r = +-0.5 D_noz
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, mapPY(0.55) - 3, 10, 5);
      ctx.fillRect(0, mapPY(-0.50) - 2, 10, 5);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, mapPY(0)); ctx.lineTo(W, mapPY(0));
      ctx.stroke();
    }
    ctx.restore();

    // Quantitative Shock Profile SVG (#fvmProfSvg)
    const xs = ds.profX, maArr = ds.profMa, prArr = ds.profPr;
    const x0 = xs[0], xSpan = Math.max(1e-5, xs[xs.length - 1] - x0);
    const allV = maArr.concat(prArr);
    const vMinP = Math.min(0.4, ...allV) - 0.08;
    const vMaxP = Math.max(2.0, ...allV) + 0.12;
    const mapSX = x => 36 + ((x - x0) / xSpan) * 332;
    const mapSY = v => 96 - ((v - vMinP) / (vMaxP - vMinP)) * 80;
    const maPts = xs.map((x, idx) => mapSX(x).toFixed(1) + ',' + mapSY(maArr[idx]).toFixed(1)).join(' ');
    const prPts = xs.map((x, idx) => mapSX(x).toFixed(1) + ',' + mapSY(prArr[idx]).toFixed(1)).join(' ');
    const ySonic = mapSY(1.0).toFixed(1);

    $('fvmProfSvg').innerHTML =
      '<line x1="36" y1="96" x2="368" y2="96" stroke="rgba(148,163,184,0.4)"/>' +
      '<line x1="36" y1="12" x2="36" y2="96" stroke="rgba(148,163,184,0.4)"/>' +
      '<line x1="36" y1="' + ySonic + '" x2="368" y2="' + ySonic + '" stroke="rgba(255,255,255,0.18)" stroke-dasharray="3,3"/>' +
      '<text x="33" y="' + (Number(ySonic) + 3) + '" fill="#94a3b8" font-size="8" text-anchor="end">1.0</text>' +
      '<polyline fill="none" stroke="#38bdf8" stroke-width="2.1" points="' + maPts + '"/>' +
      '<polyline fill="none" stroke="#f97316" stroke-width="1.9" points="' + prPts + '"/>' +
      '<text x="44" y="21" fill="#38bdf8" font-size="9" font-weight="700">━ 马赫数 Ma (峰值 ' + Math.max(...maArr).toFixed(2) + ')</text>' +
      '<text x="195" y="21" fill="#f97316" font-size="9" font-weight="700">━ 静压比 P/P∞ (峰值 ' + Math.max(...prArr).toFixed(2) + ')</text>' +
      '<text x="202" y="110" fill="#94a3b8" font-size="8.5" text-anchor="middle">' + ds.profXLabel + '</text>';

    // 4-Equation Conservative L2 Residual Convergence SVG (#fvmResSvg)
    const res = ds.residuals;
    const maxStep = Math.max(1, res[res.length - 1][0]);
    let minLog = -1.6;
    res.forEach(r => r[1].forEach(v => { if (v < minLog) minLog = v; }));
    minLog = Math.min(-1.8, minLog - 0.25);
    const maxLog = 0.15;
    const mapRX = s => 38 + (s / maxStep) * 330;
    const mapRY = lg => 90 - ((lg - minLog) / (maxLog - minLog)) * 60;

    const eqCols = ['#38bdf8', '#34d399', '#fbbf24', '#f43f5e'];
    const eqNames = ['ρ 连续', 'ρu 轴向', 'ρv 径向', 'ρE 能量'];
    const resLines = [0, 1, 2, 3].map(m => {
      const pts = res.map(r => mapRX(r[0]).toFixed(1) + ',' + mapRY(r[1][m]).toFixed(1)).join(' ');
      return '<polyline fill="none" stroke="' + eqCols[m] + '" stroke-width="1.75" points="' + pts + '"/>' +
             '<text x="' + (44 + m * 80) + '" y="18" fill="' + eqCols[m] + '" font-size="8.5" font-weight="700">━ ' + eqNames[m] + '</text>';
    }).join('');
    const finalDrop = Math.min(...res[res.length - 1][1]);
    // Honest convergence label: engineering practice asks for a 3-order drop of all residuals
    const worstDrop = Math.max(...res[res.length - 1][1]);
    $('fvmConvBadge').style.color = worstDrop <= -3 ? '#10b981' : '#f59e0b';
    $('fvmConvBadge').textContent = (worstDrop <= -3 ? '✓ 残差收敛' : '残差下降') + ' (' + maxStep + ' 步 · 最大降幅 ' + Math.abs(finalDrop).toFixed(2) + ' / 最小降幅 ' + Math.abs(worstDrop).toFixed(2) + ' 个量级' + (worstDrop <= -3 ? '' : '，未达 3 阶工程收敛标准') + ')';

    $('fvmResSvg').innerHTML =
      '<line x1="38" y1="90" x2="368" y2="90" stroke="rgba(148,163,184,0.4)"/>' +
      '<line x1="38" y1="26" x2="38" y2="90" stroke="rgba(148,163,184,0.4)"/>' +
      '<line x1="38" y1="' + mapRY(-1.0).toFixed(1) + '" x2="368" y2="' + mapRY(-1.0).toFixed(1) + '" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3,3"/>' +
      '<text x="34" y="33" fill="#94a3b8" font-size="8" text-anchor="end">0</text>' +
      '<text x="34" y="' + (mapRY(-1.0) + 3).toFixed(1) + '" fill="#94a3b8" font-size="8" text-anchor="end">-1</text>' +
      '<text x="34" y="89" fill="#94a3b8" font-size="8" text-anchor="end">' + minLog.toFixed(1) + '</text>' +
      resLines +
      '<text x="203" y="103" fill="#94a3b8" font-size="8.5" text-anchor="middle">SSP-RK2 时间推进步数 Iteration (0 → ' + maxStep + ') →</text>';
  }

  function applyCFDDataset(ds, label) {
    if (cfdVectorMesh) {
      scene.remove(cfdVectorMesh);
      cfdVectorMesh.geometry.dispose();
      cfdVectorMesh.material.dispose();
      cfdVectorMesh = null;
    }
    activeCFDDataset = ds;
    if (!ds) {
      $('cfdNodeBadge').textContent = '未加载 3D 矢量场';
      return;
    }
    cfdVectorMesh = CFDIMP.buildVectorCloudMesh(ds, S.cfdColorBy);
    scene.add(cfdVectorMesh);
    $('cfdNodeBadge').textContent = label + ' · ' + ds.stats.count + ' 矢量节点';
    if (S.shell === 'full') { S.shell = 'cut'; syncModeUI(); }
  }

  // Modal Open / Close / Dock / Dragging!
  const sciModalEl = $('sciModal');
  $('bSciLab').onclick = () => {
    S.sciOpen = !S.sciOpen;
    sciModalEl.classList.toggle('open', S.sciOpen);
    $('bSciLab').classList.toggle('on', S.sciOpen);
    if (S.sciOpen) renderSciCycleUI(lastCycle, 0, 0);
  };
  $('bSciClose').onclick = () => {
    S.sciOpen = false;
    sciModalEl.classList.remove('open');
    $('bSciLab').classList.remove('on');
  };
  $('bSciDock').onclick = () => {
    S.sciDocked = !S.sciDocked;
    sciModalEl.classList.toggle('docked', S.sciDocked);
    $('bSciDock').classList.toggle('on', S.sciDocked);
    $('bSciDock').textContent = S.sciDocked ? '❐ 居中大窗' : '◫ 右侧分屏';
    // Shift 3D camera target slightly right when right-docked so entire 3D engine frames cleanly in left viewport!
    if (S.mode === 'asm') {
      cam.txG = S.sciDocked ? 3.55 : 2.45;
      cam.distG = S.sciDocked ? 20.8 : 19.4;
    }
  };
  $('bExportReport').onclick = () => {
    const vsvDeg = -(1 - Math.min(1, S.n2)) * 24;
    CFDIMP.exportEngineeringReportCSV(lastCycle, S.n1, S.n2, vsvDeg);
  };
  $('bExportSimJSON').onclick = () => {
    const vsvDeg = -(1 - Math.min(1, S.n2)) * 24;
    CFDIMP.exportLiveSimulationJSON(lastCycle, S.n1, S.n2, vsvDeg, lbmSolver.getStats());
  };

  // Dragging sciModal header when in floating mode
  (function enableModalDrag() {
    let mDrag = null;
    $('sciDragHd').addEventListener('pointerdown', e => {
      if (S.sciDocked || e.target.closest('button')) return;
      const rect = sciModalEl.getBoundingClientRect();
      sciModalEl.style.left = rect.left + 'px';
      sciModalEl.style.top = rect.top + 'px';
      sciModalEl.style.transform = 'none';
      mDrag = { ox: e.clientX - rect.left, oy: e.clientY - rect.top };
      $('sciDragHd').setPointerCapture(e.pointerId);
    });
    $('sciDragHd').addEventListener('pointermove', e => {
      if (!mDrag) return;
      sciModalEl.style.left = Math.max(8, Math.min(window.innerWidth - 220, e.clientX - mDrag.ox)) + 'px';
      sciModalEl.style.top  = Math.max(58, Math.min(window.innerHeight - 100, e.clientY - mDrag.oy)) + 'px';
    });
    $('sciDragHd').addEventListener('pointerup', () => { mDrag = null; });
  })();

  // Sub-page Tabs inside Scientific Modal
  document.querySelectorAll('#sciPageTabs button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#sciPageTabs button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      S.sciPage = b.dataset.spage;
      $('sciPageCfd').style.display  = S.sciPage === 'cfd' ? 'grid' : 'none';
      $('sciPageAero').style.display = S.sciPage === 'aero' ? 'grid' : 'none';
      $('sciPageFvm').style.display  = S.sciPage === 'fvm' ? 'grid' : 'none';
      renderSciCycleUI(lastCycle, -(1 - S.n2) * 24, S.surge ? 0.8 : 0);
    };
  });
  document.querySelectorAll('#fvmCaseSeg button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#fvmCaseSeg button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      S.fvmCase = b.dataset.fcase;
      renderFVMTab();
    };
  });
  document.querySelectorAll('#fvmFldSeg button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#fvmFldSeg button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      S.fvmField = b.dataset.ffld;
      renderFVMTab();
    };
  });
  $('bFvmMesh').onclick = () => {
    S.fvmMesh = !S.fvmMesh;
    $('bFvmMesh').classList.toggle('on', S.fvmMesh);
    renderFVMTab();
  };
  $('vtStageSel').onchange = () => renderVelocityTriangleSVG(-(1 - S.n2) * 24, S.surge ? 0.8 : 0);
  $('bSurgeFromMap').onclick = () => {
    $('bSurgeLab').click();
    $('bSurgeFromMap').classList.toggle('danger-on', S.surge);
  };

  // LBM Solver UI Controls
  document.querySelectorAll('#lbmGeoSeg button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#lbmGeoSeg button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      lbmSolver.rebuildGeometry(b.dataset.geo, Number($('lbmAoa').value));
      for (let w = 0; w < 80; w++) lbmSolver.step();
    };
  });
  document.querySelectorAll('#lbmFldSeg button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#lbmFldSeg button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      S.lbmField = b.dataset.fld;
    };
  });
  $('lbmAoa').oninput = e => {
    const a = Number(e.target.value);
    $('lbmAoaVal').textContent = a + '°';
    lbmSolver.rebuildGeometry(null, a);
    const badge = $('lbmStallBadge');
    if (a >= 17) {
      badge.textContent = '⚠️ 边界层分离 / 涡街失速';
      badge.style.background = 'rgba(239,68,68,.16)';
      badge.style.color = '#dc2626';
    } else {
      badge.textContent = '附着定常流';
      badge.style.background = 'rgba(16,185,129,.15)';
      badge.style.color = '#059669';
    }
  };
  $('lbmRe').oninput = e => {
    const re = Number(e.target.value);
    $('lbmReVal').textContent = re;
    lbmSolver.setViscosityFromRe(re);
  };
  $('bLbmReset').onclick = () => lbmSolver.resetFlow();

  function refreshImmediateCycle() {
    lastCycle = THERMO.solveCycle({
      altM: S.altM, Ma0: S.Ma0, thr: S.thr, B: S.B, etaC: S.etaC,
      revAmt: S.revAmt, running: S.run
    });
    if (S.sciOpen) renderSciCycleUI(lastCycle, -(1 - S.n2) * 24, 0);
  }
  function syncEnvSliders() {
    $('envAlt').value = S.altM; $('envAltVal').textContent = S.altM.toLocaleString() + ' m';
    $('envMa').value = Math.round(S.Ma0 * 100); $('envMaVal').textContent = S.Ma0.toFixed(2);
    $('envBpr').value = Math.round(S.B * 10); $('envBprVal').textContent = S.B.toFixed(1);
    $('envEta').value = Math.round(S.etaC * 100); $('envEtaVal').textContent = Math.round(S.etaC * 100) + '%';
    refreshImmediateCycle();
  }
  $('envAlt').oninput = e => { S.altM = Number(e.target.value); syncEnvSliders(); };
  $('envMa').oninput  = e => { S.Ma0  = Number(e.target.value) / 100; syncEnvSliders(); };
  $('envBpr').oninput = e => { S.B    = Number(e.target.value) / 10; syncEnvSliders(); };
  $('envEta').oninput = e => { S.etaC = Number(e.target.value) / 100; syncEnvSliders(); };
  $('bEnvSL').onclick = () => { S.altM = 0; S.Ma0 = 0.0; setThrottle(100); syncEnvSliders(); };
  $('bEnvCRZ').onclick = () => { S.altM = 11000; S.Ma0 = 0.82; setThrottle(85); syncEnvSliders(); };

  function handleCFDFile(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const ds = CFDIMP.parseCSV(rd.result);
        applyCFDDataset(ds, file.name);
      } catch (err) {
        $('cfdNodeBadge').textContent = '解析失败: ' + err.message;
      }
    };
    rd.readAsText(file);
  }
  $('cfdDropZone').onclick = () => $('cfdFileInp').click();
  $('cfdFileInp').onchange = e => handleCFDFile(e.target.files[0]);
  $('cfdDropZone').ondragover = e => { e.preventDefault(); };
  $('cfdDropZone').ondrop = e => { e.preventDefault(); handleCFDFile(e.dataTransfer.files[0]); };
  $('bLoadSampleCFD').onclick = () => {
    const ds = CFDIMP.generateBuiltInDataset(lastCycle, ASM);
    applyCFDDataset(ds, '内置可压缩数值解');
  };
  $('cfdColorBy').onchange = e => {
    S.cfdColorBy = e.target.value;
    if (activeCFDDataset) applyCFDDataset(activeCFDDataset, $('cfdNodeBadge').textContent.split(' · ')[0]);
  };
  $('bClearCFD').onclick = () => applyCFDDataset(null, '');

  // ==========================================================================
  // 9. FULL MECHANICAL KINEMATICS, AUTO-START & TELEMETRY ANIMATION LOOP
  // ==========================================================================
  const P = new V3(), Qa = new Q(), Sc = new V3(), spinQ = new Q(), kinQ = new Q(), hingeQ = new Q(), M = new THREE.Matrix4(), projV = new V3();
  const cRGB = [0, 0, 0];
  let lastT = performance.now(), frameTick = 0;

  function updateStationChart(cy) {
    // Map true physical Brayton cycle stations [St.2, 25, 3, 4, 45, 5, 8] to SVG sparkline!
    const idxs = [1, 3, 4, 5, 6, 7, 8];
    const maxP = Math.max(500000, cy.stations[4].Pt * 1.05);
    const maxT = 2100;
    const xs = [14, 54, 102, 146, 184, 220, 247];
    const pY = idxs.map(i => Math.max(5, 49 - (cy.stations[i].Pt / maxP) * 42));
    const tY = idxs.map(i => Math.max(5, 49 - ((cy.stations[i].Tt - 200) / maxT) * 44));
    $('plPress').setAttribute('points', xs.map((x, i) => x + ',' + pY[i].toFixed(1)).join(' '));
    $('plTemp').setAttribute('points', xs.map((x, i) => x + ',' + tY[i].toFixed(1)).join(' '));
  }

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    frameTick++;

    const kLerp = 1 - Math.exp(-dt * 5.0);
    const kMech = 1 - Math.exp(-dt * 3.8);
    S.expAmt += (S.expTarget - S.expAmt) * kLerp;
    S.flatAmt += (S.flatTarget - S.flatAmt) * kLerp;
    S.revAmt += ((S.revOpen ? 1 : 0) - S.revAmt) * kMech;
    S.cowlOpenAmt += (((S.shell === 'cowl' && S.flatAmt < 0.3) ? 1 : 0) - S.cowlOpenAmt) * kMech;

    // Cold-Engine Auto-Start Sequence State Machine!
    let sparkFlash = 0, startFlameBoost = 0;
    if (S.startSeq) {
      S.startSeq.t += dt;
      const st = S.startSeq.t;
      if (st < 1.8) {
        // Phase 1: Air Turbine Starter dry-cranking N2 up to 24%
        $('bannerTxt').textContent = '⚡ 冷机起动 [1/3]：ATS 空气起动机啮合驱动高压转子 N2 干冷吹除 (N2 ' + Math.round(S.n2 * 100) + '%)…';
        S.n2 += (0.25 - S.n2) * (1 - Math.exp(-dt * 1.8));
        S.n1 += (0.04 - S.n1) * (1 - Math.exp(-dt * 0.9));
      } else if (st < 3.4) {
        // Phase 2: High-energy igniters snapping + Fuel Light-off at t=2.25s!
        if (Math.floor(st * 11) > S.startSeq.sparked) {
          S.startSeq.sparked = Math.floor(st * 11);
          sparkFlash = 1.0;
          AUD.playIgniterSpark();
        } else {
          sparkFlash = (Math.sin(st * 55) > 0.35) ? 0.85 : 0.0;
        }
        if (st > 2.25 && !S.startSeq.lit) {
          S.startSeq.lit = true;
          AUD.playLightOffWhoosh();
        }
        if (S.startSeq.lit) {
          startFlameBoost = Math.sin(Math.min(1, (st - 2.25) / 1.1) * Math.PI) * 0.85;
          S.n2 += (0.46 - S.n2) * (1 - Math.exp(-dt * 1.6));
          S.n1 += (0.16 - S.n1) * (1 - Math.exp(-dt * 1.1));
          $('bannerTxt').textContent = '🔥 冷机起动 [2/3]：双电嘴高能电弧放电 · 燃油雾化轰燃 Light-Off · 火焰环建立！';
        } else {
          $('bannerTxt').textContent = '⚡ 冷机起动 [2/3]：双通道点火激励器爆闪放电 · 主燃油计量活门开启…';
        }
      } else if (st < 6.3) {
        // Phase 3: Starter cutout at 52% N2 & smooth spool-up to Idle/Cruise!
        $('bannerTxt').textContent = '✅ 冷机起动 [3/3]：N2 跨越自持转速 · 起动机脱开 · 双转子平顺加速至稳态慢车！';
        S.n2 += (0.62 - S.n2) * (1 - Math.exp(-dt * 1.5));
        S.n1 += (0.34 - S.n1) * (1 - Math.exp(-dt * 1.2));
      } else {
        S.startSeq = null;
        setThrottle(22);
        updateBanner();
        syncModeUI();
      }
    } else {
      const surgeOsc = S.surge ? Math.sin(now * 0.024) * 0.14 : 0;
      const n2Goal = S.run ? Math.max(0.1, 0.52 + 0.48 * S.thr + surgeOsc) : 0;
      const n1Goal = S.run ? Math.max(0.05, 0.20 + 0.80 * Math.pow(S.thr, 1.08) + surgeOsc * 0.7) : 0;
      S.n2 += (n2Goal - S.n2) * (1 - Math.exp(-dt * (S.run ? 2.1 : 0.65)));
      S.n1 += (n1Goal - S.n1) * (1 - Math.exp(-dt * (S.run ? 1.25 : 0.45)));
    }

    S.spin.n1 += dt * S.n1 * 15.5;
    S.spin.n2 -= dt * S.n2 * 24.0;
    S.spin.rds += dt * S.n2 * 28.8; // 24:20 bevel gear step-up ratio!

    AUD.update(S.n1, S.n2, S.revAmt, S.surge ? 1 : 0);

    // Igniter Spark Visuals
    sparkMeshGroup.visible = sparkFlash > 0.1 && S.flatAmt < 0.2;
    if (sparkMeshGroup.visible) {
      sparkMeshGroup.children.forEach(g => { g.rotation.x += 0.7; g.rotation.z += 0.5; });
    }
    sparkLight.intensity = sparkFlash * 4.5;

    if (S.autoRot && !drag && S.flatAmt < 0.2) cam.yawG += dt * 0.25;

    const ck = 1 - Math.exp(-dt * 7.0);
    ['yaw', 'pitch', 'dist', 'tx', 'ty', 'tz'].forEach(k => { cam[k] += (cam[k + 'G'] - cam[k]) * ck; });
    // Small screens / projectors: pull the camera back so the engine stays inside the gap between side panels
    const effDist = cam.dist * (1 + (viewFitK - 1) * (1 - S.flatAmt));
    camera.position.set(
      cam.tx + effDist * Math.sin(cam.yaw) * Math.cos(cam.pitch),
      cam.ty + effDist * Math.sin(cam.pitch),
      cam.tz + effDist * Math.cos(cam.yaw) * Math.cos(cam.pitch)
    );
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    camera.updateMatrixWorld();

    // Outer Shell X-Ray Transparency
    const internalSelected = S.selG && S.selG.id !== 'case' && !S.solo && S.shell === 'full' && S.flatAmt < 0.3;
    const wantAlpha = (S.shell === 'xray' && S.flatAmt < 0.3) ? 0.16 : (internalSelected ? 0.18 : 1.0);
    S.shellAlpha += (wantAlpha - S.shellAlpha) * kLerp;
    const isTrans = S.shellAlpha < 0.985;
    Object.keys(shellMats).forEach(mk => {
      const m = shellMats[mk];
      m.opacity = S.shellAlpha;
      if (m.transparent !== isTrans) {
        m.transparent = isTrans;
        m.depthWrite = !isTrans;
        m.needsUpdate = true;
      }
    });

    // Dynamic VSV Pitch Angle (-24° closed at idle -> 0° open at full N2, oscillates during Surge!)
    const vsvAngleRad = -(1 - Math.min(1, S.n2)) * 0.42 + (S.surge ? Math.sin(now * 0.04) * 0.18 : 0);
    if (frameTick % 5 === 0) {
      $('vsvReadout').textContent = 'VSV ' + ((vsvAngleRad * 180) / Math.PI).toFixed(1) + '°';
    }

    // Update all 2,100+ Sculpted CAD Part Matrices with Full Mechanical Kinematics!
    const e = S.expAmt, f = S.flatAmt, rev = S.revAmt, cowl = S.cowlOpenAmt;
    const axK = S.expDir === 'radial' ? 0.05 : 1.0;
    const radK = S.expDir === 'axial' ? 0.08 : 1.0;
    const spinFade = Math.max(0, 1 - f * 1.4);

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      let vis = p.g.visible;
      if (vis && S.solo && !isPartInSelection(p)) vis = false;
      // In 'cut' mode hide cutaway sector; in 'cowl' mode show full hinged nacelle doors!
      if (vis && S.shell === 'cut' && p.cutaway && f < 0.45 && !S.solo) vis = false;
      if (vis && p.kin === 'cowlStrut' && cowl < 0.06 && f < 0.45 && !S.solo) vis = false;

      if (!vis) {
        M.makeScale(0, 0, 0);
        p.mesh.setMatrixAt(p.inst, M);
        continue;
      }

      const kin = p.kin;
      // 1. Base Rotor / Epicyclic Bearing / RDS Spin
      let ang = 0;
      if (p.spin) {
        const rawSpin = S.spin[p.spin] * spinFade;
        ang = (kin === 'epiCage' || kin === 'epiBall' || kin === 'epiRoller') ? rawSpin * 0.42 : rawSpin;
      }
      spinQ.setFromAxisAngle(AX, ang);
      Qa.copy(spinQ).multiply(p.quat);
      P.copy(p.pos).applyQuaternion(spinQ);

      // 2. Specialized Local Mechanical Kinematics (when assembled / exploded)
      if (f < 0.99) {
        const mf = 1 - f;
        if (kin === 'rdsSpin') {
          kinQ.setFromAxisAngle(AY, S.spin.rds * spinFade);
          Qa.multiply(kinQ);
        } else if (kin === 'epiRoller' || kin === 'epiBall') {
          kinQ.setFromAxisAngle(AX, -S.spin[p.spin] * 3.1 * spinFade);
          Qa.multiply(kinQ);
        } else if (kin === 'vsvVane' || kin === 'vsvArm') {
          kinQ.setFromAxisAngle(AY, vsvAngleRad * mf);
          Qa.multiply(kinQ);
        } else if (kin === 'vsvRing') {
          P.x -= 0.04 * (1 - S.n2) * mf;
          kinQ.setFromAxisAngle(AX, vsvAngleRad * 0.12 * mf);
          Qa.premultiply(kinQ);
        } else if (kin === 'revSleeve') {
          P.x += 1.02 * rev * mf;
        } else if (kin === 'revRod') {
          P.x += 0.52 * rev * mf;
        } else if (kin === 'blockerDoor' && rev > 0.002) {
          kinQ.setFromAxisAngle(AZ, -0.94 * rev * mf);
          Qa.multiply(kinQ);
        }

        // Gull-Wing Hinged Maintenance Cowl Doors Rotation around Top Pylon Hinges!
        if (cowl > 0.002 && p.cowlSide !== 0 && p.kin !== 'cowlStrut') {
          const hY = 2.22, hZ = p.cowlSide * 0.16;
          const hAng = -1.08 * p.cowlSide * cowl * mf;
          const ch = Math.cos(hAng), sh = Math.sin(hAng);
          const dy = P.y - hY, dz = P.z - hZ;
          P.y = hY + dy * ch - dz * sh;
          P.z = hZ + dy * sh + dz * ch;
          hingeQ.setFromAxisAngle(AX, hAng);
          Qa.premultiply(hingeQ);
        }
      }

      if (e > 0.0005) {
        const dirA = p.th + ang;
        P.x += p.ex * e * axK;
        P.y += p.er * e * radK * Math.cos(dirA);
        P.z += p.er * e * radK * Math.sin(dirA);
      }
      let sc = 1;
      if (f > 0.0005) {
        P.lerp(p.flatP, f);
        Qa.slerp(p.flatQ, f);
        sc = 1 + (p.flatS - 1) * f;
      }
      Sc.set(sc, sc, sc);
      M.compose(P, Qa, Sc);
      p.mesh.setMatrixAt(p.inst, M);
    }
    for (let i = 0; i < meshes.length; i++) meshes[i].instanceMatrix.needsUpdate = true;

    // Bento Trays & Test Stand Visibility
    trayGroup.visible = f > 0.02 && !S.solo;
    if (trayGroup.visible) {
      const op = Math.pow(f, 1.5) * 0.95;
      for (let i = 0; i < trayMats.length; i++) trayMats[i].opacity = op;
    }
    testStand.visible = S.standOn && f < 0.15 && e < 0.35 && !S.solo;
    shadowBlob.visible = f < 0.95 && !S.solo;
    shadowBlob.material.opacity = Math.max(0, 1 - f * 1.3);

    // Combustor Flame, Surge Backfire, Turbine Red-Hot Creep Glow & Exhaust Plume
    const isLit = S.startSeq ? S.startSeq.lit : (S.run && S.n2 > 0.08);
    const surgePulse = S.surge ? (0.5 + 0.8 * Math.max(0, Math.sin(now * 0.032))) : 0;
    const flameIntensity = (isLit && f < 0.2 && !S.solo) ? (0.24 + 0.76 * S.thr + startFlameBoost + surgePulse * 0.5) : 0;

    flameGroup.visible = flameIntensity > 0.02 && e < 0.65;
    if (flameGroup.visible) {
      flameGroup.position.x = S.surge ? (-0.35 * surgePulse) : 0;
      flameGroup.children.forEach(ch => {
        ch.rotation.x += dt * 9.5 * ch.userData.dir * (0.4 + S.n2);
        ch.material.opacity = Math.min(0.85, (0.20 + 0.34 * flameIntensity) * (1 - e / 0.65));
      });
    }
    combLight.intensity = flameIntensity * 1.8;
    baseMats.combustorLiner.emissiveIntensity = (S.vis !== 'pbr') ? 0 : (0.04 + 0.38 * flameIntensity);
    // Subtle red-hot thermal glow on single-crystal HPT blades above 82% N2!
    baseMats.turbineHot.emissiveIntensity = (S.vis === 'pbr' && isLit && S.n2 > 0.82) ? ((S.n2 - 0.82) * 1.35) : 0;

    exhaustPlume.visible = isLit && S.n1 > 0.62 && f < 0.1 && e < 0.2 && !S.solo && S.revAmt < 0.4;
    if (exhaustPlume.visible) {
      exhaustPlume.material.opacity = (S.n1 - 0.62) * 0.42;
    }

    if (S.vis === 'therm' && (frameTick % 4 === 0)) repaintColors();

    // Update 3D Streamlines (including Working Thrust Reverser Forward Deflection & Surge Reversal!)
    flowLines.visible = S.flow && f < 0.2 && e < 0.45 && !S.solo && (S.n1 > 0.02 || S.n2 > 0.08);
    if (flowLines.visible) {
      flowMat.opacity = 0.84 * (1 - e / 0.45) * (1 - f / 0.2) * Math.min(1, (S.n1 + S.n2) * 2.2);
      const baseSpeed = Math.max(0.25, S.n1);
      const stepX = (0.6 + baseSpeed * 4.2) * dt;
      const streak = 0.09 + baseSpeed * 0.45;
      const surgeRev = S.surge ? Math.sin(now * 0.032) : -1;

      for (let i = 0; i < NL; i++) {
        const d = ld[i];
        const isBypass = d.u >= 0.26;

        // Thrust Reverser Bypass Stream Deflection!
        if (isBypass && S.revAmt > 0.45 && (d.revT > 0 || d.x >= 1.55)) {
          if (d.revT === 0 && d.x > 2.2) {
            d.x = -5.2; d.revT = 0;
          } else {
            d.revT += dt * (1.8 + baseSpeed * 2.6);
            if (d.revT > 1.35) { d.x = -5.2; d.u = Math.random(); d.ph = Math.random() * TAU; d.revT = 0; }
          }
        } else {
          d.revT = 0;
          const surgeFactor = (!isBypass && d.x > -1.8 && d.x < 2.6 && surgeRev > 0.35) ? -1.4 : 1.0;
          const accel = d.x < -3.0 ? 0.9 : (d.x > 3.1 ? 1.55 : 1.15);
          d.x += stepX * d.v * accel * surgeFactor;
          if (d.x > 9.2 || d.x < -5.5) { d.x = -5.2; d.u = Math.random(); d.ph = Math.random() * TAU; }
        }

        for (let v = 0; v < 2; v++) {
          let xx, rr, aa;
          if (d.revT > 0) {
            const rt = Math.max(0, d.revT - v * 0.09);
            const xExit = 0.75 + (d.u - 0.26) * 1.1;
            xx = xExit - rt * 1.65;             // shoots forward-outward at ~48 deg!
            rr = nacR(xExit) + 0.05 + rt * 1.85;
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
          const bgMix = (S.dark || S.vis === 'blue') ? 0.08 : 0.88;
          lc[j]     = cRGB[0] * tailFade + (1 - tailFade) * bgMix;
          lc[j + 1] = cRGB[1] * tailFade + (1 - tailFade) * bgMix;
          lc[j + 2] = cRGB[2] * tailFade + (1 - tailFade) * bgMix;
        }
      }
      lg.attributes.position.needsUpdate = true;
      lg.attributes.color.needsUpdate = true;
    }

    // Depth-Sorted Anti-Overlap 3D Callout Pins
    const pinAlpha = (S.labels && !S.solo) ? Math.max(0, 1 - (e * 1.6 + f * 2.5)) : 0;
    const placedPins = [];
    const pinOrder = calloutEls.map((c, idx) => {
      projV.copy(c.pos).project(camera);
      return { c, idx, z: projV.z, sx: (projV.x * 0.5 + 0.5) * window.innerWidth, sy: (-projV.y * 0.5 + 0.5) * window.innerHeight };
    }).sort((a, b) => a.z - b.z);

    for (let i = 0; i < pinOrder.length; i++) {
      const item = pinOrder[i], c = item.c;
      if (pinAlpha < 0.03 || !ASM.gById[c.gid].visible) { c.el.style.opacity = 0; continue; }
      const sx = item.sx, sy = item.sy;
      const halfW = (c.el.offsetWidth || 150) * 0.5 + 8;
      const inSafeRect = item.z < 1 && sx > panelEdgeL + halfW && sx < panelEdgeR - halfW && sy > 85 && sy < window.innerHeight - 95;
      let collided = false;
      if (inSafeRect) {
        for (let j = 0; j < placedPins.length; j++) {
          if (Math.abs(sx - placedPins[j][0]) < 112 && Math.abs(sy - placedPins[j][1]) < 34) { collided = true; break; }
        }
      }
      const show = inSafeRect && !collided;
      c.el.style.opacity = show ? pinAlpha : 0;
      if (show) {
        placedPins.push([sx, sy]);
        c.el.style.left = sx + 'px';
        c.el.style.top = sy + 'px';
      }
    }

    // Real 1D Compressible Brayton Cycle Thermodynamic Telemetry (with Surge Limit-Cycle Oscillation)!
    const surgeWave = S.surge ? (0.55 + 0.45 * Math.sin(now * 0.018)) : 0;
    const effThr = S.startSeq ? Math.max(0, Math.min(1, (S.n1 - 0.16) / 0.84)) : S.thr;
    lastCycle = THERMO.solveCycle({
      altM: S.altM, Ma0: S.Ma0, thr: effThr, B: S.B, etaC: S.etaC,
      revAmt: S.revAmt, surgeOsc: surgeWave, running: isLit || S.n1 > 0.04
    });

    $('n1').textContent = (S.n1 * 100).toFixed(1);
    $('n2').textContent = (S.n2 * 100).toFixed(1);
    $('n1rpm').textContent = Math.round(S.n1 * 3150).toLocaleString() + ' RPM';
    $('n2rpm').textContent = Math.round(S.n2 * 12600).toLocaleString() + ' RPM';
    $('n1b').style.width = Math.min(100, S.n1 * 100) + '%';
    $('n2b').style.width = Math.min(100, S.n2 * 100) + '%';

    $('sT').textContent = lastCycle.thrustKN.toFixed(0);
    const titC = Math.round((lastCycle.stations[5].Tt - 273.15) + startFlameBoost * 240);
    $('sE').textContent = isLit ? titC : Math.round(lastCycle.atm.T0 - 273.15 + S.n2 * 95);
    $('sP').textContent = lastCycle.opr.toFixed(1);
    $('sF').textContent = Math.round(lastCycle.mDotTotal);
    $('regimeTxt').textContent = S.surge ? '⚠️ SURGE' : S.startSeq ? 'STARTING' : S.revOpen ? 'REV BRAKE' : (!S.run || S.thr === 0) ? 'OFF' : (S.altM >= 8000 ? 'ALT CRUISE' : (S.thr < 0.3 ? (S.Ma0 < 0.1 ? 'GROUND IDLE' : 'FLIGHT IDLE') : S.thr < 0.72 ? (S.Ma0 < 0.1 ? 'PART POWER' : 'CRUISE') : S.thr < 0.92 ? (S.Ma0 < 0.1 ? 'MAX CONT' : 'CLIMB') : 'TOGA MAX'));

    // Keep 3D imported CFD vector cloud & 3D In-Situ Meridional Slice updated!
    if (cfdVectorMesh) cfdVectorMesh.visible = (f < 0.15 && e < 0.25 && !S.solo);

    insituSliceMesh.visible = S.insituCFD && (f < 0.15 && e < 0.35 && !S.solo);
    if (insituSliceMesh.visible) {
      insituSolver.setEngineCoupling(S.run ? (0.25 + 0.85 * S.n1) : 0.05, S.revAmt > 0.45);
      for (let is = 0; is < 6; is++) insituSolver.step();
      if (frameTick % 2 === 0) {
        insituSolver.renderToCanvas(insituCanvas, S.insituField, { transparentWalls: true, mirrorLowerHalf: true });
        insituTex.needsUpdate = true;
      }
    }

    // Step 2D Workbench LBM CFD Solver when Scientific Workbench Page 1 is open!
    if (S.sciOpen && S.sciPage === 'cfd') {
      lbmSolver.setEngineCoupling(S.run ? (0.25 + 0.85 * S.n1) : 0.05, S.revAmt > 0.45);
      for (let ls = 0; ls < 8; ls++) lbmSolver.step();
      lbmSolver.renderToCanvas(lbmCanvas, S.lbmField);
      const st = lbmSolver.getStats();
      $('lbmStatR').textContent = 'Step: ' + st.stepCount + ' · τ=' + st.tau.toFixed(3) + ' · Re=' + st.reynolds;
    }

    if (frameTick % 6 === 0) {
      updateStationChart(lastCycle);
      if (S.sciOpen) renderSciCycleUI(lastCycle, (vsvAngleRad * 180) / Math.PI, surgeWave);
      if (S.selG) {
        const sp = S.selP || (S.selS ? S.selS.parts[0] : S.selG.parts[0]);
        $('kvTemp').textContent = evalPartTempC(sp) + ' ℃ (燃气温度 − 冷却效果估算)';
      }
    }

    // Render through HDR Bloom + Studio Composite Pipeline!
    post.render(scene, camera);
  }

  buildTree('');
  selectTarget(null, null, null);
  syncModeUI();
  syncDockUI();
  syncEnvSliders();
  updateStationChart(lastCycle);
  requestAnimationFrame(animate);

  setTimeout(() => {
    const ldEl = $('load');
    if (ldEl) { ldEl.style.opacity = 0; setTimeout(() => ldEl.remove(), 500); }
  }, 240);

  window.__AEROPRO = { parts: parts.length, groups: GROUPS.length, state: S };
})();
