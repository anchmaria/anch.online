import { Engine } from './engine.js';
const MB = './mediabunny.min.js';
const $ = id => document.getElementById(id);

const ZERO = {slim:0,lift:0,fox:0,eyeSize:0,lipSize:0,brow:0,lash:0,shadow:0,gloss:0,smooth:0,texture:.5,even:0,under:0,matte:0,glow:0,blush:0,lips:0,contour:0,eyes:0,liner:0,teeth:0,lipColor:'#c4616a',blushColor:'#f08a80'};
const MASKS = [
  ['natural','Естественная',{slim:.45,lift:.5,eyeSize:.35,fox:.25,lipSize:.35,brow:.4,lash:.5,shadow:.15,gloss:.45,lips:.3,smooth:.65,texture:.7,even:.3,under:1,matte:.25,glow:.25,blush:.3,eyes:.5,contour:.2,teeth:.25,lipColor:'#b86463',blushColor:'#ee8272'}],
  ['fox','Лисий взгляд',{slim:.7,lift:.8,eyeSize:.35,fox:1,lipSize:.55,brow:.65,lash:.95,shadow:.65,liner:.6,gloss:.7,lips:.5,smooth:.7,texture:.6,even:.35,under:1,matte:.3,glow:.35,blush:.35,eyes:.65,contour:.55,teeth:.3,lipColor:'#a8605a',blushColor:'#d98570'}],
  ['shine','Сияние',{slim:.5,lift:.6,eyeSize:.45,fox:.45,lipSize:.6,brow:.45,lash:.7,shadow:.25,gloss:1,lips:.45,smooth:.7,texture:.6,even:.3,under:1,matte:0,glow:.9,blush:.5,eyes:.6,contour:.3,teeth:.35,lipColor:'#c2656a',blushColor:'#f2806e'}],
  ['doll','Кукольная',{slim:.7,lift:.6,eyeSize:1,fox:.3,lipSize:.7,brow:.4,lash:1,shadow:.2,gloss:.85,lips:.55,smooth:.8,texture:.5,even:.4,under:1,matte:.2,glow:.45,blush:.75,eyes:.8,contour:.15,teeth:.4,lipColor:'#c85a66',blushColor:'#f57a78'}],
  ['sculpt','Подтяжка',{slim:1,lift:1,eyeSize:.35,fox:.6,lipSize:.45,brow:.55,lash:.6,shadow:.35,gloss:.45,lips:.4,smooth:.75,texture:.6,even:.35,under:1,matte:.4,glow:.4,blush:.2,eyes:.5,contour:.85,teeth:.3,lipColor:'#a85f5a',blushColor:'#cf7d68'}],
  ['evening','Вечер',{slim:.7,lift:.7,eyeSize:.45,fox:.85,lipSize:.55,brow:.75,lash:1,shadow:.95,liner:.95,gloss:.6,lips:.85,smooth:.75,texture:.55,even:.4,under:1,matte:.35,glow:.4,blush:.35,eyes:.75,contour:.65,teeth:.45,lipColor:'#86283a',blushColor:'#cf6f62'}],
  ['skin','Только кожа',{smooth:.65,texture:.7,even:.3,under:1,matte:.25,glow:.15,eyes:.2}],
].map(([id,name,p])=>({id,name,p:{...ZERO,...p}}));
const GROUPS = [
  ['Овал',[['slim','Тоньше овал'],['lift','Подтяжка'],['contour','Скулы']]],
  ['Глаза',[['fox','Лисий взгляд'],['eyeSize','Больше глаза'],['lash','Тушь'],['liner','Стрелки'],['shadow','Тени'],['eyes','Яркость глаз'],['under','Синяки под глазами']]],
  ['Брови и губы',[['brow','Брови'],['lipSize','Объём губ'],['gloss','Блеск губ'],['lips','Помада'],['teeth','Белизна зубов']]],
  ['Кожа',[['smooth','Гладкость кожи'],['texture','Живая текстура'],['even','Ровный тон'],['matte','Убрать блеск'],['glow','Сияние'],['blush','Румянец']]]];
const FINE = GROUPS.flatMap(g=>g[1]);
const LIPS = [['#c4616a','Розовый'],['#e0706a','Коралл'],['#b5766a','Нюд'],['#a8323e','Красный'],['#8f2436','Вино'],['#7a4a45','Шоколад']];

const st = {id:'natural',p:{...MASKS[0].p},strength:80};
const store = (k,v)=>{ try{ if(v===undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k,JSON.stringify(v)); }catch{ return null; } };
const mine = store('mask-mine'); if(mine&&mine.lipColor) MASKS.push({id:'mine',name:'Моя',p:{...ZERO,...mine}});
const last = store('mask-last2'); if(last&&last.p){ st.id=last.id; st.p={...ZERO,...last.p}; st.strength=last.strength??80; }

let eng, file, url, busy=false, dirty=false, compare=false, exporting=false, conv=null, result=null, thumbsFor=-1, ready=false, live=false, shot=null;
const v = $('v');
// сохранение: на телефоне системное меню «Поделиться» (там «Сохранить видео»), на компьютере обычная загрузка
const phone=/iPhone|iPad|Android/.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/.test(navigator.platform));
async function saveFile(name,blob){
  const f=new File([blob],name,{type:blob.type||'video/mp4'});
  if(phone&&navigator.canShare?.({files:[f]})){ await navigator.share({files:[f]}); return; }
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}

const say = (t)=>{ $('msg').hidden=!t; $('msg').textContent=t||''; };
const note = (t)=>{ $('note').hidden=!t; $('note').textContent=t||''; };
const fillRange = e => e.style.setProperty('--v',(e.value-e.min)/(e.max-e.min)*100+'%');
const paint = ()=>eng&&eng.render(compare?ZERO:st.p, compare?0:st.strength/100);

function invalidate(){ result=null; $('save').hidden=true; $('go').hidden=false; store('mask-last2',st); }

function buildRow(){
  $('row').replaceChildren(...MASKS.map(m=>{
    const b=document.createElement('button'), c=document.createElement('canvas'); c.width=168; c.height=208;
    b.append(c,m.name); b.dataset.id=m.id; b.setAttribute('aria-pressed',m.id===st.id);
    b.onclick=()=>{ if(exporting) return; st.id=m.id; st.p={...m.p}; sync(); paint(); invalidate(); };
    return b; }));
}
function sync(){
  for(const b of $('row').children) b.setAttribute('aria-pressed',b.dataset.id===st.id);
  for(const [k] of FINE){ const i=$('f-'+k); i.value=Math.round(st.p[k]*100); i.previousElementSibling.textContent=i.value; fillRange(i); }
  $('strength').value=st.strength; $('so').textContent=st.strength; fillRange($('strength'));
  for(const b of $('cols').querySelectorAll('button')) b.setAttribute('aria-pressed',b.dataset.c===st.p.lipColor);
}
for(const [title,items] of GROUPS){ const h=document.createElement('h3'); h.textContent=title; $('fine').append(h);
 for(const [k,name] of items){
  const l=document.createElement('label'); l.className='sl';
  const s=document.createElement('span'), o=document.createElement('output'), i=document.createElement('input');
  s.textContent=name; i.type='range'; i.min=0; i.max=100; i.id='f-'+k;
  i.oninput=()=>{ st.p[k]=i.value/100; o.textContent=i.value; fillRange(i); paint(); invalidate(); };
  l.append(s,o,i); $('fine').append(l);
 }}
for(const [c,name] of LIPS){
  const b=document.createElement('button'); b.style.background=c; b.dataset.c=c; b.setAttribute('aria-label',name);
  b.onclick=()=>{ st.p.lipColor=c; if(st.p.lips<.3) st.p.lips=.5; sync(); paint(); invalidate(); }; $('cols').append(b);
}
$('strength').oninput=e=>{ st.strength=+e.target.value; $('so').textContent=st.strength; fillRange(e.target); paint(); invalidate(); };
$('keep').onclick=()=>{
  const p={...st.p}; store('mask-mine',p); const m=MASKS.find(x=>x.id==='mine'); m?m.p=p:MASKS.push({id:'mine',name:'Моя',p});
  st.id='mine'; buildRow(); sync(); thumbs(); invalidate(); $('keep').textContent='Маска сохранена'; setTimeout(()=>$('keep').textContent='Запомнить как мою маску',1800);
};
buildRow(); sync();

// размер результата: не больше 1080×1920, стороны чётные
function size(w,h){ const k=Math.min(1,1920/Math.max(w,h),1080/Math.min(w,h)); return [Math.round(w*k/2)*2,Math.round(h*k/2)*2]; }

async function step(){
  if(live) return;
  if(busy||exporting||!ready||!v.videoWidth){ dirty=true; return; }
  busy=true; dirty=false;
  try{
    const play=!v.paused, k=play?Math.min(1,600/Math.min(v.videoWidth,v.videoHeight)):1; eng.setLevel(play?1:0);
    const [W,H]=size(v.videoWidth*k,v.videoHeight*k);
    await eng.setFrame(v,W,H);
    if(!exporting){ paint(); note(eng.lm?'':'Лицо в этом кадре не найдено'); if(eng.lm&&thumbsFor<0) thumbs(); }
  }catch(e){ console.error(e); note('Не получилось обработать кадр'); }
  busy=false;
  if(dirty||!v.paused) next();
}
const next = ()=> v.requestVideoFrameCallback&&!v.paused ? v.requestVideoFrameCallback(step) : requestAnimationFrame(step);

function thumbs(){ // живые миниатюры: каждая маска на её собственном лице
  if(!eng?.lm) return; thumbsFor=1;
  const [bx,by,bw,bh]=eng.box, W=eng.canvas.width, H=eng.canvas.height;
  const cx=(bx+bw/2)*W, cy=(1-by-bh/2)*H, h=bh*H*.86, w=h*168/208;
  for(const b of $('row').children){ const m=MASKS.find(x=>x.id===b.dataset.id), c=b.firstChild.getContext('2d');
    eng.render(m.p,.9); c.fillStyle='#170710'; c.fillRect(0,0,168,208); c.drawImage(eng.canvas,cx-w/2,cy-h/2,w,h,0,0,168,208); }
  paint();
}

async function engine(say){
  if(ready) return eng.reset();
  say('Загружаю маску лица, в первый раз это до минуты…'); eng=new Engine($('view')); await eng.load(); ready=true;
}
async function open(f){
  if(!f) return; file=f; $('raw').hidden=shot!==f; result=null; thumbsFor=-1; say(''); $('save').hidden=true; $('go').hidden=false;
  $('start').hidden=true; $('work').hidden=false; note('Открываю видео…');
  if(url) URL.revokeObjectURL(url); url=URL.createObjectURL(f); v.src=url; v.muted=true; v.load();
  try{
    await new Promise((ok,no)=>{ v.onloadeddata=ok; v.onerror=()=>no(new Error('video')); setTimeout(()=>v.readyState>=2?ok():v.play().then(()=>{v.pause();ok();},()=>0),2500); });
  }catch{ note('Это видео не открывается. Попробуйте MP4 или MOV'); return; }
  try{
    await engine(note);
  }catch(e){ console.error(e); note('Маска не загрузилась. Проверьте интернет и откройте приложение ещё раз'); return; }
  if(!isFinite(v.duration)) await new Promise(ok=>{ v.ondurationchange=()=>isFinite(v.duration)&&ok(); setTimeout(ok,3000); v.currentTime=1e7; });
  v.currentTime=Math.min(.3,(isFinite(v.duration)?v.duration:1)/3); await step(); $('go').disabled=false;
}
v.onseeked=step;
v.onplay=()=>{ $('play').textContent='Пауза'; next(); };
v.onpause=()=>{ $('play').textContent='Смотреть'; step(); };
v.ontimeupdate=()=>{ if(v.duration){ $('seek').value=v.currentTime/v.duration*1000; fillRange($('seek')); } };
$('seek').oninput=e=>{ fillRange(e.target); if(v.duration&&!exporting) v.currentTime=e.target.value/1000*v.duration; };
$('play').onclick=()=>{ if(exporting||!ready) return; v.muted=false; v.paused?v.play().catch(()=>0):v.pause(); };
const cmp=on=>{ compare=on; $('cmp').classList.toggle('on',on); if(!exporting) paint(); };
$('cmp').onpointerdown=()=>cmp(true); for(const e of ['pointerup','pointerleave','pointercancel']) $('cmp').addEventListener(e,()=>cmp(false));
$('cmp').onkeydown=e=>{ if(e.key===' '||e.key==='Enter') cmp(true); }; $('cmp').onkeyup=()=>cmp(false);
$('cmp').oncontextmenu=e=>e.preventDefault();
$('file').onchange=e=>{ open(e.target.files[0]); e.target.value=''; };
$('other').onclick=()=>{ if(!exporting){ v.pause(); $('file').click(); } };

function lock(on){ exporting=on; $('go').disabled=on; $('prog').hidden=!on; $('stop').hidden=!on; $('other').hidden=$('reshoot').hidden=on; $('raw').hidden=on||shot!==file;
  for(const e of document.querySelectorAll('#fine input,#strength,#seek,#play,#cmp,#keep,#cols button')) e.disabled=on; }

$('go').onclick=async()=>{
  if(!('VideoEncoder' in window)){ say('Этот браузер не умеет собирать видео. Обновите iPhone до последней iOS.'); return; }
  v.pause(); lock(true); say('Готовлю видео…'); $('bar').firstChild.style.width='0';
  while(busy) await new Promise(r=>setTimeout(r,20));
  let wake=null; try{ wake=await navigator.wakeLock?.request('screen'); }catch{}
  const p={...st.p}, s=st.strength/100, t0=performance.now();
  try{
    const M=await import(MB);
    const input=new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS});
    const output=new M.Output({format:new M.Mp4OutputFormat({fastStart:'in-memory'}),target:new M.BufferTarget()});
    const track=await input.getPrimaryVideoTrack(); if(!track) throw new Error('no track');
    const [W,H]=size(v.videoWidth,v.videoHeight), rate=Math.round(16e6*Math.max(.35,W*H/2073600));
    const codec=await M.canEncodeVideo('avc',{width:W,height:H,bitrate:rate})?'avc':'vp9';
    eng.reset(); eng.setLevel(0);
    conv=await M.Conversion.init({input,output,showWarnings:false,video:{
      codec,bitrate:rate,width:W,height:H,fit:'fill',allowRotationMetadata:false,forceTranscode:true,processedWidth:W,processedHeight:H,
      process:async smp=>{ await eng.setFrame((c,w,h)=>smp.draw(c,0,0,w,h),W,H); eng.render(p,s); return eng.canvas; }}});
    if(!conv.isValid) throw new Error('invalid: '+conv.discardedTracks.map(d=>d.reason).join());
    const mute=conv.discardedTracks.some(d=>d.track.type==='audio');
    conv.onProgress=x=>{ $('bar').firstChild.style.width=x*100+'%'; const left=(performance.now()-t0)/1000*(1-x)/Math.max(x,.01);
      say(`Обработано ${Math.round(x*100)}%`+(x>.04?`, осталось ${left<60?Math.ceil(left)+' с':Math.ceil(left/60)+' мин'}`:'')+'. Не сворачивайте приложение.'); };
    await conv.execute();
    result=new Blob([output.target.buffer],{type:'video/mp4'});
    say('Готово.'+(mute?' Звук перенести не удалось: добавьте его из исходника при монтаже.':'')+(phone?' Нажмите «Сохранить видео» и в меню выберите «Сохранить видео» в Фото.':''));
    $('go').hidden=true; $('save').hidden=false;
  }catch(e){
    if(conv?.state==='canceled') say('Обработка остановлена.'); else { console.error(e); say('Не получилось обработать это видео. Попробуйте ролик короче или в формате MP4.'); }
  }
  conv=null; try{ wake?.release(); }catch{}
  lock(false); eng.reset(); step();
};
$('stop').onclick=()=>conv?.cancel();
$('save').onclick=async()=>{
  if(!result) return;
  try{ await saveFile((file.name||'video').replace(/\.[^.]+$/,'')+'-maska.mp4',result); say('Готово.'); }
  catch(e){ say(e.name==='AbortError'?'Сохранение отменено. Можно нажать ещё раз.':'Сохранить не вышло. Нажмите ещё раз.'); }
};

$('raw').onclick=async()=>{ try{ await saveFile(shot.name,shot); }catch(e){ if(e.name!=='AbortError') say('Сохранить исходник не вышло.'); } };

// ---------- телесуфлёр ----------
const tp={wpm:120,size:27,...(store('tp-set')||{})};
let texts=store('tp-texts')||[], y=0, run=false, stream=null, recorder=null, recT0=0, raf=0, wake=null, counting=0;
const words=()=>($('txt').value.trim().match(/\S+/g)||[]).length;
const mmss=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const camNote=t=>{ $('camNote').hidden=!t; $('camNote').textContent=t||''; };
const camMsg=t=>{ $('camMsg').hidden=!t; $('camMsg').textContent=t||''; };
function info(){ const n=words(); $('info').textContent=n?`Слов: ${n}. На текущей скорости это около ${mmss(n/tp.wpm*60)}`:'Скорость можно менять прямо во время записи.'; }
$('txt').value=store('tp-cur')||''; $('txt').oninput=()=>{ store('tp-cur',$('txt').value); info(); };
function list(){
  $('texts').replaceChildren(...texts.map((t,i)=>{ const d=document.createElement('div'), a=document.createElement('button'), x=document.createElement('button');
    a.className=x.className='line'; a.textContent=t.trim().split('\n')[0].slice(0,80); x.textContent='Удалить';
    a.onclick=()=>{ $('txt').value=t; $('txt').oninput(); scrollTo(0,0); };
    x.onclick=()=>{ if(x.dataset.sure){ texts.splice(i,1); store('tp-texts',texts); list(); } else { x.dataset.sure=1; x.textContent='Точно?'; setTimeout(()=>{ delete x.dataset.sure; x.textContent='Удалить'; },2500); } };
    d.append(a,x); return d; }));
}
$('keepText').onclick=()=>{ const t=$('txt').value.trim(); if(!t) return; if(!texts.includes(t)) texts.unshift(t); store('tp-texts',texts); list(); };
function shootPage(){ if(exporting) return; v.pause(); $('start').hidden=$('work').hidden=true; $('shoot').hidden=false; camMsg(''); info(); list(); scrollTo(0,0); }
$('toShoot').onclick=$('reshoot').onclick=shootPage;
$('back').onclick=()=>{ $('shoot').hidden=true; $(file?'work':'start').hidden=false; };

function layout(){ $('tpt').style.fontSize=tp.size+'px'; $('spo').textContent=tp.wpm+' слов/мин'; $('fso').textContent=tp.size; place(); }
let anim=null;
const lineH=()=>tp.size*1.35, maxY=()=>Math.max(0,$('tpt').scrollHeight-lineH()), pos=q=>`translate3d(0,${lineH()*.7-q}px,0)`;
const rate=()=>$('tpt').scrollHeight/(Math.max(1,words())/tp.wpm*60); // пикселей в секунду
function hold(){ if(anim){ y=Math.min(anim.y1,anim.y0+(anim.currentTime||0)/1000*anim.v); anim.onfinish=null; anim.cancel(); anim=null; } }
function place(){
  hold(); const max=maxY(); y=Math.min(Math.max(y,0),max); $('tpt').style.transform=pos(y);
  if(run&&!drag&&y<max){ const v=rate(); anim=$('tpt').animate([{transform:pos(y)},{transform:pos(max)}],{duration:(max-y)/v*1000,easing:'linear',fill:'forwards'}); Object.assign(anim,{y0:y,y1:max,v}); anim.onfinish=()=>{ run=false; place(); }; }
}
let drag=null;
$('speed').value=tp.wpm; $('fsize').value=tp.size;
$('speed').oninput=e=>{ hold(); tp.wpm=+e.target.value; fillRange(e.target); store('tp-set',tp); layout(); };
$('fsize').oninput=e=>{ hold(); const k=y/($('tpt').scrollHeight||1); tp.size=+e.target.value; fillRange(e.target); store('tp-set',tp); $('tpt').style.fontSize=tp.size+'px'; y=k*$('tpt').scrollHeight; layout(); };
$('again').onclick=()=>{ hold(); y=0; place(); };
// касание текста: пауза, движение пальцем: перемотка
$('tp').onpointerdown=e=>{ hold(); drag={y:e.clientY,at:y,moved:false}; try{ $('tp').setPointerCapture(e.pointerId); }catch{} };
$('tp').onpointermove=e=>{ if(!drag) return; const d=e.clientY-drag.y; if(Math.abs(d)>6) drag.moved=true; if(drag.moved){ y=drag.at-d; place(); } };
$('tp').onpointerup=()=>{ if(drag&&!drag.moved&&!counting){ run=!run; if(!recorder) camNote(run?'':'Текст на паузе. Нажмите на него, чтобы продолжить'); } drag=null; place(); };
$('tp').onpointercancel=()=>{ drag=null; place(); };
function tick(){
  if(recorder&&!counting) camNote('● '+mmss((performance.now()-recT0)/1000)+(run?'':' · текст на паузе'));
}
function chips(){
  $('chips').replaceChildren(...[{id:'',name:'Без маски'},...MASKS].map(m=>{ const b=document.createElement('button'); b.textContent=m.name; b.dataset.id=m.id;
    const cur=()=>st.strength===0?'':st.id; b.setAttribute('aria-pressed',cur()===m.id);
    b.onclick=()=>{ if(m.id){ st.id=m.id; st.p={...m.p}; if(!st.strength) st.strength=80; } else st.strength=0; invalidate(); sync(); chips(); }; return b; }));
}
let liveLv=2;
async function liveLoop(){
  const c=$('camv'); let ms=0, n=0, odd=false;
  while(live){
    await new Promise(r=>{ let ok=false; const go=()=>{ if(!ok){ ok=true; r(); } }; c.requestVideoFrameCallback?c.requestVideoFrameCallback(go):requestAnimationFrame(go); setTimeout(go,250); });
    if(!live||!ready||!c.videoWidth||document.hidden) continue;
    const k=Math.min(1,(liveLv===2?540:400)/Math.min(c.videoWidth,c.videoHeight)), W=Math.round(c.videoWidth*k/2)*2, H=Math.round(c.videoHeight*k/2)*2, t0=performance.now();
    try{ eng.setLevel(liveLv); odd=!odd; await eng.setFrame(c,W,H,liveLv===3&&odd); if(live) eng.render(st.p,st.strength/100); }catch(e){ console.error(e); }
    ms=ms*.9+(performance.now()-t0)*.1; if(++n>30&&ms>38&&liveLv===2) liveLv=3;
  }
}
let loop=Promise.resolve(), face='user';
// exact: телефон обязан дать именно эту камеру; если такой нет (компьютер), берём любую
async function getCam(f){
  const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:true}, size={width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}};
  try{ return await navigator.mediaDevices.getUserMedia({video:{...size,facingMode:{exact:f}},audio}); }
  catch(e){ if(!/Overconstrained|NotFound/.test(e.name)) throw e; return navigator.mediaDevices.getUserMedia({video:{...size,facingMode:f},audio}); }
}
function showCam(f){ face=f; $('cam').classList.toggle('front',f==='user'); for(const b of $('lens').children) b.setAttribute('aria-pressed',b.dataset.f===f); $('camv').srcObject=stream; $('camv').play().catch(()=>0); }
let switching=false;
for(const b of $('lens').children) b.onclick=async()=>{
  const f=b.dataset.f, was=face; if(f===face||switching||recorder||counting||!stream) return;
  switching=true; $('rec').disabled=true; camNote('Переключаю камеру…'); stream.getTracks().forEach(t=>t.stop());
  try{ stream=await getCam(f); showCam(f); camNote(''); }
  catch(e){ console.error(e); try{ stream=await getCam(was); showCam(was); camNote('Эта камера не открылась'); }catch{ camNote('Камера не открылась. Закройте и откройте её снова'); } }
  if(!live) stream?.getTracks().forEach(t=>t.stop()); eng?.reset(); $('rec').disabled=false; switching=false;
};
// при записи экран чистый; касание картинки ненадолго показывает скорость
let peekT=0;
const peek=()=>{ if(!recorder) return; $('cam').classList.add('peek'); clearTimeout(peekT); peekT=setTimeout(()=>$('cam').classList.remove('peek'),4000); };
$('view').addEventListener('click',()=>{ if($('cam').classList.contains('peek')){ clearTimeout(peekT); $('cam').classList.remove('peek'); } else peek(); });
$('deck').addEventListener('input',peek);
$('openCam').onclick=async()=>{
  camMsg(''); $('openCam').disabled=true;
  try{
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder) throw Object.assign(new Error('no'),{name:'NotAllowedError'});
    stream=await getCam('user');
  }catch(e){
    $('openCam').disabled=false;
    camMsg(e.name==='NotFoundError'?'Камера или микрофон не найдены.':e.name==='NotReadableError'?'Камера занята другим приложением. Закройте его и попробуйте ещё раз.':'Нет доступа к камере или микрофону. Закройте приложение, откройте снова и нажмите «Разрешить».');
    return;
  }
  $('openCam').disabled=false; $('shoot').hidden=true; $('cam').hidden=false; document.body.style.overflow='hidden';
  $('tpt').textContent=$('txt').value.trim()||'Текста нет. Можно снимать и так.';
  y=0; run=false; fillRange($('speed')); fillRange($('fsize')); chips(); layout();
  while(busy) await new Promise(r=>setTimeout(r,20));
  live=true; $('cam').prepend($('view')); showCam('user');
  raf=setInterval(tick,250);
  try{ wake=await navigator.wakeLock?.request('screen'); }catch{}
  try{ await engine(camNote); if(!recorder) camNote('Нажмите на красную кнопку: отсчёт, и текст пойдёт сам. Во время записи коснитесь экрана, чтобы поменять скорость'); }
  catch(e){ console.error(e); camNote('Маска не загрузилась. Проверьте интернет'); }
  if(live) loop=liveLoop();
};
async function closeCam(){
  live=false; run=false; counting=0; $('count').textContent=''; clearInterval(raf); hold(); await loop;
  stream?.getTracks().forEach(t=>t.stop()); stream=null; $('camv').srcObject=null; try{ wake?.release(); }catch{} wake=null;
  $('stage').prepend($('view')); $('cam').hidden=true; $('cam').classList.remove('rec','peek'); $('rec').classList.remove('on'); document.body.style.overflow=''; camNote('');
}
$('closeCam').onclick=async()=>{
  if(recorder){ const b=$('closeCam'); if(!b.dataset.sure){ b.dataset.sure=1; b.textContent='Удалить дубль?'; setTimeout(()=>{ delete b.dataset.sure; b.textContent='Закрыть'; },2500); return; }
    recorder.onstop=null; recorder.stop(); recorder=null; delete b.dataset.sure; b.textContent='Закрыть'; }
  await closeCam(); shootPage();
};
$('rec').onclick=async()=>{
  if(counting){ counting=0; $('count').textContent=''; $('rec').classList.remove('on'); $('cam').classList.remove('rec'); return; }
  if(recorder){ recorder.stop(); return; }
  if(!stream) return;
  $('rec').classList.add('on'); $('cam').classList.add('rec'); $('rec').setAttribute('aria-label','Остановить запись'); camNote(''); run=false; hold(); y=0; place();
  const me=counting=Math.random();
  for(const n of [3,2,1]){ $('count').textContent=n; await new Promise(r=>setTimeout(r,800)); if(counting!==me) return; }
  counting=0; $('count').textContent='';
  // пишем чистый сигнал камеры, маска накладывается потом: качество выше и маску можно поменять
  const type=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t)), parts=[];
  try{ recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:16e6,audioBitsPerSecond:192e3}); }
  catch(e){ console.error(e); camNote('Запись здесь не поддерживается'); $('rec').classList.remove('on'); $('cam').classList.remove('rec'); return; }
  recorder.ondataavailable=e=>{ if(e.data.size) parts.push(e.data); };
  recorder.onstop=async()=>{
    const mt=recorder.mimeType||type; recorder=null; $('rec').setAttribute('aria-label','Начать запись'); await closeCam();
    const d=new Date(), p=n=>String(n).padStart(2,'0');
    shot=new File(parts,`sufler-${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${/webm/.test(mt)?'webm':'mp4'}`,{type:mt.split(';')[0]});
    open(shot);
  };
  recorder.start(1000); recT0=performance.now(); run=!!words(); place();
};

const app=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
if(phone&&!app){ $('install').hidden=false; $('install').textContent=/Android/.test(navigator.userAgent)?'Чтобы появилась иконка: меню браузера ⋮, затем «Установить приложение».':'Чтобы появилась иконка: «Поделиться», затем «На экран “Домой”». Дальше открывайте приложение с неё.'; }
navigator.serviceWorker?.register('sw.js').catch(()=>0);
navigator.storage?.persist?.().catch(()=>0);
