"""
AEROLAB CF-X1000 · presentation deliverables built on top of the SolidWorks web-part library
(run after build_sw_web_parts.py):

  1. CFX1000_Kinematic_Assembly.SLDASM
       static structure (fixed) + N1 low-pressure rotor + N2 high-pressure rotor sub-assemblies.
       Each rotor is mated coincident origin + coincident right plane to the assembly, which leaves exactly
       one degree of freedom: rotation about the engine axis. Drag a rotor in SolidWorks, or add a rotary
       motor in a Motion Study, to spin the spools independently (N1 / N2, opposite rotation is possible).
  2. Exploded view "CFX1000_模块爆炸" in CFX1000_Web_Full_Assembly.SLDASM (10 modules along the axis,
     casing lifted, dressing lowered) + exploded render PNG.
  3. A0 general-arrangement drawing CFX1000_GA_Drawing.SLDDRW (+ PDF): exploded isometric, side view,
     top-level BOM with balloons, mass / material note.
  4. Mass budget SW_Native/CFX1000_Mass_Budget.csv from per-part masses x instance counts.

Usage: python build_presentation.py [kin] [explode] [drawing] [mass]   (default: all)
"""
import csv
import json
import math
import os
import sys
import time
from collections import defaultdict

import numpy as np
import pythoncom
import win32com.client as wc

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_sw_native as B  # noqa: E402
import build_sw_web_parts as WP  # noqa: E402
from build_sw_native import W  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "SW_Native")
KIN_ASM = os.path.join(OUT, "CFX1000_Kinematic_Assembly.SLDASM")
DRW = os.path.join(OUT, "CFX1000_GA_Drawing.SLDDRW")
EXPLODE_NAME = "CFX1000_模块爆炸"
BOM_TPL = r"C:\SW2025\SW\SOLIDWORKS\lang\chinese-simplified\bom-standard.sldbomtbt"
PLANE_RIGHT, ORIGIN = "右视基准面", "原点"

# module explode plan: group -> (distance m, direction index 0=X 1=Y 2=Z, reverse)
EXPLODE = {
    "fan": (2.4, 0, True), "lpc": (1.5, 0, True), "hpc": (0.6, 0, True), "comb": (0.15, 0, False),
    "hpt": (0.9, 0, False), "lpt": (1.8, 0, False), "noz": (3.0, 0, False), "shaft": (0.0, 0, False),
    "case": (2.6, 1, False), "pipe": (2.2, 1, True),
}


def log(*a):
    print(*a, flush=True)


def load():
    return WP.load_data()  # mechanical parts only (pipes, harnesses and open-cowl struts left out)


def sel_data(sm, mark):
    sd = W(sm.CreateSelectData(), "ISelectData")
    sd.Mark = mark
    return sd


# ------------------------------------------------------------------ 1. kinematic assembly
def build_sub(sw, data, parts, path):
    paths, xf, cut = [], [], []
    for p in parts:
        pp = WP.part_path(data["geos"][p["geo"]])
        if os.path.exists(pp):
            paths.append(pp)
            xf.append(WP.sw_xform(WP.quat_R(p["quat"]), np.array(p["pos"]) * WP.U))
            cut.append(p["cutaway"])
    WP.close_doc_path(sw, path)
    doc, asm = WP.new_asm(sw)
    comps = WP.add_batch(asm, paths, xf)
    WP.fix_all(doc, asm, comps)
    for c, isc in zip(comps, cut):
        if isc:
            c.Visible = 0
    doc.EditRebuild3()
    err = doc.SaveAs3(path, 0, 1)
    sw.CloseDoc(doc.GetTitle())
    log(f"  {os.path.basename(path)}: {len(comps)} parts, save err {err}")
    return path


def mate_coincident(doc, asm, sel_a, sel_b):
    ext = W(doc.Extension, "IModelDocExtension")
    doc.ClearSelection2(True)
    ok1 = ext.SelectByID2(sel_a[0], sel_a[1], 0, 0, 0, False, 1, None, 0)
    ok2 = ext.SelectByID2(sel_b[0], sel_b[1], 0, 0, 0, True, 1, None, 0)
    if not (ok1 and ok2):
        raise RuntimeError(f"select failed {sel_a[0]}={ok1} {sel_b[0]}={ok2}")
    r = asm.AddMate5(0, 0, False, 0, 0, 0, 0, 0, 0, 0, 0, False, False, 0)
    m = r[0] if isinstance(r, tuple) else r
    doc.ClearSelection2(True)
    if m is None:
        raise RuntimeError("mate failed " + sel_a[0])
    return m


def build_kinematic(sw, data):
    log("== kinematic assembly")
    n1 = [p for p in data["parts"] if p.get("spin") == "n1"]
    n2 = [p for p in data["parts"] if p.get("spin") == "n2"]
    st = [p for p in data["parts"] if not p.get("spin")]
    subs = [build_sub(sw, data, st, os.path.join(WP.PART_DIR, "KIN_Static_Structure.SLDASM")),
            build_sub(sw, data, n1, os.path.join(WP.PART_DIR, "KIN_N1_LP_Rotor.SLDASM")),
            build_sub(sw, data, n2, os.path.join(WP.PART_DIR, "KIN_N2_HP_Rotor.SLDASM"))]
    WP.close_doc_path(sw, KIN_ASM)
    doc, asm = WP.new_asm(sw)
    for sp in subs:
        sw.OpenDoc6(sp, 2, 1, "", 0, 0)
    sw.ActivateDoc3(doc.GetTitle(), False, 0, 0)
    I = WP.sw_xform(np.eye(3), (0, 0, 0))
    comps = WP.add_batch(asm, subs, [I] * 3)
    WP.fix_all(doc, asm, comps[:1])
    err = doc.SaveAs3(KIN_ASM, 0, 1)
    top = os.path.splitext(os.path.basename(KIN_ASM))[0]
    for c in comps[1:]:
        cn = c.Name2
        mate_coincident(doc, asm, (f"{PLANE_RIGHT}@{cn}@{top}", "PLANE"), (PLANE_RIGHT, "PLANE"))
        mate_coincident(doc, asm, (f"Point1@{ORIGIN}@{cn}@{top}", "EXTSKETCHPOINT"), (f"Point1@{ORIGIN}", "EXTSKETCHPOINT"))
        log(f"  mated {cn}: free rotation about engine axis")
    # prove the remaining DOF: turn N1 by 30 deg and N2 by -45 deg; mates must stay satisfied
    for c, ang in zip(comps[1:], (math.radians(30), math.radians(-45))):
        mu = W(sw.GetMathUtility(), "IMathUtility")
        ca, sa = math.cos(ang), math.sin(ang)
        R = np.array([[1, 0, 0], [0, ca, -sa], [0, sa, ca]])
        c.Transform2 = W(mu.CreateTransform(B.R8(WP.sw_xform(R, (0, 0, 0)))), "IMathTransform")
    doc.EditRebuild3()
    bad = []
    f = doc.FirstFeature()
    while f is not None:
        ft = W(f, "IFeature")
        if ft.GetTypeName2() == "MateGroup":
            sub = ft.GetFirstSubFeature()
            while sub is not None:
                st_ = W(sub, "IFeature")
                if st_.GetErrorCode2()[0] if isinstance(st_.GetErrorCode2(), tuple) else st_.GetErrorCode2():
                    bad.append(st_.Name)
                sub = st_.GetNextSubFeature()
        f = ft.GetNextFeature()
    log(f"  mate errors after turning rotors: {bad or 'none'}")
    for c in comps[1:]:  # back to 0 deg so the hidden cutaway sector lines up with the stator
        c.Transform2 = W(mu.CreateTransform(B.R8(WP.sw_xform(np.eye(3), (0, 0, 0)))), "IMathTransform")
    doc.EditRebuild3()
    B.hero_view(doc)
    err = doc.SaveAs3(KIN_ASM, 0, 1)
    log(f"  saved kinematic assembly err {err}")
    sw.CloseDoc(doc.GetTitle())
    for sp in subs:
        WP.close_doc_path(sw, sp)


# ------------------------------------------------------------------ 2. exploded view
def open_top(sw):
    r = sw.OpenDoc6(WP.TOP_ASM, 2, 1, "", 0, 0)
    doc = W(r[0] if isinstance(r, tuple) else r, "IModelDoc2")
    asm = W(doc, "IAssemblyDoc")
    try:  # a freshly opened assembly may load lightweight; balloons / BOM need resolved components
        asm.ResolveAllLightWeightComponents(False)
    except Exception:  # noqa: BLE001
        pass
    return doc, asm


def module_comps(asm):
    out = {}
    for c in asm.GetComponents(True) or []:
        c = W(c, "IComponent2")
        out[c.Name2] = c
    return out


def save_png(doc, path, w=2400, h=1350):
    bmp = path[:-4] + ".bmp"
    if doc.SaveBMP(bmp, w, h):
        from PIL import Image
        Image.open(bmp).save(path)
        os.remove(bmp)
    else:
        doc.SaveAs3(path, 0, 1)


def build_explode(sw, data):
    log("== exploded view")
    doc, asm = open_top(sw)
    code_by_group = {g["id"]: g["code"] for g in data["groups"]}
    comps = module_comps(asm)
    cfg = W(doc.GetActiveConfiguration(), "IConfiguration")
    if not list(asm.GetExplodedViewNames() or []):
        asm.CreateExplodedView()
    # Clear every existing step, also in a freshly created view: on a newly built assembly SolidWorks 2025
    # adds a default chain step ("链1") holding all ~1,700 parts, which strings them out along a line.
    for k in reversed(range(cfg.GetNumberOfExplodeSteps())):
        stp = cfg.GetExplodeStep(k)
        if stp is not None:
            cfg.DeleteExplodeStep(W(stp, "IExplodeStep").Name)
    left = cfg.GetNumberOfExplodeSteps()
    if left:
        log(f"  warning: {left} explode steps could not be deleted")
    sm = W(doc.SelectionManager, "ISelectionMgr")
    ext = W(doc.Extension, "IModelDocExtension")
    plane_for_dir = {0: "右视基准面", 1: "上视基准面", 2: "前视基准面"}  # plane normal = X / Y / Z
    steps = 0
    for gid, (dist, idx, rev) in EXPLODE.items():
        if dist <= 0:
            continue
        code = code_by_group[gid]
        cs = [c for n, c in comps.items() if n.startswith(code)]
        if not cs:
            log("  no component for", code)
            continue
        doc.ClearSelection2(True)
        for c in cs:
            c.Select4(True, sel_data(sm, 1), False)
        ext.SelectByID2(plane_for_dir[idx], "PLANE", 0, 0, 0, True, 2, None, 0)
        st = cfg.AddExplodeStep(dist, rev, True, False)  # rigid sub-assembly: the module moves as one block
        steps += st is not None
        log(f"  {code} -> {'XYZ'[idx]}{'-' if rev else '+'}{dist} m : {'ok' if st is not None else 'FAILED'}")
    doc.ClearSelection2(True)
    names = list(asm.GetExplodedViewNames() or [])
    log("  exploded views:", names)
    if names:
        asm.ShowExploded2(True, names[-1])
        B.hero_view(doc)
        doc.ViewZoomtofit2()
        save_png(doc, os.path.join(OUT, "CFX1000_Exploded_Modules.png"))
        asm.ShowExploded2(False, names[-1])
    B.hero_view(doc)
    err = doc.SaveAs3(WP.TOP_ASM, 0, 1)
    log(f"  {steps} explode steps, saved err {err}")
    sw.CloseDoc(doc.GetTitle())
    return names[-1] if names else None


# ------------------------------------------------------------------ 4. mass budget
SPLIT = {}


def mass_budget(data):
    mp = os.path.join(OUT, "part_masses.json")
    masses = json.load(open(mp, encoding="utf-8"))
    count = defaultdict(int)
    for p in data["parts"]:
        count[p["geo"]] += 1
    gname = {g["id"]: (g["code"], g["name"]) for g in data["groups"]}
    rows, by_group, by_mat = [], defaultdict(float), defaultdict(float)
    for gid_s, m in masses.items():
        gid = int(gid_s)
        n = count[gid]
        if n == 0:  # part excluded from the assemblies (pipes / harnesses / open-cowl struts)
            continue
        tot = (m["mass_kg"] or 0) * n
        rows.append([gid, m["name"], gname[m["group"]][0], m["material"], n, round(m["mass_kg"], 3), round(tot, 2)])
        by_group[m["group"]] += tot
        by_mat[m["material"]] += tot
    rows.sort(key=lambda r: (r[2], r[0]))
    path = os.path.join(OUT, "CFX1000_Mass_Budget.csv")
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["零件号", "零件名称", "模块", "材料", "数量", "单件质量 kg", "小计 kg"])
        w.writerows(rows)
        w.writerow([])
        w.writerow(["模块汇总"])
        for g, v in sorted(by_group.items(), key=lambda kv: gname[kv[0]][0]):
            w.writerow([gname[g][0], gname[g][1], "", "", "", "", round(v, 1)])
        w.writerow([])
        w.writerow(["材料汇总"])
        for k, v in sorted(by_mat.items(), key=lambda kv: -kv[1]):
            w.writerow(["", k, "", "", "", "", round(v, 1)])
        w.writerow([])
        w.writerow(["整机合计", "", "", "", sum(count[int(k)] for k in masses), "", round(sum(by_group.values()), 1)])
        total_all = sum(by_group.values())
        part_tot = {int(k): (m["mass_kg"] or 0) * count[int(k)] for k, m in masses.items()}
        SPLIT["pylon"] = part_tot.get(210, 0.0)                                   # wing pylon = aircraft
        SPLIT["nacelle"] = sum(v for k, v in part_tot.items() if 143 <= k <= 179)  # nacelle + reverser
        SPLIT["engine"] = total_all - SPLIT["pylon"] - SPLIT["nacelle"]
        w.writerow(["  其中：翼吊挂架（属飞机结构）", "", "", "", "", "", round(SPLIT["pylon"], 1)])
        w.writerow(["  其中：短舱与反推力装置", "", "", "", "", "", round(SPLIT["nacelle"], 1)])
        w.writerow(["  发动机本体（不含短舱、挂架）", "", "", "", "", "", round(SPLIT["engine"], 1)])
    total = sum(by_group.values())
    log(f"== mass budget: total {total:.0f} kg -> {path}")
    for g, v in sorted(by_group.items(), key=lambda kv: -kv[1]):
        log(f"  {gname[g][0]} {g:<6} {v:8.1f} kg")
    for k, v in sorted(by_mat.items(), key=lambda kv: -kv[1])[:8]:
        log(f"  {k:<28} {v:8.1f} kg")
    return total, by_group, by_mat


# ------------------------------------------------------------------ 3. GA drawing
def build_drawing(sw, data, explode_name, total_mass):
    log("== GA drawing")
    WP.close_doc_path(sw, DRW)
    tpl = sw.GetUserPreferenceStringValue(10)
    dd = W(sw.NewDocument(tpl, 11, 1.189, 0.841), "IModelDoc2")
    drw = W(dd, "IDrawingDoc")
    sheet = W(drw.GetCurrentSheet(), "ISheet")
    sheet.SetScale(1, 12, False, False)
    ext_d = W(dd.Extension, "IModelDocExtension")
    ext_d.SetUserPreferenceToggle(198, 0, True)  # swViewDisplayHideAllTypes: no origins / axes / planes / sketches
    for t in (4, 6, 7, 13, 196):                 # axes, origins, temporary axes, coordinate systems, sketches
        ext_d.SetUserPreferenceToggle(t, 0, False)
    # top assembly must be open for model views; its custom properties fill the GB title block ($PRPSHEET)
    doc_top, asm_top = open_top(sw)
    cpm = W(W(doc_top.Extension, "IModelDocExtension").CustomPropertyManager(""), "ICustomPropertyManager")
    for k, val in (("名称", "CF-X1000 涡扇发动机总装图"), ("代号", "AL-CFX1000-000"),
                   ("材料", "见明细栏"), ("质量", f"{total_mass / 1000:.1f} t"), ("版本", "A"),
                   ("第X张", "1"), ("共X张", "1"), ("阶段标记S", "S")):
        cpm.Add3(k, 30, val, 2)
    doc_top.EditRebuild3()
    sw.ActivateDoc3(dd.GetTitle(), False, 0, 0)
    views = {}
    for key, names, x, y in (("iso", ("*等轴测", "*Isometric"), 0.42, 0.50), ("side", ("*前视", "*Front"), 0.42, 0.17)):
        v = None
        for nm in names:
            v = drw.CreateDrawViewFromModelView3(WP.TOP_ASM, nm, x, y, 0)
            if v is not None:
                break
        views[key] = W(v, "IView") if v is not None else None
        log(f"  view {key}: {'ok' if v is not None else 'FAILED'}")
    if views.get("iso") is not None and explode_name:
        try:
            views["iso"].ShowExploded(True)
        except Exception as e:  # noqa: BLE001
            log("  explode in view failed", e)
    for v in views.values():
        if v is not None:
            v.UseSheetScale = 0
            v.ScaleDecimal = 1 / 15.0
            try:
                v.SetDisplayMode3(False, 3, False, True)  # shaded with edges
            except Exception:  # noqa: BLE001
                pass
    sheet.SetScale(1, 15, False, False)  # first view insertion auto-scales the sheet; match the 1:15 views
    bom = None
    if views.get("iso") is not None:
        try:
            cfg_name = W(doc_top.GetActiveConfiguration(), "IConfiguration").Name
            bom = views["iso"].InsertBomTable4(False, 1.180, 0.831, 2, 2, cfg_name, BOM_TPL, False, 0, False)
            if bom is not None:
                ta = W(bom, "ITableAnnotation")
                log(f"  BOM rows: {ta.RowCount - 1} (config {cfg_name})")
            log(f"  BOM: {'ok' if bom is not None else 'FAILED'}")
        except Exception as e:  # noqa: BLE001
            log("  BOM error", e)
        try:
            dd.ClearSelection2(True)
            W(dd.Extension, "IModelDocExtension").SelectByID2(views["iso"].GetName2(), "DRAWINGVIEW", 0, 0, 0, False, 0, None, 0)
            opt = W(drw.CreateAutoBalloonOptions(), "IAutoBalloonOptions")
            opt.Layout = 2          # circle
            opt.ReverseDirection = False
            opt.IgnoreMultiple = True
            opt.Style = 1           # circular
            opt.Size = 2
            opt.UpperTextContent = 1  # item number
            res = drw.AutoBalloon5(opt)
            log(f"  balloons: {len(res) if res else 0}")
            moved = 0
            for b in (res or []):
                try:
                    ann = W(W(b, "INote").GetAnnotation(), "IAnnotation")
                    px, py, pz = ann.GetPosition()
                    nx, ny = min(max(px, 0.07), 0.92), min(max(py, 0.07), 0.80)
                    if (nx, ny) != (px, py):
                        ann.SetPosition2(nx, ny, pz)
                        moved += 1
                except Exception as e:  # noqa: BLE001
                    log("  balloon move error", e)
            log(f"  balloons moved inside sheet: {moved}")
        except Exception as e:  # noqa: BLE001
            log("  balloon error", e)
    note = ("技术说明:\n"
            f"1. 本图为 AEROLAB CF-X1000 高涵道比涡扇发动机总装布置图（GA），模型 {len(data['parts']):,} 个零件实例 / "
            f"{len({p['geo'] for p in data['parts']})} 种零件（仅机械结构，不含管路与线束）。\n"
            "2. 等轴测视图为模块爆炸状态（10 个模块沿发动机轴线分解，机匣上移、外部管路下移）。\n"
            f"3. 按模型几何与材料密度计算全机约 {total_mass:,.0f} kg，其中翼吊挂架 {SPLIT.get('pylon', 0):,.0f} kg、"
            f"短舱与反推力装置 {SPLIT.get('nacelle', 0):,.0f} kg，发动机本体约 {SPLIT.get('engine', 0):,.0f} kg。\n"
            "   短舱、机匣、传动轴、尾锥、整流锥已按真实薄壁结构抽壳；转子盘与叶片沿用网页几何，\n"
            "   故本体仍略高于同级（风扇直径约 2.2 m）真实发动机的 3~4.5 t。\n"
            "4. 主要材料：TC4 钛合金、GH4169、DD6 单晶、GH3536、GH3625、T800/环氧复合材料、7075-T6、ZL114A 铸铝、"
            "40CrNiMoA、M50 轴承钢。\n"
            "5. 原生模型：SW_Native/CFX1000_Web_Full_Assembly.SLDASM；运动版：CFX1000_Kinematic_Assembly.SLDASM。")
    try:
        n = dd.InsertNote(note)
        if n is not None:
            ann = W(W(n, "INote").GetAnnotation(), "IAnnotation")
            ann.SetPosition2(0.66, 0.58, 0)
            try:
                tf = W(ann.GetTextFormat(0), "ITextFormat")
                tf.CharHeight = 0.007
                ann.SetTextFormat(0, False, tf)
            except Exception as e:  # noqa: BLE001
                log("  note font error", e)
    except Exception as e:  # noqa: BLE001
        log("  note error", e)
    dd.EditRebuild3()
    err = dd.SaveAs3(DRW, 0, 1)
    pdf = DRW[:-7] + ".pdf"
    err2 = dd.SaveAs3(pdf, 0, 1)
    log(f"  drawing saved err {err}, pdf err {err2}")
    try:
        import fitz
        fitz.open(pdf)[0].get_pixmap(dpi=60).save(os.path.join(OUT, "CFX1000_GA_Drawing.png"))
    except Exception as e:  # noqa: BLE001
        log("  png preview error", e)
    sw.CloseDoc(dd.GetTitle())
    doc_top.SaveAs3(WP.TOP_ASM, 0, 1)  # keep the title-block properties
    sw.CloseDoc(doc_top.GetTitle())


def main():
    what = set(sys.argv[1:]) or {"kin", "explode", "drawing", "mass"}
    data = load()
    sw = B.connect()
    WP.close_generated_docs(sw)  # free sub-assemblies held by an open top assembly / drawing
    t0 = time.time()
    total = None
    if "mass" in what or "drawing" in what:
        total, _, _ = mass_budget(data)
    if "kin" in what:
        build_kinematic(sw, data)
    name = None
    if "explode" in what:
        name = build_explode(sw, data)
    if "drawing" in what:
        build_drawing(sw, data, name or EXPLODE_NAME, total or 0)
    log(f"done {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
