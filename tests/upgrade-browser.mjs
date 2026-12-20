// Run from the repository root with v20 index.html and sw.js in .previous-web.
// No traffic to a production journal. Only synthetic history, credentials and health data.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const load=async path=>({html:await readFile(path+'index.html'),worker:await readFile(path+'sw.js')});
const previous=await load(process.argv[2]||'.previous-web/'),current=await load('./');
const from=previous.html.toString().match(/name="training-version" content="(\d+)"/)?.[1]||'20';
const release=current.html.toString().match(/name="training-version" content="(\d+)"/)[1];
let app=previous,unavailable=false;
const server=createServer((req,res)=>{
 const path=req.url.split('?')[0];
 res.setHeader('Cache-Control','no-store');
 if(unavailable){res.writeHead(503,{'Content-Type':'text/plain'});res.end('Service unavailable');return}
 if(path==='/training-log/'||path==='/training-log/index.html'){
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(app.html);
 }else if(path==='/training-log/sw.js'){
  res.setHeader('Content-Type','text/javascript');res.end(app.worker);
 }else{res.end('{}')}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/training-log/';
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox']});
 const errors=[];
 for(const locked of [false,true]){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage();
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('dialog',d=>d.accept());
  app=previous;unavailable=false;
  await page.goto(url+'?v='+from);
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  assert.equal((await page.locator('meta[name="training-version"]').count()?await page.locator('meta[name="training-version"]').getAttribute('content'):'20'),from);
  await page.evaluate(async()=>{
   state.history=Array.from({length:35},(_,i)=>({date:add(today(),-i-1),type:i%2?'A':'B',id:'fixture-'+i,
    exercises:[{id:'bench',sets:[{w:37.5,r:9},{w:37.5,r:8}]},{id:'run',sets:[{w:2.2,r:9,incline:1}]}],note:'Тест '+i}));
   state.draft={id:'in-progress',date:today(),type:'X',exercises:[{id:'pull',sets:[{w:null,r:6}]}]};
   state.health=[{type:'sleep_hours',date:add(today(),-1),value:7.25}];
   state.settings.time='17:17';state.overrides[add(today(),1)]='C';save();
   await pulseBatch(await pulseDB(),[{id:'test',time:1700000000000,value:77}]);
  });
  const password='Synthetic-Only-Test-0039';
  if(locked){
   await page.locator('#profileButton').click();
   await page.locator('#newName').fill('Upgrade test');
   await page.locator('#newPassword').fill(password);
   await page.getByRole('button',{name:'Создать профиль',exact:true}).click();
   await page.getByRole('button',{name:'Выйти / сменить пользователя',exact:true}).waitFor();
  }
  const snapshot=()=>page.evaluate(async()=>{
   await profileSaveTail;
   return {journal:JSON.stringify(state),pulse:JSON.stringify(await readPulseRows()),id:activeProfile?.id||null};
  });
  const before=await snapshot();
  assert.equal(JSON.parse(before.journal).history.length,35);
  assert.equal(JSON.parse(before.pulse).length,1);
  const oldStore=await page.evaluate(()=>({...localStorage}));
  app=current;
  await page.goto(url+'?v='+release);
  await page.locator('meta[name="training-version"][content="'+release+'"]').waitFor({state:'attached'});
  assert.deepEqual(await page.evaluate(()=>({...localStorage})),oldStore);
  const login=async()=>{
   if(!locked)return;
   await page.locator('#loginId').selectOption(before.id);
   await page.locator('#loginPassword').fill(password);
   await page.getByRole('button',{name:'Войти',exact:true}).click();
   await page.waitForFunction(()=>!!activeProfile);
  };
  await login();
  assert.deepEqual(await snapshot(),before);
  await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update()});
  // A cache can exist before activate/clients.claim finishes. Verify the controlling
  // worker and the exact offline document before simulating an unavailable server.
  await page.waitForFunction(async version=>{
   const reg=await navigator.serviceWorker.ready;
   if(reg.installing||reg.waiting||reg.active?.state!=='activated'||reg.active!==navigator.serviceWorker.controller)return false;
   if(!(await caches.has('training-shell-v4'))||await caches.has('training-shell-v3'))return false;
   const shell=await (await caches.open('training-shell-v4')).match('./index.html');
   return shell&&(await shell.text()).includes('name="training-version" content="'+version+'"');
  },release);
  await page.evaluate(async()=>{state.draft.exercises[0].sets[0].r=7;save();await profileSaveTail});
  const updated=await snapshot();
  assert.equal(JSON.parse(updated.journal).draft.exercises[0].sets[0].r,7);
  assert.deepEqual(JSON.parse(updated.journal).history,JSON.parse(before.journal).history);
  for(const mode of ['unavailable','offline']){
   unavailable=mode==='unavailable';
   await context.setOffline(mode==='offline');
   const response=await page.goto(url);
   console.log('Navigation',from,locked,mode,response.status(),response.fromServiceWorker());
   assert.equal(response.status(),200);
   assert.ok(response.fromServiceWorker());
   await page.locator('meta[name="training-version"][content="'+release+'"]').waitFor({state:'attached'});
   await login();
   assert.deepEqual(await snapshot(),updated);
  }
  await context.close();
  console.log('PASS: v'+from+' -> v'+release+' + offline reload, 35 sessions, settings, draft, pulse and health; encrypted profile = '+locked);
 }
 unavailable=false;
 const bad=await browser.newPage({serviceWorkers:'block'});
 await bad.goto(url);
 for(const key of ['training-log-v1','training-profiles-v1']){
  await bad.evaluate(k=>{localStorage.clear();localStorage.setItem(k,'{broken')},key);
  await bad.goto(url+'?v='+release+'#journal=2024-01-02%7CA~pull%3A%2C5');
  await bad.getByText('Не удалось прочитать данные').waitFor();
  assert.equal(await bad.evaluate(k=>localStorage.getItem(k),key),'{broken');
  await bad.goto(url);
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: unreadable storage preserved, including on journal links.');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
