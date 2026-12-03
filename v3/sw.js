const CACHE='starosta-v3-v12';
const BASE=new URL('../',self.location.href);
const SHELL=[
  "club/legal.js","club/ux.js","club/appearance.js","club/appearance.css","club/","club/index.html","club/app.js","club/styles.css","club/games.js","club/fairness.js",
  "v3/","v3/index.html","schedule.json","data/curriculum.json","ui-mode.js","whats-new.js","icon-180.png",
  "local-copy.js","v3/manifest.webmanifest","v3/styles.css?v=v3-10","config.js?v=ui11","api-transport.js?v=ui11","v3/app.js?v=v3-12","v3/dialogs.js?v=v3-5","v3/cloud.js?v=v3-12"
].map(path=>new URL(path,BASE).href);
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&(k.startsWith('starosta-v3-'))).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==BASE.origin||!u.pathname.startsWith(BASE.pathname)||u.pathname.includes('/api/'))return;
 e.respondWith((async()=>{
  const cache=await caches.open(CACHE);
   try{
    const response=await fetch(e.request);
    if(response.status===200)cache.put(e.request,response.clone()).catch(()=>{});
    return response;
  }catch(_){
   const cached=await cache.match(e.request);if(cached)return cached;
   if(e.request.mode==='navigate'){
    const entry='v3/index.html';
    const page=await cache.match(new URL(entry,BASE).href);if(page)return page;
   }
   return new Response('Offline',{status:503});
  }
 })());
});
