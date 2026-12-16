const {chromium}=require("playwright");
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve(__dirname,"../app/src/main/assets");
let browser;
const server=createServer(async (req,res)=>{
 try {
  const relative=new URL(req.url,'http://localhost').pathname.slice(1);
  if(!/^(index\.html|(words|activity|reader|hizb|review|headings|goals|verse-tools)\.(css|js)|quran\.js|(plex|digits)\.woff2|pages\/(hafs|tajweed)\/\d{3}\.svg)$/.test(relative)) throw Error('unknown path');
  const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.svg':'image/svg+xml'};
  res.setHeader('Content-Type',mime[extname(relative)]); res.end(await readFile(resolve(root,relative)));
 } catch {res.statusCode=404;res.end();}
});
(async ()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
 const page=await browser.newPage({hasTouch:true,viewport:{width:320,height:700}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(/content.security.policy/i.test(m.text()))errors.push(m.text())}); await page.addInitScript(()=>window.Host={initial:()=>"{}",save:x=>{window.latest=JSON.parse(x);return true},start:(...args)=>{window.args=args;listenState("active")},finishListening:()=>listenState("idle"),keepAwake:on=>{window.awake=on}})
 await page.goto("http://127.0.0.1:"+server.address().port+"/index.html")
 await page.waitForSelector("[data-token]",{state:"attached",timeout:9000});
 const touch=await page.context().newCDPSession(page);
 const finger=async(type,x,y)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
 const point=await page.locator('[data-token="1:1:1"]').boundingBox();
 await finger('touchStart',point.x+point.width/2,point.y+point.height/2);
 await page.waitForTimeout(580);await finger('touchEnd');
 await page.waitForTimeout(100);
 assert.equal(await page.locator(".verse-wheel button").count(),9,"lifting finger dismissed tools");
 await page.evaluate(async()=>{
   const check=(ok,msg)=>{if(!ok)throw Error(msg)};
   const tool=label=>document.querySelector('.verse-wheel [aria-label="'+label+'"]').click();
   const calls=[];
   Host.verseAction=(action,raw)=>{
     const data=JSON.parse(raw);
     calls.push({action,...data});
     if(action==="play")queueMicrotask(()=>verseReply(data.id,"ended",""));
     if(action==="image")queueMicrotask(()=>verseReply(data.id,"shared",""));
   };
   check(!state.colorOmissions && !state.colorReading && !state.pronunciation,"defaults");
   check(!normalize({pronunciation:true}).pronunciation,"legacy default");
   check(get("pageRail").getBoundingClientRect().bottom<=reader.getBoundingClientRect().bottom+1,"rail overlaps buttons");
   const more=()=>{
     tool("تحديد آيات أخرى");
     reader.querySelector('[data-token="1:3:1"]').dispatchEvent(new MouseEvent("click",{bubbles:true}));
     document.querySelector(".selection-bar button").click();
   };
   more();tool("مشاركة صورة");await Promise.resolve();
   const text=calls.find(c=>c.action==="image").text;
   check(text.includes(verseLabel("1:1")) && text.includes(verseLabel("1:3")) && !text.includes(verseLabel("1:2")),"selection leak");
   verseUI.open("1:1",140,250);tool("حفظ في قائمة");
   document.querySelector(".verse-card input").value="تجربة";
   document.querySelector(".verse-card textarea").value="ملاحظة";
   document.querySelector(".verse-card .primary").click();
   check(latest.notes["1:1"]==="ملاحظة" && latest.lists["تجربة"].join()==="1:1","save note");
   commit({lists:{},notes:{}});
   verseUI.open("1:1",140,250);more();tool("تشغيل وتكرار");
   const fields=document.querySelectorAll(".verse-card select");
   fields[1].value=fields[2].value="2";
   document.querySelector(".verse-card .primary").click();
   for(let i=0;i<60&&!get("stopVerse").hidden;i++)await new Promise(r=>setTimeout(r,10));
   check(get("stopVerse").hidden && calls.filter(c=>c.action==="play").map(c=>c.key).join()==="1:1,1:1,1:3,1:3,1:1,1:1,1:3,1:3","repeat order");
   delete Host.verseAction;
 });
 await page.evaluate(async()=>{
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const wait=async()=>{for(let i=0;i<100;i++){if(reader.querySelector('[data-word-verse="112:1"]'))return;await new Promise(r=>setTimeout(r,30));}throw Error("page load")};
 const emit=e=>engineEvent(JSON.stringify(e));
 const ref=(s,a,n)=>({surah:s,ayah:a,word:n});
 const pos=(s,a,n,other={})=>emit({type:"position",state:"locked",observed:[{word:ref(s,a,n),confidence:.47}],...other});
 get('awake').click();check(awake,'screen on');showMenu();check(!awake,'menu off');closeScreen();refreshLabels();
 get('pronounce').click();get('hide').click();get("mic").click();
 check(args[4] && args[3],"free voice");
 pos(112,1,2,{state:'ambiguous'});check(state.page===1,"ambiguity");
 pos(112,1,2);await wait();check(state.page===604,"locate");
 const visible=()=>[...reader.querySelectorAll('[data-token]:not(.word-hidden)')].map(n=>n.dataset.token);
 check(visible().join()==="112:1:1,112:1:2" && !practiceWords.correct.has("112:1:1"),"prior words "+visible());
 pos(112,1,4);check(visible().length===2,"gap");
 pos(112,1,3);pos(112,1,4);check(visible().length===4,"correct");
 const error={type:"checker",id:"test",location:ref(112,1,3),class:"omission"};
 emit({...error,state:"suspected"});emit({...error,state:"confirmed"});
 check(visible().length===4 && liveErrors.size===1,"preserve prefix");
 const missed=reader.querySelector('[data-token="112:1:3"]');
 check(!missed.querySelector(".memory-shade") && missed.dataset.feedback!=="skip","hidden omission");
 state.colorReading=true;paint();check(missed.dataset.feedback!=="skip","independent switches");
 state.colorOmissions=true;paint();check(missed.dataset.feedback==="skip","enabled omission");
 state.colorReading=state.colorOmissions=false;paint();
 emit({type:"position",state:"locked",observed:[{word:ref(112,1,3),per:0}]});
 check(current.word===3 && visible().length===4 && !liveErrors.size && !state.errors.length,"single retry");
 pos(112,1,4);pos(112,2,2);pos(112,3,1);
 check(current.ayah===3 && current.word===1 && !practiceWords.correct.has("112:2:1"),"context");
 get("hint").click();pos(112,3,3);
 check(current.word===3 && !practiceWords.correct.has("112:3:2"),"hint resume");
 pos(112,3,1);check(current.word===1 && visible().includes("112:3:3"),"rewind");
 state.tested[604]="review";
 get("mic").click();check(state.tested[604]==="review","partial cannot clear review");
 get("mic").click();check(visible().includes("112:3:3"),"session resume");
 emit({...error,id:"absent",state:"resolved",location:ref(114,6,1)});
 check(!practiceWords.correct.has("114:6:1"),"resolved without evidence");
 jump(604);check(current.word===1 && visible().includes("112:3:3"),"same page");
 pos(112,1,1);
 for (const n of [3,4])pos(112,1,n,{observed:[{word:ref(112,1,n),confidence:.2,per:.1}]});
 check(current.word===4 && !practiceWords.correct.has("112:1:2"),"weak consecutive position");
 showMenu();check(!reader.getClientRects().length && !get("mic").getClientRects().length,"menu separation");
 showSettings();check(panel.offsetHeight===innerHeight && !reader.getClientRects().length,"settings separation");
 showUpdates();closeOpenPanel();check(get("panelTitle").textContent==="الإعدادات","settings back");
 closeOpenPanel();check(current.word===4 && visible().includes("112:3:3"),"return to reading");
 emit({type:"position",state:"lost"});pos(2,255,7);check(state.page===42 && current.word===7,"relocate");
 get("mic").click();
 state.review={active:'test1',groups:[{id:'test1',name:"اختبار",kind:'review',keys:["113:1","114:1"]}]};
 get("review").click();await wait();
 check(visible().length===8 && visible().every(t=>/^(113|114):1:/.test(t)),"scoped "+visible());
 get('hint').click();check(visible().length===8,"no leak "+visible());
 get("hide").click();check(!isHidden()&&!reviewActive(),"exit");
 state.review.groups[0].keys=["112:1","112:3"];
 get("review").click();await wait();const before=visible().length;get("hint").click();check(visible().length===before+1,"one more hint");get("mic").click();
 pos(112,1,4);pos(112,3,1);pos(112,3,2);
 check(current.ayah===3 && current.word===2,"discontinuous");
 get("mic").click();get("hide").click();
 start("112:1");check(!args[4],"fixed");get("mic").click();
 notice("هذا اختبار");
 check(!get("status"),"no bottom notification bar");
 check([...document.querySelectorAll('footer button')].filter(b=>b.getClientRects().length).length===5,"five buttons");
 const shown=async p=>{
   for(let i=0;i<150;i++){
     if(panel.hidden && reader.querySelector("svg")?.dataset.page===String(p) && reader.clientHeight)return;
     await new Promise(r=>setTimeout(r,20));
   }
   throw Error("not rendered "+p);
 };
 if(!isHidden())get("hide").click();
 selectVerse("114:1");await shown(604);get("hint").click();
 check(visible().join()==="114:1:1","single hint at selected surah "+visible());
 get("hide").click();
 showPage();body.querySelector("input").value="٨";body.querySelector("input").dispatchEvent(new Event("input"));
 body.querySelector(".primary").click();await shown(8);
 showPage();[...body.querySelectorAll("button")].find(b=>b.textContent==="تكبير").click();
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const frame=()=>reader.querySelector("svg").getAttribute("viewBox");
 const zoom=frame();check(state.zoomed && zoom.startsWith("7 "),"zoom");
 for(const p of [9,10,9]){
   showPage();body.querySelectorAll(".picker button")[p-1].click();await shown(p);
   check(frame()===zoom,"unstable zoom "+frame());
 }
 showIndex();body.querySelectorAll(".picker button")[113].click();await shown(604);
 check(state.selection==="114:1","surah direct");
 showJuz();body.querySelectorAll(".picker button")[1].click();await shown(pageFor(Quran.juz[1]));
 check(state.selection===Quran.juz[1],"juz direct");
 showMenu();check(document.querySelector(".today-card")&&panel.classList.contains("full"),"goals");
 const download=(info)=>{
   Host.downloadState=()=>JSON.stringify(info);
   showUpdates();
   const bar=body.querySelector("progress");
   const visible=word=>[...body.querySelectorAll("button")].some(b=>b.textContent.includes(word)&&b.offsetWidth);
   check((bar.offsetHeight>0)===(info.percent>=0),"progress visibility");
   if(info.percent>=0)check(bar.value===info.percent && body.querySelector(".row:not([hidden]) > .primary").disabled,"busy");
   check(!!visible("تثبيت التحديث")===(!!info.ready&&info.percent<0),"install visibility");
   check(!!visible("تفعيل إشعارات")===(info.visible===false),"permission fallback");
   check(body.scrollWidth<=body.clientWidth+1,"update panel overflow");
 };
 download({percent:-1,visible:false});
 download({percent:0,visible:true});
 download({percent:57,amount:"١٨٤ من ٣٢٣ م.ب.",visible:false});
 download({percent:100,visible:true});
 download({percent:-1,failed:true,visible:true});
 download({percent:-1,ready:"v0.3.1",visible:true});
 check(body.querySelector(".primary").textContent.includes("تثبيت"),"primary install");
 showMenu();
 });
 if(process.argv.includes("--all-pages")){
   await page.reload();
   await page.waitForSelector("[data-token]",{state:"attached"});
   const result=await page.evaluate(async()=>{
 const tight=[],sizes=new Map(),problems=[],print=[],bad=[];
 state.zoomed=true; state.spacing=true;
 for(let p=1;p<=604;p++){
  state.page=p;
  for (const ed of ["color","print"]) {
   state.edition=ed;await render();
   const svg=reader.querySelector('svg');
   if(!svg || svg.dataset.page!==String(p)){problems.push([p,ed]);continue}
   const bounds=svg.viewBox.baseVal;
   if(ed==="print"){
     const g=svg.querySelector("#content");
     if(!g){problems.push([p,ed]);continue}
     const box=g.getBBox(), m=svg.getScreenCTM().inverse().multiply(g.getScreenCTM());
     const left=box.x*m.a+m.e,right=left+box.width*m.a;
     if(left<2||right>343)print.push([p,left,right]);
     continue
   }
   let last;
   for (const g of svg.querySelectorAll(":scope > g[data-baseline]")){
    const box=g.getBBox(),m=svg.getScreenCTM().inverse().multiply(g.getScreenCTM());
    const left=box.x*m.a+m.e,right=left+box.width*m.a;
    if(last && last.y===g.dataset.baseline && last.x -right<.75) tight.push([p,g.dataset.token,last.x-right]);
    last={y:g.dataset.baseline,x:left};
    const b=box.y*m.d+m.f,t=b+box.height*m.d;
    if (left<bounds.x || right>345-bounds.x || t<bounds.y || b>550-bounds.y) bad.push([p,left,right,t,b,g.dataset.token]);
    if(g.dataset.token) sizes.set(m.a.toFixed(6), (sizes.get(m.a.toFixed(6))||0)+1)
   }
  }
 }
 return {tight:tight.slice(0,12),count:tight.length,problems:problems.slice(0,6),fails:problems.length,print:print.slice(0,5),printCount:print.length,examples:bad.slice(0,6),bad:bad.length,sizes:[...sizes].sort((a,b)=>b[1]-a[1]).slice(0,10)}
 });
 console.log(JSON.stringify(result));

   assert.equal(result.fails+result.printCount+result.bad,0,"missing or clipped content");
   assert.equal(result.sizes.length,1,"word scales differ");
   assert.equal(result.sizes[0][1],77432,"word group count");
 }
 console.log("passed",errors);assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close()})
