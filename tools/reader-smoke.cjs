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
  if(!/^(index\.html|previews\/[a-z-]+\.png|(swipe|verse-search|search-ink|replay-lines|print-data|classic|downloads|session-controls|playlists|glass|words|activity|reader|hizb|review|headings|goals|verse-tools|exam|exam-engine|exam-pages)\.(css|js)|quran\.js|(plex|digits)\.woff2|pages\/(hafs|tajweed|mono|classic|classic-color)\/\d{3}\.svg)$/.test(relative)) throw Error('unknown path');
  const mime={'.png':'image/png','.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.svg':'image/svg+xml'};
  res.setHeader('Content-Type',mime[extname(relative)]); res.end(await readFile(resolve(root,relative.replace("pages/mono/","pages/tajweed/"))));
 } catch {res.statusCode=404;res.end();}
});
(async ()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
 const page=await browser.newPage({hasTouch:true,viewport:{width:320,height:700}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(/content.security.policy/i.test(m.text()))errors.push(m.text())}); await page.addInitScript(()=>window.Host={service:(...args)=>window.serviceArgs=args,initial:()=>"{}",save:x=>{window.latest=JSON.parse(x);return true},start:(...args)=>{window.args=args;listenState("active")},finishListening:()=>listenState("idle"),keepAwake:on=>{window.awake=on}})
 await page.addInitScript(()=>window.readerUnavailable=()=>{
   const main=document.getElementById("readingView");
   return main.inert && (getComputedStyle(main).display==="none" ||
     getComputedStyle(main).contentVisibility==="hidden") &&
     document.getElementById("panel").contains(document.elementFromPoint(innerWidth/2,innerHeight/2));
 });
 await page.goto("http://127.0.0.1:"+server.address().port+"/index.html")
 await page.waitForSelector("[data-token]",{state:"attached",timeout:9000});
 if(process.argv.includes("--review-hold")){
   await require("./review-hold-test.cjs")(page);
   assert.deepEqual(errors,[]);return;
 }
 if(process.argv.includes("--ink-layout"))return await require("./ink-layout-test.cjs")(page);
 if(process.argv.includes("--compat-only")){
   await require('./activity-review-test.cjs')(page);
   await require('./playlists-test.cjs')(page);
   await page.addInitScript(()=>{delete Array.prototype.at;});
   await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
   assert.deepEqual(errors,[]);console.log("Compatibility, group editing and playlist voices passed");return;
 }
 if(process.argv.includes("--paper-ui")){
   const report=await page.evaluate(()=>{
     const lum=hex=>{
       const channels=hex.slice(1).match(/../g).map(s=>parseInt(s,16)/255)
         .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
       return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
     };
     let min=Infinity, calls=0;
     Host.paperBars=()=>calls++;
     const check=(v,m)=>{if(!v)throw Error(m)};
     check(!normalize({}).paperUI && normalize({}).edition==="print","default settings");
     check(normalize({paperUI:true,edition:"color"}).edition==="color","preserve edition");
     Host.officialLink=()=>"";
     showSharing();check(!body.querySelector(".mode-switch"),"official sharing");
     closeScreen();
     const count=[];
     for(const ui of ["calm","dark","light"]){
       state.ui=ui;refreshLabels();showAppearanceSettings();
       const link=get("paperUI");
       const bg=()=>getComputedStyle(document.querySelector("header")).backgroundImage;
       const base=bg();
       check(!link.checked,"independent by default");
       if(ui==="dark")check(getComputedStyle(document.body).getPropertyValue("--panel").trim()==="#111514","graphite");
       for(const sample of body.querySelectorAll(".swatches button")){
         sample.click();
         check(bg()===base && getComputedStyle(reader).backgroundColor===sample.style.backgroundColor,"independent paper");
       }
       link.click();
       check(normalize(window.latest).paperUI,"remember linked colors");
       const gradients=new Set();
       for(const sample of body.querySelectorAll(".swatches button")){
         sample.click();
         const css=getComputedStyle(document.body);
         const prop=k=>css.getPropertyValue("--"+k).trim();
         const pairs=[["pearl","wood"],["leaf","moss"]];
         for(const bg of ["card","panel","pale","paper","shell"])for(const fg of ["ink","muted","accent"])pairs.push([fg,bg]);
         for(const [fg,bg] of pairs){
           const a=lum(prop(fg)),b=lum(prop(bg));
           const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
           if(!(ratio>=4.5))throw Error([state.theme,ui,fg,bg,ratio].join(" "));
           min=Math.min(min,ratio);
         }
         if(getComputedStyle(reader).backgroundColor!==sample.style.backgroundColor)throw Error("swatch "+state.theme);
         const gradient=getComputedStyle(document.querySelector("header")).backgroundImage;
         gradients.add(gradient);
         const n=calls;refreshLabels();if(n!==calls)throw Error("repeated bar update");
       }
       link.click();
       check(!normalize(window.latest).paperUI && bg()===base && !document.body.style.getPropertyValue("--wood"),"restore independent palette");
       count.push(gradients.size);closeScreen();
     }
     return {count,min,calls};
   });
   console.log(report);
   assert.deepEqual(report.count,[30,30,30]);assert.deepEqual(errors,[]);return;
 }
 if(process.argv.includes("--free-context")){
   await page.evaluate(async()=>{
     const check=(ok,why)=>{if(!ok)throw Error(why)};
     get("mic").click();
     check(listener==="active" && window.args[4]===true && window.args[0]===1 && window.args[1]===1 && window.args[2]===7,"free microphone");
     const speak=(n,mode="locked")=>engineEvent(JSON.stringify({type:"position",state:mode,observed:[{word:{surah:1,ayah:2,word:n},confidence:.1,per:.6}]}));
     const ink=n=>getComputedStyle(reader.querySelector('[data-token="1:2:'+n+'"] path'));
     const initial={theme:state.theme,hide:state.hide};
     const papers=[];
     for(const theme of [initial.theme,"night"])for(const hide of [false,true]){
       Object.assign(state,{theme,hide});refreshLabels();paint();
       papers.push({theme,hide,original:ink(2).fill});
     }
     Object.assign(state,initial);refreshLabels();paint();
     const originalInk=ink(2).fill;
     speak(1);speak(4);
     check(ink(1).stroke==="rgb(0, 69, 41)" && ink(1).fill==="rgb(0, 174, 100)","emerald ink");
     check(ink(2).fill===originalInk && !practiceWords.correct.has("1:2:2"),"original ink for skipped word");
     check(!reader.querySelector('[data-token="1:2:3"]').dataset.feedback,"second skipped word");
     for(const {theme,hide,original} of papers){
       Object.assign(state,{theme,hide});refreshLabels();paint();
       check(ink(1).fill===(theme==="night"?"rgb(70, 255, 161)":"rgb(0, 174, 100)") && ink(1).visibility==="visible","correct ink on paper");
       check(ink(2).fill===original && ink(2).visibility==="visible","skipped ink on paper");
       check(reader.querySelector('[data-token="1:2:4"]').dataset.feedback==="here","preserve gold");
     }
     Object.assign(state,initial);refreshLabels();paint();
     resetWords("1:1");beginWordTracking(true);
     speak(1);
     engineEvent(JSON.stringify({type:"position",state:"locked",observed:[{word:{surah:1,ayah:3,word:1}}]}));
     check(current.word===1 && !practiceWords.evidence.has("1:3:1"),"reject three missing words");
     speak(2);
     check(current.word===2,"locked endpoint");
     speak(1);speak(3,"lost");
     check(practiceWords.echo==="1:2:1","replay cursor");
     check(state.lastWord==="1:2:2" && !practiceWords.correct.has("1:2:3"),"direct position without gap credit");
     speak(3);
     check(state.lastWord==="1:2:3","continue after silence");
     await new Promise(r=>setTimeout(r,150));
     check(reader.querySelector('[data-token="1:2:3"]')?.dataset.feedback==="here","gold cursor");
     const read=(surah,ayah,word)=>engineEvent(JSON.stringify({type:"position",state:"locked",observed:[{word:{surah,ayah,word}}]}));
     read(112,1,1);
     check(state.page===1 && state.lastWord==="1:2:3","reject remote forward lock");
     resetWords("1:1");beginWordTracking(true);
     read(112,2,2);
     check(state.page===604 && state.lastWord==="112:2:2","free start away from displayed page");
     read(1,1,1);
     check(state.page===604 && state.lastWord==="112:2:2","foreign lock");
     read(112,3,1);
     check(state.lastWord==="112:3:1","verse boundary");
   });
   assert.deepEqual(errors,[]);console.log("Free microphone, cursor, repeated word, resume passed");return;
 }
 if(process.argv.includes("--follow-only")){
   await require('./follow-test.cjs')(page);
   assert.deepEqual(errors,[]);
   return;
 }
 if(process.argv.includes("--navigation-only")){
   await require('./navigation-stress.cjs')(page);
   assert.deepEqual(errors,[]);
   return;
 }
 if(process.argv.includes("--goal-swipe-only")){
   await require('./goal-swipe-test.cjs')(page);
   assert.deepEqual(errors,[]);console.log("Goal swipe passed");return;
 }
 if(process.argv.includes("--goals-only")){
   await require('./goals-review-test.cjs')(page);
   assert.deepEqual(errors,[]);console.log('Goals passed');return;
 }
 await require('./verse-disclosure-test.cjs')(page);
 if(process.argv.includes("--markers-only")){assert.deepEqual(errors,[]);return;}
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./mic-goal-test.cjs')(page);
 if(process.argv.includes("--mic-goal-only")){assert.deepEqual(errors,[]);return;}
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./hafs-font-test.cjs')(page,process.argv.includes("--all-pages"));
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./playlists-test.cjs')(page);
 await require('./playlist-drag-test.cjs')(page);
 await require('./player-bubble-test.cjs')(page);
 await require('./page-drag-test.cjs')(page);
 await require('./nav-regression.cjs')(page);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./follow-test.cjs')(page);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./reader-regression-test.cjs')(page);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./goal-swipe-test.cjs')(page);
 await require('./goals-review-test.cjs')(page);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./activity-review-test.cjs')(page);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./dashboard-test.cjs')(page);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await page.evaluate(()=>{
   const chapters=Object.keys(Quran.chapters).flatMap(id=>chapterKeys(id));
   if(chapters.length!==6236 || chapters.some((key,i)=>key!==allKeys[i]))throw Error("chapter index");
   const plan=i=>({id:"p"+i,name:"خطة "+i,kind:"قراءة",from:1,to:604,daily:1,done:[],archived:false,browse:true,ranges:"j1-30",unit:"j"});
   state.activity={active:"p0",plans:Array.from({length:5},(_,i)=>plan(i)),history:[],totals:{}};
   showMenu();closeScreen();
   const getIndex=ordinals.get.bind(ordinals);
   let hits=0;
   ordinals.get=k=>{hits++;return getIndex(k)};
   try{
     for(let i=1;i<=20;i++){logBrowse(i);showMenu();closeScreen();}
     const [active,...others]=state.activity.plans;
     if(hits>=allKeys.length || active.done.length!==20 || others.some(p=>p.done.length))
       throw Error("goal index or progress regression: "+hits);
     console.log("20 goal updates, ordinal reads",hits);
   } finally {delete ordinals.get;}
 });
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 await require('./verse-selection-test.cjs')(page);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 const stress=await page.evaluate(async()=>{
   const assert=(v,label)=>{if(!v)throw Error(label)};
   state.marks=allKeys.slice();state.notes=Object.fromEntries(allKeys.map(k=>[k,"مثال"]));state.lists={مجموعة:allKeys};
   const times=[];
   for(let i=0;i<16;i++){
     const t=performance.now();
     get("savedVerses").click();
     assert(!panel.hidden && readerUnavailable() && body.querySelectorAll(".entry").length===81,"bookmark bounds");
     times.push(performance.now()-t);
     [...body.children].find(el=>el.textContent==="عرض المزيد").click();
     assert(document.activeElement===body.querySelectorAll(".entry")[40],"focus first appended bookmark");
     assert(body.querySelectorAll(".entry").length===121,"bookmark next batch");
     closeScreen();get("settings").click();closeScreen();get("locationPicker").click();showPage();
     body.querySelectorAll(".picker button")[i%2?603:2].click();
   }
   await render();
   assert(reader.querySelectorAll("svg").length===1&&reader.firstElementChild.dataset.page==="604" && panel.hidden,"last page wins");
   for(const edition of ["print","color"]){
     state.edition=edition;
     const seen=new Set();
     for(const [p,keys] of Object.entries(pageMap()))for(const key of keys||[]){
       if(!seen.has(key))assert(pageFor(key)===Number(p),"page index "+key);
       seen.add(key);
     }
     assert(seen.size===6236,"whole Quran");
   }
   assert(normalize({weight:"heavy"}).weight==="heavy","font setting");
   return {openMs:times.sort((a,b)=>a-b)[8],maxMs:times[15]};
 });
 console.log("6236 bookmarks + notes, 16 rapid cycles",stress);
 await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
 if(process.env.EXAM_EVENT_FILE){
   const lines=(await readFile(process.env.EXAM_EVENT_FILE,'utf8')).trim().split(/\r?\n/);
   await page.evaluate(lines=>{window.voiceFixture=lines},lines);
 }
 const touch=await page.context().newCDPSession(page);
 const finger=async(type,x,y)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
 assert(await page.evaluate(()=>{
   const buttons=[...document.querySelectorAll("footer button")].filter(b=>b.offsetWidth);
   const rect=document.querySelector("#mic").getBoundingClientRect();
   if(document.querySelector("#review").getBoundingClientRect().left<=rect.right)return false;
   return Math.abs(rect.x+rect.width/2-innerWidth/2)<1 && buttons.every(b=>{
     const r=b.getBoundingClientRect();
     return r.left>=0 && r.right<=innerWidth && r.width>=48 && getComputedStyle(b).userSelect==="none" &&
       b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   });
 }),"centered microphone and independent footer controls");
 await page.locator("#mic").tap();
 await page.locator("#pauseRecitation").tap();
 await page.locator("#review").tap();
 assert.equal(await page.isVisible(".exam-hero"),true,"single tap opens test during pause");
 await page.locator(".exam-group-dock .exam-add").tap();
 assert.equal(await page.locator(".review-grid button").count(),30,"parts picker first");
 await page.locator('.review-modes [data-mode="surah"]').tap();
 assert.equal(await page.locator(".review-grid button").count(),114);
 await page.locator(".review-grid button").first().tap();
 await page.locator(".review-apply .primary").tap();
 await page.locator("#panelBody input").fill("مراجعة الفاتحة");
 assert.equal(await page.locator("#panelBody input").evaluate(el=>getComputedStyle(el).userSelect),"text");
 await page.locator("#panelBody input").press("Enter");
 assert.equal(await page.isVisible(".review-start"),true,"saved range ready");
 const begin=await page.locator(".review-start").boundingBox();
 assert(Math.abs(begin.x+begin.width/2-page.viewportSize().width/2)<1,"centered start test");
 await page.locator(".review-start").tap();
 await page.waitForSelector(".exam-mic");
 await page.locator("#closePanel").tap();
 assert.equal(await page.evaluate(()=>listener==="idle" && panel.hidden && !exam.capturing()),true,"exit cleanup");
 assert.equal(await page.isVisible("#endRecitation"),true,"paused reader end missing after exam");
 await page.locator("#endRecitation").tap();
 await page.locator("#review").tap();
 assert.equal(await page.isVisible(".review-start"),true,"single tap reopens test");
 await page.locator(".exam-add").tap();
 assert.equal(await page.locator(".review-grid button").count(),30);
 await page.locator("#closePanel").tap();
 const swipe=async(dir)=>{
   await finger('touchStart',160,330);
   for(let i=1;i<=4;i++)await finger('touchMove',160+i*dir*26,330+i*4);
   await finger('touchEnd');
 };
 for(let i=0;i<3;i++)await swipe(1);
 await page.waitForSelector('#reader svg[data-page="4"]');
 for(let i=0;i<3;i++)await swipe(-1);
 await page.waitForSelector('#reader svg[data-page="1"]');
 // During a real slide this word starts off-screen. Measure the final hit
 // target after the last turn, never a moving point from the old frame.
 await page.waitForFunction(()=>state.page===1 && !finishSlide && reader.firstElementChild?.dataset.page==="1",null,{timeout:2000});
 assert.equal(await page.isVisible("#panel"),false,"swipe opened menu");
 const point=await page.locator('[data-token="1:1:1"]').boundingBox();
 await finger('touchStart',point.x+point.width/2,point.y+point.height/2);
 await finger('touchEnd');await page.waitForTimeout(70);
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
   check(!get("pageRail"),"page rail removed");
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
   const click=selector=>document.querySelector(selector).click();
   const repeat=()=>click('[data-setting="each"] button:last-of-type');
   verseUI.quick();click(".audio-quick .audio-toggle");
   check(document.querySelectorAll(".audio-scope [data-range]").length===8,"no selection asks for range");
   repeat();click('[data-setting="count"] button:last-of-type');
   verseUI.dismiss();
   verseUI.open("1:1",140,250);more();tool("تشغيل وتكرار");
   const queue=calls.find(c=>c.action==="play");
   check(queue.keys.join()==="1:1,1:3" && queue.count===2 && queue.each===2 && queue.speed===1,"native queue for exact selection");
   check(get("verseLayer").hidden && !get("stopVerse").hidden,"starts with bar hidden");
   check(verseUI.tap() && !!document.querySelector(".audio-bar"),"tap shows bar");
   click(".audio-options");
   const step=(id,up,n=1)=>{for(let i=0;i<n;i++)click('[data-setting="'+id+'"] button:'+(up?"last":"first")+'-of-type');};
   step("speed",false,9);check(calls.at(-1).speed===.3,"min speed");
   step("speed",true,25);check(calls.at(-1).speed===2,"max speed");
   step("speed",false,10);check(calls.at(-1).speed===1,"normal speed");
   for(const id of ["count","each"]){
     step(id,true,5);check(calls.at(-1)[id]===0,"infinite "+id);
     step(id,false);check(calls.at(-1)[id]===5,"step back from infinite "+id);
     step(id,false,5);check(calls.at(-1)[id]===1,"minimum "+id);
   }
   await Promise.resolve();
   check(get("stopVerse").hidden,"completion clears playback");
   verseUI.dismiss();
   verseUI.open("1:1",140,250);tool("تشغيل وتكرار");
   check(document.querySelector(".audio-scope"),"one verse chooses scope");
   click(".voice-choice");
   const find=document.querySelector('.voice-picker input[type=search]');
   find.value="سلامة";find.dispatchEvent(new Event("input"));
   check(!document.querySelector('[data-source=m152]').hidden && state.reciter!=="m152","search without implicit choice");
   click(".voice-list [data-source=m152]");
   check(state.reciter==="m152" && latest.reciter==="m152" && normalize(latest).reciter==="m152","remember selected reader");
   click('[data-range=verse]');
   check(!document.querySelector(".audio-message"),"timed audio does not require expansion");
   await Promise.resolve();
   check(calls.filter(c=>c.action==="play" && c.source==="m152").map(c=>c.key).join()==="1:1","timed verse selection");
   verseUI.open("1:3",140,250);tool("تشغيل وتكرار");
   click(".voice-choice");
   check(document.querySelector('.voice-list [data-source=m152]').getAttribute("aria-pressed")==="true" && normalize({reciter:"unknown"}).reciter==="m123","restore audio selection");
   click(".voice-list [data-source=m118]");
   check(!document.querySelector('[data-setting=each] button:last-of-type').disabled,"verse controls restored");
   verseUI.dismiss();
   Host.verseAction=(action,raw)=>calls.push({action,...JSON.parse(raw)});
   verseUI.open("1:1",160,301);
   const ring=document.querySelector(".verse-wheel").getBoundingClientRect();
   check(Math.abs(ring.x+ring.width/2-160)<2 && Math.abs(ring.y+ring.height/2-301)<2,"wheel centered on press");
   tool("تشغيل وتكرار");click('[data-range=quran]');
   const playlist=calls.at(-1);
   check(playlist.keys.length===6236 && JSON.stringify(playlist).length<65536,"entire Quran fits bridge");
   const reply=(kind,key)=>verseReply(playlist.id,kind,key);
   reply("playing","1:1");
   check(get("verseLayer").hidden && reader.querySelector(".selection-bands"),"highlight without auto-opening");
   reply("paused","1:1");verseUI.quick();click(".audio-toggle");
   check(calls.at(-1).action==="resume" && !document.querySelector(".audio-scope"),"quick resume retains position");
   verseUI.dismiss();reply("playing","2:1");
   async function pageReady(id){
     for(let n=0;n<120;n++){
       if(reader.querySelector("svg")?.dataset.page===String(id))return;
       await new Promise(r=>setTimeout(r,20));
     }
     throw Error("audio turn "+id);
   }
   await pageReady(2);
   check(reader.querySelector(".selection-bands"),"highlight follows audio");
   reply("ended","");jump(1);await pageReady(1);
   check(!reader.querySelector(".selection-bands,.verse-selected"),"no stale audio highlight on cached page");
   Host.verseAction=(action,raw)=>{
     const {key,id}=JSON.parse(raw);
     if(action==="list")verseReply(id,"list","");
     if(action==="download")verseReply(id,"download","");
     if(action==="read")verseReply(id,"read","شرح "+key);
   };
   for(const y of [90,650]){
     verseUI.open("1:3",140,y);tool("التفسير");
     document.querySelector(".commentary-card .primary")?.click();
     const card=document.querySelector(".commentary-card");
     check(card.getBoundingClientRect().top<20 && card.textContent.includes("شرح 1:3"),"tafsir placement and verse");
     verseUI.dismiss();
   }
   delete Host.verseAction;
 });
 await page.evaluate(async()=>{
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const wait=async()=>{for(let i=0;i<100;i++){if(reader.querySelector('[data-word-verse="112:1"]'))return;await new Promise(r=>setTimeout(r,30));}throw Error("page load")};
 const emit=e=>engineEvent(JSON.stringify({timeMs:e.voiceMs,...e}));
 const ref=(s,a,n)=>({surah:s,ayah:a,word:n});
 let spokenMs=0;
 const pos=(s,a,n,other={})=>emit({type:"position",state:"locked",voiceMs:spokenMs+=800,observed:[{word:ref(s,a,n),confidence:.47}],...other});
 showReadingSettings();get('awake').click();check(state.awake,'saved light setting');closeScreen();check(window.awake,'screen on');showMenu();check(!window.awake,'menu off');closeScreen();refreshLabels();
 get('pronounce').click();get('hide').click();get("mic").click();
 check(args[4] && args[3],"free voice");
 pos(112,1,2,{state:'ambiguous'});check(state.page===1,"ambiguity");
 pos(112,1,2);await wait();check(state.page===604,"locate");
 const visible=()=>[...reader.querySelectorAll('[data-token]:not(.word-hidden)')].map(n=>n.dataset.token);
 check(visible().join()==="112:1:1,112:1:2" && !practiceWords.correct.has("112:1:1"),"prior words "+visible());
 pos(112,1,4,{voiceMs:spokenMs+400,observed:[{word:ref(112,1,4),per:0}]});check(visible().length===2,"insufficient voiced gap");
 pos(112,1,3);pos(112,1,4);check(visible().length===4,"correct");
 const error={type:"checker",id:"test",location:ref(112,1,3),class:"omission"};
 emit({...error,state:"suspected"});emit({...error,state:"confirmed"});
 check(visible().length===4 && liveErrors.size===1,"preserve prefix");
 const missed=reader.querySelector('[data-token="112:1:3"]');
 check(!missed.querySelector(".memory-shade") && missed.dataset.feedback!=="skip","hidden omission");
 state.colorReading=true;paint();check(missed.dataset.feedback!=="skip","independent switches");
 state.colorOmissions=true;paint();check(missed.dataset.feedback==="skip","enabled omission");
 state.colorReading=state.colorOmissions=false;paint();
 emit({type:"position",state:"locked",voiceMs:spokenMs+=800,observed:[{word:ref(112,1,3),per:0}]});
 check(current.word===4 && visible().length===4 && !liveErrors.size && !state.errors.length,"single retry");
 pos(112,1,4);spokenMs+=800;pos(112,2,2,{observed:[{word:ref(112,2,2),per:0}]});pos(112,3,1,{observed:[{word:ref(112,3,1),per:0}]});
 check(current.ayah===3 && current.word===1 && !practiceWords.correct.has("112:2:1"),"context");
 get("hint").click();pos(112,3,3);
 check(current.word===3 && !practiceWords.correct.has("112:3:2"),"hint resume");
 pos(112,3,1);check(current.word===3 && visible().includes("112:3:3"),"replay moved cursor");
 emit({type:"position",state:"lost"});pos(2,255,7);pos(2,255,8);
 check(state.page===604 && current.ayah===3 && current.word===3,"lost moved to different surah");
 state.tested[604]="review";
 get("pauseRecitation").click();check(state.tested[604]==="review","partial cannot clear review");
 check(state.page===604 && listener==="idle" && pausedSession,"paused in place");
 const waitPage=async p=>{
   for(let i=0;i<160;i++){
     if(reader.firstElementChild?.dataset.page===String(p))return;
     await new Promise(r=>setTimeout(r,15));
   }
   throw Error("not loaded "+p);
 };
 await waitPage(604);check(!reader.querySelector(".reciting,[data-feedback=right],[data-feedback=here]"),"idle colors");
 get("mic").click();await wait();check(visible().includes("112:3:3"),"session resume");
 emit({...error,id:"absent",state:"resolved",location:ref(114,6,1)});
 check(!practiceWords.correct.has("114:6:1"),"resolved without evidence");
 jump(604);check(current.word===3 && visible().includes("112:3:3"),"same page");
 pos(112,1,1);
 for (const n of [3,4])pos(112,1,n,{observed:[{word:ref(112,1,n),confidence:.2,per:.1}]});
 check(current.ayah===3 && current.word===3,"repeated words rewound");
 pos(112,4,1);pos(112,4,2);
 check(current.ayah===3 && current.word===3,"weak consecutive position must not skip");
 pos(112,4,1,{observed:[{word:ref(112,4,1),per:0}]});
 pos(112,4,2);
 check(current.ayah===4 && current.word===2 && !practiceWords.correct.has("112:3:4"),"confirmed voiced continuation");
 showMenu();check(readerUnavailable() && !get("mic").checkVisibility(),"menu separation");
 showSettings();check(panel.offsetHeight===innerHeight && readerUnavailable(),"settings separation");
 showUpdates();closeOpenPanel();check(get("panelTitle").textContent==="الإعدادات","settings back");
 closeOpenPanel();check(current.word===2 && visible().includes("112:3:3"),"return to reading");
 emit({type:"position",state:"lost"});pos(2,255,7);check(state.page===604 && current.word===2,"unrelated relocation");
 pos(112,4,3);pos(112,4,4);pos(112,4,5);
 pos(113,1,2);pos(113,1,3);
 pos(113,1,1,{relocated:{from:ref(112,4,5),to:ref(113,1,1)}});
 check(current.surah===112 && current.word===5,"cross chapter relocation");
 pos(113,1,1,{observed:[{word:ref(113,1,1),per:0}]});check(current.surah===113 && current.word===1,"natural next chapter");
 get("endRecitation").click();await waitPage(604);
 check(state.page===604 && latest.page===604 && latest.selection==="113:1","final stop must retain actual page");
 check(!current && !state.lastWord && !state.shownThrough && !visible().length,"final clears position");
 jump(1);await waitPage(1);
 get("hint").click();check(state.shownThrough==="1:1:1" && !state.lastWord,"off page hint");
 const firstPage=state.page;
 const groups=[{id:'test1',name:"اختبار",kind:'review',keys:["2:21","2:24"]}];
 state.review={active:'test1',groups};
 check(exam.options().lines===2 && exam.options().questions===10,"test defaults");
 state.examSettings={questions:2};
 get("review").click();check(!panel.hidden && body.querySelector(".exam-hero") && state.page===firstPage,"single tap opens test without changing page");
 const el=selector=>body.querySelector(selector);
 const launch=async()=>{
   el(".review-start").click();
   for(let i=0;i<100&&!el(".exam-mic");i++)await new Promise(r=>setTimeout(r,50));
   check(el(".exam-mic svg") && el(".exam-double") && el(".exam-help"),"test controls");
   check(readerUnavailable() && listener==="active","separate exam");
 };
 await launch();
 const key=args[0]+":"+args[1];
 const prompt=el(".exam-prompt").textContent;
 const q=ExamEngine.build(groups[0].keys).find(q=>q.key===key);
 check(prompt===q.tokens.slice(0,q.prompt).map(t=>t.text).join(" ")+" …","opening only: "+prompt);
 pos(3,1,1);check(el(".exam-prompt").textContent===prompt,"out of range");
 el(".exam-help").click();el(".exam-help").click();
 check(!el(".exam-help").disabled,"unlimited hints");
 el(".exam-card-header button").click();
 check(el(".exam-reference").hidden,"toggle ref");
 el(".exam-skip").click();
 await new Promise(r=>setTimeout(r,650));
 check(args[0]+":"+args[1]!==key && listener==="active","no repeat");
 const next=ExamEngine.build(groups[0].keys).find(q=>q.key!==key);
 const n=Number(next.key.split(":")[1]);
 listenState("idle");check(!el(".exam-score") && el(".exam-help"),"interrupted");
 el(".exam-actions .primary").click();
 const event={type:"checker",location:ref(2,n,3),class:"omission",state:"confirmed"};
 emit({...event,id:"a"});emit({...event,id:"a2"});
 const oldFinish=Host.finishListening;
 Host.finishListening=()=>listenState("stopping");
 el(".exam-actions .primary").click();
 pos(2,n,next.tokens.length,{observed:[{word:ref(2,n,next.tokens.length),span:{start:ref(2,n,1),end:ref(2,n,next.tokens.length)},per:0}]});
 listenState("idle");Host.finishListening=oldFinish;
 await new Promise(r=>setTimeout(r,650));
 const expected=ExamEngine.score({total:next.tokens.length-next.prompt,errors:1});
 check(el(".exam-score")?.textContent===arabic(expected/2)+"٪","final words & duplicate errors");
 check(state.errors.at(-1)?.key===next.key && state.errors.at(-1)?.word===3,"exam error stored");
 el(".exam-error-toggle").click();
 check(el(".exam-score").textContent===arabic(50)+"٪","removing a confirmed error rescored the test");
 el(".exam-error-toggle").click();
 check(state.errors.at(-1)?.kind==="omission","restored omission");
 check(state.page===firstPage,"exam changed page");closeScreen();
 showReviewGroups();
 check(el(".review-grade progress").value===expected/2,"saved test grade");
 el(".grade-reset").click();
 check(el(".grade-reset").disabled && !("score100" in state.review.groups[0]) && state.review.groups[0].keys.length===2,"reset grade only");
 closeScreen();
 state.examSettings={questions:1};state.review.groups[0].keys=["2:282"];
 showReviewGroups();await launch();
 const [passage]=ExamEngine.build(["2:282"]);
 check(passage.tokens.length===128 && args[1]===282 && args[2]===282,"entire ayah");
 const word=ref(2,283,1);
 pos(2,282,128,{observed:[{span:{start:ref(2,282,1),end:word},word,per:.07,confidence:.85}]});
 await new Promise(r=>setTimeout(r,650));
 check(el(".exam-score")?.textContent===arabic(100)+"٪","clipped overshoot");
 closeScreen();
 showReviewGroups();await launch();
 let cancelled=false;
 Host.finishListening=()=>listenState("stopping");
 Host.cancelExam=()=>{cancelled=true;listenState("idle");};
 el(".exam-mic").click();closeScreen();
 check(cancelled && listener==="idle" && !exam.capturing(),"cancel on exit while draining");
 Host.finishListening=oldFinish;delete Host.cancelExam;
 state.review.groups[0].keys=["36:3","36:4"];
 showReviewGroups();await launch();
 for(const raw of window.voiceFixture||[])engineEvent(raw);
 await new Promise(r=>setTimeout(r,650));
 if(window.voiceFixture) check(!!el(".exam-score"),"recorded engine events");
 closeScreen();
 if(isHidden())get("hide").click();
 start("112:1");check(!args[4],"fixed");get("endRecitation").click();
 // Race delayed native stop, repeated taps, lost idle and an old callback.
 {
   const finish=Host.finishListening,begin=Host.start;
   let stops=0;
   Host.checkListening=()=>{};
   function finalMic(){
     const mic=get("mic"),group=get("sessionButtons");
     return !mic.hidden && mic.disabled && !mic.matches(".running,.resume,[aria-busy=true]") &&
       get("endRecitation").hidden && get("pauseRecitation").hidden &&
       !group.parentElement.classList.contains("two-actions") && group.getAttribute("aria-busy")==="true";
   }
   function pauseMic(){
     const mic=get("mic"),end=get("endRecitation"),group=get("sessionButtons");
     return !mic.hidden && mic.disabled && mic.matches(".resume:not(.running)") &&
       getComputedStyle(mic,"::after").display==="block" && !end.hidden && end.disabled &&
       get("pauseRecitation").hidden && !group.querySelector('[aria-busy="true"]') &&
       group.getAttribute("aria-busy")==="true";
   }
   let beforeAck=true;
   Host.finishListening=(_,pause)=>{stops++;beforeAck=beforeAck&&(pause?pauseMic():finalMic());listenState("stopping");};
   function ring(btn,before){
     const box=btn.getBoundingClientRect(),css=getComputedStyle(btn,"::before");
     check(box.x===before.x && box.y===before.y && box.width===before.width && box.height===before.height,"busy moved "+btn.id);
     check(btn.getAttribute("aria-busy")==="true" && css.width===css.height && parseFloat(css.width)===22 && css.borderRadius==="50%","round waiting icon "+btn.id);
     check(getComputedStyle(btn).transform==="none" && css.animationName===(matchMedia("(prefers-reduced-motion: reduce)").matches?"none":"mic-wait"),"icon only "+btn.id);
     for(const icon of btn.querySelectorAll("svg,span"))check(getComputedStyle(icon).visibility==="hidden","old glyph showing");
   }
   for(let i=0;i<100;i++){
     Host.start=()=>{if(i%2)listenState("active");};
     start("112:1");
     const ticket=stopTicket,priorOwner=listenerOwner;
     const pausing=i%4===3;
     const target=get(i%2?(pausing?"pauseRecitation":"endRecitation"):"mic");
     const before=target.getBoundingClientRect();
     if(i<4&&i%2===0)ring(target,before);
     if(pausing)target.click();else window.stopRecitation(false);
     if(pausing)check(beforeAck && pauseMic(),"immediate resume "+i);
     else check(beforeAck && finalMic(),"immediate microphone before and after stop acknowledgment "+i);
     for(let j=0;j<5;j++){get("mic").click();window.stopRecitation(false);start("112:1");}
     check(stops===i+1 && get("mic").disabled,"stop flood "+i);
     listenState("active");
     check(listener==="stopping" && (pausing ? pauseMic() : finalMic()),"late activation");
     window.reconcileListening(ticket,"idle");
     check(!get("sessionButtons").querySelector('[aria-busy="true"]'),"stale spinner");
     check(listener==="idle"&&!activePassage&&!get("mic").hidden&&!get("mic").disabled&&!get("mic").classList.contains("running"),"mic reset "+i);
     start("112:1");
     window.reconcileListening(ticket,"idle");
     window.nativeListening(priorOwner,"idle",false);
     window.nativeListening(priorOwner,"stopping",false);
     check(listener!=="idle"&&listener!=="stopping","old stop reply");
     listenState("idle");
   }
   Host.start=()=>{};
   start("112:1",true);
   window.nativeListening(listenerOwner,"capturing",false);
   check(listener==="loading" && !get("endRecitation").hidden && get("pauseRecitation").hidden,"cold microphone can stop before engine");
   get("endRecitation").click();
   window.nativeListening(listenerOwner,"capturing",false);
   check(listener==="stopping" && finalMic(),"late capture cannot undo stop");
   listenState("idle");
   Host.start=begin;
   Host.finishListening=(id,pause)=>{check(id===listenerOwner && pause,"pause intent");listenState("stopping");listenState("idle");};
   start("112:1",true);
   const firstOwner=listenerOwner;
   window.stopRecitation(true);
   start("112:1",true);
   check(window.args.at(-1)===firstOwner&&firstOwner!==listenerOwner,"reuse recognition context under a new capture owner");
   Host.finishListening=finish;
   window.stopRecitation(false);
   Host.checkListening=ticket=>window.reconcileListening(ticket,"idle");
   Host.finishListening=()=>{}; // neither stopping nor idle delivered
   start("112:1");
   const stopPage=state.page;
   get("endRecitation").click();
   const icons=get("mic").querySelectorAll("svg");
   check(finalMic() && state.page===stopPage && icons[0].getBoundingClientRect().width>0 &&
     getComputedStyle(icons[0]).visibility==="visible" && getComputedStyle(icons[1]).display==="none","instant mic without native callback");
   window.reconcileListening(stopTicket,"idle");
   start("112:1");window.stopRecitation(true);
   check(pauseMic(),"resume before lost acknowledgement");
   await new Promise(resolve=>setTimeout(resolve,1600));
   check(listener==="idle"&&pausedSession&&!get("mic").disabled&&!stopProbe,"native idle probe");
   get("endRecitation").click();
   check(!pausedSession&&!get("mic").classList.contains("running"),"end after recovered pause");
   Host.finishListening=finish;delete Host.checkListening;
 }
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
 // Delay a distant page. Never show the old verses under its new number,
 // and never let a late response override a newer choice.
 const originalRead=readPage;
 let release;
 readPage=async file=>{
   if(file.endsWith("/321.svg"))await new Promise(resolve=>{release=resolve});
   return originalRead(file);
 };
 try {
   showPage();
   body.querySelectorAll(".picker button")[320].click();
   check(state.page===321 && panel.hidden && !reader.querySelector("svg") && reader.getAttribute("aria-busy")==="true","stale distant page");
   jump(520);await shown(520);
   const late=pendingPages.get(pagePath(pageDirectory(),321));
   release();await late?.request;
   check(reader.querySelector("svg")?.dataset.page==="520" && !reader.hasAttribute("aria-busy"),"late page replaced newer selection");
   jump(321);await shown(321);
   jump(604);await shown(604);
   const aborted=[];
   readPage=(file,signal)=>new Promise((_,reject)=>signal.addEventListener("abort",()=>{
     aborted.push(file);reject(Error("cancelled"));
   }));
   for(const file of ["a","b","c","a","d"])loadSource(file);
   check(pendingPages.size===3 && aborted.join(",")==="b","discard obsolete loads, keep recently requested page");
   for(const entry of pendingPages.values())entry.controller.abort();
   pendingPages.clear();
 } finally {readPage=originalRead;}
 showAppearanceSettings();
 const palette=[...body.querySelectorAll(".swatches button")];
 check(palette.length===30 && new Set(palette.map(b=>b.style.backgroundColor)).size===30,"paper selection");
 const oldTheme=state.theme;
 for (const sample of palette){
   sample.click();
   check(sample.getAttribute("aria-pressed")==="true" && body.querySelectorAll('.swatches [aria-pressed=true]').length===1,"one selected paper");
   check(getComputedStyle(reader).backgroundColor===sample.style.backgroundColor,"paper matches swatch "+state.theme);
 }
 commit({theme:oldTheme});refreshLabels();closeScreen();
 get("savedVerses").click();check(!panel.hidden,"saved verses shortcut");closeScreen();
 get("locationPicker").click();
 check(panel.classList.contains("full") && body.querySelectorAll(".locationTabs button").length===5,"unified navigation");
 body.querySelectorAll(".locationTabs button")[4].click();
 const searchField=panel.querySelector('input[type="search"]');
 const query=value=>{searchField.value=value;searchField.dispatchEvent(new Event("input"));};
 query("الصلاة");query("الله نور السماوات والأرض");
 for(let i=0;i<100 && !body.querySelector('[data-verse="24:35"]');i++)await new Promise(resolve=>setTimeout(resolve,16));
 check(body.querySelector('[data-verse="24:35"] span')?.textContent===Quran.verses["24:35"],"original verse in search");
 query("الرحمن الرحيم");check(body.querySelector('[data-verse="1:3"]'),"dagger alif in الرحمن");
 query("وَأَقِيمُوا الصَّلَاةَ");check(body.querySelector('[data-verse="2:43"]'),"normalized الصلاة");
 query("الله");check(body.querySelectorAll(".verse-results .entry").length===20,"bounded verse results");
 body.querySelector(".more-verses").click();
 check(body.querySelectorAll(".verse-results .entry").length===40,"more verse results");
 query("بحث غير موجود");check(body.querySelector(".verse-results").hidden,"empty search");
 query("اقرا باسم ربك");body.querySelector('[data-verse="96:1"]').click();await shown(pageFor("96:1"));
 check(panel.hidden && state.selection==="96:1","open searched verse");
 get("locationPicker").click();
 body.querySelectorAll(".locationTabs button")[1].click();
 check(body.querySelectorAll(".picker .entry").length===30,"juz tab");
 body.querySelectorAll(".locationTabs button")[2].click();
 const parties=[...body.querySelectorAll(".picker .entry")];
 check(parties.length===60 && parties.every((el,i)=>el.textContent.includes(verseLabel(hizbStarts[i]))),"hizb tab");
 body.querySelectorAll(".locationTabs button")[3].click();
 check(body.querySelectorAll(".picker .entry").length===604,"pages tab");
 const number=body.querySelector("input");
 number.value="٦٢";number.dispatchEvent(new Event("input"));
 number.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter"}));await shown(62);
 check(!reader.dataset.juz && !reader.dataset.hizb && getComputedStyle(reader).paddingRight===getComputedStyle(reader).paddingLeft && getComputedStyle(reader,"::before").content==="none","no edge labels or gutter");
 showPage();body.querySelector("input").value="٨";body.querySelector("input").dispatchEvent(new Event("input"));
 check(![...body.querySelectorAll("button")].some(b=>b.textContent==="انتقال"),"no extra go button");
 body.querySelector(".picker .entry").click();await shown(8);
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
 showSettings();
 const services=body.querySelectorAll(".settings-services button");
 check(services.length===7,"separate settings actions");
 for(const b of services)check(b.getBoundingClientRect().height>=48,"touch target");
 services[0].click();
 body.querySelectorAll(".settings-services button")[1].click();
 check(body.querySelectorAll(".content-card").length===voiceById.size && voiceById.size===16 && voiceById.has("hadr") && voiceById.has("m152") && recitationSources.every(row=>!row[3]),"reciter catalog");
 check(!body.querySelector('[data-on="true"]'),"audio starts off");
 check(recitationSources.every(([id])=>!Host.downloaded?.[id]),"no implicit audio download");
 const audioRequests=[],audioStatus={enabled:false,total:114,count:1,stored:["1"]};
 Host.offlineStatus=()=>JSON.stringify({m123:audioStatus});
 Host.offlineDownload=(...args)=>audioRequests.push(args);
 refreshContent();
 const filter=body.querySelector(".reciter-search");
 filter.value="العفاسي";filter.dispatchEvent(new Event("input"));
 check(!body.querySelector("[data-source=m123]").hidden && body.querySelector("[data-source=m152]").hidden,"filter downloads");
 body.querySelector('[data-source=m123] [aria-label^="تحميل حسب السورة"]').click();
 const chapters=body.querySelectorAll(".audio-chapters button");
 check(chapters.length===114 && chapters[0].disabled,"already downloaded chapter");
 chapters[1].click();
 audioStatus.pending=["2"];refreshContent();chapters[1].click();
 closeOpenPanel();
 check(body.querySelector(".reciter-search").value==="العفاسي","preserve filter");
 body.querySelector("[data-source=m123] [data-on]").click();
 check(JSON.stringify(audioRequests)===JSON.stringify([["m123:2",true],["m123:2",false],["m123",true]]),"chapter request, cancel and download all");
 closeOpenPanel();
 body.querySelector(".settings-services button").click();
 check(body.textContent.includes("تخطيط المدينة القديم")&&!body.textContent.includes("دار المعرفة"),"word editions");
 const cards=[...body.querySelectorAll(".edition-card")];
 check(cards.length===7 && new Set(cards.map(c=>c.dataset.source)).size===7,"seven independent editions");
 const changes=[];
 const catalog=Object.fromEntries(cards.map(c=>[c.dataset.source,{enabled:false,count:0,total:604}]));
 Host.offlineStatus=()=>JSON.stringify(catalog);
 Host.offlineDownload=(id,on)=>{changes.push(id);catalog[id].enabled=on;};
 refreshContent();
 for(const card of cards){
   const image=card.querySelector("img");
   image.loading="eager";await image.decode();
   check(image.naturalHeight>300&&image.alt.includes("٥٩٧"),"printed preview "+card.dataset.source);
   check(card.querySelector(".edition-choose").hidden,"undownloaded edition available");
   card.querySelector("[data-on]").click();
   catalog[card.dataset.source].count=604;refreshContent();
   const selected=card.dataset.source===(state.printSource||state.edition);
   check(card.querySelector("[data-on]").hidden&&card.querySelector(".content-done").hidden!==selected&&card.querySelector(".edition-choose").hidden===selected,"done "+card.dataset.source);
 }
 check(changes.join()===cards.map(c=>c.dataset.source).join(),"separate download actions");
 const prior=state.edition;
 const pick=cards.find(c=>c.dataset.source===(prior==="color"?"mono":"color"));
 pick.querySelector(".edition-choose").click();
 check(body.querySelectorAll(".edition-card .content-done:not([hidden])").length===1 && !pick.querySelector(".content-done").hidden && pick.querySelector(".edition-choose").hidden,"selected edition only");
 cards.find(c=>c.dataset.source===prior).querySelector(".edition-choose").click();
 for(const id of ["warsh-kfqc","qalon-kfqc"]){
   const option=cards.find(c=>c.dataset.source===id);
   option.querySelector(".edition-choose").click();
   check(state.printSource===id && !option.querySelector(".content-done").hidden &&
     body.querySelectorAll(".edition-card .content-done:not([hidden])").length===1,"optional edition selected "+id);
 }
 cards.find(c=>c.dataset.source===prior).querySelector(".edition-choose").click();
 check(!state.printSource && state.edition===prior,"return to word edition");
 panel.scrollTop=panel.scrollHeight;
 const prevOffset=panel.scrollTop;
 cards.at(-1).querySelector(".edition-thumb").click();
 check(body.querySelector(".edition-full")?.alt.includes("٥٩٧"),"open edition preview");
 closeOpenPanel();
 check(body.querySelectorAll(".edition-card").length===7 && Math.abs(panel.scrollTop-prevOffset)<2,"restore edition gallery");

 delete Host.offlineStatus;delete Host.offlineDownload;
 const oldZoom=state.zoomed,originalEdition=state.edition;
 check(normalize({page:597,printSource:"hafs-old"}).edition==="mono" && !normalize({printSource:"tajweed-old"}).printSource,"retire paper reader");
 for(const id of ["classic","classic-color"]){
   state.page=597;state.selection="96:1";chooseEdition(id);closeScreen();
   await render();
   const svg=reader.querySelector("svg");
   check(svg?.dataset.classic==="1"&&!svg.querySelector("image")&&get("mic").offsetWidth,"real word edition "+id);
   check(pageFor("5:77")===121 && pageFor("5:77","color")===120,"edition-specific pages");
   const original=svg.getAttribute("viewBox");
   for(let i=0;i<2;i++)reader.dispatchEvent(new MouseEvent("click",{clientX:102,clientY:80}));
   check(state.zoomed!==oldZoom&&svg.getAttribute("viewBox")!==original,"double tap "+id);
   get("mic").click();
   check(listener==="active","optional recording "+id);
   const word={surah:96,ayah:1,word:1};
   engineEvent(JSON.stringify({type:"position",state:"locked",observed:[{word,per:0}]}));
   check(reader.querySelector('[data-token="96:1:1"].reciting'),"tracking "+id);
   get("endRecitation").click();
   check(listener==="idle","optional stop "+id);
   commit({zoomed:oldZoom});
 }
 chooseEdition(originalEdition);
 showSettings();
 check(!refreshContent,"leave cancels download watcher");
 body.querySelectorAll(".settings-services button")[4].click();
 check(body.querySelector("progress"),"direct updates");
 const mode=body.querySelector(".mode-switch");
 mode.firstChild.click();check(!body.querySelector(".feedback-option").offsetHeight,"hide alerts");
 mode.lastChild.click();check(body.querySelector(".feedback-option").offsetHeight,"manual alerts");
 showBackups();check(get("lastBackup") && !body.textContent.includes("الجهاز") && body.querySelector(".mode-switch"),"Drive only");
 const download=(info)=>{
   Host.downloadState=()=>JSON.stringify(info);
   showUpdates();
   const bar=body.querySelector("progress");
   const visible=word=>[...body.querySelectorAll("button")].some(b=>b.textContent.includes(word)&&b.offsetWidth);
   check((bar.offsetHeight>0)===(info.percent>=0),"progress visibility");
   if(info.percent>=0)check(bar.value===info.percent && body.querySelector(".row:not([hidden]) > .primary").disabled,"busy");
   check(body.querySelector(".download-action").dataset.ready===String(!!info.ready),"update action");
   check(!!visible("تفعيل إشعارات")===(info.visible===false),"permission fallback");
   check(body.scrollWidth<=body.clientWidth+1,"update panel overflow");
 };
 download({percent:-1,visible:false});
 download({percent:0,visible:true});
 download({percent:57,amount:"١٨٤ من ٣٢٣ م.ب.",visible:false});
 download({percent:100,visible:true});
 download({percent:43,visible:true,retrying:"محاولة جديدة"});
 check(body.textContent.includes("محاولة جديدة"),"retry status");
 download({percent:-1,failed:true,visible:true,reason:"مساحة غير كافية"});
 check(body.textContent.includes("مساحة غير كافية"),"failure details");
 download({percent:-1,ready:"v0.3.1",visible:true});
 check(body.querySelector(".primary").textContent==="تحديث","single label");
 body.querySelector(".primary").click();
 check(window.serviceArgs[0]==="check","ready still checks latest");
 showMenu();
 });
 if(process.argv.includes("--touch")){
   await page.reload();
   await page.setViewportSize({width:412,height:915});
   await page.waitForSelector("[data-token]",{state:"attached"});
   const holdAtGap=async (edition,hide,number)=> {
      await page.evaluate(async ([edition,hide,number])=>{
        Host.verseAction=(act,raw)=>window.copied=JSON.parse(raw).text;verseUI.dismiss();state.zoomed=true;state.page=number;state.hide=hide;state.edition=edition;await render();
      },[edition,hide,number]);
      const [x,y,key,rows]=await page.evaluate(()=>{
        if(reader.dataset.mode==="print"){
          const el=reader.querySelector('path.ayahPolygon'); const p=el.getBoundingClientRect();
          return [p.x+p.width/2,p.y+12,el.dataset.wordVerse,0]
        }
        for(const [key,els] of svgGroups){
          for(let i=1;i<els.length;i++){
            const a=els[i-1],b=els[i];
            if(a.dataset.baseline!==b.dataset.baseline)continue;
            const r=a.getBoundingClientRect(),l=b.getBoundingClientRect();
            if(r.left-l.right<1)continue;
            return [(r.left+l.right)/2,(l.y+l.height/2+r.y+r.height/2)/2,key,new Set(els.map(g=>g.dataset.baseline)).size]
          }
        }
        throw Error("gap");
      });
      await finger("touchStart",x,y);await finger("touchMove",x+8,y+4);
      await page.waitForTimeout(560);await finger("touchEnd");await page.waitForTimeout(70);

      assert.equal(await page.locator(".verse-wheel button").count(),9);
      if(rows)assert.equal(await page.locator(".selection-bands rect").count(),rows);
      else assert.equal(await page.locator('path.verse-selected').count(),1);
      await page.locator('.verse-wheel [aria-label="نسخ النص"]').tap();
      await page.evaluate(key=>{if(!window.copied.includes(verseLabel(key)))throw Error("wrong verse "+key)},key);
   };
   for(const n of [604,289,5,2])for(const [ed,hide] of [["color",false],["mono",true],["print",false]])await holdAtGap(ed,hide,n);
 }
 if(process.argv.includes("--all-pages")){
   await page.reload();
   await page.waitForSelector("[data-token]",{state:"attached"});
   const result=await page.evaluate(async()=>{
 const marks={color:[],print:[]};
 const measured={color:0,print:0};
 const tight=[],sizes=new Map(),problems=[],print=[],bad=[];
 state.zoomed=true; state.spacing=true;
 for(let p=1;p<=604;p++){
  state.page=p;
  for (const ed of ["color","print"]) {
   state.edition=ed;await render();
   const svg=reader.querySelector('svg');
   if(!svg || svg.dataset.page!==String(p)){problems.push([p,ed]);continue}
   const bounds=svg.viewBox.baseVal;
   const stars=[...svg.querySelectorAll('path[data-rub]:not([data-rub="gold"]):not([data-rub="juz"])')];
   for(const sign of stars){
     marks[ed].push(sign.dataset.rub);
     const box=sign.getBoundingClientRect();
     if(!box.width || box.width>16 || !box.height || box.height>16 || getComputedStyle(sign).fill==="rgb(0, 0, 0)")problems.push([p,ed,"sign",box.width,box.height]);
   }
   const inverse=svg.getScreenCTM().inverse();
   for(const mark of svg.querySelectorAll(".medallion,.ayah-mark")){
     const width=mark.getBBox().width*Math.abs(inverse.multiply(mark.getScreenCTM()).a);
     const frame=ed==="print" && p<=2 ? .8 : 1;
     if(Math.abs(width/frame-19.2)>.025)throw Error("marker width "+[p,ed,width]);
     measured[ed]++;
   }
   if(ed==="print"){
     const g=svg.querySelector("#content");
     if(!g){problems.push([p,ed]);continue}
     const box=g.getBBox(), m=svg.getScreenCTM().inverse().multiply(g.getScreenCTM());
     const left=box.x*m.a+m.e,right=left+box.width*m.a;
     if(left<bounds.x||right>bounds.x+bounds.width)print.push([p,left,right]);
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
 for(const [edition,all] of Object.entries(marks)){
   if(measured[edition]!==6236)throw Error("marker total "+edition+" "+measured[edition]);
   for(const [name,expected] of Object.entries({crowned:30,hizb:30,quarter:60,half:60,three:60})){
     const count=all.filter(k=>k===name).length;
     if(count!==expected)problems.push([edition,name,count]);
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
