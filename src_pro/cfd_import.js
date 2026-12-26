// ============================================================================
// AEROLAB SCIENTIFIC · ANSYS Fluent / OpenFOAM CSV 3D CFD Importer &
// Aerodynamic Engineering Report Exporter (.CSV)
// ============================================================================
window.AeroCFDImport = (function () {
  'use strict';

  function findCol(headers, candidates) {
    for (let c = 0; c < candidates.length; c++) {
      const idx = headers.findIndex(h => h.includes(candidates[c]));
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function parseCSV(text) {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) throw new Error('CSV 文件行数不足');
    const rawHeaders = lines[0].split(/[,\t;]+/).map(s => s.trim().toLowerCase().replace(/["']/g, ''));

    const ix  = findCol(rawHeaders, ['x-coordinate', 'points:0', 'pos_x', 'x']);
    const iy  = findCol(rawHeaders, ['y-coordinate', 'points:1', 'pos_y', 'y']);
    const iz  = findCol(rawHeaders, ['z-coordinate', 'points:2', 'pos_z', 'z']);
    const ivx = findCol(rawHeaders, ['x-velocity', 'u:0', 'vel_x', 'vx', 'u']);
    const ivy = findCol(rawHeaders, ['y-velocity', 'u:1', 'vel_y', 'vy', 'v']);
    const ivz = findCol(rawHeaders, ['z-velocity', 'u:2', 'vel_z', 'vz', 'w']);
    const ip  = findCol(rawHeaders, ['pressure', 'static-pressure', 'p_stat', 'p']);
    const it  = findCol(rawHeaders, ['temperature', 'static-temperature', 'temp', 't']);
    const ima = findCol(rawHeaders, ['mach-number', 'mach', 'ma']);

    if (ix < 0 || iy < 0 || iz < 0) {
      throw new Error('未识别到 X/Y/Z 坐标列，请确认导出包含 x-coordinate, y-coordinate, z-coordinate');
    }

    const nodes = [];
    let minX = 1e9, maxX = -1e9, minP = 1e9, maxP = -1e9, minT = 1e9, maxT = -1e9, maxV = 1e-3;
    const stride = Math.max(1, Math.floor((lines.length - 1) / 4200));

    for (let i = 1; i < lines.length; i += stride) {
      const cols = lines[i].trim().split(/[,\t;]+/);
      if (cols.length < 3) continue;
      const x = parseFloat(cols[ix]), y = parseFloat(cols[iy]), z = parseFloat(cols[iz]);
      if (isNaN(x) || isNaN(y) || isNaN(z)) continue;
      const vx = ivx >= 0 ? (parseFloat(cols[ivx]) || 0) : 100;
      const vy = ivy >= 0 ? (parseFloat(cols[ivy]) || 0) : 0;
      const vz = ivz >= 0 ? (parseFloat(cols[ivz]) || 0) : 0;
      const p  = ip  >= 0 ? (parseFloat(cols[ip])  || 101325) : 101325;
      const T  = it  >= 0 ? (parseFloat(cols[it])  || 300) : 300;
      const ma = ima >= 0 ? (parseFloat(cols[ima]) || 0) : Math.hypot(vx, vy, vz) / 340;
      const spd = Math.hypot(vx, vy, vz);

      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (p < minP) minP = p; if (p > maxP) maxP = p;
      if (T < minT) minT = T; if (T > maxT) maxT = T;
      if (spd > maxV) maxV = spd;
      nodes.push({ x, y, z, vx, vy, vz, spd, p, T, ma });
    }
    if (nodes.length === 0) throw new Error('未能解析出有效数值节点');

    const spanX = maxX - minX;
    let scale = 1.0, offX = 0.0;
    if (spanX > 40 || spanX < 2.0) {
      scale = 11.4 / Math.max(1e-4, spanX);
      offX = -3.6 - minX * scale;
    }

    return {
      nodes,
      stats: { count: nodes.length, rawCount: lines.length - 1, minP, maxP, minT, maxT, maxV, scale, offX }
    };
  }

  function generateBuiltInDataset(thermoCycle, asm) {
    const nodes = [];
    const T0 = thermoCycle.atm.T0, P0 = thermoCycle.atm.P0;
    const opr = thermoCycle.opr || 38;
    const T4 = thermoCycle.stations[5] ? thermoCycle.stations[5].Tt : 1850;
    const T5 = thermoCycle.stations[7] ? thermoCycle.stations[7].Tt : 960;
    let minP = 1e9, maxP = -1e9, minT = 1e9, maxT = -1e9, maxV = 1;

    for (let ix = 0; ix < 30; ix++) {
      const x = -3.5 + 11.2 * (ix / 29);
      const rH = x < 6.2 ? asm.hubR(x) : Math.max(0.06, asm.coneR(x));
      const rC = asm.coreR(x);
      let p, T, vx, swirl;
      if (x < -2.6) { p = P0; T = T0; vx = 165; swirl = 0; }
      else if (x < 1.95) {
        const u = (x + 2.6) / 4.55;
        p = P0 * (1 + (opr - 1) * Math.pow(u, 1.55));
        T = T0 + (thermoCycle.stations[4].Tt - T0) * Math.pow(u, 1.25);
        vx = 185 - 55 * u;
        swirl = x < -0.6 ? 38 : -58;
      } else if (x < 3.15) {
        const u = (x - 1.95) / 1.2;
        p = P0 * opr * (1 - 0.045 * u);
        T = thermoCycle.stations[4].Tt + (T4 - thermoCycle.stations[4].Tt) * Math.pow(u, 0.72);
        vx = 130 + 95 * u;
        swirl = 42 * (1 - u);
      } else if (x < 6.15) {
        const u = (x - 3.15) / 3.0;
        p = P0 * (opr * Math.pow(1 - 0.92 * u, 1.35) + 1.8);
        T = T4 - (T4 - T5) * Math.pow(u, 0.85);
        vx = 225 + 265 * u;
        swirl = 62 * Math.sin(u * Math.PI);
      } else {
        p = thermoCycle.coreNoz.Pe;
        T = thermoCycle.coreNoz.Te;
        vx = thermoCycle.coreNoz.Ve || 520;
        swirl = 14;
      }
      const ma = vx / Math.sqrt(1.35 * 287.05 * Math.max(200, T));
      for (let it = 0; it < 12; it++) {
        const th = (it / 12) * Math.PI * 2;
        const r = rH + (rC - rH) * (0.32 + 0.38 * (it % 2));
        const vy = -swirl * Math.sin(th), vz = swirl * Math.cos(th);
        const spd = Math.hypot(vx, vy, vz);
        if (p < minP) minP = p; if (p > maxP) maxP = p;
        if (T < minT) minT = T; if (T > maxT) maxT = T;
        if (spd > maxV) maxV = spd;
        nodes.push({ x, y: r * Math.cos(th), z: r * Math.sin(th), vx, vy, vz, spd, p, T, ma });
      }
    }
    for (let ix = 0; ix < 20; ix++) {
      const x = -3.3 + 8.8 * (ix / 19);
      const rIn = asm.coreR(x) + 0.08, rOut = asm.nacR(x) - 0.08;
      const p = x < -2.9 ? P0 : thermoCycle.stations[2].Pt;
      const T = x < -2.9 ? T0 : thermoCycle.stations[2].Tt;
      const vx = thermoCycle.bypNoz.Ve || 310;
      const ma = vx / Math.sqrt(1.4 * 287.05 * Math.max(200, T));
      for (let it = 0; it < 12; it++) {
        const th = (it / 12) * Math.PI * 2 + 0.16;
        const r = rIn + (rOut - rIn) * 0.5;
        if (p < minP) minP = p; if (p > maxP) maxP = p;
        if (T < minT) minT = T; if (T > maxT) maxT = T;
        if (vx > maxV) maxV = vx;
        nodes.push({ x, y: r * Math.cos(th), z: r * Math.sin(th), vx, vy: 0, vz: 0, spd: vx, p, T, ma });
      }
    }
    return { nodes, stats: { count: nodes.length, rawCount: nodes.length, minP, maxP, minT, maxT, maxV, scale: 1, offX: 0 } };
  }

  function scalarColor(t, out) {
    t = Math.max(0, Math.min(1, t));
    if (t < 0.25) { const k = t / 0.25; return out.setRGB(0.08, 0.36 + 0.52 * k, 1.00); }
    if (t < 0.50) { const k = (t - 0.25) / 0.25; return out.setRGB(0.08 + 0.18 * k, 0.88 + 0.10 * k, 1.00 - 0.58 * k); }
    if (t < 0.75) { const k = (t - 0.50) / 0.25; return out.setRGB(0.26 + 0.74 * k, 0.98 - 0.22 * k, 0.42 - 0.32 * k); }
    const k = (t - 0.75) / 0.25;
    return out.setRGB(1.00, 0.76 - 0.58 * k, 0.10);
  }

  // Bold, Crisp 3D Aerodynamic Vector Arrows (clearly visible against both light & dark studios!)
  function buildVectorCloudMesh(dataset, colorBy) {
    const { nodes, stats } = dataset;
    const shaft = new THREE.CylinderGeometry(0.019, 0.019, 0.62, 8);
    shaft.translate(0, 0.31, 0);
    const head = new THREE.ConeGeometry(0.052, 0.38, 10);
    head.translate(0, 0.81, 0);
    const arrowGeo = window.AeroCAD.mergeGeos([shaft, head]);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const im = new THREE.InstancedMesh(arrowGeo, mat, nodes.length);
    im.frustumCulled = false;

    const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), pos = new THREE.Vector3();
    const quat = new THREE.Quaternion(), sc = new THREE.Vector3(), M = new THREE.Matrix4(), col = new THREE.Color();

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      pos.set(n.x * stats.scale + stats.offX, n.y * stats.scale, n.z * stats.scale);
      dir.set(n.vx, n.vy, n.vz);
      const len = dir.length();
      if (len > 1e-4) dir.divideScalar(len); else dir.set(1, 0, 0);
      quat.setFromUnitVectors(up, dir);

      const sLen = 0.24 + 0.44 * (n.spd / Math.max(1, stats.maxV));
      sc.set(1.05, sLen, 1.05);
      M.compose(pos, quat, sc);
      im.setMatrixAt(i, M);

      let norm = 0.5;
      if (colorBy === 'temperature') norm = (n.T - stats.minT) / Math.max(1, stats.maxT - stats.minT);
      else if (colorBy === 'pressure') norm = Math.log(Math.max(1, n.p / Math.max(1, stats.minP))) / Math.max(0.01, Math.log(Math.max(1.01, stats.maxP / Math.max(1, stats.minP))));
      else if (colorBy === 'mach') norm = Math.min(1, n.ma / 1.05);
      else norm = n.spd / Math.max(1, stats.maxV);

      im.setColorAt(i, scalarColor(norm, col));
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  }

  // Export Complete Aerodynamic & Thermodynamic Engineering Report CSV!
  function exportEngineeringReportCSV(cycle, n1Frac, n2Frac, vsvDeg) {
    const lines = [];
    lines.push('# AEROLAB CF-X1000 1D Compressible Brayton Cycle & Turbomachinery Stage Report');
    lines.push('Parameter,Value,Unit');
    lines.push(`Altitude,${cycle.atm.altM.toFixed(0)},m`);
    lines.push(`Ambient_T0,${cycle.atm.T0.toFixed(2)},K`);
    lines.push(`Ambient_P0,${(cycle.atm.P0 / 1000).toFixed(3)},kPa`);
    lines.push(`Net_Thrust,${cycle.thrustKN.toFixed(2)},kN`);
    lines.push(`Specific_Thrust,${cycle.specificThrust.toFixed(2)},N*s/kg`);
    lines.push(`TSFC,${cycle.tsfc.toFixed(3)},g/(kN*s)`);
    lines.push(`Overall_Pressure_Ratio,${cycle.opr.toFixed(2)},-`);
    lines.push(`Total_Mass_Flow,${cycle.mDotTotal.toFixed(2)},kg/s`);
    lines.push(`Fuel_Air_Ratio,${cycle.fRatio.toFixed(5)},-`);
    lines.push(`Thermal_Efficiency,${(cycle.etaTh * 100).toFixed(2)},%`);
    lines.push(`Propulsive_Efficiency,${(cycle.etaP * 100).toFixed(2)},%`);
    lines.push(`HPC_Surge_Margin,${cycle.surgeMarginPct.toFixed(2)},%`);
    lines.push('');
    lines.push('Station,Description,Total_Temp_K,Total_Pressure_kPa,Entropy_Delta_J_kgK,Mach');
    cycle.stations.forEach(s => {
      lines.push(`St.${s.id},${s.name},${s.Tt.toFixed(2)},${(s.Pt / 1000).toFixed(2)},${s.s.toFixed(1)},${(s.Ma || 0).toFixed(3)}`);
    });
    lines.push('');
    lines.push('Stage,Blade_Speed_U_ms,Axial_Ca_ms,Abs_C1_ms,Rel_W1_ms,Alpha1_deg,Beta1_deg,Abs_C2_ms,Rel_W2_ms,Alpha2_deg,Beta2_deg,Euler_Work_kJ_kg,Reaction,Diffusion_Factor');
    ['fan', 'lpc', 'hpc', 'hpt', 'lpt'].forEach(sk => {
      const vt = window.AeroThermo.solveStageVelocityTriangles(sk, n1Frac, n2Frac, vsvDeg, 0);
      lines.push(`${vt.name},${vt.U.toFixed(1)},${vt.Ca.toFixed(1)},${vt.C1.toFixed(1)},${vt.W1.toFixed(1)},${vt.alpha1.toFixed(1)},${vt.beta1.toFixed(1)},${vt.C2.toFixed(1)},${vt.W2.toFixed(1)},${vt.alpha2.toFixed(1)},${vt.beta2.toFixed(1)},${vt.eulerWorkKJ.toFixed(2)},${vt.reaction.toFixed(3)},${vt.diffFactor.toFixed(3)}`);
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.download = 'AEROLAB-CFX1000-Engineering-Report.csv';
    a.href = URL.createObjectURL(blob);
    a.click();
  }

  // Export Selected Part / Module / Engine Assembly to Binary CAD .STL (units: mm, SolidWorks / ANSYS / 3D Print ready!)
  function exportBinarySTL(targetParts, labelName) {
    if (!targetParts || targetParts.length === 0) return 0;
    const SCALE_MM = 500.0; // 1 model unit = 500 mm -> 2,160 mm fan diameter
    let triCount = 0;
    for (let i = 0; i < targetParts.length; i++) {
      const g = targetParts[i].geo;
      if (!g || !g.attributes || !g.attributes.position) continue;
      triCount += g.index ? (g.index.count / 3) : (g.attributes.position.count / 3);
    }
    triCount = Math.floor(triCount);
    if (triCount <= 0) return 0;

    const buf = new ArrayBuffer(84 + triCount * 50);
    const dv = new DataView(buf);
    const hdr = 'AEROLAB CF-X1000 CAD SOLID BINARY STL (UNIT: MM) - SOLIDWORKS READY';
    for (let i = 0; i < 80; i++) dv.setUint8(i, i < hdr.length ? hdr.charCodeAt(i) : 32);
    dv.setUint32(80, triCount, true);

    const M = new THREE.Matrix4(), scV = new THREE.Vector3(1, 1, 1);
    const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();
    const cb = new THREE.Vector3(), ab = new THREE.Vector3();
    let offset = 84;

    for (let pIdx = 0; pIdx < targetParts.length; pIdx++) {
      const p = targetParts[pIdx];
      const g = p.geo;
      if (!g || !g.attributes || !g.attributes.position) continue;
      M.compose(p.pos, p.quat, scV);
      const posArr = g.attributes.position.array;
      const idxArr = g.index ? g.index.array : null;
      const nTri = idxArr ? (idxArr.length / 3) : (posArr.length / 9);

      for (let t = 0; t < nTri; t++) {
        let i0, i1, i2;
        if (idxArr) {
          i0 = idxArr[t * 3] * 3;
          i1 = idxArr[t * 3 + 1] * 3;
          i2 = idxArr[t * 3 + 2] * 3;
        } else {
          i0 = t * 9; i1 = t * 9 + 3; i2 = t * 9 + 6;
        }
        vA.set(posArr[i0], posArr[i0 + 1], posArr[i0 + 2]).applyMatrix4(M).multiplyScalar(SCALE_MM);
        vB.set(posArr[i1], posArr[i1 + 1], posArr[i1 + 2]).applyMatrix4(M).multiplyScalar(SCALE_MM);
        vC.set(posArr[i2], posArr[i2 + 1], posArr[i2 + 2]).applyMatrix4(M).multiplyScalar(SCALE_MM);

        cb.subVectors(vC, vB);
        ab.subVectors(vA, vB);
        cb.cross(ab);
        const len = cb.length();
        if (len > 1e-8) cb.divideScalar(len); else cb.set(0, 1, 0);

        dv.setFloat32(offset, cb.x, true);
        dv.setFloat32(offset + 4, cb.y, true);
        dv.setFloat32(offset + 8, cb.z, true);
        dv.setFloat32(offset + 12, vA.x, true);
        dv.setFloat32(offset + 16, vA.y, true);
        dv.setFloat32(offset + 20, vA.z, true);
        dv.setFloat32(offset + 24, vB.x, true);
        dv.setFloat32(offset + 28, vB.y, true);
        dv.setFloat32(offset + 32, vB.z, true);
        dv.setFloat32(offset + 36, vC.x, true);
        dv.setFloat32(offset + 40, vC.y, true);
        dv.setFloat32(offset + 44, vC.z, true);
        dv.setUint16(offset + 48, 0, true);
        offset += 50;
      }
    }

    const safeName = (labelName || 'CFX1000_Assembly').replace(/[^\w\u4e00-\u9fa5\-]+/g, '_');
    const blob = new Blob([buf], { type: 'application/octet-stream' });
    const a = document.createElement('a');
    a.download = 'AEROLAB_' + safeName + '_mm.stl';
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return triCount;
  }

  // Export Live 3D CAD BOM + Part Transforms (+ Three.js Mesh JSON when <= 60 parts) as .JSON!
  function exportCADAndBOMJSON(targetParts, allGroups, labelName, evalTempFn) {
    const SCALE_MM = 500.0;
    const r4 = v => Math.round(v * 10000) / 10000;
    const includeRawGeo = targetParts.length <= 45;
    const payload = {
      schema: 'AEROLAB-CFX1000-Live-CAD-BOM-JSON-v2.0',
      exportedAt: new Date().toISOString(),
      selection: labelName || 'CFX1000_Full_Assembly',
      unitScale: { unitToMm: SCALE_MM, fanOuterDiameterMm: 2160 },
      partCount: targetParts.length,
      modules: (allGroups || []).map(g => ({
        code: g.code, id: g.id, name: g.name, nameEn: g.en,
        material: g.mat, station: g.stage, partCount: g.parts.length
      })),
      parts: targetParts.map(p => {
        const item = {
          id: p.idx + 1,
          moduleCode: p.g.code,
          subassembly: p.sub.name,
          name: p.name,
          materialKey: p.matKey,
          colorHex: '#' + p.col.getHexString(),
          estimatedTempC: evalTempFn ? evalTempFn(p) : null,
          position: [r4(p.pos.x), r4(p.pos.y), r4(p.pos.z)],
          positionMm: [r4(p.pos.x * SCALE_MM), r4(p.pos.y * SCALE_MM), r4(p.pos.z * SCALE_MM)],
          quaternion: [r4(p.quat.x), r4(p.quat.y), r4(p.quat.z), r4(p.quat.w)],
          explodeVector: { axial: r4(p.ex), radial: r4(p.er), thetaRad: r4(p.th) },
          specimenFlatPos: [r4(p.flatP.x), r4(p.flatP.y), r4(p.flatP.z)],
          rotorSpool: p.spin,
          kinematicRole: p.kin
        };
        if (includeRawGeo && p.geo && p.geo.toJSON) {
          item.threeBufferGeometry = p.geo.toJSON();
        }
        return item;
      })
    };
    const safeName = (labelName || 'CFX1000_Full_1889Parts').replace(/[^\w\u4e00-\u9fa5\-]+/g, '_');
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
    const a = document.createElement('a');
    a.download = 'AEROLAB_' + safeName + '.json';
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return targetParts.length;
  }

  // Export Live Thermodynamic Brayton Cycle + Velocity Triangles + LBM/FVM CFD Dataset as .JSON!
  function exportLiveSimulationJSON(cycle, n1Frac, n2Frac, vsvDeg, lbmStats) {
    const stages = ['fan', 'lpc', 'hpc', 'hpt', 'lpt'].map(sk =>
      window.AeroThermo.solveStageVelocityTriangles(sk, n1Frac, n2Frac, vsvDeg, 0)
    );
    const fvm = window.AeroFVMData ? {
      solverInfo: window.AeroFVMData.solverInfo,
      exhaustMachDiamonds: {
        title: window.AeroFVMData.diamonds.title,
        grid: [window.AeroFVMData.diamonds.nx, window.AeroFVMData.diamonds.ny],
        profX: window.AeroFVMData.diamonds.profX,
        centerlineMach: window.AeroFVMData.diamonds.profMa,
        centerlinePressureRatio: window.AeroFVMData.diamonds.profPr,
        residualsLog10: window.AeroFVMData.diamonds.residuals
      },
      transonicCascadeShock: {
        title: window.AeroFVMData.cascade.title,
        grid: [window.AeroFVMData.cascade.nx, window.AeroFVMData.cascade.ny],
        profX: window.AeroFVMData.cascade.profX,
        suctionMach: window.AeroFVMData.cascade.profMa,
        suctionPressureRatio: window.AeroFVMData.cascade.profPr,
        residualsLog10: window.AeroFVMData.cascade.residuals
      }
    } : null;

    const payload = {
      schema: 'AEROLAB-CFX1000-Live-Thermo-CFD-JSON-v2.0',
      exportedAt: new Date().toISOString(),
      operatingPoint: {
        n1Pct: +(n1Frac * 100).toFixed(2),
        n1Rpm: Math.round(n1Frac * 3150),
        n2Pct: +(n2Frac * 100).toFixed(2),
        n2Rpm: Math.round(n2Frac * 12600),
        vsvAngleDeg: +vsvDeg.toFixed(2)
      },
      braytonCycle: cycle,
      stageVelocityTriangles: stages,
      realtimeLbmStats: lbmStats || null,
      compressibleFvmResults: fvm
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
    const a = document.createElement('a');
    a.download = 'AEROLAB-CFX1000-Thermo-CFD-Simulation.json';
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  return { parseCSV, generateBuiltInDataset, buildVectorCloudMesh, exportEngineeringReportCSV, exportBinarySTL, exportCADAndBOMJSON, exportLiveSimulationJSON };
})();
