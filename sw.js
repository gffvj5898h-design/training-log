// Only cache public application files. The journal lives in localStorage and IndexedDB.
const CACHE='training-shell-v5';
const RELEASE='22';
const root=new URL('./',self.location.href);
const index=new URL('index.html',root).href;
const assets=['manifest.json','icon.png','icon.svg'].map(path=>new URL(path,root).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 const response=await fetch(index+'?v='+RELEASE,{cache:'reload'});
 if(!response.ok||!(await response.clone().text()).includes('name="training-version" content="'+RELEASE+'"'))throw Error('Missing training app');
 await cache.put(index,response);
 await cache.addAll(assets);
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim();
 await Promise.all(['training-shell-v3','training-shell-v4'].map(k=>caches.delete(k)));
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==root.origin)return;
 const page=request.mode==='navigate'&&(url.pathname===root.pathname||url.pathname===new URL(index).pathname);
 if(!page&&!assets.includes(url.href))return;
 // A pinned home-screen launch should work even if the server responds with 503.
 // An explicit version link always requests the latest deployment first.
 event.respondWith((async()=>{
  const cached=await caches.open(CACHE).then(c=>c.match(page?index:request)).catch(()=>null);
  if(cached&&(!page||!url.search))return cached;
  try{
   const response=await fetch(request);
   if(response.status>=500&&cached)return cached;
   if(page&&response.ok&&response.headers.get('content-type')?.includes('text/html')){
    try{
     const copy=response.clone();
     if((await copy.clone().text()).includes('name="training-version"'))await (await caches.open(CACHE)).put(index,copy);
    }catch{}
   }
   return response;
  }catch{return cached||Response.error()}
 })());
});
