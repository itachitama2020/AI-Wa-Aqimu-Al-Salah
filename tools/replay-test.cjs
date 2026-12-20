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
const displayPage=()=>state.page;
// Compare against a flat reference across all ayah and surah boundaries.
const sequence=allKeys.flatMap(k=>Array.from({length:wordCount(k)},(_,i)=>k+":"+(i+1)));
assert.equal(sequence.length,77433);
for(let i=0;i<sequence.length;i++){
  for(let step=1;step<=4;step++){
    assert.equal(withinForwardStep(sequence[i],sequence[i+step]??sequence[0]),
      step<=3 && i+step<sequence.length);
  }
}
resetWords("2:282");beginWordTracking(true);
send(ref(10));
const before=[signals,writes,practiceWords.through];
for (const n of [14,18,19,20]) send(ref(n),ref(11),{relocated:{from:current,to:ref(n)}});
assert.equal(state.lastWord,"2:282:10");
assert.deepEqual([signals,writes,practiceWords.through],before);
assert(!practiceWords.evidence.has("2:282:14"));
send(ref(13));assert.equal(current.word,13);
assert(!practiceWords.evidence.has("2:282:11") && !practiceWords.evidence.has("2:282:12"));
send(ref(14));assert.equal(current.word,14);
resetWords("2:282");beginWordTracking(true);send(ref(10));
send(ref(12),ref(12),{voiceMs:0},.9,.01);
assert.equal(current.word,12);
send(ref(13));assert.equal(current.word,13);
send(ref(15));send(ref(17));send(ref(18));
assert.equal(state.lastWord,"2:282:18");
assert(!practiceWords.correct.has("2:282:11"));
back(17);assert.equal(current.word,18);assert.equal(practiceWords.echo,"2:282:17");
send(ref(22));assert.equal(current.word,18);assert.equal(practiceWords.echo,"2:282:17");
beginWordTracking(true);
send(ref(22));assert.equal(current.word,18);
send(ref(16),ref(16),{state:"lost"});assert.equal(current.word,18);
send(ref(19),ref(19),{observed:[{word:ref(19)},{word:ref(25)}]});
assert.equal(current.word,19);assert.equal(practiceWords.echo,null);
for(const word of [ref(0),ref(999),null])send(ref(9),ref(9),{observed:[{word}]} );
assert.equal(current.word,19);
const host=null,sessionId="x",notice=()=>{},describeError=()=>"";
const checker=state=>engineEvent(JSON.stringify({type:"checker",state,location:ref(10),id:"a",class:"omission",timeMs:9}));
state.errors=[];checker("confirmed");assert.equal(state.errors.length,1);
checker("resolved");assert.equal(state.errors.length,0);assert.equal(current.word,19);
send(ref(1,285),ref(1,285),{relocated:{from:current,to:ref(1,285)}});
assert.equal(state.page,1);assert.equal(state.lastWord,"2:282:19");
resetWords("2:282");beginWordTracking(true);send(ref(1,285));
assert.equal(state.page,4);assert.equal(state.lastWord,"2:285:1");
back(18);assert.equal(current.ayah,285);assert(!practiceWords.echo);
listener="idle";send(ref(2,285));assert.equal(state.lastWord,"2:285:1");
listener="active";
resetWords("2:283");beginWordTracking(true);
send(ref(10));assert.equal(state.lastWord,"2:282:10");assert.equal(state.page,1);
resetWords("2:282");beginWordTracking(true);send(ref(80));
// Al-Baqara 282, word 80 begins row 10. Word 54 starts row 7, word 53 ends row 6.
for (const edition of ["classic","color"]) {
  state.edition=edition;
  back(54);assert.equal(practiceWords.echo,"2:282:54");assert.equal(current.word,80);
  back(53);assert(!practiceWords.echo);assert.equal(state.lastWord,"2:282:80");
}
back(1);assert.equal(current.word,80);assert(!practiceWords.echo);
resetWords("2:282");beginWordTracking(true);send(ref(127));
send(ref(3,283));assert.equal(state.lastWord,"2:282:127");
send(ref(2,283));assert.equal(state.lastWord,"2:283:2");
resetWords("2:282");beginWordTracking(true);
let turn;
window.deferReadingTurn=(target,callback)=>{turn=callback;return true};
send(ref(128));assert.equal(state.page,1);assert.equal(current.word,128);
const originalTurn=turn;
send(ref(128));assert.equal(turn,originalTurn);
turn();assert.equal(state.page,2);
send(ref(1,283),ref(127),{timeMs:300});
assert.equal(current.word,128);
send(ref(1,283),ref(1,283),{timeMs:50000});assert.equal(current.ayah,283);
send(ref(127),ref(127),{timeMs:51000});
assert.equal(practiceWords.echo,"2:282:127");
assert.equal(state.lastWord,"2:283:1");
assert.equal(state.page,2);
resetWords("2:282");beginWordTracking(true);
send(ref(128));send(ref(127),ref(127),{timeMs:50100});
send(ref(128),ref(128),{timeMs:50150});
assert.equal(practiceWords.echo,null);
send(ref(1,283),ref(127),{timeMs:50200,expected:ref(128)});
assert.equal(state.lastWord,"2:282:128");
send(ref(1,283),ref(127),{timeMs:50250});
assert.equal(state.lastWord,"2:282:128");
send(ref(1,283),ref(1,283),{timeMs:50300});
assert.equal(state.lastWord,"2:283:1");
console.log("Free locked endpoints, bounded replay, delayed page turn and session isolation passed");
`,context);
