// страницу и код берём из сети (чтобы обновления приходили сразу), без интернета из памяти; тяжёлые файлы держим в памяти
const C='maski-1', BIG=['face_mesh.js','face_data.js','face_mesh_solution_packed_assets_loader.js','face_mesh_solution_simd_wasm_bin.js','face_mesh_solution_simd_wasm_bin.wasm','mediabunny.min.js','f-cyr.woff2','f-lat.woff2'], APP=['./','app.js','engine.js','manifest.webmanifest','icon-180.png','icon-192.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll([...APP,...BIG])).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('maski-')&&n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url); if(e.request.method!=='GET'||u.origin!==location.origin) return;
  if(BIG.includes(u.pathname.split('/').pop())){ e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))); return; }
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{ if(r.ok){ const k=r.clone(); caches.open(C).then(c=>c.put(e.request,k)); } return r; }).catch(()=>caches.match(e.request,{ignoreSearch:true})));
});
