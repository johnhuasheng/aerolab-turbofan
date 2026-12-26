// Run the web page's own cycle solver (src_pro/thermo.js) at fixed operating points and write the
// results to web_reference.json, so the MATLAB re-implementation can be checked against it.
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'src_pro', 'thermo.js'), 'utf8');
const ctx = { window: {}, Math };
vm.createContext(ctx); vm.runInContext(src, ctx);
const T = ctx.window.AeroThermo;
const points = [
  { name: 'takeoff_SLS', altM: 0, Ma0: 0.0, thr: 1.00 },
  { name: 'climb_5km', altM: 5000, Ma0: 0.55, thr: 0.90 },
  { name: 'cruise_10.7km', altM: 10668, Ma0: 0.80, thr: 0.85 },
  { name: 'idle_SLS', altM: 0, Ma0: 0.0, thr: 0.15 },
];
const out = points.map(p => {
  const r = T.solveCycle({ ...p, B: 8.6, etaC: 0.89, etaT: 0.91 });
  return { ...p, piFan: r.piFan, piLPC: r.piLPC, piHPC: r.piHPC, opr: r.opr, Tt4: r.stations[5].Tt,
           mDotTotal: r.mDotTotal, mDotFuel: r.mDotFuel, thrustKN: r.thrustKN, tsfc: r.tsfc,
           etaTh: r.etaTh, etaP: r.etaP, Vcore: r.coreNoz.Ve, Vbyp: r.bypNoz.Ve,
           stations: r.stations.map(s => ({ id: s.id, Tt: s.Tt, Pt: s.Pt })) };
});
fs.writeFileSync(path.join(__dirname, 'web_reference.json'), JSON.stringify(out, null, 1));
out.forEach(o => console.log(o.name, 'F=', o.thrustKN.toFixed(1), 'kN  TSFC=', o.tsfc.toFixed(2), 'g/kN/s  OPR=', o.opr.toFixed(1), ' Tt4=', o.Tt4.toFixed(0)));
