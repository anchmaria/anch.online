// Движок маски: лицо находит MediaPipe Face Mesh, картинку считает WebGL2.
// Всё работает на устройстве, видео никуда не отправляется.

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;

const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;`;

const FS = {
  copy: HEAD + `uniform sampler2D t; void main(){ o = texture(t,uv); }`,
  // пластика: каждая точка тянет или увеличивает участок вокруг себя (те же формулы, что в warpAt)
  warp: HEAD + `uniform sampler2D t; uniform vec4 wa[28]; uniform vec4 wb[28]; uniform vec2 wh; uniform vec2 ax; uniform float n;
    void main(){ vec2 x=vec2(uv.x,1.-uv.y)*wh, D=vec2(0.); vec2 ay=vec2(-ax.y,ax.x);
      for(int i=0;i<28;i++){ if(float(i)>=n) break; vec2 v=x-wa[i].xy; float q=1.-dot(v,v)/(wa[i].z*wa[i].z); if(q<=0.) continue;
        q*=q; D+=q*(wb[i].xy+ax*dot(v,ax)*wb[i].z+ay*dot(v,ay)*wb[i].w); }
      x-=D; o=vec4(texture(t,vec2(x.x/wh.x,1.-x.y/wh.y)).rgb,1.); }`,
  square: HEAD + `uniform sampler2D t; void main(){ vec3 c=texture(t,uv).rgb; o=vec4(c*c,1.); }`,
  blur: HEAD + `uniform sampler2D t; uniform vec2 d;
    void main(){ vec4 s=vec4(0.); float w=0.;
      for(int i=-7;i<=7;i++){ float x=float(i)/3.5, g=exp(-.5*x*x); s+=g*texture(t,uv+d*float(i)); w+=g; }
      o=s/w; }`,
  // коэффициенты guided filter: сглаживает кожу, но держит края
  ga: HEAD + `uniform sampler2D m, q; uniform float eps;
    void main(){ vec3 a=texture(m,uv).rgb; vec3 v=max(texture(q,uv).rgb-a*a,0.); o=vec4(v/(v+eps),1.); }`,
  gb: HEAD + `uniform sampler2D m, a; void main(){ vec3 c=texture(m,uv).rgb; o=vec4(c*(1.-texture(a,uv).rgb),1.); }`,
  // цвет кожи, взвешенный по маске: местный тон без волос и фона
  tone: HEAD + `uniform sampler2D t, k; uniform vec4 box;
    void main(){ vec2 f=(uv-box.xy)/box.zw; float in_=step(0.,f.x)*step(f.x,1.)*step(0.,f.y)*step(f.y,1.);
      float w=texture(k,f).r*in_; vec3 c=texture(t,uv).rgb;
      w*=smoothstep(.12,.3,dot(c,vec3(.299,.587,.114)))+.001; o=vec4(c*w,w); }`,
  final: HEAD + `
    uniform sampler2D t, A, B, L, k0, k1, k2, k3, k4; uniform vec2 dn; uniform vec4 box; uniform vec2 px; uniform float on;
    uniform float smooth_, texture_, even, under, matte, glow, blush, lips, contour, eyes, liner, teeth, brow, lash, shadow, gloss;
    uniform vec3 lipC, blushC;
    float Y(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
    vec3 soft(vec3 b, vec3 s){ return mix(2.*b*s+b*b*(1.-2.*s), 2.*b*(1.-s)+sqrt(max(b,0.))*(2.*s-1.), step(.5,s)); }
    void main(){
      vec3 src=texture(t,uv).rgb; vec2 f=(uv-box.xy)/box.zw;
      if(on<.001||f.x<0.||f.y<0.||f.x>1.||f.y>1.){ o=vec4(src,1.); return; }
      float skin=texture(k0,f).r; vec3 m1=texture(k1,f).rgb, m2=texture(k2,f).rgb; vec3 m3=texture(k3,f).rgb, m4=texture(k4,f).rgb;
      vec4 l4=texture(L,uv); vec3 tone=l4.rgb/max(l4.a,.0005);
      // мелкая текстура (поры)
      vec3 lo=src*4.;
      lo+=2.*(texture(t,uv+vec2(px.x,0)).rgb+texture(t,uv-vec2(px.x,0)).rgb+texture(t,uv+vec2(0,px.y)).rgb+texture(t,uv-vec2(0,px.y)).rgb);
      lo+=texture(t,uv+px).rgb+texture(t,uv-px).rgb+texture(t,uv+vec2(px.x,-px.y)).rgb+texture(t,uv+vec2(-px.x,px.y)).rgb;
      lo/=16.; vec3 fine=src-lo;
      // не трогаем волосы, ноздри, оправу очков
      vec3 dc=(lo-Y(lo))-(tone-Y(tone));
      float gate=(1.-smoothstep(.10,.20,length(dc)))*smoothstep(-.42,-.24,Y(lo)-Y(tone));
      float s=skin*gate;
      vec3 q=clamp(texture(A,uv).rgb*lo+texture(B,uv).rgb,0.,1.);
      vec3 c=mix(src, q+fine*(.25+1.*texture_), smooth_*s);
      // ровный тон: покраснения и пятна уходят к местному тону, светотень остаётся
      float y=Y(c); c=mix(c, y+(tone-Y(tone)), even*.45*s);
      float d=Y(c)-Y(tone);
      // под глазами: берём цвет со щеки ниже, убираем и темноту, и синеву
      vec4 l2=texture(L,uv+dn); vec3 chk=l2.a>.002?l2.rgb/l2.a:tone; float ub=min(m2.r*1.25,1.)*under*(1.-smoothstep(.10,.24,length(dc)))*skin;
      float uy=Y(c), ut=Y(chk)*.985; vec3 uc=mix(c, q+fine*.5, .8); uc+=max(ut-Y(uc),0.)*.85; uc=mix(uc, Y(uc)+(chk-Y(chk)), .8);
      c=mix(c,uc,ub);
      c-=max(d-.05,0.)*matte*.6*s;
      // сияние
      float hl=m2.b*s*glow; c=1.-(1.-c)*(1.-hl*vec3(.34,.28,.21)*smoothstep(.25,.75,y));
      c=mix(c, soft(c,vec3(.525,.512,.50)), glow*.35*s);
      // румянец и скульптор
      c=mix(c, soft(c,blushC), m2.g*blush*gate);
      c*=mix(vec3(1.), vec3(.76,.68,.63), m3.g*contour*gate*.7);
      // губы: цвет меняется, рельеф и блики остаются
      float ly=Y(c); float lr=ly/max(Y(tone)*.8,.08); vec3 lc=clamp(lipC*lr+max(lr-1.15,0.)*.35,0.,1.);
      c=mix(c, lc, m1.r*lips*.85);
      // блеск на губах
      float gls=m1.r*gloss; float sp=smoothstep(1.02,1.35,ly/max(Y(tone)*.8,.08));
      c+=gls*(sp*vec3(.08,.075,.075)+m4.b*vec3(.27,.25,.245));
      // тени на веках и брови
      c*=mix(vec3(1.),vec3(.66,.53,.47),m4.g*shadow*.85*(1.-m1.g));
      vec3 bc=mix(c*.42, tone*vec3(.30,.235,.20), .45); c=mix(c,bc,min(m4.r,1.)*brow*.78);
      // глаза и зубы
      vec3 e=c+(c-lo)*1.4; e=mix(e,vec3(Y(e)),.25*smoothstep(.35,.6,Y(c))); e=1.-(1.-clamp(e,0.,1.))*(1.-.24*smoothstep(.18,.6,Y(c)));
      c=mix(c,e,m1.g*eyes);
      float ty=Y(c); float tw=m1.b*teeth*smoothstep(.32,.5,ty)*(1.-smoothstep(.22,.4,c.r-c.b));
      c=mix(c, mix(c,vec3(ty),.65)*1.08+.02, tw);
      c=mix(c,vec3(.055,.04,.038),clamp(m3.r*liner*.92,0.,1.)); c=mix(c,vec3(.05,.036,.034),clamp(m3.b*lash*1.15,0.,.95));
      o=vec4(mix(src,clamp(c,0.,1.),on),1.);
    }`
};

// точки лица
const OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
const EYE_R=[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7];
const EYE_L=[263,466,388,387,386,385,384,398,362,382,381,380,374,373,390,249];
const BROW_R=[70,63,105,66,107,55,65,52,53,46], BROW_L=[300,293,334,296,336,285,295,282,283,276];
const LIP_O=[61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146];
const LIP_I=[78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95];

// 0: готовый ролик и стоп-кадр, 1: просмотр, 2: живая камера, 3: камера на медленном телефоне
const LEVEL=[{work:960,mask:1,det:512},{work:560,mask:.6,det:352},{work:448,mask:.5,det:320},{work:360,mask:.42,det:256}], SIZES=[384,640,256,896,896];

export class Engine {
  constructor(canvas){
    this.canvas=canvas; this.lm=null; this.on=0;
    const gl=this.gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});
    if(!gl) throw new Error('webgl2');
    this.half=!!(gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float'));
    if(!this.half) throw new Error('float');
    const vs=this.sh(gl.VERTEX_SHADER,VS); this.pr={};
    for(const n in FS){
      const p=gl.createProgram(); gl.attachShader(p,vs); gl.attachShader(p,this.sh(gl.FRAGMENT_SHADER,FS[n]));
      gl.bindAttribLocation(p,0,'p'); gl.linkProgram(p);
      if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u={}, k=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);
      for(let i=0;i<k;i++){ const a=gl.getActiveUniform(p,i); u[a.name]={l:gl.getUniformLocation(p,a.name),t:a.type}; }
      this.pr[n]={p,u};
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    this.src=this.tex(); this.level=0; this.mk=SIZES.map(z=>{ const c=document.createElement('canvas'); c.width=c.height=z; return {c,x:c.getContext('2d',{willReadFrequently:true}),t:this.tex()}; });
    this.frame=document.createElement('canvas'); this.fx=this.frame.getContext('2d',{alpha:false});
    this.det=document.createElement('canvas'); this.dx=this.det.getContext('2d',{alpha:false});
    this.rt={};
  }
  sh(t,s){ const gl=this.gl,h=gl.createShader(t); gl.shaderSource(h,s); gl.compileShader(h);
    if(!gl.getShaderParameter(h,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); return h; }
  tex(){ const gl=this.gl,t=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t);
    for(const [a,b] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D,a,b);
    return t; }
  target(n,w,h,eight){ const gl=this.gl; let r=this.rt[n]; if(r&&r.w===w&&r.h===h) return r;
    if(r){ gl.deleteTexture(r.t); gl.deleteFramebuffer(r.f); }
    const t=this.tex(); eight?gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null):gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.HALF_FLOAT,null);
    const f=gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER,f); gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
    return this.rt[n]={t,f,w,h}; }
  run(name,dst,u){ const gl=this.gl,{p,u:loc}=this.pr[name]; gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER,dst?dst.f:null); gl.viewport(0,0,dst?dst.w:this.canvas.width,dst?dst.h:this.canvas.height);
    let k=0;
    for(const n in u){ const l=loc[n]; if(!l) continue; const v=u[n];
      if(l.t===gl.SAMPLER_2D){ gl.activeTexture(gl.TEXTURE0+k); gl.bindTexture(gl.TEXTURE_2D,v); gl.uniform1i(l.l,k++); }
      else if(l.t===gl.FLOAT) gl.uniform1f(l.l,v); else if(l.t===gl.FLOAT_VEC2) gl.uniform2fv(l.l,v);
      else if(l.t===gl.FLOAT_VEC3) gl.uniform3fv(l.l,v); else gl.uniform4fv(l.l,v); }
    gl.drawArrays(gl.TRIANGLES,0,3); }
  blur(tex,n,w,h,r){ // r: радиус (сигма) в пикселях цели
    const st=r/3.5, a=this.target(n+'x',w,h), b=this.target(n,w,h);
    this.run('blur',a,{t:tex,d:[st/w,0]}); this.run('blur',b,{t:a.t,d:[0,st/h]}); return b.t; }

  async load(onStage){
    const add=f=>new Promise((ok,no)=>{ const s=document.createElement('script'); s.src=f; s.onload=ok; s.onerror=()=>no(new Error(f)); document.head.append(s); });
    await Promise.all([add('face_mesh.js'),add('face_data.js')]);
    const base=new URL('.',document.baseURI).href, blobs={};
    for(const f in window.FACE_DATA){ const s=atob(window.FACE_DATA[f]), u=new Uint8Array(s.length); for(let i=0;i<s.length;i++) u[i]=s.charCodeAt(i); blobs[f]=URL.createObjectURL(new Blob([u])); }
    window.FACE_DATA=null;
    const fm=this.fm=new window.FaceMesh({locateFile:f=>blobs[f]||base+f});
    fm.setOptions({maxNumFaces:1,refineLandmarks:true,minDetectionConfidence:.5,minTrackingConfidence:.5});
    fm.onResults(r=>{ this.hit=r.multiFaceLandmarks&&r.multiFaceLandmarks[0]||null; });
    onStage&&onStage(); await fm.initialize();
  }
  reset(){ this.lm=null; this.on=0; this.miss=0; this.fm&&this.fm.reset(); }

  setLevel(n){ if(n===this.level) return; this.level=n; this.mk.forEach((k,i)=>{ k.c.width=k.c.height=Math.round(SIZES[i]*LEVEL[n].mask); }); }
  // src: видео (быстрый путь, сразу в видеокарту) или функция draw(ctx,w,h) для сборки ролика.
  // Лицо ищем именно на этом кадре, чтобы маска не отставала. skip: взять лицо с прошлого кадра
  async setFrame(src,W,H,skip){
    const gl=this.gl, fn=typeof src==='function';
    if(this.canvas.width!==W||this.canvas.height!==H){ this.canvas.width=W; this.canvas.height=H; }
    if(fn){ if(this.frame.width!==W||this.frame.height!==H){ this.frame.width=W; this.frame.height=H; } src(this.fx,W,H); }
    const pic=fn?this.frame:src;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true); gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.src); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pic);
    if(skip&&this.lm) return;
    const k=Math.min(1,LEVEL[this.level].det/Math.max(W,H)), w=Math.round(W*k), h=Math.round(H*k);
    if(this.det.width!==w||this.det.height!==h){ this.det.width=w; this.det.height=h; }
    this.dx.drawImage(pic,0,0,w,h);
    this.hit=null; await this.fm.send({image:this.det}); this.track(W,H);
  }
  track(W,H){
    if(this.lm&&this.tw&&this.tw!==W){ const k=W/this.tw; for(const q of this.lm){ q[0]*=k; q[1]*=k; } this.size*=k; } this.tw=W;
    if(!this.hit){ this.miss=(this.miss||0)+1; this.on=Math.max(0,this.on-.34); if(!this.on) this.lm=null; return; }
    this.miss=0;
    const n=this.hit.map(p=>[p.x*W,p.y*H]), size=Math.hypot(n[454][0]-n[234][0],n[454][1]-n[234][1])||1;
    if(!this.lm){ this.lm=n; }
    else {
      let mv=0; for(const i of [1,33,263,61,291]) mv+=Math.hypot(n[i][0]-this.lm[i][0],n[i][1]-this.lm[i][1])/size/5;
      const a=mv>.25?1:Math.min(1,.4+mv*40); // стоит на месте: гасим дрожь, двигается: без отставания
      for(let i=0;i<n.length;i++){ const o=this.lm[i],q=n[i]; o[0]+=(q[0]-o[0])*a; o[1]+=(q[1]-o[1])*a; }
    }
    this.size=size; this.on=1;
  }
  masks(W,H){
    const P=this.P, S=this.size; let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
    for(const i of OVAL){ x0=Math.min(x0,P[i][0]); x1=Math.max(x1,P[i][0]); y0=Math.min(y0,P[i][1]); y1=Math.max(y1,P[i][1]); }
    const m=S*.14; x0-=m; y0-=m; x1+=m; y1+=m; const w=x1-x0,h=y1-y0,N=512;
    this.box=[x0/W,1-y1/H,w/W,h/H];
    const X=i=>(P[i][0]-x0)/w*N, Yy=i=>(P[i][1]-y0)/h*N, u=N/w*S; // u: ширина лица в пикселях маски
    const cx=X(168), cy=Yy(168);
    const path=(c,ids,grow=1)=>{ let mx=0,my=0; for(const i of ids){ mx+=X(i); my+=Yy(i); } mx/=ids.length; my/=ids.length;
      ids.forEach((i,k)=>{ const x=mx+(X(i)-mx)*grow,y=my+(Yy(i)-my)*grow; k?c.lineTo(x,y):c.moveTo(x,y); }); c.closePath(); };
    const fill=(c,col,ids,g)=>{ c.fillStyle=col; c.beginPath(); path(c,ids,g); c.fill(); };
    const spot=(c,col,x,y,rx,ry,rot,a=1)=>{ c.save(); c.translate(x,y); c.rotate(rot); c.scale(rx,ry);
      const g=c.createRadialGradient(0,0,0,0,0,1); for(let i=0;i<=6;i++){ const t=i/6; g.addColorStop(t,`rgba(${col},${a*(1-t)*(1-t)*(1+2*t)})`); }
      c.fillStyle=g; c.fillRect(-1,-1,2,2); c.restore(); };
    for(const k of this.mk){ k.x.setTransform(k.c.width/N,0,0,k.c.width/N,0,0); k.x.globalCompositeOperation='source-over'; k.x.fillStyle='#000'; k.x.fillRect(0,0,N,N); }
    const [a,b,c,d,e]=this.mk.map(k=>k.x);
    const roll=Math.atan2(Yy(263)-Yy(33),X(263)-X(33));
    // 0: кожа
    fill(a,'#f00',OVAL,.985);
    fill(a,'#000',EYE_R,1.22); fill(a,'#000',EYE_L,1.22); fill(a,'#000',BROW_R,1.08); fill(a,'#000',BROW_L,1.08); fill(a,'#000',LIP_O,1.04);
    // 1: губы / глаза / зубы
    b.globalCompositeOperation='lighter';
    b.fillStyle='#f00'; b.beginPath(); path(b,LIP_O,.985); path(b,LIP_I); b.fill('evenodd');
    fill(b,'#0f0',EYE_R,.94); fill(b,'#0f0',EYE_L,.94); fill(b,'#00f',LIP_I,.97);
    // 2: под глазами / румянец / блики
    c.globalCompositeOperation='lighter';
    const side=(p,q,t)=>[X(p)+(X(q)-X(p))*t,Yy(p)+(Yy(q)-Yy(p))*t];
    for(const [bag,chk,out,sg,bone] of [[230,50,234,1,117],[450,280,454,-1,346]]){
      const [tr,lo,ou]=bag===230?[232,145,228]:[452,374,448];
      spot(c,'255,0,0',X(bag),Yy(bag)-u*.004,u*.2,u*.085,roll,.8); spot(c,'255,0,0',X(tr),Yy(tr),u*.12,u*.07,roll+sg*.5,.8); spot(c,'255,0,0',X(ou),Yy(ou),u*.11,u*.06,roll-sg*.35,.45);
      const [bx,by]=side(chk,out,.18); spot(c,'0,255,0',bx,by-u*.02,u*.25,u*.15,roll+sg*-.45,.95);
      const [hx,hy]=side(bone,out,.3); spot(c,'0,0,255',hx,hy,u*.17,u*.075,roll+sg*-.5,1);
    }
    const nr=Math.atan2(Yy(4)-Yy(168),X(4)-X(168));
    spot(c,'0,0,255',(X(168)+X(4))/2,(Yy(168)+Yy(4))/2,u*.24,u*.045,nr,.8);
    spot(c,'0,0,255',X(151),Yy(151),u*.2,u*.12,roll,.55); spot(c,'0,0,255',X(0),Yy(0)-u*.012,u*.05,u*.025,roll,.7);
    // 3: стрелки / скульптор / ресницы, 4: брови / тени / блеск губ
    d.globalCompositeOperation='lighter'; e.globalCompositeOperation='lighter';
    const UP=[Math.sin(roll),-Math.cos(roll)];
    const along=(pts,t)=>{ const f=t*(pts.length-1),i=Math.min(pts.length-2,Math.floor(f)),q=f-i; return [pts[i][0]+(pts[i+1][0]-pts[i][0])*q,pts[i][1]+(pts[i+1][1]-pts[i][1])*q]; };
    const hair=(c,x,y,dx,dy,bx,by,w)=>{ // сужающийся волосок с изгибом
      const L=Math.hypot(dx,dy)||1, nx=-dy/L*w, ny=dx/L*w, mx=x+dx*.5+bx, my=y+dy*.5+by;
      c.beginPath(); c.moveTo(x-nx,y-ny); c.quadraticCurveTo(mx-nx*.7,my-ny*.7,x+dx,y+dy); c.quadraticCurveTo(mx+nx*.7,my+ny*.7,x+nx,y+ny); c.closePath(); c.fill(); };
    const rnd=k=>{ const v=Math.sin(k*127.1)*43758.5; return v-Math.floor(v); };
    for(const [up,dn,o1,o2,mid,low,bT,bB] of [
      [[133,173,157,158,159,160,161,246,33],[133,155,154,153,145,144,163,7,33],33,133,159,145,[107,66,105,63,70],[55,65,52,53,46]],
      [[362,398,384,385,386,387,388,466,263],[362,382,381,380,374,373,390,249,263],263,362,386,374,[336,296,334,293,300],[285,295,282,283,276]]]){
      const ex=X(o1)-X(o2), ey=Yy(o1)-Yy(o2), L=Math.hypot(ex,ey)||1, O=[ex/L,ey/L]; // O: наружу
      const open=Math.min(1,Math.max(0,(Math.hypot(X(mid)-X(low),Yy(mid)-Yy(low))/L-.07)/.16)), lid=up.map(i=>[X(i),Yy(i)]), bot=dn.map(i=>[X(i),Yy(i)]);
      // стрелка: тонкая у носа, к виску толще и вверх
      const th=u*.015, top=[];
      lid.forEach((q,k)=>{ const t=k/(lid.length-1), g=th*Math.max(0,(t-.3)/.7)**1.4; top.push([q[0]+UP[0]*g,q[1]+UP[1]*g]); });
      const tip=[X(o1)+O[0]*u*.052+UP[0]*u*.028,Yy(o1)+O[1]*u*.052+UP[1]*u*.028];
      d.fillStyle='#f00'; d.beginPath(); lid.forEach((q,k)=>k?d.lineTo(q[0],q[1]):d.moveTo(q[0],q[1]));
      d.quadraticCurveTo(X(o1)+O[0]*u*.03+UP[0]*u*.006,Yy(o1)+O[1]*u*.03+UP[1]*u*.006,tip[0],tip[1]);
      const tl=top[top.length-1]; d.quadraticCurveTo(X(o1)+O[0]*u*.022+UP[0]*u*.024,Yy(o1)+O[1]*u*.022+UP[1]*u*.024,tl[0],tl[1]);
      top.reverse().forEach(q=>d.lineTo(q[0],q[1])); d.closePath(); d.fill();
      // тушь: веер, снаружи длиннее; при моргании ресницы опускаются
      const lift=-.7+1.6*open;
      const lash=(t,len,a,w)=>{ const q=along(lid,t), out=-.25+1.3*t, vx=O[0]*out+UP[0]*lift, vy=O[1]*out+UP[1]*lift, m=Math.hypot(vx,vy)||1, dx=vx/m*len, dy=vy/m*len;
        d.fillStyle=`rgba(0,0,255,${a})`; hair(d,q[0],q[1],dx,dy,(O[0]*.2-UP[0]*.2*lift)*len,(O[1]*.2-UP[1]*.2*lift)*len,w); };
      for(let k=0;k<30;k++){ const j=rnd(k+(o1===33?0:50)), t=.24+.75*(k+.5*(j-.5))/29, g=Math.min(1,(t-.2)/.65);
        const len=u*(.012+.036*Math.pow(g,1.2))*(.62+.55*j); lash(t,len,.45+.4*g,u*(.0011+.0010*g));
        if(k%3===0) lash(t+.012,len*1.12,.4+.4*g,u*(.0011+.0010*g)); }
      for(let k=0;k<9;k++){ const t=.55+.42*k/8, q=along(bot,t), j=rnd(k+90), len=u*(.005+.009*t)*(.7+.5*j), out=.2+.8*t; d.fillStyle='rgba(0,0,255,.3)'; hair(d,q[0],q[1],(O[0]*out-UP[0])*len*.75,(O[1]*out-UP[1])*len*.75,0,0,u*.0012); }
      // межресничный контур: к носу сходит на нет
      d.lineCap='round'; for(let k=2;k<16;k++){ const g=k/16, q1=along(lid,g), q2=along(lid,g+1/16); d.strokeStyle=`rgba(0,0,255,${.5*g})`; d.lineWidth=u*(.001+.0055*g); d.beginPath(); d.moveTo(q1[0],q1[1]); d.lineTo(q2[0],q2[1]); d.stroke(); }
      // тени: внешний уголок к виску и складка
      const er=Math.atan2(O[1],O[0]), sg=O[0]>0?1:-1, cx1=X(o1)+O[0]*u*.02+UP[0]*u*.035, cy1=Yy(o1)+O[1]*u*.02+UP[1]*u*.035;
      spot(e,'0,255,0',cx1,cy1,u*.135,u*.05,roll-sg*.5,.95); spot(e,'0,255,0',X(mid)+O[0]*u*.02+UP[0]*u*.038,Yy(mid)+O[1]*u*.02+UP[1]*u*.038,u*.15,u*.036,roll-sg*.12,.7);
      // брови: мягкая заливка и волоски по росту, хвостик тоньше
      const T=bT.map(i=>[X(i),Yy(i)]), B=bB.map(i=>[X(i),Yy(i)]), at=(t,v)=>{ const a1=along(T,t),b1=along(B,t),w=.5+(v-.5)*(.86-.62*t*t); return [b1[0]+(a1[0]-b1[0])*w,b1[1]+(a1[1]-b1[1])*w]; };
      e.fillStyle='rgba(255,0,0,.42)'; e.beginPath(); for(let k=0;k<=16;k++){ const q=at(.06+.94*k/16,.92); k?e.lineTo(q[0],q[1]):e.moveTo(q[0],q[1]); } for(let k=16;k>=0;k--){ const q=at(.06+.94*k/16,.06); e.lineTo(q[0],q[1]); } e.closePath(); e.fill();
      e.fillStyle='rgba(255,0,0,.5)';
      for(let k=0;k<70;k++){ const t=.02+.95*rnd(k+7), v=.08+.6*rnd(k+31), q=at(t,v), len=u*(.036-.010*t)*(.8+.4*rnd(k+3)), a1=1.25-1.35*t, vx=O[0]*Math.cos(a1)+UP[0]*Math.sin(a1), vy=O[1]*Math.cos(a1)+UP[1]*Math.sin(a1);
        const t2=Math.min(1,t+.08), ax=at(t2,v), dirx=ax[0]-q[0], diry=ax[1]-q[1], dl=Math.hypot(dirx,diry)||1, w2=.35+.5*t; hair(e,q[0],q[1],(vx*(1-w2)+dirx/dl*w2)*len,(vy*(1-w2)+diry/dl*w2)*len,0,0,u*.0022); }
    }
    // влажный блик на губах
    const mxl=(i,j,t)=>[X(i)+(X(j)-X(i))*t,Yy(i)+(Yy(j)-Yy(i))*t], g1=mxl(14,17,.42), g2=mxl(13,0,.62);
    spot(e,'0,0,255',g1[0]-Math.cos(roll)*u*.025,g1[1]-Math.sin(roll)*u*.025,u*.075,u*.017,roll,1); spot(e,'0,0,255',g1[0]+Math.cos(roll)*u*.055,g1[1]+Math.sin(roll)*u*.055,u*.03,u*.012,roll,.6);
    spot(e,'0,0,255',g2[0]-Math.cos(roll)*u*.035,g2[1]-Math.sin(roll)*u*.035,u*.03,u*.010,roll+.25,.7); spot(e,'0,0,255',g2[0]+Math.cos(roll)*u*.035,g2[1]+Math.sin(roll)*u*.035,u*.03,u*.010,roll-.25,.7);
    spot(d,'0,255,0',X(17)-UP[0]*u*.03,Yy(17)-UP[1]*u*.03,u*.11,u*.022,roll,.5); // тень под нижней губой
    for(const [p,q,sg] of [[132,205,1],[361,425,-1]]){ const [sx,sy]=side(p,q,.38); spot(d,'0,255,0',sx,sy,u*.27,u*.085,roll+sg*-.5,.9); }
    for(const [p,q] of [[196,50],[419,280]]){ const [sx,sy]=side(p,q,.06); spot(d,'0,255,0',sx,sy,u*.16,u*.026,nr,.5); }
    const gl=this.gl; gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true); gl.activeTexture(gl.TEXTURE0);
    for(const k of this.mk){ gl.bindTexture(gl.TEXTURE_2D,k.t); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,k.c); }
    this.k0=this.blur(this.mk[0].t,'k0',this.mk[0].c.width,this.mk[0].c.width,this.mk[0].c.width*S/w*.022);
    this.k1=this.blur(this.mk[1].t,'k1',this.mk[1].c.width,this.mk[1].c.width,this.mk[1].c.width*S/w*.006);
    this.k3=this.blur(this.mk[3].t,'k3',this.mk[3].c.width,this.mk[3].c.width,this.mk[3].c.width*S/w*.0013); this.k4=this.blur(this.mk[4].t,'k4',this.mk[4].c.width,this.mk[4].c.width,this.mk[4].c.width*S/w*.0026);
  }
  prepare(W,H){
    this.masks(W,H);
    const q=Math.min(1,LEVEL[this.level].work/Math.max(W,H)), w=Math.round(W*q), h=Math.round(H*q), r=this.size*q*.028;
    const I=this.target('I',w,h); this.run('copy',I,{t:this.W.t});
    const J=this.target('J',w,h); this.run('square',J,{t:I.t});
    const m=this.blur(I.t,'m',w,h,r), s=this.blur(J.t,'s',w,h,r);
    const a=this.target('a',w,h); this.run('ga',a,{m,q:s,eps:.006});
    const b=this.target('b',w,h); this.run('gb',b,{m,a:a.t});
    this.A=this.blur(a.t,'A',w,h,r*.7); this.B=this.blur(b.t,'B',w,h,r*.7);
    const tw=w>>2, th=h>>2, T=this.target('T',tw,th); this.run('tone',T,{t:I.t,k:this.k0,box:this.box});
    this.L=this.blur(T.t,'L',tw,th,this.size*q/4*.11);
  }
  // точки пластики. d: сдвиг, kx/ky: увеличение вдоль и поперёк лица
  shape(p,s){
    const P=this.lm, u=this.size, A=[], a=Math.atan2(P[263][1]-P[33][1],P[263][0]-P[33][0]), ax=[Math.cos(a),Math.sin(a)], up=[ax[1],-ax[0]];
    this.ax=ax; const mid=P[168], add=(x,y,r,dx,dy,kx=0,ky=0)=>{ if(Math.abs(dx)+Math.abs(dy)>.05||kx||ky) A.push([x,y,r*u,dx,dy,kx,ky]); };
    const mv=(i,r,out,upw,sg)=>add(P[i][0],P[i][1],r,(ax[0]*out*sg+up[0]*upw)*u,(ax[1]*out*sg+up[1]*upw)*u);
    // поворот головы: дальняя сторона уже, её тянем меньше
    const wl=Math.hypot(P[234][0]-mid[0],P[234][1]-mid[1]), wr=Math.hypot(P[454][0]-mid[0],P[454][1]-mid[1]);
    for(const [sg,k,c1,c2,c3,jw,crn,eo,ei,bt,bm] of [[-1,Math.min(1,wl/wr),132,172,150,205,61,33,133,70,105],[1,Math.min(1,wr/wl),361,397,379,425,291,263,362,300,334]]){
      const sl=p.slim*s*k, li=p.lift*s, fx=p.fox*s*k, es=p.eyeSize*s;
      mv(c1,.30,-.016*sl,.008*li,sg); mv(c2,.30,-.026*sl,.018*li,sg); mv(c3,.26,-.018*sl,.014*li,sg);
      mv(jw,.24,.004*li,.016*li,sg); mv(crn,.12,0,.010*li,sg);
      const cx=(P[eo][0]+P[ei][0])/2, cy=(P[eo][1]+P[ei][1])/2; add(cx,cy,.215,0,0,.075*es,.15*es);
      mv(eo,.14,.010*fx,.019*fx,sg); mv(ei,.07,-.003*fx,-.002*fx,sg); mv(bt,.17,.004*fx,.015*fx+.009*li,sg); mv(bm,.18,0,.009*fx+.008*li,sg);
    }
    const lx=(P[61][0]+P[291][0])/2, ly=(P[0][1]+P[17][1])/2, lp=p.lipSize*s; add(lx,ly,.29,0,0,.05*lp,.26*lp);
    return A;
  }
  warpAt(A,x,y){ let dx=0,dy=0; const [ax,ay]=this.ax;
    for(const [cx,cy,r,ex,ey,kx,ky] of A){ const vx=x-cx,vy=y-cy; let q=1-(vx*vx+vy*vy)/(r*r); if(q<=0) continue; q*=q; const m=(vx*ax+vy*ay)*kx, n=(-vx*ay+vy*ax)*ky; dx+=q*(ex+ax*m-ay*n); dy+=q*(ey+ay*m+ax*n); }
    return [dx,dy]; }
  render(p,strength=1){
    if(!this.lm){ this.run('copy',null,{t:this.src}); return; }
    const W=this.canvas.width,H=this.canvas.height,f=Math.max(1,this.size/420), s=strength, A=this.shape(p,s*this.on);
    const wa=new Float32Array(112), wb=new Float32Array(112); A.slice(0,28).forEach((v,i)=>{ wa.set([v[0],v[1],v[2],0],i*4); wb.set([v[3],v[4],v[5],v[6]],i*4); });
    this.W=this.target('W',W,H,true); this.run('warp',this.W,{t:this.src,'wa[0]':wa,'wb[0]':wb,wh:[W,H],ax:this.ax,n:A.length});
    this.P=this.lm.map(([x,y])=>{ let a=x,b=y; for(let k=0;k<5;k++){ const D=this.warpAt(A,a,b); a=x+D[0]; b=y+D[1]; } return [a,b]; });
    this.prepare(W,H);
    const o={}; for(const k of ['smooth','even','under','matte','glow','blush','lips','contour','eyes','liner','teeth','brow','lash','shadow','gloss']) o[k==='smooth'?'smooth_':k]=p[k]*s;
    const dn=this.size*.15;
    this.run('final',null,{...o,texture_:p.texture,t:this.W.t,A:this.A,B:this.B,L:this.L,k0:this.k0,k1:this.k1,k2:this.mk[2].t,k3:this.k3,k4:this.k4,box:this.box,px:[f/W,f/H],on:this.on,
      dn:[-this.ax[1]*dn/W,-this.ax[0]*dn/H],lipC:rgb(p.lipColor),blushC:rgb(p.blushColor)});
  }
}
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
