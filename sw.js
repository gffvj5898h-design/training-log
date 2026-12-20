// Only cache public application files. The journal lives in localStorage and IndexedDB.
const CACHE='training-shell-v4';
const root=new URL('./',self.location.href);
const index=new URL('index.html',root).href;
const assets=['manifest.json','icon.png','icon.svg'].map(path=>new URL(path,root).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 const response=await fetch(index,{cache:'reload'});
 if(!response.ok||!(await response.clone().text()).includes('name="training-version"'))throw Error('Missing training app');
 await cache.put(index,response);
 await cache.addAll(assets);
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await caches.delete('training-shell-v3');
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==root.origin)return;
 const page=request.mode==='navigate'&&(url.pathname===root.pathname||url.pathname===new URL(index).pathname);
 if(!page&&!assets.includes(url.href))return;
 event.respondWith((async()=>{
  let response;
  try{response=await fetch(request)}catch{}
  if(response?.ok){
   if(page&&response.headers.get('content-type')?.includes('text/html')){
    try{
     const copy=response.clone();
     if((await copy.clone().text()).includes('name="training-version"'))await (await caches.open(CACHE)).put(index,copy);
    }catch{}
   }
   return response;
  }
  if(response&&response.status<500)return response;
  return (await (await caches.open(CACHE)).match(page?index:request))||response||Response.error();
 })());
});