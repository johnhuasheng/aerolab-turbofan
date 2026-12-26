%RUN_CFX_ANALYSIS  CF-X1000 涡扇发动机 MATLAB 总体性能分析
%   1) 与网页端求解器 (thermo.js) 逐点对比复核
%   2) 油门特性：推力、耗油率随油门变化（地面 / 巡航）
%   3) 起飞与巡航状态 T-s 图
%   4) 涵道比 × 风扇压比参数研究（巡航）
%   5) 总增压比 × 涡轮前温度"地毯图"（巡航）
%   6) 速度–高度特性（最大油门推力随马赫数、高度变化）
%   结果：figures/*.png、results/*.csv
%   运行：在本文件夹中执行  run_cfx_analysis  （或 matlab -batch run_cfx_analysis）

clear; close all; clc;
here = fileparts(mfilename('fullpath')); if isempty(here), here = pwd; end
figDir = fullfile(here, 'figures'); resDir = fullfile(here, 'results');
if ~exist(figDir, 'dir'), mkdir(figDir); end
if ~exist(resDir, 'dir'), mkdir(resDir); end
set(groot, 'defaultAxesFontName', 'Microsoft YaHei', 'defaultTextFontName', 'Microsoft YaHei', ...
    'defaultAxesFontSize', 11, 'defaultLineLineWidth', 1.6);
save_fig = @(h, name) exportgraphics(h, fullfile(figDir, [name '.png']), 'Resolution', 200);

%% 1. 与网页端求解器对比复核
ref = jsondecode(fileread(fullfile(here, 'web_reference.json')));
fprintf('\n=== 1. MATLAB 与网页 thermo.js 对比 ===\n');
fprintf('%-14s %9s %9s %8s %9s %9s %8s %8s\n', '工况', 'F_web kN', 'F_mat kN', 'dF %', ...
        'SFC_web', 'SFC_mat', 'OPR', 'Tt4 K');
cmp = table();
for i = 1:numel(ref)
    p = ref(i);
    dp = cfx_schedule(p.altM, p.Ma0, p.thr);
    r = cfx_cycle(dp);
    dF = (r.thrustKN - p.thrustKN)/p.thrustKN*100;
    dS = (r.tsfc - p.tsfc)/p.tsfc*100;
    fprintf('%-14s %9.2f %9.2f %8.4f %9.3f %9.3f %8.2f %8.1f\n', p.name, p.thrustKN, r.thrustKN, dF, ...
            p.tsfc, r.tsfc, r.opr, r.st.Tt(6));
    cmp = [cmp; table(string(p.name), p.altM, p.Ma0, p.thr, p.thrustKN, r.thrustKN, dF, p.tsfc, r.tsfc, dS, ...
        r.opr, r.st.Tt(6), r.mdot, r.etaTh, r.etaP, ...
        'VariableNames', {'case','alt_m','Ma0','throttle','F_web_kN','F_matlab_kN','dF_pct', ...
        'TSFC_web','TSFC_matlab','dTSFC_pct','OPR','Tt4_K','mdot_kgs','eta_th','eta_p'})]; %#ok<AGROW>
end
writetable(cmp, fullfile(resDir, '01_web_vs_matlab.csv'), 'Encoding', 'UTF-8');
fprintf('最大推力偏差 %.2e %%，最大耗油率偏差 %.2e %%\n', max(abs(cmp.dF_pct)), max(abs(cmp.dTSFC_pct)));

%% 2. 油门特性
thr = linspace(0.15, 1, 35);
cases = {0, 0, '地面静止 (H=0, Ma=0)'; 10668, 0.80, '巡航 (H=10.7 km, Ma=0.80)'};
h = figure('Color', 'w', 'Position', [100 100 1100 420]);
T2 = table();
for k = 1:2
    F = zeros(size(thr)); S = F;
    for j = 1:numel(thr)
        r = cfx_cycle(cfx_schedule(cases{k,1}, cases{k,2}, thr(j)));
        F(j) = r.thrustKN; S(j) = r.tsfc;
    end
    subplot(1, 2, k);
    yyaxis left;  plot(thr*100, F); ylabel('推力 F / kN');
    yyaxis right; plot(thr*100, S, '--'); ylabel('耗油率 TSFC / g·kN^{-1}·s^{-1}');
    xlabel('油门 / %'); title(cases{k,3}); grid on;
    T2 = [T2; table(repmat(string(cases{k,3}), numel(thr), 1), thr'*100, F', S', ...
        'VariableNames', {'case','throttle_pct','F_kN','TSFC'})]; %#ok<AGROW>
end
sgtitle('CF-X1000 油门特性');
save_fig(h, '02_throttle_characteristics'); writetable(T2, fullfile(resDir, '02_throttle.csv'), 'Encoding', 'UTF-8');

%% 3. T-s 图
h = figure('Color', 'w', 'Position', [100 100 760 520]); hold on; grid on;
pts = {0, 0, 1.0, '起飞 (海平面, 100% 油门)', [0.85 0.2 0.1]; ...
       10668, 0.80, 0.85, '巡航 (10.7 km, Ma 0.8, 85%)', [0.1 0.35 0.8]};
for k = 1:2
    r = cfx_cycle(cfx_schedule(pts{k,1}, pts{k,2}, pts{k,3}));
    idx = [1 2 4 5 6 7 8 9];                       % 内涵路径 0-2-25-3-4-45-5-8
    plot(r.st.s(idx), r.st.Tt(idx), '-o', 'Color', pts{k,5}, 'MarkerFaceColor', pts{k,5}, ...
         'DisplayName', pts{k,4});
    plot(r.st.s([2 3]), r.st.Tt([2 3]), ':s', 'Color', pts{k,5}, 'HandleVisibility', 'off');   % 外涵 2-13
    for j = idx
        dy = 0; if j == 9, dy = -45; end   % 8 与 5 总温相同，标签错开
        text(r.st.s(j) + 15, r.st.Tt(j) + dy, r.st.id{j}, 'Color', pts{k,5}, 'FontSize', 9);
    end
end
xlabel('比熵 s - s_0 / J·kg^{-1}·K^{-1}'); ylabel('总温 T_t / K');
title('CF-X1000 内涵布雷顿循环 T-s 图（虚线为外涵风扇）'); legend('Location', 'northwest');
save_fig(h, '03_Ts_diagram');

%% 4. 涵道比 × 风扇压比（巡航，其余部件按巡航工作点）
base = cfx_schedule(10668, 0.80, 0.85);
Bs = linspace(4, 14, 41); piFs = [1.45 1.55 1.64 1.75];
h = figure('Color', 'w', 'Position', [100 100 1100 420]);
T4 = table(); cols = lines(numel(piFs));
for k = 1:numel(piFs)
    Fs = nan(size(Bs)); S = Fs;
    for j = 1:numel(Bs)
        dp = base; dp.B = Bs(j); dp.piFan = piFs(k);
        r = cfx_cycle(dp);
        if r.valid, Fs(j) = r.specificThrust; S(j) = r.tsfc; end
    end
    subplot(1, 2, 1); hold on; plot(Bs, Fs, 'Color', cols(k, :), 'DisplayName', sprintf('\\pi_{fan} = %.2f', piFs(k)));
    subplot(1, 2, 2); hold on; plot(Bs, S, 'Color', cols(k, :), 'DisplayName', sprintf('\\pi_{fan} = %.2f', piFs(k)));
    T4 = [T4; table(repmat(piFs(k), numel(Bs), 1), Bs', Fs', S', ...
        'VariableNames', {'piFan','B','specificThrust_Nskg','TSFC'})]; %#ok<AGROW>
end
subplot(1, 2, 1); xline(8.6, 'k:', '设计涵道比 8.6', 'HandleVisibility', 'off'); grid on; xlabel('涵道比 B'); ylabel('单位推力 F_s / N·s·kg^{-1}'); legend;
subplot(1, 2, 2); xline(8.6, 'k:', '设计涵道比 8.6', 'HandleVisibility', 'off'); grid on; xlabel('涵道比 B'); ylabel('耗油率 TSFC / g·kN^{-1}·s^{-1}'); legend;
sgtitle('巡航状态涵道比与风扇压比参数研究（曲线中断处：低压涡轮功率不足）');
save_fig(h, '04_bypass_ratio_study'); writetable(T4, fullfile(resDir, '04_bypass_study.csv'), 'Encoding', 'UTF-8');

%% 5. 总增压比 × 涡轮前温度地毯图（巡航）
Tt4s = 1400:100:1800; piHs = linspace(6, 22, 33);
h = figure('Color', 'w', 'Position', [100 100 760 540]); hold on; grid on;
T5 = table(); cols = parula(numel(Tt4s) + 1);
OPRgrid = nan(numel(Tt4s), numel(piHs)); FSgrid = OPRgrid; Sgrid = OPRgrid;
for k = 1:numel(Tt4s)
    for j = 1:numel(piHs)
        dp = base; dp.Tt4 = Tt4s(k); dp.piHPC = piHs(j);
        r = cfx_cycle(dp);
        if r.valid
            OPRgrid(k, j) = r.opr; FSgrid(k, j) = r.specificThrust; Sgrid(k, j) = r.tsfc;
        end
    end
    plot(FSgrid(k, :), Sgrid(k, :), 'Color', cols(k, :), 'DisplayName', sprintf('T_{t4} = %d K', Tt4s(k)));
    T5 = [T5; table(repmat(Tt4s(k), numel(piHs), 1), OPRgrid(k, :)', FSgrid(k, :)', Sgrid(k, :)', ...
        'VariableNames', {'Tt4_K','OPR','specificThrust_Nskg','TSFC'})]; %#ok<AGROW>
end
for j = 1:4:numel(piHs)                              % 等总增压比线
    plot(FSgrid(:, j), Sgrid(:, j), 'k:', 'HandleVisibility', 'off');
    jj = find(~isnan(FSgrid(:, j)), 1, 'last');
    if ~isempty(jj), text(FSgrid(jj, j) + 2, Sgrid(jj, j), sprintf('OPR %.0f', OPRgrid(jj, j)), 'FontSize', 8); end
end
r0 = cfx_cycle(base);
plot(r0.specificThrust, r0.tsfc, 'rp', 'MarkerSize', 14, 'MarkerFaceColor', 'r', 'DisplayName', '当前巡航工作点');
xlabel('单位推力 F_s / N·s·kg^{-1}'); ylabel('耗油率 TSFC / g·kN^{-1}·s^{-1}');
title('巡航状态 总增压比 × 涡轮前温度 性能地毯图（虚线：等总增压比线）'); legend('Location', 'northwest');
save_fig(h, '05_OPR_Tt4_carpet'); writetable(T5, fullfile(resDir, '05_OPR_Tt4_carpet.csv'), 'Encoding', 'UTF-8');

%% 6. 速度–高度特性（最大油门）
alts = [0 3000 6000 9000 10668 12000]; Mas = linspace(0, 0.9, 19);
h = figure('Color', 'w', 'Position', [100 100 1100 420]);
T6 = table(); cols = turbo(numel(alts) + 1);
for k = 1:numel(alts)
    F = zeros(size(Mas)); S = F;
    for j = 1:numel(Mas)
        r = cfx_cycle(cfx_schedule(alts(k), Mas(j), 1.0)); F(j) = r.thrustKN; S(j) = r.tsfc;
    end
    subplot(1, 2, 1); hold on; plot(Mas, F, 'Color', cols(k, :), 'DisplayName', sprintf('H = %.1f km', alts(k)/1000));
    subplot(1, 2, 2); hold on; plot(Mas, S, 'Color', cols(k, :), 'DisplayName', sprintf('H = %.1f km', alts(k)/1000));
    T6 = [T6; table(repmat(alts(k), numel(Mas), 1), Mas', F', S', ...
        'VariableNames', {'alt_m','Ma0','F_kN','TSFC'})]; %#ok<AGROW>
end
subplot(1, 2, 1); grid on; xlabel('飞行马赫数 Ma'); ylabel('最大推力 / kN'); legend('Location', 'eastoutside');
subplot(1, 2, 2); grid on; xlabel('飞行马赫数 Ma'); ylabel('耗油率 TSFC / g·kN^{-1}·s^{-1}'); legend('Location', 'eastoutside');
sgtitle('CF-X1000 速度–高度特性（100% 油门）');
save_fig(h, '06_altitude_mach'); writetable(T6, fullfile(resDir, '06_altitude_mach.csv'), 'Encoding', 'UTF-8');

%% 汇总
rT = cfx_cycle(cfx_schedule(0, 0, 1)); rC = cfx_cycle(base);
fprintf('\n=== 关键性能 ===\n');
fprintf('起飞：推力 %.1f kN，TSFC %.2f g/(kN·s)，总增压比 %.1f，Tt4 %.0f K，进气量 %.0f kg/s\n', ...
        rT.thrustKN, rT.tsfc, rT.opr, rT.st.Tt(6), rT.mdot);
fprintf('巡航：推力 %.1f kN，TSFC %.2f g/(kN·s)，热效率 %.1f%%，推进效率 %.1f%%，总效率 %.1f%%\n', ...
        rC.thrustKN, rC.tsfc, rC.etaTh*100, rC.etaP*100, rC.etaO*100);
fprintf('图表已保存到 %s\n', figDir);
