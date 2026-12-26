"""SolidWorks Flow Simulation 用尾喷管几何：由网页零件的子午线轮廓（与 CAD 1:1）回转成一个实体。

实体 = 外涵反推滑罩（外表面 + 内壁）+ 核心机罩外表面 + 核心收敛喷管 + 中心排气尾锥，前端加椭圆整流头。
两个"进口面"是实体上的环形端面，Flow Simulation 里直接在这两个面上加总压/总温边界条件：
  外涵进口面  x = 1.90 m，核心机罩外壁 ↔ 滑罩内壁
  内涵进口面  x = 3.00 m，尾锥 ↔ 核心喷管内壁（低压涡轮出口截面之后）
坐标：发动机轴 = X 轴，单位 m，与 CAD 总装一致。
"""
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "cad_solidworks"))
import build_sw_native as B  # noqa: E402

DATA = os.path.join(ROOT, "cad_solidworks", "SW_Native", "web_parts.json")
X_BYP, X_CORE, X_NOSE = 1.90, 3.00, 1.10


def profiles(data=DATA):
    d = json.load(open(data, encoding="utf-8"))
    G = d["geos"]

    def prof(gid):
        a = np.array(G[gid]["leaves"][0]["params"]["profile"]) * d["unitMeters"]
        return [(float(p[0]), float(p[1])) for p in a]  # 网页 revolve 轮廓点 = (x, r)
    return {k: prof(v) for k, v in dict(cowl=163, cc1=200, cc2=205, noz=136, plug=142).items()}


def interp(pts, x):
    pts = sorted(pts)
    xs, rs = [p[0] for p in pts], [p[1] for p in pts]
    return float(np.interp(x, xs, rs))


def meridian(data=DATA):
    P = profiles(data)
    cowl = P["cowl"]
    # 滑罩外表面 = 轮廓前半（x 递增那一侧，r 较大），内壁 = 回程点
    cowl_out = [p for p in cowl[3:12]]            # (0.258,1.168) … (2.657,0.867)
    cowl_in = [p for p in cowl[16:]] + [cowl[14]]  # 内壁各点 + 尾缘内角 (2.690, r 喷口外径)
    core_out = P["cc1"][3:12] + P["cc2"][3:12]    # 核心机罩外表面 1.59 → 3.09
    noz = P["noz"]
    noz_out = noz[1:12]                            # (3.120,0.523) → (3.590,0.394)
    noz_in = noz[12:] + [noz[0]]                   # (3.590,0.371) → (3.120,0.501)，0.371 = 核心喷口外径
    plug = P["plug"]

    pts = []
    # 前端椭圆整流头：x_NOSE → 滑罩外表面 x=1.30
    R0 = interp(cowl_out, 1.30)
    for k in range(0, 13):
        t = k / 12 * math.pi / 2
        pts.append((X_NOSE + (1.30 - X_NOSE) * (1 - math.cos(t)), R0 * math.sin(t)))
    pts += [p for p in sorted(cowl_out) if p[0] > 1.30]
    pts.append((2.690, interp(cowl_out, 2.657)))     # 尾缘外角
    pts.append(cowl[14])                                # 尾缘内角 = 外涵喷口外径
    pts += [p for p in sorted(cowl_in, reverse=True) if X_BYP < p[0] < 2.69]
    pts.append((X_BYP, interp(cowl_in, X_BYP)))        # 外涵进口面（外径）
    pts.append((X_BYP, interp(core_out, X_BYP)))       # 外涵进口面（内径）
    pts += [p for p in sorted(core_out) if X_BYP < p[0] < 3.10]
    pts += sorted(noz_out)
    pts += sorted(noz_in, reverse=True)
    pts.append((X_CORE, noz[0][1]))                    # 核心喷管内壁向前延伸到内涵进口面
    pts.append((X_CORE, plug[1][1]))                   # 内涵进口面（内径，尾锥半径）
    pts += [p for p in plug[2:24]]                     # 尾锥型面 3.14 → 4.20
    pts.append((plug[23][0], 0.0))
    # 去重
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 1e-4:
            out.append((round(p[0], 5), round(p[1], 5)))
    return out


def main():
    pts = meridian()
    for p in pts:
        print(f"  x={p[0]:.3f}  r={p[1]:.3f}")
    sw = B.connect()
    part = B.Part(sw, "CFX1000_Exhaust_FlowSim", color=(0.75, 0.75, 0.78, 0.4))
    S = B.S
    part.revolve([(x / S, r / S) for x, r in pts], name="尾喷管子午线回转")
    import shutil
    path = part.finish()
    dst = os.path.join(HERE, "CFX1000_Exhaust_FlowSim.SLDPRT")
    sw.CloseDoc(os.path.basename(path))
    shutil.move(path, dst)
    r_bo, r_bi = interp(profiles()["cowl"][16:] + [profiles()["cowl"][14]], X_BYP), interp(
        profiles()["cc1"][3:12] + profiles()["cc2"][3:12], X_BYP)
    print("saved", dst)
    print(f"bypass inlet r {r_bi:.3f}–{r_bo:.3f}  A={math.pi * (r_bo**2 - r_bi**2):.3f} m2")


if __name__ == "__main__":
    main()
