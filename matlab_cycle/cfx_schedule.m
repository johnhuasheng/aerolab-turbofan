function dp = cfx_schedule(alt, Ma0, thr, B, etaC, etaT)
%CFX_SCHEDULE  油门杆位置 → 部件工作点（与网页 thermo.js 的控制规律一致）
%   换算转速 N/√θ2 决定各部件压比、换算流量和涡轮前温度；高空低温时同一油门对应更高的换算转速。
    if nargin < 4, B = 8.6; end
    if nargin < 5, etaC = 0.89; end
    if nargin < 6, etaT = 0.91; end
    atm = cfx_isa(alt);
    Tt2 = atm.T0*(1 + 0.2*Ma0^2);
    sigmaI = 0.992; if Ma0 >= 0.85, sigmaI = 0.985; end
    Pt2 = atm.P0*(Tt2/atm.T0)^3.5*sigmaI;
    theta2 = Tt2/288.15; delta2 = Pt2/101325;

    thr = min(max(thr, 0), 1);
    load = min(1.03, (0.16 + 0.84*thr^1.05)/sqrt(theta2));   % 换算转速（相对设计值）
    thrC = min(1.02, max(0, (load - 0.16)/0.84));

    dp.alt = alt; dp.Ma0 = Ma0; dp.B = B;
    dp.piFan = 1 + 0.64*load^1.35;
    dp.piLPC = 1 + 1.38*load^1.40;
    dp.piHPC = 1 + 16.5*load^1.55;
    dp.etaFan = min(0.93, etaC + 0.02);
    dp.etaLPC = etaC;
    dp.etaHPC = max(0.65, etaC - 0.01);
    dp.etaT = etaT;
    dp.Tt4 = (940 + 995*thrC^0.88)*theta2;                 % 涡轮前温度按 θ2 规划
    mCorr = 685*(0.18 + 0.82*min(1, thrC)^0.92);           % 换算流量 kg/s
    dp.mdot = mCorr*delta2/sqrt(theta2);
    dp.load = load;
end
