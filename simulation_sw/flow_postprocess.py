"""Flow Simulation 尾喷管算例后处理：通过 Flow Simulation API 读目标值，并在对称面 (z = 0) 上逐点取样画云图。

用法：python flow_postprocess.py <tag>
  - 读当前打开的 CFX1000_Exhaust_FlowSim.SLDPRT 中激活项目的最新结果；
  - 目标值（四分之一模型）×4 得到整机值，和 MATLAB 循环、一维喷管公式对比；
  - 在 x = 1.0…7.0 m、r = 0…1.6 m 网格上取马赫数、速度、静温、静压，存 CSV 并出 PNG。
输出：results/flow/<tag>_goals.json、results/flow/<tag>_plane.csv、figures/flow_<tag>_{mach,temp}.png
"""
import csv
import json
import math
import os
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(os.environ["LOCALAPPDATA"], "aerolab_swapi"))
import win32com.client as wc  # noqa: E402
import floworks_tlb as F  # noqa: E402

OUT = os.path.join(HERE, "results", "flow")
FIG = os.path.join(HERE, "figures")
os.makedirs(OUT, exist_ok=True)
NBC = os.path.join(ROOT, "matlab_cycle", "results", "07_nozzle_bc.csv")
PARAMS = {"mach": "Mach Number", "vx": "Velocity (X)", "T": "Temperature", "p": "Pressure"}


def project():
    sw = wc.GetActiveObject("SldWorks.Application")
    sw.ActivateDoc("CFX1000_Exhaust_FlowSim.SLDPRT")
    api =F.IAppApi(F.IApp(sw.GetAddInObject("FloWorks.App")).GetAPI())
    doc = F.IDocumentApi(api.IActiveDoc)
    return F.IProjectApiHandler(doc.IActiveProject)


def goals(post):
    g = F.IPostGoalsApi(post.GetGoals())
    out = {}
    for k in range(g.GetGoalsCount()):
        gi = F.IPostGoalApi(g.GetGoalByIndex(k))
        out[gi.GetGoalName()] = gi.GetValue()
    out["_iterations"] = g.GetIterationsCount()
    return out


def sample(post, xs, rs):
    vp = F.IPostVisParams(post.GetVisualizationParameters())
    uu = {}
    for k, en in PARAMS.items():
        p = vp.GetParamByEnglishName(en)
        uu[k] = F.IPostVisParam(p).GetUUID() if p is not None else None
    grid = {k: np.full((len(rs), len(xs)), np.nan) for k in PARAMS}
    for i, r in enumerate(rs):
        for j, x in enumerate(xs):
            try:
                # 插值器在流体区任意点可用（求值器只在部分网格点可用）；z 取 2 mm 避开对称面边界
                ev = post.IGetParamInterpolator2(x, r, 0.002)
            except Exception:  # noqa: BLE001  point inside the solid
                continue
            if ev is None:
                continue
            for k, u in uu.items():
                if u is None:
                    continue
                try:
                    # 类型库把输出参数 pVal 标成了只入，这里按入/出参数直接调用 Interpolate2
                    ok, v = ev._oleobj_.InvokeTypes(1610743809, 0, 1, (11, 0), ((16392, 1), (16389, 3)), u, 0.0)
                    if ok:
                        grid[k][i, j] = float(v)
                except Exception:  # noqa: BLE001
                    pass
    return grid


def plot(tag, xs, rs, grid, prof):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei"]
    plt.rcParams["axes.unicode_minus"] = False
    for key, lab, cmap in (("mach", "马赫数", "turbo"), ("T", "静温 K", "inferno")):
        z = grid[key]
        fig, ax = plt.subplots(figsize=(12, 4.2), dpi=150)
        full = np.vstack([z[::-1], z[1:]])
        rr = np.r_[-rs[::-1], rs[1:]]
        cs = ax.contourf(xs, rr, full, 40, cmap=cmap)
        ax.fill(prof[:, 0], prof[:, 1], color="0.55", zorder=3)
        ax.fill(prof[:, 0], -prof[:, 1], color="0.55", zorder=3)
        ax.set_aspect("equal")
        ax.set_xlabel("x / m（发动机轴向）")
        ax.set_ylabel("r / m")
        ax.set_title(f"CF-X1000 分排喷流 · 起飞 SLS · {lab}（SolidWorks Flow Simulation，对称面取样）")
        fig.colorbar(cs, ax=ax, shrink=0.85, label=lab)
        fig.tight_layout()
        fig.savefig(os.path.join(FIG, f"flow_{tag}_{key}.png"))
        plt.close(fig)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    tag = sys.argv[1] if len(sys.argv) > 1 else "takeoff"
    pr = project()
    post = F.IPostDocApiHandler(pr.GetPostDocAPI())
    try:
        post.LoadLastResults()
    except Exception as e:  # noqa: BLE001
        print("LoadLastResults:", e)
    info0 = json.load(open(os.path.join(HERE, "1", "1.info.json"), encoding="utf-8"))
    g = {x["goal"]["name"]: x["goal"]["value"] for x in info0["goals"]}  # 求解器写出的最终目标值
    full = {k: (v * 4 if k.startswith(("SG 质量", "GG")) else v) for k, v in g.items()}
    bc = {r["point"]: r for r in csv.DictReader(open(NBC, encoding="utf-8-sig"))} if os.path.exists(NBC) else {}
    info = json.load(open(os.path.join(HERE, "1", "1.info.json"), encoding="utf-8"))
    res = dict(tag=tag, goals_quarter=g, goals_full=full, mesh=info["mesh"],
               iterations=info["telemetry"]["iteration"], travels=info["telemetry"]["travel"],
               cycle_bc=bc.get("takeoff"))
    json.dump(res, open(os.path.join(OUT, f"{tag}_goals.json"), "w", encoding="utf-8"), ensure_ascii=False,
              indent=1)
    for k, v in full.items():
        print(f"  {k}: {v:.3f}" if isinstance(v, float) else f"  {k}: {v}")

    xs = np.linspace(1.0, 7.0, 241)
    rs = np.linspace(0.0, 1.6, 65)
    t0 = time.time()
    grid = sample(post, xs, rs)
    print(f"sampled {xs.size * rs.size} points in {time.time() - t0:.0f}s")
    with open(os.path.join(OUT, f"{tag}_plane.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["x_m", "r_m"] + list(PARAMS))
        for i, r in enumerate(rs):
            for j, x in enumerate(xs):
                w.writerow([f"{x:.4f}", f"{r:.4f}"] + [f"{grid[k][i, j]:.6g}" for k in PARAMS])
    sys.path.insert(0, HERE)
    import build_flow_geometry as G
    prof = np.array(G.meridian())
    plot(tag, xs, rs, grid, prof)
    m = grid["mach"]
    print("max Mach on plane", np.nanmax(m))


if __name__ == "__main__":
    main()
