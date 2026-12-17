// Run in a fresh reader-smoke.cjs fixture with its mock storage.
module.exports=async function reviewGoals(page){
 const viewport=page.viewportSize();
 try{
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
     check(fits(),"menu");tap("⋯");tap("التفاصيل");check(fits(),"details");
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
     showMenu();tap("⋯");tap("تعديل");
     for(const x of body.querySelectorAll(".goal-bounds>div select"))x.value="114";
     const prompt=window.confirm;
     try {window.confirm=()=>true;tap("حفظ");} finally {window.confirm=prompt;}
     check(!state.activity.plans[0].done.length,"different verses on same page");
     closeScreen()
    });
  }
 }finally{
   await page.evaluate(()=>document.documentElement.style.removeProperty("font-size"));
   if(viewport)await page.setViewportSize(viewport);
 }
};
