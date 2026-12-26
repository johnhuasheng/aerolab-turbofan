"""风扇叶片 P005 改型：径向积叠 + 根厚尖薄 + 正常扭转方向 + 加宽缘板 + 根部过渡。

网页原叶片在 SolidWorks Simulation 里离心应力 1 934 MPa（安全系数 0.41），原因是几何本身：
  1) 截面面积从叶根 25.8 cm² 增大到叶尖 70.3 cm²（真实叶片是根厚尖薄）；
  2) 各截面形心没有积叠在同一条径向线上，叶尖整体偏出叶根，离心力在叶根产生很大的弯矩；
  3) 扭转方向反了：叶根安装角（弦线与轴向夹角）约 58°、叶尖约 19°，真实风扇是根部小、尖部大；
  4) 缘板/榫头周向只有 74 mm，叶身根部周向跨度 196 mm，叶身悬在缘板外面。

改型规则（坐标与网页一致：x 轴向、y 展向、z 周向，网页单位 = 0.5 m）：
  - 弦长 0.20 m → 0.36 m（保留宽弦外观），安装角 20° → 60°；
  - NACA 四位数厚度分布，t/c 0.12 → 0.025，弯度 6% → 1.5%；
  - 每个截面形心都放在 (x, z) = (0, 0)，即与缘板/榫头中心同一条径向线（径向积叠，离心力不产生根部弯矩）；
  - 叶根加两层加厚过渡截面，代替根部圆角；
  - 缘板周向宽 74 → 83 mm（叶间节距 2π·0.300/22 = 85.7 mm）。
输出 SW_Native/fan_blade_redesign.json，build_sw_web_parts.py 读入后替换 geo 5 的叶身截面与缘板尺寸。
"""
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "SW_Native", "fan_blade_redesign.json")
U = 0.5                      # 网页单位 → m
R_HUB, SPAN = 0.300, 0.780   # m
N_BLADE, RPM, RHO = 22, 3150, 1600.0   # T800/环氧 准各向同性层合板
NPT = 16                     # 每侧点数 → 每截面 32 点（与网页一致）


def lerp(a, b, s):
    return a + (b - a) * s


def section(c, tc, camber, stagger_deg, te_half=0.0006):
    """一个闭合截面（m），形心在原点；顺序：尾缘 → 吸力面 → 前缘 → 压力面 → 尾缘。"""
    th = np.linspace(0.0, math.pi, NPT + 1)[1:]      # 前缘 x=0 只出现一次
    xs = (1 - np.cos(th[::-1])) / 2                   # 0 … 1（不含尾缘端点）
    xs = np.clip(xs, 0, 0.985)
    xs = np.unique(xs)

    def yt(x):
        return 5 * tc * (0.2969 * np.sqrt(x) - 0.1260 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1015 * x ** 4) \
            + te_half / c * x

    def yc(x):  # 抛物线弯度，最大弯度在 40% 弦长
        p = 0.4
        return np.where(x < p, camber / p ** 2 * (2 * p * x - x ** 2),
                        camber / (1 - p) ** 2 * ((1 - 2 * p) + 2 * p * x - x ** 2))
    up = np.c_[xs, yc(xs) + yt(xs)][::-1]             # 尾缘 → 前缘
    lo = np.c_[xs, yc(xs) - yt(xs)][1:]               # 前缘之后 → 尾缘
    pts = np.vstack([up, lo]) * c
    pts = pts[:2 * NPT]
    # 形心（多边形公式）
    x, y = pts[:, 0], pts[:, 1]
    x1, y1 = np.roll(x, -1), np.roll(y, -1)
    cr = x * y1 - x1 * y
    A = cr.sum() / 2
    cx = ((x + x1) * cr).sum() / (6 * A)
    cy = ((y + y1) * cr).sum() / (6 * A)
    pts -= (cx, cy)
    g = math.radians(stagger_deg)
    # 弦线方向 (cosγ, −sinγ) 与网页原叶片根部的倾斜方向一致
    R = np.array([[math.cos(g), math.sin(g)], [-math.sin(g), math.cos(g)]])
    xz = pts @ R.T
    return xz, abs(A)


def design():
    ys = [k * 0.104 for k in range(16)]                # 网页展向站位（与原叶片相同）
    secs, info = [], []
    for y in ys:
        s = (y * U) / SPAN
        c = lerp(0.20, 0.36, s ** 0.9)
        tc = lerp(0.12, 0.025, s ** 0.8)
        cam = lerp(0.06, 0.015, s)
        stg = lerp(20.0, 60.0, s ** 0.85)
        flare = 1.0
        if y == 0.0:
            flare = 1.45   # 叶根过渡（相当于根部圆角）
        xz, A = section(c, tc * flare, cam, stg)
        if y == 0.0:
            A *= 1.0
        secs.append([[float(px / U), float(y), float(pz / U)] for px, pz in xz])
        info.append(dict(y_m=y * U, r_m=R_HUB + y * U, chord_m=c, t_c=tc * flare, stagger=stg, area_cm2=A * 1e4,
                         ext_axial_mm=np.ptp(xz[:, 0]) * 1e3, ext_circ_mm=np.ptp(xz[:, 1]) * 1e3))
    # 叶根第二层过渡截面（y = 0.03 网页单位 = 15 mm），插在 0 与 0.104 之间
    s = 0.015 / SPAN
    xz, A = section(lerp(0.20, 0.36, s ** 0.9), lerp(0.12, 0.025, s ** 0.8) * 1.15, 0.06, lerp(20.0, 60.0, s ** 0.85))
    secs.insert(1, [[float(px / U), 0.03, float(pz / U)] for px, pz in xz])
    info.insert(1, dict(y_m=0.015, r_m=R_HUB + 0.015, chord_m=0.20, t_c=0.12 * 1.15, stagger=20.0, area_cm2=A * 1e4,
                        ext_axial_mm=np.ptp(xz[:, 0]) * 1e3, ext_circ_mm=np.ptp(xz[:, 1]) * 1e3))
    return secs, info


def estimate(info):
    """叶身自身离心应力的一维估算（只计叶身，不计缘板榫头）"""
    w = RPM * 2 * math.pi / 60
    r = np.array([i["r_m"] for i in info])
    A = np.array([i["area_cm2"] for i in info]) * 1e-4
    out = []
    for k in range(len(r)):
        rr, aa = r[k:], A[k:]
        F = RHO * w ** 2 * np.trapezoid(aa * rr, rr)
        out.append(F / A[k] / 1e6)
    m = RHO * np.trapezoid(A, r)
    rcg = np.trapezoid(A * r, r) / np.trapezoid(A, r)
    return out, m, rcg


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    secs, info = design()
    sig, m, rcg = estimate(info)
    print(f"{'r m':>6} {'c m':>6} {'t/c':>6} {'γ°':>5} {'A cm²':>7} {'轴向mm':>7} {'周向mm':>7} {'σ MPa':>7}")
    for i, s in zip(info, sig):
        print(f"{i['r_m']:6.3f} {i['chord_m']:6.3f} {i['t_c']:6.3f} {i['stagger']:5.1f} {i['area_cm2']:7.1f} "
              f"{i['ext_axial_mm']:7.0f} {i['ext_circ_mm']:7.0f} {s:7.1f}")
    print(f"叶身质量 ≈ {m:.2f} kg，质心半径 {rcg:.3f} m，单片离心力 {m * (RPM * math.pi / 30) ** 2 * rcg / 1e3:.0f} kN")
    data = dict(
        note="fan blade P005 redesign: radial stacking, thick root / thin tip, root 20° → tip 60° stagger",
        sections=secs,
        platform=dict(w=0.4232, h=0.032, d=0.166),
        table=info, sigma_1d_MPa=sig, airfoil_mass_kg=m, airfoil_rcg_m=rcg)
    json.dump(data, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=float)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
