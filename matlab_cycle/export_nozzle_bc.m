cd('C:\Users\HJK\Desktop\项目\涡扇发动机\matlab_cycle');
pts = {'takeoff',0,0,1; 'cruise',10668,0.8,0.85};
fid = fopen('results\07_nozzle_bc.csv','w');
fprintf(fid,'point,alt_m,Ma0,P0_Pa,T0_K,V0_ms,m_core,m_byp,f,Pt5_Pa,Tt5_K,Pt13_Pa,Tt13_K,core_choked,byp_choked,Ve_core,Ve_byp,A8_m2,A18_m2,Fcore_kN,Fbyp_kN,F_kN\n');
for i=1:2
  dp = cfx_schedule(pts{i,2},pts{i,3},pts{i,4}); r = cfx_cycle(dp);
  fprintf(fid,'%s,%g,%g,%.1f,%.2f,%.2f,%.3f,%.3f,%.5f,%.1f,%.2f,%.1f,%.2f,%d,%d,%.2f,%.2f,%.4f,%.4f,%.2f,%.2f,%.2f\n', ...
   pts{i,1},pts{i,2},pts{i,3},r.atm.P0,r.atm.T0,r.V0,r.mcore,r.mbyp,r.f,r.st.Pt(8),r.st.Tt(8),r.st.Pt(3),r.st.Tt(3), ...
   r.coreNoz.choked,r.bypNoz.choked,r.coreNoz.Ve,r.bypNoz.Ve, ...
   r.mcore*(1+r.f)/(r.coreNoz.rhoE*r.coreNoz.Ve), r.mbyp/(r.bypNoz.rhoE*r.bypNoz.Ve), r.Fcore/1e3, r.Fbyp/1e3, r.thrustKN);
end
fclose(fid); type('results\07_nozzle_bc.csv')
