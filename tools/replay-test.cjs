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
const pageMap=()=>({1:["2:282"],2:["2:283"]}),pageFor=()=>2;
const jump=(p,k)=>{state.page=p;state.selection=k};
paint=()=>{}; const queueReaderSave=()=>{},refreshLabels=()=>{};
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
send(ref(57),ref(3));verify(14);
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
anchor10();send(ref(14),ref(13),{},0);verify(10);
`,context);
console.log("Replay, retained anchor, confidence, gaps, holds and page boundaries passed");
