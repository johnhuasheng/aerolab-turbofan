function r = cfx_cycle(dp)
%CFX_CYCLE  CF-X1000 双转子分排涡扇发动机一维热力循环（设计点 / 非设计点单点计算）
%
%   r = cfx_cycle(dp) 按给定的部件参数逐截面求解布雷顿循环，返回推力、耗油率、效率和各截面参数。
%   方程与网页端 src_pro/thermo.js 中 solveCycle 完全一致，用于独立复核与参数研究。
%
%   dp 字段（单位：SI）：
%     alt     飞行高度 m            Ma0    飞行马赫数
%     B       涵道比                mdot   发动机总进气量 kg/s
%     piFan   风扇压比              piLPC  增压级压比          piHPC  高压压气机压比
%     Tt4     涡轮前总温 K
%     etaFan, etaLPC, etaHPC        压缩部件等熵效率
%     etaT                          涡轮等熵效率（低压涡轮取 etaT+0.01，与网页一致）
%
%   截面编号：0 来流, 2 进气道出口, 13 风扇外涵出口, 25 增压级出口, 3 高压压气机出口,
%            4 燃烧室出口, 45 高压涡轮出口, 5 低压涡轮出口, 8 内涵喷口, 18 外涵喷口

    c = cfx_constants();
    atm = cfx_isa(dp.alt);
    V0 = dp.Ma0 * atm.a0;

    % --- 进气道
    sigmaI = 0.992; if dp.Ma0 >= 0.85, sigmaI = 0.985; end
    Tt2 = atm.T0 * (1 + (c.gc - 1)/2 * dp.Ma0^2);
    Pt2 = atm.P0 * (Tt2/atm.T0)^(c.gc/(c.gc - 1)) * sigmaI;

    % --- 风扇（外涵）、增压级、高压压气机：等熵效率法
    k = (c.gc - 1)/c.gc;
    Pt13 = Pt2 * dp.piFan;   Tt13 = Tt2  * (1 + (dp.piFan^k - 1)/dp.etaFan);
    Pt25 = Pt2 * dp.piLPC;   Tt25 = Tt2  * (1 + (dp.piLPC^k - 1)/dp.etaLPC);
    Pt3  = Pt25 * dp.piHPC;  Tt3  = Tt25 * (1 + (dp.piHPC^k - 1)/dp.etaHPC);
    opr = Pt3 / Pt2;

    % --- 燃烧室：能量方程求油气比
    etaB = 0.992; sigmaB = 0.955;
    Tt4 = max(Tt3 + 220, dp.Tt4);
    Pt4 = Pt3 * sigmaB;
    f = max(0.002, (c.cpt*Tt4 - c.cpc*Tt3) / (etaB*c.QLH - c.cpt*Tt4));

    % --- 高压涡轮：功率平衡带动高压压气机
    etaMH = 0.99;
    dT_HPT = c.cpc*(Tt3 - Tt25) / ((1 + f)*c.cpt*etaMH);
    Tt45 = max(450, Tt4 - dT_HPT);
    trH = max(0.25, 1 - (1 - Tt45/Tt4)/dp.etaT);
    Pt45 = Pt4 * trH^(c.gt/(c.gt - 1));

    % --- 低压涡轮：功率平衡带动风扇（外涵 B 份 + 内涵 1 份）和增压级
    etaML = 0.99;
    workLP = c.cpc*(dp.B*(Tt13 - Tt2) + (Tt25 - Tt2));
    dT_LPT = workLP / ((1 + f)*c.cpt*etaML);
    Tt5raw = Tt45 - dT_LPT;
    Tt5 = max(380, Tt5raw);
    trL = max(0.22, 1 - (1 - Tt5/Tt45)/(dp.etaT + 0.01));
    Pt5raw = Pt45 * trL^(c.gt/(c.gt - 1));
    Pt5 = max(atm.P0*1.04, Pt5raw);

    % --- 收敛喷管（内涵、外涵分排）
    cn = cfx_nozzle(Pt5*0.985,  Tt5,  atm.P0, c.gt, c.cpt, 0.975, c.R);
    bn = cfx_nozzle(Pt13*0.988, Tt13, atm.P0, c.gc, c.cpc, 0.982, c.R);

    % --- 流量、推力、耗油率
    mc = dp.mdot / (1 + dp.B);  mb = dp.mdot - mc;  mf = mc * f;
    A8  = 0; if cn.Ve > 1, A8  = mc*(1 + f) / (cn.rhoE*cn.Ve); end
    A18 = 0; if bn.Ve > 1, A18 = mb / (bn.rhoE*bn.Ve); end
    Fc = mc*((1 + f)*cn.Ve - V0) + A8 *(cn.Pe - atm.P0);
    Fb = mb*(bn.Ve - V0)         + A18*(bn.Pe - atm.P0);
    F = Fc + Fb;
    tsfc = 0; if F > 500, tsfc = mf*1e6/F; end          % g/(kN·s)

    % --- 热效率、推进效率（有效排气速度 Veff = V0 + F/ṁ）
    Pfuel = mf * c.QLH;
    vEc = V0 + Fc/mc;  vEb = V0 + Fb/mb;
    Pthr = F * V0;
    KE = Pthr + 0.5*mc*(vEc - V0)^2 + 0.5*mb*(vEb - V0)^2;
    etaTh = min(0.75, max(0, KE/max(Pfuel, 1)));
    etaP = 0; if V0 > 1 && F > 0, etaP = min(1, Pthr/KE); end

    % --- 熵（相对来流），用于 T-s 图
    sC = @(T, P) c.cpc*log(T/atm.T0) - c.R*log(P/atm.P0);
    s3 = sC(Tt3, Pt3);
    s4 = s3 + c.cpt*log(Tt4/Tt3) - c.R*log(Pt4/Pt3);
    s45 = s4 + c.cpt*log(Tt45/Tt4) - c.R*log(Pt45/Pt4);
    s5 = s45 + c.cpt*log(Tt5/Tt45) - c.R*log(Pt5/Pt45);
    s8 = s5 - c.R*log(0.985);

    r.atm = atm; r.V0 = V0; r.f = f; r.opr = opr;
    r.mdot = dp.mdot; r.mcore = mc; r.mbyp = mb; r.mfuel = mf;
    r.thrustN = F; r.thrustKN = F/1000; r.Fcore = Fc; r.Fbyp = Fb;
    r.specificThrust = F/dp.mdot; r.tsfc = tsfc;
    r.etaTh = etaTh; r.etaP = etaP; r.etaO = etaTh*etaP;
    r.coreNoz = cn; r.bypNoz = bn;
    % 低压涡轮出口被限幅说明该参数组合下低压涡轮功率不足（风扇压比 × 涵道比过大），结果无物理意义
    r.valid = (Tt5raw >= 380) && (Pt5raw >= atm.P0*1.04);
    r.st.id = {'0','2','13','25','3','4','45','5','8'};
    r.st.Tt = [atm.T0 Tt2 Tt13 Tt25 Tt3 Tt4 Tt45 Tt5 Tt5];
    r.st.Pt = [atm.P0 Pt2 Pt13 Pt25 Pt3 Pt4 Pt45 Pt5 Pt5*0.985];
    r.st.s  = [0 sC(Tt2,Pt2) sC(Tt13,Pt13) sC(Tt25,Pt25) s3 s4 s45 s5 s8];
end

function c = cfx_constants()
    c.R = 287.05; c.gc = 1.40; c.gt = 1.33;
    c.cpc = c.gc*c.R/(c.gc - 1); c.cpt = c.gt*c.R/(c.gt - 1);
    c.QLH = 43.15e6;                 % 航空煤油低热值 J/kg
end

function n = cfx_nozzle(Pt, Tt, P0, g, cp, eta, R)
    piCrit = ((g + 1)/2)^(g/(g - 1));
    n.choked = Pt/P0 >= piCrit;
    if n.choked
        n.Pe = Pt/piCrit;
        Te_i = Tt*2/(g + 1);
        n.Te = Tt - eta*(Tt - Te_i);
        n.Me = 1.0;
    else
        n.Pe = P0;
        Te_i = Tt*(P0/Pt)^((g - 1)/g);
        n.Te = Tt - eta*(Tt - Te_i);
    end
    n.Ve = sqrt(max(0, 2*cp*(Tt - n.Te)));
    if ~n.choked, n.Me = n.Ve/sqrt(g*R*n.Te); end
    n.rhoE = n.Pe/(R*n.Te);
end
