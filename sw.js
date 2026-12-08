// オフラインでも動くようにアプリ本体をキャッシュ（中身を変えたら CACHE の番号を上げる）
const CACHE='zukei-maker-v3';
const ASSETS=['./','./index.html','./geom.js','./app.js','./manifest.json','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
// 新しい版を入れるときは、ブラウザの一時保存（HTTPキャッシュ）を通さずに必ずサーバーから取る
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(u=>new Request(u,{cache:'reload'})))));self.skipWaiting()});
// 同じドメインのほかのアプリのキャッシュは消さない
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('zukei-maker-')&&k!==CACHE).map(k=>caches.delete(k)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  e.respondWith(caches.open(CACHE).then(cc=>cc.match(e.request,{ignoreSearch:true})).then(hit=>{
    const net=fetch(e.request).then(r=>{if(r.ok&&url.origin===location.origin){const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp))}return r}).catch(()=>hit);
    return hit||net;
  }));
});
