"use strict";
// Run in the same Playwright fixture as goals-review-test.cjs.
module.exports=page=>page.evaluate(()=>{
  const check=(value,label)=>{if(!value)throw Error("Daily portion: "+label)};
  const tap=text=>[...body.querySelectorAll("button")].find(b=>b.textContent===text).click();
  const open=()=>body.querySelector(".goal-open[aria-current=true]").click();
  state.activity={plans:[],active:"",history:[],totals:{}};
  showMenu();tap("＋ إضافة خطة");tap("＋ بدء هدف مخصص");
  const scope=body.querySelector(".goal-bounds select");
  scope.value="s";scope.onchange();
  const [a,b]=body.querySelectorAll(".goal-bounds>div select");
  a.value="114";b.value="112";
  const amount=[...body.querySelectorAll("select")].find(x=>x.value==="fixed");
  amount.value="s";amount.onchange();tap("حفظ");
  check(state.activity.plans[0]?.unit==="s","chapter option");
  for(const [i,surah] of [114,113,112].entries()){
    open();
    check(state.selection===surah+":1","reverse chapter "+surah);
    get("mic").click();
    for(const key of pageMap()[604].filter(k=>k.startsWith(surah+":"))){
      const ayah=Number(key.split(":")[1]);
      for(let word=1;word<=wordCount(key);word++){
        engineEvent(JSON.stringify({type:"position",state:"locked",observed:[{word:{surah,ayah,word},per:0}]}));
      }
    }
    get("endRecitation").click();
    const p=state.activity.plans[0];
    check(p.partialUnits?.split(",").length===i+1,"persist chapter completion");
    check(i<2?!p.done.length:p.done.join()==="604","never overcredit shared page");
    showMenu();
  }
  for(const unit of ["j","h","s"]){
    const id="unit"+unit;
    const p={id,kind:"تلاوة",name:"اختبار",ranges:"p1-604",unit,from:1,to:604,daily:1,done:[],days:127,archived:false};
    state.activity={active:id,plans:[p],history:[],totals:{}};
    const second=unit==="s"?"2:1":(unit==="h"?hizbStarts:Quran.juz)[1];
    const last=pageFor(allKeys[ordinals.get(second)-1]);
    const pages=Array.from({length:last-1},(_,i)=>i+1);
    if(pages.length)logVoice(pages,pages,true);
    check(!state.activity.plans[0].partialUnits,"premature "+unit);
    // The second hizb starts on the same physical page as the first ends.
    // Recite precisely through the boundary rather than crediting that page.
    if(pageFor(second)===last){
      get("mic").click();
      for(const key of pageMap()[last]){
        if(key===second)break;
        const [surah,ayah]=key.split(":").map(Number);
        for(let word=1;word<=wordCount(key);word++){
          engineEvent(JSON.stringify({type:"position",state:"locked",observed:[{word:{surah,ayah,word},per:0}]}));
        }
      }
      get("endRecitation").click();
      check(!state.activity.plans[0].done.includes(last),"page crossing "+unit);
    }else logVoice([last],[last],true);
    check(state.activity.plans[0].partialUnits?.split(",").length===1,"missing "+unit);
    showMenu();open();check(state.selection===second,"next "+unit);
  }
  closeScreen();
  const strict={id:"strict-verse",kind:"قراءة",name:"محاكاة",ranges:"s112-114",unit:"s",from:604,to:604,daily:1,done:[],days:127,strict:true};
  state.activity={active:strict.id,plans:[strict],history:[],totals:{}};
  jump(604);get("mic").click();
  practiceWords.correct.add("112:1:1");
  practiceWords.correct.add("113:1:1");
  logVoice([604],[],false);
  const strictMask=state.activity.plans[0].readPages[604];
  check(atob(strictMask)==="\x01","out-of-order unit leaked into mask");
  const reloaded={...state.activity.plans[0],id:"after-restart"};
  get("endRecitation").click();
  state.activity={active:reloaded.id,plans:[reloaded],history:[],totals:{}};
  showMenu();open();
  check(state.selection==="112:2","restart at first verse with no accepted words");
  get("mic").click();
  logVoice([604],[604],false);
  check(!state.activity.plans[0].done.length && state.activity.plans[0].partialUnits?.split(",").length===1,"whole-page input must respect strict units");
  get("endRecitation").click();
  closeScreen();
});
