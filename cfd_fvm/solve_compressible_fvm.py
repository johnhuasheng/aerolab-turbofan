#!/usr/bin/env python3
"""
AEROLAB CF-X1000 · 2nd-Order Compressible Finite Volume Method (FVM) Shock & Plume Solver
=========================================================================================
Solves the conservative 2D Curvilinear (planar) compressible Euler
Equations using Finite Volume Discretization:
  - Spatial Reconstruction : 2nd-Order MUSCL with smooth Van Albada-type slope limiter on primitives
  - Approximate Riemann    : Roe-HLL (Harten-Lax-van Leer) Shock-Capturing Upwind Flux
  - Shear-Layer Closure    : Prandtl Mixing-Length Turbulent Eddy Viscosity (Case B Jet Plume)
  - Time Integration       : 2-Stage Strong-Stability-Preserving Runge-Kutta (SSP-RK2)

Cases Solved:
  1. Case A (transonic_cascade_shock.vtk):
     CF-X1000 Wide-Chord Fan Tip Cascade Passage (Ma_in = 1.42) on a 136x46 body-fitted
     curvilinear quadrilateral FVM mesh — captures leading-edge attached oblique shock,
     regular X-type mid-passage shock intersection, Prandtl-Meyer expansion fan & trailing shock.
  2. Case B (exhaust_mach_diamonds.vtk):
     Planar-2D approximation of an Under-Expanded Supersonic Exhaust Plume (Ma_j = 1.48, p_j/p_inf = 1.48, T_j = 840 K, NPR ≈ 5.2)
     on a 168x56 half-plane FVM mesh (mirrored to 168x112 full symmetric plume) — captures
     repeating Mach Diamonds (Shock Cells), Prandtl-Meyer fans, slip lines & shock reflections.
"""
import base64
import json
import math
import os
import time
import numpy as np

GAMMA_AIR = 1.40
GAMMA_JET = 1.36
R_GAS = 287.05


def van_leer(a, b):
    """Differentiable Van Albada / Venkatakrishnan smooth TVD limiter (prevents shock limiter stall!)."""
    eps2 = 1e-4 * (np.mean(a * a + b * b) + 1e-12)
    return ((b * b + eps2) * a + (a * a + eps2) * b) / (a * a + b * b + 2.0 * eps2)


def cons_to_prim(U, gamma):
    rho = np.maximum(U[0], 1e-5)
    inv_rho = 1.0 / rho
    u = U[1] * inv_rho
    v = U[2] * inv_rho
    p = np.maximum((gamma - 1.0) * (U[3] - 0.5 * rho * (u * u + v * v)), 1.0)
    return np.stack([rho, u, v, p], axis=0)


def prim_to_cons(W, gamma):
    rho, u, v, p = W[0], W[1], W[2], W[3]
    E = p / (gamma - 1.0) + 0.5 * rho * (u * u + v * v)
    return np.stack([rho, rho * u, rho * v, E], axis=0)


def hll_flux_normal(WL, WR, nx, ny, gamma):
    rhoL = np.maximum(WL[0], 1e-5)
    uL, vL = WL[1], WL[2]
    pL = np.maximum(WL[3], 1.0)
    unL = uL * nx + vL * ny
    aL = np.sqrt(gamma * pL / rhoL)
    EL = pL / (gamma - 1.0) + 0.5 * rhoL * (uL * uL + vL * vL)
    HL = (EL + pL) / rhoL

    rhoR = np.maximum(WR[0], 1e-5)
    uR, vR = WR[1], WR[2]
    pR = np.maximum(WR[3], 1.0)
    unR = uR * nx + vR * ny
    aR = np.sqrt(gamma * pR / rhoR)
    ER = pR / (gamma - 1.0) + 0.5 * rhoR * (uR * uR + vR * vR)
    HR = (ER + pR) / rhoR

    sqL = np.sqrt(rhoL)
    sqR = np.sqrt(rhoR)
    inv_s = 1.0 / (sqL + sqR)
    uRoe = (sqL * uL + sqR * uR) * inv_s
    vRoe = (sqL * vL + sqR * vR) * inv_s
    HRoe = (sqL * HL + sqR * HR) * inv_s
    unRoe = uRoe * nx + vRoe * ny
    aRoe = np.sqrt(np.maximum((gamma - 1.0) * (HRoe - 0.5 * (uRoe * uRoe + vRoe * vRoe)), 1e-4))

    sL = np.minimum(unL - aL, unRoe - aRoe)
    sR = np.maximum(unR + aR, unRoe + aRoe)

    FL = np.stack([
        rhoL * unL,
        rhoL * uL * unL + pL * nx,
        rhoL * vL * unL + pL * ny,
        (EL + pL) * unL
    ], axis=0)
    FR = np.stack([
        rhoR * unR,
        rhoR * uR * unR + pR * nx,
        rhoR * vR * unR + pR * ny,
        (ER + pR) * unR
    ], axis=0)
    UL = np.stack([rhoL, rhoL * uL, rhoL * vL, EL], axis=0)
    UR = np.stack([rhoR, rhoR * uR, rhoR * vR, ER], axis=0)

    sL_m = np.minimum(sL, 0.0)
    sR_p = np.maximum(sR, 0.0)
    denom = np.maximum(sR_p - sL_m, 1e-12)
    return (sR_p * FL - sL_m * FR + sL_m * sR_p * (UR - UL)) / denom


# =============================================================================
# CASE A: 2D Curvilinear Body-Fitted FVM — Transonic Fan Rotor Cascade Passage
# =============================================================================
def solve_case_a_transonic_cascade():
    t0 = time.perf_counter()
    Nx, Ny = 136, 46
    x_min, x_max = -0.55, 1.75
    pitch = 0.86

    xv_1d = np.linspace(x_min, x_max, Nx + 1)
    eta_1d = np.linspace(0.0, 1.0, Ny + 1)

    y_bot = np.zeros_like(xv_1d)
    m_lo = (xv_1d >= 0.0) & (xv_1d <= 1.0)
    xc_lo = xv_1d[m_lo]
    y_bot[m_lo] = 0.038 * 4.0 * xc_lo * (1.0 - xc_lo)

    y_top = np.full_like(xv_1d, pitch)
    m_hi = (xv_1d >= 0.18) & (xv_1d <= 1.18)
    xc_hi = xv_1d[m_hi] - 0.18
    y_top[m_hi] = pitch - 0.026 * 4.0 * xc_hi * (1.0 - xc_hi)

    s_eta = 0.5 * (1.0 - np.cos(math.pi * eta_1d)) * 0.20 + eta_1d * 0.80
    Xn = xv_1d[:, None] * np.ones((1, Ny + 1))
    Yn = y_bot[:, None] + (y_top - y_bot)[:, None] * s_eta[None, :]

    Xc = 0.25 * (Xn[:-1, :-1] + Xn[1:, :-1] + Xn[1:, 1:] + Xn[:-1, 1:])
    Yc = 0.25 * (Yn[:-1, :-1] + Yn[1:, :-1] + Yn[1:, 1:] + Yn[:-1, 1:])
    dx1 = Xn[1:, 1:] - Xn[:-1, :-1]
    dy1 = Yn[1:, 1:] - Yn[:-1, :-1]
    dx2 = Xn[:-1, 1:] - Xn[1:, :-1]
    dy2 = Yn[:-1, 1:] - Yn[1:, :-1]
    area = 0.5 * np.abs(dx1 * dy2 - dy1 * dx2)

    dx_i = Xn[:, 1:] - Xn[:, :-1]
    dy_i = Yn[:, 1:] - Yn[:, :-1]
    ds_i = np.hypot(dx_i, dy_i)
    nx_i = dy_i / ds_i
    ny_i = -dx_i / ds_i

    dx_j = Xn[1:, :] - Xn[:-1, :]
    dy_j = Yn[1:, :] - Yn[:-1, :]
    ds_j = np.hypot(dx_j, dy_j)
    nx_j = -dy_j / ds_j
    ny_j = dx_j / ds_j

    gamma = GAMMA_AIR
    p_in = 101325.0
    T_in = 288.15
    rho_in = p_in / (R_GAS * T_in)
    a_in = math.sqrt(gamma * p_in / rho_in)
    Ma_in = 1.42
    u_in = Ma_in * a_in
    v_in = 0.0

    W_in = np.array([rho_in, u_in, v_in, p_in], dtype=np.float64)
    W = np.broadcast_to(W_in[:, None, None], (4, Nx, Ny)).copy()
    U = prim_to_cons(W, gamma)

    nxb, nyb = nx_j[:, 0], ny_j[:, 0]
    nxt, nyt = nx_j[:, -1], ny_j[:, -1]

    def pad_ghosts(W_int):
        Wg = np.zeros((4, Nx + 4, Ny + 4), dtype=np.float64)
        Wg[:, 2:Nx + 2, 2:Ny + 2] = W_int
        Wg[:, 0, 2:Ny + 2] = W_in[:, None]
        Wg[:, 1, 2:Ny + 2] = W_in[:, None]
        Wg[:, Nx + 2, 2:Ny + 2] = W_int[:, -1, :]
        Wg[:, Nx + 3, 2:Ny + 2] = W_int[:, -1, :]

        for g_off, src_j in [(1, 0), (0, 1)]:
            Ws = W_int[:, :, src_j]
            vn = Ws[1] * nxb + Ws[2] * nyb
            Wg[0, 2:Nx + 2, g_off] = Ws[0]
            Wg[1, 2:Nx + 2, g_off] = Ws[1] - 2.0 * vn * nxb
            Wg[2, 2:Nx + 2, g_off] = Ws[2] - 2.0 * vn * nyb
            Wg[3, 2:Nx + 2, g_off] = Ws[3]

        for g_off, src_j in [(Ny + 2, Ny - 1), (Ny + 3, Ny - 2)]:
            Ws = W_int[:, :, src_j]
            vn = Ws[1] * nxt + Ws[2] * nyt
            Wg[0, 2:Nx + 2, g_off] = Ws[0]
            Wg[1, 2:Nx + 2, g_off] = Ws[1] - 2.0 * vn * nxt
            Wg[2, 2:Nx + 2, g_off] = Ws[2] - 2.0 * vn * nyt
            Wg[3, 2:Nx + 2, g_off] = Ws[3]
        return Wg

    def rhs(U_cur):
        W_int = cons_to_prim(U_cur, gamma)
        Wg = pad_ghosts(W_int)

        dW_im = Wg[:, 1:Nx + 3, 2:Ny + 2] - Wg[:, 0:Nx + 2, 2:Ny + 2]
        dW_ip = Wg[:, 2:Nx + 4, 2:Ny + 2] - Wg[:, 1:Nx + 3, 2:Ny + 2]
        slope_i = van_leer(dW_im, dW_ip)
        WL_i = Wg[:, 1:Nx + 2, 2:Ny + 2] + 0.5 * slope_i[:, :-1, :]
        WR_i = Wg[:, 2:Nx + 3, 2:Ny + 2] - 0.5 * slope_i[:, 1:, :]
        Fi = hll_flux_normal(WL_i, WR_i, nx_i, ny_i, gamma) * ds_i[None, :, :]

        dW_jm = Wg[:, 2:Nx + 2, 1:Ny + 3] - Wg[:, 2:Nx + 2, 0:Ny + 2]
        dW_jp = Wg[:, 2:Nx + 2, 2:Ny + 4] - Wg[:, 2:Nx + 2, 1:Ny + 3]
        slope_j = van_leer(dW_jm, dW_jp)
        WL_j = Wg[:, 2:Nx + 2, 1:Ny + 2] + 0.5 * slope_j[:, :, :-1]
        WR_j = Wg[:, 2:Nx + 2, 2:Ny + 3] - 0.5 * slope_j[:, :, 1:]
        # Enforce exact mirror Riemann state at curved slip walls j=0 and j=Ny
        W0 = W_int[:, :, 0]
        vn0 = W0[1] * nxb + W0[2] * nyb
        WR_j[:, :, 0] = W0
        WL_j[0, :, 0] = W0[0]
        WL_j[1, :, 0] = W0[1] - 2.0 * vn0 * nxb
        WL_j[2, :, 0] = W0[2] - 2.0 * vn0 * nyb
        WL_j[3, :, 0] = W0[3]

        WN = W_int[:, :, -1]
        vnN = WN[1] * nxt + WN[2] * nyt
        WL_j[:, :, -1] = WN
        WR_j[0, :, -1] = WN[0]
        WR_j[1, :, -1] = WN[1] - 2.0 * vnN * nxt
        WR_j[2, :, -1] = WN[2] - 2.0 * vnN * nyt
        WR_j[3, :, -1] = WN[3]

        Fj = hll_flux_normal(WL_j, WR_j, nx_j, ny_j, gamma) * ds_j[None, :, :]
        res = -(Fi[:, 1:, :] - Fi[:, :-1, :] + Fj[:, :, 1:] - Fj[:, :, :-1]) / area[None, :, :]
        return res, W_int

    n_steps = 2200
    cfl = 0.56
    residuals = []
    res0 = None

    for step in range(n_steps):
        k1, W_cur = rhs(U)
        a_c = np.sqrt(gamma * W_cur[3] / W_cur[0])
        spd = np.hypot(W_cur[1], W_cur[2]) + a_c
        h_min = area / np.maximum(0.5 * (ds_i[:-1, :] + ds_i[1:, :]) + 0.5 * (ds_j[:, :-1] + ds_j[:, 1:]), 1e-8)
        dt = cfl * float(np.min(h_min / spd))

        U1 = U + dt * k1
        k2, _ = rhs(U1)
        U_new = 0.5 * (U + U1 + dt * k2)

        if step % 15 == 0 or step == n_steps - 1:
            dU = (U_new - U) / dt
            l2 = [float(np.sqrt(np.mean(dU[m] ** 2))) for m in range(4)]
            if res0 is None or step <= 30:
                res0 = [max(res0[m] if res0 else 0.0, l2[m], 1e-12) for m in range(4)]
            norm_l2 = [l2[m] / res0[m] for m in range(4)]
            residuals.append((step, norm_l2))
        U = U_new

    W_fin = cons_to_prim(U, gamma)
    rho, u, v, p = W_fin[0], W_fin[1], W_fin[2], W_fin[3]
    T = p / (rho * R_GAS)
    Ma = np.hypot(u, v) / np.sqrt(gamma * p / rho)

    drho_di = np.gradient(rho, axis=0) / np.maximum(np.gradient(Xc, axis=0), 1e-5)
    drho_dj = np.gradient(rho, axis=1) / np.maximum(np.gradient(Yc, axis=1), 1e-5)
    grad_rho = np.hypot(drho_di, drho_dj)
    schlieren = np.log1p(12.0 * grad_rho / max(float(np.percentile(grad_rho, 98)), 1e-6))

    elapsed = time.perf_counter() - t0
    print(f"[Case A: Transonic Cascade FVM] {Nx}x{Ny} solved in {elapsed:.2f}s | "
          f"Ma range: [{Ma.min():.3f}, {Ma.max():.3f}] | P/Pin max: {(p.max()/p_in):.3f} | "
          f"Final rel residual: {residuals[-1][1][0]:.3e}")

    return {
        "Nx": Nx, "Ny": Ny, "Xc": Xc, "Yc": Yc, "Xn": Xn, "Yn": Yn,
        "rho": rho, "u": u, "v": v, "p": p, "T": T, "Ma": Ma,
        "schlieren": schlieren, "residuals": residuals, "p_ref": p_in
    }


# =============================================================================
# CASE B: Planar 2D Compressible Euler FVM — Exhaust Plume Mach Diamonds
# =============================================================================
def solve_case_b_mach_diamonds():
    t0 = time.perf_counter()
    Nx, Nr = 168, 56
    Lx, Lr = 5.6, 1.35
    dx = Lx / Nx
    dr = Lr / Nr

    xc = (np.arange(Nx) + 0.5) * dx
    rc = (np.arange(Nr) + 0.5) * dr
    Xc, Rc = np.meshgrid(xc, rc, indexing="ij")

    gamma = GAMMA_JET
    p_amb = 101325.0
    T_amb = 295.0
    rho_amb = p_amb / (R_GAS * T_amb)
    a_amb = math.sqrt(gamma * p_amb / rho_amb)
    u_amb = 0.28 * a_amb

    # Under-expanded supersonic nozzle exit: Ma_j = 1.48, p_j/p_amb = 1.48, T_j = 840 K
    p_jet = 1.48 * p_amb
    T_jet = 840.0
    rho_jet = p_jet / (R_GAS * T_jet)
    a_jet = math.sqrt(gamma * p_jet / rho_jet)
    u_jet = 1.48 * a_jet

    blend = 0.5 * (1.0 - np.tanh((rc - 0.50) / (1.5 * dr)))
    W_inlet = np.zeros((4, Nr), dtype=np.float64)
    W_inlet[0] = rho_amb + (rho_jet - rho_amb) * blend
    W_inlet[1] = u_amb + (u_jet - u_amb) * blend
    W_inlet[2] = 0.0
    W_inlet[3] = p_amb + (p_jet - p_amb) * blend

    # Farfield reference state at r = Lr for gentle acoustic non-reflecting sponge
    W_far = np.array([rho_amb, u_amb, 0.0, p_amb], dtype=np.float64)
    U_far = prim_to_cons(W_far[:, None, None], gamma)
    sponge_r = np.maximum(0.0, (rc - 1.02) / (Lr - 1.02)) ** 2 * 180.0

    W = np.broadcast_to(W_inlet[:, None, :], (4, Nx, Nr)).copy()
    W[3] = p_amb + (W_inlet[3][None, :] - p_amb) * np.exp(-xc[:, None] / 0.8)
    U = prim_to_cons(W, gamma)

    nx_x = np.ones((Nx + 1, Nr))
    ny_x = np.zeros((Nx + 1, Nr))
    nx_r = np.zeros((Nx, Nr + 1))
    ny_r = np.ones((Nx, Nr + 1))

    def pad_ghosts(W_int):
        Wg = np.zeros((4, Nx + 4, Nr + 4), dtype=np.float64)
        Wg[:, 2:Nx + 2, 2:Nr + 2] = W_int
        Wg[:, 0, 2:Nr + 2] = W_inlet
        Wg[:, 1, 2:Nr + 2] = W_inlet
        Wg[:, Nx + 2, 2:Nr + 2] = W_int[:, -1, :]
        Wg[:, Nx + 3, 2:Nr + 2] = W_int[:, -1, :]

        # r = 0 symmetry axis
        Wg[:, 2:Nx + 2, 1] = W_int[:, :, 0]
        Wg[2, 2:Nx + 2, 1] = -W_int[2, :, 0]
        Wg[:, 2:Nx + 2, 0] = W_int[:, :, 1]
        Wg[2, 2:Nx + 2, 0] = -W_int[2, :, 1]

        # r = Lr farfield
        Wg[:, 2:Nx + 2, Nr + 2] = W_far[:, None]
        Wg[:, 2:Nx + 2, Nr + 3] = W_far[:, None]
        return Wg

    def rhs(U_cur):
        W_int = cons_to_prim(U_cur, gamma)
        Wg = pad_ghosts(W_int)

        dW_xm = Wg[:, 1:Nx + 3, 2:Nr + 2] - Wg[:, 0:Nx + 2, 2:Nr + 2]
        dW_xp = Wg[:, 2:Nx + 4, 2:Nr + 2] - Wg[:, 1:Nx + 3, 2:Nr + 2]
        sx = van_leer(dW_xm, dW_xp)
        WL_x = Wg[:, 1:Nx + 2, 2:Nr + 2] + 0.5 * sx[:, :-1, :]
        WR_x = Wg[:, 2:Nx + 3, 2:Nr + 2] - 0.5 * sx[:, 1:, :]
        Fx = hll_flux_normal(WL_x, WR_x, nx_x, ny_x, gamma)

        dW_rm = Wg[:, 2:Nx + 2, 1:Nr + 3] - Wg[:, 2:Nx + 2, 0:Nr + 2]
        dW_rp = Wg[:, 2:Nx + 2, 2:Nr + 4] - Wg[:, 2:Nx + 2, 1:Nr + 3]
        sr = van_leer(dW_rm, dW_rp)
        WL_r = Wg[:, 2:Nx + 2, 1:Nr + 2] + 0.5 * sr[:, :, :-1]
        WR_r = Wg[:, 2:Nx + 2, 2:Nr + 3] - 0.5 * sr[:, :, 1:]
        # Exact mirror state at r=0 symmetry axis
        W0 = W_int[:, :, 0]
        WR_r[:, :, 0] = W0
        WL_r[:, :, 0] = W0
        WL_r[2, :, 0] = -W0[2]
        Gr = hll_flux_normal(WL_r, WR_r, nx_r, ny_r, gamma)

        rho_c, u_c, v_c, p_c = W_int[0], W_int[1], W_int[2], W_int[3]
        inv_r = 1.0 / rc[None, :]
        S_axi = np.stack([
            -rho_c * v_c * inv_r,
            -rho_c * u_c * v_c * inv_r,
            -rho_c * v_c * v_c * inv_r,
            -(U_cur[3] + p_c) * v_c * inv_r
        ], axis=0)

        # Prandtl mixing-length turbulent shear-layer eddy viscosity (stabilizes KH rollup like steady RANS!)
        Ug = prim_to_cons(Wg[:, 1:Nx + 3, 1:Nr + 3], gamma)
        du_dr = np.abs(W_int[1, :, 1:] - W_int[1, :, :-1]) / dr
        nu_rad = np.zeros((Nx, Nr + 1), dtype=np.float64)
        l_mix = 0.032
        nu_rad[:, 1:-1] = (l_mix ** 2) * du_dr + 0.08
        diff_r = (nu_rad[None, :, 1:] * (Ug[:, 1:-1, 2:] - Ug[:, 1:-1, 1:-1]) -
                  nu_rad[None, :, :-1] * (Ug[:, 1:-1, 1:-1] - Ug[:, 1:-1, :-2])) / (dr * dr)

        res = (-(Fx[:, 1:, :] - Fx[:, :-1, :]) / dx
               - (Gr[:, :, 1:] - Gr[:, :, :-1]) / dr
               + S_axi + diff_r - sponge_r[None, None, :] * (U_cur - U_far))
        return res, W_int

    n_steps = 2200
    cfl = 0.48
    residuals = []
    res0 = None

    for step in range(n_steps):
        k1, W_cur = rhs(U)
        a_c = np.sqrt(gamma * W_cur[3] / W_cur[0])
        dt = cfl / float(np.max((np.abs(W_cur[1]) + a_c) / dx + (np.abs(W_cur[2]) + a_c) / dr))

        U1 = U + dt * k1
        k2, _ = rhs(U1)
        U_new = 0.5 * (U + U1 + dt * k2)

        if step % 15 == 0 or step == n_steps - 1:
            dU = (U_new - U) / dt
            l2 = [float(np.sqrt(np.mean(dU[m] ** 2))) for m in range(4)]
            if res0 is None or step <= 30:
                res0 = [max(res0[m] if res0 else 0.0, l2[m], 1e-12) for m in range(4)]
            norm_l2 = [l2[m] / res0[m] for m in range(4)]
            residuals.append((step, norm_l2))
        U = U_new

    W_fin = cons_to_prim(U, gamma)
    rho_h, u_h, v_h, p_h = W_fin[0], W_fin[1], W_fin[2], W_fin[3]

    rc_full = np.concatenate([-rc[::-1], rc])
    Xc_f, Yc_f = np.meshgrid(xc, rc_full, indexing="ij")
    rho_f = np.concatenate([rho_h[:, ::-1], rho_h], axis=1)
    u_f = np.concatenate([u_h[:, ::-1], u_h], axis=1)
    v_f = np.concatenate([-v_h[:, ::-1], v_h], axis=1)
    p_f = np.concatenate([p_h[:, ::-1], p_h], axis=1)
    T_f = p_f / (rho_f * R_GAS)
    Ma_f = np.hypot(u_f, v_f) / np.sqrt(gamma * p_f / rho_f)

    drho_dx = np.gradient(rho_f, dx, axis=0)
    drho_dr = np.gradient(rho_f, dr, axis=1)
    grad_rho = np.hypot(drho_dx, drho_dr)
    schlieren_f = np.log1p(14.0 * grad_rho / max(float(np.percentile(grad_rho, 98)), 1e-6))

    elapsed = time.perf_counter() - t0
    print(f"[Case B: Exhaust Mach Diamonds FVM] {Nx}x{2*Nr} solved in {elapsed:.2f}s | "
          f"Centerline Ma range: [{float(Ma_f[:, Nr].min()):.3f}, {float(Ma_f[:, Nr].max()):.3f}] | "
          f"Final rel residual: {residuals[-1][1][0]:.3e}")

    return {
        "Nx": Nx, "Ny": 2 * Nr, "Xc": Xc_f, "Yc": Yc_f,
        "xc": xc, "yc": rc_full,
        "rho": rho_f, "u": u_f, "v": v_f, "p": p_f, "T": T_f, "Ma": Ma_f,
        "schlieren": schlieren_f, "residuals": residuals, "p_ref": p_amb,
        "center_Ma": Ma_f[:, Nr], "center_P_ratio": p_f[:, Nr] / p_amb
    }


def write_vtk_structured_grid(filepath, title, X, Y, u, v, Ma, p_pa, rho, T, schlieren):
    nx, ny = X.shape
    n_pts = nx * ny
    with open(filepath, "w", encoding="utf-8") as f:
        f.write("# vtk DataFile Version 3.0\n")
        f.write(f"{title}\n")
        f.write("ASCII\n")
        f.write("DATASET STRUCTURED_GRID\n")
        f.write(f"DIMENSIONS {nx} {ny} 1\n")
        f.write(f"POINTS {n_pts} float\n")
        for j in range(ny):
            for i in range(nx):
                f.write(f"{X[i, j]:.5f} {Y[i, j]:.5f} 0.0\n")

        f.write(f"\nPOINT_DATA {n_pts}\n")
        f.write("VECTORS Velocity_ms float\n")
        for j in range(ny):
            for i in range(nx):
                f.write(f"{u[i, j]:.3f} {v[i, j]:.3f} 0.0\n")

        def write_scalar(name, arr):
            f.write(f"\nSCALARS {name} float 1\nLOOKUP_TABLE default\n")
            for j in range(ny):
                row = " ".join(f"{arr[i, j]:.5f}" for i in range(nx))
                f.write(row + "\n")

        write_scalar("Mach_Number", Ma)
        write_scalar("Static_Pressure_kPa", p_pa * 0.001)
        write_scalar("Density_kg_m3", rho)
        write_scalar("Static_Temperature_K", T)
        write_scalar("Numerical_Schlieren", schlieren)
    print(f"Exported ParaView VTK: {os.path.basename(filepath)} ({os.path.getsize(filepath)/1024:.1f} KB)")


def quantize_b64(arr):
    """Quantize 2D field (Nx, Ny) into compact little-endian Uint16 Base64 string (row-major [j, i])."""
    vmin = float(np.min(arr))
    vmax = float(np.max(arr))
    span = max(vmax - vmin, 1e-9)
    q = np.clip(np.round((arr.T - vmin) / span * 65535.0), 0, 65535).astype("<u2")
    return {
        "min": round(vmin, 4),
        "max": round(vmax, 4),
        "b64": base64.b64encode(q.tobytes()).decode("ascii")
    }


def main():
    out_dir = os.path.dirname(os.path.abspath(__file__))
    root_dir = os.path.dirname(out_dir)
    os.makedirs(out_dir, exist_ok=True)

    case_a = solve_case_a_transonic_cascade()
    case_b = solve_case_b_mach_diamonds()

    write_vtk_structured_grid(
        os.path.join(out_dir, "transonic_cascade_shock.vtk"),
        "AEROLAB_CFX1000_Transonic_Fan_Cascade_Euler_FVM_Ma1.42",
        case_a["Xc"], case_a["Yc"], case_a["u"], case_a["v"],
        case_a["Ma"], case_a["p"], case_a["rho"], case_a["T"], case_a["schlieren"]
    )
    write_vtk_structured_grid(
        os.path.join(out_dir, "exhaust_mach_diamonds.vtk"),
        "AEROLAB_CFX1000_Axisymmetric_Exhaust_Plume_Mach_Diamonds_RANS_FVM",
        case_b["Xc"], case_b["Yc"], case_b["u"], case_b["v"],
        case_b["Ma"], case_b["p"], case_b["rho"], case_b["T"], case_b["schlieren"]
    )

    csv_path = os.path.join(out_dir, "convergence_residuals.csv")
    with open(csv_path, "w", encoding="utf-8") as f:
        f.write("step,cascade_rho,cascade_rhou,cascade_rhov,cascade_rhoE,jet_rho,jet_rhou,jet_rhov,jet_rhoE\n")
        n_rows = max(len(case_a["residuals"]), len(case_b["residuals"]))
        for k in range(n_rows):
            sa, ra = case_a["residuals"][min(k, len(case_a["residuals"]) - 1)]
            sb, rb = case_b["residuals"][min(k, len(case_b["residuals"]) - 1)]
            step_val = sb if k < len(case_b["residuals"]) else sa
            f.write(f"{step_val},{ra[0]:.6e},{ra[1]:.6e},{ra[2]:.6e},{ra[3]:.6e},"
                    f"{rb[0]:.6e},{rb[1]:.6e},{rb[2]:.6e},{rb[3]:.6e}\n")
    print(f"Exported Residuals CSV: {os.path.basename(csv_path)} ({os.path.getsize(csv_path)/1024:.1f} KB)")

    Xn_a, Yn_a = case_a["Xn"], case_a["Yn"]
    payload = {
        "solverInfo": "2nd-Order MUSCL (Van Albada) + Roe-HLL Riemann + SSP-RK2 Conservative FVM",
        "diamonds": {
            "title": "尾喷管欠膨胀超声速马赫环 (2D 平面 Euler FVM 近似 · NPR=5.2)",
            "vtk": "cfd_fvm/exhaust_mach_diamonds.vtk",
            "nx": case_b["Nx"],
            "ny": case_b["Ny"],
            "xRange": [0.0, 5.6],
            "yRange": [-1.35, 1.35],
            "mach": quantize_b64(case_b["Ma"]),
            "press": quantize_b64(case_b["p"] / case_b["p_ref"]),
            "schlieren": quantize_b64(case_b["schlieren"]),
            "profLabel": "喷流中心线激波串定量截线 (r = 0 · 多组马赫环膨胀/压缩周期)",
            "profXLabel": "轴向无量纲距离 x / D_noz →",
            "profX": [round(float(v), 3) for v in case_b["xc"]],
            "profMa": [round(float(v), 4) for v in case_b["center_Ma"]],
            "profPr": [round(float(v), 4) for v in case_b["center_P_ratio"]],
            "residuals": [[s, [round(math.log10(max(v, 1e-14)), 3) for v in r]] for (s, r) in case_b["residuals"]]
        },
        "cascade": {
            "title": "风扇叶尖超声速通道简化模型激波系 (2D 贴体 FVM · Ma=1.42)",
            "vtk": "cfd_fvm/transonic_cascade_shock.vtk",
            "nx": case_a["Nx"],
            "ny": case_a["Ny"],
            "xRange": [-0.55, 1.75],
            "yRange": [0.0, 0.86],
            "yBot": [round(float(Yn_a[i, 0]), 4) for i in range(case_a["Nx"] + 1)],
            "yTop": [round(float(Yn_a[i, -1]), 4) for i in range(case_a["Nx"] + 1)],
            "mach": quantize_b64(case_a["Ma"]),
            "press": quantize_b64(case_a["p"] / case_a["p_ref"]),
            "schlieren": quantize_b64(case_a["schlieren"]),
            "profLabel": "通道下壁面（模拟叶片吸力面鼓包）激波跃升截线 (前缘斜激波 → P-M膨胀扇 → 尾缘再压缩激波)",
            "profXLabel": "叶片轴向弦长坐标 x / c →",
            "profX": [round(float(case_a["Xc"][i, 0]), 3) for i in range(case_a["Nx"])],
            "profMa": [round(float(case_a["Ma"][i, 0]), 4) for i in range(case_a["Nx"])],
            "profPr": [round(float(case_a["p"][i, 0] / case_a["p_ref"]), 4) for i in range(case_a["Nx"])],
            "residuals": [[s, [round(math.log10(max(v, 1e-14)), 3) for v in r]] for (s, r) in case_a["residuals"]]
        }
    }

    js_path = os.path.join(root_dir, "src_pro", "cfd_fvm_data.js")
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("// Auto-generated by cfd_fvm/solve_compressible_fvm.py (2nd-Order MUSCL-HLL FVM)\n")
        f.write("window.AeroFVMData = " + json.dumps(payload, separators=(",", ":")) + ";\n")
    print(f"Exported Web FVM Data: src_pro/cfd_fvm_data.js ({os.path.getsize(js_path)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
