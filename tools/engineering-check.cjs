"use strict";
// Zero external dependencies. Safe on a checkout without licensed page assets.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const {execFileSync} = require("node:child_process");
process.chdir(path.join(__dirname,".."));
const read = file => fs.readFileSync(file,"utf8");
const docs = ["AGENTS.md",...fs.readdirSync("engineering").filter(x=>x.endsWith(".md")).map(x=>"engineering/"+x)];
for(const file of docs){
  for(const link of read(file).matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)){
    if(!/^https?:/.test(link[1])) assert(fs.existsSync(path.resolve(path.dirname(file),link[1])),file+" missing "+link[1]);
  }
}
const ids = new Set();
const rules = new Map();
for(const [file,prefix,width] of [["RULES","E",7],["FEATURES","F",3]]){
  const lines=read("engineering/"+file+".md").split(/\r?\n/).filter(s=>s.startsWith("| "+prefix+"-"));
  assert(lines.length >= (prefix==="F"?10:12),"missing "+file+" rows");
  for(const line of lines){
    const cols=line.split("|").slice(1,-1).map(x=>x.trim());
    const [id,status,date,,test,,successor]=cols;
    assert(cols.length===width && cols.every(Boolean),line);
    assert(/^[EF]-\d{2,}$/.test(id) && !ids.has(id),id);
    ids.add(id);
    const evidence=prefix==="E"?test:cols[2];
    assert(fs.statSync(evidence).isFile(),id+" missing test "+evidence);
    if(prefix==="E"){
      assert(["ACTIVE","PROPOSED","UNDER REVIEW","DEPRECATED","ARCHIVED","SUPERSEDED"].includes(status),id);
      assert.equal(new Date(date).toISOString().slice(0,10),date,id);
      rules.set(id,{status,successor});
    }
  }
}
for(const [id,{status,successor}] of rules){
  if(status==="SUPERSEDED" || successor!=="-"){
    const visited=new Set([id]);
    let next=successor;
    while(rules.get(next)?.status==="SUPERSEDED"){
      assert(!visited.has(next),"cycle at "+next);visited.add(next);next=rules.get(next).successor;
    }
    assert(next!==id && rules.get(next)?.status==="ACTIVE",id+" invalid replacement");
  }
}
for(const file of docs){
  for(const [id] of read(file).matchAll(/\b[EF]-\d{2,}\b/g))assert(ids.has(id),file+": "+id);
}
const base="app/src/main/assets/";
const html=read(base+"index.html");
const loaded = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(loaded).size, loaded.length,"duplicate scripts");
const elements=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(elements).size,elements.length,"duplicate id");
for(const file of fs.readdirSync(base).filter(x=>x.endsWith(".js"))){
  assert(loaded.includes(file),"unreferenced script "+file);
  new vm.Script(read(base+file), {filename:file});
}
for(const file of loaded)assert(fs.existsSync(base+file),file);
const main=read("app/src/main/java/org/aqimu/tilawa/MainActivity.kt");
// Every asset linked from the page must also be served by the Android WebView.
for (const [,file] of html.matchAll(/(?:src|href)="([a-z0-9-]+\.(?:js|css))"/g)) {
  const mime=file.endsWith(".js")?"application/javascript":"text/css";
  const allow=main.split('-> "'+mime+'"')[0].split("->").pop();
  assert(allow.includes('"'+file+'"'),"Android WebView missing "+file);
}
const js=read(base+"reader.js");
for(const name of ["watchUpdates","watchSharing","watchBackups"]){
  assert(main.includes("@JavascriptInterface fun "+name+"("),name);
  for(const flag of ["true","false"])assert(js.includes(name+"?.("+flag+",panelVisit)"),"missing "+name+" "+flag);
}
assert(read("tools/reader-smoke.cjs").includes("require('./nav-regression.cjs')(page)"));
assert(read("app/build.gradle").includes("applicationId 'org.aqimu.tilawa'"));
for(const suite of ["exam-engine-test.cjs","replay-test.cjs"]){
  execFileSync(process.execPath,["tools/"+suite],{stdio:"inherit"});
}
console.log("PASS",ids.size,"contracts and rules,",loaded.length,"scripts, markup, panel bridge, exam, replay");

if(process.argv.includes("--full")){
  const run=(...args)=>execFileSync(process.execPath,args,{stdio:"inherit",timeout:900000});
  run("tools/jvm-check.cjs");
  run("tools/reader-smoke.cjs","--navigation-only");
  for(const seed of [20261218,20261219]){
    run("tools/reader-smoke.cjs","--touch","--all-pages");
    run("tools/audit-stress.cjs","--seed="+seed);
  }
}
