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

