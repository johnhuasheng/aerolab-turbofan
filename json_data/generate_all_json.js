#!/usr/bin/env node
/**
 * AEROLAB CF-X1000 · Standalone Full-Engine JSON & glTF 2.0 Batch Exporter
 * Usage (in C:\Users\HJK\Desktop\项目\涡扇发动机):
 *   node json_data/generate_all_json.js
 *
 * Loads local three.min.js + src_pro/{cad,assembly,thermo,cfd_import,cfd_fvm_data}.js
 * in memory and exports full 1,889-part exact instance coordinates, Three.js Scene JSON,
 * glTF 2.0 JSON, and multi-regime Brayton + CFD simulation JSON into json_data/.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = __dirname;

const sandbox = {
  window: {},
  self: {},
  console,
  Math,
  Date,
  Array,
  Float32Array,
  Uint16Array,
  Uint32Array,
  Uint8Array,
  DataView,
  ArrayBuffer,
  JSON,
  Object,
  Number,
  String,
  Boolean,
  RegExp,
  Error,
  parseFloat,
  parseInt,
  isNaN,
  isFinite,
  atob: b64 => Buffer.from(b64, 'base64').toString('binary'),
  btoa: bin => Buffer.from(bin, 'binary').toString('base64')
};
sandbox.window = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);

function loadScript(relPath) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  vm.runInContext(code, sandbox, { filename: relPath });
}

loadScript('three.min.js');
loadScript('src_pro/thermo.js');
loadScript('src_pro/cfd_import.js');
loadScript('src_pro/cfd_fvm_data.js');
loadScript('src_pro/cad.js');
loadScript('src_pro/assembly.js');

const THREE = sandbox.THREE;
const ASM = sandbox.AeroAssembly;
const THERMO = sandbox.AeroThermo;
const FVM = sandbox.AeroFVMData;

const SCALE_MM = 500.0;
const round4 = n => Math.round(n * 10000) / 10000;

// 1. Export all 1,889 exact part instances BOM JSON
const fullBom = {
  project: 'AEROLAB CF-X1000 High-Bypass Turbofan Digital Twin',
  generatedAt: new Date().toISOString(),
  unitScale: { engineUnitToMm: SCALE_MM, fanDiameterMm: 2160, totalLengthMm: 6210 },
  summary: {
    moduleCount: ASM.GROUPS.length,
    subassemblyCount: ASM.GROUPS.reduce((s, g) => s + g.subs.length, 0),
    totalSculptedParts: ASM.parts.length
  },
  flowpathContours: {
    coreRadiusTable: [[-3.15,0.92],[-2.15,1.02],[-0.65,0.98],[1.68,0.63],[2.02,0.86],[2.98,0.86],[3.18,0.72],[3.95,0.80],[5.85,1.06],[6.25,1.00],[7.25,0.76],[9.0,0.74]],
    nacelleRadiusTable: [[-3.95,2.08],[-3.35,2.26],[-1.8,2.30],[0.8,2.22],[3.4,1.98],[5.35,1.62],[9.0,1.55]],
    hubRadiusTable: [[-3.10,0.60],[-2.05,0.54],[-0.65,0.50],[1.68,0.51],[2.02,0.46],[3.18,0.50],[3.95,0.55],[5.85,0.63],[7.2,0.50]]
  },
  modules: ASM.GROUPS.map(g => ({
    id: g.id,
    code: g.code,
    name: g.name,
    nameEn: g.en,
    materialSpec: g.mat,
    stationRange: g.stage,
    partCount: g.parts.length,
    explodeAxial: g.ex,
    explodeRadial: g.er,
    subassemblies: g.subs.map(s => ({
      name: s.name,
      partCount: s.parts.length
    }))
  })),
  parts: ASM.parts.map(p => ({
    id: p.idx + 1,
    moduleCode: p.g.code,
    moduleId: p.g.id,
    subassembly: p.sub.name,
    name: p.name,
    materialKey: p.matKey,
    colorHex: '#' + p.col.getHexString(),
    pos: [round4(p.pos.x), round4(p.pos.y), round4(p.pos.z)],
    posMm: [round4(p.pos.x * SCALE_MM), round4(p.pos.y * SCALE_MM), round4(p.pos.z * SCALE_MM)],
    quat: [round4(p.quat.x), round4(p.quat.y), round4(p.quat.z), round4(p.quat.w)],
    explodeOffset: { axial: round4(p.ex), radial: round4(p.er), thetaRad: round4(p.th) },
    specimenWallPos: [round4(p.flatP.x), round4(p.flatP.y), round4(p.flatP.z)],
    rotorSpool: p.spin,
    kinematicTag: p.kin,
    cutawaySector: p.cutaway
  }))
};

const bomOut = path.join(OUT_DIR, '05_CFX1000_Full_1889_Parts_Instances.json');
fs.writeFileSync(bomOut, JSON.stringify(fullBom, null, 2), 'utf8');
console.log('Exported:', path.basename(bomOut), '(' + ASM.parts.length + ' parts)');
