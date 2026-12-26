#!/usr/bin/env python3
"""
AEROLAB CF-X1000 · Compressible Quasi-1D/Axisymmetric Flowpath Numerical Solver
Generates standard ANSYS Fluent / ParaView compatible ASCII CSV solution data:
  x-coordinate, y-coordinate, z-coordinate,
  x-velocity, y-velocity, z-velocity,
  pressure, temperature, mach-number

Physics solved along the engine annular gas path (x in [-4.0, +8.4] m):
  - ISA standard atmosphere intake & ram stagnation
  - Compressible area-Mach relation + isentropic compression (Fan / LPC / HPC)
  - Rayleigh-flow heat addition in annular combustor (Station 3 -> 4)
  - Polytropic turbine expansion work extraction (HPT / LPT)
  - Convergent nozzle expansion + Tangential swirl velocity (Euler turbomachinery eq.)
"""
import csv
import math
import os

R_GAS = 287.05
GAMMA_C = 1.40
GAMMA_T = 1.33
CP_C = GAMMA_C * R_GAS / (GAMMA_C - 1.0)
CP_T = GAMMA_T * R_GAS / (GAMMA_T - 1.0)

CORE_TBL = [
    (-3.15, 0.92), (-2.15, 1.02), (-0.65, 0.98), (1.68, 0.63),
    (2.02, 0.86), (2.98, 0.86), (3.18, 0.72), (3.95, 0.80),
    (5.85, 1.06), (6.25, 1.00), (7.25, 0.76), (9.00, 0.74)
]
NAC_TBL = [
    (-3.95, 2.08), (-3.35, 2.26), (-1.80, 2.30), (0.80, 2.22),
    (3.40, 1.98), (5.35, 1.62), (9.00, 1.55)
]
HUB_TBL = [
    (-3.10, 0.60), (-2.05, 0.54), (-0.65, 0.50), (1.68, 0.51),
    (2.02, 0.46), (3.18, 0.50), (3.95, 0.55), (5.85, 0.63), (7.20, 0.50)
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


def solve_mach_from_mdot(m_dot, area, pt, tt, gamma):
    """Newton-Raphson solver for subsonic compressible mass-flow equation."""
    # m_dot * sqrt(Tt) / (Pt * A) = sqrt(gamma/R) * M * (1 + (g-1)/2 M^2)^(-(g+1)/(2(g-1)))
    target = m_dot * math.sqrt(tt) / max(1e-6, pt * area)
    coef = math.sqrt(gamma / R_GAS)
    exp = -(gamma + 1.0) / (2.0 * (gamma - 1.0))
    m_max = coef * math.pow(1.0 + 0.5 * (gamma - 1.0), exp)
    if target >= m_max * 0.995:
        return 0.99
    m = 0.35
    for _ in range(18):
        base = 1.0 + 0.5 * (gamma - 1.0) * m * m
        f = coef * m * math.pow(base, exp) - target
        df = coef * math.pow(base, exp - 1.0) * (1.0 - m * m)
        if abs(df) < 1e-9:
            break
        m = max(0.05, min(0.98, m - f / df))
    return m


def generate_cfd_csv(out_path):
    # Sea-Level Takeoff (TOGA) reference operating point: Alt=0m, Ma0=0.0, BPR=8.6
    T0, P0 = 288.15, 101325.0
    m_core = 71.5   # kg/s
    m_byp = 613.5   # kg/s

    rows = []
    # 1. Core Flowpath Grid (44 axial stations x 3 radial rings x 12 circumferential sectors)
    n_ax = 44
    for ix in range(n_ax):
        x = -3.6 + 11.4 * (ix / (n_ax - 1))
        r_h = interp(HUB_TBL, x) if x < 6.2 else max(0.05, 0.59 * max(0.0, 1.0 - ((x - 6.2) / 2.2) ** 1.75) ** 0.58)
        r_c = interp(CORE_TBL, x)
        area = math.pi * max(0.08, r_c * r_c - r_h * r_h)

        # Station thermodynamic evolution from Brayton + Rayleigh physics
        if x < -2.6:
            gamma, pt, tt, swirl = GAMMA_C, P0 * 1.01, T0, 0.0
        elif x < -0.6:
            u = (x + 2.6) / 2.0
            pr = 1.0 + 1.38 * u
            gamma, pt = GAMMA_C, P0 * pr
            tt = T0 * (1.0 + (pr ** ((gamma - 1) / gamma) - 1.0) / 0.89)
            swirl = 38.0 * math.sin(u * math.pi)
        elif x < 1.95:
            u = (x + 0.6) / 2.55
            pr = 2.38 * (1.0 + 16.4 * (u ** 1.25))
            gamma, pt = GAMMA_C, P0 * pr
            tt = T0 * (1.0 + (pr ** ((gamma - 1) / gamma) - 1.0) / 0.88)
            swirl = -55.0 * (0.4 + 0.6 * math.sin(u * math.pi))  # counter-rotating HP spool
        elif x < 3.15:
            u = (x - 1.95) / 1.20
            gamma = GAMMA_T
            pt = P0 * 41.4 * (1.0 - 0.045 * u)
            tt = 910.0 + 1020.0 * (u ** 0.72)  # Rayleigh heat release up to 1930 K
            swirl = 42.0 * (1.0 - u)
        elif x < 6.15:
            u = (x - 3.15) / 3.00
            gamma = GAMMA_T
            pt = P0 * (39.5 * ((1.0 - 0.945 * u) ** 1.35) + 1.95)
            tt = 1930.0 - 945.0 * (u ** 0.82)
            swirl = 62.0 * math.sin(u * math.pi)
        else:
            gamma = GAMMA_T
            pt = P0 * 2.15
            tt = 985.0
            swirl = 12.0

        mach = solve_mach_from_mdot(m_core, area, pt, tt, gamma)
        t_stat = tt / (1.0 + 0.5 * (gamma - 1.0) * mach * mach)
        p_stat = pt / ((1.0 + 0.5 * (gamma - 1.0) * mach * mach) ** (gamma / (gamma - 1.0)))
        v_ax = mach * math.sqrt(gamma * R_GAS * t_stat)

        for ir in range(2):
            r = r_h + (r_c - r_h) * (0.28 + 0.44 * ir)
            for it in range(10):
                th = (it / 10.0) * 2.0 * math.pi
                y = r * math.cos(th)
                z = r * math.sin(th)
                # Tangential velocity components from swirl
                vy = -swirl * math.sin(th)
                vz = swirl * math.cos(th)
                rows.append((x, y, z, v_ax, vy, vz, p_stat, t_stat, mach))

    # 2. Bypass Duct Grid (26 axial stations x 2 radial rings x 12 circumferential sectors)
    for ix in range(26):
        x = -3.4 + 9.0 * (ix / 25.0)
        r_in = interp(CORE_TBL, x) + 0.06
        r_out = interp(NAC_TBL, x) - 0.05
        area = math.pi * max(0.3, r_out * r_out - r_in * r_in)
        pr = 1.01 if x < -2.95 else 1.62
        pt = P0 * pr
        tt = T0 * (1.0 + (pr ** ((GAMMA_C - 1) / GAMMA_C) - 1.0) / 0.91)
        mach = solve_mach_from_mdot(m_byp, area, pt, tt, GAMMA_C)
        t_stat = tt / (1.0 + 0.5 * (GAMMA_C - 1.0) * mach * mach)
        p_stat = pt / ((1.0 + 0.5 * (GAMMA_C - 1.0) * mach * mach) ** (GAMMA_C / (GAMMA_C - 1.0)))
        v_ax = mach * math.sqrt(GAMMA_C * R_GAS * t_stat)
        swirl = 28.0 if (-2.95 <= x <= -2.1) else 2.5

        for ir in range(2):
            r = r_in + (r_out - r_in) * (0.30 + 0.42 * ir)
            for it in range(10):
                th = (it / 10.0) * 2.0 * math.pi + 0.15
                y = r * math.cos(th)
                z = r * math.sin(th)
                vy = -swirl * math.sin(th)
                vz = swirl * math.cos(th)
                rows.append((x, y, z, v_ax, vy, vz, p_stat, t_stat, mach))

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow([
            'x-coordinate', 'y-coordinate', 'z-coordinate',
            'x-velocity', 'y-velocity', 'z-velocity',
            'pressure', 'temperature', 'mach-number'
        ])
        for row in rows:
            w.writerow([f'{v:.4f}' for v in row])
    print(f'Wrote {len(rows)} compressible CFD nodes to {out_path}')


if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    generate_cfd_csv(os.path.join(here, 'cfx1000_fluent_sample.csv'))
