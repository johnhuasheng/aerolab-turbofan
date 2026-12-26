"""把已建好 Flow Simulation 项目的尾喷管实体就地改成新喷口尺寸（喷口按循环重新定尺寸之后）。

不重新建零件：直接移动回转草图"尾喷管子午线回转"里的点（旧子午线点 → 新子午线点，点数、顺序、拓扑都不变，
只有半径变化），这样 Flow Simulation 项目里引用的两个进口面（边界条件、目标）仍然有效，不用重新走向导。

用法：python resize_flow_geometry.py <旧 web_parts.json>
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_flow_geometry as G  # noqa: E402

B = G.B
NAME = "CFX1000_Exhaust_FlowSim.SLDPRT"


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    old = G.meridian(sys.argv[1])
    new = G.meridian()
    assert len(old) == len(new), (len(old), len(new))
    moves = {o: n for o, n in zip(old, new) if o != n}
    print(f"{len(moves)} 个子午线点要移动")

    sw = B.connect()
    if sw.ActivateDoc(NAME) is None:
        sw.OpenDoc6(os.path.join(HERE, NAME), 1, 0, "", 0, 0)
        sw.ActivateDoc(NAME)
    doc = B.W(sw.ActiveDoc, "IModelDoc2")
    part = B.W(sw.ActiveDoc, "IPartDoc")
    feat = B.W(part.FeatureByName("尾喷管子午线回转"), "IFeature")
    skf = B.W(feat.GetFirstSubFeature(), "IFeature")
    sk = B.W(skf.GetSpecificFeature2(), "ISketch")

    doc.ClearSelection2(True)
    skf.Select2(False, 0)
    doc.EditSketch()
    sk = B.W(skf.GetSpecificFeature2(), "ISketch")
    pts = [B.W(p, "ISketchPoint") for p in (sk.GetSketchPoints2() or [])]
    print(f"草图点 {len(pts)} 个")
    done = set()
    # 匹配容差 0.5 mm：原零件尾缘内角写的是 0.821（子午线精确值 0.82071）
    # 先移动半径变大的点，从最外侧开始，避免中间状态线段交叉过多（草图求解器本身不在意，只是稳妥）
    for p in sorted(pts, key=lambda q: -q.Y):
        key = (round(p.X, 5), round(p.Y, 5))
        hit = next((o for o in moves if abs(o[0] - p.X) < 5e-4 and abs(o[1] - p.Y) < 5e-4), None)
        if hit is None:
            continue
        nx, ny = moves[hit]
        ok = p.SetCoords(nx, ny, 0.0)
        done.add(hit)
        if not ok or abs(p.Y - ny) > 1e-6:
            print("  移动失败", key, "->", (nx, ny), "实际", (round(p.X, 5), round(p.Y, 5)))
    doc.SketchManager.InsertSketch(True)
    missing = [o for o in moves if o not in done]
    print(f"已移动 {len(done)} 个，没找到 {len(missing)} 个: {missing[:5]}")
    doc.ForceRebuild3(False)

    # 核对：重新读草图点，和新子午线逐点比较
    sk = B.W(skf.GetSpecificFeature2(), "ISketch")
    got = {(round(B.W(p, "ISketchPoint").X, 5), round(B.W(p, "ISketchPoint").Y, 5)) for p in sk.GetSketchPoints2()}
    err = max(min(math.hypot(a[0] - b[0], a[1] - b[1]) for b in got) for a in new)
    print(f"新子午线点到草图点的最大距离 {err * 1000:.3f} mm")
    body = B.W(part.GetBodies2(0, False)[0], "IBody2")
    print("实体面数", body.GetFaceCount())
    e = doc.Save3(1, 0, 0)
    print("saved", e)


if __name__ == "__main__":
    main()
