// ============================================================================
// AEROLAB ULTIMATE · High-Precision Procedural CAD Geometry & Texture Engine
// Includes Carbon-Titanium Sheathed Fan Blades, Involute Shaft Splines,
// Machined Bevel Gears, Multi-Fin Labyrinth Seals, Thrust Reverser Blocker
// Doors, Telescopic Cowl Struts & Laser-Calibrated Engine Test Cradle!
// ============================================================================
window.AeroCAD = (function () {
  'use strict';
  const V3 = THREE.Vector3, V2 = THREE.Vector2;
  const TAU = Math.PI * 2;

  function setSolidTitaniumUV(geo) {
    const cnt = geo.attributes.position.count;
    const arr = new Float32Array(cnt * 2);
    for (let i = 0; i < cnt; i++) {
      arr[i * 2] = 0.03;     // maps to polished titanium leading-edge sheath zone!
      arr[i * 2 + 1] = 0.5;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
    return geo;
  }

  function mergeGeos(list) {
    const nonIdx = list.map(g => {
      const gi = g.index ? g.toNonIndexed() : g.clone();
      if (!gi.attributes.normal) gi.computeVertexNormals();
      const cnt = gi.attributes.position.count;
      if (!gi.attributes.uv) {
        gi.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(cnt * 2), 2));
      }
      return gi;
    });
    let total = 0;
    nonIdx.forEach(g => { total += g.attributes.position.count; });
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    let off = 0;
    nonIdx.forEach(g => {
      const c = g.attributes.position.count;
      pos.set(g.attributes.position.array, off * 3);
      nor.set(g.attributes.normal.array, off * 3);
      uv.set(g.attributes.uv.array, off * 2);
      off += c;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
  }

  function xf(geo, fn) { fn(geo); return geo; }

  // High-precision body of revolution around X axis from closed 2D profile [[x, r], ...]
  function revolveX(profile, opts) {
    opts = opts || {};
    const seg = opts.seg || 64;
    const p0 = opts.p0 || 0;
    const p1 = opts.p1 !== undefined ? opts.p1 : TAU;
    const capEnds = opts.capEnds !== false && (p1 - p0 < TAU - 1e-4);

    let area = 0;
    for (let i = 0; i < profile.length; i++) {
      const a = profile[i], b = profile[(i + 1) % profile.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const pr = area < 0 ? profile.slice().reverse() : profile.slice();
    const n = pr.length;
    const sn = [];
    let perim = 0;
    const cumU = [0];
    for (let i = 0; i < n; i++) {
      const A = pr[i], B = pr[(i + 1) % n];
      const dx = B[0] - A[0], dr = B[1] - A[1];
      const L = Math.hypot(dx, dr) || 1e-8;
      perim += L;
      cumU.push(perim);
      sn.push([dr / L, -dx / L, L]);
    }
    const avgN = (u, v) => {
      const nx = u[0] + v[0], ny = u[1] + v[1];
      const l = Math.hypot(nx, ny) || 1;
      return [nx / l, ny / l];
    };

    const pos = [], nor = [], uv = [], idx = [];
    let vi = 0;
    const smoothCos = opts.smoothCos !== undefined ? opts.smoothCos : 0.78;
    for (let i = 0; i < n; i++) {
      const s = sn[i];
      if (s[2] < 1e-6) continue;
      const pv = sn[(i + n - 1) % n], nx = sn[(i + 1) % n];
      const nA = (pv[2] > 1e-6 && (s[0] * pv[0] + s[1] * pv[1]) > smoothCos) ? avgN(s, pv) : [s[0], s[1]];
      const nB = (nx[2] > 1e-6 && (s[0] * nx[0] + s[1] * nx[1]) > smoothCos) ? avgN(s, nx) : [s[0], s[1]];
      const A = pr[i], B = pr[(i + 1)%n];
      const uA = cumU[i] / (perim || 1), uB = cumU[i + 1] / (perim || 1);
      const base = vi;
      for (let j = 0; j <= seg; j++) {
        const t = j / seg;
        const ang = p0 + (p1 - p0) * t;
        const c = Math.cos(ang), si = Math.sin(ang);
        pos.push(A[0], A[1] * c, A[1] * si);
        nor.push(nA[0], nA[1] * c, nA[1] * si);
        uv.push(t * (opts.uvTileV || 1), uA * (opts.uvTileU || 1));
        pos.push(B[0], B[1] * c, B[1] * si);
        nor.push(nB[0], nB[1] * c, nB[1] * si);
        uv.push(t * (opts.uvTileV || 1), uB * (opts.uvTileU || 1));
        vi += 2;
      }
      for (let j = 0; j < seg; j++) {
        const a0 = base + j * 2, b0 = a0 + 1, c0 = a0 + 2, d0 = a0 + 3;
        idx.push(a0, b0, c0, b0, d0, c0);
      }
    }

    if (capEnds && pr.length >= 3) {
      const shapePts = pr.map(p => new V2(p[0], p[1]));
      const tris = THREE.ShapeUtils.triangulateShape(shapePts, []);
      [p0, p1].forEach((ang, side) => {
        const c = Math.cos(ang), si = Math.sin(ang);
        const nx = 0, ny = side === 0 ? si : -si, nz = side === 0 ? -c : c;
        const base = vi;
        for (let i = 0; i < pr.length; i++) {
          pos.push(pr[i][0], pr[i][1] * c, pr[i][1] * si);
          nor.push(nx, ny, nz);
          uv.push(0, 0);
          vi++;
        }
        tris.forEach(tr => {
          if (side === 0) idx.push(base + tr[0], base + tr[2], base + tr[1]);
          else idx.push(base + tr[0], base + tr[1], base + tr[2]);
        });
      });
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  // Sculpted Aerospace Airfoil Blade with Titanium-Mapped Dovetail Root, Platform & Optional Tip Shroud
  function sculptedBlade(p) {
    const nS = p.ns || 14;
    const N = 16, M = 2 * N;
    const pos = [], idx = [], uv = [];
    const prof = [];
    for (let i = 0; i <= N; i++) {
      const xc = (1 - Math.cos(Math.PI * i / N)) * 0.5;
      const yt = 5 * p.t * (0.2969 * Math.sqrt(xc) - 0.1260 * xc - 0.3516 * xc * xc + 0.2843 * Math.pow(xc, 3) - 0.1036 * Math.pow(xc, 4));
      const yc = p.cam * 4 * xc * (1 - xc);
      prof.push([xc, yc, yt]);
    }
    const ring = [];
    for (let i = 0; i <= N; i++) ring.push([prof[i][0], prof[i][1] + prof[i][2]]);
    for (let i = N - 1; i >= 1; i--) ring.push([prof[i][0], prof[i][1] - prof[i][2]]);

    for (let j = 0; j < nS; j++) {
      const fr = j / (nS - 1);
      const ch = p.c0 + (p.c1 - p.c0) * Math.pow(fr, p.chordPow || 0.85);
      const tw = p.tw0 + (p.tw1 - p.tw0) * Math.pow(fr, 0.9);
      const sw = p.sCurve
        ? p.sweep * (1.55 * fr * fr - 0.68 * fr * fr * fr - 0.14 * fr)
        : (p.sweep || 0) * fr * fr;
      const lean = (p.lean || 0) * Math.sin(fr * Math.PI);
      const ct = Math.cos(tw), st = Math.sin(tw);
      for (let i = 0; i < M; i++) {
        const u = (ring[i][0] - 0.46) * ch + sw;
        const v = ring[i][1] * ch + lean;
        pos.push(u * ct + v * st, p.span * fr, -u * st + v * ct);
        uv.push(i / M, fr);
      }
    }
    for (let j = 0; j < nS - 1; j++) {
      for (let i = 0; i < M; i++) {
        const a = j * M + i, b = j * M + (i + 1) % M, c = (j + 1) * M + i, d = (j + 1) * M + (i + 1) % M;
        idx.push(a, c, b, b, c, d);
      }
    }
    const tipBase = pos.length / 3, jTop = nS - 1;
    let cx = 0, cz = 0;
    for (let i = 0; i < M; i++) { cx += pos[(jTop * M + i) * 3]; cz += pos[(jTop * M + i) * 3 + 2]; }
    cx /= M; cz /= M;
    for (let i = 0; i < M; i++) {
      pos.push(pos[(jTop * M + i) * 3], pos[(jTop * M + i) * 3 + 1], pos[(jTop * M + i) * 3 + 2]);
      uv.push(0.03, 0.99);
    }
    pos.push(cx, p.span, cz); uv.push(0.03, 0.99);
    for (let i = 0; i < M; i++) idx.push(tipBase + i, tipBase + M, tipBase + (i + 1) % M);

    const airfoil = new THREE.BufferGeometry();
    airfoil.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    airfoil.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    airfoil.setIndex(idx);
    airfoil.computeVertexNormals();

    const nr = airfoil.attributes.normal, mid = Math.floor(nS / 2);
    let dotSum = 0, mx = 0, mz = 0;
    for (let i = 0; i < M; i++) { mx += pos[(mid * M + i) * 3]; mz += pos[(mid * M + i) * 3 + 2]; }
    mx /= M; mz /= M;
    for (let i = 0; i < M; i++) {
      const k = mid * M + i;
      dotSum += nr.getX(k) * (pos[k * 3] - mx) + nr.getZ(k) * (pos[k * 3 + 2] - mz);
    }
    if (dotSum < 0) {
      for (let i = 0; i < idx.length; i += 3) { const tmp = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = tmp; }
      airfoil.setIndex(idx);
      airfoil.computeVertexNormals();
    }

    const parts = [airfoil];

    if (p.root !== false) {
      const pw = p.c0 * 0.92;
      const pz = p.pitchArc || (p.c0 * 0.52);
      const ph = p.platH || Math.max(0.018, p.c0 * 0.07);
      const plat = setSolidTitaniumUV(xf(new THREE.BoxGeometry(pw, ph, pz), g => g.translate(0, -ph * 0.45, 0)));
      parts.push(plat);

      if (p.dovetail) {
        const dh = ph * 2.0;
        const sh = new THREE.Shape();
        const wTop = pz * 0.24, wBot = pz * 0.45;
        sh.moveTo(-wTop, 0);
        sh.lineTo(-wBot, -dh * 0.78);
        sh.lineTo(-wBot * 0.75, -dh);
        sh.lineTo(wBot * 0.75, -dh);
        sh.lineTo(wBot, -dh * 0.78);
        sh.lineTo(wTop, 0);
        sh.closePath();
        const dtGeo = setSolidTitaniumUV(new THREE.ExtrudeGeometry(sh, { depth: pw * 0.84, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }));
        dtGeo.rotateY(Math.PI / 2);
        dtGeo.translate(-pw * 0.42, -ph * 0.9, 0);
        parts.push(dtGeo);
      }
    }

    if (p.tipShroud) {
      const sw2 = p.c1 * 0.95;
      const sz2 = p.tipArc || (p.c1 * 0.58);
      const sh2 = Math.max(0.014, p.c1 * 0.06);
      const shroud = setSolidTitaniumUV(xf(new THREE.BoxGeometry(sw2, sh2, sz2), g => g.translate(cx, p.span + sh2 * 0.4, cz)));
      parts.push(shroud);
      if (p.sealFins) {
        const fin = setSolidTitaniumUV(xf(new THREE.BoxGeometry(0.008, sh2 * 1.15, sz2 * 0.96), g => g.translate(cx - sw2 * 0.2, p.span + sh2 * 1.15, cz)));
        const fin2 = setSolidTitaniumUV(xf(new THREE.BoxGeometry(0.008, sh2 * 1.15, sz2 * 0.96), g => g.translate(cx + sw2 * 0.2, p.span + sh2 * 1.15, cz)));
        parts.push(fin, fin2);
      }
    }

    return parts.length === 1 ? airfoil : mergeGeos(parts);
  }

  function rotorDiskProfile(w, rh, rb, hasArm) {
    const rm = rh - 0.055;
    if (rm - rb < 0.10) {
      return [[-w * 0.5, rb], [-w * 0.5, rh], [w * 0.5, rh], [w * 0.5, rb]];
    }
    const tw = w * 0.24;
    const pts = [[-w * 0.52, rh], [w * 0.52, rh], [w * 0.52, rm]];
    if (hasArm) {
      // Stepped interstage drum arm with 2 knife-edge labyrinth seal teeth!
      pts.push(
        [w * 0.72, rm - 0.018],
        [w * 0.75, rm + 0.004],
        [w * 0.79, rm - 0.018],
        [w * 0.96, rm - 0.018],
        [w * 0.99, rm + 0.004],
        [w * 1.05, rm - 0.018],
        [w * 1.05, rm - 0.046],
        [w * 0.35, rm - 0.046]
      );
    }
    pts.push(
      [tw * 0.55, rm - 0.05],
      [tw * 0.5, rb + 0.085],
      [w * 0.44, rb + 0.085],
      [w * 0.44, rb],
      [-w * 0.44, rb],
      [-w * 0.44, rb + 0.085],
      [-tw * 0.5, rb + 0.085],
      [-tw * 0.55, rm - 0.05],
      [-w * 0.52, rm]
    );
    return pts;
  }

  // Involute Splined Shaft Sleeve (authentic machined axial splines on LP/HP drive shafts!)
  function splinedShaftSection(len, rBase, rTooth, nTeeth) {
    const list = [revolveX([[-len * 0.5, rBase * 0.7], [-len * 0.5, rBase], [len * 0.5, rBase], [len * 0.5, rBase * 0.7]], { seg: 36 })];
    const toothThick = (TAU * rBase / nTeeth) * 0.48;
    const toothH = (rTooth - rBase) + 0.01;
    for (let i = 0; i < nTeeth; i++) {
      const ang = (i / nTeeth) * TAU;
      const b = new THREE.BoxGeometry(len * 0.94, toothH, toothThick);
      b.translate(0, rBase + toothH * 0.42, 0);
      b.rotateX(ang);
      list.push(b);
    }
    return mergeGeos(list);
  }

  // Machined 24-Tooth Spiral/Straight Bevel Gear (for HP Spool -> Radial Drive Shaft Gearbox Take-Off!)
  function machinedBevelGear(rOuter, rBore, w, nTeeth, axisY) {
    const list = [];
    const ring = revolveX([
      [-w * 0.5, rBore], [-w * 0.5, rOuter * 0.92],
      [w * 0.5, rOuter * 0.74], [w * 0.5, rBore]
    ], { seg: 36 });
    list.push(ring);
    const tZ = (TAU * rOuter / nTeeth) * 0.44;
    for (let i = 0; i < nTeeth; i++) {
      const ang = (i / nTeeth) * TAU;
      const tooth = new THREE.BoxGeometry(w * 0.92, 0.036, tZ);
      tooth.rotateZ(-0.42); // 45-deg bevel cone pitch
      tooth.translate(0, rOuter * 0.86, 0);
      tooth.rotateX(ang);
      list.push(tooth);
    }
    const merged = mergeGeos(list);
    if (axisY) merged.rotateZ(Math.PI / 2);
    return merged;
  }

  // Multi-Fin Knife-Edge Labyrinth Air/Oil Seal Ring
  function labyrinthSealRing(rInner, rBase, w, nFins) {
    const prof = [[-w * 0.5, rInner], [-w * 0.5, rBase]];
    for (let i = 0; i < nFins; i++) {
      const x0 = -w * 0.42 + (w * 0.84) * (i / nFins);
      const x1 = x0 + (w * 0.84) / nFins * 0.55;
      prof.push([x0, rBase], [(x0 + x1) * 0.5, rBase + 0.032], [x1, rBase]);
    }
    prof.push([w * 0.5, rBase], [w * 0.5, rInner]);
    return revolveX(prof, { seg: 48 });
  }

  // Pivoting Thrust-Reverser Blocker Door (pivots inward into bypass duct when reverser deploys!)
  function blockerDoorPanel(lenX, arcW, thick) {
    const plate = xf(new THREE.BoxGeometry(lenX, thick, arcW), g => g.translate(lenX * 0.5, 0, 0));
    const rib1 = xf(new THREE.BoxGeometry(lenX * 0.85, thick * 2.2, 0.022), g => g.translate(lenX * 0.46, -thick * 0.8, -arcW * 0.3));
    const rib2 = xf(new THREE.BoxGeometry(lenX * 0.85, thick * 2.2, 0.022), g => g.translate(lenX * 0.46, -thick * 0.8, arcW * 0.3));
    const link = xf(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8), g => { g.rotateZ(0.55); g.translate(lenX * 0.55, -0.16, 0); });
    return mergeGeos([plate, rib1, rib2, link]);
  }

  function hexFlangeBolt(len, rHead) {
    len = len || 0.11;
    rHead = rHead || 0.024;
    const head = xf(new THREE.CylinderGeometry(rHead, rHead, rHead * 0.85, 6), g => { g.rotateZ(Math.PI / 2); g.translate(-len * 0.38, 0, 0); });
    const washer = xf(new THREE.CylinderGeometry(rHead * 1.32, rHead * 1.32, rHead * 0.25, 16), g => { g.rotateZ(Math.PI / 2); g.translate(-len * 0.22, 0, 0); });
    const shank = xf(new THREE.CylinderGeometry(rHead * 0.58, rHead * 0.58, len, 10), g => { g.rotateZ(Math.PI / 2); g.translate(len * 0.12, 0, 0); });
    const nut = xf(new THREE.CylinderGeometry(rHead * 0.96, rHead * 0.96, rHead * 0.75, 6), g => { g.rotateZ(Math.PI / 2); g.translate(len * 0.42, 0, 0); });
    return mergeGeos([head, washer, shank, nut]);
  }

  function sculptedFuelNozzle() {
    const boss = xf(new THREE.CylinderGeometry(0.055, 0.062, 0.026, 6), g => g.translate(0, 0.25, 0));
    const fitting = xf(new THREE.CylinderGeometry(0.026, 0.026, 0.055, 6), g => { g.rotateZ(Math.PI / 2); g.translate(-0.045, 0.295, 0); });
    const curve = new THREE.CatmullRomCurve3([
      new V3(-0.075, 0.295, 0),
      new V3(-0.015, 0.295, 0),
      new V3(0.0, 0.25, 0),
      new V3(0.0, 0.06, 0),
      new V3(0.045, 0.0, 0)
    ]);
    const stem = new THREE.TubeGeometry(curve, 22, 0.018, 10, false);
    const tip = xf(new THREE.CylinderGeometry(0.036, 0.024, 0.075, 16), g => { g.rotateZ(Math.PI / 2); g.translate(0.075, 0, 0); });
    const collar = xf(new THREE.TorusGeometry(0.034, 0.008, 8, 16), g => { g.rotateY(Math.PI / 2); g.translate(0.05, 0, 0); });
    return mergeGeos([boss, fitting, stem, tip, collar]);
  }

  function vsvLeverArm() {
    const pin = xf(new THREE.CylinderGeometry(0.016, 0.016, 0.05, 10), g => g.translate(0, 0.02, 0));
    const arm = xf(new THREE.BoxGeometry(0.11, 0.012, 0.024), g => g.translate(-0.045, 0.045, 0));
    const joint = xf(new THREE.CylinderGeometry(0.013, 0.013, 0.028, 10), g => g.translate(-0.09, 0.048, 0));
    return mergeGeos([pin, arm, joint]);
  }

  function lobedMixer(x0, x1, rMean, amp0, amp1, lobes, thick, p0, p1) {
    const nx = 18, nt = 96;
    const aStart = p0 || 0, aEnd = p1 !== undefined ? p1 : TAU;
    const segT = Math.max(16, Math.round(nt * (aEnd - aStart) / TAU));
    const pos = [], idx = [], uv = [];
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? 0.5 : -0.5;
      for (let i = 0; i <= nx; i++) {
        const u = i / nx;
        const x = x0 + (x1 - x0) * u;
        const amp = amp0 + (amp1 - amp0) * Math.pow(u, 1.25);
        const rm = rMean - 0.03 * u;
        for (let j = 0; j <= segT; j++) {
          const v = j / segT;
          const th = aStart + (aEnd - aStart) * v;
          const r = rm + amp * Math.cos(lobes * th) + sign * thick;
          pos.push(x, r * Math.cos(th), r * Math.sin(th));
          uv.push(u, v);
        }
      }
    }
    const stride = segT + 1;
    const sheetCount = (nx + 1) * stride;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < segT; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, b, c, b, d, c);
        const ai = sheetCount + a, bi = sheetCount + b, ci = sheetCount + c, di = sheetCount + d;
        idx.push(ai, ci, bi, bi, ci, di);
      }
    }
    for (let j = 0; j < segT; j++) {
      const o0 = j, o1 = j + 1, i0 = sheetCount + j, i1 = sheetCount + j + 1;
      idx.push(o0, i0, o1, o1, i0, i1);
      const tOff = nx * stride;
      const to0 = tOff + j, to1 = tOff + j + 1, ti0 = sheetCount + tOff + j, ti1 = sheetCount + tOff + j + 1;
      idx.push(to0, to1, ti0, to1, ti1, ti0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingBox();
    return g;
  }

  function sculptedChevron(len, halfArcRad, r0, r1, thick) {
    const nx = 6, nt = 6;
    const pos = [], idx = [], uv = [];
    for (let side = 0; side < 2; side++) {
      const dr = side === 0 ? thick * 0.5 : -thick * 0.5;
      for (let i = 0; i <= nx; i++) {
        const u = i / nx;
        const x = len * u;
        const widthFactor = Math.pow(1 - u, 0.82);
        const rBase = r0 + (r1 - r0) * u - 0.022 * u * u + dr;
        for (let j = 0; j <= nt; j++) {
          const v = (j / nt) * 2 - 1;
          const th = v * halfArcRad * widthFactor;
          pos.push(x, rBase * Math.cos(th) - r0, rBase * Math.sin(th));
          uv.push(u, (v + 1) * 0.5);
        }
      }
    }
    const stride = nt + 1, sc = (nx + 1) * stride;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nt; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, b, c, b, d, c);
        idx.push(sc + a, sc + c, sc + b, sc + b, sc + c, sc + d);
      }
    }
    for (let i = 0; i < nx; i++) {
      const L0 = i * stride, L1 = (i + 1) * stride;
      idx.push(L0, L1, sc + L0, L1, sc + L1, sc + L0);
      const R0 = i * stride + nt, R1 = (i + 1) * stride + nt;
      idx.push(R0, sc + R0, R1, R1, sc + R0, sc + R1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingBox();
    return g;
  }

  function bearingCage(ri, ro, w, pockets) {
    const rMid = (ri + ro) * 0.5, thk = (ro - ri) * 0.45;
    const ringA = revolveX([[-w * 0.5, rMid - thk * 0.5], [-w * 0.5, rMid + thk * 0.5], [-w * 0.3, rMid + thk * 0.5], [-w * 0.3, rMid - thk * 0.5]], { seg: 36 });
    const ringB = revolveX([[w * 0.3, rMid - thk * 0.5], [w * 0.3, rMid + thk * 0.5], [w * 0.5, rMid + thk * 0.5], [w * 0.5, rMid - thk * 0.5]], { seg: 36 });
    const list = [ringA, ringB];
    for (let i = 0; i < pockets; i++) {
      const ang = ((i + 0.5) / pockets) * TAU;
      const bar = new THREE.BoxGeometry(w * 0.64, thk * 0.9, 0.018);
      bar.translate(0, rMid, 0);
      bar.rotateX(ang);
      list.push(bar);
    }
    return mergeGeos(list);
  }

  function sculptedAGB() {
    const list = [];
    const segs = 9, rCurve = 1.18, arc = 1.15;
    for (let i = 0; i < segs; i++) {
      const t = (i / (segs - 1)) - 0.5;
      const ang = t * arc + Math.PI;
      const b = new THREE.BoxGeometry(0.46, 0.22, 0.28);
      b.translate(0, rCurve, 0);
      b.rotateX(ang);
      list.push(b);
      const rib = new THREE.CylinderGeometry(0.11, 0.12, 0.50, 14);
      rib.rotateZ(Math.PI / 2);
      rib.translate(0, rCurve + 0.03, 0);
      rib.rotateX(ang);
      list.push(rib);
    }
    return mergeGeos(list);
  }

  function finnedAccessoryCylinder(len, rad, fins) {
    const list = [
      xf(new THREE.CylinderGeometry(rad, rad * 0.96, len, 24), g => g.rotateZ(Math.PI / 2)),
      xf(new THREE.CylinderGeometry(rad * 1.22, rad * 1.22, 0.04, 24), g => { g.rotateZ(Math.PI / 2); g.translate(-len * 0.48, 0, 0); }),
      xf(new THREE.SphereGeometry(rad * 0.92, 20, 12), g => { g.scale(0.45, 1, 1); g.translate(len * 0.48, 0, 0); })
    ];
    for (let i = 0; i < fins; i++) {
      const x = -len * 0.35 + (len * 0.72) * (i / Math.max(1, fins - 1));
      list.push(xf(new THREE.CylinderGeometry(rad * 1.13, rad * 1.13, 0.012, 24), g => { g.rotateZ(Math.PI / 2); g.translate(x, 0, 0); }));
    }
    return mergeGeos(list);
  }

  function sculptedFADEC() {
    const list = [
      new THREE.BoxGeometry(0.56, 0.14, 0.42),
      xf(new THREE.BoxGeometry(0.62, 0.025, 0.48), g => g.translate(0, -0.065, 0))
    ];
    for (let i = -5; i <= 5; i++) {
      list.push(xf(new THREE.BoxGeometry(0.50, 0.045, 0.012), g => g.translate(0, 0.085, i * 0.034)));
    }
    [-0.12, 0.12].forEach(z => {
      list.push(xf(new THREE.CylinderGeometry(0.038, 0.038, 0.09, 16), g => { g.rotateZ(Math.PI / 2); g.translate(-0.31, 0, z); }));
    });
    return mergeGeos(list);
  }

  function tubeClamp(rTube) {
    const r = rTube || 0.032;
    const band = xf(new THREE.TorusGeometry(r + 0.008, 0.009, 8, 20), g => g.rotateY(Math.PI / 2));
    const tab = xf(new THREE.BoxGeometry(0.028, 0.055, 0.016), g => g.translate(0, -(r + 0.032), 0));
    const bolt = xf(new THREE.CylinderGeometry(0.009, 0.009, 0.036, 6), g => { g.rotateX(Math.PI / 2); g.translate(0, -(r + 0.042), 0); });
    return mergeGeos([band, tab, bolt]);
  }

  // Aerospace Test-Cell Calibration Rail & Overhead Thrust-Measurement Gantry Stand!
  function buildTestCellStandGroup() {
    const grp = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.34 });
    const railMat  = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.88, roughness: 0.22 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x10b981, metalness: 0.4, roughness: 0.4 });

    // Dual precision floor rails along X (-4.6 to +8.8) at y = -2.96
    [-1.65, 1.65].forEach(z => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.11, 0.18), steelMat);
      beam.position.set(2.1, -2.96, z);
      grp.add(beam);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.035, 0.08), railMat);
      topRail.position.set(2.1, -2.89, z);
      grp.add(topRail);
    });
    // Cross-ties every 2.2 units
    for (let x = -4.2; x <= 8.6; x += 2.13) {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 3.48), steelMat);
      tie.position.set(x, -2.98, 0);
      grp.add(tie);
    }

    // Laser-etched Aerodynamic Station Calibration Scale Ruler (St.0 Intake -> St.8 Exhaust)
    const rc = document.createElement('canvas');
    rc.width = 1024; rc.height = 96;
    const ctx = rc.getContext('2d');
    ctx.fillStyle = '#141e2b';
    ctx.fillRect(0, 0, 1024, 96);
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 68; i++) {
      const px = (i / 68) * 984 + 20;
      const h = (i % 5 === 0) ? 26 : 12;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
    }
    const stations = [
      [-4.25, 'ST.1 LIP'],
      [-2.85, 'ST.2 FAN'],
      [-1.40, 'ST.2.5 LPC'],
      [0.35,  'ST.3 HPC'],
      [2.25,  'ST.4 COMB'],
      [3.75,  'ST.4.5 HPT'],
      [5.25,  'ST.5 LPT'],
      [7.25,  'ST.8 NOZZLE']
    ];
    ctx.font = 'bold 17px "Segoe UI",sans-serif';
    ctx.fillStyle = '#38bdf8';
    stations.forEach(st => {
      const px = ((st[0] - (-4.8)) / 13.8) * 984 + 20;
      ctx.fillStyle = '#10b981';
      ctx.fillRect(px - 2, 0, 4, 34);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(st[1], px - 32, 66);
    });
    const rTex = new THREE.CanvasTexture(rc);
    rTex.encoding = THREE.sRGBEncoding;
    const ruler = new THREE.Mesh(
      new THREE.PlaneGeometry(13.8, 0.56),
      new THREE.MeshBasicMaterial({ map: rTex, side: THREE.DoubleSide })
    );
    ruler.rotation.x = -Math.PI / 2.35;
    ruler.position.set(2.1, -2.86, 2.08);
    grp.add(ruler);

    // Subtle green calibration indicator strip
    const strip = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.018, 0.022), accentMat);
    strip.position.set(2.1, -2.87, 1.76);
    grp.add(strip);

    return grp;
  }

  function makeSpinnerTexture() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1a2029';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 44;
    ctx.lineCap = 'round';
    for (let k = -1; k <= 2; k++) {
      ctx.beginPath();
      for (let y = 80; y <= 490; y += 6) {
        const u = (y - 80) / 410;
        const x = (u * 1.65 + k) * 512;
        if (y === 80) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.fillStyle = '#b4bfd0';
    ctx.fillRect(0, 0, 512, 54);
    ctx.fillStyle = '#3e4858';
    for (let i = 0; i < 24; i++) {
      ctx.beginPath();
      ctx.arc((i + 0.5) * (512 / 24), 28, 5, 0, TAU);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makePerforatedBumpTexture(cols, rows, bgHex, dotHex) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bgHex || '#b8bec8';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = dotHex || '#28303c';
    const dx = 256 / cols, dy = 256 / rows;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const ox = (j % 2) * dx * 0.5;
        ctx.beginPath();
        ctx.arc((i + 0.5) * dx + ox, (j + 0.5) * dy, Math.min(dx, dy) * 0.26, 0, TAU);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeCascadeGridTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#a2aebe';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#18202c';
    for (let y = 8; y < 256; y += 24) {
      for (let x = 6; x < 256; x += 32) {
        ctx.fillRect(x, y, 24, 15);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createStudioEnvironment(renderer) {
    const env = new THREE.Scene();
    const room = new THREE.Mesh(
      new THREE.SphereGeometry(30, 32, 24),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.19, 0.23, 0.29), side: THREE.BackSide })
    );
    env.add(room);
    const addCard = (w, h, pos, look, r, g, b) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide })
      );
      m.position.set(pos[0], pos[1], pos[2]);
      m.lookAt(look[0], look[1], look[2]);
      env.add(m);
    };
    addCard(26, 7, [2, 16, 6], [0, 0, 0], 5.6, 5.7, 6.0);
    addCard(14, 14, [-16, 6, 12], [0, 0, 0], 2.8, 3.2, 4.1);
    addCard(16, 9, [16, 7, -12], [0, 0, 0], 4.2, 3.8, 3.3);
    addCard(42, 42, [0, -14, 0], [0, 0, 0], 0.05, 0.07, 0.10);
    addCard(34, 2.2, [0, 1.5, 22], [0, 0, 0], 2.4, 2.7, 3.2);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(env, 0.024).texture;
    pmrem.dispose();
    return tex;
  }

  return {
    mergeGeos,
    xf,
    revolveX,
    sculptedBlade,
    rotorDiskProfile,
    splinedShaftSection,
    machinedBevelGear,
    labyrinthSealRing,
    blockerDoorPanel,
    hexFlangeBolt,
    sculptedFuelNozzle,
    vsvLeverArm,
    lobedMixer,
    sculptedChevron,
    bearingCage,
    sculptedAGB,
    finnedAccessoryCylinder,
    sculptedFADEC,
    tubeClamp,
    buildTestCellStandGroup,
    makeSpinnerTexture,
    makePerforatedBumpTexture,
    makeCascadeGridTexture,
    createStudioEnvironment
  };
})();
