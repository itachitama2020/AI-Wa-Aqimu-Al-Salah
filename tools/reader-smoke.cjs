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
  if(!/^(index\.html|(words|activity|reader|hizb|review|headings|goals)\.(css|js)|quran\.js|(plex|digits)\.woff2|pages\/(hafs|tajweed)\/\d{3}\.svg)$/.test(relative)) throw Error('unknown path');
  const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.svg':'image/svg+xml'};
  res.setHeader('Content-Type',mime[extname(relative)]); res.end(await readFile(resolve(root,relative)));
 } catch {res.statusCode=404;res.end();}
});
(async ()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
 const page=await browser.newPage({viewport:{width:320,height:700}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(/content.security.policy/i.test(m.text()))errors.push(m.text())}); await page.addInitScript(()=>window.Host={initial:()=>"{}",save:x=>{window.latest=JSON.parse(x);return true},start:(...args)=>{window.args=args;listenState("active")},finishListening:()=>listenState("idle"),keepAwake:on=>{window.awake=on}})
 await page.goto("http://127.0.0.1:"+server.address().port+"/index.html")
 await page.waitForSelector("[data-token]",{state:"attached",timeout:9000});
 await page.evaluate(async()=>{
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const wait=async()=>{for(let i=0;i<100;i++){if(reader.querySelector('[data-word-verse="112:1"]'))return;await new Promise(r=>setTimeout(r,30));}throw Error("page load")};
 const emit=e=>engineEvent(JSON.stringify(e));
 const ref=(s,a,n)=>({surah:s,ayah:a,word:n});
 const pos=(s,a,n,other={})=>emit({type:"position",state:"locked",observed:[{word:ref(s,a,n),confidence:.47}],...other});
 get('awake').click();check(awake,'screen on');showMenu();check(!awake,'menu off');panel.close();refreshLabels();
 get('pronounce').click();get('hide').click();get("mic").click();
 check(args[4] && args[3],"free voice");
 pos(112,1,2,{state:'ambiguous'});check(state.page===1,"ambiguity");
 pos(112,1,2);await wait();check(state.page===604,"locate");
 const visible=()=>[...reader.querySelectorAll('[data-token]:not(.word-hidden)')].map(n=>n.dataset.token);
 check(visible().join()==="112:1:2","prior words "+visible());
 pos(112,1,4);check(visible().length===1,"gap");
 pos(112,1,3);pos(112,1,4);check(visible().length===3,"correct");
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
 check(reader.getBoundingClientRect().bottom<=get("status").getBoundingClientRect().top+1,"message overlap");
 check(document.querySelectorAll('footer button').length===5,"five buttons");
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
 console.log("passed",errors);assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close()})
