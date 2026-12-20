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
resetWords("2:282");beginWordTracking(false);
send(ref(10)); send(ref(18),ref(18),{voiceMs:0},.9,.01);
assert.equal(state.lastWord,"2:282:18");
assert(!practiceWords.correct.has("2:282:11"));
back(8); assert.equal(current.word,8);
send(ref(16),ref(16),{state:"lost"});assert.equal(current.word,8);
send(ref(9),ref(9),{observed:[{word:ref(9)},{word:ref(14)}]});
assert.equal(current.word,9);
for(const word of [ref(0),ref(999),null])send(ref(9),ref(9),{observed:[{word}]});
assert.equal(current.word,9);
const host=null,sessionId="x",notice=()=>{},describeError=()=>"";
const checker=state=>engineEvent(JSON.stringify({type:"checker",state,location:ref(10),id:"a",class:"omission",timeMs:9}));
state.errors=[]; checker("confirmed");assert.equal(state.errors.length,1);
checker("resolved");assert.equal(state.errors.length,0);assert.equal(current.word,9);
send(ref(1,283));assert.equal(state.page,2);
listener="idle";send(ref(3));assert.equal(state.lastWord,"2:283:1");
console.log("Original locked-word tracking, replay, checker and session isolation passed");
`,context);
