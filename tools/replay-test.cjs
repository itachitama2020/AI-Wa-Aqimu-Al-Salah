"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({assert, window:{}, console});
for (const name of ["quran", "words"]) {
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../app/src/main/assets", name+".js"), "utf8"),context);
}
vm.runInContext(`
const allKeys = Object.keys(Quran.verses), ordinals = new Map(allKeys.map((k,i)=>[k,i]));
const keyFrom = w=>w ? w.surah+":"+w.ayah : null;
const validKey = k=>Object.hasOwn(Quran.verses,k);
const liveErrors=new Map(), wordGroups=new Map(), visited=new Set(), parse=JSON.parse;
let current,listener="active",state={page:1,selection:"2:282",marks:[]};
const pageMap=()=>({1:["2:282"],2:["2:283"],4:["2:285"]}),pageFor=k=>k==="2:282"?1:k==="2:285"?4:2;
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
send(ref(14),ref(4),{relocated:{from:ref(5),to:ref(14)}});verify(14);
assert(!practiceWords.correct.has("2:282:11"));
back(3);send(ref(18),ref(3),{state:"ambiguous"});verify(14);
send(ref(18),ref(3),{},.42);verify(14);
send(ref(18),ref(3),{},.08,.25);verify(14);
send(ref(57),ref(3),{expected:ref(58)});verify(14);
send(ref(18),ref(3),{hold:true});verify(14);
send(ref(18),ref(3),{expected:ref(45)});verify(14);
send({surah:1,ayah:1,word:1});verify(14);
send(ref(18),ref(3));verify(18);
send(ref(20),ref(14));verify(18);
back(14);send(ref(20),ref(14));verify(20);
back(10);send(ref(21));verify(21);
back(2);send(ref(23));verify(21);
back(4);send(ref(24));verify(21);
send(ref(22));verify(22);
assert.equal(practiceWords.replay,null);
const last=wordCount("2:282");
resetWords("2:282");beginWordTracking(true);
send(ref(last-1));back(last-5);
send(ref(2,283),ref(last-4));
assert.equal(state.page,2);
assert.equal(state.lastWord,"2:283:2");
send(ref(last-2));assert.equal(state.page,2);
assert.equal(state.lastWord,"2:283:2");
state.page=1;
resetWords("2:282");beginWordTracking(false);
send(ref(1));send(ref(2));send(ref(6),ref(1));verify(2);
back(1);verify(2);send(ref(6),ref(1));verify(6);
assert(!practiceWords.correct.has("2:282:4"));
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
for(const interrupt of [()=>send(ref(70)),()=>send(ref(12),ref(12),{hold:true}),
    ()=>send(ref(12),ref(12),{state:"ambiguous"}),()=>send(ref(12),ref(12),{spanHold:true}),
    ()=>send(ref(12),ref(12),{state:"lost"})]){
  anchor10();send(ref(12));interrupt();send(ref(13));verify(10);
}
anchor10();send(ref(12),ref(12),{},.9,.01);send(ref(13));verify(10);
anchor10();send(ref(12));send(ref(13),ref(13),{},.9,.01);verify(10);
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
assert(!practiceWords.correct.has("2:282:12"));
assert(practiceWords.correct.has("2:282:13"));
// One strong word beyond a single omission moves the marker immediately.
for(const [per,confidence] of [[0,.47],[.15,.8],[null,.9]]){
  anchor10();send(ref(12),ref(12),{},per,confidence);verify(12);
  assert(!practiceWords.correct.has("2:282:11"));
  assert(practiceWords.correct.has("2:282:12"));
  send(ref(11),ref(11),{},0);verify(12);
  assert(practiceWords.correct.has("2:282:11"));
}
anchor10();send(ref(13),ref(13),{},0);verify(13);
// No fixed number of omissions. Late retries are individual, not retroactive
// credit for the entire passage. Large clean spans can also be accepted.
anchor10();send(ref(122),ref(122),{},0);verify(122);
assert.deepEqual([...practiceWords.correct],["2:282:10","2:282:122"]);
send(ref(66),ref(66),{},0);verify(122);
assert(practiceWords.correct.has("2:282:66") && !practiceWords.correct.has("2:282:65"));
anchor10();send(ref(125),ref(20),{},0);verify(125);
assert.equal(practiceWords.correct.size,107);
assert(!practiceWords.correct.has("2:282:19"));
anchor10();back(3);send(ref(57),ref(3));verify(57);
assert(!practiceWords.correct.has("2:282:56"));
anchor10();send(ref(57));verify(10);send(ref(60),ref(58),{},0);verify(60);
assert(practiceWords.correct.has("2:282:57") && !practiceWords.correct.has("2:282:56"));
// A distant jump needs two consecutive words, not repeated recognition
// packets or unsupported, unrelated chapter changes.
const far=n=>ref(n,285);
anchor10();send(far(2),far(2),{},0);verify(10);
send(far(2),far(2),{},0);verify(10);
send(far(3),far(3),{},0);
assert.equal(state.lastWord,"2:285:3");
assert.deepEqual([...practiceWords.correct],["2:282:10","2:285:2","2:285:3"]);
state.page=1;anchor10();send(far(4),far(3),{},0);
assert.equal(state.lastWord,"2:285:4");
assert(!practiceWords.correct.has("2:285:2"));
state.page=1;
anchor10();send(ref(12),ref(12),{},.15,.79);verify(10);
send(ref(13));verify(13);
function atEnd(){
  state.page=1;resetWords("2:282");beginWordTracking(true);
  send(ref(last));
  assert.equal(state.page,2);
}
const opener=ref(1,283),second=ref(2,283);
atEnd();send(opener);assert.equal(current.ayah,282);
send(second);assert.equal(state.lastWord,"2:283:2");
assert(practiceWords.correct.has("2:283:1"));
atEnd();send(opener,opener,{},0);assert.equal(state.lastWord,"2:283:1");
atEnd();send(second,second,{},0);assert.equal(state.lastWord,"2:283:2");
assert(!practiceWords.correct.has("2:283:1"));
atEnd();send(opener);send(second,second,{hold:true});send(second);
assert.equal(current.ayah,282);
state.page=1;resetWords("2:282");beginWordTracking(true);
send(opener,opener,{},null,.47);assert.equal(state.lastWord,"2:283:1");
for (const confirm of [1,2]) {
  state.page=1;resetWords("2:282");beginWordTracking(true);
  send(ref(last-2));send(ref(last));send(opener);
  assert.equal(current.word,last-2);
  send(ref(confirm,283),ref(confirm,283),{},0);
  assert.equal(state.lastWord,"2:283:"+confirm);
  assert(practiceWords.correct.has("2:282:"+last));
  assert(!practiceWords.correct.has("2:282:"+(last-1)));
}
// The next chapter starts only after its opening is observed.
state.page=1;resetWords("2:282");beginWordTracking(true);
send(ref(wordCount("2:286"),286));
const chapter3=word=>({surah:3,ayah:1,word});
send({surah:3,ayah:2,word:1},undefined,{},0);
assert.equal(current.surah,2);
send(chapter3(1));assert.equal(current.surah,2);
send({surah:3,ayah:2,word:1},undefined,{},0);
assert.equal(state.lastWord,"3:2:1");
// Only a clean repeat from an adjacent previous chapter may move the
// display cursor. The real anchor and page stay put.
send(ref(1,286),ref(1,286),{},0);
assert.equal(state.lastWord,"3:2:1");
assert.equal(practiceWords.echo,"2:286:1");
send(far(1),far(1),{},0);
assert.equal(practiceWords.echo,"2:286:1");
state.page=1;resetWords("2:282");beginWordTracking(true);
send(ref(1,286));send(chapter3(1),chapter3(1),{},0);
assert.equal(state.lastWord,"2:286:1");
send({surah:3,ayah:2,word:1},undefined,{},0);
assert.equal(state.lastWord,"3:2:1");
assert(!practiceWords.correct.has("2:286:2"));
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
  return {token:key+":"+(i+1),end:orderOf(key+":"+(i+1)),node:{dataset:{},flags,classList:{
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
assert.equal(classes("word-hidden"),"5,6,7,8,9,11,12");
assert(other.row.every(c=>!c.node.flags.has("word-hidden")));
hint();
assert.equal(classes("word-hidden"),"6,7,8,9,11,12");
send(ref(5));verify(10);assert.equal(classes("repeating"),"5");
assert.equal(JSON.stringify(state),durable);assert.equal(writes,baseWrites);
assert.equal([...practiceWords.correct].join(),credit);
assert.equal([...practiceWords.hints].join(),hints);
state.hide=false;paint();
assert.equal(classes("word-hidden"),"");assert.equal(classes("reciting"),"10");assert.equal(classes("repeating"),"5");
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
`,context);
console.log("Replay, retained anchor, confidence, gaps, holds and page boundaries passed");
