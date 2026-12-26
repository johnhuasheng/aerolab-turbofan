// ============================================================================
// AEROLAB SCIENTIFIC · Real 1D Compressible Two-Spool Turbofan Brayton Cycle,
// Turbomachinery Velocity Triangles (Euler Work, Reaction, Diffusion Factor) &
// High-Pressure Compressor (HPC) Map with Surge Line & Operating Trajectory!
// ============================================================================
window.AeroThermo = (function () {
  'use strict';

  const R = 287.05;
  const GAMMA_C = 1.40;
  const GAMMA_T = 1.33;
  const CP_C = (GAMMA_C * R) / (GAMMA_C - 1);
  const CP_T = (GAMMA_T * R) / (GAMMA_T - 1);
  const Q_LH = 43.15e6;

  function isaAtmosphere(altM) {
    const h = Math.max(0, Math.min(20000, altM));
    let T0, P0;
    if (h <= 11000) {
      const L = -0.0065;
      T0 = 288.15 + L * h;
      P0 = 101325 * Math.pow(T0 / 288.15, -9.80665 / (L * R));
    } else {
      T0 = 216.65;
      const P11 = 22632.06;
      P0 = P11 * Math.exp((-9.80665 * (h - 11000)) / (R * T0));
    }
    const rho0 = P0 / (R * T0);
    const a0 = Math.sqrt(GAMMA_C * R * T0);
    return { altM: h, T0, P0, rho0, a0 };
  }

  function solveConvergentNozzle(Pt, Tt, P0, gamma, cp, etaNoz) {
    const piCrit = Math.pow((gamma + 1) / 2, gamma / (gamma - 1));
    const npr = Pt / P0;
    const choked = npr >= piCrit;
    let Pe, Te, Me, Ve;
    if (choked) {
      Pe = Pt / piCrit;
      const TeIdeal = Tt * (2 / (gamma + 1));
      Te = Tt - etaNoz * (Tt - TeIdeal);
      Me = 1.0;
      Ve = Math.sqrt(Math.max(0, 2 * cp * (Tt - Te)));
    } else {
      Pe = P0;
      const TeIdeal = Tt * Math.pow(P0 / Pt, (gamma - 1) / gamma);
      Te = Tt - etaNoz * (Tt - TeIdeal);
      Ve = Math.sqrt(Math.max(0, 2 * cp * (Tt - Te)));
      const aE = Math.sqrt(gamma * R * Te);
      Me = Ve / aE;
    }
    const rhoE = Pe / (R * Te);
    return { choked, npr, piCrit, Pe, Te, Me, Ve, rhoE };
  }

  // Solve Mean-Line Stage Velocity Triangles (Inlet 1 -> Rotor Exit 2 -> Stator Exit 3)
  // Computes U (blade speed), Ca (axial vel), C1/C2 (absolute), W1/W2 (relative),
  // alpha1/alpha2, beta1/beta2, Euler work wu, Degree of Reaction, Lieblein Diffusion Factor!
  function solveStageVelocityTriangles(stageKey, n1Frac, n2Frac, vsvDeg, surgeOsc) {
    // Authentic aerodynamic pitchline radii (m) & turning angles calibrated to match Brayton Δh!
    const STAGES = {
      fan: { name: '宽弦风扇代表级 (Fan Pitchline)', rMean: 0.86, rpmMax: 3150,  spool: 'n1', caRef: 195, alpha1Deg: 0,  deflectDeg: 21, isTurbine: false, solidity: 1.45 },
      lpc: { name: '低压增压级第2级 (LPC Stg.2)',    rMean: 0.54, rpmMax: 3150,  spool: 'n1', caRef: 168, alpha1Deg: 12, deflectDeg: 20, isTurbine: false, solidity: 1.32 },
      hpc: { name: '高压压气机第3级 (HPC Stg.3)',    rMean: 0.31, rpmMax: 12600, spool: 'n2', caRef: 186, alpha1Deg: 16 - (vsvDeg || 0) * 0.45, deflectDeg: 18, isTurbine: false, solidity: 1.48 },
      hpt: { name: '单晶高压涡轮第1级 (HPT Stg.1)',  rMean: 0.36, rpmMax: 12600, spool: 'n2', caRef: 245, alpha1Deg: 65, deflectDeg: 96, isTurbine: true,  solidity: 1.52 },
      lpt: { name: '低压涡轮第2级 (LPT Stg.2)',      rMean: 0.62, rpmMax: 3150,  spool: 'n1', caRef: 195, alpha1Deg: 54, deflectDeg: 76, isTurbine: true,  solidity: 1.38 }
    };
    const cfg = STAGES[stageKey] || STAGES.hpc;
    const spoolFrac = Math.max(0.05, cfg.spool === 'n1' ? n1Frac : n2Frac);
    const rpm = spoolFrac * cfg.rpmMax;
    const U = (rpm * Math.PI / 30) * cfg.rMean;

    // During surge, axial velocity collapses sharply causing extreme incidence & Lieblein DF > 0.62 stall!
    const surgeDrop = surgeOsc ? Math.max(0.30, 1 - 0.58 * surgeOsc) : 1.0;
    const Ca = cfg.caRef * (0.16 + 0.84 * spoolFrac) * surgeDrop;

    const deg2rad = Math.PI / 180, rad2deg = 180 / Math.PI;
    let Cu1, Cu2, C1, C2, W1, W2, Wu1, Wu2, alpha1, alpha2, beta1, beta2, eulerWorkJkg, reaction, diffFactor;

    if (!cfg.isTurbine) {
      alpha1 = cfg.alpha1Deg;
      Cu1 = Ca * Math.tan(alpha1 * deg2rad);
      Wu1 = Cu1 - U;
      beta1 = Math.atan2(Wu1, Ca) * rad2deg;
      C1 = Math.hypot(Ca, Cu1);
      W1 = Math.hypot(Ca, Wu1);

      // In surge, flow turning demand relative to collapsed Ca drives DF past 0.60 stall limit
      const effDeflect = cfg.deflectDeg + (surgeOsc ? surgeOsc * 11 : 0);
      beta2 = Math.min(-4, beta1 + effDeflect);
      Wu2 = Ca * Math.tan(beta2 * deg2rad);
      Cu2 = Wu2 + U;
      alpha2 = Math.atan2(Cu2, Ca) * rad2deg;
      C2 = Math.hypot(Ca, Cu2);
      W2 = Math.hypot(Ca, Wu2);

      eulerWorkJkg = Math.max(0, U * (Cu2 - Cu1));
      reaction = Math.max(0.12, Math.min(0.92, 1 - (Cu1 + Cu2) / (2 * Math.max(10, U))));
      diffFactor = Math.max(0, 1 - W2 / Math.max(1, W1) + Math.abs(Cu2 - Cu1) / (2 * cfg.solidity * Math.max(1, W1)));
    } else {
      // Turbine Stage: NGV accelerates flow to high positive swirl alpha1; Rotor extracts swirl!
      alpha1 = cfg.alpha1Deg;
      Cu1 = Ca * Math.tan(alpha1 * deg2rad);
      Wu1 = Cu1 - U;
      beta1 = Math.atan2(Wu1, Ca) * rad2deg;
      C1 = Math.hypot(Ca, Cu1);
      W1 = Math.hypot(Ca, Wu1);

      beta2 = beta1 - cfg.deflectDeg;
      Wu2 = Ca * Math.tan(beta2 * deg2rad);
      Cu2 = Wu2 + U;
      alpha2 = Math.atan2(Cu2, Ca) * rad2deg;
      C2 = Math.hypot(Ca, Cu2);
      W2 = Math.hypot(Ca, Wu2);

      eulerWorkJkg = U * (Cu1 - Cu2); // Specific work extracted > 0
      reaction = Math.max(0.08, Math.min(0.85, (W2 * W2 - W1 * W1) / Math.max(100, 2 * eulerWorkJkg)));
      diffFactor = Math.max(0, 1 - W1 / Math.max(1, W2) * 0.65);
    }

    const workCoeffPsi = eulerWorkJkg / Math.max(100, U * U);
    const flowCoeffPhi = Ca / Math.max(10, U);

    return {
      key: stageKey, name: cfg.name, isTurbine: cfg.isTurbine,
      rpm, rMean: cfg.rMean, U, Ca,
      C1, C2, W1, W2, Cu1, Cu2, Wu1, Wu2,
      alpha1, alpha2, beta1, beta2,
      eulerWorkKJ: eulerWorkJkg / 1000,
      reaction, diffFactor, workCoeffPsi, flowCoeffPhi
    };
  }

  function solveCycle(params) {
    const altM = params.altM !== undefined ? params.altM : 0;
    const Ma0  = params.Ma0  !== undefined ? params.Ma0  : 0.0;
    const thr  = Math.max(0, Math.min(1, params.thr !== undefined ? params.thr : 0.55));
    const B    = params.B    !== undefined ? params.B    : 8.6;
    const etaC = params.etaC !== undefined ? params.etaC : 0.89;
    const etaT = params.etaT !== undefined ? params.etaT : 0.91;
    const revAmt = params.revAmt || 0;
    const surgeOsc = params.surgeOsc || 0; // >0 during compressor surge instability!
    const running = params.running !== false;

    const atm = isaAtmosphere(altM);
    const V0 = Ma0 * atm.a0;

    const sigmaI = Ma0 < 0.85 ? 0.992 : 0.985;
    const Tt2 = atm.T0 * (1 + ((GAMMA_C - 1) / 2) * Ma0 * Ma0);
    const Pt2 = atm.P0 * Math.pow(Tt2 / atm.T0, GAMMA_C / (GAMMA_C - 1)) * sigmaI;

    if (!running) {
      return {
        atm, V0, running: false,
        piFan: 1, piLPC: 1, piHPC: 1, opr: 1.0,
        mDotTotal: 0, mDotCore: 0, mDotBypass: 0, mDotFuel: 0, mDotHPC_corr: 0, surgeMarginPct: 100,
        fRatio: 0, thrustKN: 0, specificThrust: 0, tsfc: 0, etaTh: 0, etaP: 0, etaO: 0,
        stations: [
          { id: '0',  name: '自由来流',   Tt: atm.T0, Pt: atm.P0,  s: 0, Ma: Ma0 },
          { id: '2',  name: '进气出口',   Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 },
          { id: '13', name: '风扇外涵',   Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 },
          { id: '25', name: 'LPC 增压后', Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 },
          { id: '3',  name: 'HPC 压气末', Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 },
          { id: '4',  name: '燃烧室出口', Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 },
          { id: '45', name: 'HPT 膨胀后', Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 },
          { id: '5',  name: 'LPT 出口',   Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 },
          { id: '8',  name: '尾喷口出口', Tt: Tt2,    Pt: Pt2,     s: 0, Ma: 0 }
        ],
        coreNoz: { choked: false, Me: 0, Ve: 0, Te: atm.T0, Pe: atm.P0 },
        bypNoz:  { choked: false, Me: 0, Ve: 0, Te: atm.T0, Pe: atm.P0 }
      };
    }

    // Corrected (non-dimensional) spool loading: the same throttle position gives a higher corrected
    // speed N/√θ2 in cold air at altitude, so pressure ratios and corrected flow rise toward cruise.
    const theta2 = Tt2 / 288.15;
    const delta2 = Pt2 / 101325;
    const load = Math.min(1.03, (0.16 + 0.84 * Math.pow(thr, 1.05)) / Math.sqrt(theta2));
    const thrC = Math.max(0, Math.min(1.02, (load - 0.16) / 0.84));
    const piFan = 1.0 + (1.64 - 1.0) * Math.pow(load, 1.35);
    const piLPC = 1.0 + (2.38 - 1.0) * Math.pow(load, 1.40);
    // During surge limit-cycle oscillation, HPC mass flow collapses & PR spikes across the surge line!
    const surgePrSpike = 1 + surgeOsc * 0.14;
    const surgeFlowDrop = 1 - surgeOsc * 0.34;
    const piHPC = (1.0 + (17.5 - 1.0) * Math.pow(load, 1.55)) * surgePrSpike;

    const etaFan = Math.min(0.93, etaC + 0.02);
    const etaLPC = etaC;
    const etaHPC = Math.max(0.65, (etaC - 0.01) - surgeOsc * 0.18);

    const Pt13 = Pt2 * piFan;
    const Tt13 = Tt2 * (1 + (Math.pow(piFan, (GAMMA_C - 1) / GAMMA_C) - 1) / etaFan);

    const Pt25 = Pt2 * piLPC;
    const Tt25 = Tt2 * (1 + (Math.pow(piLPC, (GAMMA_C - 1) / GAMMA_C) - 1) / etaLPC);

    const Pt3 = Pt25 * piHPC;
    const Tt3 = Tt25 * (1 + (Math.pow(piHPC, (GAMMA_C - 1) / GAMMA_C) - 1) / etaHPC);
    const opr = Pt3 / Pt2;

    const etaB = 0.992, sigmaB = 0.955;
    // Turbine entry temperature scheduled as Tt4/Tt2 (θ2-scaled), so cruise Tt4 sits below takeoff Tt4
    const Tt4 = Math.max(Tt3 + 220, (940 + 995 * Math.pow(thrC, 0.88)) * theta2 + surgeOsc * 165);
    const Pt4 = Pt3 * sigmaB;
    const fRatio = Math.max(0.002, (CP_T * Tt4 - CP_C * Tt3) / (etaB * Q_LH - CP_T * Tt4));

    const etaMH = 0.99;
    const dT_HPT = (CP_C * (Tt3 - Tt25)) / ((1 + fRatio) * CP_T * etaMH);
    const Tt45 = Math.max(450, Tt4 - dT_HPT);
    const trHPT_ideal = Math.max(0.25, 1 - (1 - Tt45 / Tt4) / etaT);
    const Pt45 = Pt4 * Math.pow(trHPT_ideal, GAMMA_T / (GAMMA_T - 1));

    const etaML = 0.99;
    const workLP = CP_C * (B * (Tt13 - Tt2) + (Tt25 - Tt2));
    const dT_LPT = workLP / ((1 + fRatio) * CP_T * etaML);
    const Tt5 = Math.max(380, Tt45 - dT_LPT);
    const trLPT_ideal = Math.max(0.22, 1 - (1 - Tt5 / Tt45) / (etaT + 0.01));
    const Pt5 = Math.max(atm.P0 * 1.04, Pt45 * Math.pow(trLPT_ideal, GAMMA_T / (GAMMA_T - 1)));

    const coreNoz = solveConvergentNozzle(Pt5 * 0.985, Tt5, atm.P0, GAMMA_T, CP_T, 0.975);
    const bypNoz  = solveConvergentNozzle(Pt13 * 0.988, Tt13, atm.P0, GAMMA_C, CP_C, 0.982);

    const mDotCorr = 685 * (0.18 + 0.82 * Math.pow(Math.min(1, thrC), 0.92)) * surgeFlowDrop;
    const mDotTotal = mDotCorr * (delta2 / Math.sqrt(theta2));
    const mDotCore = mDotTotal / (1 + B);
    const mDotBypass = mDotTotal - mDotCore;
    const mDotFuel = mDotCore * fRatio;

    // Normalized HPC Corrected Mass Flow (0..100% map coordinates) & Surge Margin %!
    const mDotHPC_corr = (0.20 + 0.80 * Math.pow(load, 0.94)) * surgeFlowDrop; // 0..1.0
    const piSurgeAtFlow = 1.6 + 21.8 * Math.pow(mDotHPC_corr, 1.32);
    const surgeMarginPct = ((piSurgeAtFlow - piHPC) / Math.max(1, piHPC)) * 100;

    const A8  = coreNoz.Ve > 1 ? (mDotCore * (1 + fRatio)) / (coreNoz.rhoE * coreNoz.Ve) : 0;
    const A18 = bypNoz.Ve  > 1 ? mDotBypass / (bypNoz.rhoE * bypNoz.Ve) : 0;

    // Forward (gross) thrust of each stream, including pressure thrust of a choked nozzle
    const fCoreFwd = mDotCore * ((1 + fRatio) * coreNoz.Ve - V0) + A8 * (coreNoz.Pe - atm.P0);
    const fBypFwd  = mDotBypass * (bypNoz.Ve - V0) + A18 * (bypNoz.Pe - atm.P0);
    // Thrust reverser: blocker doors turn the bypass stream ~45° forward through the cascades with losses
    // (effective efflux cosine ≈ -0.72), core stream keeps pushing aft. Net reverse thrust ends up at
    // roughly 25–30 % of forward thrust, in line with high-bypass cascade reversers.
    const bypassDirCos = 1 - revAmt * 1.72;
    const fCore = fCoreFwd;
    const fBypass = mDotBypass * (bypNoz.Ve * bypassDirCos - V0) + A18 * (bypNoz.Pe - atm.P0) * Math.max(0, 1 - revAmt);
    const thrustN = fCore + fBypass;
    const thrustKN = thrustN / 1000;

    const specificThrust = mDotTotal > 0 ? thrustN / mDotTotal : 0;
    const tsfc = thrustN > 500 ? (mDotFuel * 1e6) / thrustN : 0;
    const fuelPower = mDotFuel * Q_LH;
    // Efficiencies with "effective" jet velocities (Veff = V0 + F/ṁ), so the pressure thrust of choked
    // nozzles is counted consistently in both thrust power and jet kinetic-energy gain.
    const vEffC = mDotCore > 0 ? V0 + fCoreFwd / mDotCore : V0;
    const vEffB = mDotBypass > 0 ? V0 + fBypFwd / mDotBypass : V0;
    const fwdThrust = fCoreFwd + fBypFwd;
    const thrustPower = fwdThrust * V0;
    const wastedKE = 0.5 * mDotCore * (vEffC - V0) * (vEffC - V0) + 0.5 * mDotBypass * (vEffB - V0) * (vEffB - V0);
    const jetKinPower = thrustPower + wastedKE;
    const etaTh = fuelPower > 1 ? Math.max(0, Math.min(0.75, jetKinPower / fuelPower)) : 0;
    const etaP  = (V0 > 1 && jetKinPower > 1 && fwdThrust > 0) ? Math.max(0, Math.min(1, thrustPower / jetKinPower)) : 0;
    const etaO  = etaTh * etaP;

    const entC = (T, P) => CP_C * Math.log(T / atm.T0) - R * Math.log(P / atm.P0);
    const entT = (T, P, sRef, TRef, PRef) => sRef + CP_T * Math.log(T / TRef) - R * Math.log(P / PRef);
    const s0  = 0;
    const s2  = entC(Tt2, Pt2);
    const s13 = entC(Tt13, Pt13);
    const s25 = entC(Tt25, Pt25);
    const s3  = entC(Tt3, Pt3);
    const s4  = s3 + CP_T * Math.log(Tt4 / Tt3) - R * Math.log(Pt4 / Pt3);
    const s45 = entT(Tt45, Pt45, s4, Tt4, Pt4);
    const s5  = entT(Tt5, Pt5, s45, Tt45, Pt45);
    const Pt8 = Pt5 * 0.985; // adiabatic nozzle: Tt8 = Tt5, small total-pressure loss
    const s8  = entT(Tt5, Pt8, s5, Tt5, Pt5);

    const stations = [
      { id: '0',  name: '自由来流',   Tt: atm.T0,     Pt: atm.P0,     s: s0,  Ma: Ma0 },
      { id: '2',  name: '进气出口',   Tt: Tt2,        Pt: Pt2,        s: s2,  Ma: Math.min(0.64, Ma0 * 0.72 + 0.16) },
      { id: '13', name: '风扇外涵',   Tt: Tt13,       Pt: Pt13,       s: s13, Ma: bypNoz.Me },
      { id: '25', name: 'LPC 增压后', Tt: Tt25,       Pt: Pt25,       s: s25, Ma: 0.44 },
      { id: '3',  name: 'HPC 压气末', Tt: Tt3,        Pt: Pt3,        s: s3,  Ma: 0.28 },
      { id: '4',  name: '燃烧室出口', Tt: Tt4,        Pt: Pt4,        s: s4,  Ma: 0.22 },
      { id: '45', name: 'HPT 膨胀后', Tt: Tt45,       Pt: Pt45,       s: s45, Ma: 0.52 },
      { id: '5',  name: 'LPT 出口',   Tt: Tt5,        Pt: Pt5,        s: s5,  Ma: 0.46 },
      { id: '8',  name: '尾喷口出口', Tt: Tt5,        Pt: Pt8,        s: s8,  Ma: coreNoz.Me, Ts: coreNoz.Te, Ps: coreNoz.Pe }
    ];

    return {
      atm, V0, running: true,
      piFan, piLPC, piHPC, opr, mDotHPC_corr, surgeMarginPct,
      mDotTotal, mDotCore, mDotBypass, mDotFuel, fRatio,
      thrustKN, specificThrust, tsfc, etaTh, etaP, etaO,
      coreNoz, bypNoz, stations
    };
  }

  return { isaAtmosphere, solveCycle, solveStageVelocityTriangles, R, CP_C, CP_T };
})();
