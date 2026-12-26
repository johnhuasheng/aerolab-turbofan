#!/usr/bin/env python3
"""
AEROLAB CF-X1000 · 网页端同款零件 → 原生 SolidWorks 特征模型
================================================================
输入:  SW_Native/web_parts.json   (由 `node trace_web_parts.js` 从网页端 cad.js / assembly.js 追踪得到:
        239 种唯一零件几何、624 个基本实体及其变换, 以及 1,889 个装配实例的位姿与颜色)
输出:  SW_Native/WebParts/*.SLDPRT            每种唯一几何一个原生零件 (旋转/拉伸/放样/扫描 + 移动实体特征)
       SW_Native/WebParts/MOD-xx_*.SLDASM     10 个模组子装配体
       SW_Native/CFX1000_Web_Full_Assembly.SLDASM  总装配体 (剖视扇区组件默认隐藏, 与网页剖视一致)

基本实体 → SolidWorks 特征 映射:
  revolve  (CAD.revolveX 截面)        → 前视基准面草图 + 旋转特征 (绕 X 轴, 起始角折算为实体旋转)
  box      (THREE.BoxGeometry)        → 中心矩形 + 两侧对称拉伸
  cyl      (THREE.CylinderGeometry)   → 6 段 = 真六角棱柱(拉伸/放样)，其余 = 圆柱/圆台旋转
  sphere   (缩放椭球端盖)             → 半椭圆旋转
  torus    (THREE.TorusGeometry)      → 圆截面绕 Z 轴旋转
  tube     (THREE.TubeGeometry)       → 3D 样条路径 + 圆形轮廓扫描
  extrude  (燕尾榫 Shape)             → 多边形对称拉伸
  loft     (sculptedBlade 叶型截面)   → 多基准面闭合样条 + 放样
  mixer    (lobedMixer)               → 多截面波瓣放样 (+ 内壁放样切除)
  chevron  (sculptedChevron)          → 多截面锯齿瓣放样
每个基本实体先在自身局部坐标系建好, 再用 “移动/复制实体” 特征施加网页端完全相同的旋转与平移。

用法:  node trace_web_parts.js && python build_sw_web_parts.py [--only N,M,...] [--no-asm] [--asm-only]
"""
import json
import math
import os
import re
import sys
import time
import traceback

import numpy as np
import pythoncom
import win32com.client as wc

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_sw_native as B  # noqa: E402  (typed SW API wrappers, connect(), R8, W)
import make_material_lib as ML  # noqa: E402  (aero material library + matKey mapping)
import pythoncom  # noqa: E402

W, R8 = B.W, B.R8
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "SW_Native", "web_parts.json")
PART_DIR = os.path.join(HERE, "SW_Native", "WebParts")
TOP_ASM = os.path.join(HERE, "SW_Native", "CFX1000_Web_Full_Assembly.SLDASM")
LOG = os.path.join(HERE, "SW_Native", "build_web_parts.log")
os.makedirs(PART_DIR, exist_ok=True)
U = 0.5  # 1 web unit = 0.5 m
TAU = 2 * math.pi

MAT_LOOK = {  # matKey -> (specular, shininess)
    "titanium": (0.9, 0.7), "carbon": (0.35, 0.5), "nacelle": (0.6, 0.6), "exhaust": (0.8, 0.6),
    "brassSteel": (0.9, 0.75), "accessory": (0.5, 0.45), "chrome": (1.0, 0.9),
}


def log(*a):
    msg = " ".join(str(x) for x in a)
    print(msg, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(msg + "\n")


def clean(name):
    name = re.sub(r"\s*#\d+$", "", name)
    name = re.sub(r"\s+S\d+$", "", name)
    name = re.sub(r"[\\/:*?\"<>|]", "_", name)
    return name.strip()[:48]


def mat4(m):  # column-major (three.js) -> numpy 4x4
    return np.array(m, dtype=float).reshape(4, 4).T


def T(x=0, y=0, z=0):
    M = np.eye(4)
    M[:3, 3] = (x, y, z)
    return M


def Rx(a):
    c, s = math.cos(a), math.sin(a)
    M = np.eye(4)
    M[1:3, 1:3] = [[c, -s], [s, c]]
    return M


def euler_sw(R):
    """R = Rx(g)·Ry(b)·Rz(a)  ->  (a, b, g) for InsertMoveCopyBody2(RotAngleX=a, RotAngleY=b, RotAngleZ=g)."""
    b = math.asin(max(-1.0, min(1.0, R[0, 2])))
    if abs(math.cos(b)) > 1e-9:
        g = math.atan2(-R[1, 2], R[2, 2])
        a = math.atan2(-R[0, 1], R[0, 0])
    else:
        a = 0.0
        g = math.atan2(R[2, 1], R[1, 1])
    return a, b, g


def fillet_profile(prof, rmax, min_turn_deg=25.0):
    """Closed polyline [(x, r)] (metres) -> list of primitives ('L', p, q) / ('A', centre, p, q, dir)
    with a tangent arc on every sharp corner that is not on the axis."""
    n = len(prof)
    P = [np.array(p, float) for p in prof]
    corners = []
    for i in range(n):
        A, Bv, C = P[i - 1], P[i], P[(i + 1) % n]
        la, lc = np.linalg.norm(A - Bv), np.linalg.norm(C - Bv)
        if la < 1e-9 or lc < 1e-9 or Bv[1] < 1e-6:
            corners.append(None)
            continue
        u, v = (A - Bv) / la, (C - Bv) / lc
        phi = math.acos(max(-1.0, min(1.0, float(u @ v))))
        if math.degrees(math.pi - phi) < min_turn_deg or phi < 1e-3:
            corners.append(None)
            continue
        tmax = 0.4 * min(la, lc)
        r = min(rmax, tmax * math.tan(phi / 2))
        if phi < math.radians(60):  # knife edges / seal teeth: cap the tip-height loss at 0.6 mm
            r = min(r, 0.0006 / (1 / math.sin(phi / 2) - 1))
        t = r / math.tan(phi / 2)
        bis = (u + v) / np.linalg.norm(u + v)
        cen = Bv + bis * (r / math.sin(phi / 2))
        T1, T2 = Bv + u * t, Bv + v * t
        if cen[1] - r < 0:  # would cross the axis
            corners.append(None)
            continue
        cr = (T1[0] - cen[0]) * (T2[1] - cen[1]) - (T1[1] - cen[1]) * (T2[0] - cen[0])
        corners.append((T1, T2, cen, 1 if cr > 0 else -1))
    prims = []
    start = [c[1] if c else P[i] for i, c in enumerate(corners)]  # exit point of each vertex
    for i in range(n):
        j = (i + 1) % n
        cj = corners[j]
        entry = cj[0] if cj else P[j]
        if np.linalg.norm(entry - start[i]) > 1e-9:
            prims.append(("L", start[i], entry))
        if cj:
            prims.append(("A", cj[2], cj[0], cj[1], cj[3]))
    return prims


def disk_web(profile):
    """Locate the thin web of a rotor-disk section: a radial band where the section is one solid strip of
    near-constant axial width. Returns (r_hole, hole_d, x_min, x_max) in web units, or None."""
    try:
        from shapely.geometry import Polygon, LineString
    except ImportError:
        return None
    pg = Polygon(profile)
    if not pg.is_valid:
        pg = pg.buffer(0)
    xs = [p[0] for p in profile]
    rs = [p[1] for p in profile]
    rmin, rmax = min(rs), max(rs)
    H = rmax - rmin
    if H < 0.12:
        return None
    N = 120
    rr = [rmin + H * (k + 0.5) / N for k in range(N)]
    ww = []
    for r in rr:
        cut = pg.intersection(LineString([(min(xs) - 1, r), (max(xs) + 1, r)]))
        single = cut.geom_type == "LineString" and not cut.is_empty
        ww.append(cut.length if single else -1.0)
    lo, hi = int(0.15 * N), int(0.85 * N)
    cand = [k for k in range(lo, hi) if ww[k] > 0.012]
    if not cand:
        return None
    k0 = min(cand, key=lambda k: ww[k])
    wmin = ww[k0]
    a = b = k0
    while a - 1 >= 0 and 0 < ww[a - 1] <= 1.25 * wmin:
        a -= 1
    while b + 1 < N and 0 < ww[b + 1] <= 1.25 * wmin:
        b += 1
    band = (b - a + 1) * H / N
    if band < 0.1 * H:
        return None
    r_h = rr[a] + band / 2 - H / (2 * N)
    d = min(0.5 * band, 0.06)
    return r_h, d, min(xs), max(xs)


class WebPart(B.Part):
    def __init__(self, sw, name, color, matKey):
        spec, shin = MAT_LOOK.get(matKey, (0.6, 0.55))
        super().__init__(sw, name, (color[0], color[1], color[2], spec))
        self.sm = W(self.doc.SelectionManager, "ISelectionMgr")
        self.hidden_planes = []
        self.refine = True
        self.axis_y = None      # engine axis in part-local coords: line y = axis_y, z = 0, along X
        self.rfillet = 0.012    # max section-corner fillet radius (web units; 0.012 = 6 mm)
        self.detail_fail = 0

    # ---------------------------------------------------------------- body bookkeeping
    def body_names(self):
        bs = W(self.doc, "IPartDoc").GetBodies2(0, False) or []
        return {W(b, "IBody2").Name: b for b in bs}

    def select_body(self, body, mark=1, append=False):
        sd = W(self.sm.CreateSelectData(), "ISelectData")
        sd.Mark = mark
        return W(body, "IBody2").Select2(append, sd)

    def move_body(self, body_name, M):
        """Apply rigid 4x4 M (metres) to the named body with Move/Copy Body features."""
        R = M[:3, :3]
        t = M[:3, 3]
        others = set(self.body_names()) - {body_name}

        def target():  # a Move/Copy feature renames the body it moves
            left = [n for n in self.body_names() if n not in others]
            if len(left) != 1:
                raise RuntimeError(f"lost track of body ({len(left)})")
            return self.body_names()[left[0]]
        if np.abs(R - np.eye(3)).max() > 1e-9:
            a, b, g = euler_sw(R)
            self.doc.ClearSelection2(True)
            self.select_body(target())
            if self.fm.InsertMoveCopyBody2(0, 0, 0, 0, 0, 0, 0, a, b, g, False, 1) is None:
                raise RuntimeError("move/rotate failed")
        if np.abs(t).max() > 1e-12:
            self.doc.ClearSelection2(True)
            self.select_body(target())
            if self.fm.InsertMoveCopyBody2(float(t[0]), float(t[1]), float(t[2]), 0, 0, 0, 0, 0, 0, 0, False, 1) is None:
                raise RuntimeError("move/translate failed")

    # ---------------------------------------------------------------- sketch helpers (metres)
    def sketch_on(self, plane):
        self.doc.ClearSelection2(True)
        plane.Select2(False, 0)
        self.skm.InsertSketch(True)

    def end_sketch(self):
        self.skm.InsertSketch(True)
        return self.last_feature()

    def polyline_xy(self, pts):  # Front-plane sketch coords == model (X, Y)
        n = len(pts)
        for i in range(n):
            a, b = pts[i], pts[(i + 1) % n]
            self.skm.CreateLine(a[0], a[1], 0, b[0], b[1], 0)

    def plane_at(self, base, dist):
        if abs(dist) < 1e-9:
            return base
        self.doc.ClearSelection2(True)
        base.Select2(False, 0)
        self.fm.InsertRefPlane(8, dist, 0, 0, 0, 0)
        pl = self.last_feature()
        self.hidden_planes.append(pl)
        return pl

    def spline_in_sketch(self, pts3, closed=True):
        uv = self.to_sketch(pts3)
        if closed:
            uv.append(uv[0])
        flat = []
        for (u, v) in uv:
            flat += [u, v, 0.0]
        return self.skm.CreateSpline2(R8(flat), True)

    def lines_in_sketch(self, pts3):
        uv = self.to_sketch(pts3)
        for i in range(len(uv) - 1):
            self.skm.CreateLine(uv[i][0], uv[i][1], 0, uv[i + 1][0], uv[i + 1][1], 0)

    # ---------------------------------------------------------------- feature primitives (return new body name)
    def _new_body(self, before, what):
        after = self.body_names()
        new = [n for n in after if n not in before]
        if len(new) != 1:
            raise RuntimeError(f"{what}: expected 1 new body, got {len(new)}")
        return new[0]

    def extrude_mid(self, sk, depth):
        self.doc.ClearSelection2(True)
        sk.Select2(False, 0)
        f = self.fm.FeatureExtrusion3(True, False, False, 6, 0, depth, 0, False, False, False, False, 0, 0,
                                      False, False, False, False, False, True, True, 0, 0, False)
        if f is None:
            raise RuntimeError("extrude failed")
        return f

    def revolve_sk(self, sk, angle):
        self.doc.ClearSelection2(True)
        sk.Select2(False, 0)
        full = angle >= TAU - 1e-6
        f = self.fm.FeatureRevolve2(True, True, False, False, False, False, 0, 0, TAU if full else angle, 0,
                                    False, False, 0, 0, 0, 0, 0, False, True, True)
        if f is None:
            raise RuntimeError("revolve failed")
        return f

    def loft_sk(self, sketches, cut=False):
        self.doc.ClearSelection2(True)
        for sk in sketches:
            sk.Select2(True, 1)
        if cut:
            f = self.fm.InsertCutBlend(False, True, False, 1.0, 0, 0, False, 0, 0, 0, True, True)
        else:
            f = self.fm.InsertProtrusionBlend2(False, True, False, 1.0, 0, 0, 1.0, 1.0, True, True,
                                               False, 0, 0, 0, False, True, True, 0)
        if f is None:
            raise RuntimeError("loft failed")
        return f

    # ---------------------------------------------------------------- leaf builders
    def leaf(self, L):
        t, P = L["type"], L["params"]
        M = mat4(L["m"])
        before = self.body_names()
        extra = np.eye(4)
        if t == "box":
            arc = self.arc_box_plan(P, M)
            if arc is not None:
                M, extra = self.build_arc_box(*arc)
            else:
                self.sketch_on(self.front)
                self.skm.CreateCenterRectangle(0, 0, 0, P["w"] * U / 2, P["h"] * U / 2, 0)
                self.extrude_mid(self.end_sketch(), P["d"] * U)
        elif t == "cyl":
            rt, rb, h, seg = P["rt"] * U, P["rb"] * U, P["h"] * U, P["seg"]
            if seg == 6:
                hexa = lambda r, y: [(r * math.sin(i * TAU / 6), y, r * math.cos(i * TAU / 6)) for i in range(6)]
                if abs(rt - rb) < 1e-9:
                    self.sketch_on(self.top)
                    pts = hexa(rb, 0.0)
                    self.lines_in_sketch(pts + [pts[0]])
                    self.extrude_mid(self.end_sketch(), h)
                else:  # tapered hex -> loft y=0..h, then shift by -h/2
                    sks = []
                    for (r, y) in ((rb, 0.0), (rt, h)):
                        pl = self.plane_at(self.top, y)
                        self.sketch_on(pl)
                        pts = hexa(r, y)
                        self.lines_in_sketch(pts + [pts[0]])
                        sks.append(self.end_sketch())
                    self.loft_sk(sks)
                    extra = T(0, -h / 2, 0)
            else:
                self.sketch_on(self.front)
                self.skm.CreateCenterLine(0, -h, 0, 0, h, 0)
                prof = [(0, -h / 2), (rb, -h / 2), (rt, h / 2), (0, h / 2)]
                if rt < 1e-9:
                    prof = [(0, -h / 2), (rb, -h / 2), (0, h / 2)]
                self.polyline_xy(prof)
                self.revolve_sk(self.end_sketch(), TAU)
        elif t == "sphere":
            sx = np.linalg.norm(M[:3, 0])
            a, r = P["r"] * U * sx, P["r"] * U
            M = M.copy()
            for c in range(3):
                M[:3, c] /= np.linalg.norm(M[:3, c])
            self.sketch_on(self.front)
            self.skm.CreateCenterLine(-a * 1.2, 0, 0, a * 1.2, 0, 0)
            arc = [(a * math.cos(f), r * math.sin(f), 0) for f in np.linspace(0, math.pi, 25)]
            flat = [v for p in arc for v in p]
            self.skm.CreateSpline2(R8(flat), True)
            self.skm.CreateLine(-a, 0, 0, a, 0, 0)
            self.revolve_sk(self.end_sketch(), TAU)
        elif t == "torus":
            R_, r = P["R"] * U, P["r"] * U
            self.sketch_on(self.top)
            (c0,) = self.to_sketch([(R_, 0, 0)])
            ax = self.to_sketch([(0, 0, -R_ - r), (0, 0, R_ + r)])
            self.skm.CreateCenterLine(ax[0][0], ax[0][1], 0, ax[1][0], ax[1][1], 0)
            self.skm.CreateCircleByRadius(c0[0], c0[1], 0, r)
            self.revolve_sk(self.end_sketch(), min(TAU, P.get("arc", TAU)))
        elif t == "tube":
            pts = [(x * U, y * U, z * U) for (x, y, z) in P["sample"]]
            self.doc.ClearSelection2(True)
            self.skm.Insert3DSketch(True)
            self.skm.CreateSpline2(R8([v for p in pts for v in p]), True)
            self.skm.Insert3DSketch(True)
            path = self.last_feature()
            self.doc.ClearSelection2(True)
            sd = W(self.sm.CreateSelectData(), "ISelectData")
            sd.Mark = 4
            W(path, "IFeature").Select2(False, 4)
            f = self.fm.InsertProtrusionSwept4(False, False, 0, False, False, 0, 0, False, 0, 0, 0, 0, False,
                                               True, True, 0, True, True, 2 * P["r"] * U, 0)
            if f is None:
                raise RuntimeError("tube sweep failed")
        elif t == "extrude":
            pts = P["pts"]
            if len(pts) > 2 and abs(pts[0][0] - pts[-1][0]) < 1e-9 and abs(pts[0][1] - pts[-1][1]) < 1e-9:
                pts = pts[:-1]
            self.sketch_on(self.front)
            self.polyline_xy([(x * U, y * U) for (x, y) in pts])
            self.extrude_mid(self.end_sketch(), P["depth"] * U)
            extra = T(0, 0, P["depth"] * U / 2)
        elif t == "revolve":
            src = P["profile"]
            try:  # a few web profiles are self-intersecting (render fine as meshes, invalid as solids)
                from shapely.geometry import Polygon
                from shapely.validation import make_valid
                pg = Polygon(src)
                if not pg.is_valid:
                    fixed = make_valid(pg)
                    polys = [g for g in getattr(fixed, "geoms", [fixed]) if g.geom_type == "Polygon"]
                    big = max(polys, key=lambda g: g.area)
                    src = [list(c) for c in big.exterior.coords[:-1]]
            except ImportError:
                pass
            for eps, rf in ((0.0, self.rfillet), (0.0, 0.0), (1e-4, 0.0)):  # fillets first, then plain, then off-axis
                prof = []
                for (x, r) in src:
                    q = (x * U, max(eps, r) * U)
                    if not prof or math.hypot(q[0] - prof[-1][0], q[1] - prof[-1][1]) > 1e-7:
                        prof.append(q)
                if math.hypot(prof[0][0] - prof[-1][0], prof[0][1] - prof[-1][1]) < 1e-7:
                    prof.pop()
                xs = [p[0] for p in prof]
                self.sketch_on(self.front)
                self.skm.CreateCenterLine(min(xs) - 0.05, 0, 0, max(xs) + 0.05, 0, 0)
                if rf > 0:
                    for pr in fillet_profile(prof, rf * U):
                        if pr[0] == "L":
                            self.skm.CreateLine(pr[1][0], pr[1][1], 0, pr[2][0], pr[2][1], 0)
                        else:
                            c, a, b, dr = pr[1], pr[2], pr[3], pr[4]
                            self.skm.CreateArc(c[0], c[1], 0, a[0], a[1], 0, b[0], b[1], 0, dr)
                else:
                    self.polyline_xy(prof)
                sk = self.end_sketch()
                try:
                    self.revolve_sk(sk, P["p1"] - P["p0"])
                    break
                except RuntimeError:
                    self.doc.ClearSelection2(True)
                    sk.Select2(False, 0)
                    self.doc.EditDelete()
                    if eps:
                        raise
            extra = Rx(P["p0"])
        elif t == "loft":
            secs = P["sections"]
            ys = [s[0][1] for s in secs]
            y0 = min(ys)
            if P.get("kind") == "blade":  # put each closed section's spline seam at the trailing edge
                rot = []
                for s in secs:
                    a = np.array(s)
                    k = int(np.argmax(np.linalg.norm(a - a[0], axis=1)))
                    rot.append(s[k:] + s[:k])
                secs = rot
            sks = []
            for s in secs:
                pl = self.plane_at(self.top, (s[0][1] - y0) * U)
                self.sketch_on(pl)
                self.spline_in_sketch([(x * U, (y - y0) * U, z * U) for (x, y, z) in s])
                sks.append(self.end_sketch())
            self.loft_sk(sks)
            extra = T(0, y0 * U, 0)
        elif t == "mixer":
            self._mixer(P)
            extra = T(P["x0"] * U, 0, 0)
        elif t == "chevron":
            self._chevron(P)
        else:
            raise RuntimeError("unknown leaf type " + t)
        name = self._new_body(before, t)
        if self.refine:
            try:
                self.detail(name, t, P)
            except Exception as e:  # noqa: BLE001  details are best-effort
                self.detail_fail += 1
            name = self._new_body(before, t + "+detail")  # fillet/chamfer features rename the body
        Mm = M.copy()
        Mm[:3, 3] *= U
        self.move_body(name, Mm @ extra)
        return name

    # ---------------------------------------------------------------- refinement layer
    def arc_box_plan(self, P, M):
        """Radially placed thin box (platform / shroud / seal fin / tile / door plate): build it as an
        annular sector that follows the true engine axis instead of a flat box."""
        if not self.refine or self.axis_y is None:
            return None
        if np.abs(M[:3, :3] - np.eye(3)).max() > 1e-6:
            return None
        w, h, d = P["w"], P["h"], P["d"]
        if not (h < w and h < d):
            return None
        cx, cy, cz = M[:3, 3]
        Rc = math.hypot(cy - self.axis_y, cz)
        if Rc < 0.2 or abs(cz) > 0.02 + 0.05 * Rc:  # thin face must be normal to the radius
            return None
        if d / Rc > 1.6 or h / Rc > 0.25:
            return None
        sgn = 1.0 if cy >= self.axis_y else -1.0
        return (cx, cy, cz, w, h, d, Rc, sgn)

    def build_arc_box(self, cx, cy, cz, w, h, d, Rc, sgn):
        ay = self.axis_y
        r0, r1 = (Rc - h / 2) * U, (Rc + h / 2) * U
        span = d / Rc
        self.sketch_on(self.front)
        x0, x1 = (cx - w / 2) * U, (cx + w / 2) * U
        self.skm.CreateCenterLine(x0 - 0.05, ay * U, 0, x1 + 0.05, ay * U, 0)
        self.polyline_xy([(x0, ay * U + r0), (x1, ay * U + r0), (x1, ay * U + r1), (x0, ay * U + r1)])
        self.revolve_sk(self.end_sketch(), span)
        theta_c = math.atan2(cz, (cy - ay))
        rot = T(0, ay * U, 0) @ Rx(theta_c - span / 2) @ T(0, -ay * U, 0)
        return np.eye(4), rot

    def _edges(self, body_name):
        b = W(self.body_names()[body_name], "IBody2")
        out = []
        for e in b.GetEdges() or []:
            ed = W(e, "IEdge")
            cp = ed.GetCurveParams2()
            out.append((ed, np.array(cp[0:3]), np.array(cp[3:6])))
        return out

    def _select_edges(self, edges):
        self.doc.ClearSelection2(True)
        n = 0
        for (ed, _, _) in edges:
            sd = W(self.sm.CreateSelectData(), "ISelectData")
            sd.Mark = 1
            if W(ed, "IEntity").Select4(True, sd):
                n += 1
        return n

    def _fillet(self, edges, r):
        if not edges or r <= 1e-5:
            return
        if self._select_edges(edges) == 0:
            return
        f = self.fm.FeatureFillet3(195, r, 0, 0, 0, 0, 0, None, None, None, None, None, None, None)
        self.doc.ClearSelection2(True)
        if f is None:
            self.detail_fail += 1

    def _chamfer(self, edges, dist):
        if not edges or dist <= 1e-5:
            return
        if self._select_edges(edges) == 0:
            return
        f = self.fm.InsertFeatureChamfer(4, 1, dist, math.radians(45), 0, 0, 0, 0)
        self.doc.ClearSelection2(True)
        if f is None:
            self.detail_fail += 1

    def detail(self, name, t, P):
        if t == "box":
            m = min(P["w"], P["h"], P["d"]) * U
            self._fillet(self._edges(name), min(0.12 * m, 0.004))
        elif t == "cyl":
            rt, rb, h = P["rt"] * U, P["rb"] * U, P["h"] * U
            eds = self._edges(name)
            ys = [v for e in eds for v in (e[1][1], e[2][1])]
            y0, y1 = min(ys), max(ys)
            at = lambda y: abs(y - y0) < 1e-7 or abs(y - y1) < 1e-7
            ends = [e for e in eds if at(e[1][1]) and at(e[2][1]) and abs(e[1][1] - e[2][1]) < 1e-7]
            if P["seg"] == 6:
                self._chamfer(ends, 0.10 * min(rt, rb) if min(rt, rb) > 0 else 0.1 * rb)
            else:
                rr = min(rt if rt > 0 else rb, rb)
                self._fillet(ends, min(0.12 * rr, 0.25 * h, 0.006))
        elif t == "extrude":
            pts = P["pts"]
            span = min(max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts))
            self._fillet(self._edges(name), min(0.06 * span * U, 0.002))

    def disk_holes(self, profile):
        web = disk_web(profile)
        if web is None:
            return False
        r_h, dh, xmin, xmax = web
        n = int(max(12, min(36, round(TAU * r_h / (3.2 * dh)))))
        self.sketch_on(self.right)
        for k in range(n):
            th = (k + 0.5) / n * TAU
            (c,) = self.to_sketch([(0, r_h * U * math.cos(th), r_h * U * math.sin(th))])
            self.skm.CreateCircleByRadius(c[0], c[1], 0, dh * U / 2)
        sk = self.end_sketch()
        self.doc.ClearSelection2(True)
        sk.Select2(False, 0)
        bb = self.bbox_m()
        depth = 2 * max(abs(bb[0]), abs(bb[3])) + 0.1
        f = self.fm.FeatureCut4(True, False, False, 6, 0, depth, 0, False, False, False, False, 0, 0, False, False,
                                False, False, False, False, True, False, False, False, 0, 0, False, False)
        if f is not None:
            W(f, "IFeature").Name = f"Disk_Web_Holes_{n}x"
        return f is not None

    def _mixer(self, P):
        full = (P["p1"] - P["p0"]) >= TAU - 1e-6
        nsec = 7
        outer, inner, prof = [], [], []
        for i in range(nsec):
            u = i / (nsec - 1)
            x = P["x0"] + (P["x1"] - P["x0"]) * u
            amp = P["amp0"] + (P["amp1"] - P["amp0"]) * u ** 1.25
            rm = P["rMean"] - 0.03 * u
            n = 128 if full else max(24, int(128 * (P["p1"] - P["p0"]) / TAU))
            ths = [P["p0"] + (P["p1"] - P["p0"]) * j / (n if full else n - 1) for j in range(n)]

            def curve(sign):
                return [((x - P["x0"]) * U, (rm + amp * math.cos(P["lobes"] * th) + sign * P["thick"]) * U * math.cos(th),
                         (rm + amp * math.cos(P["lobes"] * th) + sign * P["thick"]) * U * math.sin(th)) for th in ths]
            pl = self.plane_at(self.right, (x - P["x0"]) * U)
            if full:
                self.sketch_on(pl)
                self.spline_in_sketch(curve(0.5))
                outer.append(self.end_sketch())
                self.sketch_on(pl)
                self.spline_in_sketch(curve(-0.5))
                inner.append(self.end_sketch())
            else:
                self.sketch_on(pl)
                o, inn = curve(0.5), curve(-0.5)
                self.spline_in_sketch(o, closed=False)
                self.spline_in_sketch(inn[::-1], closed=False)
                self.lines_in_sketch([o[-1], inn[-1]])
                self.lines_in_sketch([inn[0], o[0]])
                prof.append(self.end_sketch())
        if full:
            self.loft_sk(outer)
            self.loft_sk(inner, cut=True)
        else:
            self.loft_sk(prof)

    def _chevron(self, P):
        sks = []
        for u in (0.0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 0.93, 0.99):
            x = P["len"] * u
            wf = (1 - u) ** 0.82
            pl = self.plane_at(self.right, x * U)
            self.sketch_on(pl)

            def arc(dr):
                rb = P["r0"] + (P["r1"] - P["r0"]) * u - 0.022 * u * u + dr
                return [(x * U, (rb * math.cos(th) - P["r0"]) * U, rb * math.sin(th) * U)
                        for th in [(j / 6 - 1) * P["halfArcRad"] * wf for j in range(13)]]
            o, inn = arc(P["thick"] / 2), arc(-P["thick"] / 2)
            self.spline_in_sketch(o, closed=False)
            self.spline_in_sketch(inn[::-1], closed=False)
            self.lines_in_sketch([o[-1], inn[-1]])
            self.lines_in_sketch([inn[0], o[0]])
            sks.append(self.end_sketch())
        self.loft_sk(sks)

    def _edge_sigs(self):
        sig = set()
        for b in self.body_names().values():
            for e in W(b, "IBody2").GetEdges() or []:
                cp = W(e, "IEdge").GetCurveParams2()
                sig.add(tuple(round(v, 6) for v in cp[0:6]))
        return sig

    def combine_bodies(self):
        """Merge overlapping bodies into single solids (one solid per physical piece) and round the new
        intersection edges with a small blend fillet, as a machined / cast joint would be."""
        bodies = self.body_names()
        if len(bodies) < 2:
            return 0
        names = list(bodies)
        box = {n: np.array(W(bodies[n], "IBody2").GetBodyBox()) for n in names}
        parent = {n: n for n in names}

        def find(n):
            while parent[n] != n:
                n = parent[n]
            return n
        tol = 1e-4
        for i, a in enumerate(names):
            for b in names[i + 1:]:
                A, Bb = box[a], box[b]
                if np.all(A[:3] <= Bb[3:] + tol) and np.all(Bb[:3] <= A[3:] + tol):
                    parent[find(a)] = find(b)
        clusters = {}
        for n in names:
            clusters.setdefault(find(n), []).append(n)
        merged = 0
        for grp in clusters.values():
            if len(grp) < 2:
                continue
            mind = min(float(np.min(box[n][3:] - box[n][:3])) for n in grp)
            before = self._edge_sigs()
            cur = self.body_names()
            objs = [cur[n] for n in grp if n in cur]
            self.doc.ClearSelection2(True)
            f = self.fm.InsertCombineFeature(15903, None, wc.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_DISPATCH, objs))
            if f is None:
                self.detail_fail += 1
                continue
            merged += len(objs) - 1
            new_edges = []
            for b in self.body_names().values():
                for e in W(b, "IBody2").GetEdges() or []:
                    ed = W(e, "IEdge")
                    cp = ed.GetCurveParams2()
                    if tuple(round(v, 6) for v in cp[0:6]) not in before:
                        new_edges.append((ed, None, None))
            r = min(max(0.08 * mind, 0.0004), 0.003)
            for rr in (r, r / 2, r / 4):
                self._select_edges(new_edges)
                ff = self.fm.FeatureFillet3(195, rr, 0, 0, 0, 0, 0, None, None, None, None, None, None, None)
                self.doc.ClearSelection2(True)
                if ff is not None:
                    break
            else:
                self.detail_fail += 1
        return merged

    def shell_skin(self, profile, remove, thk):
        """Hollow a solid of revolution (axis = model X) into walls of thickness thk (m), outer shape kept.
        `remove` = set of profile segment indices (seg i = pts[i] -> pts[i+1]); every face lying on one of
        them is removed (= opened).  Empty set -> closed shell (sealed skins, e.g. nacelle panels)."""
        pts = [(x * U, r * U) for x, r in profile]
        segs = [(pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts))]

        def dist(p, a, b):
            ax, ay = a; bx, by = b; px, py = p
            dx, dy = bx - ax, by - ay
            L2 = dx * dx + dy * dy
            t = 0.0 if L2 < 1e-18 else min(1.0, max(0.0, ((px - ax) * dx + (py - ay) * dy) / L2))
            return math.hypot(px - ax - t * dx, py - ay - t * dy)

        bodies = W(self.doc, "IPartDoc").GetBodies2(0, True) or []
        if len(bodies) != 1:
            return False
        faces = []
        for f in W(bodies[0], "IBody2").GetFaces() or []:
            face = W(f, "IFace2")
            srf = W(face.GetSurface(), "ISurface")
            if srf.IsPlane() and abs(srf.PlaneParams[0]) < 1e-6:
                continue  # radial cut face of a sector part (contains the axis): never opened
            u0, u1, v0, v1 = face.GetUVBounds()
            ev = W(face.GetSurface(), "ISurface").Evaluate((u0 + u1) / 2, (v0 + v1) / 2, 0, 0)
            x, rr = ev[0], math.hypot(ev[1], ev[2])
            k = min(range(len(segs)), key=lambda i: dist((x, rr), *segs[i]))
            if k in remove:
                faces.append(f)
        if remove and not faces:
            return False
        feat = None
        for t in (thk, 0.8 * thk, 0.6 * thk):  # a fillet tighter than t can make the offset fail -> thinner
            self.doc.ClearSelection2(True)
            for f in faces:
                W(f, "IEntity").Select4(True, None)
            n0 = self.doc.GetFeatureCount()
            self.doc.InsertFeatureShell(t, False)  # IModelDoc2 method, returns nothing
            self.doc.ClearSelection2(True)
            if self.doc.GetFeatureCount() > n0:
                feat, thk = self.doc.FeatureByPositionReverse(0), t
                break
        if feat is None:
            log(f"  shell failed ({len(faces)} faces to open)")
            return False
        W(feat, "IFeature").Name = f"Hollow_Skin_{thk * 1000:.0f}mm"
        return True

    def mass_kg(self):
        try:
            return float(W(self.ext.CreateMassProperty(), "IMassProperty").Mass)
        except Exception:  # noqa: BLE001
            return float("nan")

    def finish_web(self, path):
        for pl in self.hidden_planes:
            self.doc.ClearSelection2(True)
            pl.Select2(False, 0)
            self.doc.BlankRefGeom()
        styled = False
        if getattr(self, "matname", None):
            try:
                pd = W(self.doc, "IPartDoc")
                pd.SetMaterialPropertyName2("", ML.LIB_NAME, self.matname)
                p2m = ML.appearance_for(self.matname)
                # Without RealView (not supported on this GPU) metal appearances all show as plain white, so
                # metals keep the web colour as their part colour; textured composites get the real appearance.
                if "carbon" in p2m:
                    rm = W(self.ext.CreateRenderMaterial(os.path.join(ML.APPEARANCE_ROOT, p2m.lstrip("\\"))),
                           "IRenderMaterial")
                    styled = bool(self.ext.AddDisplayStateSpecificRenderMaterial(rm, 2, None)[0])
            except Exception:  # noqa: BLE001
                styled = False
        if not styled and self.color:
            r, g, b, spec = self.color
            self.doc.MaterialPropertyValues = R8([r, g, b, 0.55, 0.85, spec, 0.6, 0.0, 0.0])
        self.doc.ClearSelection2(True)
        self.doc.ShowNamedView2("*Isometric", 7)
        self.doc.ViewZoomtofit2()
        err = self.doc.SaveAs3(path, 0, 1)
        if err != 0:
            raise RuntimeError(f"save failed err={err}")

    def bbox_m(self):
        bs = W(self.doc, "IPartDoc").GetBodies2(0, True) or []
        bx = np.array([W(b, "IBody2").GetBodyBox() for b in bs])
        return np.r_[bx[:, :3].min(0), bx[:, 3:].max(0)]


# ---------------------------------------------------------------- parts
def part_path(g):
    return os.path.join(PART_DIR, f"P{g['id']:03d}_{g['group']}_{clean(g['firstName'])}.SLDPRT")


def _open_docs(sw):
    out, d = [], sw.GetFirstDocument()
    while d is not None:
        m = W(d, "IModelDoc2")
        out.append((m.GetPathName() or "", m.GetTitle()))
        d = m.GetNext()
    return out


def close_doc_path(sw, path):
    for pth, title in _open_docs(sw):  # list first: closing while walking the chain breaks it
        if os.path.normcase(pth) == os.path.normcase(path):
            sw.CloseDoc(title)


def close_generated_docs(sw):
    """Close every open document this project generated (under SW_Native), so sub-assemblies are not held
    as references by an open top assembly / drawing and can be overwritten."""
    root = os.path.normcase(os.path.join(HERE, "SW_Native"))
    for kind in (".slddrw", ".sldasm"):  # drawings first, then assemblies (they hold the parts)
        for pth, title in _open_docs(sw):
            if os.path.normcase(pth).startswith(root) and pth.lower().endswith(kind):
                sw.CloseDoc(title)


NO_ARC_IDS = {210, 211, 212, 218}  # pylon / gearbox / RDS / FADEC: flat external structure, keep plates flat
MASSES = {}
DISK_IDS = {2, 14, 17, 20, 23, 28, 32, 36, 39, 42, 70, 73, 77, 80, 83, 86}
# The web models these as solid / thick-walled revolves; real parts are thin-walled.  Shell them so the mass
# budget is realistic: id -> (first, last outer-skin profile segment, wall thickness m).  Outer shape unchanged.
SHELL = {
    90: ({0, 7, 8}, 0.012),              # LP shaft: solid -> 12 mm tube, open both ends
    94: ({0, 6, 7}, 0.012),              # HP shaft: 40-60 mm wall -> 12 mm, open both ends
    142: ({0, 23, 24, 25, 26}, 0.004),   # exhaust tail cone: solid -> 4 mm GH3625 sheet, open at the front
}
# Nacelle (inlet lip, fan cowl doors, fixed cowl, thrust-reverser translating cowl): the web draws them as
# 40-52 mm solid walls.  A real nacelle is an aerodynamic outer skin + inner duct skin over frames ->
# closed shell, 3 mm skins, both flow surfaces unchanged.
for _i in range(143, 148):
    SHELL[_i] = (set(), 0.003)
for _i in range(153, 168):
    SHELL[_i] = (set(), 0.003)
# Core casings (LPC ... LPT, 6 sectors each 5): web = 25 mm solid band with end flanges.  A real casing is a
# thin inner (flow-path) wall with bolted end flanges -> remove the outer wall (profile segs 3..10), 6 mm.
for _i in range(180, 210):
    SHELL[_i] = (set(range(3, 11)), 0.006)
for _i in range(195, 200):  # combustor case: pressure-vessel outer wall bulges past the flanges -> keep it,
    SHELL[_i] = (set(range(15, 23)), 0.006)  # open the inner side instead (it faces diffuser air, not blades)
# Real casing materials (the web only says "steel"): LPC + front HPC titanium, hot section nickel alloy.
MAT_OVERRIDE = {**{i: "TC4 (Ti-6Al-4V) 固溶时效" for i in range(180, 190)},
                **{i: "GH4169 (Inconel 718) 时效" for i in range(190, 210)},
                # booster (LPC) disks, blades, IGV and vanes: titanium, as in real LP boosters
                **{i: "TC4 (Ti-6Al-4V) 固溶时效" for i in range(13, 23)},
                # cast housings: AGB (its name says cast aluminium), IDG, air starter, FADEC box
                **{i: "ZL114A 铸铝 (A357-T6)" for i in (211, 213, 214, 218)},
                # rolling-bearing inner / outer races
                **{i: "Cr4Mo4V (M50) 轴承钢" for i in (113, 114, 118, 119, 122, 123, 125, 126, 128, 129)},
                # HPT disks: powder / wrought superalloy, never single crystal (DD6 is a blade alloy only)
                70: "GH4169 (Inconel 718) 时效", 73: "GH4169 (Inconel 718) 时效", 75: "GH4169 (Inconel 718) 时效"}
# Spinner: web = solid aluminium cone -> 4 mm shell open at the back (segs 18 rear face, 19 bore, 20 inner).
SHELL[0] = ({18, 19, 20}, 0.004)
# Turbine rear frame inner hub: web = solid 160 x 180 mm ring -> closed 8 mm box section.
SHELL[88] = (set(), 0.008)


def _poly_area(pts):
    return abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                   for i in range(len(pts)))) / 2


def local_axis_y(p):
    """Engine axis (world X through origin) expressed in the part's local frame -> y of the line, if it
    is parallel to local X and lies in the local XY plane; else None."""
    R = quat_R(p["quat"])
    o = R.T @ (-np.array(p["pos"], float))
    d = R.T @ np.array([1.0, 0, 0])
    if abs(abs(d[0]) - 1) > 1e-4:
        return None
    if abs(o[2]) > 1e-4:
        return None
    return float(o[1])


def build_parts(sw, data, only=None):
    first_part = {}
    for p in data["parts"]:
        first_part.setdefault(p["geo"], p)
    report = []
    for g in data["geos"]:
        if only is not None and g["id"] not in only:
            continue
        path = part_path(g)
        p0 = first_part[g["id"]]
        t0 = time.time()
        close_doc_path(sw, path)
        wp = WebPart(sw, os.path.splitext(os.path.basename(path))[0], p0["color"], p0["matKey"])
        ok, fails = 0, []
        wp.axis_y = None if g["id"] in NO_ARC_IDS else local_axis_y(p0)
        wp.matname = MAT_OVERRIDE.get(g["id"]) or ML.material_for(p0["matKey"], g["group"])
        mv = W(wp.doc.ActiveView, "IModelView")
        mv.EnableGraphicsUpdate = False
        wp.fm.EnableFeatureTree = False
        for k, L in enumerate(g["leaves"]):
            try:
                wp.leaf(L)
                ok += 1
            except Exception as e:  # noqa: BLE001
                fails.append(f"{k}:{L['type']}:{e}")
        if g["id"] in DISK_IDS:
            revs = [L for L in g["leaves"] if L["type"] == "revolve"]
            if revs:
                main = max(revs, key=lambda L: _poly_area(L["params"]["profile"]))
                try:
                    if not wp.disk_holes(main["params"]["profile"]):
                        wp.detail_fail += 1
                except Exception:  # noqa: BLE001
                    wp.detail_fail += 1
        try:
            merged = wp.combine_bodies()
        except Exception:  # noqa: BLE001
            merged = -1
            wp.detail_fail += 1
        if g["id"] in SHELL:
            rem, thk = SHELL[g["id"]]
            try:
                if not wp.shell_skin(g["leaves"][0]["params"]["profile"], rem, thk):
                    wp.detail_fail += 1
            except Exception as e:  # noqa: BLE001
                log("  shell error", e)
                wp.detail_fail += 1
        wp.fm.EnableFeatureTree = True
        mv.EnableGraphicsUpdate = True
        wp.doc.ForceRebuild3(False)
        # bbox self-check against the web geometry
        status = "OK"
        try:
            got = wp.bbox_m() / U
            ref = np.array(g["bbox"])
            size = max(ref[3:] - ref[:3])
            err = np.abs(got - ref).max() / size
            status = f"bbox err {err * 100:.1f}%"
        except Exception as e:  # noqa: BLE001
            status = f"bbox n/a ({e})"
            err = 1.0
        wp.finish_web(path)
        mass = wp.mass_kg()
        nb = len(wp.body_names())
        MASSES[g["id"]] = {"name": g["firstName"], "group": g["group"], "material": wp.matname, "mass_kg": mass,
                           "bodies": nb}
        sw.CloseDoc(wp.doc.GetTitle())
        line = (f"[{g['id']:03d}] {g['firstName']:<28} leaves {ok}/{len(g['leaves'])}  {status}  "
                f"detail-miss {wp.detail_fail}  merged {merged} bodies {nb}  {mass:.2f} kg  {time.time() - t0:.1f}s")
        if fails:
            line += "  FAIL " + " | ".join(fails)[:300]
        log(line)
        report.append((g["id"], ok, len(g["leaves"]), err, fails))
    return report


# ---------------------------------------------------------------- assemblies
def quat_R(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def sw_xform(R, t):  # SolidWorks MathTransform ArrayData stores R transposed (row-vector form)
    return list(R.T.flatten()) + [float(v) for v in t] + [1.0, 0.0, 0.0, 0.0]


def new_asm(sw):
    doc = W(sw.NewDocument(sw.GetUserPreferenceStringValue(9), 0, 0, 0), "IModelDoc2")
    return doc, W(doc, "IAssemblyDoc")


def add_batch(asm, paths, xforms):
    comps = []
    for i in range(0, len(paths), 150):
        names = wc.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_BSTR, paths[i:i + 150])
        cs = wc.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_BSTR, [""] * len(paths[i:i + 150]))
        flat = [v for x in xforms[i:i + 150] for v in x]
        res = asm.AddComponents3(names, R8(flat), cs)
        if not res:
            raise RuntimeError("AddComponents3 failed")
        comps += [W(c, "IComponent2") for c in res]
    return comps


def fix_all(doc, asm, comps):
    doc.ClearSelection2(True)
    for c in comps:
        c.Select4(True, None, False)
    asm.FixComponent()
    doc.ClearSelection2(True)


def build_assemblies(sw, data):
    close_generated_docs(sw)
    groups = {g["id"]: g for g in data["groups"]}
    sub_paths = []
    for gid, g in groups.items():
        inst = [p for p in data["parts"] if p["group"] == gid]
        if not inst:
            continue
        paths, xf, cut = [], [], []
        for p in inst:
            pp = part_path(data["geos"][p["geo"]])
            if not os.path.exists(pp):
                continue
            paths.append(pp)
            xf.append(sw_xform(quat_R(p["quat"]), np.array(p["pos"]) * U))
            cut.append(p["cutaway"])
        fname = re.sub(r"[\/:*?\"<>|&,]", "_", f"{g['code']}_{g['en'][:40]}").replace(" ", "_")
        sub = os.path.join(PART_DIR, fname + ".SLDASM")
        close_doc_path(sw, sub)
        t0 = time.time()
        doc, asm = new_asm(sw)
        comps = add_batch(asm, paths, xf)
        fix_all(doc, asm, comps)
        for c, isc in zip(comps, cut):
            if isc:
                c.Visible = 0  # swComponentHidden: exhibition cutaway sector, same as the web default view
        doc.EditRebuild3()
        doc.ShowNamedView2("*Isometric", 7)
        doc.ViewZoomtofit2()
        err = doc.SaveAs3(sub, 0, 1)
        log(f"subassembly {g['code']} {len(comps)} comps, save err {err}, {time.time() - t0:.0f}s")
        sw.CloseDoc(doc.GetTitle())
        sub_paths.append(sub)
    close_doc_path(sw, TOP_ASM)
    doc, asm = new_asm(sw)
    I = sw_xform(np.eye(3), (0, 0, 0))
    for sp in sub_paths:  # sub-assemblies must be open to be inserted
        sw.OpenDoc6(sp, 2, 1, "", 0, 0)
    sw.ActivateDoc3(doc.GetTitle(), False, 0, 0)
    comps = add_batch(asm, sub_paths, [I] * len(sub_paths))
    fix_all(doc, asm, comps)
    doc.EditRebuild3()
    B.hero_view(doc)
    err = doc.SaveAs3(TOP_ASM, 0, 1)
    log(f"top assembly: {len(comps)} sub-assemblies, save err {err}")
    doc.SaveAs3(os.path.join(HERE, "SW_Native", "CFX1000_Web_Full_Assembly_Hero.png"), 0, 1)
    for sp in sub_paths:
        close_doc_path(sw, sp)
    return doc


# Mechanical structure only.  Left out of every assembly (part files stay on disk):
#  168      cowl hold-open struts: the web shows them only while the gull-wing cowl doors are open
#           (main.js hides kin 'cowlStrut' when closed); in the closed engine they would pierce the cowl
#  62/63/67 primary / secondary fuel manifolds + 18 nozzle feed lines (fluid lines)
#  219-237  external dressings: bleed manifolds, fuel / oil / VSV-hydraulic lines, FADEC harnesses, clamps
EXCLUDE_GEOS = {168, 62, 63, 67, *range(219, 238)}
GROUP_RENAME = {"pipe": ("附件齿轮箱与附件传动", "AGB & Accessory Drives")}


def load_data():
    data = json.load(open(SRC, encoding="utf-8"))
    data["parts"] = [p for p in data["parts"] if p["geo"] not in EXCLUDE_GEOS]
    for g in data["groups"]:
        if g["id"] in GROUP_RENAME:
            g["name"], g["en"] = GROUP_RENAME[g["id"]]
    # Fan blade P005 redesign (redesign_fan_blade.py): the web airfoil is not stacked, thickens towards the tip
    # and overhangs its platform; SolidWorks Simulation gave 1.9 GPa at the root. Swap in the redesigned sections.
    red = os.path.join(HERE, "SW_Native", "fan_blade_redesign.json")
    if os.path.exists(red):
        rd = json.load(open(red, encoding="utf-8"))
        g5 = next(g for g in data["geos"] if g["id"] == 5)
        g5["leaves"][0]["params"]["sections"] = rd["sections"]
        g5["leaves"][1]["params"].update(rd["platform"])
        allp = np.array([p for s in rd["sections"] for p in s])
        half_d = rd["platform"]["d"] / 2   # dovetail: x ±0.1777, y down to -0.0928 (unchanged)
        g5["bbox"] = [min(float(allp[:, 0].min()), -0.1777), -0.0928, min(float(allp[:, 2].min()), -half_d),
                      max(float(allp[:, 0].max()), 0.1777), float(allp[:, 1].max()), max(float(allp[:, 2].max()), half_d)]
        g5["redesigned"] = True
    return data


def main():
    args = sys.argv[1:]
    only = None
    if "--only" in args:
        only = {int(v) for v in args[args.index("--only") + 1].split(",")}
    data = load_data()
    sw = B.connect()
    sw.CommandInProgress = True
    t0 = time.time()
    try:
        if "--asm-only" not in args:
            log(f"=== building {len(data['geos']) if only is None else len(only)} parts ===")
            rep = build_parts(sw, data, only)
            bad = [r for r in rep if r[1] < r[2] or r[3] > 0.03]
            log(f"parts done: {len(rep) - len(bad)}/{len(rep)} clean; issues: {[r[0] for r in bad]}")
            mpath = os.path.join(HERE, "SW_Native", "part_masses.json")
            old = json.load(open(mpath, encoding="utf-8")) if os.path.exists(mpath) else {}
            old.update({str(k): v for k, v in MASSES.items()})
            json.dump(old, open(mpath, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        if "--no-asm" not in args and only is None:
            build_assemblies(sw, data)
    finally:
        sw.CommandInProgress = False
    log(f"total {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
