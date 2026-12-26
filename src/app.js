(function(){
'use strict';
THREE.ColorManagement.legacyMode=false;
const V3=THREE.Vector3,Q=THREE.Quaternion,AX=new V3(1,0,0),AY=new V3(0,1,0),AZ=new V3(0,0,1);
const TAU=Math.PI*2;
const qx=a=>new Q().setFromAxisAngle(AX,a),qy=a=>new Q().setFromAxisAngle(AY,a),qz=a=>new Q().setFromAxisAngle(AZ,a);
const $=id=>document.getElementById(id);
function interp(t,x){if(x<=t[0][0])return t[0][1];for(let i=1;i<t.length;i++){if(x<=t[i][0]){const a=t[i-1],b=t[i];return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);}}return t[t.length-1][1];}
const CORE=[[-3.2,.9],[-1.8,1.0],[-.4,.98],[1.7,.62],[2.0,.85],[2.9,.85],[3.2,.7],[3.8,.78],[5.5,1.0],[5.9,.95],[7.2,.7],[9,.7]];
const NAC=[[-3.9,2.1],[-3.0,2.25],[1,2.05],[4.5,1.7],[5.5,1.45],[9,1.45]];
const HUB=[[-3.0,.58],[-1.8,.52],[-.4,.5],[1.7,.5],[2.0,.45],[3.2,.5],[3.8,.55],[5.5,.62],[7,.5]];
const coreR=x=>interp(CORE,x),nacR=x=>interp(NAC,x),hubR=x=>interp(HUB,x);
const coneR=x=>{const t=(x-6.2)/2;return t<0||t>1?0:.6*Math.pow(1-Math.pow(t,1.8),.55);};

/* ================= 几何生成 ================= */
function bufGeo(pos,nor,idx){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));if(nor)g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));if(idx)g.setIndex(idx);return g;}
// 回转体：profile 为 (x,r) 闭合多边形，绕 x 轴旋转，段间法线平滑/折角保持锐利
function revolve(pr,o){o=o||{};const seg=o.seg||56,p0=o.p0||0,p1=o.p1===undefined?TAU:o.p1;
 let a=0;for(let i=0;i<pr.length;i++){const q=pr[(i+1)%pr.length];a+=pr[i][0]*q[1]-q[0]*pr[i][1];}
 if(a<0)pr=pr.slice().reverse();
 const n=pr.length,sn=[];
 for(let i=0;i<n;i++){const A=pr[i],B=pr[(i+1)%n];const dx=B[0]-A[0],dr=B[1]-A[1],L=Math.hypot(dx,dr)||1;sn.push([dr/L,-dx/L,L]);}
 const norm=(u,v)=>{const x=u[0]+v[0],y=u[1]+v[1],l=Math.hypot(x,y)||1;return[x/l,y/l];};
 const pos=[],nor=[],idx=[];let vi=0;
 for(let i=0;i<n;i++){const s=sn[i];if(s[2]<1e-6)continue;const pv=sn[(i+n-1)%n],nx=sn[(i+1)%n];
  const nA=(pv[2]>1e-6&&s[0]*pv[0]+s[1]*pv[1]>.8)?norm(s,pv):[s[0],s[1]];
  const nB=(nx[2]>1e-6&&s[0]*nx[0]+s[1]*nx[1]>.8)?norm(s,nx):[s[0],s[1]];
  const A=pr[i],B=pr[(i+1)%n];const base=vi;
  for(let j=0;j<=seg;j++){const f=p0+(p1-p0)*j/seg,c=Math.cos(f),s2=Math.sin(f);
   pos.push(A[0],A[1]*c,A[1]*s2);nor.push(nA[0],nA[1]*c,nA[1]*s2);
   pos.push(B[0],B[1]*c,B[1]*s2);nor.push(nB[0],nB[1]*c,nB[1]*s2);vi+=2;}
  for(let j=0;j<seg;j++){const a0=base+j*2,b0=a0+1,c0=a0+2,d0=a0+3;idx.push(a0,b0,c0,b0,d0,c0);}}
 return bufGeo(pos,nor,idx);}
// 翼型叶片：根部在原点，沿 +y 展向，弦向 x，厚度 z
function blade(p){const nS=p.ns||8,N=14,M=2*N;const pos=[],idx=[];
 const prof=[];for(let i=0;i<=N;i++){const xc=(1-Math.cos(Math.PI*i/N))/2;const yt=5*p.t*(.2969*Math.sqrt(xc)-.126*xc-.3516*xc*xc+.2843*xc*xc*xc-.1015*Math.pow(xc,4));const yc=p.cam*4*xc*(1-xc);prof.push([xc,yc,yt]);}
 const ring=[];for(let i=0;i<=N;i++)ring.push([prof[i][0],prof[i][1]+prof[i][2]]);for(let i=N-1;i>=1;i--)ring.push([prof[i][0],prof[i][1]-prof[i][2]]);
 for(let j=0;j<nS;j++){const fr=j/(nS-1),ch=p.c0+(p.c1-p.c0)*fr,tw=p.tw0+(p.tw1-p.tw0)*fr,sw=(p.sweep||0)*fr*fr,ct=Math.cos(tw),st=Math.sin(tw);
  for(let i=0;i<M;i++){const u=(ring[i][0]-.45)*ch+sw,v=ring[i][1]*ch;pos.push(u*ct+v*st,p.span*fr,-u*st+v*ct);}}
 const sideIdx=[];for(let j=0;j<nS-1;j++)for(let i=0;i<M;i++){const a=j*M+i,b=j*M+(i+1)%M,c=(j+1)*M+i,d=(j+1)*M+(i+1)%M;sideIdx.push(a,c,b,b,c,d);}
 // 叶尖封盖（独立顶点）
 const tipBase=pos.length/3,j=nS-1;let cx=0,cz=0;for(let i=0;i<M;i++){cx+=pos[(j*M+i)*3];cz+=pos[(j*M+i)*3+2];}cx/=M;cz/=M;
 for(let i=0;i<M;i++)pos.push(pos[(j*M+i)*3],pos[(j*M+i)*3+1],pos[(j*M+i)*3+2]);pos.push(cx,p.span,cz);
 const capIdx=[];for(let i=0;i<M;i++)capIdx.push(tipBase+i,tipBase+M,tipBase+(i+1)%M);
 let all=sideIdx.concat(capIdx);
 let g=bufGeo(pos,null,all);g.computeVertexNormals();
 // 朝向检查：侧面法线应远离截面中心
 const nr=g.attributes.normal,mid=Math.floor(nS/2);let s=0;let mx=0,mz=0;for(let i=0;i<M;i++){mx+=pos[(mid*M+i)*3];mz+=pos[(mid*M+i)*3+2];}mx/=M;mz/=M;
 for(let i=0;i<M;i++){const k=mid*M+i;s+=nr.getX(k)*(pos[k*3]-mx)+nr.getZ(k)*(pos[k*3+2]-mz);}
 if(s<0){for(let i=0;i<all.length;i+=3){const t=all[i+1];all[i+1]=all[i+2];all[i+2]=t;}g=bufGeo(pos,null,all);g.computeVertexNormals();}
 return g;}
function discProfile(w,rh,rb){const rm=rh-.06;
 if(rm-rb<.12)return[[-w/2,rb],[-w/2,rh],[w/2,rh],[w/2,rb]];
 const tw=w*.22;return[[-w/2,rh],[w/2,rh],[w/2,rm],[tw/2,rm-.05],[tw/2,rb+.09],[w*.4,rb+.09],[w*.4,rb],[-w*.4,rb],[-w*.4,rb+.09],[-tw/2,rb+.09],[-tw/2,rm-.05],[-w/2,rm]];}
function shellProfile(x0,x1,ro,ri,fl,lip){const pr=[],S=7,fw=.07;
 if(lip){const R=(ro(x0+.1)-ri(x0+.1))/2,cx=x0+.1,rm=ri(cx)+R;
  for(let t=0;t<=Math.PI;t+=Math.PI/8)pr.push([cx-R*Math.sin(t),rm-R*Math.cos(t)]);
  pr.splice(pr.length,0);}
 else{pr.push([x0,ri(x0)],[x0,ro(x0)+fl],[x0+fw,ro(x0)+fl]);}
 const xs=lip?x0+.1:x0+fw;for(let i=0;i<=S;i++){const x=xs+(x1-fw-xs)*i/S;pr.push([x,ro(x)]);}
 pr.push([x1-fw,ro(x1)+fl],[x1,ro(x1)+fl],[x1,ri(x1)]);
 for(let i=S;i>=0;i--){const x=(lip?x0+.1:x0)+(x1-(lip?x0+.1:x0))*i/S;pr.push([x,ri(x)]);}
 return pr;}
const gc={};const G=(k,f)=>gc[k]||(gc[k]=f());

/* ================= 数据 ================= */
const GROUPS=[
{id:'fan',name:'风扇与进口导叶',color:0xdfe6ee,ex:-2.8,er:.4,metal:1,rough:.22,mat:'钛合金 Ti-6Al-4V（空心宽弦）',temp:'−40 ~ 120 ℃',desc:'风扇是涡扇发动机最前端的大直径转子，由低压涡轮经低压轴驱动。它吸入大量空气，其中大部分经外涵道直接排出，贡献约 70%–80% 的推力；小部分进入内涵道供核心机使用。外涵出口导叶用于消除气流旋流并整流。'},
{id:'lpc',name:'低压压气机',color:0x93b4d4,ex:-1.6,er:.45,metal:.95,rough:.3,mat:'钛合金 / 不锈钢',temp:'20 ~ 180 ℃',desc:'低压压气机（增压级）由低压转子驱动（N1），对进入核心机的空气做初步压缩，压比约 1.5–2.5，并把气流平顺送入高压压气机。'},
{id:'hpc',name:'高压压气机',color:0x6fa6bf,ex:-.5,er:.45,metal:.95,rough:.32,mat:'钛合金（前级）/ 镍基合金（后级）',temp:'180 ~ 650 ℃',desc:'高压压气机由高压涡轮经高压轴驱动（N2）。多级轴流叶栅逐级压缩，总压比可达 20–40；通道逐级收缩，使空气密度不断增大。后几级叶片很短，对叶尖间隙极其敏感。'},
{id:'comb',name:'环形燃烧室',color:0xd9885a,ex:.9,er:.55,metal:.8,rough:.35,mat:'镍基高温合金 + 热障涂层',temp:'最高 ~1700 ℃',desc:'高压空气与喷油嘴喷出的燃油混合燃烧。环形火焰筒由内外衬与头部涡流器组成，燃油经环形油路与 16 根喷油杆分配到各喷嘴，外部掺混孔使燃气降温后进入涡轮。'},
{id:'hpt',name:'高压涡轮',color:0x5f6b7d,ex:1.9,er:.5,metal:1,rough:.28,mat:'单晶镍基合金（气膜冷却）',temp:'1200 ~ 1600 ℃',desc:'高温高压燃气在导向叶片中加速，再在涡轮叶片中膨胀做功，推动高压涡轮高速旋转，并通过高压轴驱动高压压气机。叶片采用单晶合金和复杂内冷通道。'},
{id:'lpt',name:'低压涡轮',color:0x8a96a8,ex:3.0,er:.5,metal:1,rough:.3,mat:'镍基合金 / 钛铝金属间化合物',temp:'600 ~ 1000 ℃',desc:'低压涡轮多级串联，继续从燃气中提取能量，通过同心的低压轴驱动前方风扇与低压压气机（N1）。'},
{id:'shaft',name:'同心轴与轴承',color:0xe0b85a,ex:0,er:0,metal:1,rough:.2,mat:'高强度合金钢（M50 / 300M）',temp:'80 ~ 250 ℃',desc:'低压轴穿过空心的高压轴，两者同心但转速不同。球轴承承担轴向推力，滚柱轴承承担径向载荷，由滑油喷射润滑冷却。'},
{id:'case',name:'机匣与短舱',color:0xf3f6f9,ex:0,er:1.7,metal:.25,rough:.42,mat:'复合材料 / 铝合金 / 钛合金',temp:'−50 ~ 600 ℃',desc:'短舱形成进气道与外涵道，核心机匣包容旋转部件并承受压力载荷，法兰螺栓连接各段机匣。点击“剖视”可沿视线方向剖开机匣观察内部。'},
{id:'noz',name:'尾喷管与尾锥',color:0xaeb8c4,ex:4.2,er:.5,metal:.9,rough:.34,mat:'钛合金 / 陶瓷基复合材料',temp:'500 ~ 700 ℃',desc:'尾锥与排气喷口使燃气加速排出，产生剩余推力。锯齿形喷口（Chevron）可促进冷热气流掺混，降低喷流噪声。'},
{id:'pipe',name:'外部管路与附件',color:0xe8742c,ex:0,er:2.0,metal:.35,rough:.4,mat:'不锈钢管 / 编织软管',temp:'−40 ~ 200 ℃',desc:'外部管路包括滑油、燃油、液压与引气管路，附件齿轮箱驱动发电机、燃油泵与液压泵，保障发动机与飞机系统运行。'}
];
const gById={};GROUPS.forEach((g,i)=>{g.i=i;gById[g.id]=g;g.parts=[];g.subs=[];g.subMap={};});
const parts=[];
function add(gid,sub,name,geo,pos,quat,o){o=o||{};const g=gById[gid];
 let s=g.subMap[sub];if(!s){s={name:sub,g,parts:[]};g.subMap[sub]=s;g.subs.push(s);}
 const col=new THREE.Color(o.color!==undefined?o.color:g.color);if(o.shade)col.multiplyScalar(o.shade);
 const p={g,sub:s,name,geo,pos,quat:quat||new Q(),spin:o.spin||null,th:o.th||0,ex:g.ex+(o.dx||0),er:g.er*(o.erk===undefined?1:o.erk),col,idx:parts.length,flatQ:new Q(),flatP:new V3(),flatS:1,axial:!!o.axial,info:o.info||''};
 parts.push(p);g.parts.push(p);s.parts.push(p);return p;}
function radial(gid,sub,name,geo,x,r,th,o){o=o||{};const q=qx(th);const pos=new V3(0,r,0).applyQuaternion(q);pos.x=x;
 return add(gid,sub,name,geo,pos,o.q?q.clone().multiply(o.q):q,Object.assign({th},o));}
function onAxis(gid,sub,name,geo,x,o){o=o||{};return add(gid,sub,name,geo,new V3(x,0,0),new Q(),Object.assign({axial:true},o));}
function bladeRow(gid,sub,label,x,n,hub,span,bp,spin,dx,shade,phase){const geo=G(sub+'|'+span.toFixed(3)+'|'+JSON.stringify(bp),()=>blade(Object.assign({span},bp)));
 for(let i=0;i<n;i++){const th=(i+(phase||0))/n*TAU;radial(gid,sub,label+' '+(i+1),geo,x,hub-.02,th,{spin,dx,shade});}}
const flanges=[];

/* ---- 风扇 ---- */
{const sp=(()=>{const pr=[];for(let i=0;i<=14;i++){const t=i/14,x=-3.95+.95*t;pr.push([x,.62*Math.sqrt(Math.max(0,1-Math.pow((x+3.0)/.95,2)))]);}pr.push([-3.0,0]);return pr;})();
 onAxis('fan','风扇整流罩（鼻锥）','风扇整流罩',G('spinner',()=>revolve(sp)),0,{spin:'n1',shade:1.05,dx:-.25});
 onAxis('fan','风扇盘','风扇盘',G('fandisc',()=>revolve([[-3.15,.12],[-3.15,.5],[-3.05,.62],[-2.85,.62],[-2.75,.5],[-2.55,.4],[-2.55,.12]])),0,{spin:'n1',shade:.95});
 onAxis('fan','风扇盘','风扇盘后锥',G('fancone',()=>revolve([[-2.55,.12],[-2.55,.42],[-2.2,.34],[-2.2,.12]])),0,{spin:'n1',shade:.85,dx:.15});
 bladeRow('fan','风扇叶片','风扇叶片',-3.0,22,.6,1.42,{c0:.5,c1:.78,t:.075,cam:.05,tw0:1.0,tw1:.35,sweep:.3},'n1',0,1);
 const o0=coreR(-2.15);bladeRow('fan','外涵出口导叶','外涵出口导叶',-2.15,44,o0,nacR(-2.15)-o0+.02,{c0:.3,c1:.3,t:.09,cam:.1,tw0:-.2,tw1:-.2},null,-.1,.95);}
/* ---- 低压压气机 ---- */
for(let s=0;s<3;s++){const x=-1.95+.42*s,xs=x+.21,h=hubR(x),h2=hubR(xs);
 onAxis('lpc','第'+(s+1)+'级 转子盘','LPC 第'+(s+1)+'级转子盘',G('lpcD'+s,()=>revolve(discProfile(.15,h,.17))),x,{spin:'n1',dx:s*.12,shade:.9});
 bladeRow('lpc','第'+(s+1)+'级 转子叶片','LPC 第'+(s+1)+'级转子叶片',x,28,h,coreR(x)-h-.025,{c0:.2,c1:.17,t:.08,cam:.07,tw0:.9,tw1:.45},'n1',s*.12);
 bladeRow('lpc','第'+(s+1)+'级 静子叶片','LPC 第'+(s+1)+'级静子叶片',xs,28,h2,coreR(xs)-h2,{c0:.15,c1:.15,t:.08,cam:.08,tw0:-.6,tw1:-.3},null,s*.12,.85);}
/* ---- 高压压气机 ---- */
for(let s=0;s<6;s++){const x=-.55+.36*s,xs=x+.18,h=hubR(x),h2=hubR(xs);
 onAxis('hpc','第'+(s+1)+'级 转子盘','HPC 第'+(s+1)+'级转子盘',G('hpcD'+s,()=>revolve(discProfile(.11,h,.27))),x,{spin:'n2',dx:s*.14,shade:.9});
 bladeRow('hpc','第'+(s+1)+'级 转子叶片','HPC 第'+(s+1)+'级转子叶片',x,32,h,coreR(x)-h-.02,{c0:.12,c1:.1,t:.08,cam:.07,tw0:.9,tw1:.5},'n2',s*.14);
 bladeRow('hpc','第'+(s+1)+'级 静子叶片','HPC 第'+(s+1)+'级静子叶片',xs,32,h2,coreR(xs)-h2,{c0:.1,c1:.1,t:.08,cam:.08,tw0:-.6,tw1:-.35},null,s*.14,.85);}
/* ---- 燃烧室 ---- */
{const L=(a,b)=>[[2.02,a],[3.08,a],[3.08,b],[2.02,b]];
 onAxis('comb','火焰筒','内衬',G('linI',()=>revolve([[2.1,.5],[3.08,.46],[3.08,.5],[2.1,.54]])),0,{shade:1});
 onAxis('comb','火焰筒','外衬',G('linO',()=>revolve([[2.1,.78],[3.08,.7],[3.08,.74],[2.1,.82]])),0,{shade:.95});
 onAxis('comb','火焰筒','头部隔板',G('dome',()=>revolve([[2.0,.5],[2.0,.82],[2.1,.82],[2.1,.5]])),0,{shade:.85,dx:-.2});
 onAxis('comb','燃油总管','环形燃油总管',G('manifold',()=>new THREE.TorusGeometry(.98,.025,10,72).rotateY(Math.PI/2)),1.88,{shade:1,dx:-.3,erk:1.3,color:0xc83a2e});
 const swirl=G('swirl',()=>revolve([[-.07,.05],[-.07,.1],[.07,.13],[.07,.05]],{seg:20}));
 const stem=G('stem',()=>new THREE.CylinderGeometry(.022,.022,.4,10).translate(0,.2,0));
 for(let i=0;i<16;i++){const th=i/16*TAU;
  radial('comb','头部涡流器','头部涡流器 '+(i+1),swirl,1.98,.66,th,{dx:-.2,shade:1.05});
  radial('comb','喷油嘴供油支路','喷油嘴供油支路 '+(i+1),stem,1.92,.64,th,{dx:-.3,color:0xb3b8c0,erk:1.4});}
 const hole=G('plug',()=>new THREE.CylinderGeometry(.035,.035,.1,8));
 for(let i=0;i<8;i++){const th=(i+.5)/8*TAU;radial('comb','点火器与掺混栓','掺混栓 '+(i+1),hole,2.9,.78,th,{shade:.85});}
 for(let i=0;i<2;i++)radial('comb','点火器与掺混栓','点火器 '+(i+1),stem,2.2,.8,(i*2+1)*Math.PI/4+.4,{dx:-.1,color:0xd2d6dc});}
/* ---- 高压涡轮 ---- */
for(let s=0;s<2;s++){const xn=3.1+.48*s,xr=xn+.23,h=hubR(xn),h2=hubR(xr);
 bladeRow('hpt','第'+(s+1)+'级 导向叶片','HPT 第'+(s+1)+'级导向叶片',xn,24,h+.04,coreR(xn)-h-.04,{c0:.17,c1:.19,t:.14,cam:.22,tw0:.6,tw1:.4},null,s*.16,.9);
 onAxis('hpt','第'+(s+1)+'级 涡轮盘','HPT 第'+(s+1)+'级涡轮盘',G('hptD'+s,()=>revolve(discProfile(.17,h2+.02,.27))),xr,{spin:'n2',dx:s*.16,shade:.9});
 bladeRow('hpt','第'+(s+1)+'级 涡轮叶片','HPT 第'+(s+1)+'级涡轮叶片',xr,32,h2+.02,coreR(xr)-h2-.045,{c0:.15,c1:.15,t:.14,cam:.28,tw0:-.7,tw1:-.35},'n2',s*.16);}
/* ---- 低压涡轮 ---- */
for(let s=0;s<3;s++){const xn=4.22+.56*s,xr=xn+.26,h=hubR(xn),h2=hubR(xr);
 bladeRow('lpt','第'+(s+1)+'级 导向叶片','LPT 第'+(s+1)+'级导向叶片',xn,30,h,coreR(xn)-h,{c0:.2,c1:.22,t:.13,cam:.2,tw0:.6,tw1:.4},null,s*.18,.9);
 onAxis('lpt','第'+(s+1)+'级 涡轮盘','LPT 第'+(s+1)+'级涡轮盘',G('lptD'+s,()=>revolve(discProfile(.17,h2+.02,.17))),xr,{spin:'n1',dx:s*.18,shade:.9});
 bladeRow('lpt','第'+(s+1)+'级 涡轮叶片','LPT 第'+(s+1)+'级涡轮叶片',xr,34,h2+.02,coreR(xr)-h2-.045,{c0:.2,c1:.22,t:.13,cam:.24,tw0:-.7,tw1:-.4},'n1',s*.18);}
/* ---- 轴与轴承 ---- */
onAxis('shaft','低压轴','低压轴',G('lpShaft',()=>revolve([[-3.05,0],[-3.05,.14],[5.9,.14],[5.9,0]],{seg:36})),0,{spin:'n1',shade:1.05});
onAxis('shaft','高压轴','高压轴',G('hpShaft',()=>revolve([[-.75,.2],[-.75,.27],[3.95,.27],[3.95,.2]],{seg:48})),0,{spin:'n2',shade:.95,dx:.05});
[[-2.75,.14,'n1','LP 推力球轴承'],[-.85,.27,'n2','HP 前球轴承'],[1.75,.27,'n2','HP 中间轴承'],[4.0,.27,'n2','HP 后滚柱轴承'],[5.75,.14,'n1','LP 后滚柱轴承']].forEach((b,k)=>{
 const x=b[0],ri=b[1],sp=b[2],nm=b[3],gi=.065,ro=ri+gi*2+.045;
 onAxis('shaft','轴承','轴承内圈 '+nm,G('bi'+k,()=>revolve([[-.1,ri],[-.1,ri+.03],[.1,ri+.03],[.1,ri]],{seg:40})),x,{spin:sp,shade:.9});
 onAxis('shaft','轴承','轴承外圈 '+nm,G('bo'+k,()=>revolve([[-.1,ro-.03],[-.1,ro],[.1,ro],[.1,ro-.03]],{seg:40})),x,{shade:.8});
 const ball=G('ball',()=>new THREE.SphereGeometry(gi,14,10));
 for(let i=0;i<12;i++){const th=i/12*TAU;radial('shaft','轴承','滚珠 '+nm+' '+(i+1),ball,x,ri+.03+gi,th,{spin:sp,shade:1.15});}});
/* ---- 机匣与短舱 ---- */
const nacStations=[-3.9,-2.2,-.5,1.2,2.9,4.6,5.5],coreStations=[-1.95,-.95,.05,1.05,1.9,3.1,4.0,5.0,6.0];
{const nac=0.1;
 for(let k=0;k<nacStations.length-1;k++){const x0=nacStations[k],x1=nacStations[k+1];
  const geo=[];for(let q=0;q<4;q++)geo.push(revolve(shellProfile(x0,x1,x=>nacR(x)+nac,x=>nacR(x),.12,k===0),{seg:20,p0:q*TAU/4,p1:(q+1)*TAU/4}));
  for(let q=0;q<4;q++)add('case','短舱 '+(k+1)+'段','短舱 第'+(k+1)+'段 '+(q+1)+'/4',geo[q],new V3(),new Q(),{th:(q+.5)*TAU/4,dx:(k-3)*.18,shade:.97+(q%2)*.03,cut:true});
  if(k>0)flanges.push({x:x0,r:nacR(x0)+nac+.06,rad:.12,dx:(k-3)*.18,er:1});}
 for(let k=0;k<coreStations.length-1;k++){const x0=coreStations[k],x1=coreStations[k+1];
  for(let q=0;q<4;q++)add('case','核心机匣 '+(k+1)+'段','核心机匣 第'+(k+1)+'段 '+(q+1)+'/4',revolve(shellProfile(x0,x1,x=>coreR(x)+.05,x=>coreR(x),.09,false),{seg:20,p0:q*TAU/4,p1:(q+1)*TAU/4}),new V3(),new Q(),{th:(q+.5)*TAU/4,erk:.45,dx:(k-4)*.12,shade:.88+(q%2)*.05,color:0xcfd6de,cut:true});
  flanges.push({x:x0,r:coreR(x0)+.05+.045,rad:.09,dx:(k-4)*.12,er:.45});}
 flanges.push({x:coreStations[coreStations.length-1],r:coreR(6)+.095,rad:.09,dx:4*.12,er:.45});
 add('case','挂架','发动机挂架',G('pylon',()=>new THREE.BoxGeometry(3.4,1.1,.12)),new V3(.5,1.52,0),new Q().setFromAxisAngle(AZ,-.0),{th:0,erk:1.1,color:0xdfe4ea});}
/* ---- 尾喷管 ---- */
{const nm=x=>coreR(x);
 for(let q=0;q<4;q++)add('noz','排气喷管','排气喷管 '+(q+1)+'/4',revolve(shellProfile(6.0,7.0,x=>nm(x)+.04,x=>nm(x),.0,false),{seg:20,p0:q*TAU/4,p1:(q+1)*TAU/4}),new V3(),new Q(),{th:(q+.5)*TAU/4,erk:.35,shade:.95,cut:true});
 const cone=[[6.2,0],[6.2,.6]];for(let i=1;i<=20;i++){const t=i/20,x=6.2+2*t;cone.push([x,.6*Math.pow(1-Math.pow(t,1.8),.55)]);}
 onAxis('noz','尾锥','尾锥',G('tail',()=>revolve(cone,{seg:48})),0,{shade:.9,dx:.2});
 const strut=G('strut',()=>blade({span:.3,c0:.3,c1:.3,t:.1,cam:0,tw0:0,tw1:0,ns:4}));
 for(let i=0;i<6;i++){const th=i/6*TAU+.3;radial('noz','排气支板','排气支板 '+(i+1),strut,6.35,.58,th,{shade:.95,dx:.1});}
 const shp=new THREE.Shape();shp.moveTo(0,-.07);shp.lineTo(.42,0);shp.lineTo(0,.07);shp.lineTo(0,-.07);
 const chev=G('chev',()=>new THREE.ExtrudeGeometry(shp,{depth:.018,bevelEnabled:false}).rotateX(Math.PI/2).translate(0,.009,0));
 for(let i=0;i<18;i++){const th=i/18*TAU;radial('noz','锯齿喷口','核心喷口锯齿 '+(i+1),chev,7.0,nm(7.0)+.03,th,{shade:1.05,dx:.25});}
 for(let i=0;i<20;i++){const th=i/20*TAU;radial('case','外涵喷口锯齿','外涵喷口锯齿 '+(i+1),G('chev2',()=>new THREE.ExtrudeGeometry(shp,{depth:.018,bevelEnabled:false}).rotateX(Math.PI/2).scale(1.2,1,1.5).translate(0,.009,0)),5.5,nacR(5.5)+.05,th,{shade:1.0,dx:.4,erk:1.1});}}
/* ---- 管路与附件 ---- */
{const cols=[0xe8742c,0x2c7be8,0xf0b92a,0xd8453a,0xb7bec7];
 for(let i=0;i<14;i++){const th=(i/14)*TAU+.2,xa=-1.5+(i%5)*.2,xb=xa+1.3+(i%3)*.8;
  const pts=[];const f=(x)=>coreR(x)+.14+(i%2)*.05;
  [[xa-.25,.45],[xa,0],[xa+(xb-xa)*.35,0],[xa+(xb-xa)*.7,0],[xb,0],[xb+.2,.5]].forEach(a=>{const r=f(a[0])-a[1]*(a[1]>0?.18:0)*0;const rr=a[1]>0?coreR(a[0])+.02:r;const ang=th+(a[1]>0?0:0);pts.push(new V3(a[0],Math.cos(ang)*rr,Math.sin(ang)*rr));});
  const geo=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),48,.02+(i%3)*.004,8);
  add('pipe','外部管路','外部管路 '+(i+1),geo,new V3(),new Q(),{th,color:cols[i%5],shade:1});
  const cG=G('clamp',()=>new THREE.TorusGeometry(.04,.012,8,16).rotateY(Math.PI/2));
  [.35,.65].forEach((u,j)=>{const x=xa+(xb-xa)*u,r=f(x);add('pipe','管夹','管夹 '+(i+1)+'-'+(j+1),cG,new V3(x,Math.cos(th)*r,Math.sin(th)*r),new Q(),{th,color:0xc9d0d8,shade:.95});});}
 add('pipe','附件齿轮箱','附件齿轮箱',G('agb',()=>new THREE.BoxGeometry(1.2,.3,.55)),new V3(-1.15,-(coreR(-1.15)+.25),0),new Q(),{th:Math.PI,color:0x8d99a8});
 add('pipe','附件齿轮箱','发电机',G('gen',()=>new THREE.CylinderGeometry(.17,.17,.5,24).rotateX(Math.PI/2)),new V3(-.35,-(coreR(-.35)+.36),0),new Q(),{th:Math.PI,color:0x4a5668});
 add('pipe','附件齿轮箱','燃油泵',G('pump',()=>new THREE.BoxGeometry(.4,.26,.3)),new V3(-1.95,-(coreR(-1.95)+.25),0),new Q(),{th:Math.PI,color:0x2c7be8});}
/* ---- 法兰螺栓（补足 1,382 个零件）---- */
{const TARGET=1382,rem=TARGET-parts.length;if(rem>0){const per=Math.floor(rem/flanges.length);let extra=rem-per*flanges.length;
 const bolt=G('bolt',()=>new THREE.CylinderGeometry(.022,.022,.13,6).rotateZ(Math.PI/2));
 flanges.forEach((f,k)=>{const n=per+(k<extra?1:0);for(let i=0;i<n;i++){const th=(i+.5)/n*TAU;
  radial('case','法兰螺栓','法兰螺栓 '+(k+1)+'-'+(i+1),bolt,f.x,f.r,th,{dx:f.dx,erk:f.er/1.7*1,shade:.8,color:0x8c96a3});}});}}
$('cnt').textContent='零件总数 '+parts.length.toLocaleString();

/* ================= 平铺布局 ================= */
const S0={flatH:10};
(function(){const W=26;let cursorY=0;const rowsOut=[];
 GROUPS.forEach(g=>{cursorY-=.35;g.subs.forEach(s=>{
  let dmax=.05;s.parts.forEach(p=>{p.geo.boundingBox||p.geo.computeBoundingBox();const bb=p.geo.boundingBox;p.bbc=bb.getCenter(new V3());p.bbd=bb.getSize(new V3()).length();dmax=Math.max(dmax,p.bbd);});
  const sc=Math.min(1,1.25/dmax),cell=Math.max(dmax*sc,.14)*1.14,per=Math.max(1,Math.floor(W/cell));
  s.parts.forEach((p,i)=>{const r=Math.floor(i/per),c=i%per,cnt=Math.min(per,s.parts.length-r*per);
   const x=(c-(cnt-1)/2)*cell,y=cursorY-r*cell;
   p.flatS=sc;p.flatQ.copy(p.axial?qy(1.15).multiply(qx(.2)):qy(.35).multiply(qx(.25)));
   const off=p.bbc.clone().multiplyScalar(sc).applyQuaternion(p.flatQ);p.flatP.set(x-off.x,y-off.y,-off.z);});
  cursorY-=Math.ceil(s.parts.length/Math.min(Math.max(1,Math.floor(W/cell)),s.parts.length))*cell+.12;});});
 const H=-cursorY,off=H/2;parts.forEach(p=>p.flatP.y+=off);S0.flatH=H;})();

/* ================= 渲染场景 ================= */
const cv=$('gl');
const renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight);
renderer.outputEncoding=THREE.sRGBEncoding;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
renderer.localClippingEnabled=true;
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(38,innerWidth/innerHeight,.1,200);
// 环境光照：软箱房间
(function(){const env=new THREE.Scene();
 env.add(new THREE.Mesh(new THREE.BoxGeometry(40,20,40),new THREE.MeshBasicMaterial({color:new THREE.Color(.55,.6,.68),side:THREE.BackSide})));
 const panel=(w,h,pos,rot,c)=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({color:new THREE.Color(c,c,c*1.02),side:THREE.DoubleSide}));m.position.copy(pos);m.rotation.set(rot[0],rot[1],rot[2]);env.add(m);};
 panel(18,7,new V3(0,9.5,0),[Math.PI/2,0,0],9);panel(5,12,new V3(-17,3,3),[0,Math.PI/2,0],5);panel(5,12,new V3(17,3,-3),[0,Math.PI/2,0],5);panel(20,3,new V3(0,2,-19),[0,0,0],3.5);panel(12,2,new V3(0,-9,5),[Math.PI/2,0,0],1.5);
 const pm=new THREE.PMREMGenerator(renderer);scene.environment=pm.fromScene(env,.03).texture;})();
const dl=new THREE.DirectionalLight(0xffffff,1.1);dl.position.set(6,10,9);scene.add(dl);
const dl2=new THREE.DirectionalLight(0xbfd8ff,.5);dl2.position.set(-8,3,-6);scene.add(dl2);
scene.add(new THREE.HemisphereLight(0xffffff,0xb8c4d2,.45));
// 地面柔影
const blob=(()=>{const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');const g=x.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,'rgba(20,40,70,.42)');g.addColorStop(.5,'rgba(20,40,70,.16)');g.addColorStop(1,'rgba(20,40,70,0)');x.fillStyle=g;x.fillRect(0,0,256,256);
 const m=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthWrite:false}));m.rotation.x=-Math.PI/2;m.position.set(1.6,-3.1,0);m.scale.set(20,6.5,1);m.renderOrder=-1;scene.add(m);return m;})();
// 材质与实例
const mats={};GROUPS.forEach(g=>{mats[g.id]=new THREE.MeshStandardMaterial({color:0xffffff,metalness:g.metal,roughness:g.rough,envMapIntensity:1.1,side:THREE.DoubleSide});});
const clipPlane=new THREE.Plane(new V3(0,0,-1),0);
const meshes=[],byGeo=new Map();
parts.forEach(p=>{let a=byGeo.get(p.geo.uuid+p.g.id);if(!a){a=[];byGeo.set(p.geo.uuid+p.g.id,a);}a.push(p);});
byGeo.forEach(list=>{const p0=list[0],m=new THREE.InstancedMesh(p0.geo,mats[p0.g.id],list.length);m.frustumCulled=false;m.userData.parts=list;
 list.forEach((p,i)=>{p.mesh=m;p.inst=i;m.setColorAt(i,p.col);});scene.add(m);meshes.push(m);});
const CUTG=['case','noz'];

// 气流线
const NL=1400,lp=new Float32Array(NL*6),lc=new Float32Array(NL*6),ld=[];
for(let i=0;i<NL;i++)ld.push({x:-5+Math.random()*14,u:Math.random(),ph:Math.random()*TAU,v:.75+Math.random()*.5});
const lg=new THREE.BufferGeometry();lg.setAttribute('position',new THREE.BufferAttribute(lp,3));lg.setAttribute('color',new THREE.BufferAttribute(lc,3));
const lines=new THREE.LineSegments(lg,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.85,depthWrite:false}));lines.frustumCulled=false;scene.add(lines);
const sstep=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
function rAt(x,u){const cf=.22;
 const f=(xx)=>u<cf?hubF(xx)+(coreR(xx)-hubF(xx))*(u/cf)*.9+.02:coreR(xx)+.05+(nacR(xx)-coreR(xx)-.12)*((u-cf)/(1-cf));
 if(x<-3.0){const r0=2.05*u+.05;return r0+(f(-3.0)-r0)*sstep((x+5)/2);}return f(x);}
function hubF(x){return x>6.2?Math.max(coneR(x)+.02,hubR(x)*.0):hubR(x);}
function heat(x,u,o){const cf=.22;let t;
 if(u>=cf)t=0;else t=x<-3?0:x<3.1?Math.max(0,(x+3)/6.1*.62+(x>1.9?(x-1.9)/1.2*.38:0)):Math.max(.3,1-(x-3.1)*.16);
 const bl=[.1,.5,.95],og=[1,.55,.1],rd=[.9,.18,.12];
 if(u>=cf){o[0]=.18;o[1]=.58;o[2]=.95;return;}
 const a=t<.5?bl:og,b=t<.5?og:rd,k=t<.5?t*2:(t-.5)*2;o[0]=a[0]+(b[0]-a[0])*k;o[1]=a[1]+(b[1]-a[1])*k;o[2]=a[2]+(b[2]-a[2])*k;}

/* ================= 状态与 UI ================= */
const S={e:0,eT:0,f:0,fT:0,cut:false,flow:true,labels:true,run:true,auto:false,thr:.4,n1:0,n2:0,spin:{n1:0,n2:0},selG:null,selS:null,selP:null,hov:null};
const cam={yaw:.62,pitch:.2,dist:18.5,tx:2.1,ty:0,yawG:.62,pitchG:.2,distG:18.5,txG:2.1,tyG:0};
const setCam=g=>Object.assign(cam,g);
function flatDist(){const a=innerWidth/innerHeight,t=Math.tan(camera.fov*Math.PI/360);return Math.max(S0.flatH*1.12/2/t,26*.55/a/t*1.0)+1;}
function sync(){['bExp','bFlat'].forEach(()=>{});$('bExp').classList.toggle('on',S.eT>.5);$('bFlat').classList.toggle('on',S.fT>.5);$('bCut').classList.toggle('on',S.cut);$('bFlow').classList.toggle('on',S.flow);$('bLab').classList.toggle('on',S.labels);$('bRun').classList.toggle('on',S.run);$('bRot').classList.toggle('on',S.auto);
 if(S.fT>.5)setCam({yawG:0,pitchG:0,distG:flatDist(),txG:0,tyG:0});
 else if(S.eT>.5)setCam({yawG:.62,pitchG:.2,distG:26,txG:2.3,tyG:0});
 else setCam({yawG:.62,pitchG:.2,distG:18.5,txG:2.1,tyG:0});}
$('bExp').onclick=()=>{S.eT=S.eT>.5?0:1;S.fT=0;sync();};
$('bFlat').onclick=()=>{S.fT=S.fT>.5?0:1;S.eT=0;sync();};
$('bAsm').onclick=()=>{S.eT=0;S.fT=0;S.cut=false;select(null,null,null);sync();};
$('bCut').onclick=()=>{S.cut=!S.cut;sync();};
$('bFlow').onclick=()=>{S.flow=!S.flow;sync();};
$('bLab').onclick=()=>{S.labels=!S.labels;sync();};
$('bRun').onclick=()=>{S.run=!S.run;sync();};
$('bRot').onclick=()=>{S.auto=!S.auto;sync();};
$('thr').oninput=e=>{S.thr=e.target.value/100;$('thv').textContent=e.target.value+'%';};
// 子系统清单
const list=$('list');
GROUPS.forEach(g=>{const d=document.createElement('div');d.className='g';
 d.innerHTML='<div class="gh"><i style="background:#'+g.color.toString(16).padStart(6,'0')+'"></i>'+g.name+'<em>'+g.parts.length+'</em></div><div class="subs"></div>';
 const subs=d.querySelector('.subs');
 g.subs.forEach(s=>{const e=document.createElement('div');e.className='s';e.innerHTML=s.name+'<em>'+s.parts.length+'</em>';e.onclick=ev=>{ev.stopPropagation();select(g,S.selS===s?null:s,null);};s.el=e;subs.appendChild(e);});
 d.querySelector('.gh').onclick=()=>{if(S.selG===g&&!S.selS)select(null,null,null);else select(g,null,null);};
 g.el=d;list.appendChild(d);});
const ACC=new THREE.Color(0xff6a00),GHOST=new THREE.Color(0xdde4ec),tc=new THREE.Color();
function paint(){parts.forEach(q=>{let v=q.col;
  if(S.selG){const inG=q.g===S.selG,inS=!S.selS||q.sub===S.selS;if(!(inG&&inS)){tc.copy(q.col).lerp(GHOST,.82);v=tc;}}
  if(S.selP&&q===S.selP){tc.copy(q.col).lerp(ACC,.85);v=tc;}
  else if(S.hov&&q===S.hov){tc.copy(v).lerp(ACC,.4);v=tc;}
  q.mesh.setColorAt(q.inst,v);});
 meshes.forEach(m=>{if(m.instanceColor)m.instanceColor.needsUpdate=true;});}
function select(g,s,p){S.selG=g;S.selS=s;S.selP=p;
 GROUPS.forEach(x=>{x.el.classList.toggle('on',x===g);x.el.classList.toggle('open',x===g);x.subs.forEach(y=>y.el.classList.toggle('on',y===s));});
 paint();info();}
function motion(p){return p.spin==='n1'?'随低压转子 N1 旋转':p.spin==='n2'?'随高压转子 N2 旋转':'静止';}
function info(){const g=S.selG,s=S.selS,p=S.selP;
 if(!g){$('info').innerHTML='<div class="t">AEROLAB 涡扇发动机</div><span class="tag">双涵道 · 双转子 · 轴流</span><div class="k">零件总数<b>'+parts.length.toLocaleString()+'</b></div><div class="k">转子<b>N1 低压 / N2 高压</b></div><div class="k">风扇直径<b>≈ 4.0 单位（缩比模型）</b></div><div class="k">涵道比<b>≈ 8 : 1</b></div><p>点击左侧子系统或直接点击模型零件，可查看材料、温度范围与工作原理。使用底部按钮进行爆炸、平铺、剖视，并用油门滑块驱动转子与气流。</p>';return;}
 $('info').innerHTML='<div class="t">'+(p?p.name:s?g.name+' · '+s.name:g.name)+'</div><span class="tag">'+g.name+'</span>'+
 (p?'<div class="k">所属分组<b>'+p.sub.name+'</b></div>':'')+
 '<div class="k">'+(s?'分组':'子系统')+'零件数<b>'+(s?s.parts.length:g.parts.length)+'</b></div><div class="k">运动状态<b>'+motion(p||(s||g).parts[0])+'</b></div><div class="k">主要材料<b>'+g.mat+'</b></div><div class="k">工作温度<b>'+g.temp+'</b></div><p>'+g.desc+'</p>';}
select(null,null,null);sync();
// 标注
const labs=[['风扇',-3.0,2.3],['低压压气机',-1.4,1.15],['高压压气机',.7,.95],['燃烧室',2.5,.95],['高压涡轮',3.55,.85],['低压涡轮',5.0,1.1],['尾喷管',6.6,.95],['外涵道',3.2,1.85]];
const labEls=labs.map(a=>{const d=document.createElement('div');d.className='lb';d.innerHTML='<span>'+a[0]+'</span>';$('labels').appendChild(d);return{d,p:new V3(a[1],a[2],0)};});
const tip=$('tip');
// 交互
let drag=null,lastHov=0;
cv.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,m:false,b:e.button};cv.setPointerCapture(e.pointerId);});
cv.addEventListener('pointermove',e=>{
 if(drag){const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>3)drag.m=true;drag.x=e.clientX;drag.y=e.clientY;
  if(drag.m){if(drag.b===2||e.shiftKey){const k=cam.dist*.0012,c=Math.cos(cam.yaw),s=Math.sin(cam.yaw);cam.txG-=dx*k*c;cam.tyG+=dy*k;}else{cam.yawG-=dx*.006;cam.pitchG=Math.max(-1.45,Math.min(1.45,cam.pitchG+dy*.006));}}return;}
 const now=performance.now();if(now-lastHov<50)return;lastHov=now;
 const h=hit(e);if(h!==S.hov){S.hov=h;paint();}
 if(h){tip.style.display='block';tip.style.left=e.clientX+14+'px';tip.style.top=e.clientY+14+'px';tip.textContent=h.name;}else tip.style.display='none';});
cv.addEventListener('pointerup',e=>{if(drag&&!drag.m&&drag.b===0){const h=hit(e);if(h)select(h.g,null,h);else select(null,null,null);}drag=null;});
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('wheel',e=>{e.preventDefault();cam.distG=Math.max(3,Math.min(60,cam.distG*(1+Math.sign(e.deltaY)*.1)));},{passive:false});
const ray=new THREE.Raycaster(),mv=new THREE.Vector2();
function hit(e){mv.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);ray.setFromCamera(mv,camera);
 const hs=ray.intersectObjects(meshes);for(const h of hs){const p=h.object.userData.parts[h.instanceId];if(!p)continue;
  if(S.cut&&effCut&&(p.g.id==='case'||p.g.id==='noz')){if(cutN.dot(h.point)>0)continue;}return p;}return null;}
addEventListener('resize',()=>{renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();if(S.fT>.5)cam.distG=flatDist();});

/* ================= 动画 ================= */
const P=new V3(),Qa=new Q(),Sc=new V3(),sq=new Q(),M=new THREE.Matrix4(),cutN=new V3(),sa=new V3(),col3=[0,0,0];
let last=performance.now(),effCut=false,t0=performance.now();
function frame(now){requestAnimationFrame(frame);const dt=Math.min(.05,(now-last)/1000);last=now;
 const k=1-Math.exp(-dt*4.5);S.e+=(S.eT-S.e)*k;S.f+=(S.fT-S.f)*k;
 const target=S.run?.2+.8*S.thr:0;
 S.n1+=(target*.96-S.n1)*(1-Math.exp(-dt*(S.run?1.3:.5)));S.n2+=(target-S.n2)*(1-Math.exp(-dt*(S.run?1.7:.6)));
 S.spin.n1+=dt*S.n1*16;S.spin.n2+=dt*S.n2*24;
 if(S.auto&&!drag)cam.yawG+=dt*.25;
 const ck=1-Math.exp(-dt*6);['yaw','pitch','dist','tx','ty'].forEach(a=>cam[a]+=(cam[a+'G']-cam[a])*ck);
 camera.position.set(cam.tx+cam.dist*Math.sin(cam.yaw)*Math.cos(cam.pitch),cam.ty+cam.dist*Math.sin(cam.pitch),cam.dist*Math.cos(cam.yaw)*Math.cos(cam.pitch));
 camera.lookAt(cam.tx,cam.ty,0);camera.updateMatrixWorld();
 const e=S.e,f=S.f;
 // 剖面：垂直于机轴，朝向相机一侧被剖去
 const want=S.cut&&f<.3;
 if(want!==effCut){effCut=want;CUTG.forEach(id=>{mats[id].clippingPlanes=want?[clipPlane]:[];mats[id].needsUpdate=true;});}
 cutN.set(0,camera.position.y,camera.position.z).normalize();clipPlane.normal.copy(cutN).negate();clipPlane.constant=0;
 // 零件矩阵
 for(let i=0;i<parts.length;i++){const p=parts[i];
  const a=p.spin?S.spin[p.spin]*(1-f):0;sq.setFromAxisAngle(AX,a);
  Qa.copy(sq).multiply(p.quat);P.copy(p.pos).applyQuaternion(sq);
  if(e>.001){const an=p.th+a;P.x+=p.ex*e;P.y+=p.er*e*Math.cos(an);P.z+=p.er*e*Math.sin(an);}
  let s=1;
  if(f>.001){P.lerp(p.flatP,f);Qa.slerp(p.flatQ,f);s=1+(p.flatS-1)*f;}
  Sc.set(s,s,s);M.compose(P,Qa,Sc);p.mesh.setMatrixAt(p.inst,M);}
 meshes.forEach(m=>m.instanceMatrix.needsUpdate=true);
 blob.material.opacity=1-f;blob.visible=f<.99;
 {const ghost=S.selG&&S.selG.id!=='case'&&S.selG.id!=='noz';const tgt=ghost?.1:1;mats.case.opacity+=(tgt-mats.case.opacity)*k;mats.noz.opacity+=(tgt-mats.noz.opacity)*k;
  const tr=mats.case.opacity<.99;if(mats.case.transparent!==tr){mats.case.transparent=tr;mats.noz.transparent=tr;mats.case.depthWrite=!tr;mats.noz.depthWrite=!tr;mats.case.needsUpdate=true;mats.noz.needsUpdate=true;}}
 // 气流
 lines.visible=S.flow&&f<.25&&e<.35;
 if(lines.visible){lines.material.opacity=.85*(1-e/.35)*(1-f/.25);const sp=(.5+S.n1*3.2)*dt,len=.1+S.n1*.5;
  for(let i=0;i<NL;i++){const d=ld[i];d.x+=sp*d.v*(d.x<-3?1:d.x>3.2?1.5:1.1);if(d.x>9){d.x=-5;d.u=Math.random();d.ph=Math.random()*TAU;}
   for(let v=0;v<2;v++){const x=d.x-v*len*d.v;const r=rAt(x,d.u);const sw=x>-3&&d.u<.22?(x+3)*.12:0;const a=d.ph+sw;
    const j=i*6+v*3;lp[j]=x;lp[j+1]=Math.cos(a)*r;lp[j+2]=Math.sin(a)*r;
    heat(x,d.u,col3);const fade=v?.15:1;lc[j]=col3[0]*fade+(1-fade)*.93;lc[j+1]=col3[1]*fade+(1-fade)*.95;lc[j+2]=col3[2]*fade+(1-fade)*.97;}}
  lg.attributes.position.needsUpdate=true;lg.attributes.color.needsUpdate=true;}
 // 标注
 const la=S.labels?(1-Math.min(1,(e+f)*2.5)):0;
 labEls.forEach(L=>{sa.copy(L.p).project(camera);const vis=la>.02&&sa.z<1;L.d.style.opacity=vis?la:0;if(vis)L.d.style.left=(sa.x*.5+.5)*innerWidth+'px',L.d.style.top=(-sa.y*.5+.5)*innerHeight-4+'px';});
 // 数据
 const T=S.n1*.55+S.n2*.45;
 $('n1').textContent=Math.round(S.n1*100);$('n2').textContent=Math.round(S.n2*100);
 $('n1b').style.width=Math.min(100,S.n1*100)+'%';$('n2b').style.width=Math.min(100,S.n2*100)+'%';
 $('sT').textContent=(2+118*Math.pow(S.n1,2.2)).toFixed(0);$('sE').textContent=Math.round(120+1420*Math.pow(S.n2,1.8));
 $('sP').textContent=(1+37*Math.pow(S.n2,1.7)).toFixed(1);$('sF').textContent=Math.round(30+620*S.n1);
 renderer.render(scene,camera);}
paint();
requestAnimationFrame(frame);
setTimeout(()=>{const l=$('load');l.style.opacity=0;setTimeout(()=>l.remove(),600);},400);
window.__AERO={parts:parts.length,S,cam};
})();
