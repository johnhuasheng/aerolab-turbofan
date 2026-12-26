// ============================================================================
// AEROLAB SCIENTIFIC · High-Res Moving-Boundary D2Q9 LBM CFD Solver
// Features:
//   1) Exact 1:1 Gas-Path Contour Binding to CF-X1000 3D Engine (hubR, coreR, nacR)
//   2) Real-Time Moving-Boundary Fluid-Structure Coupling: deploying Thrust
//      Reverser dynamically closes Blocker-Door lattice cells & opens Cascade
//      window cells so N-S equations naturally deflect the bypass jet!
//   3) Smooth Bilinear Upscaled Rendering + Iso-Contour Lines for both 2D Lab
//      Canvas AND 3D In-Situ Engine Meridional Cut-Plane Slice!
// ============================================================================
window.AeroLBM = (function () {
  'use strict';

  const CX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
  const CY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
  const W  = [4/9, 1/9, 1/9, 1/9, 1/9, 1/36, 1/36, 1/36, 1/36];
  const OPP = [0, 3, 4, 1, 2, 7, 8, 5, 6];

  // Physical domain for meridional engine slice (matches 3D engine X: [-4.5, +8.9], R: [0, 2.65])
  const X_MIN = -4.5, X_MAX = 8.9;
  const R_MAX = 2.65;

  function createSolver(nx, ny, asmContours) {
    const N = nx * ny;
    let f  = new Float32Array(N * 9);
    let f2 = new Float32Array(N * 9);
    const solid = new Uint8Array(N);
    const ux = new Float32Array(N);
    const uy = new Float32Array(N);
    const rho = new Float32Array(N);
    const curl = new Float32Array(N);
    const scalar = new Float32Array(N);

    let uInlet = 0.095;
    let tau = 0.542;
    let stepCount = 0;
    let mode = 'meridional'; // 'meridional' | 'cascade'
    let aoaDeg = 10;
    let reynolds = 280;
    let thrustDrive = 0.65;
    let revActive = false;

    const NP = 340;
    const px = new Float32Array(NP), py = new Float32Array(NP);
    function initParticles() {
      for (let i = 0; i < NP; i++) {
        px[i] = Math.random() * (nx - 3) + 1.5;
        py[i] = Math.random() * (ny - 3) + 1.5;
      }
    }
    initParticles();

    function setViscosityFromRe(Re) {
      reynolds = Math.max(70, Math.min(900, Re));
      const charLen = ny * 0.36;
      const nu = (uInlet * charLen) / reynolds;
      tau = Math.max(0.514, 3 * nu + 0.5);
    }

    function feq(k, r, u, v, u2) {
      const cu = CX[k] * u + CY[k] * v;
      return W[k] * r * (1 + 3 * cu + 4.5 * cu * cu - 1.5 * u2);
    }

    function pointInAirfoil(x, y, cx, cy, chord, aoaRad) {
      const dx = x - cx, dy = y - cy;
      const ca = Math.cos(aoaRad), sa = Math.sin(aoaRad);
      const lx = (dx * ca + dy * sa) / chord + 0.35;
      const ly = (-dx * sa + dy * ca) / chord;
      if (lx < 0 || lx > 1) return false;
      const t = 0.14;
      const yt = 5 * t * (0.2969 * Math.sqrt(lx) - 0.1260 * lx - 0.3516 * lx * lx + 0.2843 * lx * lx * lx - 0.1036 * lx * lx * lx * lx);
      const yc = 0.068 * 4 * lx * (1 - lx);
      return Math.abs(ly - yc) <= yt;
    }

    // Rasterize either 3-blade NACA cascade OR exact 1:1 CF-X1000 meridional flowpath walls!
    function updateWalls(resetAll) {
      solid.fill(0);
      if (mode === 'cascade') {
        const aoaRad = (-aoaDeg * Math.PI) / 180;
        const cx = nx * 0.28, chord = nx * 0.24;
        const centersY = [ny * 0.22, ny * 0.50, ny * 0.78];
        for (let y = 0; y < ny; y++) {
          for (let x = 0; x < nx; x++) {
            for (let b = 0; b < 3; b++) {
              if (pointInAirfoil(x, y, cx, centersY[b], chord, aoaRad)) {
                solid[y * nx + x] = 1;
                break;
              }
            }
          }
        }
      } else if (asmContours) {
        for (let y = 0; y < ny; y++) {
          const rPhys = (y / (ny - 1)) * R_MAX;
          for (let x = 0; x < nx; x++) {
            const xPhys = X_MIN + (x / (nx - 1)) * (X_MAX - X_MIN);
            const idx = y * nx + x;

            // 1) Center Spinner + Hub + Exhaust Tail Plug (x in [-4.02 .. +8.40])
            if (xPhys >= -4.02 && xPhys <= 8.40) {
              let rHub = 0;
              if (xPhys < -3.08) {
                rHub = 0.59 * Math.pow(Math.max(0, 1 - Math.pow((xPhys + 3.08) / 0.94, 2)), 0.56);
              } else if (xPhys <= 6.18) {
                rHub = asmContours.hubR(xPhys);
              } else {
                rHub = asmContours.coneR(xPhys);
              }
              if (rPhys <= rHub) { solid[idx] = 1; continue; }
            }

            // 2) Core Casing / Splitter Wall (x in [-2.52 .. +7.18])
            if (xPhys >= -2.52 && xPhys <= 7.18) {
              const rCore = asmContours.coreR(xPhys);
              if (Math.abs(rPhys - (rCore + 0.035)) <= 0.068) { solid[idx] = 1; continue; }
            }

            // 3) Outer Aerodynamic Nacelle Cowl (with Dynamic Moving-Boundary Thrust Reverser!)
            const cowlEnd = revActive ? 6.40 : 5.45;
            if (xPhys >= -4.02 && xPhys <= cowlEnd) {
              // When Reverser is deployed, open cascade exhaust port at x in [0.55 .. 1.68]!
              const inCascadePort = revActive && (xPhys > 0.55 && xPhys < 1.68);
              if (!inCascadePort) {
                const xSample = (revActive && xPhys > 1.68) ? (xPhys - 0.95) : xPhys;
                const rNac = asmContours.nacR(xSample) + 0.06;
                if (Math.abs(rPhys - rNac) <= 0.085) { solid[idx] = 1; continue; }
              }
            }

            // 4) Dynamic Blocker Door Wall (pivots down across bypass duct when Reverser deploys!)
            if (revActive && xPhys >= 1.62 && xPhys <= 2.28) {
              const uDoor = (xPhys - 1.62) / 0.66;
              const rTop = asmContours.nacR(1.68);
              const rBot = asmContours.coreR(2.15) + 0.08;
              const rDoor = rTop - (rTop - rBot) * uDoor;
              if (Math.abs(rPhys - rDoor) <= 0.085) { solid[idx] = 1; continue; }
            }
          }
        }
      }

      if (resetAll) {
        resetFlow();
      } else {
        // Initialize newly fluid cells smoothly when moving boundary shifts!
        const u2 = uInlet * uInlet;
        for (let i = 0; i < N; i++) {
          if (solid[i]) {
            ux[i] = 0; uy[i] = 0; rho[i] = 1.0;
            for (let k = 0; k < 9; k++) f[i * 9 + k] = W[k];
          } else if (rho[i] < 0.3) {
            rho[i] = 1.0; ux[i] = uInlet * 0.5; uy[i] = 0;
            for (let k = 0; k < 9; k++) f[i * 9 + k] = feq(k, 1.0, ux[i], 0, u2 * 0.25);
          }
        }
      }
    }

    function rebuildGeometry(newMode, newAoaDeg) {
      const modeChanged = newMode && newMode !== mode;
      if (newMode) mode = newMode;
      if (newAoaDeg !== undefined) aoaDeg = newAoaDeg;
      updateWalls(modeChanged || mode === 'cascade');
    }

    function setEngineCoupling(drive01, isRev) {
      thrustDrive = Math.max(0.05, Math.min(1.2, drive01));
      if (!!isRev !== revActive) {
        revActive = !!isRev;
        if (mode === 'meridional') updateWalls(false);
      }
    }

    function resetFlow() {
      stepCount = 0;
      const u2 = uInlet * uInlet;
      for (let i = 0; i < N; i++) {
        rho[i] = 1.0;
        ux[i] = solid[i] ? 0 : uInlet;
        uy[i] = 0;
        const b = i * 9;
        for (let k = 0; k < 9; k++) f[b + k] = feq(k, 1.0, ux[i], 0, solid[i] ? 0 : u2);
      }
    }

    function step() {
      const omega = 1.0 / tau;
      const oneMinusOmega = 1.0 - omega;
      const fanX0 = Math.floor((( -3.15 - X_MIN) / (X_MAX - X_MIN)) * nx);
      const fanX1 = Math.floor((( -2.55 - X_MIN) / (X_MAX - X_MIN)) * nx);
      const coreJetX0 = Math.floor((( 2.10 - X_MIN) / (X_MAX - X_MIN)) * nx);
      const coreJetX1 = Math.floor((( 3.40 - X_MIN) / (X_MAX - X_MIN)) * nx);

      for (let y = 0; y < ny; y++) {
        const yOff = y * nx;
        const rPhys = (y / (ny - 1)) * R_MAX;
        for (let x = 0; x < nx; x++) {
          const i = yOff + x;
          if (solid[i]) { ux[i] = 0; uy[i] = 0; rho[i] = 1.0; continue; }
          const b = i * 9;
          const f0 = f[b], f1 = f[b+1], f2c = f[b+2], f3 = f[b+3], f4 = f[b+4],
                f5 = f[b+5], f6 = f[b+6], f7 = f[b+7], f8 = f[b+8];
          let r = f0 + f1 + f2c + f3 + f4 + f5 + f6 + f7 + f8;
          if (r < 0.25 || r > 2.8 || isNaN(r)) r = 1.0;
          let u = (f1 - f3 + f5 - f6 - f7 + f8) / r;
          let v = (f2c - f4 + f5 + f6 - f7 - f8) / r;

          // Turbomachinery Actuator-Disk Momentum Source in Meridional Mode!
          if (mode === 'meridional') {
            if (x >= fanX0 && x <= fanX1 && rPhys < 2.22) {
              u += 0.0042 * thrustDrive;
            } else if (x >= coreJetX0 && x <= coreJetX1 && rPhys < 0.84) {
              u += 0.0052 * thrustDrive;
            }
            // Guide vane cascade angle (-48 deg forward) when exiting reverser cascade port!
            if (revActive && rPhys > 2.05 && rPhys < 2.42) {
              const xPhys = X_MIN + (x / (nx - 1)) * (X_MAX - X_MIN);
              if (xPhys > 0.55 && xPhys < 1.68) {
                u -= 0.0065 * thrustDrive;
                v += 0.0068 * thrustDrive;
              }
            }
          }

          const spd = Math.hypot(u, v);
          if (spd > 0.25) { const sc = 0.25 / spd; u *= sc; v *= sc; }

          rho[i] = r; ux[i] = u; uy[i] = v;
          const u2 = u * u + v * v;
          for (let k = 0; k < 9; k++) {
            const cu = CX[k] * u + CY[k] * v;
            f[b + k] = oneMinusOmega * f[b + k] + omega * (W[k] * r * (1 + 3 * cu + 4.5 * cu * cu - 1.5 * u2));
          }
        }
      }

      // Streaming + Exact Bounce-Back
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const i = y * nx + x;
          if (solid[i]) continue;
          const b = i * 9;
          for (let k = 0; k < 9; k++) {
            const xn = x + CX[k];
            let yn = y + CY[k];
            if (mode === 'cascade') {
              if (yn < 0) yn = ny - 1;
              else if (yn >= ny) yn = 0;
            } else {
              // Symmetry condition along engine centerline y=0; free-stream top y=ny-1
              if (yn < 0) { f2[b + OPP[k]] = f[b + k]; continue; }
              if (yn >= ny) { f2[b + k] = feq(k, 1.0, uInlet * 0.65, 0, uInlet * uInlet * 0.42); continue; }
            }
            if (xn < 0 || xn >= nx) continue;
            const ni = yn * nx + xn;
            if (solid[ni]) f2[b + OPP[k]] = f[b + k];
            else f2[ni * 9 + k] = f[b + k];
          }
        }
      }

      // Left Inlet & Right Zero-Gradient Outflow
      const uInEff = mode === 'meridional' ? uInlet * (0.55 + 0.45 * thrustDrive) : uInlet;
      const u2In = uInEff * uInEff;
      for (let y = 0; y < ny; y++) {
        const iL = y * nx, iR = y * nx + (nx - 1);
        if (!solid[iL]) {
          const vyP = 0.0009 * Math.sin(stepCount * 0.08 + y * 0.18);
          for (let k = 0; k < 9; k++) f2[iL * 9 + k] = feq(k, 1.0, uInEff, vyP, u2In);
        }
        if (!solid[iR]) {
          for (let k = 0; k < 9; k++) f2[iR * 9 + k] = f2[(iR - 1) * 9 + k];
        }
      }

      const tmp = f; f = f2; f2 = tmp;
      stepCount++;

      // Advect Streamline Tracers
      for (let p = 0; p < NP; p++) {
        const gx = Math.max(0, Math.min(nx - 2, Math.floor(px[p])));
        const gy = Math.max(0, Math.min(ny - 2, Math.floor(py[p])));
        const idx = gy * nx + gx;
        px[p] += ux[idx] * 2.8;
        py[p] += uy[idx] * 2.8;
        if (px[p] >= nx - 2 || px[p] < 1 || py[p] < 0.6 || py[p] >= ny - 1.2 || solid[idx]) {
          px[p] = 1.5 + Math.random() * 4.0;
          py[p] = 1.5 + Math.random() * (ny - 3.0);
        }
      }
    }

    function computeScalarField(fieldType) {
      if (fieldType === 'vorticity') {
        for (let y = 1; y < ny - 1; y++) {
          for (let x = 1; x < nx - 1; x++) {
            const i = y * nx + x;
            if (solid[i]) { scalar[i] = 0.5; continue; }
            const dvdx = (uy[i + 1] - uy[i - 1]) * 0.5;
            const dudy = (ux[i + nx] - ux[i - nx]) * 0.5;
            curl[i] = dvdx - dudy;
            scalar[i] = Math.max(0, Math.min(1, 0.5 + curl[i] * 16));
          }
        }
      } else if (fieldType === 'pressure') {
        for (let i = 0; i < N; i++) {
          scalar[i] = solid[i] ? 0 : Math.max(0, Math.min(1, 0.5 + (rho[i] - 1.0) / 0.042));
        }
      } else {
        const refMax = uInlet * 2.35;
        for (let i = 0; i < N; i++) {
          scalar[i] = solid[i] ? 0 : Math.min(1, Math.hypot(ux[i], uy[i]) / refMax);
        }
      }
    }

    function colormap(v, fieldType, outRGB) {
      if (fieldType === 'vorticity') {
        const w = (v - 0.5) * 2;
        if (w >= 0) { outRGB[0] = 18 + 237 * w; outRGB[1] = 26 + 115 * Math.pow(w, 0.72); outRGB[2] = 42 - 22 * w; }
        else { const aw = -w; outRGB[0] = 18 + 25 * aw; outRGB[1] = 26 + 178 * aw; outRGB[2] = 42 + 213 * aw; }
        return;
      }
      // Crisp ANSYS/ParaView Jet-Turbo Rainbow Colormap
      if (v < 0.25) { const k = v / 0.25; outRGB[0] = 18 + 8 * k; outRGB[1] = 42 + 138 * k; outRGB[2] = 135 + 105 * k; }
      else if (v < 0.50) { const k = (v - 0.25) / 0.25; outRGB[0] = 26 + 38 * k; outRGB[1] = 180 + 55 * k; outRGB[2] = 240 - 145 * k; }
      else if (v < 0.75) { const k = (v - 0.50) / 0.25; outRGB[0] = 64 + 188 * k; outRGB[1] = 235 - 42 * k; outRGB[2] = 95 - 75 * k; }
      else { const k = (v - 0.75) / 0.25; outRGB[0] = 252 - 12 * k; outRGB[1] = 193 - 155 * k; outRGB[2] = 20 + 20 * k; }
    }

    const _rgb = [0, 0, 0];
    // Render with Iso-Contours & Velocity Streaks (supports transparent solid walls for 3D In-Situ Slice!)
    function renderToCanvas(canvas, fieldType, opts) {
      opts = opts || {};
      const transparentWalls = !!opts.transparentWalls;
      const mirrorLowerHalf = !!opts.mirrorLowerHalf; // For full 3D engine symmetric meridional plane!
      computeScalarField(fieldType);

      const cw = canvas.width, ch = canvas.height;
      const ctx = canvas.getContext('2d');
      if (!canvas._img || canvas._img.width !== cw || canvas._img.height !== ch) {
        canvas._img = ctx.createImageData(cw, ch);
      }
      const d = canvas._img.data;

      for (let pyIdx = 0; pyIdx < ch; pyIdx++) {
        let vNorm = 1.0 - pyIdx / (ch - 1); // 1 at top -> 0 at bottom
        if (mirrorLowerHalf) {
          vNorm = Math.abs(vNorm * 2 - 1);  // 1 at top (+R), 0 at center axis, 1 at bottom (-R)!
        }
        const gyF = vNorm * (ny - 1);
        const y0 = Math.min(ny - 2, Math.floor(gyF)), y1 = y0 + 1, ty = gyF - y0;

        for (let pxIdx = 0; pxIdx < cw; pxIdx++) {
          const gxF = (pxIdx / (cw - 1)) * (nx - 1);
          const x0 = Math.min(nx - 2, Math.floor(gxF)), x1 = x0 + 1, tx = gxF - x0;

          const i00 = y0 * nx + x0, i10 = y0 * nx + x1, i01 = y1 * nx + x0, i11 = y1 * nx + x1;
          const o = (pyIdx * cw + pxIdx) * 4;

          if (solid[i00] && solid[i11]) {
            if (transparentWalls) {
              d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 0;
            } else {
              d[o] = 22; d[o + 1] = 30; d[o + 2] = 42; d[o + 3] = 255;
            }
            continue;
          }

          // Bilinear interpolation of scalar field for silky-smooth high-res contours!
          const sTop = scalar[i01] * (1 - tx) + scalar[i11] * tx;
          const sBot = scalar[i00] * (1 - tx) + scalar[i10] * tx;
          const val = sBot * (1 - ty) + sTop * ty;

          colormap(val, fieldType, _rgb);

          // Subtle dark iso-contour bands every 0.125 interval (authentic CFD post-processor look!)
          const iso = Math.abs(((val * 9) % 1) - 0.5);
          const isoDark = iso < 0.045 ? 0.80 : 1.0;

          d[o]     = _rgb[0] * isoDark;
          d[o + 1] = _rgb[1] * isoDark;
          d[o + 2] = _rgb[2] * isoDark;
          if (transparentWalls) {
            // Soft alpha fade at outer free-stream edges so 3D cut-plane blends naturally into studio!
            const edgeFade = Math.min(1, (1 - vNorm) * 4.5) * Math.min(1, (pxIdx / cw) * 9) * Math.min(1, ((cw - pxIdx) / cw) * 7);
            d[o + 3] = Math.round(215 * Math.max(0, Math.min(1, edgeFade)));
          } else {
            d[o + 3] = 255;
          }
        }
      }
      ctx.putImageData(canvas._img, 0, 0);

      // Draw crisp integrated streamline tracers
      const sxScale = cw / nx;
      const syScale = mirrorLowerHalf ? (ch * 0.5) / ny : ch / ny;
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = Math.max(1.0, cw / 320);
      ctx.beginPath();
      for (let p = 0; p < NP; p++) {
        const gx = Math.max(0, Math.min(nx - 1, Math.floor(px[p])));
        const gy = Math.max(0, Math.min(ny - 1, Math.floor(py[p])));
        const idx = gy * nx + gx;
        if (solid[idx]) continue;
        const xPix = px[p] * sxScale;
        const yPixUp = mirrorLowerHalf ? (ch * 0.5 - py[p] * syScale) : (ch - py[p] * syScale);
        ctx.moveTo(xPix, yPixUp);
        ctx.lineTo(xPix - ux[idx] * 24 * sxScale, yPixUp + uy[idx] * 24 * syScale);
        if (mirrorLowerHalf) {
          const yPixDn = ch * 0.5 + py[p] * syScale;
          ctx.moveTo(xPix, yPixDn);
          ctx.lineTo(xPix - ux[idx] * 24 * sxScale, yPixDn - uy[idx] * 24 * syScale);
        }
      }
      ctx.stroke();
    }

    setViscosityFromRe(280);
    rebuildGeometry('cascade', 10);
    // Pre-warm 160 iterations so flow wakes & boundary layers are already established on first frame!
    for (let w = 0; w < 160; w++) step();

    return {
      nx, ny, X_MIN, X_MAX, R_MAX,
      step,
      resetFlow,
      rebuildGeometry,
      setViscosityFromRe,
      setEngineCoupling,
      renderToCanvas,
      getStats: () => ({ stepCount, tau, reynolds, mode, aoaDeg, uInlet, revActive })
    };
  }

  return { createSolver, X_MIN, X_MAX, R_MAX };
})();
