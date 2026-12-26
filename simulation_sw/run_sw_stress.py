"""SolidWorks Simulation 离心应力分析（线弹性静力），全部通过 API 自动建立、划分网格、求解、出图。

研究对象（复制到本目录后再建算例，不改动 cad_solidworks 里的原零件）：
  fan_disk   P002 整体钛合金风扇轮盘   TC4      N1 = 3150 rpm   自身离心 + 22 片叶片的轮缘拉力
  fan_blade  P005 宽弦风扇叶片        T800/环氧 N1 = 3150 rpm   自身离心，榫头两侧工作面固定
  hpt_disk   P070 HPT 第1级涡轮盘     GH4169   N2 = 12600 rpm  自身离心 + 32 片叶片的轮缘拉力

边界条件：
  轮盘：前端面"滑杆"约束（只限制轴向）+ 内孔圆柱面只锁周向——内孔可以自由径向膨胀，
        与真实自由旋转的轮盘一致（固定内孔会人为抹掉最危险的孔边周向应力）。
  叶片拉力：每片叶片的离心力 F = m·ω²·r_cg，全部叶片合力均布到轮缘外表面，以"负压力"（向外拉）施加。
  叶片（改型后，redesign_fan_blade.py）：固定榫头两侧燕尾工作面，离心力经叶身→缘板→榫头传到轮盘，与真实传力路径一致。
        原网页叶片用的是"叶身根部截面固定"（restraint="airfoil_root"），因为原几何的缘板/榫头比叶身根部窄得多。

用法：python run_sw_stress.py [fan_disk fan_blade hpt_disk]
输出：results/sw_stress_summary.csv、figures/<case>_vonMises.png、figures/<case>_disp.png、<case>.SLDPRT（含算例）
"""
import csv
import glob
import math
import os
import shutil
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "cad_solidworks"))
import build_sw_native as B  # noqa: E402  connect(), typed SW wrappers
import make_material_lib as ML  # noqa: E402  材料表（强度取值与 SolidWorks 材料库一致）
import pythoncom  # noqa: E402
import win32com.client as wc  # noqa: E402

sys.path.insert(0, os.path.join(os.environ["LOCALAPPDATA"], "aerolab_swapi"))
API_PY = os.path.join(os.environ["LOCALAPPDATA"], "aerolab_swapi", "cw_tlb.py")
if not os.path.exists(API_PY):
    import subprocess
    subprocess.check_call([sys.executable, "-m", "win32com.client.makepy", "-o", API_PY,
                           r"C:\SW2025\SW\SOLIDWORKS\Simulation\cosworks.tlb"])
import cw_tlb as CW  # noqa: E402

WEBPARTS = os.path.join(ROOT, "cad_solidworks", "SW_Native", "WebParts")
MATLIB = r"C:\ProgramData\SOLIDWORKS\SOLIDWORKS 2025\自定义材料\AeroLab_CFX1000.sldmat"
FIG = os.path.join(HERE, "figures")
RES = os.path.join(HERE, "results")
os.makedirs(FIG, exist_ok=True)
os.makedirs(RES, exist_ok=True)

# 算例材料：lib=None 表示沿用零件自带材料；强度取 make_material_lib.MATS 的室温典型值
MAT = {
    "TC4": dict(lib="TC4 (Ti-6Al-4V) 固溶时效"),
    "GH4169": dict(lib="GH4169 (Inconel 718) 时效"),  # 网页零件给涡轮盘配的是 DD6 单晶，盘实际用变形/粉末高温合金
    "T800": dict(lib=None),
}


def rpm2rad(n):
    return n * 2 * math.pi / 60


def blade_pull(m, r_cg, rpm, n):
    """单片叶片离心力与全部叶片合力（N）"""
    f1 = m * rpm2rad(rpm) ** 2 * r_cg
    return f1, f1 * n


CASES = {
    "fan_disk": dict(part="P002_*", title="风扇轮盘 P002（TC4，3150 rpm）", rpm=3150, mat="TC4",
                     axis_y=0.0, blades=dict(part="P005_*", n=22, axis_y=-0.300), size_mm=14,
                     restraint="roller"),
    "fan_blade": dict(part="P005_*", title="风扇叶片 P005（T800 复材，3150 rpm）", rpm=3150, mat="T800",
                      axis_y=-0.300, blades=None, size_mm=7, restraint="dovetail", large_disp=True),
    "hpt_disk": dict(part="P070_*", title="HPT 第1级涡轮盘 P070（GH4169，12600 rpm）", rpm=12600, mat="GH4169",
                     axis_y=0.0, blades=dict(part="P071_*", n=32, axis_y=-0.264), size_mm=6,
                     restraint="roller"),
}


def T(obj, cls):
    if obj is None:
        return None
    if isinstance(obj, tuple):
        obj = obj[0]
    return getattr(CW, cls)(getattr(obj, "_oleobj_", obj))


def L(obj, *methods):
    """后期绑定（按名字调用）：部分接口的 dispid 与 tlb 不一致"""
    import win32com.client.dynamic as dyn
    if isinstance(obj, tuple):
        obj = obj[0]
    d = dyn.Dispatch(getattr(obj, "_oleobj_", obj))
    if methods:
        d._FlagAsMethod(*methods)
    return d


def ERR():
    return wc.VARIANT(pythoncom.VT_BYREF | pythoncom.VT_I4, 0)


def first(r):
    return r[0] if isinstance(r, tuple) else r


def disp_array(faces):
    return [f._oleobj_ for f in faces]  # 普通 list → VT_ARRAY|VT_VARIANT，tlb 接口只认这种


def open_part(sw, path):
    r = sw.OpenDoc6(path, 1, 1, "", 0, 0)
    return B.W(first(r), "IModelDoc2")


def close_path(sw, path):
    try:
        sw.CloseDoc(os.path.basename(path))
    except Exception:
        pass


def faces_info(doc, axis_y):
    """返回 [(face, kind, r_mid, area, normal or None)]，r 以发动机轴线 (y=axis_y, z=0) 为基准"""
    part = B.W(doc._oleobj_, "IPartDoc")
    body = B.W(part.GetBodies2(0, True)[0], "IBody2")
    out = []
    f = body.GetFirstFace()
    while f is not None:
        f = B.W(f, "IFace2")
        s = B.W(f.GetSurface(), "ISurface")
        u0, u1, v0, v1 = f.GetUVBounds()[:4]
        p = s.Evaluate((u0 + u1) / 2, (v0 + v1) / 2, 0, 0)
        r = math.hypot(p[1] - axis_y, p[2])
        kind, n = "other", None
        if s.IsPlane():
            kind, n = "plane", tuple(s.PlaneParams[:3])
        elif s.IsCylinder():
            cp = s.CylinderParams
            coax = abs(abs(cp[3]) - 1) < 1e-3 and math.hypot(cp[1] - axis_y, cp[2]) < 1e-3
            kind = "coax_cyl" if coax else "cyl"
            if coax:
                r = cp[6]
        out.append((f, kind, r, f.GetArea(), n))
        f = f.GetNextFace()
    return out


def blade_props(sw, pattern, axis_y):
    path = glob.glob(os.path.join(WEBPARTS, pattern))[0]
    d = open_part(sw, path)
    mp = d.Extension.CreateMassProperty()
    m, c = mp.Mass, mp.CenterOfMass
    close_path(sw, path)
    return m, math.hypot(c[1] - axis_y, c[2])


def save_view(doc, png):
    doc.ShowNamedView2("*Isometric", 7)
    doc.ViewZoomtofit2()
    doc.GraphicsRedraw2()
    if os.path.exists(png):
        os.remove(png)
    doc.SaveAs3(png, 0, 1)


def run_case(sw, cw, key):
    cfg = CASES[key]
    src = glob.glob(os.path.join(WEBPARTS, cfg["part"]))[0]
    dst = os.path.join(HERE, f"{key}.SLDPRT")
    close_path(sw, dst)
    shutil.copyfile(src, dst)
    log = {"case": key, "title": cfg["title"], "rpm": cfg["rpm"]}

    pull_total = 0.0
    if cfg["blades"]:
        bp = cfg["blades"]
        mb, rcg = blade_props(sw, bp["part"], bp["axis_y"])
        f1, pull_total = blade_pull(mb, rcg, cfg["rpm"], bp["n"])
        log.update(blade_mass_kg=round(mb, 4), blade_rcg_m=round(rcg, 4), blades=bp["n"],
                   pull_per_blade_kN=round(f1 / 1e3, 1), pull_total_MN=round(pull_total / 1e6, 3))

    doc = open_part(sw, dst)
    mp = doc.Extension.CreateMassProperty()
    log["part_mass_kg"] = round(mp.Mass, 3)
    finfo = faces_info(doc, cfg["axis_y"])

    cwd = T(cw.ActiveDoc, "ICWModelDoc")
    sm = T(cwd.StudyManager, "ICWStudyManager")
    st = T(sm.CreateNewStudy3(f"离心_{key}", 0, 0, 0), "ICWStudy")
    if st is None:
        raise RuntimeError("CreateNewStudy3 failed")
    opt = L(st.StaticStudyOptions)
    opt.SolverType = 2  # FFEPlus
    if cfg.get("large_disp"):
        opt.LargeDisplacement2 = True  # 几何非线性：计入离心"拉直"效应（应力刚化）
        log["large_disp"] = True

    # 材料
    solid = T(st.SolidManager, "ICWSolidManager")
    comp = T(solid.GetComponentAt(0, 0), "ICWSolidComponent")
    sb = T(comp.GetSolidBodyAt(0, 0), "ICWSolidBody")
    if MAT[cfg["mat"]]["lib"]:
        rc = sb.SetLibraryMaterial(MATLIB, MAT[cfg["mat"]]["lib"])
        log["material_set"] = rc
    mname = MAT[cfg["mat"]]["lib"] or B.W(doc._oleobj_, "IPartDoc").GetMaterialPropertyName2("", "")[0]
    row = next(m for m in ML.MATS if m[0] == mname)
    log.update(material=mname, yield_MPa=round(row[10] / 1e6), uts_MPa=round(row[9] / 1e6))

    lr = T(st.LoadsAndRestraintsManager, "ICWLoadsAndRestraintsManager")
    lrd = L(lr, "AddRestraint", "AddPressure")

    # 离心力：参考实体 = 与发动机轴同轴的圆柱面
    coax = [fi for fi in finfo if fi[1] == "coax_cyl"]
    ref = max(coax, key=lambda x: x[3])[0]
    cf = L(lr.AddCentrifugalForce(ref._oleobj_, 0), "CFForceBeginEdit", "CFForceEndEdit")
    cf.CFForceBeginEdit()
    cf.Unit = 0  # rad/s（设成 rpm 单位时 API 不生效，数值仍按 rad/s 处理，故直接换算）
    cf.AngularVelocity = rpm2rad(cfg["rpm"])
    log["omega_rad_s"] = round(rpm2rad(cfg["rpm"]), 2)
    log["cf_end"] = cf.CFForceEndEdit()

    # 约束
    if cfg["restraint"] == "roller":
        axial = [fi for fi in finfo if fi[1] == "plane" and abs(abs(fi[4][0]) - 1) < 1e-3]
        face = max(axial, key=lambda x: x[3])
        rs = lr.AddRestraint(3, disp_array([face[0]]), None, 0)
        # 内孔"圆柱面"约束：只锁周向（径向自由膨胀、轴向自由），消除绕轴转动与面内平移两类刚体位移
        bore = min(coax, key=lambda x: x[2])
        rb = L(lr.AddRestraint(7, disp_array([bore[0]]), None, 0),
               "RestraintBeginEdit", "RestraintEndEdit", "SetTranslationComponentsValues")
        rb.RestraintBeginEdit()
        rb.SetTranslationComponentsValues(0, 1, 0, 0.0, 0.0, 0.0)
        log["bore_end"] = rb.RestraintEndEdit()
        log["restraint"] = (f"前端面滑杆约束 (A={face[3] * 1e4:.0f} cm²) + 内孔 r={bore[2] * 1e3:.0f} mm 仅锁周向")
    elif cfg["restraint"] == "dovetail":
        # 燕尾榫两侧工作面：平面、法向不沿轴向、法向朝外上方（n_y > 0.3），位于缘板以下
        flanks = [fi for fi in finfo if fi[1] == "plane" and abs(fi[4][0]) < 1e-3 and 0.3 < fi[4][1] < 0.95
                  and fi[2] < 0.300]
        rs = lr.AddRestraint(0, disp_array([fi[0] for fi in flanks]), None, 0)
        log["restraint"] = (f"榫头燕尾工作面固定 ×{len(flanks)} (A={sum(fi[3] for fi in flanks) * 1e4:.0f} cm²)")
    else:
        # 叶身根部截面固定：叶身底面（y=0 平面，悬空部分）+ 缘板顶面（r=300.8 mm 同轴圆柱面）。
        # 网页几何里叶身根部弦向跨度约 196 mm（周向），缘板/榫头只有 74 mm 宽，榫头只托住叶身中间一小块，
        # 若固定榫头工作面，叶身会绕那一小块"铰接"转动（线性分析叶尖位移 0.7 m，无意义）。
        root = [fi for fi in finfo if fi[1] == "plane" and fi[4][1] < -0.999
                and abs(B.W(fi[0].GetSurface(), "ISurface").PlaneParams[4]) < 2e-4]
        plat = max((fi for fi in finfo if fi[1] == "coax_cyl"), key=lambda x: x[2])
        rs = lr.AddRestraint(0, disp_array([fi[0] for fi in root] + [plat[0]]), None, 0)
        log["restraint"] = (f"叶身根部截面固定：叶身底面 ×{len(root)} (A={sum(fi[3] for fi in root) * 1e4:.0f} cm²)"
                            f" + 缘板顶面 r={plat[2] * 1e3:.1f} mm")
    log["restraint_ok"] = first(rs) is not None

    # 叶片拉力 → 轮缘外表面均布拉力
    if pull_total > 0:
        cand = [fi for fi in finfo if fi[1] != "plane" and fi[3] > 0.01]
        rmax = max(fi[2] for fi in cand)
        rim = [fi for fi in cand if fi[2] > rmax - 0.006]
        a_rim = sum(fi[3] for fi in rim)
        p = pull_total / a_rim
        pr = L(lr.AddPressure(0, disp_array([fi[0] for fi in rim]), None, 0), "PressureBeginEdit", "PressureEndEdit")
        pr.PressureBeginEdit()
        pr.Unit = 0
        pr.Value = p
        pr.ReverseDirection2 = True  # 向外拉
        log["pressure_end"] = pr.PressureEndEdit()
        log.update(rim_r_m=round(rmax, 4), rim_area_cm2=round(a_rim * 1e4, 1), rim_pull_MPa=round(p / 1e6, 2))

    # 网格：二阶四面体，混合曲率（BCB）网格器——标准网格器在叶片 B 样条曲面上会失败（rc=8）
    mesh = L(st.Mesh)
    mesh.Quality = 1
    mesh.MesherType = 2
    mesh.MaxElementSize = cfg["size_mm"]
    mesh.MinElementSize = cfg["size_mm"] / 4
    t0 = time.time()
    rc = st.CreateMesh(0, cfg["size_mm"], cfg["size_mm"] * 0.05)
    mesh = L(st.Mesh)
    log.update(mesh_rc=rc, nodes=mesh.NodeCount, elements=mesh.ElementCount, mesh_s=round(time.time() - t0, 1))

    t0 = time.time()
    log["run_rc"] = st.RunAnalysis()
    log["solve_s"] = round(time.time() - t0, 1)

    res = T(st.Results, "ICWResults")
    if res is None:
        log["error"] = "no results"
        return log
    s = res.GetMinMaxStress(9, 0, 1, None, 3, 0)
    s = s[0] if isinstance(s, tuple) and isinstance(s[0], (tuple, list)) else s
    d = res.GetMinMaxDisplacement(3, 1, None, 0, 0)
    d = d[0] if isinstance(d, tuple) and isinstance(d[0], (tuple, list)) else d
    log["vm_max_MPa"] = round(s[3], 1)
    log["vm_max_node"] = int(s[2])
    log["ures_max_mm"] = round(d[3], 3)
    if log.get("yield_MPa"):
        log["fos_yield"] = round(log["yield_MPa"] / s[3], 2)
        log["fos_uts"] = round(log["uts_MPa"] / s[3], 2)
    # 最大应力位置（半径）
    try:
        x, y, z = [first(v) for v in mesh.GetNodeLocation(int(s[2]), 0, 0, 0)[1:4]] \
            if isinstance(mesh.GetNodeLocation(int(s[2]), 0, 0, 0), tuple) else (0, 0, 0)
        log["vm_max_r_m"] = round(math.hypot(y - cfg["axis_y"], z), 4)
    except Exception:  # noqa: BLE001
        pass

    try:
        rd = L(st.Results, "GetPlotNames", "ActivatePlot", "GetPlotCount")
        names = list(rd.GetPlotNames() or [])
    except Exception as e:  # noqa: BLE001
        names = []
        log["plot_err"] = repr(e)[:120]
    log["plots"] = ";".join(names)
    for nm in names:
        tag = "vonMises" if nm.lower().startswith(("stress", "应力")) else               "disp" if nm.lower().startswith(("displacement", "位移")) else None
        if tag:
            try:
                rd.ActivatePlot(nm)
                save_view(doc, os.path.join(FIG, f"{key}_{tag}.png"))
            except Exception as e:  # noqa: BLE001
                log[f"img_err_{tag}"] = repr(e)[:120]
    doc.Save3(1, 0, 0)
    return log


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    keys = sys.argv[1:] or list(CASES)
    sw = B.connect()
    raw = None
    for _ in range(10):
        raw = sw.GetAddInObject("SldWorks.Simulation")
        if raw is not None:
            break
        print("LoadAddIn:", sw.LoadAddIn(r"C:\SW2025\SW\SOLIDWORKS\Simulation\cosworks.dll"))
        time.sleep(2)
    import win32com.client.dynamic as dyn
    cw = T(dyn.Dispatch(raw._oleobj_).CosmosWorks, "ICosmosWorks")  # 插件对象的 dispid 与 tlb 不一致，按名字取
    print("Simulation add-in:", cw)
    rows = []
    for k in keys:
        print(f"=== {k}", flush=True)
        try:
            log = run_case(sw, cw, k)
        except Exception as e:  # noqa: BLE001
            import traceback
            traceback.print_exc()
            log = {"case": k, "error": repr(e)}
        for a, b in log.items():
            print(f"  {a}: {b}", flush=True)
        rows.append(log)
    out = os.path.join(RES, "sw_stress_summary.csv")
    old = {}
    if os.path.exists(out):
        with open(out, encoding="utf-8-sig") as fh:
            old = {r["case"]: r for r in csv.DictReader(fh)}
    for r in rows:
        old[r["case"]] = r
    cols = []
    for r in old.values():
        cols += [c for c in r if c not in cols]
    with open(out, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for r in old.values():
            w.writerow(r)
    print("wrote", out)


if __name__ == "__main__":
    main()
