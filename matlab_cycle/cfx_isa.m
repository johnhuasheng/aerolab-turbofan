function atm = cfx_isa(alt)
%CFX_ISA  国际标准大气（0–20 km）：对流层温度递减 6.5 K/km，平流层下部等温 216.65 K
    R = 287.05; g0 = 9.80665;
    h = min(max(alt, 0), 20000);
    if h <= 11000
        L = -0.0065;
        atm.T0 = 288.15 + L*h;
        atm.P0 = 101325*(atm.T0/288.15)^(-g0/(L*R));
    else
        atm.T0 = 216.65;
        atm.P0 = 22632.06*exp(-g0*(h - 11000)/(R*atm.T0));
    end
    atm.alt = h;
    atm.rho0 = atm.P0/(R*atm.T0);
    atm.a0 = sqrt(1.4*R*atm.T0);
end
