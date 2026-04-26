
const S = {
  masterOn:false, engineOn:false, running:false, spooling:false,
  tla:0, n1:0, n2:0, egt:320, ff:0, thrust:0, oil:0, vib:0, wa:0, wf:0,
  overTemp:false, spoolTimer:null, updateTimer:null,
  tamb:-56, p3:22.5, t2:-56, t4:320,
  egtHistory: new Array(60).fill(320)
};

const MAX_EGT=1000, IDLE_N1=22, IDLE_N2=58, IDLE_EGT=480, IDLE_OIL=52;

const $ = id => document.getElementById(id);

// DOM refs
const btnMaster=$('btn-master'), btnEngine=$('btn-engine'), btnStart=$('btn-start');
const tlaSlider=$('tla-slider'), tlaVal=$('tla-val');
const leverFill=$('lever-fill'), leverThumb=$('lever-thumb'), powerFill=$('power-fill');
const dN1=$('d-n1'), dN2=$('d-n2'), dEgt=$('d-egt'), dFf=$('d-ff');
const dThrust=$('d-thrust'), dOil=$('d-oil'), dVib=$('d-vib');
const dWa=$('d-wa'), dWf=$('d-wf'), dAfr=$('d-afr');
const eicasDot=$('eicas-dot'), eicasMsg=$('eicas-msg'), eicasHint=$('eicas-hint');
const faultLog=$('fault-log'), algoState=$('algo-state');
const envTamb=$('env-tamb'), envP3=$('env-p3'), envT2=$('env-t2'), envT4=$('env-t4');
const egtCanvas=$('egt-canvas'), n1Canvas=$('n1-canvas'), trendCanvas=$('trend-canvas');
const egtCtx=egtCanvas.getContext('2d'), n1Ctx=n1Canvas.getContext('2d'), trendCtx=trendCanvas.getContext('2d');
const gaugeEgtNum=$('gauge-egt-num'), gaugeN1Num=$('gauge-n1-num');
const n2Big=$('n2-big'), n2Fill=$('n2-fill');
const sysIndicator=$('sys-indicator'), sysLabel=$('sys-label');

// ── CLOCK ──
setInterval(()=>{
  const n=new Date();
  $('clock').textContent=[n.getHours(),n.getMinutes(),n.getSeconds()].map(x=>x.toString().padStart(2,'0')).join(':');
},1000);

// ── CONTROLS ──
function toggleMaster(){
  S.masterOn=!S.masterOn;
  btnMaster.classList.toggle('active',S.masterOn);
  btnEngine.disabled=!S.masterOn;
  if(!S.masterOn){ emergencyShutdown(); }
  else { setEicas('gray','MASTER POWER ON','Enable ENGINE SYSTEMS to proceed'); }
}

function toggleEngine(){
  if(!S.masterOn)return;
  S.engineOn=!S.engineOn;
  btnEngine.classList.toggle('active',S.engineOn);
  btnStart.disabled=!S.engineOn;
  if(!S.engineOn){ emergencyShutdown(); }
  else { setEicas('gray','ENGINE SYSTEMS ARMED','Press ENGINE START to spool up'); }
}

function startEngine(){
  if(!S.engineOn||S.running||S.spooling)return;
  S.spooling=true;
  btnStart.classList.add('start-active');
  btnStart.disabled=true;
  tlaSlider.disabled=false;
  setEicas('green','ENGINE SPOOLING UP...','N1 and N2 spooling to idle...');
  logFault('FADEC ENGAGED — Spool sequence initiated','info');
  sysIndicator.classList.add('live');
  sysLabel.textContent='ONLINE';

  let elapsed=0;
  const SPOOL=4000, INT=80;
  S.spoolTimer=setInterval(()=>{
    elapsed+=INT;
    const p=Math.min(elapsed/SPOOL,1);
    const e=1-Math.pow(1-p,3);
    S.n1=parseFloat((e*IDLE_N1).toFixed(1));
    S.n2=parseFloat((e*IDLE_N2).toFixed(1));
    S.egt=Math.round(320+e*(IDLE_EGT-320));
    S.oil=Math.round(e*IDLE_OIL);
    S.vib=parseFloat((e*0.4).toFixed(1));
    S.wa=parseFloat((e*33).toFixed(1));
    S.ff=parseFloat((S.wa/15).toFixed(2));
    S.wf=S.ff;
    renderAll();
    if(p>=1){
      clearInterval(S.spoolTimer);
      S.spooling=false; S.running=true;
      setEicas('green','ENGINE STABLE — IDLE','Move thrust lever to increase power');
      logFault('Engine at idle — N1='+S.n1+'% EGT='+S.egt+'°C','ok');
      S.updateTimer=setInterval(liveUpdate,100);
    }
  },INT);
}

function emergencyShutdown(){
  clearInterval(S.spoolTimer); clearInterval(S.updateTimer);
  S.running=false; S.spooling=false;
  let n1=S.n1,n2=S.n2,egt=S.egt;
  const wd=setInterval(()=>{
    n1=Math.max(0,n1-1.5); n2=Math.max(0,n2-2); egt=Math.max(320,egt-8);
    S.n1=parseFloat(n1.toFixed(1)); S.n2=parseFloat(n2.toFixed(1)); S.egt=Math.round(egt);
    S.ff=0; S.thrust=0; S.oil=Math.max(0,S.oil-3); S.vib=0; S.wa=0; S.wf=0;
    tlaSlider.value=0; S.tla=0; tlaVal.textContent='0%';
    updateLever(0); renderAll();
    if(n1<=0){ clearInterval(wd); sysIndicator.classList.remove('live'); sysLabel.textContent='OFFLINE'; }
  },80);
  btnStart.classList.remove('start-active');
  btnStart.disabled=!S.engineOn;
  tlaSlider.disabled=true;
  setEicas('gray','ENGINE SHUTDOWN','Press ENGINE START to spool up');
}

function onThrottle(){
  if(!S.running)return;
  S.tla=parseInt(tlaSlider.value);
  tlaVal.textContent=S.tla+'%';
  updateLever(S.tla);
}

function updateLever(pct){
  leverFill.style.width=pct+'%';
  leverThumb.style.left=pct+'%';
  powerFill.style.width=pct+'%';
  powerFill.classList.toggle('warn', pct>80);
}

function liveUpdate(){
  if(!S.running)return;
  const t=S.tla;
  const tN1=IDLE_N1+(t/100)*(104-IDLE_N1);
  const tN2=IDLE_N2+(t/100)*(100-IDLE_N2);
  const tEGT=IDLE_EGT+(t/100)*(960-IDLE_EGT);
  const tWa=33+(t/100)*167;
  const tOil=IDLE_OIL+(t/100)*30;
  const tVib=0.3+(t/100)*1.2;
  const k=0.06;
  S.n1=lerp(S.n1,tN1,k);
  S.n2=lerp(S.n2,tN2,k);
  S.egt=lerp(S.egt,tEGT,k);
  S.wa=lerp(S.wa,tWa,k);
  S.wf=S.wa/15; S.ff=S.wf;
  S.oil=lerp(S.oil,tOil,k);
  S.vib=lerp(S.vib,tVib,k);
  S.thrust=lerp(S.thrust,t,k);
  S.overTemp=S.egt>MAX_EGT;
  if(S.overTemp){S.ff*=0.8;S.wf=S.ff;}
  S.p3=22.5+(S.tla/100)*60;
  S.t2=-56+(S.tla/100)*50;
  S.t4=S.egt;
  S.egtHistory.push(Math.round(S.egt));
  if(S.egtHistory.length>60) S.egtHistory.shift();
  renderAll();
  updateEicasStatus();
}

function lerp(a,b,t){return a+(b-a)*t;}

function renderAll(){
  const n1=S.n1.toFixed(1), n2=S.n2.toFixed(1);
  const egt=Math.round(S.egt), ff=S.ff.toFixed(2);
  const thrust=S.thrust.toFixed(1), oil=Math.round(S.oil);
  const vib=S.vib.toFixed(1), wa=S.wa.toFixed(1), wf=S.wf.toFixed(2);
  const running=S.running||S.spooling;

  function setVal(el,text,danger,caution){
    el.textContent=text;
    el.className='data-val'+(danger?' warn':caution?' caution':running?' ':' dim');
  }

  setVal(dN1,n1+' %',S.n1>100,false);
  setVal(dN2,n2+' %',S.n2>100,false);
  setVal(dEgt,egt+' °C',S.egt>MAX_EGT,S.egt>800);
  setVal(dFf,ff+' kg/s',S.overTemp,false);
  setVal(dThrust,thrust+' %',false,false);
  setVal(dOil,oil+' PSI',S.oil<20&&S.running,false);
  setVal(dVib,vib+' units',S.vib>1.2,false);
  setVal(dWa,wa+' kg/s',false,false);
  setVal(dWf,wf+' kg/s',S.overTemp,false);
  dAfr.textContent=S.running&&S.wa>0?'15 : 1':'— : 1';
  dAfr.className='data-val'+(S.running&&S.wa>0?'':' dim');

  // N2 bar
  n2Big.textContent=n2+' %';
  n2Fill.style.width=Math.min(S.n2,100)+'%';

  // Algo state
  if(!S.running&&!S.spooling){
    algoState.textContent='STANDBY — Engine not running';
    algoState.className='formula-state';
  } else if(S.overTemp){
    algoState.textContent='WARNING: EGT > 1000°C — REDUCING Wf × 0.8';
    algoState.className='formula-state warn';
  } else {
    algoState.textContent='ACTIVE — Wf = Wₐ ÷ 15 = '+wf+' kg/s';
    algoState.className='formula-state';
  }

  // EGT color
  const egtColor=S.egt>MAX_EGT?'#ff3040':S.egt>800?'#ffb300':'#00ff88';
  drawArcGauge(egtCtx,272,155,S.egt,1200,'°C',egtColor);
  gaugeEgtNum.textContent=egt+' °C';
  gaugeEgtNum.style.color=egtColor;

  // N1
  const n1Color=S.n1>100?'#ff3040':'#00ff88';
  drawArcGauge(n1Ctx,272,155,S.n1,110,'%',n1Color);
  gaugeN1Num.textContent=n1+' %';
  gaugeN1Num.style.color=n1Color;

  // Env
  envTamb.textContent=Math.round(S.tamb)+' °C';
  envP3.textContent=S.p3.toFixed(1)+' kPa';
  envT2.textContent=Math.round(S.t2)+' °C';
  envT4.textContent=Math.round(S.t4)+' °C';

  drawTrend();
}

// ── 3D ARC GAUGE ──
function drawArcGauge(ctx,W,H,value,max,unit,color){
  ctx.clearRect(0,0,W,H);
  // pivot sits at bottom-centre with a small margin
  const cx=W/2, cy=H-12, r=Math.min(cx,cy)-10;
  const sA=Math.PI, eA=0;
  const frac=Math.min(Math.max(value/max,0),1);

  // Outer bezel glow
  const bezel=ctx.createRadialGradient(cx,cy,r-2,cx,cy,r+6);
  bezel.addColorStop(0,'rgba(0,212,255,0.06)');
  bezel.addColorStop(0.5,'rgba(0,212,255,0.02)');
  bezel.addColorStop(1,'transparent');
  ctx.beginPath();
  ctx.arc(cx,cy,r+5,sA,eA);
  ctx.strokeStyle=bezel; ctx.lineWidth=10; ctx.stroke();

  // Background track
  ctx.beginPath();
  ctx.arc(cx,cy,r,sA,eA);
  ctx.strokeStyle='rgba(10,20,35,0.9)';
  ctx.lineWidth=14; ctx.stroke();

  // Danger zone tint
  const dStart=sA+0.75*Math.PI;
  ctx.beginPath();
  ctx.arc(cx,cy,r,dStart,eA);
  ctx.strokeStyle='rgba(255,48,64,0.12)'; ctx.lineWidth=14; ctx.stroke();

  // Tick marks
  for(let i=0;i<=10;i++){
    const a=sA+(i/10)*Math.PI;
    const isMajor=i%5===0;
    const len=isMajor?13:6;
    const ri=r-18, ro=ri-len;
    ctx.beginPath();
    ctx.moveTo(cx+ri*Math.cos(a),cy+ri*Math.sin(a));
    ctx.lineTo(cx+ro*Math.cos(a),cy+ro*Math.sin(a));
    ctx.strokeStyle=i>=8?'rgba(255,48,64,0.6)':'rgba(0,180,255,0.2)';
    ctx.lineWidth=isMajor?1.5:1; ctx.stroke();
  }

  // Soft wide glow behind arc
  ctx.beginPath();
  ctx.arc(cx,cy,r,sA,sA+frac*Math.PI);
  ctx.strokeStyle=`${color}22`;
  ctx.lineWidth=22; ctx.lineCap='round'; ctx.stroke();

  // Value arc
  const arcEnd=sA+frac*Math.PI;
  ctx.beginPath();
  ctx.arc(cx,cy,r,sA,arcEnd);
  ctx.strokeStyle=color; ctx.lineWidth=6; ctx.lineCap='round';
  ctx.shadowColor=color; ctx.shadowBlur=12; ctx.stroke(); ctx.shadowBlur=0;

  // Needle
  const nA=sA+frac*Math.PI, nLen=r-20;
  ctx.save(); ctx.translate(cx,cy); ctx.rotate(nA);
  ctx.beginPath(); ctx.moveTo(-4,0); ctx.lineTo(nLen,0);
  ctx.strokeStyle='rgba(0,0,0,0.5)'; ctx.lineWidth=3; ctx.lineCap='round'; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-4,0); ctx.lineTo(nLen,0);
  ctx.strokeStyle='#fff'; ctx.lineWidth=1.5;
  ctx.shadowColor='rgba(255,255,255,0.5)'; ctx.shadowBlur=4; ctx.stroke(); ctx.shadowBlur=0;
  ctx.restore();

  // Center hub
  const hubGrad=ctx.createRadialGradient(cx,cy,0,cx,cy,8);
  hubGrad.addColorStop(0,'#3a5a72'); hubGrad.addColorStop(1,'#0a1525');
  ctx.beginPath(); ctx.arc(cx,cy,6,0,2*Math.PI);
  ctx.fillStyle=hubGrad; ctx.fill();
  ctx.beginPath(); ctx.arc(cx,cy,3,0,2*Math.PI);
  ctx.fillStyle=color; ctx.shadowColor=color; ctx.shadowBlur=8; ctx.fill(); ctx.shadowBlur=0;

  // Scale labels — kept inside the upper arc area
  ctx.font='bold 9px "Share Tech Mono",monospace';
  ctx.fillStyle='rgba(58,90,114,0.8)'; ctx.textAlign='center';
  ctx.fillText('0', cx+( -r+14)*Math.cos(sA), cy+(-r+14)*Math.sin(sA)+10);
  ctx.fillText(Math.round(max/2), cx, cy-r+18);
  ctx.fillText(max, cx+(r-14)*Math.cos(eA), cy+(r-14)*Math.sin(eA)+10);
}

// ── TREND SPARKLINE ──
function drawTrend(){
  const W=trendCanvas.width, H=trendCanvas.height;
  trendCtx.clearRect(0,0,W,H);
  const hist=S.egtHistory;
  const min=Math.min(...hist)-20, max=Math.max(...hist)+20;
  const range=max-min||1;

  // Grid
  trendCtx.strokeStyle='rgba(0,212,255,0.05)';
  trendCtx.lineWidth=1;
  for(let i=1;i<4;i++){
    const y=H*(i/4);
    trendCtx.beginPath(); trendCtx.moveTo(0,y); trendCtx.lineTo(W,y); trendCtx.stroke();
  }

  // Fill gradient
  trendCtx.beginPath();
  hist.forEach((v,i)=>{
    const x=(i/(hist.length-1))*W;
    const y=H-(((v-min)/range)*(H-8)+4);
    i===0?trendCtx.moveTo(x,y):trendCtx.lineTo(x,y);
  });
  trendCtx.lineTo(W,H); trendCtx.lineTo(0,H); trendCtx.closePath();
  const grad=trendCtx.createLinearGradient(0,0,0,H);
  const c=S.egt>MAX_EGT?'255,48,64':S.egt>800?'255,179,0':'0,255,136';
  grad.addColorStop(0,`rgba(${c},0.25)`);
  grad.addColorStop(1,`rgba(${c},0)`);
  trendCtx.fillStyle=grad; trendCtx.fill();

  // Line
  trendCtx.beginPath();
  hist.forEach((v,i)=>{
    const x=(i/(hist.length-1))*W;
    const y=H-(((v-min)/range)*(H-8)+4);
    i===0?trendCtx.moveTo(x,y):trendCtx.lineTo(x,y);
  });
  trendCtx.strokeStyle=`rgb(${c})`;
  trendCtx.lineWidth=1.5; trendCtx.lineJoin='round';
  trendCtx.shadowColor=`rgb(${c})`; trendCtx.shadowBlur=4; trendCtx.stroke(); trendCtx.shadowBlur=0;
}

// ── EICAS ──
function setEicas(type,msg,hint){
  eicasMsg.textContent=msg; eicasHint.textContent=hint;
  eicasDot.className='eicas-indicator';
  if(type==='green') eicasDot.classList.add('green');
  else if(type==='warn') eicasDot.classList.add('warn');
  else if(type==='caution') eicasDot.classList.add('caution');
}

function updateEicasStatus(){
  if(S.overTemp){
    setEicas('warn','FADEC WARNING — EGT OVER LIMIT · REDUCING FUEL FLOW','FADEC automatically reducing Wf × 0.8');
    if(!document.querySelector('.fault-entry.egt')) logFault('FAULT: T4_OVR_TEMP — EGT exceeded 1000°C','fault');
  } else if(S.egt>800){
    setEicas('caution','CAUTION: EGT APPROACHING LIMIT','Monitor exhaust temperature closely');
  } else if(S.tla===0){
    setEicas('green','ENGINE STABLE — IDLE','Move thrust lever to increase power');
  } else {
    setEicas('green','ENGINE AIRWORTHY — NORMAL OPERATION','Wf = Wₐ ÷ 15  |  FADEC ACTIVE');
  }
}

function logFault(msg,type='fault'){
  const el=document.createElement('div');
  el.className='fault-entry '+(type==='info'?'info':type==='ok'?'ok':'egt');
  const n=new Date();
  const ts=[n.getHours(),n.getMinutes(),n.getSeconds()].map(x=>x.toString().padStart(2,'0')).join(':');
  el.textContent='['+ts+'] '+msg;
  // Insert after the label
  const label=faultLog.querySelector('div');
  if(label) label.after(el); else faultLog.prepend(el);
  while(faultLog.querySelectorAll('.fault-entry').length>5)
    faultLog.removeChild(faultLog.lastElementChild);
}

// ── INIT ──
drawArcGauge(egtCtx,272,155,320,1200,'°C','#00ff88');
drawArcGauge(n1Ctx,272,155,0,110,'%','#00ff88');
drawTrend();
