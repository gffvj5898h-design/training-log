// Run with node tests/workout.mjs. Synthetic history only, no network or disk writes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
const elements=new Map(),storage=new Map();
const el=id=>{
 if(!elements.has(id))elements.set(id,{style:{},value:'',textContent:'',innerHTML:''});
 return elements.get(id);
};
const ctx=createContext({
 document:{querySelector:el},window:{addEventListener(){},scrollTo(){}},
 navigator:{},location:{hash:'',protocol:'http:'},
 localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
 setInterval(){},confirm:()=>false,alert:msg=>assert.fail(msg),console
});
const run=code=>runInContext(code,ctx);
run(script);
assert.ok(el('#app').innerHTML.includes('Тренировки')||el('#app').innerHTML.includes('Показатели'));
const parse=text=>run('parseQuick('+JSON.stringify(text)+',"2025-02-19")');
const first='01/02\nБег 8 км/ч 2,4 км 2°\nЖим лёжа 10 кг*16 45кг 9/7\nБрусья 6/5\nПресс на скамье 3×8';
const second='05.02.2025\nБег 3 км 8 кмч 4%\nЖим лежа 10 кг*16 45 кг 9/9\nБрусья 7/7';
const back=parse('Тяга лежа 25 кг широкий хват 9/8\nУзкий хват 25 кг 10/8\nПуловер 17,5 9/8\nБицепс гантели по 7кг 14/12');
assert.equal(back.exercises.length,4);
assert.equal(back.exercises[1].note,'узкий хват');
assert.equal(back.exercises[2].sets[0].w,17.5);
assert.equal(back.exercises[3].id,'curl');
assert.equal(parse(first).date,'2025-02-01');
assert.equal(parse(first).exercises.at(-1).sets.length,3);
assert.equal(parse(first).exercises.at(-1).id,'absbench');
for(const text of ['31/02\nБрусья 4','Брусья 0','Брусья 999999x9','Бег 4 км','Жим лежа 45кг','Брусья 5/','Брусья -5','Брусья 2\nНеизвестно 5','Узкий хват 12 кг 4/5']){
 assert.ok(parse(text).errors.length,text);
}
run("go('train')");
assert.match(el('#app').innerHTML,/quickText/);
el('#quickText').value='Брусья 4\n<img src=x>';
run('quickPreview();quickToDraft()');
assert.equal(el('#quickDraft').disabled,true);
assert.ok(!el('#quickPreview').innerHTML.includes('<img'));
assert.equal(run('state.draft'),null);
function enter(text){
 el('#quickText').value=text;
 run('quickPreview()');
 assert.equal(el('#quickDraft').disabled,false);
 run('quickToDraft()');
 assert.ok(run('validProfileState(state)'));
 assert.match(el('#app').innerHTML,/Проверка подходов/);
 run('finish()');
}
enter(first.replace('01/02','01/02/2025'));
run("go('train')");
enter(second);
run("go('train')");
enter(second);
assert.equal(run('state.history.length'),2);
assert.ok(run('state.draft'));
run("state.draft=null;go('progress')");
assert.equal(run("series(sessionsFor('bench'),'volume',45)[1].v"),810);
assert.equal(run("series(sessionsFor('bench'),'volume')[1].v"),970);
assert.equal(run("values('bench')[0].v===values('bench')[1].v"),true);
assert.equal(run("series(sessionsFor('run'),'time')[0].v"),18);
assert.equal(run("series(sessionsFor('run'),'distance')[1].v"),3);
assert.equal(run("series(sessionsFor('dips'),'sum')[0].v"),11);
assert.match(el('#app').innerHTML,/\+12,5%/);
assert.match(el('#app').innerHTML,/45 кг/);
assert.ok(run('validProfileState(state)'));
assert.equal(JSON.parse(storage.get('training-log-v1')).history.length,2);
run('state.history[0].date=today();state.history[1].date=add(today(),-8)');
assert.match(run('muscleReport()'),/Грудь<\/span>.*?<b>3<\/b>/);
assert.match(run('muscleDays=28;muscleReport()'),/Грудь<\/span>.*?<b>6<\/b>/);
run("for(const id of Object.keys(E)){metric=id;progressKey='';progressWeight=undefined;progress()}");
console.log('PASS: text entry, dates, validation, draft, duplicate warning, storage, charts and muscle periods.');

// Coach and charts use completed history, never drafts.
assert.match(run("muscleFigure(groupStats().counts,'Грудь')"),/data-muscle="Грудь"/);
assert.equal(run("Object.keys(muscleShapes).length"),run("groupOrder.length-1"));
run("chooseMuscle('Бицепс')");
assert.match(el('#muscleBox').innerHTML,/Нет записанных/);
run("chooseMuscle('Грудь')");
assert.match(el('#muscleBox').innerHTML,/Жим штанги/);
run("state.history=[];state.settings.lifting={bench:{count:3,goal:10,step:2.5}}");
assert.equal(run("weightPlan('bench').suggested"),undefined);
const addSession=(days,reps)=>run("state.history.push({id:'s"+days+"',type:'A',date:add(today(),-"+days+"),exercises:[{id:'bench',sets:[{w:15,r:25},..."+JSON.stringify(reps)+".map(r=>({w:50,r}))]}]})");
addSession(12,[12,12,10]);
addSession(8,[11,11,11]);
assert.equal(run("weightPlan('bench').suggested"),50);
addSession(4,[12,11,11]);
assert.equal(run("weightPlan('bench').suggested"),52.5);
assert.equal(run("weightPlan('bench',add(today(),-4)).suggested"),50);
run("state.settings.lifting.bench.step=6");
assert.equal(run("weightPlan('bench').suggested"),50);
addSession(1,[12,12]);
assert.equal(run("weightPlan('bench').suggested"),undefined);
run("state.health=Array.from({length:14},(_,i)=>({type:'sleep_hours',value:i<7?7.5:6.25,date:add(today(),-1-i)}))");
assert.match(run("recoveryPanel()"),/7 ч 30 мин/);
assert.match(run("recoveryPanel()"),/6 ч 15 мин/);
run("state.health=state.health.slice(0,8)");
assert.match(run("recoveryPanel()"),/недостаточно для сравнения/);
run("state.health.push({type:'sleep_hours',date:today(),value:1})");
assert.equal(run("weeklyHealth('sleep_hours',add(today(),-1)).mean"),7.5);
assert.ok(!run('weeklyHealth("hrv",today()).days'));

// The parser accepts both legacy totals and modern per-workout statistics.
const one='<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="24" durationUnit="min" startDate="2024-01-03 08:02:04 +0300" totalDistance="4" totalDistanceUnit="km"/>';
const two='<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="1800" durationUnit="s" startDate="2024-01-05 09:00:00 +0300"><WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="3" unit="mi"/></Workout>';
const xml='<HealthData>'+one+two+one+one.replace('Running','Cycling')+one.replace('km','bad')+'</HealthData>';
const file=new Blob([xml]);
ctx.TextDecoder=TextDecoder;
ctx.DecompressionStream=DecompressionStream;
ctx.file={slice:(...args)=>file.slice(...args),stream:()=>new ReadableStream({start(controller){
 for(let i=0;i<xml.length;i+=7)controller.enqueue(new TextEncoder().encode(xml.slice(i,i+7)));
 controller.close();
}})};
const result=await run('scanRunExport(file)');
assert.equal(result.runs.length,2);
assert.equal(result.skipped,1);
assert.equal(result.runs[0].speed,10);
assert.equal(result.runs[1].km,3*1.609344);
ctx.file=new Blob([xml.slice(0,-14)]);
await assert.rejects(run('scanRunExport(file)'));
const id=result.runs[0].id;
ctx.document.querySelectorAll=()=>[{value:id}];
ctx.samples=result.runs;
run("previewRuns(samples);tab='health'");
assert.match(run('runPanel()'),/4 км/);
const oldLength=run('state.history.length');
await run('saveSelectedRuns()');
await run('saveSelectedRuns()');
assert.equal(run('state.history.length'),oldLength+1);
assert.equal(run('state.history.at(-1).exercises[0].sets[0].r'),10);
assert.equal(run('validProfileState(state)'),true);
run('resetRunPreview()');
assert.equal(run('runCandidates.length'),0);
console.log('PASS: muscle details, load guardrails, recovery windows, XML chunking, deduplication and selected runs.');

