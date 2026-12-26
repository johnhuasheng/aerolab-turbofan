#!/usr/bin/env python3
"""
AEROLAB CF-X1000 · OpenCASCADE (OCC) Exact NURBS B-Rep Solid CAD Generator
Outputs ISO-10303-21 (.STEP) Solid & Multi-Body Assembly files (units: mm)
that open natively in SolidWorks, NX, CATIA, Creo, SpaceClaim & ANSYS Workbench
as smooth mathematical NURBS solids (NOT faceted STL meshes!).

Generated SolidWorks-ready CAD files in cad_solidworks/:
  01_CFX1000_Fan_Blade_Solid.step            - Twisted S-swept wide-chord fan blade + platform + dovetail root
  02_CFX1000_Full_Fan_Rotor_Assembly.step    - Spinner + Titanium hub disk + 22 NURBS fan blades + locknut
  03_CFX1000_Annular_Combustor_Assembly.step - Stepped flame liners + dome + dual manifolds + 18 elbow fuel nozzles
  04_CFX1000_16Lobe_Exhaust_Mixer.step       - 3D sinusoidal 16-lobe star exhaust mixer lofted solid
  05_CFX1000_Turbofan_Cutaway_Assembly.step  - Complete engine cutaway assembly (nacelle, spools, disks, plug)
  06_CFX1000_Internal_Fluid_Domain_CFD.step  - Watertight internal flow volume for SolidWorks Flow Simulation / Fluent
  07_SolidWorks_Native_Blade_Macro.bas       - Native SolidWorks VBA Macro to build feature-tree SLDPRT from scratch
"""
import math
import os
import gmsh

SCALE_MM = 500.0  # 1 model unit = 500 mm -> Fan diameter ~ 2,160 mm (realistic 2.16m high-bypass turbofan!)
TAU = math.pi * 2.0

CORE_TBL = [
    (-3.15, 0.92), (-2.15, 1.02), (-0.65, 0.98), (1.68, 0.63),
    (2.02, 0.86), (2.98, 0.86), (3.18, 0.72), (3.95, 0.80),
    (5.85, 1.06), (6.25, 1.00), (7.25, 0.76), (8.40, 0.74)
]
NAC_TBL = [
    (-3.95, 2.08), [-3.35, 2.26], [-1.80, 2.30], [0.80, 2.22],
    [3.40, 1.98], [5.38, 1.62]
]
HUB_TBL = [
    (-3.10, 0.60), (-2.05, 0.54), (-0.65, 0.50), (1.68, 0.51),
    (2.02, 0.46), (3.18, 0.50), (3.95, 0.55), (5.85, 0.63), (6.25, 0.58)
]


def interp(tbl, x):
    if x <= tbl[0][0]:
        return tbl[0][1]
    for i in range(1, len(tbl)):
        if x <= tbl[i][0]:
            x0, y0 = tbl[i - 1]
            x1, y1 = tbl[i]
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return tbl[-1][1]


def reset_occ(model_name):
    gmsh.model.remove()
    gmsh.model.add(model_name)
    gmsh.option.setString("Geometry.OCCTargetUnit", "MM")


def revolve_profile_solid(occ, pts_xr, angle=TAU):
    """Create an exact B-Rep solid of revolution around the X-axis from closed [(x_mm, r_mm), ...] polygon."""
    p_tags = [occ.addPoint(x, r, 0.0) for (x, r) in pts_xr]
    l_tags = []
    n = len(p_tags)
    for i in range(n):
        p0, p1 = p_tags[i], p_tags[(i + 1) % n]
        l_tags.append(occ.addLine(p0, p1))
    wire = occ.addCurveLoop(l_tags)
    face = occ.addPlaneSurface([wire])
    rev = occ.revolve([(2, face)], 0, 0, 0, 1, 0, 0, angle)
    occ.remove([(2, face)], recursive=True)
    solids = [tag for (dim, tag) in rev if dim == 3]
    return solids[0]


def make_nurbs_fan_blade_solid(occ, r_hub_mm=300.0, span_mm=780.0, n_sec=10, include_root=True):
    """Loft an exact cubic NURBS wide-chord S-swept twisted fan blade solid + dovetail root!"""
    wires = []
    N = 14
    # Generate NACA cambered airfoil stations from root (-12mm embed into platform) to tip
    for j in range(n_sec):
        fr = j / (n_sec - 1)
        y_rad = r_hub_mm - 6.0 + (span_mm + 6.0) * fr
        chord = (0.46 + (0.76 - 0.46) * (fr ** 0.85)) * SCALE_MM
        twist = 1.02 + (0.32 - 1.02) * (fr ** 0.90)
        sweep = (0.35 * (1.55 * fr * fr - 0.68 * fr * fr * fr - 0.14 * fr)) * SCALE_MM
        lean = (0.06 * math.sin(fr * math.pi)) * SCALE_MM
        t_ratio = 0.078 - 0.024 * fr
        cam = 0.055

        ring_pts = []
        # Upper surface (leading edge xc=0 -> trailing edge xc=1)
        for i in range(N + 1):
            xc = 0.5 * (1.0 - math.cos(math.pi * i / N))
            yt = 5.0 * t_ratio * (0.2969 * math.sqrt(xc) - 0.1260 * xc - 0.3516 * xc * xc + 0.2843 * (xc ** 3) - 0.1036 * (xc ** 4))
            yc = cam * 4.0 * xc * (1.0 - xc)
            ring_pts.append((xc, yc + yt))
        # Lower surface (trailing edge -> leading edge, excluding endpoints)
        for i in range(N - 1, 0, -1):
            xc = 0.5 * (1.0 - math.cos(math.pi * i / N))
            yt = 5.0 * t_ratio * (0.2969 * math.sqrt(xc) - 0.1260 * xc - 0.3516 * xc * xc + 0.2843 * (xc ** 3) - 0.1036 * (xc ** 4))
            yc = cam * 4.0 * xc * (1.0 - xc)
            ring_pts.append((xc, yc - yt))

        ct, st = math.cos(twist), math.sin(twist)
        occ_pts = []
        for (xc, y_air) in ring_pts:
            u = (xc - 0.46) * chord + sweep
            v = y_air * chord + lean
            px = -2.98 * SCALE_MM + (u * ct + v * st)
            pz = -u * st + v * ct
            occ_pts.append(occ.addPoint(px, y_rad, pz))

        # Periodic closed B-Spline wire
        bs = occ.addBSpline(occ_pts + [occ_pts[0]])
        wires.append(occ.addCurveLoop([bs]))

    blade_out = occ.addThruSections(wires, makeSolid=True, makeRuled=False)
    blade_tag = [t for (d, t) in blade_out if d == 3][0]
    occ.remove([(1, w) for w in wires], recursive=False)

    if not include_root:
        return blade_tag

    # Add machined root platform + trapezoidal dovetail tang and Boolean-fuse into 1 single solid body!
    cx_root = -2.98 * SCALE_MM
    plat_len = 215.0
    plat_w = 82.0
    plat_h = 18.0
    plat = occ.addBox(cx_root - plat_len * 0.5, r_hub_mm - plat_h, -plat_w * 0.5, plat_len, plat_h + 2.0, plat_w)

    # Dovetail cross-section extruded along X
    y_top = r_hub_mm - plat_h + 1.0
    y_bot = y_top - 34.0
    dt_pts = [
        occ.addPoint(cx_root - plat_len * 0.45, y_top, -17.0),
        occ.addPoint(cx_root - plat_len * 0.45, y_bot + 7.0, -31.0),
        occ.addPoint(cx_root - plat_len * 0.45, y_bot, -23.0),
        occ.addPoint(cx_root - plat_len * 0.45, y_bot, 23.0),
        occ.addPoint(cx_root - plat_len * 0.45, y_bot + 7.0, 31.0),
        occ.addPoint(cx_root - plat_len * 0.45, y_top, 17.0),
    ]
    dt_lines = [occ.addLine(dt_pts[i], dt_pts[(i + 1) % len(dt_pts)]) for i in range(len(dt_pts))]
    dt_loop = occ.addCurveLoop(dt_lines)
    dt_face = occ.addPlaneSurface([dt_loop])
    dt_ext = occ.extrude([(2, dt_face)], plat_len * 0.90, 0, 0)
    dt_tag = [t for (d, t) in dt_ext if d == 3][0]

    fused, _ = occ.fuse([(3, blade_tag)], [(3, plat), (3, dt_tag)])
    return fused[0][1]


def build_01_single_fan_blade(out_dir):
    reset_occ("CFX1000_Fan_Blade")
    occ = gmsh.model.occ
    make_nurbs_fan_blade_solid(occ, include_root=True)
    occ.synchronize()
    path = os.path.join(out_dir, "01_CFX1000_Fan_Blade_Solid.step")
    gmsh.write(path)
    print("Exported:", os.path.basename(path), "Solids:", len(gmsh.model.getEntities(3)))


def build_02_full_fan_rotor(out_dir):
    reset_occ("CFX1000_Fan_Rotor_Assembly")
    occ = gmsh.model.occ
    S = SCALE_MM

    # 1. Parabolic Spinner Cone Solid
    sp_pts = [(-3.08 * S, 0.08 * S)]
    for i in range(14, -1, -1):
        t = i / 14.0
        x = -4.02 + 0.94 * t
        r = max(0.004, 0.59 * ((max(0.0, 1.0 - ((x + 3.08) / 0.94) ** 2)) ** 0.56))
        sp_pts.append((x * S, r * S))
    sp_pts.append((-3.98 * S, 0.08 * S))
    revolve_profile_solid(occ, sp_pts)

    # 2. Titanium Fan Hub Disk Solid
    disk_pts = [(x * S, r * S) for (x, r) in [
        (-3.14, 0.15), (-3.14, 0.595), (-2.82, 0.605), (-2.82, 0.50),
        (-2.68, 0.46), (-2.68, 0.22), (-2.55, 0.22), (-2.55, 0.15)
    ]]
    revolve_profile_solid(occ, disk_pts)

    # 3. 22 Circular-Patterned NURBS Wide-Chord Fan Blades!
    master_blade = make_nurbs_fan_blade_solid(occ, include_root=True)
    for k in range(1, 22):
        cp = occ.copy([(3, master_blade)])
        occ.rotate(cp, 0, 0, 0, 1, 0, 0, (k / 22.0) * TAU)

    occ.synchronize()
    path = os.path.join(out_dir, "02_CFX1000_Full_Fan_Rotor_Assembly.step")
    gmsh.write(path)
    print("Exported:", os.path.basename(path), "Solids:", len(gmsh.model.getEntities(3)))


def build_03_combustor_assembly(out_dir):
    reset_occ("CFX1000_Annular_Combustor")
    occ = gmsh.model.occ
    S = SCALE_MM

    # Outer & Inner Stepped Flame Liners + Dome (240-deg cutaway so interior nozzles show clearly in SolidWorks!)
    ang = math.radians(250.0)
    revolve_profile_solid(occ, [(x * S, r * S) for (x, r) in [
        (2.04, 0.78), (2.35, 0.81), (2.72, 0.76), (3.06, 0.72),
        (3.06, 0.695), (2.70, 0.735), (2.33, 0.785), (2.04, 0.755)
    ]], angle=ang)
    revolve_profile_solid(occ, [(x * S, r * S) for (x, r) in [
        (2.04, 0.53), (2.45, 0.50), (3.06, 0.48), (3.06, 0.505), (2.45, 0.525), (2.04, 0.555)
    ]], angle=TAU)
    revolve_profile_solid(occ, [(x * S, r * S) for (x, r) in [
        (1.99, 0.53), (1.99, 0.79), (2.04, 0.79), (2.04, 0.53)
    ]], angle=ang)

    # Dual Fuel Distribution Manifolds (Tori around X axis)
    t1 = occ.addTorus(1.86 * S, 0, 0, 0.96 * S, 0.022 * S)
    occ.rotate([(3, t1)], 1.86 * S, 0, 0, 0, 1, 0, math.pi * 0.5)
    t2 = occ.addTorus(1.94 * S, 0, 0, 0.99 * S, 0.017 * S)
    occ.rotate([(3, t2)], 1.94 * S, 0, 0, 0, 1, 0, math.pi * 0.5)

    # 18 Forged Elbow Fuel Injectors + Swirlers
    swirl_master = revolve_profile_solid(occ, [
        ((2.04 - 0.06) * S, 0.036 * S), ((2.04 - 0.06) * S, 0.088 * S),
        ((2.04 + 0.06) * S, 0.105 * S), ((2.04 + 0.06) * S, 0.045 * S)
    ])
    occ.translate([(3, swirl_master)], 0, 0.665 * S, 0)

    # Swept pipe fuel stem + nozzle head + mounting flange
    p_pts = [
        occ.addPoint(1.86 * S, 0.96 * S, 0),
        occ.addPoint(1.95 * S, 0.95 * S, 0),
        occ.addPoint(1.98 * S, 0.88 * S, 0),
        occ.addPoint(1.98 * S, 0.69 * S, 0),
        occ.addPoint(2.04 * S, 0.665 * S, 0),
    ]
    sp_curve = occ.addBSpline(p_pts)
    sp_wire = occ.addWire([sp_curve])
    prof_disk = occ.addDisk(1.86 * S, 0.96 * S, 0, 0.018 * S, 0.018 * S)
    occ.rotate([(2, prof_disk)], 1.86 * S, 0.96 * S, 0, 0, 1, 0, math.pi * 0.5)
    pipe_out = occ.addPipe([(2, prof_disk)], sp_wire)
    pipe_tag = [t for (d, t) in pipe_out if d == 3][0]
    occ.remove([(2, prof_disk), (1, sp_wire), (1, sp_curve)], recursive=False)

    for k in range(1, 18):
        ang_k = (k / 18.0) * TAU
        c1 = occ.copy([(3, swirl_master)])
        c2 = occ.copy([(3, pipe_tag)])
        occ.rotate(c1 + c2, 0, 0, 0, 1, 0, 0, ang_k)

    occ.synchronize()
    path = os.path.join(out_dir, "03_CFX1000_Annular_Combustor_Assembly.step")
    gmsh.write(path)
    print("Exported:", os.path.basename(path), "Solids:", len(gmsh.model.getEntities(3)))


def build_04_lobed_mixer(out_dir):
    reset_occ("CFX1000_16Lobe_Exhaust_Mixer")
    occ = gmsh.model.occ
    S = SCALE_MM
    # Loft outer surface & inner offset surface across 5 axial stations, or loft closed thick-walled annular cross-sections?
    # Note: Solid between two concentric closed wires at each station -> loft outer solid and boolean-cut inner solid!
    outer_wires = []
    inner_wires = []
    n_sec = 6
    n_pts = 96
    thick = 0.020 * S
    for j in range(n_sec):
        u = j / (n_sec - 1)
        x = (6.18 + 0.74 * u) * S
        amp = (0.025 + 0.165 * (u ** 1.25)) * S
        r_mean = (0.94 - 0.03 * u) * S
        pts_o, pts_i = [], []
        for i in range(n_pts):
            th = (i / n_pts) * TAU
            r_mid = r_mean + amp * math.cos(16.0 * th)
            ro = r_mid + thick * 0.5
            ri = r_mid - thick * 0.5
            pts_o.append(occ.addPoint(x, ro * math.cos(th), ro * math.sin(th)))
            pts_i.append(occ.addPoint(x, ri * math.cos(th), ri * math.sin(th)))
        bs_o = occ.addBSpline(pts_o + [pts_o[0]])
        bs_i = occ.addBSpline(pts_i + [pts_i[0]])
        outer_wires.append(occ.addCurveLoop([bs_o]))
        inner_wires.append(occ.addCurveLoop([bs_i]))

    sol_o = [t for (d, t) in occ.addThruSections(outer_wires, makeSolid=True, makeRuled=False) if d == 3][0]
    sol_i = [t for (d, t) in occ.addThruSections(inner_wires, makeSolid=True, makeRuled=False) if d == 3][0]
    occ.cut([(3, sol_o)], [(3, sol_i)])

    occ.synchronize()
    path = os.path.join(out_dir, "04_CFX1000_16Lobe_Exhaust_Mixer.step")
    gmsh.write(path)
    print("Exported:", os.path.basename(path), "Solids:", len(gmsh.model.getEntities(3)))


def build_05_master_cutaway_assembly(out_dir):
    reset_occ("CFX1000_Master_Cutaway_Assembly")
    occ = gmsh.model.occ
    S = SCALE_MM
    cut_ang = math.radians(245.0)  # 115-deg front-upper exhibition cutaway!

    # 1. Aerodynamic Outer Nacelle Cowl (245-deg cutaway solid)
    nac_prof = []
    xs = [-3.95 + (5.38 - (-3.95)) * (i / 14.0) for i in range(15)]
    for x in xs:
        nac_prof.append((x * S, (interp(NAC_TBL, x) + 0.11) * S))
    for x in reversed(xs):
        nac_prof.append((x * S, interp(NAC_TBL, x) * S))
    nac_tag = revolve_profile_solid(occ, nac_prof, angle=cut_ang)
    occ.rotate([(3, nac_tag)], 0, 0, 0, 1, 0, 0, math.radians(115.0))

    # 2. Core Casing Shell (245-deg cutaway solid)
    core_prof = []
    cxs = [-2.50 + (7.18 - (-2.50)) * (i / 18.0) for i in range(19)]
    for x in cxs:
        core_prof.append((x * S, (interp(CORE_TBL, x) + 0.055) * S))
    for x in reversed(cxs):
        core_prof.append((x * S, interp(CORE_TBL, x) * S))
    core_tag = revolve_profile_solid(occ, core_prof, angle=cut_ang)
    occ.rotate([(3, core_tag)], 0, 0, 0, 1, 0, 0, math.radians(115.0))

    # 3. Spinner + Fan Hub + 22 NURBS Fan Blades
    sp_pts = [(-3.08 * S, 0.08 * S)]
    for i in range(12, -1, -1):
        t = i / 12.0
        x = -4.02 + 0.94 * t
        r = max(0.005, 0.59 * ((max(0.0, 1.0 - ((x + 3.08) / 0.94) ** 2)) ** 0.56))
        sp_pts.append((x * S, r * S))
    sp_pts.append((-3.98 * S, 0.08 * S))
    revolve_profile_solid(occ, sp_pts)

    revolve_profile_solid(occ, [(x * S, r * S) for (x, r) in [
        (-3.14, 0.15), (-3.14, 0.595), (-2.82, 0.605), (-2.82, 0.50), (-2.55, 0.48), (-2.55, 0.15)
    ]])
    mb = make_nurbs_fan_blade_solid(occ, include_root=False)
    for k in range(1, 22):
        cp = occ.copy([(3, mb)])
        occ.rotate(cp, 0, 0, 0, 1, 0, 0, (k / 22.0) * TAU)

    # 4. Concentric LP & HP Shafts + Multi-Stage Rotor Disks (LPC 3 + HPC 6 + HPT 2 + LPT 4)
    revolve_profile_solid(occ, [(-3.15 * S, 0.04 * S), (-3.15 * S, 0.145 * S), (6.10 * S, 0.145 * S), (6.10 * S, 0.04 * S)])
    revolve_profile_solid(occ, [(-0.92 * S, 0.195 * S), (-0.92 * S, 0.275 * S), (4.02 * S, 0.275 * S), (4.02 * S, 0.195 * S)])

    disk_stations = (
        [(-1.62 + 0.36 * s, 0.15, 0.18) for s in range(3)] +
        [(-0.52 + 0.36 * s, 0.12, 0.28) for s in range(6)] +
        [(3.39 + 0.48 * s, 0.16, 0.28) for s in range(2)] +
        [(4.36 + 0.46 * s, 0.15, 0.17) for s in range(4)]
    )
    for (xc, w, rb) in disk_stations:
        rh = interp(HUB_TBL, xc)
        revolve_profile_solid(occ, [
            ((xc - w * 0.5) * S, rb * S), ((xc - w * 0.5) * S, rh * S),
            ((xc + w * 0.5) * S, rh * S), ((xc + w * 0.5) * S, rb * S)
        ])

    # 5. Annular Combustor Liner + Center Exhaust Tail Plug
    comb_tag = revolve_profile_solid(occ, [(x * S, r * S) for (x, r) in [
        (2.02, 0.53), (2.02, 0.80), (3.06, 0.72), (3.06, 0.49),
        (2.98, 0.49), (2.98, 0.69), (2.08, 0.76), (2.08, 0.53)
    ]], angle=cut_ang)
    occ.rotate([(3, comb_tag)], 0, 0, 0, 1, 0, 0, math.radians(115.0))

    plug_pts = [(6.18 * S, 0.05 * S), (6.18 * S, 0.58 * S)]
    for i in range(1, 17):
        t = i / 16.0
        x = 6.18 + 2.20 * t
        r = max(0.03, 0.58 * ((1.0 - (t ** 1.72)) ** 0.58))
        plug_pts.append((x * S, r * S))
    plug_pts.append((8.38 * S, 0.05 * S))
    revolve_profile_solid(occ, plug_pts)

    occ.synchronize()
    path = os.path.join(out_dir, "05_CFX1000_Turbofan_Cutaway_Assembly.step")
    gmsh.write(path)
    print("Exported:", os.path.basename(path), "Solids:", len(gmsh.model.getEntities(3)))


def build_06_internal_fluid_domain_for_cfd(out_dir):
    """Build a single watertight CFD fluid volume (farfield intake -> core & bypass ducts -> exhaust wake)
    by subtracting solid nacelle, splitter/core wall, and center hub/plug from a cylindrical control volume!"""
    reset_occ("CFX1000_CFD_Fluid_Domain")
    occ = gmsh.model.occ
    S = SCALE_MM

    # Outer cylindrical wind-tunnel / test-cell control volume (X: -5.2..+10.2, R: 0..2.85)
    cv_cyl = occ.addCylinder(-5.2 * S, 0, 0, 15.4 * S, 0, 0, 2.85 * S)

    # Tool 1: Center solid body (Spinner + Hub + Exhaust Tail Plug, R down to 0 via cylinder union)
    hub_pts = [(-4.02 * S, 0.0)]
    for i in range(1, 11):
        t = i / 10.0
        x = -4.02 + 0.94 * t
        r = 0.59 * ((max(0.0, 1.0 - ((x + 3.08) / 0.94) ** 2)) ** 0.56)
        hub_pts.append((x * S, max(2.0, r * S)))
    for (x, r) in HUB_TBL:
        hub_pts.append((x * S, r * S))
    for i in range(1, 13):
        t = i / 12.0
        x = 6.25 + 2.13 * t
        r = max(0.004, 0.58 * ((max(0.0, 1.0 - (t ** 1.72))) ** 0.58))
        hub_pts.append((x * S, r * S))
    hub_pts.append((8.38 * S, 0.0))

    # Revolve positive-R polygon (offset axis slightly? In OCC revolve around Y=0,Z=0 handles r=0 endpoints cleanly!)
    p_tags = [occ.addPoint(x, r, 0.0) for (x, r) in hub_pts]
    l_tags = [occ.addLine(p_tags[i], p_tags[(i + 1) % len(p_tags)]) for i in range(len(p_tags))]
    w_hub = occ.addCurveLoop(l_tags)
    f_hub = occ.addPlaneSurface([w_hub])
    rev_h = occ.revolve([(2, f_hub)], 0, 0, 0, 1, 0, 0, TAU)
    occ.remove([(2, f_hub)], recursive=True)
    tool_hub = [t for (d, t) in rev_h if d == 3][0]

    # Tool 2: Core Casing / Splitter Wall Solid
    core_prof = []
    cxs = [-2.50 + (7.18 - (-2.50)) * (i / 16.0) for i in range(17)]
    for x in cxs:
        core_prof.append((x * S, (interp(CORE_TBL, x) + 0.06) * S))
    for x in reversed(cxs):
        core_prof.append((x * S, interp(CORE_TBL, x) * S))
    tool_core = revolve_profile_solid(occ, core_prof)

    # Tool 3: Aerodynamic Outer Nacelle Wall Solid
    nac_prof = []
    nxs = [-3.95 + (5.38 - (-3.95)) * (i / 14.0) for i in range(15)]
    for x in nxs:
        nac_prof.append((x * S, (interp(NAC_TBL, x) + 0.12) * S))
    for x in reversed(nxs):
        nac_prof.append((x * S, interp(NAC_TBL, x) * S))
    tool_nac = revolve_profile_solid(occ, nac_prof)

    occ.cut([(3, cv_cyl)], [(3, tool_hub), (3, tool_core), (3, tool_nac)])
    occ.synchronize()
    path = os.path.join(out_dir, "06_CFX1000_Internal_Fluid_Domain_CFD.step")
    gmsh.write(path)
    print("Exported:", os.path.basename(path), "Solids:", len(gmsh.model.getEntities(3)))


def write_07_solidworks_vba_macro(out_dir):
    """Write a native SolidWorks VBA Macro (.bas) that builds a parametric lofted twisted fan blade with full feature tree!"""
    vba = """Attribute VB_Name = "Build_CFX1000_Fan_Blade"
' ============================================================================
' AEROLAB CF-X1000 · Native SolidWorks Parametric Fan Blade Feature-Tree Macro
' Usage in SolidWorks: Tools -> Macro -> Run -> select this .bas file!
' Automatically creates Reference Planes, NACA Airfoil Spline Sketches & Loft Boss!
' ============================================================================
Option Explicit

Sub main()
    Dim swApp As Object
    Dim Part As Object
    Dim skMgr As Object
    Dim featMgr As Object
    Dim boolstatus As Boolean
    Set swApp = Application.SldWorks
    Set Part = swApp.NewDocument(swApp.GetUserPreferenceStringValue(8), 0, 0, 0)
    If Part Is Nothing Then
        MsgBox "Please set a default Part template in SolidWorks first, or open an empty Part document and re-run."
        Set Part = swApp.ActiveDoc
        If Part Is Nothing Then Exit Sub
    End If
    Set skMgr = Part.SketchManager
    Set featMgr = Part.FeatureManager

    Dim nSec As Integer: nSec = 6
    Dim j As Integer, i As Integer
    Dim rHub As Double: rHub = 0.30   ' meters (300 mm)
    Dim span As Double: span = 0.78   ' meters (780 mm)
    Dim pi As Double: pi = 3.14159265358979

    Part.ClearSelection2 True
    For j = 0 To nSec - 1
        Dim fr As Double: fr = j / (nSec - 1)
        Dim yRad As Double: yRad = rHub + span * fr
        Dim chord As Double: chord = 0.23 + 0.15 * (fr ^ 0.85)
        Dim twist As Double: twist = 1.02 - 0.70 * (fr ^ 0.9)
        Dim sweep As Double: sweep = 0.175 * (1.55 * fr * fr - 0.68 * fr * fr * fr - 0.14 * fr)

        ' Create offset reference plane parallel to Top Plane (Plane2)
        boolstatus = Part.Extension.SelectByID2("Top Plane", "PLANE", 0, 0, 0, False, 0, Nothing, 0)
        If Not boolstatus Then boolstatus = Part.Extension.SelectByID2("上视基准面", "PLANE", 0, 0, 0, False, 0, Nothing, 0)
        Dim myPlane As Object
        Set myPlane = featMgr.InsertRefPlane(8, yRad, 0, 0, 0, 0)

        skMgr.InsertSketch True
        Dim pts(0 To 50) As Double
        Dim idx As Integer: idx = 0
        For i = 0 To 8
            Dim xc As Double: xc = 0.5 * (1# - Cos(pi * i / 8#))
            Dim yt As Double: yt = 5# * 0.068 * (0.2969 * Sqr(xc) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ^ 3 - 0.1036 * xc ^ 4)
            Dim yc As Double: yc = 0.055 * 4# * xc * (1# - xc)
            Dim u As Double: u = (xc - 0.46) * chord + sweep
            Dim v As Double: v = (yc + yt) * chord
            pts(idx) = u * Cos(twist) + v * Sin(twist)
            pts(idx + 1) = -u * Sin(twist) + v * Cos(twist)
            pts(idx + 2) = 0#
            idx = idx + 3
        Next i
        For i = 7 To 1 Step -1
            xc = 0.5 * (1# - Cos(pi * i / 8#))
            yt = 5# * 0.068 * (0.2969 * Sqr(xc) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ^ 3 - 0.1036 * xc ^ 4)
            yc = 0.055 * 4# * xc * (1# - xc)
            u = (xc - 0.46) * chord + sweep
            v = (yc - yt) * chord
            pts(idx) = u * Cos(twist) + v * Sin(twist)
            pts(idx + 1) = -u * Sin(twist) + v * Cos(twist)
            pts(idx + 2) = 0#
            idx = idx + 3
        Next i
        pts(idx) = pts(0): pts(idx + 1) = pts(1): pts(idx + 2) = 0#
        Dim vPts As Variant: vPts = pts
        skMgr.CreateSpline2 vPts, True
        skMgr.InsertSketch True
    Next j

    Part.ClearSelection2 True
    For j = 1 To nSec
        boolstatus = Part.Extension.SelectByID2("Sketch" & j, "SKETCH", 0, 0, 0, True, 1, Nothing, 0)
        If Not boolstatus Then boolstatus = Part.Extension.SelectByID2("草图" & j, "SKETCH", 0, 0, 0, True, 1, Nothing, 0)
    Next j
    featMgr.InsertProtrusionBlend False, True, False, 1, 0, 0, 1, 1, True, True, False, 0, 0, 0, True, True, True
    Part.ViewZoomtofit2
End Sub
"""
    path = os.path.join(out_dir, "07_SolidWorks_Native_Blade_Macro.bas")
    with open(path, "w", encoding="utf-8") as f:
        f.write(vba)
    print("Exported:", os.path.basename(path))


if __name__ == "__main__":
    out = os.path.dirname(os.path.abspath(__file__))
    os.makedirs(out, exist_ok=True)
    gmsh.initialize()
    gmsh.option.setNumber("General.Terminal", 0)
    try:
        build_01_single_fan_blade(out)
        build_02_full_fan_rotor(out)
        build_03_combustor_assembly(out)
        build_04_lobed_mixer(out)
        build_05_master_cutaway_assembly(out)
        build_06_internal_fluid_domain_for_cfd(out)
        write_07_solidworks_vba_macro(out)
    finally:
        gmsh.finalize()
