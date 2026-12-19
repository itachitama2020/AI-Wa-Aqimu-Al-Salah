"use strict";
// Run node tools/audit-stress.cjs [--quick] [--seed=42] [--baseline=<git SHA>]
// Assets stay local. All updates, audio, visibility and storage events are simulated.
const {chromium}=require("playwright");
const {execFileSync}=require("node:child_process");
const {resolve}=require("node:path");
const {readdirSync}=require("node:fs");
const assert=require("node:assert/strict");
const root=resolve(__dirname,".."),assets="app/src/main/assets/";
const option=key=>process.argv.find(v=>v.startsWith("--"+key+"="))?.split("=")[1];
const revision=option("baseline"),seed=Number(option("seed")??20261218);
const quick=process.argv.includes("--quick");
assert.ok(Number.isSafeInteger(seed) && seed>=0 && seed<=0xffffffff,"invalid seed");
if(revision)assert.match(revision,/^[a-f0-9]{7,40}$/i);
const files=new Map();
for(const name of readdirSync(resolve(root,assets))){
  if(!/\.(js|html|css)$/.test(name))continue;
  if(revision)files.set(name,execFileSync("git",["show",revision+":"+assets+name],{cwd:root,maxBuffer:20000000}));
}
async function exercise({quick,seed,legacy}){
  const counts={},samples={},trace=[],times={},memory={},start=performance.now();
  let rng=seed;
  const next=n=>{rng=(Math.imul(1664525,rng)+1013904223)>>>0;return Math.floor(rng*n/4294967296)};
  const check=(ok,msg)=>{if(!ok)throw Error(msg+" at "+JSON.stringify({seed,rng,counts,trace,title:get("panelTitle").textContent}))};
  const add=key=>counts[key]=(counts[key]||0)+1;
  const log=step=>{if(trace.length===12)trace.shift();trace.push(step)};
  const time=(name,t)=>(samples[name]??=[]).push(performance.now()-t);
  const yieldToFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const settings="الإعدادات",menu="القائمة الرئيسية",update="تحديثات التطبيق",test="اختبار";
  const main=get("readingView");
  const sections=typeof showRecitationSettings==="function";
  function expect(title){
    const hit=document.elementFromPoint(innerWidth/2,innerHeight/2);
    if(title){
      check(!panel.hidden && main.inert && panel.contains(hit) && get("panelTitle").firstChild?.textContent===title,"expected "+title);
      check(body.childElementCount && panel.contains(document.activeElement),"empty or lost focus");
    }else{
      check(panel.hidden && !body.childElementCount && !main.inert && main.contains(hit),"reader obstructed");
    }
    check(!!window.downloadChanged===(title===update) && Host.watching===Number(title===update),"update watcher leak");
    if(!legacy){
      check(Host.sharing===Number(title==="مشاركة التطبيق"),"sharing watcher leak");
      check(Host.backups===Number(title==="النسخ الاحتياطي والاستعادة"),"backup watcher leak");
    }
    check(!!body.querySelector(".speech-experiments")===(title===(sections?"التسميع":settings)),"stale speech settings");
    check(!!body.querySelector(".update-progress")===(title===update),"stale update controls");
    check(!!body.querySelector(".exam-hero")===(title===test),"stale exam");
    check((readingTimer!==null)===(!title&&!document.hidden),"reading clock");
  }
  function press(target,title,name){
    const node=typeof target==="string"?get(target):target;
    log(name);
    check(node?.isConnected && !node.disabled && !node.closest("[inert],[hidden]") && node.getClientRects().length,"button unavailable");
    const t=performance.now();
    node.click();
    expect(title);
    time(name,t);
    add("actions");
  }
  function back(title){
    if(next(2))press("backPanel",title,"back");
    else{
      log("native back");
      check(closeOpenPanel(),"back ignored");
      expect(title);
      add("actions");
    }
  }
  function background(title){
    const p=state.page;
    let hidden=true;
    Object.defineProperty(document,"hidden",{configurable:true,get:()=>hidden});
    try{
      for(const value of [true,false]){
        hidden=value;
        document.dispatchEvent(new Event("visibilitychange"));
        if(hidden)window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));
        else window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));
        expect(title);
        check(state.page===p,"page lost on resume");
      }
    }finally{delete document.hidden;}
    add("mockBackground");
  }
  await document.fonts.ready;
  const services=["النسخ الاحتياطي والاستعادة",update,"مشاركة التطبيق","التفسير ومعاني الكلمات"];
  const nested=typeof settingsLinks==="function";
  if(sections)services.unshift("لون الورق",nested?"القراءات والمصاحف":"القراءة والمصحف","التسميع");
  if(!nested && typeof showDownloads==="function")services.push("تحميل الأصوات","تحميل طبعات المصحف");
  const links=["الخطط والختمات","سجل القراءة","التسجيلات الصوتية","الإحصائيات والإنجازات","متتبع الأخطاء","آيات الصفحة "+arabic(state.page),"تقدّم القراءة والحفظ"];
  const rounds=quick?Math.max(8,services.length):500;
  const updateActions=()=>{
    const action=body.querySelector(".download-action"),prior=Host.checks;
    press(action,update,"check");
    action.click();
    check(action.disabled && Host.checks===prior+1,"duplicate update");
    Host.percent=next(99);
    window.downloadChanged();
    const bar=body.querySelector("progress");
    check(!bar.hidden && bar.value===Host.percent,"wrong update progress");
    Host.percent=-1;
    window.downloadChanged();
    check(!action.disabled && bar.hidden,"retry blocked");
    add("updates");
  };
  for(let i=0;i<rounds;i++){
    for(const isSettings of (next(2)?[true,false]:[false,true])){
      if(isSettings){
        press("settings",settings,"settings");
        const j=i<services.length?i:i%2?services.indexOf(update):next(services.length);
        press(body.querySelectorAll(".settings-services button")[j],services[j],"service-"+j);
        if(nested && j===1){
          for(const [index,title] of ["طبعة المصحف","تحميل الأصوات"].entries()){
            press(body.querySelectorAll(".settings-services button")[index],title,"content-"+index);
            back(services[j]);
          }
        }
        const previous=window.downloadChanged;
        if(services[j]===update)updateActions();
        if(i%5===0)background(services[j]);
        back(settings);
        previous?.();
        expect(settings);
        add("settings");
      }else{
        press("index",menu,"menu");
        const j=i<links.length?i:next(links.length);
        const entries=body.querySelectorAll(".menu-links button");
        press(entries[j+(entries.length===links.length+1?1:0)],links[j],"menu-"+j);
        back(menu);
        add("menu");
      }
      press("closePanel",null,"close");
      add("openClose");
      if(!isSettings && i%2===0){
        press("review",test,"exam");
        press("closePanel",null,"close");
        add("exam");
      }
    }
    if(i%10===0)await yieldToFrame();
    if(!quick && [99,199,349,499].includes(i))memory["round"+(i+1)]=await sampleMemory();
    if(i===rounds/2){
      state.marks=allKeys.slice();
      state.notes=Object.fromEntries(allKeys.map(k=>[k,"ملاحظة تجريبية"]));
      state.lists={مجموعة:allKeys};
    }
    check(Host.starts===0 && listener==="idle","unexpected recording");
  }
  times.navigation=Math.round(performance.now()-start);
  const voiceStart=performance.now();
  for(let i=0;i<(quick?4:200);i++){
    press("mic",null,"start");
    check(listener==="active" && !get("pauseRecitation").hidden,"did not start");
    press("pauseRecitation",null,"pause");
    check(listener==="idle" && pausedSession && !get("mic").hidden,"did not pause");
    if(i%4===0)background(null);
    press("mic",null,"resume");
    check(listener==="active" && !pausedSession,"did not resume");
    add("pauseResume");
    press("endRecitation",null,"end");
    check(listener==="idle" && !activePassage && !pausedSession && !get("mic").hidden,"did not finish");
    add("startStop");
    check(Host.starts===2*(i+1) && Host.ends===Host.starts,"mismatched recording calls");
    if(i%10===0)await yieldToFrame();
  }
  times.mockVoice=Math.round(performance.now()-voiceStart);
  const pageStart=performance.now();
  for(let i=0;i<(quick?8:1000);i++){
    const n=i<604?i+2:1+next(604);
    const target=n>604?1:n===state.page?n%604+1:n;
    log(target);
    const t=performance.now();
    jump(target);
    if(reader.hasAttribute("aria-busy")){
      await new Promise((ok,fail)=>{
        const observer=new MutationObserver(()=>{
          if(!reader.hasAttribute("aria-busy")){observer.disconnect();clearTimeout(timer);ok()}
        });
        const timer=setTimeout(()=>{observer.disconnect();fail(Error("page timeout "+target))},12000);
        observer.observe(reader,{attributes:true,attributeFilter:["aria-busy"]});
      });
    }
    expect(null);
    check(state.page===target && reader.childElementCount===1 && reader.firstElementChild.dataset.page===String(target) &&
      reader.querySelector("[data-token]"),"wrong page");
    check(readyPages.size<=3 && pendingPages.size<=3,"page cache overflow");
    time("page",t);add("pages");
    if(i%100===99)console.log("verified pages "+counts.pages);
  }
  times.pages=Math.round(performance.now()-pageStart);
  if(!quick)for(const [key,min] of Object.entries({openClose:1000,pages:1000,settings:500,menu:500,exam:200,mockBackground:100,pauseResume:200,startStop:200}))
    check(counts[key]>=min,key+" below minimum");
  const stats={};
  for(const [key,values] of Object.entries(samples)){
    values.sort((a,b)=>a-b);
    const p=f=>+values[Math.ceil(f*values.length)-1].toFixed(2);
    stats[key]={n:values.length,mean:+(values.reduce((a,b)=>a+b,0)/values.length).toFixed(2),p95:p(.95),p99:p(.99),max:p(1)};
  }
  return {seed,counts,times,memory,stats};
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
  try{
    const page=await browser.newPage({viewport:{width:384,height:810},hasTouch:true});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.text().startsWith("verified pages"))console.error(m.text())});
    const origin="http://127.0.0.1";
    await page.route("**/*",route=>{
      const url=new URL(route.request().url()),name=url.pathname.slice(1);
      if(url.origin!==origin || !/^(?:[\w-]+\.(?:html|js|css|woff2)|previews\/[a-z-]+\.png|pages\/(?:hafs|tajweed|mono)\/\d{3}\.svg)$/.test(name))return route.abort();
      if(files.has(name))return route.fulfill({body:files.get(name),contentType:name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":"text/html; charset=utf-8"});
      return route.fulfill({path:resolve(root,assets,name.replace("pages/mono/","pages/tajweed/"))});
    });
    await page.addInitScript(()=>window.Host={
      initial:()=>"{}",save:()=>true,options:()=>'{"audioNotice":true}',recordings:()=>"[]",
      starts:0,ends:0,watching:0,sharing:0,backups:0,checks:0,percent:-1,
      start(){this.starts++;listenState("active")},
      finishListening(){this.ends++;listenState("idle")},
      service(action){if(action==="check")this.checks++},
      watchBackups(on){this.backups+=on?1:-1},
      watchSharing(on){this.sharing+=on?1:-1},
      watchUpdates(on){this.watching+=on?1:-1},
      downloadState(){return JSON.stringify({percent:this.percent})}
    });
    await page.goto(origin+"/index.html");
    await page.waitForSelector("[data-token]",{state:"attached",timeout:12000});
    const cdp=await page.context().newCDPSession(page);
    await page.exposeFunction("sampleMemory",async()=>{
      await cdp.send("HeapProfiler.collectGarbage");
      const {usedSize}=await cdp.send("Runtime.getHeapUsage");
      return {heapBytes:usedSize,...await cdp.send("Memory.getDOMCounters")};
    });
    const result=await page.evaluate(exercise,{seed,quick,legacy:!!revision && !files.get("reader.js").includes("watchBackups")});
    assert.deepEqual(errors,[]);
    if(!quick){
      const minimum={openClose:1000,pages:1000,settings:500,menu:500,exam:200,startStop:200,pauseResume:200,mockBackground:100,actions:2000};
      for(const [field,n] of Object.entries(minimum)){
        assert.ok(result.counts[field]>=n,field+" below coverage target "+n);
      }
      assert.equal(Object.keys(result.memory).length,4,"missing memory samples");
    }
    console.log(JSON.stringify({revision:revision||"working tree",chrome:browser.version(),...result}));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
