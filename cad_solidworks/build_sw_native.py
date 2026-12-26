#!/usr/bin/env python3
"""
AEROLAB CF-X1000 · 原生 SolidWorks 特征建模脚本 (SolidWorks 2025 API via pywin32 COM)
=====================================================================================
与 build_step_models.py 使用同一套几何参数 (CORE/NAC/HUB 截面表、NACA 叶型、弦长/扭角/掠形律,
SCALE = 500 mm / 模型单位), 但不是导入 STEP, 而是在 SolidWorks 里逐个生成带完整特征树的原生零件:
  旋转 (Revolve) 特征: 短舱、核心机机匣、整流锥、风扇轮盘、低/高压轴、15 级转子盘、燃烧室火焰筒、尾锥
  放样 (Loft) 特征   : 10 截面 NACA 宽弦扭转后掠风扇叶片、6 截面 16 瓣波瓣混合器 (薄壁放样)
然后装配成 CFX1000_Turbofan_Assembly.SLDASM (22 片风扇叶片按 360/22° 等分布置)。

用法:  先启动 SolidWorks (或让脚本自动启动), 然后
       python build_sw_native.py            # 输出到 cad_solidworks/SW_Native/
依赖:  pip install pywin32
SolidWorks API 长度单位一律为 米 (m)。
"""
import math
import os
import subprocess
import sys
import time

import pythoncom
import win32com.client as wc

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "SW_Native")
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- typed SW API wrappers (makepy)
SW_TLB = r"C:\SW2025\SW\SOLIDWORKS\sldworks.tlb"
API_DIR = os.path.join(os.environ.get("LOCALAPPDATA", HERE), "aerolab_swapi")
os.makedirs(API_DIR, exist_ok=True)
API_PY = os.path.join(API_DIR, "sw_tlb.py")
if not os.path.exists(API_PY):
    print("Generating SolidWorks type-library wrappers (one time, ~30 s)...")
    subprocess.check_call([sys.executable, "-m", "win32com.client.makepy", "-o", API_PY, SW_TLB])
sys.path.insert(0, API_DIR)
import sw_tlb as T  # noqa: E402

S = 0.5  # 1 model unit = 500 mm = 0.5 m
TAU = 2.0 * math.pi

CORE_TBL = [(-3.15, 0.92), (-2.15, 1.02), (-0.65, 0.98), (1.68, 0.63), (2.02, 0.86), (2.98, 0.86),
            (3.18, 0.72), (3.95, 0.80), (5.85, 1.06), (6.25, 1.00), (7.25, 0.76), (8.40, 0.74)]
NAC_TBL = [(-3.95, 2.08), (-3.35, 2.26), (-1.80, 2.30), (0.80, 2.22), (3.40, 1.98), (5.38, 1.62)]
HUB_TBL = [(-3.10, 0.60), (-2.05, 0.54), (-0.65, 0.50), (1.68, 0.51), (2.02, 0.46), (3.18, 0.50),
           (3.95, 0.55), (5.85, 0.63), (6.25, 0.58)]


def interp(tbl, x):
    if x <= tbl[0][0]:
        return tbl[0][1]
    for i in range(1, len(tbl)):
        if x <= tbl[i][0]:
            x0, y0 = tbl[i - 1]
            x1, y1 = tbl[i]
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return tbl[-1][1]


def R8(vals):
    return wc.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, [float(v) for v in vals])


NOTHING = wc.VARIANT(pythoncom.VT_DISPATCH, None)


def W(obj, cls):
    if obj is None:
        return None
    return getattr(T, cls)(getattr(obj, "_oleobj_", obj))


# ---------------------------------------------------------------- SolidWorks session
def connect():
    raw = wc.Dispatch("SldWorks.Application")
    sw = W(raw, "ISldWorks")
    sw.Visible = True
    return sw


class Part:
    """Thin helper around one SolidWorks part document."""

    def __init__(self, sw, name, color=None):
        self.sw = sw
        self.name = name
        tpl = sw.GetUserPreferenceStringValue(8)  # swDefaultTemplatePart
        self.doc = W(sw.NewDocument(tpl, 0, 0, 0), "IModelDoc2")
        if self.doc is None:
            raise RuntimeError("无法新建零件，请在 SolidWorks 选项里设置默认零件模板")
        self.ext = W(self.doc.Extension, "IModelDocExtension")
        self.skm = W(self.doc.SketchManager, "ISketchManager")
        self.fm = W(self.doc.FeatureManager, "IFeatureManager")
        self.mu = W(sw.GetMathUtility(), "IMathUtility")
        self.skm.AddToDB = True
        self.skm.DisplayWhenAdded = False
        planes = []
        f = self.doc.FirstFeature()
        while f is not None and len(planes) < 3:
            ff = W(f, "IFeature")
            if ff.GetTypeName2() == "RefPlane":
                planes.append(ff)
            f = ff.GetNextFeature()
        self.front, self.top, self.right = planes  # XY, XZ, YZ
        self.color = color

    # ---- utilities
    def last_feature(self):
        return W(self.doc.FeatureByPositionReverse(0), "IFeature")

    def to_sketch(self, pts3):
        """Model-space (x,y,z) metres -> active sketch (u,v)."""
        sk = W(self.skm.ActiveSketch, "ISketch")
        xf = sk.ModelToSketchTransform
        out = []
        for p in pts3:
            mp = W(self.mu.CreatePoint(R8(p)), "IMathPoint")
            q = W(mp.MultiplyTransform(xf), "IMathPoint")
            a = q.ArrayData
            out.append((a[0], a[1]))
        return out

    def offset_plane(self, base, dist):
        self.doc.ClearSelection2(True)
        base.Select2(False, 0)
        self.fm.InsertRefPlane(8, dist, 0, 0, 0, 0)  # swRefPlaneReferenceConstraint_Distance
        pl = self.last_feature()
        return pl

    # ---- features
    def revolve(self, pts_xr_units, angle_deg=360.0, reverse=False, merge=True, name=None):
        """Closed (x, r) polygon in model units on the Front plane, revolved about the X axis."""
        self.doc.ClearSelection2(True)
        self.front.Select2(False, 0)
        self.skm.InsertSketch(True)
        P = [(x * S, r * S) for (x, r) in pts_xr_units]
        xmin = min(p[0] for p in P) - 0.05
        xmax = max(p[0] for p in P) + 0.05
        self.skm.CreateCenterLine(xmin, 0, 0, xmax, 0, 0)
        n = len(P)
        for i in range(n):
            a, b = P[i], P[(i + 1) % n]
            self.skm.CreateLine(a[0], a[1], 0, b[0], b[1], 0)
        self.skm.InsertSketch(True)
        sk = self.last_feature()
        self.doc.ClearSelection2(True)
        sk.Select2(False, 0)
        ang = math.radians(angle_deg)
        single = angle_deg < 359.99
        feat = self.fm.FeatureRevolve2(True, True, False, False, reverse, False, 0, 0,
                                       ang if single else TAU, 0, False, False, 0, 0, 0, 0, 0,
                                       merge, True, True)
        if feat is None:
            raise RuntimeError(f"{self.name}: 旋转特征失败")
        f = W(feat, "IFeature")
        if name:
            f.Name = name
        return f

    def closed_spline_section(self, plane, pts3, name=None):
        self.doc.ClearSelection2(True)
        plane.Select2(False, 0)
        self.skm.InsertSketch(True)
        uv = self.to_sketch(pts3)
        uv.append(uv[0])
        flat = []
        for (u, v) in uv:
            flat += [u, v, 0.0]
        self.skm.CreateSpline2(R8(flat), True)
        self.skm.InsertSketch(True)
        sk = self.last_feature()
        if name:
            sk.Name = name
        return sk

    def loft(self, sketches, thin=0.0, name=None):
        self.doc.ClearSelection2(True)
        for sk in sketches:
            sk.Select2(True, 1)
        feat = self.fm.InsertProtrusionBlend2(False, True, False, 1.0, 0, 0, 1.0, 1.0, True, True,
                                              thin > 0, thin, thin, 2 if thin > 0 else 0,
                                              True, True, True, 0)
        if feat is None:
            raise RuntimeError(f"{self.name}: 放样特征失败")
        f = W(feat, "IFeature")
        if name:
            f.Name = name
        return f

    def finish(self):
        if self.color:
            r, g, b, spec = self.color
            # [R, G, B, Ambient, Diffuse, Specular, Shininess, Transparency, Emission]
            self.doc.MaterialPropertyValues = R8([r, g, b, 0.6, 0.85, spec, 0.55, 0.0, 0.0])
        self.doc.ClearSelection2(True)
        self.doc.ShowNamedView2("*Isometric", 7)
        self.doc.ViewZoomtofit2()
        self.doc.ForceRebuild3(False)
        path = os.path.join(OUT, self.name + ".SLDPRT")
        err = self.doc.SaveAs3(path, 0, 1)
        if err != 0:
            raise RuntimeError(f"保存失败 {path} (err={err})")
        print(f"  saved {self.name}.SLDPRT")
        return path

    def bodies_box(self):
        pd = W(self.doc, "IPartDoc")
        bodies = pd.GetBodies2(0, True)
        return [tuple(W(b, "IBody2").GetBodyBox()) for b in (bodies or [])]


# ---------------------------------------------------------------- geometry builders
CUT_ANG = 245.0  # 115° exhibition cutaway, same as STEP model 05


def build_nacelle(sw):
    p = Part(sw, "CFX1000_01_Nacelle", (0.90, 0.91, 0.93, 0.6))
    xs = [-3.95 + (5.38 + 3.95) * i / 14.0 for i in range(15)]
    prof = [(x, interp(NAC_TBL, x) + 0.11) for x in xs] + [(x, interp(NAC_TBL, x)) for x in reversed(xs)]
    p.revolve(prof, CUT_ANG, reverse=True, name="Nacelle_Revolve_245deg")
    return p


def build_core_casing(sw):
    p = Part(sw, "CFX1000_02_Core_Casing", (0.55, 0.58, 0.62, 0.8))
    xs = [-2.50 + (7.18 + 2.50) * i / 18.0 for i in range(19)]
    prof = [(x, interp(CORE_TBL, x) + 0.055) for x in xs] + [(x, interp(CORE_TBL, x)) for x in reversed(xs)]
    p.revolve(prof, CUT_ANG, reverse=True, name="CoreCasing_Revolve_245deg")
    return p


def build_spinner(sw):
    p = Part(sw, "CFX1000_03_Spinner", (0.12, 0.13, 0.15, 0.9))
    pts = [(-3.08, 0.08)]
    for i in range(14, -1, -1):
        t = i / 14.0
        x = -4.02 + 0.94 * t
        r = max(0.004, 0.59 * (max(0.0, 1.0 - ((x + 3.08) / 0.94) ** 2)) ** 0.56)
        pts.append((x, r))
    pts.append((-3.98, 0.08))
    p.revolve(pts, name="Spinner_Revolve")
    return p


def build_fan_disk(sw):
    p = Part(sw, "CFX1000_04_Fan_Hub_Disk", (0.70, 0.72, 0.75, 0.9))
    p.revolve([(-3.14, 0.15), (-3.14, 0.595), (-2.82, 0.605), (-2.82, 0.50),
               (-2.68, 0.46), (-2.68, 0.22), (-2.55, 0.22), (-2.55, 0.15)], name="FanDisk_Revolve")
    return p


def blade_section(fr, r_hub=300.0, span=780.0, N=14):
    """Same NACA-65-ish cambered section law as build_step_models.make_nurbs_fan_blade_solid (mm)."""
    Smm = 500.0
    y_rad = r_hub - 6.0 + (span + 6.0) * fr
    chord = (0.46 + 0.30 * fr ** 0.85) * Smm
    twist = 1.02 + (0.32 - 1.02) * fr ** 0.90
    sweep = 0.35 * (1.55 * fr * fr - 0.68 * fr ** 3 - 0.14 * fr) * Smm
    lean = 0.06 * math.sin(fr * math.pi) * Smm
    t_ratio = 0.078 - 0.024 * fr
    cam = 0.055

    def thick(xc):
        return 5.0 * t_ratio * (0.2969 * math.sqrt(xc) - 0.1260 * xc - 0.3516 * xc ** 2 + 0.2843 * xc ** 3 - 0.1036 * xc ** 4)

    ring = []
    for i in range(N + 1):
        xc = 0.5 * (1 - math.cos(math.pi * i / N))
        ring.append((xc, cam * 4 * xc * (1 - xc) + thick(xc)))
    for i in range(N - 1, 0, -1):
        xc = 0.5 * (1 - math.cos(math.pi * i / N))
        ring.append((xc, cam * 4 * xc * (1 - xc) - thick(xc)))
    ct, st = math.cos(twist), math.sin(twist)
    pts = []
    for (xc, ya) in ring:
        u = (xc - 0.46) * chord + sweep
        v = ya * chord + lean
        pts.append(((-2.98 * Smm + u * ct + v * st) / 1000.0, y_rad / 1000.0, (-u * st + v * ct) / 1000.0))
    return y_rad / 1000.0, pts


def build_fan_blade(sw):
    p = Part(sw, "CFX1000_05_Fan_Blade", (0.10, 0.11, 0.12, 0.35))
    sketches = []
    n_sec = 10
    for j in range(n_sec):
        fr = j / (n_sec - 1)
        y, pts = blade_section(fr)
        pl = p.offset_plane(p.top, y)
        sketches.append(p.closed_spline_section(pl, pts, name=f"Airfoil_Sec{j + 1:02d}_r{int(round(y * 1000))}mm"))
    p.loft(sketches, name="FanBlade_Loft_10Sec")
    box = p.bodies_box()
    # The offset planes must lie on +Y; if SolidWorks offset them to -Y, the loft lands at negative radius.
    if box and box[0][1] < 0:
        raise RuntimeError("叶片偏移基准面方向反了 (bodies at -Y)")
    return p


def build_shafts(sw):
    p = Part(sw, "CFX1000_06_LP_HP_Shafts", (0.62, 0.60, 0.55, 0.7))
    p.revolve([(-3.15, 0.04), (-3.15, 0.145), (6.10, 0.145), (6.10, 0.04)], merge=False, name="LP_Shaft")
    p.revolve([(-0.92, 0.195), (-0.92, 0.275), (4.02, 0.275), (4.02, 0.195)], merge=False, name="HP_Shaft")
    return p


def build_rotor_disks(sw):
    p = Part(sw, "CFX1000_07_Rotor_Disks_15Stage", (0.78, 0.66, 0.42, 0.8))
    stations = ([("LPC", -1.62 + 0.36 * s, 0.15, 0.18) for s in range(3)] +
                [("HPC", -0.52 + 0.36 * s, 0.12, 0.28) for s in range(6)] +
                [("HPT", 3.39 + 0.48 * s, 0.16, 0.28) for s in range(2)] +
                [("LPT", 4.36 + 0.46 * s, 0.15, 0.17) for s in range(4)])
    count = {}
    for (grp, xc, w, rb) in stations:
        rh = interp(HUB_TBL, xc)
        count[grp] = count.get(grp, 0) + 1
        p.revolve([(xc - w / 2, rb), (xc - w / 2, rh), (xc + w / 2, rh), (xc + w / 2, rb)],
                  merge=False, name=f"{grp}_Disk_{count[grp]}")
    return p


def build_combustor(sw):
    p = Part(sw, "CFX1000_08_Combustor_Liner", (0.85, 0.45, 0.20, 0.7))
    p.revolve([(2.02, 0.53), (2.02, 0.80), (3.06, 0.72), (3.06, 0.49),
               (2.98, 0.49), (2.98, 0.69), (2.08, 0.76), (2.08, 0.53)], CUT_ANG, reverse=True,
              name="Liner_Revolve_245deg")
    return p


def build_tail_plug(sw):
    p = Part(sw, "CFX1000_09_Exhaust_Tail_Plug", (0.35, 0.33, 0.32, 0.8))
    # Solid plug closed onto the axis (the STEP version's r=0.05 inner line crossed the r=0.03 tip).
    pts = [(6.18, 0.0), (6.18, 0.58)]
    for i in range(1, 16):
        t = i / 16.0
        pts.append((6.18 + 2.20 * t, 0.58 * (1.0 - t ** 1.72) ** 0.58))
    pts.append((8.38, 0.0))
    p.revolve(pts, name="TailPlug_Revolve")
    return p


def build_mixer(sw):
    """16-lobe forced mixer: solid loft of the outer wall minus a cut-loft of the inner wall (10 mm wall)."""
    p = Part(sw, "CFX1000_10_16Lobe_Mixer", (0.66, 0.64, 0.62, 0.8))
    n_sec, n_pts, wall = 6, 96, 0.020 * S
    outer, inner = [], []
    for j in range(n_sec):
        u = j / (n_sec - 1)
        xu = 6.18 + 0.74 * u
        x = xu * S
        # Lobe crests sit 0.03 units inside the core-casing inner wall, troughs stay clear of the tail plug.
        # (The STEP generator used r_mean = 0.94 fixed, which pushed the lobes out through the casing.)
        amp = (0.025 + 0.095 * u ** 1.25) * S
        r_mean = (interp(CORE_TBL, xu) - 0.03) * S - amp - wall / 2
        pl = p.offset_plane(p.right, x)
        for side, lst, dr in (("Outer", outer, wall / 2), ("Inner", inner, -wall / 2)):
            pts = []
            for i in range(n_pts):
                th = i / n_pts * TAU
                r = r_mean + amp * math.cos(16 * th) + dr
                pts.append((x, r * math.cos(th), r * math.sin(th)))
            lst.append(p.closed_spline_section(pl, pts, name=f"Lobe{side}_Sec{j + 1}"))
    p.loft(outer, name="Mixer_Outer_Loft_16Lobe")
    p.doc.ClearSelection2(True)
    for sk in inner:
        sk.Select2(True, 1)
    cut = p.fm.InsertCutBlend(False, True, False, 1.0, 0, 0, False, 0, 0, 0, True, True)
    if cut is None:
        raise RuntimeError("混合器内壁放样切除失败")
    W(cut, "IFeature").Name = "Mixer_Inner_CutLoft"
    return p


# ---------------------------------------------------------------- assembly
def hero_view(doc):
    """Front-left 3/4 view looking into the intake and the cutaway opening."""
    doc.ShowNamedView2("*Front", 1)
    W(doc.ActiveView, "IModelView").RotateAboutCenter(math.radians(25), math.radians(35))
    doc.ViewZoomtofit2()


def rot_x_transform(mu, theta):
    c, s = math.cos(theta), math.sin(theta)
    # SolidWorks MathTransform ArrayData: 3x3 rotation, translation(3), scale, 3 unused
    arr = [1, 0, 0, 0, c, s, 0, -s, c, 0, 0, 0, 1, 0, 0, 0]
    return W(mu.CreateTransform(R8(arr)), "IMathTransform")


def build_assembly(sw, part_paths, blade_path, n_blades=22):
    tpl = sw.GetUserPreferenceStringValue(9)  # swDefaultTemplateAssembly
    doc = W(sw.NewDocument(tpl, 0, 0, 0), "IModelDoc2")
    asm = W(doc, "IAssemblyDoc")
    mu = W(sw.GetMathUtility(), "IMathUtility")
    comps = []

    def add(path, theta=0.0):
        c = W(asm.AddComponent5(path, 0, "", False, "", 0, 0, 0), "IComponent2")
        if c is None:
            raise RuntimeError("插入组件失败: " + path)
        c.Transform2 = rot_x_transform(mu, theta)
        comps.append(c)
        return c

    for pth in part_paths:
        add(pth)
    for k in range(n_blades):
        add(blade_path, k / n_blades * TAU)
    doc.ClearSelection2(True)
    for c in comps:
        c.Select4(True, None, False)
    asm.FixComponent()
    doc.ClearSelection2(True)
    doc.EditRebuild3()
    hero_view(doc)
    path = os.path.join(OUT, "CFX1000_Turbofan_Assembly.SLDASM")
    err = doc.SaveAs3(path, 0, 1)
    if err != 0:
        raise RuntimeError(f"装配体保存失败 err={err}")
    print("  saved CFX1000_Turbofan_Assembly.SLDASM with", len(comps), "components")
    for ext in (".png", ".jpg"):
        try:
            if doc.SaveAs3(os.path.join(OUT, "CFX1000_Turbofan_Assembly_Iso" + ext), 0, 1) == 0:
                print("  preview image", ext)
                break
        except Exception as e:  # noqa: BLE001
            print("  image export failed", ext, e)
    return doc


def main(only=None):
    t0 = time.time()
    sw = connect()
    print("SolidWorks", sw.RevisionNumber())
    # Close only earlier copies of this script's own output (so they can be overwritten); other docs stay open.
    d, mine = sw.GetFirstDocument(), []
    while d is not None:
        m = W(d, "IModelDoc2")
        if os.path.normcase(os.path.dirname(m.GetPathName() or "")) == os.path.normcase(OUT):
            mine.append(m.GetTitle())
        d = m.GetNext()
    for t in mine:
        sw.CloseDoc(t)
    builders = [build_nacelle, build_core_casing, build_spinner, build_fan_disk, build_shafts,
                build_rotor_disks, build_combustor, build_tail_plug, build_mixer]
    paths = []
    for b in builders:
        if only and b.__name__ not in only:
            continue
        print(b.__name__)
        paths.append(b(sw).finish())
    if only and "build_fan_blade" not in only:
        return
    print("build_fan_blade")
    blade = build_fan_blade(sw).finish()
    if only:
        return
    print("assembly")
    build_assembly(sw, paths, blade)
    print(f"done in {time.time() - t0:.0f} s -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1:] or None)
