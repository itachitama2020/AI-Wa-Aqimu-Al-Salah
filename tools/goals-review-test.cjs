// Run in a fresh reader-smoke.cjs fixture with its mock storage.
module.exports=async function reviewGoals(page){
 const viewport=page.viewportSize();
 try{
  await page.evaluate(()=>{
    const date=offset=>{
      const d=new Date();d.setDate(d.getDate()+offset);
      return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
    };
    const show=(policy,until=1)=>{
      const p={name:"الورد",id:"test",kind:"قراءة",from:1,to:8,ranges:"p1-8",days:127,daily:2,
        startDay:date(-2),until:date(until),done:[1],policy};
      state.activity={plans:[p],active:p.id,history:[],totals:{}};
      showMenu();
      const card=body.querySelector(".goal-open");
      return [arabic(+card.dataset.next),card.querySelector("progress").max];
    };
    for(const [policy,next,target] of [[undefined,"٢",2],["hold","٢",2],["calendar","٥",2],["collect","٢",6],["spread","٢",4]]){
      const [n,t]=show(policy);
      if(n!==next || t!==target)throw Error("policy "+policy+" expected "+next+"/"+target+" got "+n+"/"+t);
    }
    if(show("spread",-1)[1]!==7)throw Error("overdue redistribution");
    body.querySelector(".action-edit").click();
    const select=[...body.querySelectorAll("select")].find(el=>el.value==="spread");
    if(!select||select.options.length!==4)throw Error("missing policy picker");
    select.value="collect";select.onchange();
    const until=body.querySelector('input[type=date]');until.value=date(2);until.onchange();
    [...body.querySelectorAll("button")].find(x=>x.textContent==="حفظ").click();
    const saved=state.activity.plans[0];
    if(saved.policy!=="collect" || saved.done.join()!=="1")throw Error("edit lost policy or progress");
  });
  for(const width of [320,412,720]){
    await page.setViewportSize({width,height:740});
    await page.evaluate(()=>{
    state.activity={plans:[],active:"",history:[],totals:{}};
     document.documentElement.style.fontSize="20px";
     const check=(ok,t)=>{if(!ok)throw Error(t+" at "+innerWidth+" "+body.innerText.slice(0,300))};
     const tap=t=>[...body.querySelectorAll('button')].find(x=>x.textContent===t).click();
     const fits=()=>body.scrollWidth<=body.clientWidth+1;
     showMenu();tap("＋ إضافة خطة");check(fits(),"new goal");
     body.querySelector(".goal-suggestions button").click();check(fits(),"editor");
     tap("حفظ");const p=state.activity.plans[0];check(p.days===32 && p.repeat,"preset");
     check(fits(),"menu");
     check(!body.querySelector(".goal-ayah") && !body.textContent.includes("آية اليوم"),"no daily verse");
     check(!body.textContent.includes("اختبار الحفظ") && body.querySelector(".goal-add"),"add plan without duplicate exam");
     tap("الحفظ");check(get("panelTitle").textContent==="تقدّم الحفظ","memory tab shows progress");
     showMenu();tap("عرض الكل");check(!body.querySelector(".goal-ayah"),"goals only");
     body.querySelector(".goal-view").click();check(fits(),"details");
     const hero=body.querySelector(".goal-overview");
     check([...getComputedStyle(hero).backgroundColor.matchAll(/\d+/g)].slice(0,3).every(n=>Number(n[0])<130),"goal contrast");
     tap("إضافة قراءة خارج التطبيق");tap("حفظ القراءة");
     check(state.activity.plans[0].done.length===1,"manual");
     showMenu();tap("＋ إضافة خطة");body.querySelectorAll(".goal-suggestions button")[1].click();tap("حفظ");
     const m=state.activity.plans[0];check(m.memory,"memory plan");
     logVoice([m.from],[m.from],false);
     check(!state.activity.plans[0].done.length,"visible shouldn't count");
     logVoice([m.from],[m.from],true);
     check(state.activity.plans[0].done.length===1,"hidden should count");
     showMenu();body.querySelector(".goal-open").click();
     check(state.page===m.from+1 && state.hide,"open next");
     showMenu();tap("＋ إضافة خطة");tap("＋ بدء هدف مخصص");
     const unit=body.querySelector(".goal-bounds select");unit.value="s";unit.onchange();
     const [a,b]=body.querySelectorAll(".goal-bounds>div select");
     a.value="114";b.value="78";
     tap("＋ نطاق آخر");tap("حفظ");
     check(state.activity.plans[0].ranges==="s114-78,s1-1","reverse+range");
     body.querySelector(".goal-open").click();check(state.selection==="114:1","reverse start");
     closeScreen();
     showMenu();tap("＋ إضافة خطة");tap("＋ بدء هدف مخصص");
     const other=body.querySelector(".goal-bounds select");other.value="s";other.onchange();
     for(const x of body.querySelectorAll(".goal-bounds>div select"))x.value="112";
     tap("حفظ");
     logVoice([604],[604],true);
     check(state.activity.plans[0].done[0]===604,"shared page");
     showMenu();tap("عرض الكل");body.querySelector('[aria-label="تعديل '+state.activity.plans[0].name+'"]').click();
     for(const x of body.querySelectorAll(".goal-bounds>div select"))x.value="114";
     const prompt=window.confirm;
     try {window.confirm=()=>true;tap("حفظ");} finally {window.confirm=prompt;}
     check(!state.activity.plans[0].done.length,"different verses on same page");
     showMenu();tap("＋ إضافة خطة");
     [...body.querySelectorAll(".goal-suggestions button")].find(b=>b.textContent.includes("النبوي")).click();
     tap("حفظ");check(state.activity.plans[0].manzil,"prophetic weekly goal");
     for(const [i,surah] of [1,5,10,17,26,37,50,1].entries()){
       const date=new Date();date.setDate(date.getDate()-i);
       state.activity.plans[0].startDay=[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
       showMenu();body.querySelector(".goal-manzil .goal-open").click();
       check(state.selection===surah+":1","weekly boundaries "+i);
     }
     closeScreen()
    });
  }
  await page.evaluate(()=>{
    const check=(ok,label)=>{if(!ok)throw Error("reading credit: "+label);};
    const goal={id:"read1",kind:"قراءة",name:"قراءة",from:1,to:4,ranges:"p1-4",daily:2,days:127,done:[]};
    const other={...goal,id:"other",from:5,to:7,ranges:"p5-7"};
    state.activity={active:"other",plans:[goal,other],history:[],totals:{}};
    closeScreen();
    function recite(lo,hi){
      start("1:"+lo);
      for(let ayah=lo;ayah<=hi;ayah++)for(let word=1;word<=wordCount("1:"+ayah);word++){
        engineEvent(JSON.stringify({type:"position",state:"locked",observed:[{word:{surah:1,ayah,word},per:0}]}));
      }
    }
    recite(1,3);
    showMenu();refreshTodayCard();
    check(body.querySelector(".goal-detail").textContent.includes("آيات مقروءة"),"live partial");
    const meter=body.querySelector(".goal-open progress");
    check(Math.abs(meter.value-3/7)<0.001 && meter.parentElement.getAttribute("aria-label").includes("آيات مقروءة"),"fraction and accessible label");
    check(!state.activity.history.length && !goal.done.length,"preview wrote history");
    closeScreen();get("endRecitation").click();
    check(!state.activity.plans[0].done.length && state.activity.history[0].partial,"partial no premature page");
    recite(4,7);
    showMenu();refreshTodayCard();
    check(body.querySelector(".goal-open progress").value===1 && !state.activity.plans[0].done.length,"live split");
    closeScreen();get("endRecitation").click();
    check(state.activity.plans[0].done.join()==="1" && !state.activity.plans[1].done.length,"split reading");
    check(state.activity.history.length===2 && state.activity.history.every(e=>e.plan===goal.id),"each session once");
    const strict={...goal,id:"pieces",strict:true};
    state.activity={active:strict.id,plans:[strict],history:[],totals:{}};
    const meterNow=()=>body.querySelector(".goal-open progress");
    const say=word=>{
      start("2:1");
      engineEvent(JSON.stringify({type:"position",state:"locked",observed:[{word:{surah:2,ayah:1,word},per:0}]}));
      get("endRecitation").click();
      showMenu();
      const value=meterNow().value;
      check(meterNow().classList.contains("has-reading") && meterNow().offsetHeight>=8,"visible outside");
      closeScreen();
      return value;
    };
    const first=say(1);
    check(first>0 && first<1 && !state.activity.plans[0].done.length,"one out-of-order word");
    state.activity=JSON.parse(JSON.stringify(state.activity));
    check(say(1)===first,"repeated word double counted");
    showPlans();
    check(body.querySelector(".goal-range-track").value===first,"external range");
    showMenu();body.querySelector(".action-details").click();[...body.querySelectorAll("button")].find(x=>x.textContent==="إضافة قراءة خارج التطبيق").click();
    const fields=[...body.querySelectorAll("input[inputmode=numeric]")];
    fields[0].value=fields[1].value="3";
    [...body.querySelectorAll("button")].find(x=>x.textContent==="حفظ القراءة").click();
    showMenu();check(Math.abs(meterNow().value-1-first)<1e-6 && !state.activity.plans[0].done.length,"manual strict out of order");
    const prior=meterNow().value;
    body.querySelector(".action-details").click();[...body.querySelectorAll("button")].find(x=>x.textContent==="إضافة قراءة خارج التطبيق").click();
    const pick=body.querySelector(".manual-verses select");
    pick.value="1:4";pick.onchange();
    [...body.querySelectorAll("button")].find(x=>x.textContent==="حفظ القراءة").click();
    showMenu();check(meterNow().value>prior && meterNow().value<prior+1 && !state.activity.plans[0].done.length,"single external verse");
    closeScreen();
    state.activity={active:"",plans:[goal,{...goal,id:"other2"}],history:[],totals:{}};
    logVoice([2],[2],false);
    check(state.activity.history[0].plan==="" && state.activity.plans.every(p=>!p.done.length),"ambiguous goal");
  });
  await page.setViewportSize({width:360,height:780});
  await page.evaluate(()=>{
    const goal={name:"الأول",id:"first",kind:"قراءة",daily:2,days:127,from:1,to:4,done:[],ranges:"p1-4"};
    state.activity={plans:[goal,{...goal,name:"الثاني",id:"second"}],active:goal.id,history:[],totals:{}};
    showMenu();
    const line=body.querySelector(".goal-line");
    const box=selector=>line.querySelector(selector).getBoundingClientRect();
    const edit=box(".action-details"),icon=box(".goal-name"),bar=box("progress"),card=box(".goal-open");
    if(edit.left<=icon.right || line.querySelector(".goal-chevron") ||
        bar.left-card.left<8 || card.right-bar.right<8 || card.bottom-bar.bottom<5)
      throw Error("goal control order or meter insets");
  });
  const cdp=await page.context().newCDPSession(page);
  try{
    const rows=page.locator(".goal-line .goal-open");
    await rows.first().scrollIntoViewIfNeeded();
    const first=await rows.first().boundingBox(),second=await rows.nth(1).boundingBox();
    const x=first.x+first.width/2;
    const point=(type,y)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:y?[{x,y}]:[]});
    await point("touchStart",first.y+first.height/2);
    await page.waitForTimeout(510);
    await point("touchMove",second.y+second.height/2);
    await point("touchEnd");
    await page.evaluate(()=>{
      if(panel.hidden || state.activity.active!=="first" || state.activity.plans[0].id!=="second" ||
        body.querySelector(".goal-line")?.dataset.plan!=="second")throw Error("hold reorder opened reader or lost order");
      showMenu();
      if(body.querySelector(".goal-line")?.dataset.plan!=="second" || latest.activity.plans[0].id!=="second")throw Error("saved order");
    });
    await point("touchStart",first.y+first.height/2);
    await page.waitForTimeout(510);
    await point("touchMove",second.y+second.height/2);
    await point("touchCancel");
    await page.evaluate(()=>{
      if(state.activity.plans[0].id!=="second" || body.querySelector(".goal-lifted,.goal-drop"))throw Error("cancel reorder");
    });
    await rows.first().press("ArrowLeft");
    await page.locator(".action-edit").first().tap();
    await page.evaluate(()=>{
      if(get("panelTitle").textContent!=="تعديل الخطة" || body.querySelector("input").value!=="الثاني")throw Error("direct edit");
      closeScreen();
    });
  }finally{await cdp.detach();}
  await require('./goal-unit-test.cjs')(page);
  await page.evaluate(async()=>{
    const check=(ok,label)=>{if(!ok)throw Error("advanced goal: "+label);};
    const plan={id:"strict",kind:"تلاوة",name:"مثال",from:1,to:2,ranges:"p1-2",daily:1,days:127,done:[],strict:true,listen:true,noVoice:true};
    state.activity={active:plan.id,plans:[plan],history:[],totals:{}};
    const active=()=>state.activity.plans[0];
    logVoice([1],[1],true);
    check(!active().done.length,"disabled voice");
    pageMap()[2].forEach(creditListening);
    check(!active().done.length,"out of order");
    pageMap()[1].slice(1).forEach(creditListening);
    check(!active().done.length,"incomplete listening");
    creditListening(pageMap()[1][0]);
    check(active().done.join()==="1","listening complete");
    pageMap()[2].forEach(creditListening);
    check(active().done.join()==="1,2" && active().cycles?.length===1,"completed cycle");
    showPlans();body.querySelector(".goal-tools").click();
    const edit=body.querySelector('[aria-label="تعديل مثال"]');
    check(edit.offsetHeight>0,"reveal edit");edit.click();
    const preview=body.querySelectorAll("details.goal-options")[1];
    preview.open=true;
    await new Promise(r=>setTimeout(r,35));
    check(preview.querySelectorAll("p").length===2,"sessions preview");
    closeScreen();
    state.activity={active:plan.id,plans:[{...plan,noVoice:false,autoCycle:true}],history:[],totals:{}};
    logVoice([1,2],[1,2],true);
    check(!active().done.length && active().cycles?.length===1,"restart");
    const timed={...plan,noVoice:false,duration:7,startDay:"2025-01-01",until:"2025-01-07"};
    state.activity={active:plan.id,plans:[timed],history:[],totals:{}};
    logVoice([1],[1],true);
    check(active().done.length===1 && !active().cycles,"premature reset");
    logVoice([2],[2],true);
    const historySize=state.activity.history.length;
    showMenu();body.querySelector(".goal-open").click();
    check(panel.hidden && state.page===1 && !active().done.length && active().cycles?.length===1,"one tap new cycle");
    check(active().until>"2025-01-07" && state.activity.history.length===historySize,"retain history and renew end date");
    showPlans();body.querySelector(".goal-view").click();
    body.querySelector(".goal-auto-restart").click();
    check(active().autoCycle,"automatic switch");
    closeScreen();logVoice([1,2],[1,2],true);
    check(!active().done.length && active().cycles.length===2 && !active().readPages,"duration auto restart");
    state.activity={active:plan.id,plans:[{...plan,to:1,ranges:"p1-1",autoCycle:true}],history:[],totals:{}};
    pageMap()[1].forEach(creditListening);
    pageMap()[1].forEach(creditListening);
    check(active().cycles?.length===2 && !active().done.length,"same page listening twice");
  });
 }finally{
   await page.evaluate(()=>document.documentElement.style.removeProperty("font-size"));
   if(viewport)await page.setViewportSize(viewport);
 }
};
