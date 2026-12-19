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
const send=(word,start=word,extra={},per=.08,confidence=.75)=>engineEvent(JSON.stringify({
  type:"position",state:"locked",observed:[{word,span:{start,end:word},per,confidence}],...extra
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
send(ref(14),ref(12),{},0);verify(14);
assert(!practiceWords.correct.has("2:282:11"));
back(3);send(ref(18),ref(3),{state:"ambiguous"});verify(14);
send(ref(18),ref(3),{},.42);verify(14);
send(ref(18),ref(3),{},.08,.25);verify(14);
send(ref(57),ref(3),{expected:ref(58)});verify(14);
send(ref(18),ref(3),{hold:true});verify(14);
send(ref(18),ref(3),{expected:ref(45)});verify(14);
send({surah:1,ayah:1,word:1});verify(14);
send(ref(18),ref(3));verify(14);
send(ref(16),ref(16),{},0);verify(16);
send(ref(18),ref(18),{},0);verify(18);
assert(!practiceWords.correct.has("2:282:15") && !practiceWords.correct.has("2:282:17"));
send(ref(20),ref(14));verify(20);
back(14);send(ref(20),ref(14));verify(20);
back(10);send(ref(21));verify(21);
back(2);send(ref(23));verify(23);
back(4);send(ref(26));verify(23);
send(ref(24));verify(24);
assert.equal(practiceWords.replay,null);
const last=wordCount("2:282");
resetWords("2:282");beginWordTracking(true);
send(ref(last-1));back(last-5);
send(ref(2,283),ref(last-4));
verify(last-1);
send(ref(1,283),ref(1,283),{},0);
assert(!practiceWords.correct.has("2:282:"+last));
send(ref(2,283));
assert.equal(state.page,2);
assert.equal(state.lastWord,"2:283:2");
send(ref(last-2));assert.equal(state.page,2);
assert.equal(state.lastWord,"2:283:2");
state.page=1;
resetWords("2:282");beginWordTracking(false);
send(ref(1));send(ref(2));send(ref(6),ref(1));verify(2);
back(1);verify(2);send(ref(6),ref(1));verify(2);
send(ref(6),ref(4),{},0);verify(6);
assert(!practiceWords.correct.has("2:282:3") && practiceWords.correct.has("2:282:4"));
resetWords("2:282");beginWordTracking(false);send(ref(1));send(ref(2));
assert.equal(practiceWords.replay,null);
practiceWords.hints.add("2:282:3");expose("2:282:3");
send(ref(4));verify(4);
assert(!practiceWords.correct.has("2:282:3"));
// A one-word gap needs uninterrupted evidence. A direct retry after the
// boundary has moved repairs only that word and never rewinds the marker.
function anchor10(){
  resetWords("2:282");beginWordTracking(true);
  send(ref(10));verify(10);
}
// Two adjacent locks recover the reading context even across a long gap.
anchor10();send(ref(17));verify(10);send(ref(18));verify(18);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:17","2:282:18"]);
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
  relock(15);verify(10);relock(14);verify(14);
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
send(ref(13),ref(13),{},0);verify(13);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:12","2:282:13"]);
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
send(ref(17),ref(11));send(ref(18),ref(11));verify(18);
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
  send(ref(n),ref(n),{timeMs:n},0);verify(n);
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
  anchor10();lost();relock(n);verify(10);relock(n+1);verify(n+1);
  assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:"+n,"2:282:"+(n+1)]);
  anchor10();beginWordTracking(true);send(ref(n+1),ref(n),{},0);verify(n+1);
  assert.equal(practiceWords.correct.size,3);
}
for(const interrupt of [lost,()=>beginWordTracking(true),()=>send(ref(17),ref(17),{hold:true}),
    ()=>send(ref(17),ref(17),{state:"ambiguous"}),()=>send(ref(17),ref(17),{},.5,.2),
    ()=>engineEvent(JSON.stringify({type:"position",withdrawn:[ref(17)]}))]){
  anchor10();send(ref(17));interrupt();send(ref(18));verify(10);
}
anchor10();send(ref(17));send(ref(19));verify(10);send(ref(20));verify(20);
anchor10();send(ref(17),ref(17),{timeMs:52});send(ref(18),ref(18),{timeMs:52});verify(10);
anchor10();send(ref(17));send(ref(18),ref(18),{expected:ref(80)});verify(10);
anchor10();send(ref(17),ref(17),{timeMs:52});send(ref(18),ref(18),{timeMs:40});
send(ref(19),ref(19),{timeMs:45});verify(10);
send(ref(18),ref(18),{timeMs:60});verify(18);
resetWords("2:282");beginWordTracking(true);send(ref(10),ref(10),{timeMs:500});
send(ref(17),ref(17),{timeMs:100});send(ref(18),ref(18),{timeMs:200});verify(10);
send(ref(18),ref(17),{timeMs:499},0);verify(10);
beginWordTracking(true);send(ref(18),ref(17),{timeMs:50},0);verify(18);
anchor10();send(ref(18),ref(17),{relocated:{from:ref(9),to:ref(75)}},0);verify(10);
anchor10();back(3);send(ref(17),ref(3));send(ref(18),ref(4));verify(18);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:17","2:282:18"]);
anchor10();send(ref(12));send(ref(15),ref(13),{},0);verify(15);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:12","2:282:13","2:282:14","2:282:15"]);
anchor10();send(ref(13));send(ref(16),ref(14),{},0);verify(16);
assert(practiceWords.correct.has("2:282:13"));
anchor10();send(ref(12));verify(12);send(ref(14));verify(14);send(ref(15));verify(15);
anchor10();send(ref(12));send(ref(12),ref(12),{},0);verify(12);
send(ref(14));send(ref(15));verify(15);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:12","2:282:14","2:282:15"]);
anchor10();send(ref(125),ref(20),{},0);verify(125);
assert.equal(practiceWords.correct.size,107);anchor10();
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
function atEnd(){
  state.page=1;resetWords("2:282");beginWordTracking(true);
  send(ref(last));
  assert.equal(state.page,2);
}
const opener=ref(1,283),second=ref(2,283);
function replayEnding(){
  atEnd();send(ref(last-1),ref(last-1),{timeMs:200},0);
  assert.equal(practiceWords.echo,tokenOf(ref(last-1)));
}
replayEnding();
send(opener,ref(last-1),{timeMs:300,expected:ref(last)},0);
assert.equal(current.ayah,282,"replayed span leaked opening");
send(opener,opener,{timeMs:301},0);assert.equal(state.lastWord,"2:283:1");
replayEnding();send(second,second,{timeMs:150},0);
assert.equal(current.ayah,282,"late second word exposed next verse");
send(second,second,{timeMs:302},0);assert.equal(state.lastWord,"2:283:2");
assert(!practiceWords.correct.has("2:283:1"));
replayEnding();send(opener,opener,{timeMs:350,observed:[{word:opener,per:0},{word:ref(last-1),per:0}]},0);
assert.equal(current.ayah,282,"tied opening was credited");
atEnd();send(opener);assert.equal(state.lastWord,"2:283:1");
send(second);assert.equal(state.lastWord,"2:283:2");
assert(practiceWords.correct.has("2:283:1"));
atEnd();send(opener,opener,{},0);assert.equal(state.lastWord,"2:283:1");
atEnd();send(second,second,{},0);assert.equal(state.lastWord,"2:283:2");
assert(!practiceWords.correct.has("2:283:1"));
atEnd();send(ref(4,283),ref(3,283),{},0);
assert.equal(state.lastWord,"2:283:4");
assert.deepEqual([...practiceWords.correct],["2:282:"+last,"2:283:3","2:283:4"]);
state.page=1;anchor10();send(ref(last));verify(10);send(opener);
assert.equal(state.lastWord,"2:283:1");assert.equal(state.page,2);
state.page=1;resetWords("2:282");beginWordTracking(true);
send(ref(last-1));send(second,second,{},0);verify(last-1);
send(ref(4,283),second,{},0);assert.equal(state.lastWord,"2:283:4");
state.page=1;resetWords("2:282");beginWordTracking(true);send(ref(last-1));
send(second,opener,{},0);assert.equal(state.lastWord,"2:283:2");
assert(!practiceWords.correct.has("2:282:"+last) && practiceWords.correct.has("2:283:1"));
atEnd();send(opener,opener,{},null,.47);send(second,second,{hold:true});send(second,second,{},null,.47);
assert.equal(current.ayah,282);
state.page=1;resetWords("2:282");beginWordTracking(true);
send(opener,opener,{},null,.47);assert.equal(state.lastWord,"2:283:1");
for (const confirm of ["opening","second","overlap","following"]) {
  state.page=1;resetWords("2:282");beginWordTracking(true);
  send(ref(last-2));send(ref(last),ref(last),{},null,.47);send(opener,opener,{},null,.47);
  assert.equal(current.word,last-2);
  const end=confirm==="opening"?1:confirm==="following"?4:2;
  send(ref(end,283),confirm==="overlap"?opener:confirm==="following"?second:ref(end,283),{},0);
  assert.equal(state.lastWord,"2:283:"+end);
  for(let i=1;i<=end;i++)assert(practiceWords.correct.has("2:283:"+i));
  assert(practiceWords.correct.has("2:282:"+last));
  assert(!practiceWords.correct.has("2:282:"+(last-1)));
}
// Two reference positions share the final printed word at 37:130.
state.page=1;resetWords("37:130");beginWordTracking(true);
send({surah:37,ayah:130,word:3},undefined,{},0);
send({surah:37,ayah:131,word:3},undefined,{},0);
assert.equal(state.lastWord,"37:130:3");
send({surah:37,ayah:131,word:2},undefined,{},0);
assert.equal(state.lastWord,"37:131:2");
assert(!practiceWords.correct.has("37:131:1") && !practiceWords.correct.has("37:130:4"));
// At a chapter boundary the next two positions are still adjacent.
state.page=1;resetWords("2:282");beginWordTracking(true);
send({surah:112,ayah:4,word:wordCount("112:4")},undefined,{},0);
lost();send({surah:113,ayah:1,word:3},undefined,{},0);
assert.equal(current.surah,112);
const second113={surah:113,ayah:1,word:2};
send(second113,undefined,{relocated:{from:current,to:second113}},0);
assert.equal(state.lastWord,"113:1:2");
assert(!practiceWords.correct.has("113:1:1"));
state.page=1;resetWords("2:282");beginWordTracking(true);
send({surah:112,ayah:4,word:wordCount("112:4")},undefined,{},0);
practiceWords.hints.add("113:1:1");expose("113:1:1");
send({surah:113,ayah:1,word:3},undefined,{},0);
assert.equal(state.lastWord,"113:1:3");
assert(!practiceWords.correct.has("113:1:1") && !practiceWords.correct.has("113:1:2"));
// Never bypass a complete opening ayah, even if it contains only one word.
state.page=1;resetWords("2:282");beginWordTracking(true);
send(ref(wordCount("2:286"),286));
const chapter3=word=>({surah:3,ayah:1,word});
send({surah:3,ayah:2,word:1},undefined,{},0);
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
send(ref(end286-1,286),undefined,{},0);
send(chapter3(1),chapter3(1),{},0);
send({surah:3,ayah:2,word:1},undefined,{},0);
assert.equal(state.lastWord,"3:2:1");
assert(!practiceWords.correct.has("2:286:"+end286));
// Rendering and activity during replay are separate from the scoring anchor.
state.page=1;
anchor10();const baseSignals=signals;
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
    send(lastRef,lastRef,{},0);
    assert.equal(displayPage(),Math.min(604,n+1));
    if(n===604)continue;
    const first=refOf(following(tokenOf(lastRef)));
    const second=refOf(following(tokenOf(first)));
    const third=refOf(following(tokenOf(second)));
    send(first,first,{},.10,.61);
    send(second,first,{},.08,.75);
    send(third,first,{},.06,.84);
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
