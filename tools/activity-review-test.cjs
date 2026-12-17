"use strict";
module.exports=async function testActivityReview(page){
  await page.evaluate(()=>{
    const errors=[];
    const check=(ok,name)=>{if(!ok)errors.push(name);};
    const tap=label=>[...body.querySelectorAll("button")].find(el=>el.textContent===label).click();
    showBookmarks();tap("＋ قسم جديد");
    body.querySelector("input").value="تجربة";
    body.querySelector("select").value="2";tap("حفظ");
    check(state.lists["تجربة"].length===286,"section must include the whole surah");
    showHistory();
    const picked=body.querySelector("input[type=date]");
    check(!picked.offsetHeight,"hide date unless filtering by date");
    const period=body.querySelectorAll("select")[1];
    period.value="day";period.onchange();
    check(picked.offsetHeight>0,"show selected day");
    const plan=i=>({id:"p"+i,name:"خطة "+i,kind:"قراءة",from:1,to:604,daily:1,done:[],archived:false});
    state.activity={active:"p0",plans:Array.from({length:60},(_,i)=>plan(i)),history:[],totals:{}};
    showMenu();
    check(body.querySelectorAll(".goal-line").length<=24,"bounded plans");
    const more=body.querySelector(".today-card .goal-batch");
    if(more){
      more.click();
      check(body.querySelectorAll(".goal-line").length===48,"next plans batch");
    }
    const fits=()=>body.scrollWidth<=body.clientWidth+1;
    check(fits(),"menu width");
    showPlans();
    check(body.querySelectorAll("progress").length===24,"bounded full plans list");
    if(body.querySelector(".goal-batch")){
      tap("عرض المزيد");tap("عرض المزيد");
      check(body.querySelectorAll("progress").length===60 && body.lastElementChild.textContent==="سجل القراءة","all plans before history");
    }
    check(fits(),"plan list width");
    body.querySelector('[aria-label="تعديل خطة 0"]').click();
    check(!body.querySelectorAll("input")[1].offsetHeight,"hide custom plan kind");
    logVoice([1],[1]);
    tap("حفظ");
    check(state.activity.plans[0].done.includes(1),"preserve page completion while editing");
    showPlans();body.querySelector('[aria-label="تعديل خطة 0"]').click();
    const kind=body.querySelector("select");
    kind.value="";kind.onchange();check(body.querySelectorAll("input")[1].offsetHeight>0,"show custom kind");
    const now=new Date(),yesterday=new Date(now);
    yesterday.setDate(now.getDate()-1);
    const first=new Date(now).setHours(0,0,0,0);
    const sample={from:1,to:2,plan:"p0",kind:"قراءة",date:first,mode:"voice"};
    const totals={"2020-01|voice|قراءة|p0":11};
    state.activity={active:"p0",plans:[{...plan(0),done:[1,2,3]}],totals,history:[
      {...sample,date:now.getTime()},sample,{...sample,from:3,to:3,count:2},
      {...sample,date:yesterday.getTime()}, {...sample,partial:true},
      {...sample,mode:"browse"}, {...sample,plan:""}, {...sample,kind:"حفظ"}
    ]};
    cleanActivity();
    const history=state.activity.history;
    const summary=history.find(e=>e.count===2 && e.from===1);
    check(history.length===6 && summary?.to===3 && summary.date===now.getTime(),"merge only matching day and scope with latest time");
    check(JSON.stringify(state.activity.totals)===JSON.stringify(totals),"preserve permanent totals");
    cleanActivity();
    check(state.activity.history===history,"stable daily rollup");
    showHistory();
    const [source,dateFilter]=body.querySelectorAll("select");
    source.value="voice";dateFilter.value="day";dateFilter.onchange();
    check(body.querySelectorAll(".stack button").length===4 && body.textContent.includes("التكرار ٢"),"daily compact history and source filter");
    for(const page of [4,5,4,5])logVoice([page],[page]);
    check(state.activity.history.some(e=>e.from===1 && e.to===5 && e.count===2),"repeated adjacent ranges");
    check(Object.values(state.activity.totals).reduce((a,b)=>a+b,0)===15 && state.activity.plans[0].done.length===5,"exact new credits only");
    state.review={active:"g45",groups:Array.from({length:60},(_,i)=>({id:"g"+i,name:String(i),keys:["1:1"],kind:"review"}))};
    showReviewGroups();
    check(body.querySelectorAll(".exam-item").length===24,"bounded review groups");
    check(body.querySelector(".review-current strong").textContent==="45","active group shown");
    if(body.querySelector(".exam-list .exam-more")){
      tap("عرض المزيد");tap("عرض المزيد");
      check(body.querySelectorAll(".exam-item").length===60,"all review groups reachable");
    }
    check(fits(),"groups width");
    closeScreen();
    if(errors.length)throw Error(errors.join(", "));
  });
};
