// Движок маски: лицо находит MediaPipe Face Mesh, картинку считает WebGL2.
// Всё работает на устройстве, видео никуда не отправляется.

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;

const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;`;

const FS = {
  copy: HEAD + `uniform sampler2D t; void main(){ o = texture(t,uv); }`,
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
    uniform sampler2D t, A, B, L, k0, k1, k2, k3; uniform vec4 box; uniform vec2 px; uniform float on;
    uniform float smooth_, texture_, even, under, matte, glow, blush, lips, contour, eyes, liner, teeth;
    uniform vec3 lipC, blushC;
    float Y(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
    vec3 soft(vec3 b, vec3 s){ return mix(2.*b*s+b*b*(1.-2.*s), 2.*b*(1.-s)+sqrt(max(b,0.))*(2.*s-1.), step(.5,s)); }
    void main(){
      vec3 src=texture(t,uv).rgb; vec2 f=(uv-box.xy)/box.zw;
      if(on<.001||f.x<0.||f.y<0.||f.x>1.||f.y>1.){ o=vec4(src,1.); return; }
      float skin=texture(k0,f).r; vec3 m1=texture(k1,f).rgb, m2=texture(k2,f).rgb; vec2 m3=texture(k3,f).rg;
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
      float y=Y(c); c=mix(c, y+(tone-Y(tone)), even*.6*s);
      float d=Y(c)-Y(tone);
      c+=(tone-Y(tone)+1.)*max(-d,0.)*under*.75*m2.r*gate;
      c-=max(d-.05,0.)*matte*.6*s;
      // сияние
      float hl=m2.b*s*glow; c=1.-(1.-c)*(1.-hl*vec3(.30,.27,.23)*smoothstep(.25,.75,y));
      c=mix(c, soft(c,vec3(.56,.55,.54)), glow*.6*s);
      // румянец и скульптор
      c=mix(c, soft(c,blushC), m2.g*blush*gate);
      c*=mix(vec3(1.), vec3(.76,.68,.63), m3.g*contour*gate*.7);
      // губы: цвет меняется, рельеф и блики остаются
      float ly=Y(c); float lr=ly/max(Y(tone)*.8,.08); vec3 lc=clamp(lipC*lr+max(lr-1.15,0.)*.35,0.,1.);
      c=mix(c, lc, m1.r*lips*.85);
      // глаза и зубы
      vec3 e=c+(c-lo)*.9; e=1.-(1.-clamp(e,0.,1.))*(1.-.16*smoothstep(.2,.7,Y(c)));
      c=mix(c,e,m1.g*eyes);
      float ty=Y(c); float tw=m1.b*teeth*smoothstep(.32,.5,ty)*(1.-smoothstep(.22,.4,c.r-c.b));
      c=mix(c, mix(c,vec3(ty),.65)*1.08+.02, tw);
      c*=1.-m3.r*liner*.85;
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
    this.src=this.tex(); this.mk=[0,1,2,3].map(()=>{ const c=document.createElement('canvas'); c.width=c.height=512; return {c,x:c.getContext('2d'),t:this.tex()}; });
    this.frame=document.createElement('canvas'); this.fx=this.frame.getContext('2d',{alpha:false});
    this.det=document.createElement('canvas'); this.dx=this.det.getContext('2d',{alpha:false});
    this.rt={};
  }
  sh(t,s){ const gl=this.gl,h=gl.createShader(t); gl.shaderSource(h,s); gl.compileShader(h);
    if(!gl.getShaderParameter(h,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); return h; }
  tex(){ const gl=this.gl,t=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t);
    for(const [a,b] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D,a,b);
    return t; }
  target(n,w,h){ const gl=this.gl; let r=this.rt[n]; if(r&&r.w===w&&r.h===h) return r;
    if(r){ gl.deleteTexture(r.t); gl.deleteFramebuffer(r.f); }
    const t=this.tex(); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.HALF_FLOAT,null);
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

  // draw(ctx,w,h) рисует кадр; после этого ищем лицо именно на нём, чтобы маска не отставала
  async setFrame(draw,W,H){
    for(const c of [this.frame,this.canvas]) if(c.width!==W||c.height!==H){ c.width=W; c.height=H; }
    draw(this.fx,W,H);
    const k=Math.min(1,640/Math.max(W,H)), w=Math.round(W*k), h=Math.round(H*k);
    if(this.det.width!==w||this.det.height!==h){ this.det.width=w; this.det.height=h; }
    this.dx.drawImage(this.frame,0,0,w,h);
    this.hit=null; await this.fm.send({image:this.det});
    this.track(W,H);
    const gl=this.gl; gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true); gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.src); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,this.frame);
    if(this.lm) this.prepare(W,H);
  }
  track(W,H){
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
    const P=this.lm, S=this.size; let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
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
    for(const k of this.mk){ k.x.globalCompositeOperation='source-over'; k.x.fillStyle='#000'; k.x.fillRect(0,0,N,N); }
    const [a,b,c,d]=this.mk.map(k=>k.x);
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
      spot(c,'255,0,0',X(bag),Yy(bag)+u*.012,u*.17,u*.075,roll,1);
      const [bx,by]=side(chk,out,.18); spot(c,'0,255,0',bx,by-u*.02,u*.25,u*.15,roll+sg*-.45,.95);
      const [hx,hy]=side(bone,out,.3); spot(c,'0,0,255',hx,hy,u*.17,u*.075,roll+sg*-.5,1);
    }
    const nr=Math.atan2(Yy(4)-Yy(168),X(4)-X(168));
    spot(c,'0,0,255',(X(168)+X(4))/2,(Yy(168)+Yy(4))/2,u*.24,u*.045,nr,.8);
    spot(c,'0,0,255',X(151),Yy(151),u*.2,u*.12,roll,.55); spot(c,'0,0,255',X(0),Yy(0)-u*.012,u*.05,u*.025,roll,.7);
    // 3: стрелки / скульптор
    d.globalCompositeOperation='lighter'; d.fillStyle='#f00';
    for(const [up,o1,o2] of [[[133,173,157,158,159,160,161,246,33],33,133],[[362,398,384,385,386,387,388,466,263],263,362]]){
      const ex=X(o1)-X(o2), ey=Yy(o1)-Yy(o2), L=Math.hypot(ex,ey)||1, nx=ex/L, ny=ey/L, vx=o1===33?-ny:ny, vy=o1===33?nx:-nx; // v: вверх от глаза
      const s=(vx*(X(159)-X(145))+vy*(Yy(159)-Yy(145)))<0?-1:1, U=[vx*s,vy*s], th=u*.017, top=[], bot=[];
      up.forEach((i,k)=>{ const t=k/(up.length-1), g=th*(.15+.85*t); bot.push([X(i),Yy(i)]); top.push([X(i)+U[0]*g,Yy(i)+U[1]*g]); });
      const tip=[X(o1)+nx*u*.05+U[0]*u*.032, Yy(o1)+ny*u*.05+U[1]*u*.032];
      d.beginPath(); bot.concat([tip],top.reverse()).forEach((q,k)=>k?d.lineTo(q[0],q[1]):d.moveTo(q[0],q[1])); d.closePath(); d.fill();
    }
    for(const [p,q,sg] of [[132,205,1],[361,425,-1]]){ const [sx,sy]=side(p,q,.38); spot(d,'0,255,0',sx,sy,u*.27,u*.085,roll+sg*-.5,.9); }
    for(const [p,q] of [[196,50],[419,280]]){ const [sx,sy]=side(p,q,.06); spot(d,'0,255,0',sx,sy,u*.16,u*.026,nr,.5); }
    const gl=this.gl; gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true); gl.activeTexture(gl.TEXTURE0);
    for(const k of this.mk){ gl.bindTexture(gl.TEXTURE_2D,k.t); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,k.c); }
    this.k0=this.blur(this.mk[0].t,'k0',256,256,256*S/w*.022);
    this.k1=this.blur(this.mk[1].t,'k1',512,512,512*S/w*.007);
    this.k3=this.blur(this.mk[3].t,'k3',512,512,512*S/w*.004);
  }
  prepare(W,H){
    this.masks(W,H);
    const q=Math.min(1,960/Math.max(W,H)), w=Math.round(W*q), h=Math.round(H*q), r=this.size*q*.028;
    const I=this.target('I',w,h); this.run('copy',I,{t:this.src});
    const J=this.target('J',w,h); this.run('square',J,{t:I.t});
    const m=this.blur(I.t,'m',w,h,r), s=this.blur(J.t,'s',w,h,r);
    const a=this.target('a',w,h); this.run('ga',a,{m,q:s,eps:.006});
    const b=this.target('b',w,h); this.run('gb',b,{m,a:a.t});
    this.A=this.blur(a.t,'A',w,h,r*.7); this.B=this.blur(b.t,'B',w,h,r*.7);
    const tw=w>>2, th=h>>2, T=this.target('T',tw,th); this.run('tone',T,{t:I.t,k:this.k0,box:this.box});
    this.L=this.blur(T.t,'L',tw,th,this.size*q/4*.11);
  }
  render(p,strength=1){
    if(!this.lm){ this.run('copy',null,{t:this.src}); return; }
    const W=this.canvas.width,H=this.canvas.height,f=Math.max(1,this.size/420), s=strength;
    this.run('final',null,{t:this.src,A:this.A,B:this.B,L:this.L,k0:this.k0,k1:this.k1,k2:this.mk[2].t,k3:this.k3,box:this.box,px:[f/W,f/H],on:this.on,
      smooth_:p.smooth*s,texture_:p.texture,even:p.even*s,under:p.under*s,matte:p.matte*s,glow:p.glow*s,blush:p.blush*s,lips:p.lips*s,contour:p.contour*s,eyes:p.eyes*s,liner:p.liner*s,teeth:p.teeth*s,
      lipC:rgb(p.lipColor),blushC:rgb(p.blushColor)});
  }
}
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
