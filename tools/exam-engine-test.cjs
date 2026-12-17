"use strict";
// Run with node tools/exam-engine-test.cjs. No network, microphone or user data.
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {resolve} = require("node:path");
const vm = require("node:vm");
const assets = resolve(__dirname, "../app/src/main/assets");
const run = (name) => vm.runInContext(readFileSync(resolve(assets, name), "utf8"), ctx, {filename:name});
const ctx = vm.createContext({window:{}});
run("quran.js");
const Quran = vm.runInContext("Quran", ctx);
const keys = Object.keys(Quran.verses);
const ordinals = new Map(keys.map((key, i) => [key, i]));
let pages = Quran.v4;
Object.assign(ctx, {
  ordinals, allKeys:keys, validKey:key=>ordinals.has(key), pageMap:()=>pages
});
run("exam-pages.js");
run("exam-engine.js");
const {build, words, score} = ctx.window.ExamEngine;
assert.equal(keys.length, 6236);
assert.equal(Object.keys(Quran.chapters).length, 114);

// The opening basmala is part of 1:1, absent from 9:1 and metadata for the
// other surahs. Reassemble the exact display text, including every pause.
const positions = new Map();
const wordCounts = new Map();
const display = tokens => tokens.map((t,i)=>(!i || t.joined ? "" : " ")+t.text).join("");
const content = key => {
  const text = Quran.verses[key].trim().replace(/\s+/gu, " ");
  if (!key.endsWith(":1") || key==="1:1" || key==="9:1") return text;
  return text.replace(/^بّ?ِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ /u, "");
};
for (const key of keys) {
  const tokens = words(key);
  assert.ok(tokens.length, key);
  assert.equal(display(tokens), content(key), key+" text");
  wordCounts.set(key, tokens.length);
  for (const [i,t] of tokens.entries()) {
    assert.equal(t.key, key);
    assert.equal(t.word, i+1);
    assert.equal(t.token, key+":"+(i+1));
    assert.match(t.text, /\p{L}/u);
    positions.set(t.token, positions.size);
  }
}
assert.equal(positions.size, 77433);
assert.equal(wordCounts.get("37:130"),4);
for (const key of ["2:181","8:6","13:37"]) {
  assert.equal(words(key).filter(t=>t.joined).length, 1, key);
}

// A deck partitions the selection, even if the caller passed overlapping
// ranges. Validate continuity inside each question independently of order.
function verify(selection,options={}) {
  const selected = new Set(selection.filter(k=>ordinals.has(k)));
  const page = new Map();
  for (const [p,list] of Object.entries(pages)) for (const key of list) page.set(key, Number(p));
  const used = new Set();
  let lookups=0;
  ctx.pageFor=key=>{lookups++;return page.get(key);};
  const deck = build(selection,options);
  assert.equal(lookups,selected.size,"look up only each selected verse once");
  for (const q of deck) {
    const first = q.tokens[0];
    assert.equal(first.key, q.key);
    if(options.extend!==false){
      assert.equal(first.word,1);
      assert.equal(q.tokens.at(-1).word,wordCounts.get(q.endKey));
    }else if(q.tokens.at(-1).word!==wordCounts.get(q.endKey)){
      assert.match(q.tokens.at(-1).text,/[ۖۗۘۚ]/u);
    }
    assert.ok(q.lines>0 && q.lines<31);
    assert.equal(q.tokens.at(-1).key, q.endKey);
    assert.equal(q.page, page.get(q.key), q.key);
    assert.ok(q.page>=1 && q.page<=604);
    assert.ok(Number.isInteger(q.prompt) && q.prompt>=0 && q.prompt<q.tokens.length, first.token);
    assert.ok(q.prompt>=Math.min(2,q.tokens.length-1), first.token);
    const start = positions.get(first.token);
    for (const [i,t] of q.tokens.entries()) {
      assert.ok(selected.has(t.key), "outside selection "+t.token);
      assert.equal(positions.get(t.token), start+i, t.token+" jump");
      assert.ok(!used.has(t.token), "repeated "+t.token);
      used.add(t.token);
    }
  }
  assert.equal(used.size, [...selected].reduce((n,k)=>n+wordCounts.get(k),0), "incomplete coverage");
  return deck;
}

const full = verify(keys);
for(const deck of [full, (pages=Quran.madinah,verify(keys))]){
  assert.ok(deck.filter(q=>q.lines<2).length<=1);
  assert.ok(verify(keys,{lines:15}).length<deck.length);
  assert.ok(verify(["2:282"],{extend:false}).length>1);
}
assert.equal(verify([]).length, 0);
assert.equal(verify(["0:0","2:287","115:1"]).length, 0);
const debt = verify(["2:282"]);
assert.equal(debt.length,1);
assert.equal(debt[0].tokens.length,128);
assert.ok(debt[0].lines>14);
assert.equal(verify(["112:1","112:2","112:3","112:4"]).length,1);
assert.equal(verify(["2:282","2:283"])[0].tokens[0].word,1);
assert.ok(score({total:126,hints:1})<100);
// Seeded, repeatable selections with gaps, overlaps and unsorted inputs.
let seed = 137;
function random(n) {
  seed = (Math.imul(1664525,seed)+1013904223)>>>0;
  return Math.floor(seed/4294967296*n);
}
for (let n=0;n<24;n++) {
  const sample = [];
  for (let i=0;i<6;i++) {
    const from = random(keys.length);
    sample.push(...keys.slice(from,from+1+random(18)),keys[from]);
  }
  verify(sample.reverse());
}

function openings(selection, expected, ambiguous=false) {
  const deck = verify(selection);
  assert.equal(deck.length, selection.length);
  for (const q of deck) {
    assert.equal(q.prompt, expected, q.key);
    assert.equal(q.ambiguous, ambiguous, q.key);
  }
}
openings(["2:8"], 2);
openings(["2:8","2:204"], 4);
// 2:204 is inside another question. It must still disambiguate 2:8.
const nested = verify(["2:8","2:203","2:204"],{lines:15});
assert.ok(nested.some(q=>q.key==="2:203" && q.endKey==="2:204"));
assert.equal(nested.find(q=>q.key==="2:8").prompt, 4);
openings(["2:81","2:112"], 3); // مَن vs مَنْ
openings(["55:13","55:16"], 2, true);
openings(["113:1","114:1"], 2, true);
const similar=verify(["113:1","113:2","114:1","114:2"]);
assert.ok(similar.every(q=>q.prompt>=2));
openings(["1:3"], 1);
openings(["2:1"], 0);

assert.equal(score({total:20}), 100);
assert.equal(score({total:20,errors:1,hints:2}), 0);
assert.equal(score({total:20,hints:1}), 0);
assert.equal(score({total:20,unknown:true}), 0);
assert.equal(score({total:2,errors:9}), 0);
assert.equal(score({total:0}), 0);
for (let total=1; total<=76; total++) {
  for (let errors=0; errors<total; errors++) {
    const clean = score({total,errors});
    const helped = score({total,errors,hints:1});
    const missed = score({total,errors:errors+1});
    assert.ok(clean===(errors?0:100) && !helped && !missed);
  }
}
console.log("Exam engine passed", {ayahs:keys.length,words:positions.size,questions:full.length});
