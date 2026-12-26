// ============================================================================
// AEROLAB ULTIMATE · 2,100+ Sculpted Parts Assembly & Full Mechanical Kinematics
// Working Translating-Cowl Thrust Reverser + Blocker Doors, Gull-Wing Hinged
// Maintenance Cowls, Dynamic VSV Vane Pitch Linkage, Epicyclic Bearings &
// Bevel-Gear Radial Drive Shaft Power Take-Off!
// ============================================================================
window.AeroAssembly = (function () {
  'use strict';
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const AX = new V3(1, 0, 0), AY = new V3(0, 1, 0), AZ = new V3(0, 0, 1);
  const TAU = Math.PI * 2;
  const qx = a => new Q().setFromAxisAngle(AX, a);
  const qy = a => new Q().setFromAxisAngle(AY, a);
  const qz = a => new Q().setFromAxisAngle(AZ, a);
  const CAD = window.AeroCAD;

  function interp(tbl, x) {
    if (x <= tbl[0][0]) return tbl[0][1];
    for (let i = 1; i < tbl.length; i++) {
      if (x <= tbl[i][0]) {
        const a = tbl[i - 1], b = tbl[i];
        return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
      }
    }
    return tbl[tbl.length - 1][1];
  }

  const CORE = [
    [-3.15, 0.92], [-2.15, 1.02], [-0.65, 0.98], [1.68, 0.63],
    [2.02, 0.86], [2.98, 0.86], [3.18, 0.72], [3.95, 0.80],
    [5.85, 1.06], [6.25, 1.00], [7.25, 0.723], [9.0, 0.70]
  ];
  // Core nozzle exit (x = 7.18) sized to the cycle: A8 = 0.238 m² with the tail plug (SolidWorks Flow Simulation
  // check: the old 0.282 m² exit passed 85.9 kg/s against the cycle's 73.1 kg/s).
  const NAC = [
    [-3.95, 2.08], [-3.35, 2.26], [-1.8, 2.30], [0.8, 2.22],
    [3.4, 1.98], [5.35, 1.8246], [9.0, 1.772]
  ];
  // Bypass nozzle exit (translating-cowl trailing edge, x = 5.38) sized to the cycle: A18 = 1.805 m²
  // (Flow Simulation: the old 1.246 m² exit passed 409 kg/s against the cycle's 609 kg/s; unchoked, flow ∝ area;
  //  a first resize to 1.855 m² passed 625.7 kg/s, so trimmed by the same ratio).
  const HUB = [
    [-3.10, 0.60], [-2.05, 0.54], [-0.65, 0.50], [1.68, 0.51],
    [2.02, 0.46], [3.18, 0.50], [3.95, 0.55], [5.85, 0.63], [7.2, 0.50]
  ];
  const coreR = x => interp(CORE, x);
  const nacR = x => interp(NAC, x);
  const hubR = x => interp(HUB, x);
  const coneR = x => {
    const t = (x - 6.15) / 2.25;
    return (t < 0 || t > 1) ? 0 : 0.60 * Math.pow(1 - Math.pow(t, 1.75), 0.58);
  };

  const gc = {};
  const G = (k, fn) => gc[k] || (gc[k] = fn());

  const GROUPS = [
    {
      id: 'fan', code: 'MOD-01', name: '碳纤钛包边风扇与进气组', en: 'Carbon-Ti Fan & Splitter',
      color: 0xd4dde7, badge: '#3b82f6', ex: -3.25, er: 0.42, matKey: 'titanium',
      mat: '3D 编织碳纤维复合材料叶身 + Ti-6Al-4V 钛合金前缘包边与燕尾榫', tempBase: -15, tempMax: 65,
      stage: 'Station 1.8 – 2.2 · 低压转子 N1',
      desc: '采用新一代航空发动机标志性的第四代三维编织碳纤维宽弦后掠风扇叶片，前缘与叶尖镶嵌镜面抛光钛合金防鸟撞/防侵蚀护套，根部采用精密燕尾榫（Dovetail Root）咬合于钛合金整体轮盘。配合黑色防冰螺旋鼻锥与 40 片外涵出口导叶（OGV），单级即可提供全机近 80% 净推力。',
      bullets: ['2×2 斜纹碳纤维编织叶身 + 镜面钛合金前缘护套，减重并提升抗外物冲击力', '燕尾榫根与风扇轮盘精密配合，前配轴向锁紧大圆螺母与 12 颗法兰螺栓', '40 片外涵出口整流导叶消除旋流，鹅颈分流环平顺划分内外涵气流']
    },
    {
      id: 'lpc', code: 'MOD-02', name: '低压压气机（三级增压级）', en: '3-Stage LP Booster',
      color: 0x7da6d4, badge: '#0ea5e9', ex: -1.85, er: 0.45, matKey: 'steel',
      mat: 'Ti-6Al-4V 钛合金带篦齿盘鼓 / 17-4PH 不锈钢导叶', tempBase: 25, tempMax: 185,
      stage: 'Station 2.2 – 2.5 · 低压转子 N1',
      desc: '位于风扇后方鹅颈收缩通道内的 3 级轴流增压压气机，与大风扇同轴等速旋转。包含进口整流导叶（IGV）及三级转子-静子叶栅，盘间连接鼓筒内置双刃迷宫封严齿，对核心机进气预增压以拓宽高压压气机稳定裕度。',
      bullets: ['鼓筒式盘间连接臂集成双刃迷宫篦齿封严（Labyrinth Knife Seals）', '28 片进口导叶与三级弯扭转子叶栅协同抑制进气畸变', '精确匹配高低压转子气动流量，防止急加减速喘振']
    },
    {
      id: 'hpc', code: 'MOD-03', name: '高压压气机与联动 VSV 机构', en: '6-Stage HPC & Active VSV',
      color: 0x4b89ac, badge: '#06b6d4', ex: -0.55, er: 0.48, matKey: 'superalloy',
      mat: '前级 Ti-6246 钛合金 / 后级 Inconel 718 镍基高温合金', tempBase: 160, tempMax: 640,
      stage: 'Station 2.5 – 3.0 · 高压转子 N2 (反向旋转)',
      desc: '核心机高压增压中枢，与低压转子采用现代反向旋转设计以减小陀螺力矩。6 级通道截面积逐级剧烈收敛，单独压比约 17:1，与风扇、增压级串联后全机总压比逾 40:1。前 3 级搭载实时可动可变静子叶片（VSV）机构：油门变化时，双侧液压作动筒推动 3 道联动钢环与 72 根摇臂，同步偏转 102 片静子叶片迎角！',
      bullets: ['动态可动 VSV 联动环 + 72 根摇臂，拉动油门可观察静子迎角实时偏转', '6 级鼓筒转子逐级压缩空气至 600℃ 以上高温高压状态', '反向旋转双转子气动布局，提升涡轮导向器进气效率']
    },
    {
      id: 'comb', code: 'MOD-04', name: '环形燃烧室与双油路喷嘴', en: 'Annular Combustor & Fuel',
      color: 0xd98a4e, badge: '#f97316', ex: 0.95, er: 0.62, matKey: 'combustor',
      mat: 'Haynes 188 高温合金 + 36 块激光微孔陶瓷隔热瓦 + TBC 涂层', tempBase: 420, tempMax: 1680,
      stage: 'Station 3.0 – 4.0 · 旋流稳定燃烧区',
      desc: '双环预混低污染环形燃烧室。高压煤油经主副双环燃油总管与 18 根金属编织软管注入 18 支锻造 90° 弯头雾化喷油嘴，配合双级轴向旋流杯形成 1700℃ 驻涡核心烈焰。火焰筒内壁镶嵌 36 块耐高温陶瓷隔热瓦（Effusion Tiles），两侧配备高能电容放电电嘴点火器（起动时可见真实蓝白电弧爆闪）。',
      bullets: ['18 支精雕锻造弯杆喷油嘴 + 36 颗安装法兰紧固螺栓 + 18 路编织供油支管', '内置 36 块多排发散冷却陶瓷隔热瓦与百叶窗气膜孔', '双支高能火花塞电嘴，支持“冷机点火序列”真实电弧闪烁与轰燃模拟']
    },
    {
      id: 'hpt', code: 'MOD-05', name: '单晶气冷高压涡轮组件', en: '2-Stage Single-Crystal HPT',
      color: 0x9c785c, badge: '#ef4444', ex: 2.05, er: 0.50, matKey: 'turbineHot',
      mat: 'CMSX-4 第二代单晶镍基超合金 + 气膜冷却与叶冠封严齿', tempBase: 520, tempMax: 1520,
      stage: 'Station 4.0 – 4.5 · 高压转子 N2',
      desc: '直面燃烧室出口逾 1550℃ 燃气冲击的极端热端组件。两级气膜冷却导向器与带叶冠双道封严篦齿的单晶涡轮叶片提取数万千瓦轴功驱动高压压气机；起飞满推力（TOGA）工况下可观察到高温叶片微弱的暗橙热辐射辉光。',
      bullets: ['无晶界单晶高温合金叶片，集成燕尾枞树形榫头与叶冠阻尼台', '满推力 TOGA 工况下真实模拟金属高温热辐射微光效应', '双粉末冶金涡轮盘由 16 颗耐热穿心长螺栓紧固锁定']
    },
    {
      id: 'lpt', code: 'MOD-06', name: '四级低压涡轮与后承力机匣', en: '4-Stage LPT & Rear Frame',
      color: 0x8d95a5, badge: '#a855f7', ex: 3.35, er: 0.52, matKey: 'turbineWarm',
      mat: 'Rene 80 镍基合金 / γ-TiAl 轻质钛铝金属间化合物叶片', tempBase: 380, tempMax: 960,
      stage: 'Station 4.5 – 5.0 · 低压转子 N1',
      desc: '4 级大膨胀比轴流低压涡轮与 12 支板涡轮后承力机匣（TRF）。流道大幅径向扩张以充分回收燃气余压余热，通过贯通式细长花键低压主轴驱动前端碳纤风扇。',
      bullets: ['后级采用轻质 γ-TiAl 钛铝合金带冠叶片，显著降低转子转动惯量', '4 级渐扩叶栅高效提取燃气能量并降低排气背压', '涡轮后承力框架（TRF）集成 #5 轴承腔支承与中心通气结构']
    },
    {
      id: 'shaft', code: 'MOD-07', name: '花键同心轴系、封严与五腔轴承', en: 'Splined Spools, Seals & Bearings',
      color: 0xdcb452, badge: '#eab308', ex: 0.0, er: 0.0, matKey: 'brassSteel',
      mat: '300M 超高强合金钢花键轴 / M50NiL 轴承钢 / 黄铜保持架', tempBase: 75, tempMax: 195,
      stage: '全轴心动力传输 · 行星差速滚动轴承与迷宫气封',
      desc: '完整复刻航空发动机核心传动链：低压主轴前后段加工有 24 齿渐开线花键与锁紧圆螺母；高压轴前端装有 24 齿精密主动锥齿轮，垂直啮合驱动径向传动轴（RDS）将动力引向底部齿轮箱；5 组主轴承按真实行星运动学（保持架差速公转 + 滚子高速自转）运行，前后均配有多刃迷宫篦齿封严环。',
      bullets: ['真实渐开线轴向花键段 + 锁紧螺母 + 6 道四刃迷宫篦齿封严环', '中央 90° 精密锥齿轮副啮合驱动竖直径向传动轴高速旋转', '5 组主轴承（内圈、外圈、黄铜保持架、70 颗差速公转自转钢珠/滚子、滑油嘴）']
    },
    {
      id: 'noz', code: 'MOD-08', name: '16瓣波瓣混合器与锯齿尾喷管', en: '16-Lobe Mixer & Chevron Nozzle',
      color: 0x9aa6b5, badge: '#64748b', ex: 4.85, er: 0.45, matKey: 'exhaust',
      mat: 'Inconel 625 高温合金（带热回火色泽） / CMC 陶瓷基尾锥', tempBase: 280, tempMax: 680,
      stage: 'Station 5.0 – 8.0 · 冷热掺混与降噪加速排气',
      desc: '16 瓣三维正弦波瓣混合器将内涵高温燃气与外涵冷空气深度交错混合，提升推进效率并削减峰值温度；核心喷口与外涵尾缘均配置顺流向微内折声学锯齿瓣（Chevrons），有效抑制喷流剪切层低频轰鸣噪声。',
      bullets: ['16 瓣三维曲面波瓣混合器，兼顾推力增益与排气降噪', '18 片顺流收敛锯齿喷口瓣 + 带尾部放气孔陶瓷基尾锥', '高推力工况下喷口下游呈现高速热膨胀流场结构']
    },
    {
      id: 'case', code: 'MOD-09', name: '短舱、可动反推力与鸥翼舱门', en: 'Nacelle, Working Reverser & Cowls',
      color: 0xe2e8f0, badge: '#475569', ex: 0.0, er: 1.75, matKey: 'nacelle',
      mat: '航空珠光碳纤短舱 / 镜面防冰钛唇口 / 铝合金反推阻流门', tempBase: -35, tempMax: 320,
      stage: '气动短舱、可动平移反推罩与鸥翼式检修舱门',
      desc: '具备两大真实可动航线功能：① 开启“反推力（REV）”时，6 支液压作动筒推动后段外短舱滑罩向后平移开启，露出 8 扇反推导流叶栅，同时外涵道内 12 块阻流门（Blocker Doors）向下翻转 54° 截断后向气流并向斜前方喷出制动！② 开启“鸥翼开舱”时，左右两侧大型短舱维护门绕顶部挂架铰链向上掀起 62° 并由液压撑杆支承，完整还原机务航线大修场景！',
      bullets: ['真可动平移外罩反推力系统：滑罩后移 + 6 支作动筒伸出 + 12 块阻流门翻转截流', '真可动鸥翼式机务开舱门：左右短舱整流罩绕挂架铰链掀起 62° 配液压撑杆', '镜面镀铬防冰进气唇口、蜂窝吸音衬层、分段核心机匣与高密六角法兰螺栓群']
    },
    {
      id: 'pipe', code: 'MOD-10', name: '附件齿轮箱、FADEC 与外部管网', en: 'AGB, FADEC & Fluid Dressings',
      color: 0xd96b27, badge: '#ea580c', ex: -0.2, er: 2.15, matKey: 'accessory',
      mat: '铸造铝镁齿轮箱 / 321 不锈钢引气波纹管 / 航空多色流体硬管', tempBase: 20, tempMax: 165,
      stage: '下部动力提取中心与全机机电液气控制网络',
      desc: '由旋转径向传动轴经下部锥齿轮副驱动弧形铸铝附件齿轮箱（AGB），集成散热翅片发电机（IDG）、空气涡轮起动机（ATS，冷机起动阶段首先驱动 N2 转子旋转）、高压燃油计量单元（HMU）、滑油泵、钛合金滑油箱与双通道 FADEC 电子控制器，并通过 18 条贴壁三维金属管路与 32 组双耳卡箍遍布核心机。',
      bullets: ['真实旋转径向传动轴与上下锥齿轮副直连驱动底部附件齿轮箱', '空气涡轮起动机（ATS）、散热翅片 IDG 发电机与双航插 FADEC 控制盒', '五/九级防冰环控不锈钢引气管、燃油/滑油/液压分色管路与双耳管夹']
    }
  ];

  const gById = {};
  GROUPS.forEach((g, i) => {
    g.i = i;
    g.visible = true;
    g.parts = [];
    g.subs = [];
    g.subMap = {};
    gById[g.id] = g;
  });

  const parts = [];
  const flanges = [];

  function add(gid, subName, name, geo, pos, quat, opts) {
    opts = opts || {};
    const g = gById[gid];
    let s = g.subMap[subName];
    if (!s) {
      s = { name: subName, g, parts: [] };
      g.subMap[subName] = s;
      g.subs.push(s);
    }
    const baseHex = opts.color !== undefined ? opts.color : g.color;
    const col = new THREE.Color(baseHex);
    if (opts.shade) col.multiplyScalar(opts.shade);

    const p = {
      g,
      sub: s,
      name,
      geo,
      matKey: opts.matKey || g.matKey,
      pos: pos.clone(),
      quat: quat ? quat.clone() : new Q(),
      spin: opts.spin || null,
      kin: opts.kin || null,         // special kinematic tag
      cowlSide: opts.cowlSide || 0,  // +1 right cowl door, -1 left cowl door
      th: opts.th || 0,
      rBase: opts.rBase || 0,
      ex: g.ex + (opts.dx || 0),
      er: (opts.erAbs !== undefined) ? opts.erAbs : g.er * (opts.erk !== undefined ? opts.erk : 1),
      cutaway: !!opts.cutaway,
      outerShell: !!opts.outerShell,
      axial: !!opts.axial,
      stationX: opts.stationX !== undefined ? opts.stationX : pos.x,
      bypassZone: !!opts.bypassZone,
      col,
      idx: parts.length,
      flatQ: new Q(),
      flatP: new V3(),
      flatS: 1
    };
    parts.push(p);
    g.parts.push(p);
    s.parts.push(p);
    return p;
  }

  function radial(gid, sub, name, geo, x, r, th, opts) {
    opts = opts || {};
    const q = qx(th);
    const pos = new V3(0, r, 0).applyQuaternion(q);
    pos.x = x;
    const finalQ = opts.q ? q.clone().multiply(opts.q) : q;
    return add(gid, sub, name, geo, pos, finalQ, Object.assign({ th, rBase: r, stationX: x }, opts));
  }

  function onAxis(gid, sub, name, geo, x, opts) {
    opts = opts || {};
    return add(gid, sub, name, geo, new V3(x, 0, 0), opts.q || new Q(), Object.assign({ axial: true, stationX: opts.stationX !== undefined ? opts.stationX : x }, opts));
  }

  function bladeRow(gid, sub, label, x, n, hub, span, bp, spin, dx, opts) {
    opts = opts || {};
    const pitchArc = (TAU * hub / n) * 0.86;
    const tipArc = (TAU * (hub + span) / n) * 0.92;
    const key = sub + '|' + span.toFixed(3) + '|' + n + '|' + JSON.stringify(bp);
    const geo = G(key, () => CAD.sculptedBlade(Object.assign({ span, pitchArc, tipArc }, bp)));
    for (let i = 0; i < n; i++) {
      const th = ((i + (opts.phase || 0)) / n) * TAU;
      const shade = (opts.shade || 1) * (0.97 + (i % 2) * 0.05);
      radial(gid, sub, label + ' #' + String(i + 1).padStart(2, '0'), geo, x, hub, th, Object.assign({}, opts, { spin, dx, shade }));
    }
  }

  // 4-Quadrant Shell Angles:
  // Q0 [0.18, 2.18] (right-upper front, sin>0) -> Cutaway sector & Right Gull-Wing Cowl (+1)
  // Q1 [2.18, Math.PI] (right-lower front, sin>0) -> Right Gull-Wing Cowl (+1)
  // Q2 [Math.PI, 4.95] (left-lower rear, sin<0) -> Left Gull-Wing Cowl (-1)
  // Q3 [4.95, TAU + 0.18] (left-upper & top pylon) -> split at TAU - 0.18 so top pylon stays fixed while left side opens!
  const Q_ANGLES = [
    [0.18, 2.18, true, +1],
    [2.18, Math.PI, false, +1],
    [Math.PI, 4.88, false, -1],
    [4.88, TAU - 0.18, false, -1],
    [TAU - 0.18, TAU + 0.18, false, 0] // Top narrow crown under pylon stays fixed!
  ];

  function shellProfile(x0, x1, roFn, riFn, flangeH, isInletLip) {
    const pr = [], S = 8, fw = 0.065;
    if (isInletLip) {
      const cx = x0 + 0.14;
      const rOut = roFn(cx), rIn = riFn(cx);
      const R = (rOut - rIn) * 0.5, rMid = rIn + R;
      for (let k = 0; k <= 10; k++) {
        const t = (k / 10) * Math.PI;
        pr.push([cx - R * Math.sin(t), rMid - R * Math.cos(t)]);
      }
      for (let i = 1; i <= S; i++) {
        const x = cx + (x1 - fw - cx) * (i / S);
        pr.push([x, roFn(x)]);
      }
      if (flangeH > 0) pr.push([x1 - fw, roFn(x1) + flangeH], [x1, roFn(x1) + flangeH]);
      else pr.push([x1, roFn(x1)]);
      pr.push([x1, riFn(x1)]);
      for (let i = S - 1; i >= 1; i--) {
        const x = cx + (x1 - cx) * (i / S);
        pr.push([x, riFn(x)]);
      }
      return pr;
    }
    pr.push([x0, riFn(x0)]);
    if (flangeH > 0) pr.push([x0, roFn(x0) + flangeH], [x0 + fw, roFn(x0) + flangeH]);
    else pr.push([x0, roFn(x0)]);
    for (let i = 0; i <= S; i++) {
      const x = (x0 + fw) + (x1 - 2 * fw - x0) * (i / S);
      pr.push([x, roFn(x)]);
    }
    if (flangeH > 0) pr.push([x1 - fw, roFn(x1) + flangeH], [x1, roFn(x1) + flangeH]);
    else pr.push([x1, roFn(x1)]);
    pr.push([x1, riFn(x1)]);
    for (let i = S; i >= 1; i--) {
      const x = x0 + (x1 - x0) * (i / S);
      pr.push([x, riFn(x)]);
    }
    return pr;
  }

  function addSegmentedShell(gid, sub, labelPrefix, prof, opts) {
    opts = opts || {};
    Q_ANGLES.forEach((qa, qi) => {
      const a0 = qa[0], a1 = qa[1], isCut = qa[2], cSide = opts.hingedCowl ? qa[3] : 0;
      const aMid = (a0 + a1) * 0.5;
      const geo = CAD.revolveX(prof, { seg: isCut ? 24 : 16, p0: a0, p1: a1, capEnds: true, uvTileV: 2, uvTileU: 2 });
      add(gid, sub, labelPrefix + ' S' + (qi + 1), geo, new V3(0, 0, 0), new Q(), Object.assign({}, opts, {
        th: aMid,
        cowlSide: cSide,
        cutaway: opts.cutaway !== false && isCut,
        outerShell: opts.outerShell !== false,
        shade: (opts.shade || 1) * (0.98 + (qi % 2) * 0.03)
      }));
    });
  }

  // ==========================================================================
  // 1. CARBON-TITANIUM FAN & INTAKE SPLITTER MODULE (MOD-01)
  // ==========================================================================
  {
    const spProf = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18, x = -4.02 + 0.94 * t;
      const r = 0.59 * Math.pow(Math.max(0, 1 - Math.pow((x + 3.08) / 0.94, 2)), 0.56);
      spProf.push([x, r]);
    }
    spProf.push([-3.08, 0.14], [-3.22, 0.14]);
    const spGeo = G('spinnerUlt', () => {
      const g = CAD.revolveX(spProf, { seg: 64 });
      const pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
        const u = Math.atan2(pz, py) / TAU + 0.5;
        const v = Math.max(0, Math.min(1, (-3.08 - px) / 0.94));
        uv.setXY(i, u, 1 - v);
      }
      uv.needsUpdate = true;
      return g;
    });
    onAxis('fan', '防冰螺旋整流鼻锥', '风扇防冰整流鼻锥', spGeo, 0, {
      spin: 'n1', matKey: 'spinner', color: 0xffffff, dx: -0.45, stationX: -3.6
    });

    const spBolt = G('spBolt', () => CAD.hexFlangeBolt(0.08, 0.019));
    for (let i = 0; i < 12; i++) {
      radial('fan', '防冰螺旋整流鼻锥', '鼻锥紧固法兰螺栓 #' + String(i + 1).padStart(2, '0'), spBolt, -3.10, 0.52, (i / 12) * TAU, {
        spin: 'n1', dx: -0.32, color: 0xcbd5e1, erk: 0.25, stationX: -3.1
      });
    }

    onAxis('fan', '风扇轮盘总成', '整体钛合金风扇轮盘', G('fanDiskPro', () => CAD.revolveX([
      [-3.14, 0.15], [-3.14, 0.58], [-2.82, 0.61], [-2.82, 0.50],
      [-2.68, 0.46], [-2.68, 0.22], [-2.55, 0.22], [-2.55, 0.15]
    ], { seg: 56 })), 0, { spin: 'n1', color: 0xaab8c8, stationX: -2.95 });

    onAxis('fan', '风扇轮盘总成', '风扇前燕尾锁紧压环', G('fanRetRing', () => CAD.revolveX([
      [-3.18, 0.44], [-3.18, 0.57], [-3.13, 0.57], [-3.13, 0.44]
    ], { seg: 48 })), 0, { spin: 'n1', dx: -0.18, color: 0xc4d0de, stationX: -3.15 });

    onAxis('fan', '风扇轮盘总成', '风扇盘后增压锥鼓', G('fanRearCone', () => CAD.revolveX([
      [-2.84, 0.49], [-2.84, 0.55], [-2.12, 0.53], [-2.12, 0.47]
    ], { seg: 48 })), 0, { spin: 'n1', dx: 0.15, color: 0x8f9fb2, stationX: -2.5 });

    // 22 Carbon-Fiber + Polished Titanium Leading-Edge Sheathed Wide-Chord Fan Blades!
    bladeRow('fan', '碳纤钛包边风扇叶片', '碳纤钛包边宽弦风扇叶片', -2.98, 22, 0.60, 1.56, {
      c0: 0.46, c1: 0.76, t: 0.072, cam: 0.055, tw0: 1.02, tw1: 0.32,
      sweep: 0.35, sCurve: true, lean: 0.06, dovetail: true, platH: 0.032, ns: 16
    }, 'n1', 0, { color: 0xffffff, matKey: 'carbonBlade' });

    const ogvHub = coreR(-2.12) + 0.05;
    const ogvSpan = nacR(-2.12) - ogvHub - 0.02;
    bladeRow('fan', '外涵出口导叶 (OGV)', '外涵出口整流导叶', -2.12, 40, ogvHub, ogvSpan, {
      c0: 0.28, c1: 0.30, t: 0.085, cam: 0.11, tw0: -0.24, tw1: -0.16,
      tipShroud: true, ns: 10
    }, null, 0.22, { color: 0xc2cedc, bypassZone: true });

    addSegmentedShell('fan', '分流环与中介支板', '内外涵分流鼻环', shellProfile(-2.52, -1.96, x => coreR(x) + 0.04, x => coreR(x) - 0.03, 0, true), {
      color: 0xa2b1c2, dx: 0.12, erk: 0.55, stationX: -2.25
    });
    bladeRow('fan', '分流环与中介支板', '中介机匣承力支板', -1.88, 8, hubR(-1.88), coreR(-1.88) - hubR(-1.88), {
      c0: 0.24, c1: 0.24, t: 0.14, cam: 0.0, tw0: 0, tw1: 0, tipShroud: true, ns: 6
    }, null, 0.28, { color: 0x8d9dae, erk: 0.35 });
  }

  // ==========================================================================
  // 2. LOW-PRESSURE COMPRESSOR / 3-STAGE BOOSTER (MOD-02)
  // ==========================================================================
  {
    const xIgv = -2.32, hIgv = hubR(xIgv);
    bladeRow('lpc', '进口整流导叶 (IGV)', 'LPC 进口导叶', xIgv, 28, hIgv, coreR(xIgv) - hIgv - 0.02, {
      c0: 0.16, c1: 0.16, t: 0.085, cam: 0.09, tw0: 0.28, tw1: 0.18, tipShroud: true, ns: 8
    }, null, -0.12, { color: 0x8faac8 });

    for (let s = 0; s < 3; s++) {
      const x = -1.62 + 0.36 * s, xs = x + 0.18;
      const h = hubR(x), hs = hubR(xs);
      const nR = 26 + s * 2, nS = 28 + s * 2;
      onAxis('lpc', '第 ' + (s + 1) + ' 级转子与叶片', 'LPC 第' + (s + 1) + '级带篦齿转子盘',
        G('lpcDisk' + s, () => CAD.revolveX(CAD.rotorDiskProfile(0.14, h, 0.18, true), { seg: 48 })),
        x, { spin: 'n1', dx: s * 0.12, color: 0x7093b8 }
      );
      bladeRow('lpc', '第 ' + (s + 1) + ' 级转子与叶片', 'LPC 第' + (s + 1) + '级转子叶片', x, nR, h, coreR(x) - h - 0.022, {
        c0: 0.18, c1: 0.16, t: 0.08, cam: 0.075, tw0: 0.88, tw1: 0.44, dovetail: true, ns: 9
      }, 'n1', s * 0.12, { color: 0x8cb2d9 });

      bladeRow('lpc', '第 ' + (s + 1) + ' 级静子叶栅', 'LPC 第' + (s + 1) + '级静子叶片', xs, nS, hs, coreR(xs) - hs - 0.01, {
        c0: 0.14, c1: 0.14, t: 0.08, cam: 0.085, tw0: -0.58, tw1: -0.32, tipShroud: true, ns: 8
      }, null, s * 0.12 + 0.05, { color: 0x6c8cae });
    }
  }

  // ==========================================================================
  // 3. 6-STAGE HIGH-PRESSURE COMPRESSOR & ACTIVE VSV LINKAGE (MOD-03)
  // ==========================================================================
  {
    for (let s = 0; s < 6; s++) {
      const x = -0.52 + 0.36 * s, xs = x + 0.18;
      const h = hubR(x), hs = hubR(xs);
      const nR = 32 + s * 2, nS = 32 + s * 2;
      const stageShade = 1 - s * 0.035;
      onAxis('hpc', '第 ' + (s + 1) + ' 级高压转子', 'HPC 第' + (s + 1) + '级转子轮盘',
        G('hpcDisk' + s, () => CAD.revolveX(CAD.rotorDiskProfile(0.115, h, 0.275, s < 5), { seg: 48 })),
        x, { spin: 'n2', dx: s * 0.14, color: 0x4b7d9e, shade: stageShade }
      );
      bladeRow('hpc', '第 ' + (s + 1) + ' 级高压转子', 'HPC 第' + (s + 1) + '级转子叶片', x, nR, h, coreR(x) - h - 0.018, {
        c0: 0.13 - s * 0.004, c1: 0.11 - s * 0.004, t: 0.082, cam: 0.075, tw0: 0.88, tw1: 0.48, dovetail: true, ns: 8
      }, 'n2', s * 0.14, { color: 0x62a0be, shade: stageShade });

      // Stages 1..3 Stator Vanes actively pitch about their radial Y-axis with VSV linkage!
      bladeRow('hpc', '第 ' + (s + 1) + ' 级高压静子', 'HPC 第' + (s + 1) + '级' + (s < 3 ? '可变静子叶片' : '静子叶片'), xs, nS, hs, coreR(xs) - hs - 0.008, {
        c0: 0.105 - s * 0.003, c1: 0.105 - s * 0.003, t: 0.08, cam: 0.08, tw0: -0.56, tw1: -0.34, tipShroud: s >= 3, ns: 8
      }, null, s * 0.14 + 0.06, { color: 0x4f829d, shade: stageShade, kin: s < 3 ? 'vsvVane' : null });

      if (s < 3) {
        const rRing = coreR(xs) + 0.115;
        onAxis('hpc', 'VSV 可变静子联动机构', 'VSV 第' + (s + 1) + '级联动钢环',
          G('vsvRing' + s, () => new THREE.TorusGeometry(rRing, 0.016, 10, 64).rotateY(Math.PI / 2)),
          xs - 0.09, { dx: s * 0.14, color: 0xe2b454, erk: 1.15, kin: 'vsvRing' }
        );
        const armGeo = G('vsvArm', () => CAD.vsvLeverArm());
        for (let k = 0; k < 24; k++) {
          const th = (k / 24) * TAU;
          const inCut = th > 0.18 && th < 2.18;
          radial('hpc', 'VSV 可变静子联动机构', 'VSV 调节摇臂 S' + (s + 1) + '-' + String(k + 1).padStart(2, '0'),
            armGeo, xs, coreR(xs) + 0.055, th, {
              dx: s * 0.14, color: 0xd5dfeb, erk: 1.15, cutaway: inCut, kin: 'vsvArm'
            }
          );
        }
      }
    }
    const vsvAct = G('vsvActuator', () => CAD.finnedAccessoryCylinder(0.68, 0.065, 5));
    [2.35, 5.15].forEach((ang, idx) => {
      radial('hpc', 'VSV 可变静子联动机构', 'VSV 液压伺服作动筒 #' + (idx + 1), vsvAct, 0.05, coreR(0.05) + 0.19, ang, {
        color: 0xd97706, erk: 1.45, dx: 0.1
      });
    });
  }

  // ==========================================================================
  // 4. ANNULAR COMBUSTOR, CERAMIC EFFUSION TILES & 18 FUEL NOZZLES (MOD-04)
  // ==========================================================================
  {
    const outerLinerProf = [
      [2.04, 0.78], [2.35, 0.81], [2.35, 0.79], [2.72, 0.76], [2.72, 0.74],
      [3.06, 0.72], [3.06, 0.695], [2.70, 0.715], [2.33, 0.765], [2.04, 0.755]
    ];
    addSegmentedShell('comb', '气膜冷却环形火焰筒', '燃烧室外环火焰筒', outerLinerProf, {
      color: 0xd4844a, matKey: 'combustorLiner', erk: 0.55, outerShell: false, stationX: 2.55
    });

    const innerLinerProf = [
      [2.04, 0.53], [2.45, 0.50], [3.06, 0.48], [3.06, 0.505], [2.45, 0.525], [2.04, 0.555]
    ];
    addSegmentedShell('comb', '气膜冷却环形火焰筒', '燃烧室内环火焰筒', innerLinerProf, {
      color: 0xc97840, matKey: 'combustorLiner', cutaway: false, outerShell: false, erk: 0.30, stationX: 2.55
    });

    addSegmentedShell('comb', '气膜冷却环形火焰筒', '火焰筒头部隔热穹顶', [
      [1.98, 0.53], [1.98, 0.80], [2.05, 0.80], [2.05, 0.53]
    ], { color: 0xb56935, cutaway: false, outerShell: false, dx: -0.15, erk: 0.35, stationX: 2.02 });

    // 36 Ceramic Matrix Effusion Heat-Shield Tiles lining the inner combustor wall!
    const tileGeo = G('effusionTile', () => CAD.xf(new THREE.BoxGeometry(0.42, 0.016, 0.14), g => g.translate(0, 0.01, 0)));
    for (let ring = 0; ring < 2; ring++) {
      const tx = 2.30 + ring * 0.46, tr = 0.525 - ring * 0.02;
      for (let i = 0; i < 18; i++) {
        const th = (i / 18) * TAU;
        radial('comb', '陶瓷发散冷却隔热瓦', '陶瓷热障隔热瓦 #' + String(ring * 18 + i + 1).padStart(2, '0'),
          tileGeo, tx, tr, th, { color: 0xe7d8c5, matKey: 'combustorLiner', erk: 0.36, stationX: tx }
        );
      }
    }

    onAxis('comb', '双环燃油分配总管', '主油路环形分配总管',
      G('fuelManifold1', () => new THREE.TorusGeometry(0.96, 0.024, 12, 80).rotateY(Math.PI / 2)),
      1.86, { color: 0xc83228, dx: -0.32, erk: 1.25, stationX: 1.86 }
    );
    onAxis('comb', '双环燃油分配总管', '副油路环形分配总管',
      G('fuelManifold2', () => new THREE.TorusGeometry(0.99, 0.018, 10, 80).rotateY(Math.PI / 2)),
      1.94, { color: 0xd97724, dx: -0.28, erk: 1.30, stationX: 1.94 }
    );

    const swirlerGeo = G('swirlerPro', () => CAD.revolveX([
      [-0.065, 0.036], [-0.065, 0.088], [0.02, 0.115], [0.075, 0.105], [0.075, 0.055], [0.01, 0.036]
    ], { seg: 24 }));
    const nozGeo = G('fuelNozzlePro', () => CAD.sculptedFuelNozzle());
    const nozBoltGeo = G('nozBossBolt', () => CAD.xf(CAD.hexFlangeBolt(0.055, 0.013), g => g.rotateZ(Math.PI / 2)));
    const pigtailGeo = G('fuelPigtailPro', () => {
      const c = new THREE.CatmullRomCurve3([
        new V3(-0.08, 0.30, 0.0),
        new V3(-0.13, 0.33, 0.05),
        new V3(-0.12, 0.37, 0.11),
        new V3(-0.06, 0.34, 0.14)
      ]);
      const tube = new THREE.TubeGeometry(c, 20, 0.011, 8, false);
      const nutA = CAD.xf(new THREE.CylinderGeometry(0.020, 0.020, 0.025, 6), g => { g.rotateZ(Math.PI / 2); g.translate(-0.08, 0.30, 0); });
      const nutB = CAD.xf(new THREE.CylinderGeometry(0.020, 0.020, 0.025, 6), g => { g.translate(-0.06, 0.34, 0.14); });
      return CAD.mergeGeos([tube, nutA, nutB]);
    });

    for (let i = 0; i < 18; i++) {
      const th = (i / 18) * TAU;
      const num = String(i + 1).padStart(2, '0');
      radial('comb', '双级轴向旋流杯', '燃烧室头部旋流器 #' + num, swirlerGeo, 2.04, 0.665, th, {
        dx: -0.18, color: 0xe09a5c, erk: 0.45, stationX: 2.06
      });
      radial('comb', '锻造弯头喷油嘴总成', '高压雾化喷油嘴 #' + num, nozGeo, 1.98, 0.665, th, {
        dx: -0.28, color: 0xd0d8e2, matKey: 'steel', erk: 1.18, stationX: 1.98
      });
      // 2 Mounting Flange Bolts per Fuel Nozzle Boss (36 precision bolts)
      [-0.036, 0.036].forEach((ox, bi) => {
        radial('comb', '锻造弯头喷油嘴总成', '喷油嘴法兰螺栓 #' + num + '-' + (bi + 1), nozBoltGeo, 1.98 + ox, 0.91, th, {
          dx: -0.28, color: 0x94a3b8, matKey: 'steel', erk: 1.24, stationX: 1.98
        });
      });
      radial('comb', '喷油嘴供油支路', '喷油嘴供油支路 ' + (i + 1), pigtailGeo, 1.98, 0.665, th, {
        dx: -0.34, color: 0xe2a856, matKey: 'brassSteel', erk: 1.32, stationX: 1.92
      });
    }

    const ignGeo = G('igniterPro', () => CAD.mergeGeos([
      CAD.xf(new THREE.CylinderGeometry(0.024, 0.018, 0.28, 12), g => g.translate(0, 0.14, 0)),
      CAD.xf(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 6), g => g.translate(0, 0.22, 0)),
      CAD.xf(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 12), g => { g.rotateZ(0.6); g.translate(-0.025, 0.29, 0); })
    ]));
    [1.65, 4.95].forEach((ang, k) => {
      radial('comb', '高能电嘴点火系统', '高能电嘴点火器 #' + (k + 1), ignGeo, 2.26, 0.78, ang, {
        dx: -0.05, color: 0xe5e7eb, erk: 1.35, stationX: 2.26
      });
    });
  }

  // ==========================================================================
  // 5. 2-STAGE SINGLE-CRYSTAL HIGH-PRESSURE TURBINE (MOD-05)
  // ==========================================================================
  {
    for (let s = 0; s < 2; s++) {
      const xn = 3.16 + 0.48 * s, xr = xn + 0.23;
      const hn = hubR(xn), hr = hubR(xr);
      bladeRow('hpt', '第 ' + (s + 1) + ' 级气冷导向器', 'HPT 第' + (s + 1) + '级导向叶片', xn, 24 + s * 2, hn + 0.02, coreR(xn) - hn - 0.025, {
        c0: 0.175, c1: 0.19, t: 0.145, cam: 0.23, tw0: 0.62, tw1: 0.40, tipShroud: true, ns: 10
      }, null, s * 0.18, { color: 0xa68265 });

      onAxis('hpt', '第 ' + (s + 1) + ' 级单晶涡轮转子', 'HPT 第' + (s + 1) + '级粉末合金涡轮盘',
        G('hptDisk' + s, () => CAD.revolveX(CAD.rotorDiskProfile(0.165, hr + 0.015, 0.275, s === 0), { seg: 52 })),
        xr, { spin: 'n2', dx: s * 0.18, color: 0x8a6d56 }
      );
      bladeRow('hpt', '第 ' + (s + 1) + ' 级单晶涡轮转子', 'HPT 第' + (s + 1) + '级带冠单晶叶片', xr, 32 + s * 2, hr + 0.015, coreR(xr) - hr - 0.038, {
        c0: 0.155, c1: 0.15, t: 0.14, cam: 0.28, tw0: -0.72, tw1: -0.36,
        dovetail: true, tipShroud: true, sealFins: true, ns: 10
      }, 'n2', s * 0.18, { color: 0xb08b6d });
    }
    const tieBolt = G('hptTieBolt', () => CAD.hexFlangeBolt(0.32, 0.020));
    for (let i = 0; i < 16; i++) {
      radial('hpt', '涡轮盘间紧固组件', 'HPT 盘间穿心螺栓 #' + String(i + 1).padStart(2, '0'), tieBolt, 3.63, 0.41, (i / 16) * TAU, {
        spin: 'n2', dx: 0.09, color: 0xd4b483, erk: 0.2
      });
    }
  }

  // ==========================================================================
  // 6. 4-STAGE LOW-PRESSURE TURBINE & TURBINE REAR FRAME (MOD-06)
  // ==========================================================================
  {
    for (let s = 0; s < 4; s++) {
      const xn = 4.14 + 0.46 * s, xr = xn + 0.22;
      const hn = hubR(xn), hr = hubR(xr);
      const nN = 28 + s * 2, nR = 32 + s * 2;
      bladeRow('lpt', '第 ' + (s + 1) + ' 级低压涡轮', 'LPT 第' + (s + 1) + '级导向叶片', xn, nN, hn, coreR(xn) - hn - 0.01, {
        c0: 0.17, c1: 0.19, t: 0.13, cam: 0.20, tw0: 0.58, tw1: 0.38, tipShroud: true, ns: 9
      }, null, s * 0.16, { color: 0x8690a0 });

      onAxis('lpt', '第 ' + (s + 1) + ' 级低压涡轮', 'LPT 第' + (s + 1) + '级涡轮盘',
        G('lptDisk' + s, () => CAD.revolveX(CAD.rotorDiskProfile(0.15, hr + 0.01, 0.165, s < 3), { seg: 48 })),
        xr, { spin: 'n1', dx: s * 0.16, color: 0x768192 }
      );
      bladeRow('lpt', '第 ' + (s + 1) + ' 级低压涡轮', 'LPT 第' + (s + 1) + '级带冠涡轮叶片', xr, nR, hr + 0.01, coreR(xr) - hr - 0.032, {
        c0: 0.165, c1: 0.18, t: 0.125, cam: 0.24, tw0: -0.68, tw1: -0.38,
        dovetail: true, tipShroud: true, sealFins: true, ns: 10
      }, 'n1', s * 0.16, { color: 0x9aa4b4 });
    }
    onAxis('lpt', '涡轮后承力框架 (TRF)', '涡轮后承力机匣内毂', G('trfHub', () => CAD.revolveX([
      [5.96, 0.26], [5.96, 0.62], [6.28, 0.58], [6.28, 0.26]
    ], { seg: 48 })), 0, { dx: 0.72, color: 0x6e7888, stationX: 6.12 });
    bladeRow('lpt', '涡轮后承力框架 (TRF)', 'TRF 排气承力支板', 6.12, 12, 0.59, coreR(6.12) - 0.59, {
      c0: 0.28, c1: 0.28, t: 0.14, cam: 0.05, tw0: -0.12, tw1: -0.05, tipShroud: true, ns: 6
    }, null, 0.72, { color: 0x7d8797, erk: 0.35 });
  }

  // ==========================================================================
  // 7. SPLINED SHAFTS, BEVEL GEARBOX TAKEOFF, LABYRINTH SEALS & 5 BEARINGS (MOD-07)
  // ==========================================================================
  {
    onAxis('shaft', '双同心高低压花键轴', '贯通式低压转子主轴 (LP Shaft)', G('lpShaftPro', () => CAD.revolveX([
      [-3.18, 0.0], [-3.18, 0.145], [-2.50, 0.155], [-2.35, 0.138],
      [4.15, 0.138], [4.30, 0.165], [5.95, 0.165], [6.10, 0.12], [6.10, 0.0]
    ], { seg: 48 })), 0, { spin: 'n1', color: 0xdab250, stationX: 1.2 });

    // Machined 24-Tooth Involute Spline Sleeves + Forward Shaft Locknut!
    onAxis('shaft', '双同心高低压花键轴', '风扇端 24 齿渐开线花键套',
      G('lpSplineFwd', () => CAD.splinedShaftSection(0.42, 0.156, 0.184, 24)),
      -2.92, { spin: 'n1', color: 0xcbd5e1, matKey: 'steel', dx: -0.22 }
    );
    onAxis('shaft', '双同心高低压花键轴', '低压涡轮端渐开线花键套',
      G('lpSplineAft', () => CAD.splinedShaftSection(0.55, 0.166, 0.194, 24)),
      5.15, { spin: 'n1', color: 0xcbd5e1, matKey: 'steel', dx: 0.25 }
    );
    onAxis('shaft', '双同心高低压花键轴', '风扇主轴防松锁紧大圆螺母',
      G('lpLockNut', () => CAD.splinedShaftSection(0.11, 0.175, 0.215, 12)),
      -3.16, { spin: 'n1', color: 0xeab308, dx: -0.35 }
    );

    onAxis('shaft', '双同心高低压花键轴', '大直径空心高压主轴 (HP Shaft)', G('hpShaftPro', () => CAD.revolveX([
      [-0.96, 0.195], [-0.96, 0.275], [1.65, 0.275], [1.85, 0.315],
      [3.15, 0.315], [3.35, 0.275], [4.02, 0.275], [4.02, 0.195]
    ], { seg: 52 })), 0, { spin: 'n2', color: 0x9fb4c7, matKey: 'steel', dx: 0.08, stationX: 1.8 });

    // Central 90-Degree Bevel Gear Mesh (HP Spool Bevel Crown + Vertical RDS Pinion!)
    onAxis('shaft', '中央锥齿轮动力提取副', '高压轴 24 齿主动锥齿轮',
      G('hpBevelGear', () => CAD.machinedBevelGear(0.36, 0.27, 0.12, 24, false)),
      -0.92, { spin: 'n2', color: 0xe2b857, dx: -0.08 }
    );
    add('shaft', '中央锥齿轮动力提取副', '径向传动上从动锥齿轮',
      G('rdsBevelTop', () => CAD.machinedBevelGear(0.24, 0.055, 0.09, 20, true)),
      new V3(-0.92, -0.34, 0), new Q(), { th: Math.PI, kin: 'rdsSpin', color: 0xd4a442, erAbs: 0.65, stationX: -0.92 }
    );

    // 6 Multi-Fin Knife-Edge Labyrinth Air/Oil Sump Seal Rings!
    [[-2.52, 0.155, 'n1'], [-1.96, 0.155, 'n1'], [-0.56, 0.275, 'n2'], [1.75, 0.275, 'n2'], [3.82, 0.275, 'n2'], [5.72, 0.165, 'n1']].forEach((ls, li) => {
      onAxis('shaft', '多刃迷宫篦齿封严环', '轴承腔四刃迷宫气封环 #' + (li + 1),
        G('labSeal' + li, () => CAD.labyrinthSealRing(ls[1], ls[1] + 0.028, 0.14, 4)),
        ls[0], { spin: ls[2], color: 0xd8c394, dx: 0.02 }
      );
    });

    addSegmentedShell('shaft', '轴承座承力锥壳', '前轴承腔圆锥支承壳', [
      [-2.78, 0.28], [-2.78, 0.32], [-1.92, 0.51], [-1.92, 0.47]
    ], { color: 0x8d9aa8, matKey: 'steel', outerShell: false, erk: 0.25, stationX: -2.35 });

    addSegmentedShell('shaft', '轴承座承力锥壳', '高压前轴承支承座锥', [
      [-1.12, 0.50], [-1.12, 0.46], [-0.74, 0.38], [-0.74, 0.42]
    ], { color: 0x8d9aa8, matKey: 'steel', outerShell: false, erk: 0.25, stationX: -0.92 });

    // 5 Complete Precision Main Bearings with True Epicyclic Roller Kinematics!
    const BEARINGS = [
      { x: -2.72, ri: 0.155, spin: 'n1', ball: true, code: '#1 风扇主推力球轴承' },
      { x: -1.82, ri: 0.155, spin: 'n1', ball: false, code: '#2 低压前滚柱轴承' },
      { x: -0.72, ri: 0.275, spin: 'n2', ball: true, code: '#3 高压前推力球轴承' },
      { x: 3.98, ri: 0.275, spin: 'n2', ball: false, code: '#4 高压后滚柱轴承' },
      { x: 5.92, ri: 0.165, spin: 'n1', ball: false, code: '#5 低压后滚柱轴承' }
    ];
    const ballGeo = G('brgBall', () => new THREE.SphereGeometry(0.052, 16, 12));
    const rollerGeo = G('brgRoller', () => CAD.xf(new THREE.CylinderGeometry(0.048, 0.048, 0.11, 16), g => g.rotateZ(Math.PI / 2)));
    const oilJetGeo = G('oilJet', () => CAD.mergeGeos([
      CAD.xf(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), g => { g.rotateZ(0.4); g.translate(-0.08, 0.06, 0); }),
      CAD.xf(new THREE.ConeGeometry(0.018, 0.04, 8), g => { g.rotateZ(-Math.PI / 2); g.translate(-0.01, 0.01, 0); })
    ]));

    BEARINGS.forEach((b, k) => {
      const rElem = 0.052, ro = b.ri + rElem * 2 + 0.056, w = 0.19;
      onAxis('shaft', b.code, b.code + ' · 内圈', G('biPro' + k, () => CAD.revolveX([
        [-w * 0.5, b.ri], [-w * 0.5, b.ri + 0.032], [-w * 0.2, b.ri + 0.022],
        [w * 0.2, b.ri + 0.022], [w * 0.5, b.ri + 0.032], [w * 0.5, b.ri]
      ], { seg: 44 })), b.x, { spin: b.spin, color: 0xcbd5e1, matKey: 'steel' });

      onAxis('shaft', b.code, b.code + ' · 外圈', G('boPro' + k, () => CAD.revolveX([
        [-w * 0.5, ro - 0.032], [-w * 0.5, ro + 0.022], [w * 0.5, ro + 0.022], [w * 0.5, ro - 0.032]
      ], { seg: 44 })), b.x, { color: 0x94a3b8, matKey: 'steel' });

      onAxis('shaft', b.code, b.code + ' · 黄铜实体保持架',
        G('bCage' + k, () => CAD.bearingCage(b.ri + 0.026, ro - 0.026, w * 0.86, 14)),
        b.x, { spin: b.spin, kin: 'epiCage', color: 0xdcb14a }
      );

      const rPitch = (b.ri + ro) * 0.5;
      for (let i = 0; i < 14; i++) {
        const th = (i / 14) * TAU;
        radial('shaft', b.code, b.code + (b.ball ? ' · 钢珠 #' : ' · 滚子 #') + String(i + 1).padStart(2, '0'),
          b.ball ? ballGeo : rollerGeo, b.x, rPitch, th,
          { spin: b.spin, kin: b.ball ? 'epiBall' : 'epiRoller', color: 0xe2e8f0, matKey: 'chrome', erAbs: 0.35 }
        );
      }
      radial('shaft', b.code, b.code + ' · 滑油喷射润滑嘴', oilJetGeo, b.x - 0.14, ro, 4.5, {
        color: 0xeab308, erAbs: 0.45
      });
    });
  }

  // ==========================================================================
  // 8. 3D 16-LOBE EXHAUST MIXER, CHEVRON NOZZLE & TAIL CONE (MOD-08)
  // ==========================================================================
  {
    Q_ANGLES.forEach((qa, qi) => {
      const geo = G('mixerQ' + qi, () => CAD.lobedMixer(6.18, 6.92, 0.705, 0.03, 0.10, 16, 0.018, qa[0], qa[1]));
      add('noz', '三维波瓣排气混合器', '16瓣波瓣混合器扇段 S' + (qi + 1), geo, new V3(0, 0, 0), new Q(), {
        th: (qa[0] + qa[1]) * 0.5, cutaway: qa[2], outerShell: false, color: 0xa69f98, dx: -0.15, erk: 0.45, stationX: 6.55
      });
    });

    addSegmentedShell('noz', '核心排气喷管与锯齿', '核心尾喷管收敛段',
      shellProfile(6.24, 7.18, x => coreR(x) + 0.045, x => coreR(x), 0, false),
      { color: 0x8f9ba8, erk: 0.55, stationX: 6.75 }
    );

    const rC0 = coreR(7.18) + 0.022, rC1 = rC0 - 0.08;
    const coreChev = G('coreChevronPro', () => CAD.sculptedChevron(0.42, (TAU / 18) * 0.48, rC0, rC1, 0.018));
    for (let i = 0; i < 18; i++) {
      const th = (i / 18) * TAU;
      const inCut = th > 0.18 && th < 2.18;
      radial('noz', '核心排气喷管与锯齿', '核心降噪锯齿瓣 #' + String(i + 1).padStart(2, '0'), coreChev, 7.16, rC0, th, {
        color: 0xaab5c2, dx: 0.28, erk: 0.55, cutaway: inCut, stationX: 7.35
      });
    }

    const plugProf = [[6.18, 0.12], [6.18, 0.59]];
    for (let i = 1; i <= 22; i++) {
      const t = i / 22, x = 6.18 + 2.22 * t;
      plugProf.push([x, Math.max(0.045, 0.59 * Math.pow(1 - Math.pow(t, 1.72), 0.58))]);
    }
    plugProf.push([8.40, 0.025], [8.15, 0.025], [8.15, 0.0]);
    onAxis('noz', '中心排气尾锥', '耐高温中心排气尾锥', G('tailPlugPro', () => CAD.revolveX(plugProf, { seg: 56 })), 0, {
      color: 0x7d8998, dx: 0.45, stationX: 7.2
    });
  }

  // ==========================================================================
  // 9. NACELLE, WORKING TRANSLATING THRUST REVERSER & GULL-WING COWLS (MOD-09)
  // ==========================================================================
  {
    addSegmentedShell('case', '镜面防冰进气前唇口', '钛铬防冰进气道唇口',
      shellProfile(-4.02, -3.32, x => nacR(x) + 0.11, x => nacR(x) - 0.02, 0.04, true),
      { color: 0xeef3f8, matKey: 'chrome', dx: -0.45, erk: 0.95, bypassZone: true, stationX: -3.7 }
    );

    addSegmentedShell('case', '吸音内衬与包容机匣', '前风扇蜂窝吸音衬层',
      shellProfile(-3.32, -2.45, x => nacR(x) + 0.025, x => nacR(x) - 0.025, 0, false),
      { color: 0x64748b, matKey: 'acousticLiner', dx: -0.25, erk: 0.88, bypassZone: true, stationX: -2.9 }
    );

    // Forward & Mid Nacelle Cowl Doors (Gull-Wing Hinged at Top Pylon!)
    addSegmentedShell('case', '鸥翼式前风扇维护舱门', '前风扇铰链短舱门',
      shellProfile(-3.32, -0.85, x => nacR(x) + 0.105, x => nacR(x) + 0.02, 0.035, false),
      { color: 0xc8d3e0, matKey: 'nacelle', hingedCowl: true, dx: -0.22, erk: 1.05, bypassZone: true, stationX: -2.1 }
    );
    addSegmentedShell('case', '鸥翼式前风扇维护舱门', '中前段外涵固定罩',
      shellProfile(-0.85, 0.45, x => nacR(x) + 0.105, x => nacR(x) + 0.02, 0.035, false),
      { color: 0xc4cfdc, matKey: 'nacelle', hingedCowl: true, dx: -0.05, erk: 1.05, bypassZone: true, stationX: -0.2 }
    );

    // WORKING TRANSLATING THRUST-REVERSER SLEEVE (slides aft +1.05 units when Reverser deploys!)
    addSegmentedShell('case', '可动平移反推力外滑罩', '反推力平移外滑罩 (Translating Cowl)',
      shellProfile(0.45, 5.38, x => nacR(x) + 0.108, x => nacR(x) + 0.022, 0.032, false),
      { color: 0xc8d3e0, matKey: 'nacelle', hingedCowl: true, kin: 'revSleeve', dx: 0.25, erk: 1.05, bypassZone: true, stationX: 2.9 }
    );

    flanges.push({ x: -0.85, r: nacR(-0.85) + 0.125, dx: -0.05, er: 1.80, bypass: true });

    // 4 Gull-Wing Maintenance Hold-Open Telescopic Struts (appear when Cowl Doors open!)
    const strutBarGeo = G('cowlHoldStrut', () => CAD.xf(new THREE.CylinderGeometry(0.024, 0.024, 1.55, 10), g => { g.translate(0, 0.775, 0); }));
    [[-2.2, +1, 1.15], [1.6, +1, 1.15], [-2.2, -1, 5.13], [1.6, -1, 5.13]].forEach((st, idx) => {
      add('case', '鸥翼式前风扇维护舱门', '机务开舱液压撑杆 #' + (idx + 1), strutBarGeo,
        new V3(st[0], 0.85, st[1] * 0.85), qx(st[1] * 0.42), {
          th: st[2], kin: 'cowlStrut', cowlSide: st[1], color: 0xeab308, matKey: 'accessory', outerShell: false, bypassZone: true, stationX: st[0]
        }
      );
    });

    // 8 Thrust Reverser Cascade Vane Grids + 6 Hydraulic Translating Actuators + 12 Pivoting Blocker Doors!
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * TAU + 0.03, a1 = ((i + 1) / 8) * TAU - 0.03;
      const aMid = (a0 + a1) * 0.5;
      if (Math.abs(aMid) < 0.32 || Math.abs(aMid - TAU) < 0.32) continue;
      const inCut = aMid > 0.18 && aMid < 2.18;
      const gridGeo = G('trGrid' + i, () => CAD.revolveX([
        [0.48, nacR(0.48) - 0.02], [0.48, nacR(0.48) + 0.018],
        [1.72, nacR(1.72) + 0.018], [1.72, nacR(1.72) - 0.02]
      ], { seg: 12, p0: a0, p1: a1, capEnds: true, uvTileV: 2, uvTileU: 2 }));
      add('case', '可动反推叶栅与阻流门', '反推力导流叶栅框 #' + String(i + 1).padStart(2, '0'), gridGeo, new V3(0, 0, 0), new Q(), {
        th: aMid, cutaway: inCut, outerShell: false, matKey: 'cascade', color: 0x94a3b8, dx: 0.05, erk: 0.82, bypassZone: true, stationX: 1.1
      });
    }

    // 6 Chrome Thrust-Reverser Actuator Pistons
    const revRodGeo = G('revActRod', () => CAD.xf(new THREE.CylinderGeometry(0.022, 0.022, 1.15, 12), g => { g.rotateZ(Math.PI / 2); g.translate(0.55, 0, 0); }));
    for (let i = 0; i < 6; i++) {
      const th = 0.55 + (i / 6) * (TAU - 0.8);
      const inCut = th > 0.18 && th < 2.18;
      radial('case', '可动反推叶栅与阻流门', '反推液压作动活塞杆 #' + (i + 1), revRodGeo, 0.45, nacR(0.45) - 0.01, th, {
        kin: 'revRod', cutaway: inCut, color: 0xe2e8f0, matKey: 'chrome', erk: 0.85, bypassZone: true
      });
    }

    // 12 Pivoting Bypass Blocker Doors (swing down into bypass stream when reverser deploys!)
    const rBlocker = nacR(1.74) - 0.05;
    const doorGeo = G('blockerDoorGeo', () => CAD.blockerDoorPanel(0.88, 0.72, 0.024));
    for (let i = 0; i < 12; i++) {
      const th = ((i + 0.5) / 12) * TAU;
      if (th < 0.22 || th > TAU - 0.22) continue;
      const inCut = th > 0.18 && th < 2.18;
      radial('case', '可动反推叶栅与阻流门', '反推外涵阻流门 #' + String(i + 1).padStart(2, '0'), doorGeo, 1.72, rBlocker, th, {
        kin: 'blockerDoor', cutaway: inCut, color: 0xaab6c5, matKey: 'titanium', erk: 0.75, bypassZone: true, stationX: 2.0
      });
    }

    // 20 Bypass Nacelle Acoustic Chevrons (move aft with Translating Reverser Sleeve & Gull-Wing Cowls!)
    const rN0 = nacR(5.38) + 0.05, rN1 = rN0 - 0.13;
    const nacChev = G('nacChevronPro', () => CAD.sculptedChevron(0.48, (TAU / 20) * 0.47, rN0, rN1, 0.020));
    for (let i = 0; i < 20; i++) {
      const th = (i / 20) * TAU;
      const inCut = th > 0.18 && th < 2.18;
      const cSide = (th > 0.18 && th < Math.PI) ? +1 : (th >= Math.PI && th < TAU - 0.18) ? -1 : 0;
      radial('case', '外涵降噪锯齿喷口', '外涵尾缘锯齿瓣 #' + String(i + 1).padStart(2, '0'), nacChev, 5.36, rN0, th, {
        color: 0xcbd5e1, matKey: 'titanium', kin: 'revSleeve', cowlSide: cSide,
        dx: 0.38, erk: 1.05, cutaway: inCut, outerShell: true, bypassZone: true, stationX: 5.55
      });
    }

    // Multi-Stage Ribbed Core Engine Casings
    const coreSegs = [
      [-1.92, -0.62, '低压压气机机匣', 0x9aa9bb, -0.15],
      [-0.62, 0.65, '高压压气机前机匣', 0x8697ab, -0.05],
      [0.65, 1.82, '高压压气机后机匣', 0x7b8c9f, 0.05],
      [1.82, 3.12, '燃烧室承压外机匣', 0x8d8278, 0.12],
      [3.12, 4.12, '高压涡轮主动间隙机匣', 0x7c7876, 0.20],
      [4.12, 6.24, '低压涡轮锥形机匣', 0x85909e, 0.30]
    ];
    coreSegs.forEach(cs => {
      addSegmentedShell('case', '分段式核心承力机匣', cs[2],
        shellProfile(cs[0], cs[1], x => coreR(x) + 0.058, x => coreR(x) + 0.008, 0.068, false),
        { color: cs[3], matKey: 'steel', dx: cs[4], erk: 0.48, stationX: (cs[0] + cs[1]) * 0.5 }
      );
      flanges.push({ x: cs[0], r: coreR(cs[0]) + 0.095, dx: cs[4], er: 0.85, bypass: false });
    });
    flanges.push({ x: 6.24, r: coreR(6.24) + 0.095, dx: 0.30, er: 0.85, bypass: false });

    const pylonGeo = G('pylonPro', () => {
      const sh = new THREE.Shape();
      sh.moveTo(-2.1, 0); sh.lineTo(2.6, 0); sh.lineTo(3.4, 0.95); sh.lineTo(-1.1, 0.95); sh.closePath();
      const ex = new THREE.ExtrudeGeometry(sh, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2 });
      ex.translate(0, 0, -0.13);
      const fwdMount = CAD.xf(new THREE.BoxGeometry(0.42, 0.18, 0.44), g => g.translate(-1.3, 0.96, 0));
      const aftMount = CAD.xf(new THREE.BoxGeometry(0.48, 0.18, 0.44), g => g.translate(2.2, 0.96, 0));
      return CAD.mergeGeos([ex, fwdMount, aftMount]);
    });
    add('case', '翼吊挂架总成 (Pylon)', '航空发动机翼吊主挂架', pylonGeo, new V3(0.4, 2.18, 0), new Q(), {
      th: 0, erAbs: 1.55, dx: 0.1, color: 0xcfd8e3, matKey: 'nacelle', outerShell: true, bypassZone: true, stationX: 0.8
    });
  }

  // ==========================================================================
  // 10. SCULPTED AGB, SPINNING RDS SHAFT, FADEC & DRESSING PIPING (MOD-10)
  // ==========================================================================
  {
    add('pipe', '附件齿轮箱与泵组 (AGB)', '弧形铸铝附件齿轮箱壳体 (AGB)', G('agbPro', () => CAD.sculptedAGB()),
      new V3(-1.05, 0, 0), new Q(), { th: Math.PI, color: 0x94a3b8, matKey: 'steel', dx: -0.15, stationX: -1.05 }
    );

    // Spinning Internal Splined Radial Drive Shaft + Lower AGB Input Bevel Gear!
    add('pipe', '附件齿轮箱与泵组 (AGB)', '旋转径向动力传动轴 (RDS)',
      G('rdsInnerShaft', () => CAD.mergeGeos([
        new THREE.CylinderGeometry(0.036, 0.036, 0.84, 16),
        CAD.xf(CAD.machinedBevelGear(0.18, 0.036, 0.075, 18, true), g => g.translate(0, -0.40, 0))
      ])),
      new V3(-0.92, -0.76, 0), new Q(), { th: Math.PI, kin: 'rdsSpin', color: 0xe2b857, matKey: 'brassSteel', erAbs: 1.15, stationX: -0.92 }
    );

    add('pipe', '附件齿轮箱与泵组 (AGB)', '集成驱动发电机 (IDG)',
      G('idgPro', () => CAD.finnedAccessoryCylinder(0.62, 0.175, 9)),
      new V3(-0.48, -1.24, 0.36), new Q(), { th: Math.PI - 0.3, color: 0x475569, matKey: 'steel', stationX: -0.48 }
    );
    add('pipe', '附件齿轮箱与泵组 (AGB)', '空气涡轮起动机 (ATS)',
      G('atsPro', () => CAD.finnedAccessoryCylinder(0.54, 0.155, 6)),
      new V3(-0.52, -1.24, -0.38), new Q(), { th: Math.PI + 0.3, color: 0x64748b, matKey: 'steel', stationX: -0.52 }
    );
    add('pipe', '附件齿轮箱与泵组 (AGB)', '高压燃油泵与计量单元 (HMU)',
      G('hmuPro', () => CAD.finnedAccessoryCylinder(0.48, 0.13, 4)),
      new V3(-1.58, -1.20, 0.28), new Q(), { th: Math.PI - 0.25, color: 0x2563eb, matKey: 'accessory', stationX: -1.58 }
    );
    add('pipe', '附件齿轮箱与泵组 (AGB)', '双联滑油供回油泵',
      G('oilPumpPro', () => CAD.finnedAccessoryCylinder(0.42, 0.11, 3)),
      new V3(-1.56, -1.20, -0.28), new Q(), { th: Math.PI + 0.25, color: 0xd97706, matKey: 'accessory', stationX: -1.56 }
    );
    add('pipe', '滑油箱与电子控制器', '钛合金滑油箱总成',
      G('oilTankPro', () => CAD.finnedAccessoryCylinder(0.76, 0.19, 2)),
      new V3(-1.10, -0.35, -1.16), new Q(), { th: Math.PI * 1.42, color: 0x9aa6b4, matKey: 'titanium', stationX: -1.10 }
    );
    add('pipe', '滑油箱与电子控制器', 'FADEC 双通道全权限数字控制器',
      G('fadecPro', () => CAD.sculptedFADEC()),
      new V3(-2.35, -0.42, -1.18), qx(Math.PI * 1.38), { th: Math.PI * 1.38, color: 0x334155, matKey: 'steel', stationX: -2.35 }
    );

    [2.55, 3.85].forEach((ang, idx) => {
      const pts = [];
      for (let i = 0; i <= 7; i++) {
        const x = -0.25 + 0.58 * i;
        const r = coreR(x) + 0.24;
        const a = ang + Math.sin(i * 0.5) * 0.08;
        pts.push(new V3(x, Math.cos(a) * r, Math.sin(a) * r));
      }
      const ductGeo = G('bleedDuct' + idx, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 56, 0.048, 12, false));
      add('pipe', '高压引气与流体管路网', (idx === 0 ? '五级防冰引气波纹总管' : '九级环控高压引气总管'), ductGeo, new V3(), new Q(), {
        th: ang, color: 0xcbd5e1, matKey: 'chrome', stationX: 1.5
      });
    });

    const pipeSpecs = [
      { col: 0xd93829, label: '高压燃油输送硬管' },
      { col: 0xe68a1e, label: '轴承腔滑油供油管' },
      { col: 0x2563eb, label: 'VSV 液压控制压力管' },
      { col: 0xd4a72c, label: '滑油回油散热管路' },
      { col: 0x3b4252, label: 'FADEC 热电偶传感线束' }
    ];
    const clampGeo = G('pClampPro', () => CAD.tubeClamp(0.024));
    for (let i = 0; i < 16; i++) {
      const th = 2.22 + (i / 15) * (TAU - 2.38);
      const xa = -1.75 + (i % 4) * 0.42;
      const xb = xa + 1.85 + (i % 3) * 0.75;
      const pts = [];
      for (let s = 0; s <= 6; s++) {
        const u = s / 6, x = xa + (xb - xa) * u;
        const dip = (s === 0 || s === 6) ? 0.065 : (0.145 + (i % 2) * 0.035);
        const r = coreR(x) + dip;
        const swirl = Math.sin(u * Math.PI) * ((i % 2 === 0 ? 1 : -1) * 0.14);
        pts.push(new V3(x, Math.cos(th + swirl) * r, Math.sin(th + swirl) * r));
      }
      const spec = pipeSpecs[i % pipeSpecs.length];
      const tubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, 0.019 + (i % 3) * 0.003, 9, false);
      add('pipe', '高压引气与流体管路网', spec.label + ' #' + String(i + 1).padStart(2, '0'), tubeGeo, new V3(), new Q(), {
        th, color: spec.col, stationX: (xa + xb) * 0.5
      });

      [0.32, 0.68].forEach((u, cj) => {
        const x = xa + (xb - xa) * u;
        const r = coreR(x) + 0.145 + (i % 2) * 0.035;
        const sw = Math.sin(u * Math.PI) * ((i % 2 === 0 ? 1 : -1) * 0.14);
        radial('pipe', '管路固定双耳卡箍', '不锈钢双耳管夹 #' + (i * 2 + cj + 1), clampGeo, x, r, th + sw, {
          color: 0xcbd5e1, matKey: 'steel'
        });
      });
    }
  }

  // ==========================================================================
  // 11. PRECISION HEX FLANGE FASTENER BOLTS ON CASING FLANGES
  // ==========================================================================
  {
    const boltGeo = G('flangeBoltPro', () => CAD.hexFlangeBolt(0.11, 0.021));
    flanges.forEach((fl, fk) => {
      const nBolts = fl.bypass ? 32 : 24;
      for (let i = 0; i < nBolts; i++) {
        const th = ((i + 0.5) / nBolts) * TAU;
        const inCut = th > 0.18 && th < 2.18;
        const cSide = fl.bypass ? ((th > 0.18 && th < Math.PI) ? +1 : (th >= Math.PI && th < TAU - 0.18) ? -1 : 0) : 0;
        radial('case', '机匣法兰紧固螺栓群', '法兰六角紧固螺栓 F' + (fk + 1) + '-' + String(i + 1).padStart(2, '0'),
          boltGeo, fl.x, fl.r, th, {
            dx: fl.dx, erAbs: fl.er, cutaway: inCut, outerShell: true, cowlSide: cSide,
            color: 0x94a3b8, matKey: 'steel', bypassZone: fl.bypass, stationX: fl.x
          }
        );
      }
    });
  }

  // ==========================================================================
  // BENTO SPECIMEN WALL FLAT LAYOUT (Balanced Wide 5×2 Trays!)
  // ==========================================================================
  const trays = [];
  const layoutBounds = { w: 54, h: 24 };
  (function computeBentoLayout() {
    // Each tray gets one cell size, chosen (binary search) so the tray fills ~TARGET_H.
    // Every part is then scaled to fill its own cell, so small bolts and huge shells are both readable.
    const COLS = 5, trayW = 12.6, gapX = 0.65, gapY = 0.72, TARGET_H = 21.5, HEAD = 0.78, SUB_GAP = 0.14;
    const innerW = trayW - 0.72;
    const trayHeightFor = (g, cell) => {
      const per = Math.max(1, Math.floor(innerW / cell));
      let h = HEAD;
      g.subs.forEach(s => { h += Math.ceil(s.parts.length / per) * cell + SUB_GAP; });
      return h + 0.28;
    };
    const trayBoxes = GROUPS.map((g, gi) => {
      g.subs.forEach(s => s.parts.forEach(p => {
        if (!p.geo.boundingBox) p.geo.computeBoundingBox();
        const bb = p.geo.boundingBox;
        p.bbc = bb.getCenter(new V3());
        p.bbd = Math.max(1e-3, bb.getSize(new V3()).length());
      }));
      let lo = 0.2, hi = 2.4;
      for (let it = 0; it < 30; it++) {
        const mid = (lo + hi) * 0.5;
        if (trayHeightFor(g, mid) > TARGET_H) hi = mid; else lo = mid;
      }
      const cell = lo;
      const per = Math.max(1, Math.floor(innerW / cell));
      let curY = -HEAD;
      g.subs.forEach(s => {
        const nRows = Math.ceil(s.parts.length / per);
        s.parts.forEach((p, idx) => {
          const r = Math.floor(idx / per), c = idx % per;
          const rowCnt = Math.min(per, s.parts.length - r * per);
          p.flatS = Math.min(2.2, (cell * 0.86) / p.bbd);
          p.flatQ.copy(p.axial ? qy(1.12).multiply(qx(0.24)) : qy(0.42).multiply(qx(0.32)));
          p._lx = (c - (rowCnt - 1) * 0.5) * cell;
          p._ly = curY - (r + 0.5) * cell;
        });
        curY -= nRows * cell + SUB_GAP;
      });
      const trayH = Math.max(4.5, -curY + 0.28);
      return { g, gi, w: trayW, h: trayH };
    });

    const row0H = Math.max(...trayBoxes.slice(0, 5).map(t => t.h));
    const row1H = Math.max(...trayBoxes.slice(5, 10).map(t => t.h));
    const totalW = COLS * trayW + (COLS - 1) * gapX;
    const totalH = row0H + row1H + gapY;
    layoutBounds.w = totalW;
    layoutBounds.h = totalH;

    trayBoxes.forEach((tb, idx) => {
      const col = idx % COLS, row = Math.floor(idx / COLS);
      const rowH = row === 0 ? row0H : row1H;
      const cx = -totalW * 0.5 + trayW * 0.5 + col * (trayW + gapX);
      const topY = row === 0 ? (totalH * 0.5) : (totalH * 0.5 - row0H - gapY);
      const cy = topY - rowH * 0.5;

      tb.g.parts.forEach(p => {
        const off = p.bbc.clone().multiplyScalar(p.flatS).applyQuaternion(p.flatQ);
        p.flatP.set(cx + p._lx - off.x, topY + p._ly - off.y, 0.16 - off.z);
      });

      trays.push({ g: tb.g, cx, cy, topY, w: trayW, h: rowH });
    });
  })();

  return { GROUPS, gById, parts, trays, layoutBounds, coreR, nacR, hubR, coneR };
})();
