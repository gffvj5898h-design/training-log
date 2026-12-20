// Local browser smoke test. All accounts, pulse values and GitHub requests are synthetic.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const html=await readFile(new URL('../index.html',import.meta.url));
const server=createServer((req,res)=>{if(req.url==='/'||req.url.startsWith('/?')){res.setHeader('content-type','text/html; charset=utf-8');res.end(html)}else{res.writeHead(404);res.end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox']});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:393,height:852},isMobile:true,hasTouch:true});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 page.on('dialog',d=>d.accept());
 const url='http://127.0.0.1:'+server.address().port+'/';
 await page.goto(url);
 await page.evaluate(async()=>{
  state.history=[{id:'legacy-test',date:'2026-12-08',type:'B',exercises:[{id:'pull',sets:[{w:null,r:12}]}]}];save();
  await pulseBatch(await pulseDB(),[{id:'test-pulse',time:1760000000000,value:70}]);
 });
 await page.locator('#profileButton').click();
 await page.locator('#newName').fill('Test A');
 await page.locator('#newPassword').fill('short');
 await page.getByRole('button',{name:'Создать профиль',exact:true}).click();
 await page.getByText('Пароль должен содержать от 8 до 256 символов.',{exact:true}).first().waitFor();
 await page.locator('#newPassword').fill('Test-Passphrase-A-123');
 await page.getByRole('button',{name:'Создать профиль',exact:true}).click();
 await page.getByRole('button',{name:'Выйти / сменить пользователя',exact:true}).waitFor({timeout:45000});
 const first=await page.evaluate(()=>({id:activeProfile.id,count:state.history.length,encrypted:!localStorage.getItem(profilePrefix+activeProfile.id).includes('legacy-test')}));
 assert.equal(first.count,1);assert.equal(first.encrypted,true);
 assert.equal(await page.evaluate(async()=> (await readPulseRows()).length),1);
 await page.getByRole('button',{name:'Выйти / сменить пользователя',exact:true}).click();
 await page.locator('#newName').fill('Test A');await page.locator('#newPassword').fill('Test-Passphrase-B-123');
 await page.getByRole('button',{name:'Создать профиль',exact:true}).click();
 await page.getByText('Пользователь с таким именем уже существует.',{exact:false}).first().waitFor();
 await page.locator('#newName').fill('Test B');await page.getByRole('button',{name:'Создать профиль',exact:true}).click();
 await page.getByRole('button',{name:'Выйти / сменить пользователя',exact:true}).waitFor({timeout:45000});
 assert.equal(await page.evaluate(()=>state.history.length),0);
 assert.equal(await page.evaluate(async()=> (await readPulseRows()).length),0);
 await page.evaluate(async()=>{state.history.push({id:'second-test',date:'2026-12-09',type:'A',exercises:[{id:'bench',sets:[{w:20,r:10}]}]});save();await profileSaveTail});
 const second=await page.evaluate(()=>activeProfile.id);
 await page.reload();await page.locator('#loginId').selectOption(first.id);await page.locator('#loginPassword').fill('wrong');
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.getByText('Неверный пароль или повреждён файл профиля.',{exact:true}).first().waitFor({timeout:45000});
 await page.locator('#loginPassword').fill('Test-Passphrase-A-123');await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.waitForFunction(()=>activeProfile?.name==='Test A');
 assert.equal(await page.evaluate(()=>state.history[0].id),'legacy-test');
 assert.equal(await page.evaluate(async()=> (await readPulseRows()).length),1);
 await page.locator('#profileButton').click();
 // Simulated GitHub Contents API: ensure encrypted payload and conflict detection.
 let remote=null,remoteSha='test-sha-1';
 await page.route('https://api.github.com/repos/**/contents/users/**',async route=>{
  const req=route.request();const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,PUT,OPTIONS','content-type':'application/json'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(req.method()==='GET')return route.fulfill({status:remote?200:404,headers,body:JSON.stringify(remote?{sha:remoteSha,encoding:'base64',content:Buffer.from(JSON.stringify(remote)).toString('base64')}:{} )});
  const body=req.postDataJSON();remote=JSON.parse(Buffer.from(body.content,'base64').toString('utf8'));assert.equal(remote.format,'training-vault-v1');assert.ok(remote.box);assert.ok(!JSON.stringify(remote).includes('legacy-test'));
  return route.fulfill({status:201,headers,body:JSON.stringify({content:{sha:remoteSha}})});
 });
 await page.locator('#cloudToken').fill('synthetic-token');await page.getByRole('button',{name:'Подключить запись и сохранить',exact:true}).click();
 await page.getByText('Облачный файл создан.',{exact:true}).waitFor({timeout:45000});assert.equal(remote.id,first.id);
 remoteSha='external-change';await page.getByRole('button',{name:'Сохранить сейчас',exact:true}).click();
 await page.getByText('Облачная копия изменилась на другом устройстве.',{exact:false}).first().waitFor();
 assert.equal(await page.evaluate(()=>state.history[0].id),'legacy-test');
 await page.getByRole('button',{name:'Выйти / сменить пользователя',exact:true}).click();
 await page.locator('#loginId').selectOption(second);await page.locator('#loginPassword').fill('Test-Passphrase-B-123');
 await page.getByRole('button',{name:'Войти',exact:true}).click();await page.waitForFunction(()=>activeProfile?.name==='Test B');
 assert.equal(await page.evaluate(()=>state.history[0].id),'second-test');
 assert.equal(await page.evaluate(async()=> (await readPulseRows()).length),0);
 // Use a clean context. The app needs no account for local journal entry.
 const journal=await browser.newPage({serviceWorkers:'block',viewport:{width:375,height:812},isMobile:true,hasTouch:true});
 journal.on('pageerror',e=>errors.push(String(e)));
 await journal.route('https://**/*',r=>r.abort());
 await journal.goto(url);
 await journal.getByRole('button',{name:'Тренировка',exact:true}).click();
 await journal.locator('#quickText').fill('Жим лёжа 35 кг 3×10\nБрусья 7/7');
 await journal.locator('#quickDraft').click();
 await journal.getByRole('button',{name:'Сохранить тренировку'}).click();
 await journal.getByRole('button',{name:'Прогресс',exact:true}).click();
 await journal.locator('g[data-muscle="Грудь"] path').first().dispatchEvent('click');
 await journal.locator('#muscleBox .muscle-link').first().waitFor();
 await journal.getByLabel('Период нагрузки').selectOption('28');
 assert.equal(await journal.getByLabel('Период нагрузки').inputValue(),'28');
 assert.ok(await journal.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
 await journal.locator('#comparePanel summary').click();
 const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 await journal.locator('.compare-pair input').first().setInputFiles({name:'sample.png',mimeType:'image/png',buffer:data});
 await journal.waitForFunction(()=>document.querySelector('#shot0').naturalWidth===1);
 await journal.getByRole('button',{name:'Очистить снимки'}).click();
 assert.equal(await journal.locator('#shot0').getAttribute('src'),null);
 await journal.getByRole('button',{name:'Главная',exact:true}).click();
 await journal.getByRole('button',{name:'Открыть',exact:true}).click();
 const sample='<HealthData><Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="18" durationUnit="min" startDate="2024-01-03 08:02:04 +0300" totalDistance="3" totalDistanceUnit="km"/></HealthData>';
 await journal.locator('#runPanel input[type=file]').setInputFiles({name:'export.xml',mimeType:'application/xml',buffer:Buffer.from(sample)});
 await journal.locator('.run-pick input').check();
 await journal.getByRole('button',{name:'Добавить выбранные'}).click();
 await journal.getByText('Все найденные пробежки уже в журнале.').waitFor();
 assert.equal(await journal.evaluate(()=>state.history.length),2);
 // Taps must work across the full card, not just its text or the 4px dot.
 journal.setDefaultTimeout(7500);
 const home=()=>journal.getByRole('button',{name:'Главная',exact:true}).tap();
 const tap=selector=>journal.locator(selector).tap();
 const closeSheet=()=>journal.getByRole('button',{name:'Закрыть',exact:true}).tap();
 const saved=await journal.evaluate(async()=>{
  state.history=Array.from({length:23},(_,i)=>({id:'touch-'+i,type:'A',date:add(today(),Math.min(0,i-21)),exercises:[
   {id:'bench',sets:[{w:20,r:25},{w:i===7?85:40,r:6}]},
   {id:'pull',sets:[{w:null,r:6},{w:null,r:i===2?10:4}]},
   {id:'run',sets:[{w:3,r:i===21?13:9}]}
  ]}));
  state.health=[{type:'sleep_hours',date:add(today(),-2),value:7.5},{type:'sleep_hours',date:add(today(),-1),value:8}];
  await pulseBatch(await pulseDB(),[{id:'pulse-1',time:1700000000000,value:66}]);
  save();go('home');return JSON.stringify(state);
 });
 await tap('.activity');
 assert.equal(await journal.locator('#detailSheet .week-detail').count(),7);
 await closeSheet();
 await tap('button.week-cell:has(.current)');
 assert.equal(await journal.locator('#detailSheet .week-detail').count(),1);
 await tap('#detailSheet .week-detail button:first-of-type');
 assert.equal(await journal.locator('[data-journal-id][open]').getAttribute('data-journal-id'),'touch-21');
 await home();
 await tap('[data-record="total"]');
 assert.equal(await journal.locator('[data-journal-id]').count(),23);
 for(const [id,key,position] of [['bench','1ПМ',8],['pull','Лучший подход',3],['run','Скорость в журнале',22]]){
  await home();
  await tap('[data-record="'+id+'"]');
  assert.equal(await journal.locator('#progressExercise').inputValue(),id);
  assert.equal(await journal.locator('.stat-tabs [aria-pressed=true]').textContent(),key);
  assert.equal(await journal.locator('.trend').getAttribute('aria-valuenow'),String(position));
 }
 await tap('.trend circle[data-point="20"]');
 assert.equal(await journal.locator('.trend').getAttribute('aria-valuenow'),'21');
 await journal.getByRole('button',{name:'Следующая точка'}).tap();
 assert.match(await journal.locator('.set-readout').textContent(),/13 км\/ч/);
 await journal.locator('.trend').press('ArrowRight');
 await tap('.open-session');
 assert.equal(await journal.locator('[data-journal-id][open]').getAttribute('data-journal-id'),'touch-22');
 await home();
 await tap('[data-record="bench"]');
 await tap('.interactive-plot summary');
 await journal.locator('.plot-row').last().tap();
 assert.equal(await journal.locator('.trend').getAttribute('aria-valuenow'),'1');
 await tap('.open-session');
 assert.equal(await journal.locator('[data-journal-id][open]').getAttribute('data-journal-id'),'touch-0');
 await home();
 await journal.getByRole('button',{name:'Открыть',exact:true}).tap();
 await tap('.metric-button[data-health="sleep_hours"]');
 await tap('#detailSheet .trend circle[data-point="0"]');
 assert.match(await journal.locator('#detailSheet .latest').textContent(),/7 ч 30 мин/);
 await closeSheet();
 await tap('.recovery-button[data-health="sleep_hours"]');
 await closeSheet();
 await tap('.metric-button[data-health="weight"]');
 assert.match(await journal.locator('#detailSheet').textContent(),/Измерений пока нет/);
 await closeSheet();
 await tap('.pulse-button');
 await tap('#detailSheet .trend');
 assert.match(await journal.locator('#detailSheet .set-readout').textContent(),/66 уд\/мин/);
 await closeSheet();
 assert.equal(await journal.evaluate(()=>JSON.stringify(state)),saved);
 console.log('PASS: touch on week, day, records, chart points, keyboard, history, same-date journal links, health and pulse with no data changes.');

 await journal.close();

 assert.deepEqual(errors,[]);
 console.log('PASS: actual browser registration, validation, password encryption, legacy migration, profile separation, reload/login, simulated GitHub upload/conflict.');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
