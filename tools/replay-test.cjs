"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({assert, window:{}, console});
for (const name of ["quran", "replay-lines", "words"]) {
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../app/src/main/assets", name+".js"), "utf8"),context);
}
vm.runInContext(`
const allKeys = Object.keys(Quran.verses), ordinals = new Map(allKeys.map((k,i)=>[k,i]));
const keyFrom = w=>w ? w.surah+":"+w.ayah : null;
const validKey = k=>Object.hasOwn(Quran.verses,k);
const liveErrors=new Map(), wordGroups=new Map(), visited=new Set(), parse=JSON.parse;
let current,listener="active",state={edition:"color",page:1,selection:"2:282",marks:[]};
let pageMap=()=>({1:["2:282"],2:["2:283"],4:["2:285"]}),pageFor=k=>k==="2:282"?1:k==="2:285"?4:2;
const jump=(p,k)=>{state.page=p;state.selection=k};
const actualPaint=paint;
let signals=0, writes=0;
const readingAdvanced=()=>signals++;
paint=()=>{}; const queueReaderSave=()=>writes++,refreshLabels=()=>{};
const ref=(n,a=282)=>({surah:2,ayah:a,word:n});
let synthetic=true;
const clock=n=>({timeMs:500+400*(n-10),voiceMs:400+400*(n-10)});
const send=(word,start=word,extra={},per=.08,confidence=.75)=>engineEvent(JSON.stringify({
  type:"position",state:"locked",...(synthetic && word.surah===2 && word.ayah===282 ?clock(Math.max(10,word.word)):{}),observed:[{word,span:{start,end:word},per,confidence}],...extra
}));
const back=(n)=>send(ref(n),ref(n),{relocated:{from:current,to:ref(n)}});
const verify=n=>{
  assert.equal(current.word,n);
  assert.equal(state.lastWord,"2:282:"+n);
  assert.equal(practiceWords.next,"2:282:"+(n+1));
  assert.equal(state.page,1);
};
resetWords("2:282");beginWordTracking(true);
send(ref(10));
send(ref(18),ref(1),{expected:ref(18)});verify(10);
back(3);send(ref(4));send(ref(5));verify(10);
engineEvent(JSON.stringify({type:"position",state:"lost"}));
send(ref(14),ref(4),{relocated:{from:ref(5),to:ref(14)}});verify(10);
send(ref(14),ref(12),clock(15),0);verify(14);
assert(!practiceWords.correct.has("2:282:11"));
back(3);send(ref(18),ref(3),{state:"ambiguous"});verify(14);
send(ref(18),ref(3),{},.42);verify(14);
send(ref(18),ref(3),{},.08,.25);verify(14);
send(ref(57),ref(3),{expected:ref(58)});verify(14);
send(ref(18),ref(3),{hold:true});verify(14);
send(ref(18),ref(3),{expected:ref(45)});verify(14);
send({surah:1,ayah:1,word:1});verify(14);
send(ref(18),ref(3));verify(14);
send(ref(16),ref(16),clock(19),0);verify(16);
send(ref(18),ref(18),clock(21),0);verify(18);
assert(!practiceWords.correct.has("2:282:15") && !practiceWords.correct.has("2:282:17"));
send(ref(20),ref(14),clock(23));verify(20);
back(14);send(ref(20),ref(14));verify(20);
back(10);send(ref(21));verify(21);
back(2);send(ref(23));verify(23);
back(4);send(ref(26));verify(23);
send(ref(24));verify(24);
assert.equal(practiceWords.replay,null);
synthetic=false;
const last=wordCount("2:282");
resetWords("2:282");beginWordTracking(true);
send(ref(last-1),undefined,clock(10));send(ref(last-5),undefined,clock(11));
send(ref(2,283),ref(last-4));
verify(last-1);
send(ref(1,283),ref(1,283),clock(13),0);
assert(!practiceWords.correct.has("2:282:"+last));
send(ref(2,283));
assert.equal(state.page,2);
assert.equal(state.lastWord,"2:283:2");
send(ref(last-2));assert.equal(state.page,2);
assert.equal(state.lastWord,"2:283:2");
state.page=1;
resetWords("2:282");beginWordTracking(false);
send(ref(1));send(ref(2),undefined,clock(10));send(ref(6),ref(1));verify(2);
send(ref(1),undefined,clock(11));verify(2);send(ref(6),ref(1));verify(2);
send(ref(6),ref(4),clock(15),0);verify(6);
assert(!practiceWords.correct.has("2:282:3") && practiceWords.correct.has("2:282:4"));
resetWords("2:282");beginWordTracking(false);send(ref(1));send(ref(2),undefined,clock(10));
assert.equal(practiceWords.replay,null);
practiceWords.hints.add("2:282:3");expose("2:282:3");
send(ref(4),undefined,clock(12));verify(4);
assert(!practiceWords.correct.has("2:282:3"));
// A one-word gap needs uninterrupted evidence. A direct retry after the
// boundary has moved repairs only that word and never rewinds the marker.
function anchor10(){
  synthetic=true;
  resetWords("2:282");beginWordTracking(true);
  send(ref(10),ref(10),clock(10));verify(10);
}
// Weak, individually tracked endpoints remain provisional until two strong locks.
function rolling(n,extra={},per=n<15?.17:.08) {
  send(ref(n),ref(8),{timeMs:2000+(n-8)*400,voiceMs:1800+(n-8)*400,expected:ref(n),...extra},per,.75);
}
for (const start of [8,9,10]) {
  anchor10();
  for(let n=start;n<=10;n++)rolling(n,{},0);
  const saved=writes;
  for(let n=11;n<=15;n++){rolling(n);verify(10);}
  assert.equal(writes,saved);
  rolling(16);verify(16);
  for(let n=11;n<=14;n++)assert(!practiceWords.correct.has("2:282:"+n));
  for(let n=15;n<=16;n++)assert(practiceWords.correct.has("2:282:"+n));
  rolling(17);verify(17);
}
for(const delta of [0,100]){
  anchor10();
  for(let n=11;n<=15;n++){
    rolling(n);
    if(n===13 || n===15)rolling(n,{timeMs:2000+(n-8)*400+delta,voiceMs:1800+(n-8)*400+delta});
    verify(10);
  }
  rolling(16);verify(16);
}
anchor10();
for(let n=11;n<=16;n++)rolling(n,{voiceMs:400+n-10});
verify(10);
for(const bad of [{state:"lost"},{state:"ambiguous"},{hold:true},{spanHold:true},
    {withdrawn:[ref(11)]},{timeMs:10},{voiceMs:0},{expected:ref(60)},
    {relocated:{from:ref(11),to:ref(12)}}]){
  anchor10();rolling(11);rolling(12,bad);
  for(let n=13;n<=16;n++)rolling(n);
  verify(10);
}
anchor10();rolling(11);rolling(13);rolling(14);rolling(15);rolling(16);verify(10);
anchor10();send(ref(70),ref(70),clock(11),0);verify(10);rolling(11,{},0);verify(11);
// One missing word needs only its successor. Larger gaps need voice and
// two consecutive matches, never duplicates.
for(const gap of [1,2,3,4,5,9]){
  for(const voice of [false,true]){
    anchor10();
    for(let k=1;k<=Math.min(4,gap);k++){
      const n=10+gap+k;
      send(ref(n),ref(n),voice?clock(n):{timeMs:clock(n).timeMs,voiceMs:undefined},0);
      verify(gap===1 || (voice && gap<=3 && k>=2)?n:10);
    }
    for(let i=1;i<=gap;i++)assert(!practiceWords.correct.has("2:282:"+(10+i)));
  }
}
anchor10();
send(ref(13),ref(13),{timeMs:1500,voiceMs:1300},0);
send(ref(14),ref(14),{timeMs:1800,voiceMs:1301},0);
verify(10);
for(const voiceMs of [400,799,800,980,1000]){
  anchor10();send(ref(12),ref(12),{timeMs:8000,voiceMs},0);verify(12);
}
// A 580ms estimate used to strand the marker at 10 even after 20.
anchor10();
for(let n=12;n<=20;n++){
  send(ref(n),ref(n),{timeMs:1500+(n-12)*400,voiceMs:980+(n-12)*400},0);
  verify(n);
}
// Single omission even without an acoustic estimate, never stale or held.
for(const voiceMs of [400,undefined]){
 anchor10();
 send(ref(12),ref(12),{timeMs:500,voiceMs},0);verify(10);
 send(ref(12),ref(12),{timeMs:800,voiceMs,hold:true},0);verify(10);
 send(ref(12),ref(12),{timeMs:1000,voiceMs},0);verify(12);
 assert(!practiceWords.correct.has("2:282:11"));
}
anchor10();send(ref(15),ref(12),{timeMs:2000,voiceMs:400},0);verify(15);
assert(!practiceWords.correct.has("2:282:11"));
// Later speech cannot finance a silent gap. A covering span still works.
for(const voiceMs of [400,undefined,780]){
 anchor10();
 send(ref(13),ref(13),{timeMs:1500,voiceMs},0);verify(10);
 send(ref(14),ref(14),{timeMs:3000,voiceMs:2400},0);verify(10);
 send(ref(15),ref(15),{timeMs:4000,voiceMs:3400},0);verify(10);
 send(ref(15),ref(11),{timeMs:4300,voiceMs:3700},0);verify(15);
}
anchor10();
send(ref(13),ref(13),{timeMs:1500,voiceMs:1000},0);verify(10);
send(ref(12),ref(12),{timeMs:800,voiceMs:480},0);verify(10);
send(ref(14),ref(14),{timeMs:1900,voiceMs:1400},0);verify(14);
anchor10();
send(ref(13),ref(13),{timeMs:1500,voiceMs:980},0);verify(10);
send(ref(14),ref(13),{timeMs:1900,voiceMs:1380},0);verify(10);
send(ref(15),ref(13),{timeMs:2300,voiceMs:1780},0);verify(15);
// Marginal evidence at the first lock waits for a third context word.
for(const n of [13,14]){
 anchor10();
 const voiceMs=400+(n-10)*200-20;
 send(ref(n),ref(n),{timeMs:1500,voiceMs},0);verify(10);
 send(ref(n+1),ref(n+1),{timeMs:1900,voiceMs:voiceMs+400},0);verify(10);
 send(ref(n+1),ref(n+1),{timeMs:2000,voiceMs:voiceMs+500},0);verify(10);
 send(ref(n+2),ref(n+2),{timeMs:2300,voiceMs:voiceMs+800},0);verify(n+2);
 assert(practiceWords.correct.has("2:282:"+n));
 assert(!practiceWords.correct.has("2:282:11"));
}
anchor10();
send(ref(13),ref(13),{timeMs:1500,voiceMs:980},0);verify(10);
send(ref(13),ref(13),{timeMs:1540,voiceMs:1020},0);verify(10);
send(ref(14),ref(14),{timeMs:1900,voiceMs:1380},0);verify(14);
// Elapsed silence never enters the moving average.
anchor10();
send(ref(11),ref(11),{timeMs:12000,voiceMs:1000},0);verify(11);
assert.equal(practiceWords.pace[0],600);
send(ref(15),ref(15),{timeMs:14000,voiceMs:2200},0);verify(11);
send(ref(16),ref(16),{timeMs:14300,voiceMs:2500},0);verify(16);
anchor10();
for(let n=11;n<=36;n++)send(ref(n),ref(n),clock(n),0);
verify(36);assert.equal(practiceWords.pace.length,20);
assert(practiceWords.pace.every(ms=>ms===400));
anchor10();send(ref(11),ref(11),{voiceMs:undefined},0);verify(11);
anchor10();send(ref(19),ref(11),{voiceMs:undefined},0);verify(19);
anchor10();send(ref(16),ref(14),clock(16),0);verify(16);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:14","2:282:15","2:282:16"]);
anchor10();send(ref(19),ref(15),clock(19),0);verify(10);
anchor10();send(ref(17));verify(10);send(ref(18));verify(10);
assert.deepEqual([...practiceWords.correct],["2:282:10"]);
const lost=()=>engineEvent(JSON.stringify({type:"position",state:"lost"}));
const relock=(n,start=n,per=0,confidence=.9)=>send(ref(n),ref(start),
  {relocated:{from:ref(80),to:ref(n)}},per,confidence);
for(const pause of [()=>{},lost,()=>beginWordTracking(true),()=>{back(4);lost();}]){
  anchor10();pause();relock(11);verify(11);
  anchor10();pause();relock(12);verify(12);
  assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:12"]);
  relock(14);verify(14);relock(17);verify(14);
  anchor10();pause();relock(12,12,.14,.75);verify(12);
  send(ref(13));verify(13);
  assert(!practiceWords.correct.has("2:282:11"));
  anchor10();pause();relock(14,12);verify(14);
  assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:12","2:282:13","2:282:14"]);
  anchor10();pause();relock(15,13);verify(15);
  anchor10();pause();relock(12,8,.08,.94);verify(12);
  assert(!practiceWords.correct.has("2:282:11"));
  anchor10();expose("2:282:11");expose("2:282:12");pause();
  relock(15);verify(10);send(ref(14),ref(14),{...clock(16),relocated:{from:ref(80),to:ref(14)}},0);verify(14);
  assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:14"]);
}
for(const pause of [lost,()=>beginWordTracking(true)]){
  anchor10();pause();
  send(ref(11),ref(11),{state:"ambiguous"},0,.5);verify(11);
  anchor10();pause();
  send(ref(11),ref(11),{state:"ambiguous"},.22,.5);verify(10);
  send(ref(12));verify(12);
  send(ref(13));verify(13);
}
anchor10();lost();send(ref(12),ref(12),{state:"ambiguous"},0);verify(10);
send(ref(13),ref(13),{},0);verify(10);
send(ref(14),ref(14),{},0);verify(14);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:13","2:282:14"]);
anchor10();send(ref(12),ref(12),{state:"ambiguous"},0);lost();relock(13);verify(10);
anchor10();lost();send(ref(13),ref(13),{state:"ambiguous"},0);relock(14);verify(10);
anchor10();relock(12,12,.4,.9);verify(10);
// An imperfect rolling lock can arrive several words after a breath.
// Two successive endpoints backed by the same span are evidence. The
// intervening words must not receive unearned credit.
for(const start of [9,11,12]){
  anchor10();lost();
  send(ref(13),ref(start),{},.06,.89);verify(10);
  send(ref(14),ref(start),{},.07,.84);verify(14);
  assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:13","2:282:14"]);
  send(ref(15));verify(15);
}
for(const interrupt of [lost,()=>send(ref(13),ref(11),{hold:"start"}),
    ()=>send(ref(13),ref(11),{spanHold:true}),()=>send(ref(13),ref(11),{},.6,.25),
    ()=>send(ref(13),ref(11),{expected:ref(70)}),
    ()=>send(ref(13),ref(11),{relocated:{from:ref(3),to:ref(70)}})]){
  anchor10();send(ref(13),ref(11));interrupt();send(ref(14),ref(11));verify(10);
}
anchor10();send(ref(11),ref(11),{},.9,.01);verify(10);
send(ref(11),ref(11),{relocated:{from:ref(5),to:ref(90)}},0);verify(10);
send(ref(17),ref(11));send(ref(18),ref(11));verify(10);
anchor10();
send(ref(11));verify(11);
// Reproduce the two locks on Ya-Sin 36:5:1 from the recorded tracker trace.
const y=(ayah,word)=>({surah:36,ayah,word});
const openingY=y(5,1),originY=y(3,1);
resetWords("36:4");beginWordTracking(true);
send(y(4,3),originY,{timeMs:11240},.063,.821);
const lockY=timeMs=>send(openingY,originY,{timeMs,expected:openingY},.075,.6360544217687075);
lockY(14960);assert.equal(state.lastWord,"36:4:3");lockY(14960);assert.equal(state.lastWord,"36:4:3");
lockY(15880);assert.equal(state.lastWord,"36:5:1");
assert(practiceWords.correct.has("36:5:1"));
// A user-requested hint allows the next word, never implicit credit for
// the hint or automatic disclosure of a later unsupported phrase.
anchor10();
for(const n of [11,12]){
  const t="2:282:"+n;
  practiceWords.hints.add(t);expose(t);
}
send(ref(15),ref(15),{},0);verify(10);
send(ref(16),ref(15),{},0);verify(16);
assert(!practiceWords.correct.has("2:282:13"));
anchor10();expose("2:282:12");
assert.equal(state.shownThrough,"2:282:12");
send(ref(13),ref(13),{},0);verify(13);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:13"]);
for(const interrupt of [()=>send(ref(70)),()=>send(ref(12),ref(12),{hold:true}),
    ()=>send(ref(12),ref(12),{state:"ambiguous"}),()=>send(ref(12),ref(12),{spanHold:true}),
    ()=>send(ref(12),ref(12),{state:"lost"})]){
  anchor10();send(ref(12),ref(12),{},null,.47);interrupt();send(ref(13));verify(10);
}
anchor10();send(ref(12),ref(12),{},.9,.01);send(ref(13));verify(10);
anchor10();send(ref(12));verify(12);send(ref(13),ref(13),{},.9,.01);verify(12);
anchor10();send(ref(13),ref(12),{},0);verify(13);
assert(!practiceWords.correct.has("2:282:11"));
assert(practiceWords.correct.has("2:282:12"));
send(ref(11),ref(11),{},0);verify(13);
assert(practiceWords.correct.has("2:282:11"));
engineEvent(JSON.stringify({type:"position",withdrawn:[ref(12)]}));
assert(!practiceWords.correct.has("2:282:12"));
send(ref(12),ref(12),{},0);verify(13);
assert(practiceWords.correct.has("2:282:12"));
send(ref(5),ref(5),{},0);verify(13);
assert(!practiceWords.correct.has("2:282:5"));
anchor10();send(ref(12));send(ref(13));verify(13);
assert(!practiceWords.correct.has("2:282:11"));
anchor10();send(ref(14),ref(13),{},0);verify(14);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:13","2:282:14"]);
// One strong word beyond a single omission moves the marker immediately.
for(const [per,confidence] of [[0,.47],[.15,.8],[null,.9]]){
  anchor10();send(ref(12),ref(12),{},per,confidence);verify(12);
  assert(!practiceWords.correct.has("2:282:11"));
  assert(practiceWords.correct.has("2:282:12"));
  send(ref(11),ref(11),{},0);verify(12);
  assert(practiceWords.correct.has("2:282:11"));
}
// Isolated omissions can recur immediately, without a quota or a cooldown.
anchor10();
for(let n=12;n<=126;n+=2){
  send(ref(n),ref(n),clock(n),0);verify(n);
  assert(practiceWords.correct.has("2:282:"+n));
  assert(!practiceWords.correct.has("2:282:"+(n-1)));
}
assert.equal(practiceWords.correct.size,59);
send(ref(65),ref(65),{},0);verify(126);
assert(practiceWords.correct.has("2:282:65") && !practiceWords.correct.has("2:282:67"));
// An isolated or duplicated endpoint never suffices. A matching pair does.
for(const [per,confidence] of [[0,.47],[.15,.8],[null,.9],[.08,.75]]){
  anchor10();
  send(ref(13),ref(13),{},per,confidence);verify(10);
  send(ref(13),ref(13),{},per,confidence);verify(10);
  send(ref(14),ref(14),{},per,confidence);verify(14);
  assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:13","2:282:14"]);
  send(ref(17),ref(17),{},0);verify(14);
}
for(const n of [13,17,30,76,125]){
  anchor10();lost();relock(n);verify(10);relock(n+1);verify(n===13?n+1:10);
  assert.deepEqual([...practiceWords.correct],n===13?["2:282:10","2:282:"+n,"2:282:"+(n+1)]:["2:282:10"]);
  anchor10();beginWordTracking(true);send(ref(n+1),ref(n),{},0);verify(n===13?n+1:10);
  assert.equal(practiceWords.correct.size,n===13?3:1);
}
for(const interrupt of [lost,()=>beginWordTracking(true),()=>send(ref(13),ref(13),{hold:true}),
    ()=>send(ref(13),ref(13),{state:"ambiguous"}),()=>send(ref(13),ref(13),{},.5,.2),
    ()=>engineEvent(JSON.stringify({type:"position",withdrawn:[ref(13)]}))]){
  anchor10();send(ref(13));interrupt();send(ref(14));verify(10);
}
anchor10();send(ref(17));send(ref(19));verify(10);send(ref(20));verify(10);
anchor10();send(ref(13),ref(13),clock(13));send(ref(14),ref(14),clock(13));verify(10);
anchor10();send(ref(13));send(ref(14),ref(14),{expected:ref(80)});verify(10);
anchor10();send(ref(17),ref(17),{timeMs:52});send(ref(18),ref(18),{timeMs:40});
send(ref(19),ref(19),{timeMs:45});verify(10);
send(ref(18),ref(18),{timeMs:60});verify(10);
resetWords("2:282");beginWordTracking(true);send(ref(10),ref(10),{timeMs:500});
send(ref(17),ref(17),{timeMs:100});send(ref(18),ref(18),{timeMs:200});verify(10);
send(ref(18),ref(17),{timeMs:499},0);verify(10);
beginWordTracking(true);send(ref(18),ref(17),{timeMs:50},0);verify(10);
anchor10();send(ref(18),ref(17),{relocated:{from:ref(9),to:ref(75)}},0);verify(10);
anchor10();back(3);send(ref(17),ref(3));send(ref(18),ref(4));verify(10);
assert.deepEqual([...practiceWords.correct],["2:282:10"]);
anchor10();send(ref(12));send(ref(15),ref(13),{},0);verify(15);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:12","2:282:13","2:282:14","2:282:15"]);
anchor10();send(ref(13));send(ref(16),ref(14),{},0);verify(16);
assert(practiceWords.correct.has("2:282:13"));
anchor10();send(ref(12));verify(12);send(ref(14));verify(14);send(ref(15));verify(15);
anchor10();send(ref(12));send(ref(12),ref(12),{},0);verify(12);
send(ref(14));send(ref(15));verify(15);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:12","2:282:14","2:282:15"]);
anchor10();send(ref(125),ref(20),{},0);verify(10);
assert.equal(practiceWords.correct.size,1);anchor10();
send(ref(125),ref(12),{},0);verify(125);
assert.equal(practiceWords.correct.size,115);
assert(!practiceWords.correct.has("2:282:11"));
anchor10();back(3);send(ref(57),ref(3));verify(10);
send(ref(13),ref(3),{relocated:{from:ref(3),to:ref(13)}},0);verify(10);
send(ref(13),ref(3),{},0);verify(13);
assert(practiceWords.correct.has("2:282:11") && practiceWords.correct.has("2:282:12"));
// A distant packet cannot seed an exception, even on confirmation.
const far=n=>ref(n,285);
anchor10();send(far(2),far(2),{},0);verify(10);
send(far(2),far(2),{},0);verify(10);
send(far(3),far(3),{},0);verify(10);
send(far(4),far(3),{},0);verify(10);
assert.deepEqual([...practiceWords.correct],["2:282:10"]);
anchor10();send(ref(12),ref(12),{},.15,.79);verify(12);
send(ref(13));verify(13);
synthetic=false;
function atEnd(){
  state.page=1;resetWords("2:282");beginWordTracking(true);
  send(ref(last),undefined,{timeMs:100,voiceMs:50});
  assert.equal(state.page,2);
}
const opener=ref(1,283),second=ref(2,283);
atEnd();
for(let n=1;n<=6;n++){
  const word=ref(n,283);
  send(word,ref(last-1),{timeMs:100+400*n,voiceMs:50+400*n,expected:word},n<5?.17:.08,.75);
  if(n<6)assert.equal(current.ayah,282);
}
assert.equal(state.lastWord,"2:283:6");
assert(!practiceWords.correct.has("2:283:1"));
function replayEnding(){
  atEnd();send(ref(last-1),ref(last-1),{timeMs:200,voiceMs:150},0);
  assert.equal(practiceWords.echo,tokenOf(ref(last-1)));
}
replayEnding();
send(opener,ref(last-1),{timeMs:300,expected:ref(last)},0);
assert.equal(current.ayah,282,"replayed span leaked opening");
send(opener,opener,{timeMs:301},0);assert.equal(state.lastWord,"2:283:1");
replayEnding();send(second,second,{timeMs:150},0);
assert.equal(current.ayah,282,"late second word exposed next verse");
send(second,second,{timeMs:1200,voiceMs:900},0);assert.equal(state.lastWord,"2:283:2");
assert(!practiceWords.correct.has("2:283:1"));
replayEnding();send(opener,opener,{timeMs:350,observed:[{word:opener,per:0},{word:ref(last-1),per:0}]},0);
assert.equal(current.ayah,282,"tied opening was credited");
atEnd();send(opener);assert.equal(state.lastWord,"2:283:1");
send(second);assert.equal(state.lastWord,"2:283:2");
assert(practiceWords.correct.has("2:283:1"));
atEnd();send(opener,opener,{},0);assert.equal(state.lastWord,"2:283:1");
atEnd();send(second,second,clock(12),0);assert.equal(state.lastWord,"2:283:2");
assert(!practiceWords.correct.has("2:283:1"));
atEnd();send(ref(4,283),ref(3,283),clock(14),0);
assert.equal(state.lastWord,"2:283:4");
assert.deepEqual([...practiceWords.correct],["2:282:"+last,"2:283:3","2:283:4"]);
state.page=1;anchor10();synthetic=false;send(ref(last));verify(10);send(opener);
verify(10);
state.page=1;resetWords("2:282");beginWordTracking(true);
send(ref(last-1),undefined,clock(10));send(second,second,clock(13),0);verify(last-1);
send(ref(4,283),second,clock(15),0);assert.equal(state.lastWord,"2:283:4");
state.page=1;resetWords("2:282");beginWordTracking(true);send(ref(last-1),undefined,clock(10));
send(second,opener,clock(13),0);assert.equal(state.lastWord,"2:283:2");
assert(!practiceWords.correct.has("2:282:"+last) && practiceWords.correct.has("2:283:1"));
atEnd();send(opener,opener,{},null,.47);send(second,second,{hold:true});send(second,second,{},null,.47);
assert.equal(current.ayah,282);
state.page=1;resetWords("2:282");beginWordTracking(true);
send(opener,opener,{},null,.47);assert.equal(state.lastWord,"2:283:1");
for (const confirm of ["opening","second","overlap","following"]) {
  state.page=1;resetWords("2:282");beginWordTracking(true);
  send(ref(last-2),undefined,clock(10));send(ref(last),ref(last),clock(12),null,.47);send(opener,opener,clock(13),null,.47);
  assert.equal(current.word,last-2);
  const end=confirm==="opening"?1:confirm==="following"?4:2;
  send(ref(end,283),confirm==="overlap"?opener:confirm==="following"?second:ref(end,283),clock(13+end),0);
  // Two weak observations cannot count as exact adjacent words.
  if(confirm==="following"){
    assert.equal(state.lastWord,"2:283:4");
    assert(!practiceWords.correct.has("2:283:1"));
    for(let n=2;n<=4;n++)assert(practiceWords.correct.has("2:283:"+n));
  }else if(confirm!=="overlap"){
    verify(last-2);
    send(second,opener,clock(20),0);
  }
  if(confirm!=="following"){
    assert.equal(state.lastWord,"2:283:2");
    for(let i=1;i<=2;i++)assert(practiceWords.correct.has("2:283:"+i));
  }
  assert(!practiceWords.correct.has("2:282:"+last));
  assert(!practiceWords.correct.has("2:282:"+(last-1)));
}
// Two reference positions share the final printed word at 37:130.
state.page=1;resetWords("37:130");beginWordTracking(true);
send({surah:37,ayah:130,word:3},undefined,clock(10),0);
send({surah:37,ayah:131,word:3},undefined,{},0);
assert.equal(state.lastWord,"37:130:3");
send({surah:37,ayah:131,word:2},undefined,clock(13),0);
assert.equal(state.lastWord,"37:131:2");
assert(!practiceWords.correct.has("37:131:1") && !practiceWords.correct.has("37:130:4"));
// At a chapter boundary the next two positions are still adjacent.
state.page=1;resetWords("2:282");beginWordTracking(true);
send({surah:112,ayah:4,word:wordCount("112:4")},undefined,clock(10),0);
lost();send({surah:113,ayah:1,word:3},undefined,{},0);
assert.equal(current.surah,112);
const second113={surah:113,ayah:1,word:2};
send(second113,undefined,{...clock(12),relocated:{from:current,to:second113}},0);
assert.equal(state.lastWord,"113:1:2");
assert(!practiceWords.correct.has("113:1:1"));
state.page=1;resetWords("2:282");beginWordTracking(true);
send({surah:112,ayah:4,word:wordCount("112:4")},undefined,clock(10),0);
practiceWords.hints.add("113:1:1");expose("113:1:1");
send({surah:113,ayah:1,word:3},undefined,clock(13),0);
assert.equal(state.lastWord,"113:1:3");
assert(!practiceWords.correct.has("113:1:1") && !practiceWords.correct.has("113:1:2"));
// Never bypass a complete opening ayah, even if it contains only one word.
state.page=1;resetWords("2:282");beginWordTracking(true);
send(ref(wordCount("2:286"),286),undefined,clock(10));
const chapter3=word=>({surah:3,ayah:1,word});
send({surah:3,ayah:2,word:1},undefined,clock(12),0);
assert.equal(current.surah,2);
send(chapter3(1));assert.equal(state.lastWord,"3:1:1");
send({surah:3,ayah:2,word:1},undefined,{},0);
assert.equal(state.lastWord,"3:2:1");
// The preceding ayah may be blue, the one before it must be ignored.
send(chapter3(1),chapter3(1),{},0);
assert.equal(practiceWords.echo,"3:1:1");
send(ref(1,286),ref(1,286),{},0);
assert.equal(state.lastWord,"3:2:1");
assert(!practiceWords.echo);
send(far(1),far(1),{},0);
assert(!practiceWords.echo);
send({surah:3,ayah:2,word:2});assert.equal(state.lastWord,"3:2:2");
state.page=1;resetWords("2:282");beginWordTracking(true);
const end286=wordCount("2:286");
send(ref(end286-2,286));send(chapter3(1),chapter3(1),{},0);
assert.equal(state.lastWord,"2:286:"+(end286-2));
send({surah:3,ayah:2,word:1},undefined,{},0);
assert.equal(state.lastWord,"2:286:"+(end286-2));
send({surah:3,ayah:2,word:1},chapter3(1),{},0);
assert.equal(state.lastWord,"2:286:"+(end286-2));
send(ref(end286-1,286),undefined,clock(10),0);
send(chapter3(1),chapter3(1),clock(12),0);
send({surah:3,ayah:2,word:1},undefined,clock(13),0);
assert.equal(state.lastWord,"3:2:1");
assert(!practiceWords.correct.has("2:286:"+end286));
// Rendering and activity during replay are separate from the scoring anchor.
state.page=1;
resetWords("2:282");beginWordTracking(true);send(ref(10));const baseSignals=signals;
send(ref(10));assert.equal(signals,baseSignals);
send(ref(10),ref(10),{timeMs:400});assert.equal(signals,baseSignals+1);
send(ref(10),ref(10),{timeMs:400});assert.equal(signals,baseSignals+1);
send(ref(10),ref(10),{timeMs:800});assert.equal(signals,baseSignals+2);
send(ref(3),ref(3),{hold:true});send(ref(4),ref(4),{},.8,.1);
assert.equal(signals,baseSignals+2);
send(ref(3));assert.equal(signals,baseSignals+3);
assert.equal(practiceWords.echo,"2:282:3");
verify(10);
const panel={hidden:false},isHidden=()=>state.hide;
state.notes={};state.hide=true;state.replayMask=true;
let visual=null;
const displayPage=()=>visual || state.page;
window.showReplayPage=page=>visual=page;
const makeRow=(key,count)=>({key,row:Array.from({length:count},(_,i)=>{
  const flags=new Set();
  return {token:key+":"+(i+1),end:orderOf(key+":"+(i+1)),node:{dataset:{},flags,querySelector:()=>({remove(){}}),classList:{
    toggle:(name,on)=>on?flags.add(name):flags.delete(name)
  }}};
})});
const row=makeRow("2:282",12),other=makeRow("2:281",2);
paintRows=[row,other];panel.hidden=true;paint=actualPaint;
const classes=name=>row.row.filter(c=>c.node.flags.has(name)).map(c=>c.token.split(":").pop()).join(",");
practiceWords.correct.add("2:282:6");practiceWords.hints.add("2:282:11");expose("2:282:11");
const durable=JSON.stringify(state),baseWrites=writes;
const credit=[...practiceWords.correct].join(),hints=[...practiceWords.hints].join();
send(ref(4));verify(10);
assert.equal(classes("reciting"),"10");assert.equal(classes("repeating"),"4");
assert.equal(classes("gold-covered"),"10");
assert.equal(classes("word-hidden"),"5,6,7,8,9,11,12");
assert(other.row.every(c=>!c.node.flags.has("word-hidden")));
hint();
assert.equal(classes("word-hidden"),"6,7,8,9,11,12");
send(ref(5));verify(10);assert.equal(classes("repeating"),"5");
assert.equal(JSON.stringify(state),durable);assert.equal(writes,baseWrites);
assert.equal([...practiceWords.correct].join(),credit);
assert.equal([...practiceWords.hints].join(),hints);
state.hide=false;paint();
assert.equal(classes("word-hidden"),"");assert.equal(classes("gold-covered"),"");assert.equal(classes("reciting"),"10");assert.equal(classes("repeating"),"5");
state.hide=true;send(ref(10));verify(10);
assert.equal(classes("reciting"),"10");assert.equal(classes("word-hidden"),"12");
send(ref(5));send(ref(11));verify(11);assert(!practiceWords.echo);
assert.equal(classes("reciting"),"11");
state.page=2;resetWords("2:283");beginWordTracking(true);send(ref(5,283));
const lastPageState=JSON.stringify(state);
send(ref(3));assert.equal(visual,1);assert.equal(classes("repeating"),"3");assert.equal(classes("reciting"),"");
assert.equal(JSON.stringify(state),lastPageState);
send(ref(2,283));assert.equal(visual,null);assert.equal(JSON.stringify(state),lastPageState);
send(ref(4));assert.equal(visual,1);clearReplayView();
assert.equal(visual,null);assert(!practiceWords.echo);
assert.equal(JSON.stringify(state),lastPageState);
// The gold word alone fixes the limit, even when stepping backwards.
paint=()=>{};
for(const [ayah,limit] of [[283,9],[284,14]]){
  const key="2:"+ayah,prev=ref(1,ayah-1);
  assert.equal(replayLimits[ordinals.get(key)],limit);
  resetWords(key);beginWordTracking(true);
  send(ref(limit,ayah));send(prev);
  assert.equal(practiceWords.echo,tokenOf(prev));
  send(ref(limit+1,ayah));send(ref(1,ayah));
  assert.equal(practiceWords.echo,key+":1");
  send(prev);
  assert(!practiceWords.echo);
  assert.equal(state.lastWord,key+":"+(limit+1));
  send(ref(limit+2,ayah));assert.equal(state.lastWord,key+":"+(limit+2));
}
// One lock per word, with no previous word in the span or future
// confirmation. Simulate a breath at each verse and each chapter.
resetWords("1:1");beginWordTracking(true);
let transitions=0;
for(const key of allKeys){
  if(current)lost();
  for(let n=1;n<=wordCount(key);n++){
    const t=key+":"+n,word=refOf(t);
    send(word,word,{expected:word},.08,.70);
    assert.equal(state.lastWord,t,"standalone successor "+t);
    transitions++;
  }
}
console.log("Standalone locks across all ayahs:",transitions);
// Sweep both real page maps. A final word during replay must advance the
// viewport again, preserving the original gold word and credit.
paint=()=>{};
for(const pages of [Quran.v4,Quran.madinah]){
  const index=new Map();
  for(let n=1;n<=604;n++)for(const key of pages[n])index.set(key,n);
  pageMap=()=>pages;pageFor=key=>index.get(key);
  for(let n=1;n<=604;n++){
    const key=pages[n].at(-1),lastRef=refOf(key+":"+wordCount(key));
    state.page=n;resetWords(key);beginWordTracking(true);
    send(lastRef,lastRef,clock(10),0);
    assert.equal(displayPage(),Math.min(604,n+1));
    if(n===604)continue;
    const first=refOf(following(tokenOf(lastRef)));
    const second=refOf(following(tokenOf(first)));
    const third=refOf(following(tokenOf(second)));
    send(first,first,clock(11),.10,.61);
    send(second,first,clock(12),.08,.75);
    send(third,first,clock(13),.06,.84);
    if(keyFrom(second)!==keyFrom(first) && keyFrom(third)!==keyFrom(second)){
      // An overlapping weak lock on a whole single-word ayah cannot be
      // replaced by the next ayah, even with enough voiced time.
      assert.equal(state.lastWord,tokenOf(first),"preserve one-word verse after "+n);
      send(second,second,clock(14),0);
      send(third,third,clock(15),0);
    }
    assert.equal(state.lastWord,tokenOf(third),"continuation after "+n);
    // Repeat from the first ayah of the new page. On short openings
    // the third word can already be two or three ayahs ahead.
    if(keyFrom(third)!==keyFrom(first)){
      send(lastRef,lastRef,{},0);
      assert(!practiceWords.echo);assert.equal(displayPage(),n+1);
      state.page=n;resetWords(key);beginWordTracking(true);
      send(lastRef,lastRef,{},0);send(first,first,{},0);
    }
    const earned=[...practiceWords.correct],next=practiceWords.next,saved=state.lastWord;
    for(let i=0;i<2;i++){
      const prev=lastRef.word>1 ? {...lastRef,word:lastRef.word-1} : refOf(pages[n].at(-2)+":1");
      send(prev,prev,{timeMs:i*2+1},0);
      if(keyFrom(prev)===key)assert.equal(displayPage(),n);
      send(lastRef,lastRef,{timeMs:i*2+2},0);
      assert.equal(displayPage(),n+1,"replay after "+n);
      assert.equal(state.lastWord,saved);
      assert.equal(practiceWords.next,next);
      assert.deepEqual([...practiceWords.correct],earned);
    }
    // A manual swipe changes the backing page. Replay still follows.
    state.page=n;practiceWords.heard=practiceWords.heardAt=null;
    send(lastRef,lastRef,{timeMs:5},0);
    assert.equal(displayPage(),n+1,"manual return to "+n);
    assert.equal(state.lastWord,saved);
    clearReplayView();
  }
}
`,context);
console.log("Replay, retained anchor, confidence, gaps, holds and page boundaries passed");
