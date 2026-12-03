const CACHE='starosta-new-v1';
const BASE=new URL('../',self.location.href);
const SHELL=["club/legal.js","club/ux.js","club/appearance.js","club/appearance.css","club/","club/index.html","club/app.js","club/styles.css","club/games.js","club/fairness.js","v2/","v2/index.html","schedule.json","data/curriculum.json","ui-mode.js","whats-new.js","icon-180.png","config.js?v=proxy-1","api-transport.js?v=failover-2","local-copy.js","v2/manifest.webmanifest","v2/styles.css?v=compact-week-1","config.js?v=ui11","api-transport.js?v=ui11","v2/app.js?v=compact-week-1","v2/dialogs.js?v=ui11","v2/cloud.js?v=compact-week-1"].map(path=>new URL(path,BASE).href);
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&(k.startsWith('starosta-new-'))).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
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
    const entry='v2/index.html';
    const page=await cache.match(new URL(entry,BASE).href);if(page)return page;
   }
   return new Response('Offline',{status:503});
  }
 })());
});
