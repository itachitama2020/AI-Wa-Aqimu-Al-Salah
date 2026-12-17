"use strict";

// Dates use the reader's local civil day, including across DST and leap years.
(() => {
  const modes = {listen:"استماع", voice: "تسميع صوتي", browse: "تصفح", manual: "قراءة مضافة"};
  const kinds = ["ختمة", "حفظ جديد", "مراجعة الحفظ القديم", "تلاوة", "قراءة"];
  const pad = n => String(n).padStart(2, "0");
  const day = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const since = (d, unit) => {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (unit === "week") start.setDate(start.getDate() - 6);
    if (unit === "month" || unit === "year") {
      const month = start.getMonth();
      start.setDate(1);
      start.setMonth(month - (unit === "month" ? 1 : 12));
      const last = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
      start.setDate(Math.min(d.getDate(), last));
    }
    return start.getTime();
  };
  const data = () => ({plans: [], active: "", history: [], totals: {}, ...state.activity});
  const store = activity => commit({activity});
  const range = x => x.from === x.to ? "ص " + arabic(x.from) : "ص " + arabic(x.from) + " إلى " + arabic(x.to);
  const valid = n => Number.isInteger(n) && n >= 1 && n <= 604;
  const numeric = field => Number(field.value.trim().replace(/[٠-٩۰-۹]/g, x => x.charCodeAt(0) & 15));
  const title = text => body.append(wrapped("h3", text));
  const info = text => body.append(wrapped("p", text));
  function wrapped(tag, text) {
    const node = element(tag,text);
    node.style.overflowWrap = "anywhere";
    return node;
  }
  function field(label, value, type = "text", options = []) {
    const wrapper = element("label", label);
    const el = element(type === "select" ? "select" : "input");
    if (type === "select") {
      for (const [id, text] of options) el.add(new Option(text, id));
    } else if (type === "digits") {
      el.inputMode = "numeric"; el.maxLength = 3;
      el.oninput = () => { el.value=el.value.replace(/[^0-9٠-٩۰-۹]/g,"").slice(0,3); };
    } else el.type = type;
    el.value = value;
    wrapper.append(el);
    body.append(wrapper);
    return el;
  }
  // Keep distinct local days, plans and completion states separate. Sweep range
  // boundaries so a 604-page reading needs two events, not 604 page records.
  function summarize(entries) {
    const groups=new Map(), summaries=[];
    for(const e of entries){
      // Splitting overlapping page ranges would duplicate the session duration.
      if(e.minutes){summaries.push(e);continue;}
      const key=JSON.stringify([day(new Date(e.date)),e.plan,e.mode,e.kind,!!e.partial]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(e);
    }
    for(const group of groups.values()){
      if(group.length===1){summaries.push(group[0]);continue;}
      const events=[];
      for(const e of group)events.push([e.from,1,e],[e.to+1,-1,e]);
      events.sort((a,b)=>a[0]-b[0]);
      const active=new Set();
      let start=events[0][0], last, count=0, latest=0;
      for(const [page,change,e] of events){
        if(page>start && count>0){
          if(last && last.to===start-1 && (last.count||1)===count){
            last.to=page-1;last.date=Math.max(last.date,latest);
          }else{
            last={...group[0],from:start,to:page-1,date:latest};
            if(count>1)last.count=count;else delete last.count;
            summaries.push(last);
          }
        }
        start=page;
        count+=change*(e.count||1);
        if(change>0){
          active.add(e);latest=Math.max(latest,e.date);
        }else{
          active.delete(e);
          if(latest===e.date){
            latest=0;
            for(const other of active)latest=Math.max(latest,other.date);
          }
        }
      }
    }
    return summaries;
  }
  const newest=(a,b)=>b.date-a.date;
  let cleanedDay;
  function cleanActivity(force=false) {
    if (!stateReadable || !state.activity?.history?.length)return;
    const today=day(new Date());
    if(!force && cleanedDay===today)return;
    const a = data(), cutoff = since(new Date(), "year");
    const history=summarize(a.history.filter(e=>e.date>=cutoff)).sort(newest);
    if((history.length!==a.history.length || history.some((e,i)=>{
      const old=a.history[i];
      return e!==old && ["date","from","to","count","partial","plan","kind","mode"].some(field=>old[field]!==e[field]);
    })) && !store({...a,history}))return;
    cleanedDay=today;
  }
  function record(entries, completed = null) {
    const a = data(), totals = {...a.totals};
    // Recording changes progress only. Keep inactive plans and reuse the
    // range index for the changed plan, without mutating committed progress.
    const touched=new Set(entries.map(e=>e.plan));
    const plans=a.plans.map(p=>{
      if(!touched.has(p.id))return p;
      const next={...p};
      const index=selectedPages.get(p);
      if(index)selectedPages.set(next,index);
      return next;
    });
    const added = [];
    for (const e of entries) {
      if (!valid(e.from) || !valid(e.to) || e.from > e.to) return false;
      const p = plans.find(x => x.id === e.plan && !x.archived);
      const kind = p?.kind || e.kind || (e.mode === "voice" ? "تلاوة" : "قراءة");
      const key = [day(new Date(e.date)).slice(0, 7), e.mode, kind, e.plan].join("|");
      totals[key] = (totals[key] || 0) + e.to - e.from + 1;
      const ordered=p?.strict && !p.repeat;
      const eligible=!ordered || e.partial || (()=>{
        const done=new Set(p.done),order=bounds(p).order;
        const pending=order.filter(n=>!done.has(n));
        const assigned=pending.filter(n=>n>=e.from && n<=e.to);
        return assigned.every((n,i)=>n===pending[i]);
      })();
      added.push(eligible?{...e,kind}:{...e,kind,partial:true});
      // A page visit is activity, but doesn't certify completion of a plan.
      if (p && eligible && !e.partial && (e.mode !== "browse" || p.browse)) {
        const done = new Set(p.done);
        const range=bounds(p,p.manzil?day(new Date(e.date)):"").map;
        for (let i = Math.max(e.from, p.from); i <= Math.min(e.to, p.to); i++) if((!completed || completed.includes(i)) && range.has(i)) done.add(i);
        p.done = [...done].sort((x,y) => x-y);
      }
    }
    const cutoff = since(new Date(), "year");
    // Each call records one day, including backdated manual additions.
    const stamp=new Date(added[0].date);
    const start=stamp.setHours(0,0,0,0), end=stamp.setDate(stamp.getDate()+1);
    const history=[];
    for(const e of a.history){
      if(e.date<cutoff)continue;
      if(e.date>=start && e.date<end)added.push(e);
      else history.push(e);
    }
    for(const summary of summarize(added))history.push(summary);
    history.sort(newest);
    // A unit may finish before the last page it shares with another unit.
    for(const p of plans)if(hasUnit(p) && entries.some(e=>e.plan===p.id && (e.mode!=="browse" || p.browse)))
      creditUnits(p,day(new Date(entries[0].date)));
    for(const p of plans){
      if(p.repeat || !p.done.length || !touched.has(p.id))continue;
      const previous=a.plans.find(q=>q.id===p.id);
      if(p.done.length===previous.done.length || p.done.length!==bounds(p).order.length)continue;
      p.cycles=[...(p.cycles||[]),day(new Date(entries[0].date))].slice(-10);
      if(p.autoCycle){
        p.done=[];delete p.partialUnits;sharedPages.delete(p.id);
      }
    }
    return store({...a, plans, totals, history});
  }
  function trackedPage(a,page) {
    return a.plans.find(p=>p.id===a.active && !p.archived && (!p.manzil || p.startDay<=day(new Date())) &&
      p.from<=page && p.to>=page && bounds(p).map.has(page))?.id || "";
  }
  function logBrowse(page) {
    return record([{mode:"browse", date:Date.now(), plan:trackedPage(data(),page), from:page, to:page}]);
  }
  // A finished audio callback credits the goal only after its whole
  // selected portion on this page has played. Repeats do not add pages.
  let audioPage;
  window.creditListening=key=>{
    const a=state.activity;
    if(!a?.active)return;
    const p=a.plans.find(x=>x.id===a.active);
    if(!p?.listen || p.archived || p.memory)return;
    const page=pageFor(key);
    if(!bounds(p).map.has(page))return;
    const mark=[p.id,p.ranges,page,day(new Date())].join("|");
    if(audioPage?.mark!==mark)audioPage={mark,left:new Set(selectedKeys(p,page))};
    if(audioPage.left.delete(key) && !audioPage.left.size)
      record([{mode:"listen",plan:p.id,from:page,to:page,date:Date.now()}]);
  };
  function logVoice(pages,completed,hidden=isHidden(),elapsedMs=0) {
    const sorted = [...new Set(pages)].filter(valid).sort((x,y) => x-y);
    const entries = [], date = Date.now(), a = data();
    const p=a.plans.find(x=>x.id===a.active && !x.archived);
    const credit=new Set(completed);
    // Do not retain later units as evidence when an earlier unit is missing.
    const allowed=p?.strict && hasUnit(p)?portion(p).numbers:null;
    for (const page of sorted) {
      const last = entries[entries.length-1];
      const plan = p?.noVoice || (p?.memory && !hidden) ? "" : trackedPage(a,page);
      if(plan && p.ranges && !credit.has(page) && listener!=="idle" && !window.exam?.capturing()){
        const keys=selectedKeys(p,page);
        const complete=key=>{
          const size=wordCount(key);
          for(let i=1;i<=size;i++)if(!practiceWords.correct.has(key+":"+i))return false;
          return size>0;
        };
        // Preserve completed chapters between separate recitations when they
        // share the same physical page. Only completed pages go to storage.
        if(hasUnit(p) || bounds(p).map.get(page).length>1){
          const seen=sharedProgress(p,true);
          for(const key of keys)if(complete(key) && (!allowed || allowed.includes(unitNumber(p.unit,key))))seen.add(key);
          const prior=hasUnit(p)?unitDates(p):null;
          if(keys.length && keys.every(key=>seen.has(key) || prior?.has(unitNumber(p.unit,key))))credit.add(page);
        }else if(keys.length && keys.every(complete))credit.add(page);
      }
      const partial=!credit.has(page);
      if (last && last.plan===plan && last.partial===partial && page === last.to+1) last.to++;
      else entries.push({mode:"voice", date, plan, from:page, to:page, partial});
    }
    // Attribute the measured session only once. A session spanning both
    // assigned and unassigned pages must not overcredit a timed goal.
    const minutes=Math.min(1440,Math.floor(elapsedMs/60000));
    if(minutes>0 && entries.length){
      const summary=entries.find(e=>!e.plan) || entries[0];
      summary.minutes=minutes;
    }
    return entries.length > 0 && record(entries,[...credit]);
  }
  function showBookmarks(back=showMenu) {
    const reopen=()=>showBookmarks(back);
    openPanel("العلامات المحفوظة", back);
    title("علامات القراءة");
    const keysHere=pageMap()[state.page];
    const key = keysHere.includes(state.selection)?state.selection:keysHere[0];
    if (!hasBookmark(key)) button("حفظ موضعي · " + verseLabel(key), () => {
      if (commit({marks:[...state.marks,key]})) { paint(); reopen(); }
    }, row(), "primary");
    if (!state.marks.length) info("اضغط على آية لحفظ موضعها أو إضافة ملاحظة.");
    pagedRows([...state.marks].reverse(),mark=>{
      const line = row();
      button(verseLabel(mark) + " · ص " + arabic(pageFor(mark)), () => selectVerse(mark), line, "entry");
      button("إزالة", () => {
        if (commit({marks:state.marks.filter(x => x !== mark)})) { paint(); reopen(); }
      }, line).setAttribute("aria-label", "إزالة علامة " + verseLabel(mark));
    });
    title("الأقسام");
    button("＋ قسم جديد", () => editCollection(null,reopen), row());
    pagedRows(Object.entries(state.lists),([name,keys])=>{
      const line = row();
      button(name + " · " + arabic(keys.length), () => showList(name,keys,reopen), line,"entry");
      button("تعديل", () => editCollection(name,reopen), line).setAttribute("aria-label","تعديل " + name);
    });
    title("الملاحظات");
    pagedRows(Object.keys(state.notes),id=>
      button(verseLabel(id) + " · " + state.notes[id], () => verseMenu(id, reopen), row(),"entry"));
    button("ملاحظة على " + verseLabel(key), () => verseMenu(key,reopen), row());
  }
  function editCollection(previous,back) {
    openPanel(previous ? "تعديل القسم" : "قسم جديد", back);
    const name = field("اسم القسم", previous || "");
    name.maxLength = 50;
    const surah = field("إضافة سورة إلى القسم", "", "select", [["","بدون إضافة"], ...Object.entries(Quran.chapters)]);
    info("لحفظ آية بعينها، اضغط عليها في المصحف ثم اختر إضافتها إلى قائمة.");
    button("حفظ", () => {
      const id = name.value.trim(), lists = {...state.lists};
      if (!id || (id !== previous && owns(lists,id))) return notice("اكتب اسمًا جديدًا لهذا القسم.");
      const keys = previous ? [...lists[previous]] : [];
      if (surah.value) {
        const existing = new Set(keys);
        for (const key of chapterKeys(surah.value)) if(!existing.has(key))keys.push(key);
      }
      if (previous) delete lists[previous];
      if (commit({lists:{...lists,[id]:keys}})) back();
    },row(),"primary");
  }
  // Daily credit counts distinct completed pages, not visits or partial audio.
  function completedToday(a) {
    const byPlan = new Map(), midnight = new Date();
    const browsable=new Set(a.plans.filter(p=>p.browse).map(p=>p.id));
    const start = midnight.setHours(0,0,0,0);
    const end = midnight.setDate(midnight.getDate()+1);
    for (const e of a.history) {
      if (!e.plan || (e.mode === "browse" && !browsable.has(e.plan)) || !(e.date>=start && e.date<end)) continue;
      if (!byPlan.has(e.plan)) byPlan.set(e.plan,{pages:new Set(),minutes:0});
      const progress=byPlan.get(e.plan);
      progress.minutes+=e.minutes||0;
      if(!e.partial)for(let n=e.from;n<=e.to;n++)progress.pages.add(n);
    }
    return byPlan;
  }
  // A goal's compact definition keeps verse boundaries for shared pages.
  // Actual progress and historical summaries remain one credit per page.
  const units={p:"صفحات",s:"سور",j:"أجزاء",h:"أحزاب"};
  const limits={p:604,s:114,j:30,h:60};
  const weekdays=["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
  const shortDays=["أحد","إثنين","ثلاثاء","أربعاء","خميس","جمعة","سبت"];
  const spanLabel=(u,n)=>u==="s"?Quran.chapters[n]:({p:"ص ",j:"الجزء ",h:"الحزب "})[u]+arabic(n);
  function decode(def){
    if(!def || def.length>512)return [];
    const spans=[];
    for(const segment of def.split(",")){
      const match=/^([psjh])(\d{1,3})-(\d{1,3})$/.exec(segment);
      if(!match)return [];
      const u=match[1],a=Number(match[2]),b=Number(match[3]);
      if(!a || !b || a>limits[u] || b>limits[u] || (a>b && u!=="s"))return [];
      spans.push({u,a,b});
    }
    return spans;
  }
  const caption=r=>spanLabel(r.u,r.a)+(r.a===r.b?"":" إلى "+spanLabel(r.u,r.b));
  // Local civil dates avoid skipping or repeating a portion after DST changes.
  const dayNumber=stamp=>Date.parse(stamp+"T00:00:00Z")/86400000;
  const manazil=[[1,4],[5,9],[10,16],[17,25],[26,36],[37,49],[50,114]];
  function manzilOn(p,stamp){
    const elapsed=dayNumber(stamp)-dayNumber(p.startDay);
    const [a,b]=manazil[elapsed>0?elapsed%7:0];
    return {u:"s",a,b};
  }
  const definitions=(p,stamp=day(new Date()))=>p.manzil?[manzilOn(p,stamp)]:decode(p.ranges);
  const describe=p=>definitions(p).map(caption).join("، ") || range(p);
  function firstKey(u,n){
    if(n>limits[u])return null;
    return u==="s"?n+":1":(u==="j"?Quran.juz:hizbStarts)[n-1];
  }
  function selection(spans){
    const pages=new Map();
    function add(first,last,lo,hi){
      for(let n=first;n<=last;n++){
        if(!pages.has(n))pages.set(n,[]);
        pages.get(n).push([lo,hi]);
      }
    }
    for(const {u,a,b} of spans){
      if(u==="p"){add(a,b,0,allKeys.length);continue;}
      function block(start,end){
        const first=firstKey(u,start),after=firstKey(u,end+1);
        const hi=after?ordinals.get(after):allKeys.length;
        add(pageFor(first),pageFor(allKeys[hi-1]),ordinals.get(first),hi);
      }
      if(a<=b)block(a,b);
      else for(let n=a;n>=b;n--)block(n,n);
    }
    return pages;
  }
  const selectedPages=new WeakMap();
  const sharedPages=new Map();
  function sharedProgress(p,create=false){
    const stamp=p.repeat?day(new Date()):"";
    const saved=sharedPages.get(p.id);
    if(saved && saved.ranges===p.ranges && saved.stamp===stamp && saved.memory===p.memory)return saved.seen;
    if(!create)return null;
    const seen=new Set();
    sharedPages.set(p.id,{ranges:p.ranges,stamp,memory:p.memory,seen});
    return seen;
  }
  function nextKey(p,page){
    const keys=selectedKeys(p,page),seen=sharedProgress(p);
    const prior=hasUnit(p)?unitDates(p):null;
    return keys.find(k=>!seen?.has(k) && !prior?.has(unitNumber(p.unit,k))) || keys[0] || pageMap()[page][0];
  }
  function bounds(p,stamp=p.manzil?day(new Date()):""){
    let entry=selectedPages.get(p);
    if(!entry || entry.pages!==pageMap() || entry.stamp!==stamp || entry.startDay!==p.startDay){
      const spans=definitions(p,stamp);
      const map=selection(spans.length?spans:[{u:"p",a:p.from,b:p.to}]);
      const order=[...map.keys()];
      entry={pages:pageMap(),map,order,stamp,startDay:p.startDay};
      selectedPages.set(p,entry);
    }
    return entry;
  }
  function selectedKeys(p,page){
    const intervals=bounds(p).map.get(page);
    if(!intervals)return [];
    const keys=new Set();
    for(const [lo,hi] of intervals){
      for(const key of pageMap()[page]){
        const index=ordinals.get(key);
        if(index>=lo && index<hi)keys.add(key);
      }
    }
    return [...keys];
  }
  const hasUnit=p=>["s","j","h"].includes(p.unit) && !p.repeat && !p.until && !p.anyAmount;
  const unitNames={s:"سورة",j:"جزء",h:"حزب",p:"صفحة"};
  function unitNumber(u,key){
    if(u==="s")return Number(key.split(":")[0]);
    let lo=1,hi=limits[u];
    const index=ordinals.get(key);
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2);
      if(ordinals.get(firstKey(u,mid))<=index)lo=mid;
      else hi=mid-1;
    }
    return lo;
  }
  // Page boundaries and chapter/juz/hizb boundaries rarely coincide.
  // Group only the selected verses, keeping the requested chapter order.
  function unitGroups(p){
    const entry=bounds(p);
    if(entry.groups)return entry.groups;
    const groups=new Map();
    for(const page of entry.order)for(const key of selectedKeys(p,page)){
      const number=unitNumber(p.unit,key);
      if(!groups.has(number))groups.set(number,new Map());
      const parts=groups.get(number);
      if(!parts.has(page))parts.set(page,[]);
      parts.get(page).push(key);
    }
    entry.groups=groups;
    return groups;
  }
  function unitDates(p){
    const map=new Map();
    if(p.partialUnits)for(const item of p.partialUnits.split(",")){
      const [n,date]=item.split(":");
      if(date)map.set(Number(n),date);
    }
    return map;
  }
  function creditUnits(p,stamp){
    const dates=unitDates(p),done=new Set(p.done),seen=sharedProgress(p);
    for(const [number,parts] of unitGroups(p)){
      if(dates.has(number))continue;
      let full=true;
      for(const [page,keys] of parts)if(!done.has(page) && !keys.every(k=>seen?.has(k))){full=false;break;}
      if(full)dates.set(number,stamp);
      else if(p.strict)break;
    }
    if(dates.size)p.partialUnits=[...dates].map(([n,date])=>n+":"+date).join(",");
  }
  function unitCount(p,pages,stamp){
    if(!hasUnit(p))return pages?.size || 0;
    let count=0;
    for(const [n,date] of unitDates(p))if(date===stamp && unitGroups(p).has(n))count++;
    return count;
  }
  function unitPortion(p,date){
    const groups=unitGroups(p),dates=unitDates(p),seen=sharedProgress(p),done=new Set(p.done);
    const count=unitCount(p,null,day(date)),due=onDay(p,date);
    const rest=[...groups.keys()].filter(n=>!dates.has(n));
    const target=Math.min(p.daily,rest.length+count),left=due?Math.max(0,target-count):0;
    const pending=new Set(),numbers=rest.slice(0,left);
    let next=null;
    for(const number of rest){
      const parts=groups.get(number);
      for(const page of [...parts.keys()].sort((a,b)=>a-b)){
        if(done.has(page) || parts.get(page).every(k=>seen?.has(k)))continue;
        if(next===null)next=page;
        if(numbers.includes(number))pending.add(page);
      }
      if(!left && next!==null || numbers[numbers.length-1]===number)break;
    }
    const size=bounds(p).order.length;
    return {count,target,next,remaining:size-done.size,due,size,pending:[...pending],numbers};
  }
  const onDay=(p,d)=>(!p.manzil || p.startDay<=day(d)) && (!p.days || !!(p.days&(1<<d.getDay())));
  const schedule=p=>p.days===0?"دون جدول":p.days===undefined || p.days===127?"كل يوم":
    weekdays.filter((_,i)=>p.days&(1<<i)).join("، ");
  function dueDays(p,date){
    const until=new Date(p.until+"T12:00:00");
    const days=Math.floor((Date.UTC(until.getFullYear(),until.getMonth(),until.getDate())-
      Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()))/86400000)+1;
    if(!(days>0))return 0;
    if(!p.days)return days;
    const count=weekdays.filter((_,i)=>p.days&(1<<i)).length;
    let result=Math.floor(days/7)*count;
    for(let i=0;i<days%7;i++)if(p.days&(1<<((date.getDay()+i)%7)))result++;
    return result;
  }
  function flexibleSize(p,available,date){
    const share=available/Math.max(1,dueDays(p,date));
    const round=p.rounding==="nearest"?Math.round:p.rounding==="down"?Math.floor:Math.ceil;
    return Math.min(available,Math.max(1,round(share)));
  }
  function portion(p,progress,date=new Date()){
    if(hasUnit(p))return unitPortion(p,date);
    const {order}=bounds(p);
    const today=progress?.pages || new Set(),done=new Set(p.repeat?p.done.filter(n=>today.has(n)):p.done);
    let count=0,next=null,remaining=0;
    for(const n of order){
      if(done.has(n) && today.has(n))count++;
      if(!done.has(n)){if(next===null)next=n;remaining++;}
    }
    if(p.dailyMinutes){
      const count=progress?.minutes||0,target=p.dailyMinutes,due=onDay(p,date);
      const pending=due && count<target && next!==null?[next]:[];
      return {count,target,next,remaining,due,size:order.length,pending};
    }
    const available=remaining+count;
    const request=p.repeat?order.length:p.anyAmount?1:p.until?flexibleSize(p,available,date):p.daily||1;
    const target=Math.min(request,available);
    const due=onDay(p,date),left=Math.max(0,target-count);
    const pending=[];
    if(due && left)for(const n of order){
      if(!done.has(n))pending.push(n);
      if(pending.length===left)break;
    }
    return {count,target,next,remaining,due,size:order.length,pending};
  }
  function dailyText(p,task){
    const {next,due,pending}=task;
    if(next===null)return p.repeat?"اكتمل وِرد اليوم":"أتممت هذا الهدف";
    if(!due)return "راحة اليوم · "+schedule(p);
    if(!pending.length)return "تم وِرد اليوم · متابعة اختيارية من ص "+arabic(next);
    const start=verseLabel(nextKey(p,next));
    if(p.dailyMinutes)return start+" · المتبقي اليوم "+arabic(task.target-task.count)+" دقيقة";
    if(hasUnit(p)){
      const ids=task.numbers;
      const label=ids.slice(0,3).map(n=>spanLabel(p.unit,n)).join("، ")+(ids.length>3?"…":"");
      return (p.unit==="s" && ids.length===1?"":label+" · ")+start+" · ص "+arabic(next);
    }
    if(p.anyAmount)return start+" · ص "+arabic(next)+" · أي مقدار";
    const pages=pending.length===1?"ص "+arabic(next):
      pending.every((n,i)=>n===next+i)?"ص "+arabic(next)+" إلى "+arabic(pending[pending.length-1]):
      "ص "+pending.slice(0,3).map(arabic).join("، ")+(pending.length>3?"…":"");
    const left=pending.length===1?"صفحة واحدة":pending.length===2?"صفحتان":
      arabic(pending.length)+(pending.length<=10?" صفحات":" صفحة");
    return start+" · "+pages+" · المتبقي اليوم "+left;
  }
  function continuePlan(id) {
    const a=data(),p=a.plans.find(x=>x.id===id && !x.archived);
    if(!p)return showMenu();
    if(listener!=="idle" || pausedSession)return notice("أنه جلسة التسميع الحالية قبل الانتقال إلى هدف آخر.");
    const page=portion(p,p.repeat?completedToday(a).get(p.id):null).next ?? bounds(p).order[0];
    const first=nextKey(p,page);
    // Never start the microphone without an explicit tap on the reader.
    if(commit({activity:{...a,active:id},...(p.memory?{hide:true}:{})})){
      jump(page,first);
      if(p.memory && state.edition==="print" && reader.dataset.mode==="print")render();
      else {refreshLabels();paint();}
    }
  }
  function archivePlan(p, back) {
    const a = data();
    if (!p.archived && !confirm("أرشفة «" + p.name + "»؟ يمكنك استعادتها من الأرشيف.")) return;
    const plans = a.plans.map(x=>x.id===p.id ? {...x,archived:!p.archived} : x);
    if (store({...a,plans,active:a.active===p.id ? "" : a.active})) back();
  }
  function deletePlan(p, back) {
    if (!confirm("حذف «" + p.name + "» مع إبقاء السجل والإحصائيات؟")) return;
    const a = data();
    if (store({...a,active:a.active===p.id ? "" : a.active,plans:a.plans.filter(x=>x.id!==p.id)})){
      sharedPages.delete(p.id);back();
    }
  }
  function planBatches(parent,plans,append){
    pagedRows(plans,append,parent,24,"goal-batch");
  }
  function goalSummary(p){
    if(p.manzil)return "ختمة أسبوعية · "+describe(p)+" · البداية "+p.startDay;
    const amount=p.dailyMinutes?arabic(p.dailyMinutes)+" دقيقة":p.repeat?"النطاق كاملًا":p.until?"ورد مرن حتى "+p.until:p.anyAmount?"أي مقدار":arabic(p.daily)+" "+unitNames[p.unit || "p"];
    return [p.kind,describe(p),amount,schedule(p)].join(" · ");
  }
  function details(id,back){
    const a=data(),p=a.plans.find(x=>x.id===id);
    if(!p)return back();
    const again=()=>details(id,back);
    openPanel(p.name,back,true);
    const today=completedToday(a).get(id);
    const task=portion(p,today);
    const hero=element("section");
    hero.className="goal-overview";
    hero.append(element("small",p.kind+" · "+schedule(p)),element("h3",describe(p)));
    hero.append(element("p",dailyText(p,task)));
    const meter=element("progress");
    meter.max=task.size;meter.value=task.size-task.remaining;meter.setAttribute("aria-label","إنجاز الهدف");
    hero.append(meter,element("small",arabic(meter.value)+" من "+arabic(meter.max)+" صفحة"));
    if(task.next===null && !p.repeat && !p.autoCycle){
      button("بدء ختمة جديدة",()=>{
        const start=new Date();
        const next={...p,done:[],startDay:day(start)};
        delete next.partialUnits;
        if(p.until){
          const duration=Math.max(0,dayNumber(p.until)-dayNumber(p.startDay||p.until));
          start.setDate(start.getDate()+duration);
          next.until=day(start);
        }
        if(store({...a,plans:a.plans.map(q=>q.id===id?next:q),active:id})){
          sharedPages.delete(id);audioPage=null;again();
        }
      },hero,"primary");
    }else button(task.next===null?"العودة للبداية":"بدء الجلسة",()=>continuePlan(id),hero,"primary");
    body.append(hero);
    if(!p.noManual)button("إضافة قراءة خارج التطبيق",()=>manual(id,again),row());
    if(task.pending.length && !p.dailyMinutes){
      title("الوِرد التالي");
      const keys=task.pending.flatMap(page=>selectedKeys(p,page)).filter(k=>!task.numbers || task.numbers.includes(unitNumber(p.unit,k)));
      if(keys.length){
        const box=element("div");box.className="goal-preview";
        const first=nextKey(p,task.next);
        for(const key of new Set([keys.includes(first)?first:keys[0],keys.at(-1)])){
          box.append(element("strong",verseLabel(key)));
          if(!p.memory && !isHidden())box.append(element("p",Quran.verses[key].split(/\s+/).slice(0,8).join(" ")+(wordCount(key)>8?"…":"")));
        }
        body.append(box);
      }
    }
    if(p.cycles?.length){title("مرات الإتمام الأخيرة");info([...p.cycles].reverse().join(" · "));}
    title("الأيام السبعة الأخيرة");
    const week=element("div"),summary=element("p");
    week.className="goal-week";summary.className="goal-summary";
    summary.setAttribute("aria-live","polite");
    body.append(week,summary);
    const history=new Map(),durations=new Map(),weekStart=since(new Date(),"week");
    for(const e of a.history){
      if(e.date<weekStart || e.plan!==id || (e.mode==="browse" && !p.browse))continue;
      const stamp=day(new Date(e.date));
      if(!history.has(stamp))history.set(stamp,new Set());
      const allowed=bounds(p,p.manzil?stamp:"").map;
      if(e.minutes)durations.set(stamp,(durations.get(stamp)||0)+e.minutes);
      if(e.partial)continue;
      for(let n=e.from;n<=e.to;n++)if(allowed.has(n))history.get(stamp).add(n);
    }
    for(let offset=6;offset>=0;offset--){
      const date=new Date();
      date.setDate(date.getDate()-offset);
      const stamp=day(date),pages=history.get(stamp) || new Set();
      const scheduled=p.days!==0 && onDay(p,date) && (p.startDay?p.startDay<=stamp:!offset) &&
        (p.repeat || task.remaining>0) && (!p.until || p.until>=stamp);
      const amount=p.manzil?bounds(p,stamp).order.length:p.repeat?task.size:p.anyAmount?1:p.until?flexibleSize(p,task.size,new Date((p.startDay||stamp)+"T12:00:00")):p.daily||1;
      const target=p.dailyMinutes || (!offset ? task.target || amount : amount);
      const count=p.dailyMinutes?durations.get(stamp)||0:unitCount(p,pages,stamp);
      const status=count>=target?"مكتمل":count || pages.size?"جزئي":!scheduled?"راحة":offset?"فاتك":"اليوم";
      const text=[weekdays[date.getDay()],stamp,status,arabic(count)+" "+(p.dailyMinutes?"دقيقة":hasUnit(p)?unitNames[p.unit]:"صفحة")].join(" · ");
      const item=button("",()=>{
        for(const cell of week.children)cell.setAttribute("aria-pressed",String(cell===item));
        const list=[...pages].sort((x,y)=>x-y);
        summary.textContent=text+(!p.dailyMinutes && durations.has(stamp)?" · "+arabic(durations.get(stamp))+" دقيقة":"")+
          (list.length?" · الصفحات "+list.map(arabic).join("، "):"");
      },week);
      item.setAttribute("aria-label",text);
      item.dataset.level=status==="مكتمل"?"complete":status==="جزئي"?"partial":status==="فاتك"?"miss":"empty";
      const track=element("span");
      track.style.setProperty("--ratio",Math.min(1,count/target)*100+"%");
      item.append(track,element("small",shortDays[date.getDay()]),element("bdi",arabic(date.getDate())));
      if(!offset)item.click();
    }
    title("تفاصيل الهدف");
    info(goalSummary(p));
    const included=[!p.noVoice && (p.memory?"تسميع مع إخفاء الآيات":"التسميع"),
      !p.noManual && (p.memory?"جلسة من الذاكرة":"جلسة خارج التطبيق"),
      !p.memory && p.browse && "التصفح",!p.memory && p.listen && "الاستماع"];
    info("الجلسات التي تُحتسب · "+included.filter(Boolean).join("، "));
    info(p.browse?"تُحتسب زيارة كل صفحة مرة واحدة.":"لإتمام الصفحة سمّع كل آيات الهدف فيها أو سجّل القراءة يدويًا. تُحتسب الصفحة المشتركة بين النطاقات مرة واحدة.");
    const actions=row();
    button("تعديل",()=>editPlan(p,again),actions);
    button("أرشفة",()=>archivePlan(p,back),actions);
    button("حذف",()=>deletePlan(p,back),actions);
  }
  function createGoal(back){
    openPanel("هدف جديد",back,true);
    const blank=button("＋ بدء هدف مخصص",()=>editPlan(null,back),row(),"primary");
    blank.classList.add("new-goal");
    title("أهداف مقترحة");
    const list=element("div");list.className="goal-suggestions";body.append(list);
    const suggestions=[
      {name:"الكهف كل جمعة",kind:"تلاوة",ranges:"s18-18",days:32,repeat:true},
      {name:"حفظ جزء عمّ",kind:"حفظ جديد",ranges:"j30-30",daily:1,memory:true},
      {name:"مراجعة البقرة",kind:"مراجعة الحفظ القديم",ranges:"s2-2",daily:4,memory:true},
      {name:"سورة الملك كل ليلة",kind:"تلاوة",ranges:"s67-67",repeat:true},
      {name:"ختمة في ثلاثين يومًا",kind:"ختمة",ranges:"p1-604",until:day(new Date(new Date().setDate(new Date().getDate()+29)))},
      {name:"مراجعة جزء عمّ يوميًا",kind:"مراجعة الحفظ القديم",ranges:"j30-30",repeat:true,memory:true},
      {name:"مراجعة جزء كل يوم",kind:"مراجعة الحفظ القديم",ranges:"j1-30",unit:"j",daily:1,memory:true},
      {name:"الوِرد النبوي",kind:"ختمة",ranges:"s1-114",repeat:true,manzil:true,startDay:day(new Date())}
    ];
    for(const option of suggestions){
      const p={days:127,daily:1,...option};
      const item=button("",()=>editPlan(null,back,p),list);
      item.append(element("strong",p.name),element("small",goalSummary(p)));
    }
    info("يمكنك تغيير أي اقتراح قبل الحفظ.");
  }
  function goalContents(open,symbol,title,subtitle){
    const icon=element("span",symbol),name=element("span",title);
    const detail=element("small",subtitle),chevron=element("span","‹");
    icon.className="goal-icon";name.className="goal-name";
    detail.className="goal-detail";chevron.className="goal-chevron";
    icon.setAttribute("aria-hidden","true");chevron.setAttribute("aria-hidden","true");
    open.append(icon,name,detail,chevron);
  }
  function dailyAyah(card){
    // Rotate once at local midnight, independent of reading history.
    const key=allKeys[dayNumber(day(new Date()))%allKeys.length];
    const line=element("div");line.className="goal-ayah";card.append(line);
    const open=button("",()=>{
      if(listener!=="idle" || pausedSession)return notice("أنه جلسة التسميع قبل الانتقال لآية اليوم.");
      selectVerse(key);
    },line,"goal-open");
    open.dataset.verse=key;
    goalContents(open,"✧","آية اليوم",verseLabel(key));
  }
  function goalLine(card,p,allToday) {
    const wrap=element("div"), line=element("div"), actions=element("div");
    line.className="goal-line"; actions.className="goal-actions";
    wrap.append(line,actions); card.append(wrap);
    const task=portion(p,allToday.get(p.id));
    const {count,target,next,due}=task;
    const total=next===null;
    const label=total ? (p.repeat?"تم اليوم":"تمت الخطة") : !due?"راحة":p.anyAmount?(count?"تم اليوم":"أي مقدار"):arabic(count)+" من "+arabic(target)+(p.dailyMinutes?" دقيقة":"");
    line.dataset.status=total || (due && count>=target)?"done":due?"active":"rest";
    const open=button("",()=>total && !p.repeat?details(p.id,showMenu):continuePlan(p.id),line,"goal-open");
    const summary=dailyText(p,task);
    open.setAttribute("aria-label",p.name+"، "+p.kind+"، "+label+"، "+summary+"، "+(total ? p.repeat?"العودة للبداية":"تفاصيل الإتمام" :
      "متابعة من صفحة "+arabic(next)));
    if (data().active===p.id) open.setAttribute("aria-current","true");
    if(p.manzil)line.classList.add("goal-manzil");
    const subtitle=total || !due?summary:p.manzil?describe(p):
      verseLabel(nextKey(p,next))+" · "+label;
    goalContents(open,p.manzil?"۞":total?"✓":arabic(next),p.name,subtitle);
    const meter=element("progress");
    meter.max=target || 1; meter.value=total ? meter.max : Math.min(count,target);
    meter.setAttribute("aria-hidden","true");
    open.append(meter);
    function expand(visible) {
      actions.hidden=!visible;
    }
    expand(false);
    button("التفاصيل",()=>details(p.id,showMenu),actions);
    button("تعديل",()=>editPlan(p,showMenu),actions);
    button("أرشفة",()=>archivePlan(p,showMenu),actions);
    button("حذف",()=>deletePlan(p,showMenu),actions);
    if(!p.noManual)button("إضافة قراءة",()=>manual(p.id,showMenu),actions);
    swipeActions(line,actions,expand);
  }
  function swipeActions(line,actions,expand){
    let start, suppressUntil=0;
    line.addEventListener("pointerdown",e=>{
      if (!e.isPrimary || e.button!==0) return;
      start={id:e.pointerId,x:e.clientX,y:e.clientY};
      suppressUntil=0;
    });
    line.addEventListener("pointercancel",()=>{ start=null; });
    line.addEventListener("pointermove",e=>{
      if (start?.id!==e.pointerId || Math.abs(e.clientX-start.x)<12) return;
      if (!line.hasPointerCapture(e.pointerId)) line.setPointerCapture(e.pointerId);
    });
    line.addEventListener("pointerup",e=>{
      if (start?.id!==e.pointerId) return;
      const dx=Math.abs(e.clientX-start.x),dy=Math.abs(e.clientY-start.y);
      start=null;
      if (dx<42 || dx<1.4*dy) return;
      suppressUntil=Date.now()+550;
      expand(actions.hidden);
    });
    line.addEventListener("click",e=>{
      if (e.detail && Date.now()<suppressUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    },true);
  }
  let goalTimer;
  // History is replaced after a successful commit. Keep one derived summary
  // for the current local day, never a second copy of the session list.
  const recent=new WeakMap();
  function activitySummary(history){
    const now=new Date(),stamp=day(now);
    const previous=recent.get(history);
    if(previous?.stamp===stamp)return previous;
    const midnight=now.setHours(0,0,0,0), days=new Set();
    let pages=0, minutes=0;
    for(const e of history){
      days.add(day(new Date(e.date)));
      if(e.date>=midnight){
        if(!e.partial)pages+=(e.to-e.from+1)*(e.count||1);
        minutes+=e.minutes||0;
      }
    }
    if(!days.has(stamp))now.setDate(now.getDate()-1);
    let streak=0;
    while(days.has(day(now))){streak++;now.setDate(now.getDate()-1);}
    let longest=0;
    for(const d of days){
      const cursor=new Date(d+"T12:00:00");
      cursor.setDate(cursor.getDate()-1);
      if(days.has(day(cursor)))continue;
      cursor.setDate(cursor.getDate()+1);
      let length=0;
      while(days.has(day(cursor))){length++;cursor.setDate(cursor.getDate()+1);}
      longest=Math.max(longest,length);
    }
    const result={stamp,pages,minutes,streak,longest,days};
    recent.set(history,result);
    return result;
  }
  function dashboardTabs(container,current){
    const tabs=element("nav");tabs.className="dashboard-tabs";
    tabs.setAttribute("aria-label","أقسام لوحة المتابعة");
    for(const [label,open] of [["الرئيسية",showMenu],["الأهداف",showPlans],
      ["الحفظ",()=>showReviewGroups(showMenu)],["النشاط",activityBoard]]){
      const tab=button(label,()=>{if(current!==open)open();},tabs);
      if(open===current)tab.setAttribute("aria-current","page");
    }
    container.append(tabs);
  }
  function activityBoard(){
    cleanActivity();
    openPanel("النشاط",showMenu,true);
    dashboardTabs(body,activityBoard);
    const a=data(),stats=activitySummary(a.history);
    activityStrip(body,a,activityBoard);
    const sessions=button("",showHistory,row(),"entry");
    sessions.append(element("strong","سجل الجلسات"),element("small",arabic(a.history.length)+" ملخّصًا"));
    title("الإنجازات");
    info(arabic(stats.days.size)+" يومًا نشطًا في السجل · "+arabic(stats.pages)+" صفحة اليوم"+
      (stats.minutes?" · "+arabic(stats.minutes)+" دقيقة مسجّلة":""));
    button("عرض الإحصائيات والإنجازات",showActivity,row());
  }
  function activityStrip(container,a,back=showMenu){
    const stats=activitySummary(a.history);
    const strip=element("div");strip.className="goal-activity";
    const streak=button("",showActivity,strip,"goal-streak");
    streak.append(element("span","🔥"),element("strong",arabic(stats.streak)+" يوم"));
    streak.setAttribute("aria-label","السلسلة الحالية · "+arabic(stats.streak)+" يوم");
    const open=button("",back===showHistory?activityBoard:showHistory,strip,"goal-calendar");
    const cursor=new Date();
    cursor.setDate(cursor.getDate()-(cursor.getDay()+6)%7);
    for(let i=0;i<7;i++,cursor.setDate(cursor.getDate()+1)){
      const value=day(cursor),done=stats.days.has(value);
      const cell=element("span");
      cell.append(element("small",shortDays[cursor.getDay()]),element("b",done?"✓":i===6?"☆":"◇"));
      cell.setAttribute("aria-label",weekdays[cursor.getDay()]+" "+value+(done?" · قراءة":""));
      if(value===stats.stamp)cell.setAttribute("aria-current","date");
      open.append(cell);
    }
    open.append(element("small","أطول سلسلة في السجل · "+arabic(stats.longest)+" يوم"));
    const add=button("＋",()=>manual(a.active,back),strip,"goal-add-session");
    add.setAttribute("aria-label","إضافة جلسة");add.title="إضافة جلسة";
    container.append(strip);
  }
  window.cancelGoals=()=>clearTimeout(goalTimer);
  function todayCard(container=body, previous=null) {
    clearTimeout(goalTimer);
    const a=data();
    const card=element("section"); card.className="today-card";
    card.setAttribute("aria-label","أهداف اليوم");
    dashboardTabs(card,showMenu);
    activityStrip(card,a);
    const head=element("div"); head.className="goal-head";
    head.append(element("h3","أهداف اليوم"));
    button("عرض الكل",showPlans,head,"goal-all");
    card.append(head);
    const plans=a.plans.filter(p=>!p.archived && onDay(p,new Date()));
    if(plans.length){
      const today=completedToday(a);
      planBatches(card,plans,p=>goalLine(card,p,today));
    }
    dailyAyah(card);
    button("＋ إضافة خطة",()=>createGoal(showMenu),card,"goal-add");
    if (previous) previous.replaceWith(card);
    else container.append(card);
    const now=new Date(), tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
    goalTimer=setTimeout(()=>{
      if (!panel.hidden && card.isConnected) {
        todayCard(container,card);
      }
    },tomorrow.getTime()-now.getTime()+100);
  }
  function showPlans() {
    openPanel("الخطط والختمات", showMenu,true);
    dashboardTabs(body,showPlans);
    const a = data();
    button("＋ بدء هدف جديد", () => createGoal(showPlans), row(),"primary");
    title("الأهداف النشطة");
    info("اسحب الهدف إلى اليمين لتعديل خياراته.");
    const plans=a.plans.filter(p=>!p.archived),date=new Date();
    const today=a.plans.some(p=>p.repeat && !p.archived)?completedToday(a):null;
    function appendPlan(p){
      const active = p.id === a.active;
      const card=element("section");card.className="goal-suggestions";body.append(card);
      const item=button("",()=>details(p.id,showPlans),card,"goal-view");
      item.setAttribute("aria-label","تفاصيل "+p.name);
      item.append(element("strong",p.name + (active ? " · نشطة" : "")),element("small",goalSummary(p)));
      const meter=element("progress");meter.max=bounds(p).order.length;
      meter.value=p.repeat?portion(p,today.get(p.id)).count:p.done.length;
      meter.setAttribute("aria-label",p.repeat?"إنجاز اليوم":"الإنجاز");
      item.append(meter);
      const tools=element("div");tools.hidden=true;body.append(tools);
      const toggle=button("⋯",()=>expand(tools.hidden),card,"goal-tools");
      toggle.setAttribute("aria-label","خيارات "+p.name);
      function expand(visible){tools.hidden=!visible;toggle.setAttribute("aria-expanded",String(visible));}
      expand(false);
      swipeActions(item,tools,expand);
      const line = row();tools.append(line);
      button(active ? "إيقاف التتبع" : "تفعيل", () => {
        if (store({...data(),active:active ? "" : p.id})) showPlans();
      },line);
      button("متابعة",()=>continuePlan(p.id),line);
      button("تعديل", () => editPlan(p),line).setAttribute("aria-label","تعديل " + p.name);
      button("أرشفة",()=>archivePlan(p,showPlans),line);
      if(!p.noManual){
        const extra=row();tools.append(extra);
        button("إضافة قراءة",()=>manual(p.id,showPlans),extra).setAttribute("aria-label","إضافة قراءة إلى "+p.name);
      }
    }
    for(const due of [true,false]){
      title(due?"أهداف اليوم":"الأهداف القادمة");
      const list=plans.filter(p=>onDay(p,date)===due);
      if(!list.length)info(due?"لا توجد أهداف لليوم.":"لا توجد أهداف قادمة.");
      else planBatches(body,list,appendPlan);
    }
    const archive=element("details"),archived=a.plans.filter(p=>p.archived);
    archive.className="goals-archive";
    archive.append(element("summary","الأرشيف · "+arabic(archived.length)));
    body.append(archive);
    archive.ontoggle=()=>{
      if(!archive.open || archive.children.length>1 || !archive.isConnected)return;
      if(!archived.length)archive.append(element("p","لا توجد أهداف مؤرشفة."));
      planBatches(archive,archived,p=>{
        archive.append(element("h3",p.name),element("p",goalSummary(p)));
        const line=element("div");line.className="row";archive.append(line);
        button("استعادة",()=>archivePlan(p,showPlans),line);
        button("حذف",()=>deletePlan(p,showPlans),line);
      });
    };
    button("سجل القراءة", showHistory, row());
  }
  function editManzil(old,back){
    openPanel("ختمة أسبوعية",back,true);
    const name=field("اسم الهدف",old?.name || "الوِرد النبوي");
    name.maxLength=60;
    const start=field("تاريخ البداية",old?.startDay || day(new Date()),"date");
    info("يتغيّر الوِرد كل يوم، وتبدأ ختمة جديدة تلقائيًا بعد سبعة أيام.");
    const list=element("section");list.className="goal-summary";body.append(list);
    const preview=()=>{
      list.replaceChildren();
      if(!start.value)return;
      const first=new Date(start.value+"T12:00:00").getDay();
      manazil.forEach(([a,b],i)=>list.append(element("div",weekdays[(first+i)%7]+" · "+caption({u:"s",a,b}))));
    };
    start.onchange=preview;preview();
    const box=element("label","احتساب التصفح ضمن الهدف"),browse=element("input");
    box.className="feedback-option";browse.type="checkbox";browse.checked=old?.browse??false;box.append(browse);body.append(box);
    button("حفظ",()=>{
      if(!/^\d{4}-\d{2}-\d{2}$/.test(start.value))return notice("اختر تاريخ بداية صحيحًا.");
      const a=data(),id=old?.id || Date.now().toString(36);
      const p={id,name:name.value.trim() || "الوِرد النبوي",kind:"ختمة",from:1,to:604,daily:1,
        days:127,repeat:true,manzil:true,ranges:"s1-114",startDay:start.value,browse:browse.checked,
        done:a.plans.find(x=>x.id===id)?.done || [],archived:false};
      const plans=old?a.plans.map(x=>x.id===id?p:x):[p,...a.plans];
      if(store({...a,plans,active:old || start.value>day(new Date())?a.active:id}))back();
    },row(),"primary");
    if(old)button("حذف الخطة",()=>deletePlan(old,back),row());
  }
  function editPlan(old,back=showPlans,preset=null) {
    if((old || preset)?.manzil)return editManzil(old,back);
    openPanel(old ? "تعديل الخطة" : "خطة جديدة", back,true);
    const source=old || preset || {kind:"تلاوة",daily:1};
    const name = field("اسم الهدف",source.name || "");
    name.placeholder="اختياري · يُقترح اسم من اختيارك";name.maxLength=60;
    const kind=field("النية",kinds.includes(source.kind)?source.kind:"",
      "select",[...kinds.map(k=>[k,k]),["","نوع آخر"]]);
    const custom=field("النوع المخصص",kind.value?"":source.kind || "");
    custom.maxLength=40;
    title("النطاق");
    const list=element("div");body.append(list);
    const rows=[];
    function addSpan(r){
      const box=element("div");box.className="goal-bounds";
      list.append(box);
      const unit=field("حسب",r.u,"select",Object.entries(units));
      box.append(unit.parentElement);
      const line=element("div");box.append(line);
      const item={};rows.push(item);
      function set(a,b){
        const u=unit.value;
        line.replaceChildren();
        const choices=u==="p"?[]:Array.from({length:limits[u]},(_,i)=>[String(i+1),spanLabel(u,i+1)]);
        const pick=(label,value)=>{
          const input=field(label,value,u==="p"?"digits":"select",choices);
          line.append(input.parentElement);
          input.onchange=preview;
          return input;
        };
        const first=pick("من",a), last=pick("إلى",b);
        first.onchange=()=>{if(u!=="p" && (last.value==="1" || (u!=="s" && +last.value<+first.value)))last.value=first.value;preview();};
        item.read=()=>u+numeric(first)+"-"+numeric(last);
      }
      set(r.a,r.b);
      unit.onchange=()=>{set(1,1);preview();};
      button("إزالة النطاق",()=>{
        if(rows.length<=1)return notice("اختر نطاقًا واحدًا على الأقل.");
        rows.splice(rows.indexOf(item),1);box.remove();preview();
      },box,"goal-remove");
    }
    const existing=definitions(source);
    for(const r of existing.length?existing:[{u:"p",a:source.from||1,b:source.to||604}])addSpan(r);
    button("＋ نطاق آخر",()=>{if(rows.length<50){addSpan({u:"s",a:1,b:1});preview();}},row());
    info("لعكس ترتيب السور، اختر سورة البداية بعد سورة النهاية. تبقى الآيات داخل كل سورة بترتيبها.");
    title("الوِرد والجدول");
    const amount=field("المقدار",source.dailyMinutes?"minutes":source.repeat?"repeat":source.until?"flex":source.anyAmount?"any":hasUnit(source)?source.unit:"fixed","select",[
      ["minutes","عدد ثابت من الدقائق"],
      ["fixed","عدد ثابت من الصفحات"],["s","عدد ثابت من السور"],["j","عدد ثابت من الأجزاء"],["h","عدد ثابت من الأحزاب"],
      ["flex","إتمام النطاق بحلول تاريخ"],["repeat","تكرار النطاق كاملًا"],["any","أي مقدار"]]);
    const daily=field("صفحات في اليوم",source.daily || 1,"digits");
    const minutes=field("دقائق لكل جلسة",source.dailyMinutes||10,"digits");
    minutes.maxLength=4;
    minutes.oninput=()=>{minutes.value=minutes.value.replace(/[^0-9٠-٩۰-۹]/g,"").slice(0,4);preview();};
    const until=field("تاريخ الإتمام",source.until || "","date");
    until.min=day(new Date());
    const timing=field("التكرار",source.days===0?"none":!source.days || source.days===127?"daily":"days",
      "select",[["daily","كل يوم"],["days","أيام محددة كل أسبوع"],["none","دون جدول"]]);
    const days=element("div");days.className="goal-days";body.append(days);
    let mask=source.days && source.days!==127?source.days:1<<new Date().getDay();
    weekdays.forEach((label,i)=>{
      const cell=button(label,()=>{
        mask^=1<<i;
        cell.setAttribute("aria-pressed",String(!!(mask&(1<<i))));preview();
      },days);
      cell.setAttribute("aria-pressed",String(!!(mask&(1<<i))));
    });
    const checkbox=(label,checked)=>{
      const wrapper=element("label",label),control=element("input");
      control.type="checkbox";control.checked=checked;
      wrapper.className="feedback-option";wrapper.append(control);body.append(wrapper);return control;
    };
    const memory=checkbox("احتساب القراءة من الذاكرة فقط",!!source.memory);
    const advanced=element("details");advanced.className="goal-options";
    advanced.append(element("summary","الإعدادات المتقدمة"));body.append(advanced);
    const option=(label,value)=>{
      const c=checkbox(label,value);advanced.append(c.parentElement);return c;
    };
    const strict=option("إكمال الوِرد بالترتيب",!!source.strict);
    const rounding=field("تقريب الوِرد المرن",source.rounding||"up","select",
      [["up","إلى الصفحة الأعلى"],["nearest","إلى أقرب صفحة"],["down","إلى الصفحة الأدنى"]]);
    advanced.append(rounding.parentElement);
    advanced.append(element("strong","الجلسات التي تُحتسب"));
    const voice=option("جلسات التسميع",!source.noVoice);
    const manualCredit=option("القراءة خارج التطبيق",!source.noManual);
    const browse=option("احتساب التصفح ضمن الهدف",!!source.browse);
    const listen=option("الاستماع إلى التلاوة المحددة",!!source.listen);
    const autoCycle=option("بدء دورة جديدة تلقائيًا بعد الإتمام",!!source.autoCycle);
    function controls(){
      custom.parentElement.hidden=!!kind.value;
      memory.disabled=kind.value==="حفظ جديد" || kind.value==="مراجعة الحفظ القديم";
      if(memory.disabled)memory.checked=true;
      rounding.parentElement.hidden=amount.value!=="flex";
      minutes.parentElement.hidden=amount.value!=="minutes";
      const unit=amount.value==="fixed"?"p":amount.value;
      daily.parentElement.hidden=!units[unit];
      if(units[unit])daily.parentElement.firstChild.textContent=units[unit]+" في اليوم";
      until.parentElement.hidden=amount.value!=="flex";
      days.hidden=timing.value!=="days";
      browse.parentElement.hidden=listen.parentElement.hidden=memory.checked;
      strict.parentElement.hidden=amount.value==="repeat";
      autoCycle.parentElement.hidden=["repeat","flex"].includes(amount.value);
      preview();
    }
    const summary=element("p");summary.className="goal-summary";body.append(summary);
    const previewList=element("details");previewList.className="goal-options";body.append(previewList);
    const previewHead=element("summary","معاينة الخطة");previewList.append(previewHead);
    previewList.ontoggle=()=>{if(previewList.open)drawSessions();};
    function drawSessions(){
      const p=draft();previewList.replaceChildren(previewHead);
      if(p.error || p.dailyMinutes || p.anyAmount)return;
      const unitsList=hasUnit(p)?[...unitGroups(p).keys()]:bounds(p).order;
      const when=new Date();
      when.setHours(12,0,0,0);
      let offset=0,session=0;
      function append(){
        const cap=session+12;
        const ref=n=>p.unit?spanLabel(p.unit,n):"ص "+arabic(n);
        for(;offset<unitsList.length && session<cap;){
          while(p.days && !(p.days&(1<<when.getDay())))when.setDate(when.getDate()+1);
          const width=p.repeat?unitsList.length:p.until?flexibleSize(p,unitsList.length-offset,when):p.daily;
          const last=Math.min(unitsList.length-1,offset+width-1);
          const compact=last-offset>=3?[ref(unitsList[offset]),"…",ref(unitsList[last])]:
            unitsList.slice(offset,last+1).map(ref);
          const scheduleText=p.days?weekdays[when.getDay()]+" "+day(when):"دون جدول";
          previewList.append(element("p",arabic(++session)+" · "+scheduleText+" · "+compact.join("، ")));
          offset=last+1;
          when.setDate(when.getDate()+1);
        }
        if(offset<unitsList.length)button("المزيد",e=>{e.currentTarget.remove();append();},previewList);
        else previewHead.textContent="معاينة الخطة · عدد الجلسات "+arabic(session);
      }
      previewHead.textContent="معاينة الخطة";
      append();
    }
    function draft(){
      const ranges=rows.map(x=>x.read()).join(","),spans=decode(ranges);
      if(!spans.length)return {error:"تحقق من بداية ونهاية النطاقات."};
      const order=[...selection(spans).keys()];
      if(!order.length)return {error:"اختر نطاقًا صالحًا."};
      const p={kind:kind.value || custom.value.trim(),from:Math.min(...order),to:Math.max(...order),ranges,
        daily:1,archived:false,done:[],days:timing.value==="days"?mask:timing.value==="daily"?127:0,
        startDay:source.startDay || day(new Date()),memory:memory.checked,browse:!memory.checked && browse.checked};
      if(!voice.checked && !manualCredit.checked && (memory.checked || (!browse.checked && !listen.checked)))
        return {error:"فعّل مصدرًا للإنجاز في الإعدادات المتقدمة."};
      if(!voice.checked)p.noVoice=true;
      if(!manualCredit.checked)p.noManual=true;
      if(!memory.checked && listen.checked)p.listen=true;
      if(!strict.parentElement.hidden && strict.checked)p.strict=true;
      if(!autoCycle.parentElement.hidden && autoCycle.checked)p.autoCycle=true;
      if(source.cycles)p.cycles=source.cycles;
      if(!p.kind || p.kind.includes("|"))return {error:"أدخل نوعًا دون الرمز |."};
      if(!p.days && timing.value==="days")return {error:"حدد يومًا واحدًا على الأقل."};
      if(amount.value==="fixed" || ["s","j","h"].includes(amount.value)){
        if(amount.value!=="fixed")p.unit=amount.value;
        p.daily=numeric(daily);
        const limit=hasUnit(p)?unitGroups(p).size:order.length;
        if(!valid(p.daily) || p.daily>limit)return {error:"اختر عددًا من ١ إلى "+arabic(limit)+"."};
      }else if(amount.value==="flex"){
        if(!until.value || until.value<day(new Date()))return {error:"حدد تاريخًا من اليوم فصاعدًا."};
        p.until=until.value;
        if(rounding.value!=="up")p.rounding=rounding.value;
        if(!dueDays(p,new Date()))return {error:"حدد يومًا للقراءة قبل انتهاء المهلة."};
      }else if(amount.value==="minutes"){
        p.dailyMinutes=numeric(minutes);
        if(!Number.isInteger(p.dailyMinutes) || p.dailyMinutes<1 || p.dailyMinutes>1440)
          return {error:"اختر مدة من دقيقة واحدة إلى ١٤٤٠ دقيقة."};
        if(!manualCredit.checked && !voice.checked)return {error:"فعّل التسميع أو إضافة الجلسات لتسجيل الدقائق."};
      }else if(amount.value==="repeat")p.repeat=true;
      else p.anyAmount=true;
      const title=p.kind+" · "+caption(spans[0])+(spans.length>1?" وأخرى":"");
      name.placeholder=title.slice(0,60);
      p.name=name.value.trim() || name.placeholder;
      return p;
    }
    function preview(){
      const p=draft();
      previewList.hidden=!!p.error || !!p.anyAmount || !!p.dailyMinutes;
      if(previewList.open && !previewList.hidden)drawSessions();
      if(p.error){summary.textContent=p.error;return;}
      const {target,size}=portion(p);
      summary.textContent=goalSummary(p)+" · "+arabic(size)+" صفحة"+
        (hasUnit(p)?" · يُحتسب من كل "+unitNames[p.unit]+" ما يقع ضمن النطاق فقط.":"")+
        (p.until?" · الورد الأول "+arabic(target)+" صفحة":"");
    }
    daily.oninput=()=>{daily.value=daily.value.replace(/[^0-9٠-٩۰-۹]/g,"").slice(0,3);preview();};
    until.onchange=timing.onchange=amount.onchange=memory.onchange=controls;
    custom.oninput=preview;
    advanced.addEventListener("change",preview);
    kind.onchange=()=>{memory.checked=["حفظ جديد","مراجعة الحفظ القديم"].includes(kind.value);controls();};
    controls();
    button("حفظ",()=>{
      const p=draft();if(p.error)return notice(p.error);
      const a=data();p.id=old?.id || Date.now().toString(36);
      const done=old?a.plans.find(item=>item.id===old.id)?.done || []:[];
      // Different surahs can share one page. Retain credit only if all the
      // verses now required on that page were already covered by the goal.
      p.done=done.filter(n=>{
        if(!bounds(p).map.has(n))return false;
        if(p.ranges===old.ranges)return true;
        const before=new Set(selectedKeys(old,n));
        return selectedKeys(p,n).every(key=>before.has(key));
      });
      if(p.done.length<done.length && !confirm("سيُستبعد إنجاز الصفحات التي تغيّر محتواها أو خرجت من النطاق. متابعة؟"))return;
      if(hasUnit(p) && old){
        if(old.unit===p.unit && old.ranges===p.ranges && old.memory===p.memory && old.partialUnits)
          p.partialUnits=old.partialUnits;
        if(p.done.length)creditUnits(p,old.startDay || p.startDay);
      }
      const plans=old?a.plans.map(x=>x.id===p.id?p:x):[p,...a.plans];
      if(store({...a,plans,active:old?a.active:p.id})){
        if(old && (old.ranges!==p.ranges || old.memory!==p.memory || old.repeat!==p.repeat))sharedPages.delete(p.id);
        back();
      }
    },row(),"primary");
    if(old)button("حذف الخطة",()=>deletePlan(old,back),row());
  }
  function manual(id,back) {
    openPanel("إضافة جلسة",back);
    const a = data();
    const plan = field("الخطة",id,"select",[["","الإجمالي فقط"],...a.plans.filter(p=>!p.archived).map(p=>[p.id,p.name+" · "+describe(p)])]);
    const kind = field("النشاط","قراءة","select",kinds.map(k=>[k,k]));
    const date = field("تاريخ القراءة",day(new Date()),"date");
    date.max = date.value; date.min = day(new Date(since(new Date(),"year")));
    const from = field("من صفحة",state.page,"digits"), to = field("إلى صفحة",state.page,"digits");
    const duration=field("مدة الجلسة بالدقائق (اختياري)","","digits");
    duration.maxLength=4;
    duration.oninput=()=>{duration.value=duration.value.replace(/[^0-9٠-٩۰-۹]/g,"").slice(0,4);};
    const box=element("label","قرأت من الذاكرة"),recall=element("input");
    recall.type="checkbox";box.className="feedback-option";box.append(recall);body.append(box);
    plan.onchange = () => {
      kind.parentElement.hidden = !!plan.value;
      const p = a.plans.find(x=>x.id === plan.value);
      box.hidden=!p?.memory;
      if(p?.manzil && date.value && date.value!==day(new Date())){
        from.value=to.value=bounds(p,date.value).order[0];
      }else if (p) from.value = to.value = portion(p,p.repeat?completedToday(a).get(p.id):null).next ?? bounds(p).order[0];
    };
    date.onchange=()=>{if(a.plans.find(x=>x.id===plan.value)?.manzil)plan.onchange();};
    plan.onchange();
    button("حفظ القراءة", () => {
      const now = new Date(), p = a.plans.find(x=>x.id === plan.value);
      if(p?.noManual)return notice("القراءة خارج التطبيق معطّلة لهذا الهدف.");
      if(p?.memory && !recall.checked)return notice("يتطلب هذا الهدف القراءة من الذاكرة. اختر الإجمالي فقط لتسجيل قراءة بالنظر.");
      const entry = {mode:"manual",date:new Date(date.value+"T00:00:00").getTime(),plan:plan.value,
        kind:kind.value,from:numeric(from),to:numeric(to)};
      if(duration.value){
        entry.minutes=numeric(duration);
        if(!Number.isInteger(entry.minutes) || entry.minutes<1 || entry.minutes>1440)return notice("اختر مدة من دقيقة إلى ١٤٤٠ دقيقة.");
      }
      if (!Number.isFinite(entry.date) || entry.date < since(now,"year") || entry.date > now.getTime())
        return notice("اختر تاريخًا ضمن العام الماضي حتى اليوم.");
      if (date.value === day(now)) entry.date = now.getTime();
      if (!valid(entry.from) || !valid(entry.to) || entry.from > entry.to ||
          (p && (entry.from < p.from || entry.to > p.to))) return notice("تحقق من أرقام الصفحات ونطاق الخطة.");
      if(p?.manzil && date.value<p.startDay)return notice("اختر تاريخًا من بداية الختمة فصاعدًا.");
      if(p)for(let n=entry.from;n<=entry.to;n++)if(!bounds(p,p.manzil?date.value:"").map.has(n))return notice("اختر صفحات من نطاق هدفك فقط.");
      if (record([entry])) {back(); notice("حُفظت القراءة.");}
    },row(),"primary");
  }
  function showHistory() {
    cleanActivity();
    openPanel("سجل القراءة",showMenu);
    const a = data();
    activityStrip(body,a,showHistory);
    const mode = field("المصدر","","select",[["","الجميع"],...Object.entries(modes)]);
    const period = field("الفترة","","select",[["","كل السجل"],["today","اليوم"],["week","آخر سبعة أيام"],
      ["month","آخر شهر"],["year","آخر عام"],["day","يوم محدد"]]);
    const picked = field("اختر اليوم",day(new Date()),"date");
    picked.max = picked.value; picked.min = day(new Date(since(new Date(),"year")));
    info("يضمّ كل ملخّص يومي الصفحات المتتالية ذات التكرار نفسه مع وقت آخر قراءة. تبقى الملخّصات عامًا والإحصائيات بعده.");
    const list = element("div"); list.className = "stack"; body.append(list);
    const fmt = new Intl.DateTimeFormat("ar-IQ",{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
    function refresh() {
      list.replaceChildren();
      picked.parentElement.hidden = period.value !== "day";
      const cutoff = since(new Date(),period.value || "year");
      const matches = a.history.filter(e => (!mode.value || e.mode === mode.value) &&
        (period.value === "day" ? day(new Date(e.date)) === picked.value : e.date >= cutoff));
      if (!matches.length) list.append(element("p","لا توجد قراءات لهذه الفترة."));
      function batch(offset) {
        for (const e of matches.slice(offset,offset+40)) {
          const p = a.plans.find(x=>x.id === e.plan);
          const label = [fmt.format(e.date),modes[e.mode],e.partial?"جزئي":"",p?.name,e.kind,range(e),e.minutes?arabic(e.minutes)+" دقيقة":"",e.count>1?"التكرار "+arabic(e.count):""].filter(Boolean).join(" · ");
          button(label,()=>jump(e.from),list,"entry");
        }
        if (offset+40 < matches.length)
          button("عرض المزيد",event=>{event.currentTarget.remove(); batch(offset+40);},list);
      }
      batch(0);
    }
    picked.onchange = period.onchange = mode.onchange = refresh;
    refresh();
  }
  function bar(label,count,max) {
    const node = element("progress");
    node.max = max; node.value = count; node.setAttribute("aria-label",label);
    body.append(element("p",label+" · "+arabic(count)+" من "+arabic(max)),node);
  }
  function showActivity() {
    openPanel("الإحصائيات والإنجازات",showMenu);
    const a = data();
    const entries = Object.entries(a.totals).map(([key,count])=>{
      const [month,mode,kind,plan] = key.split("|");
      return {month,mode,kind,plan,count};
    });
    const years = [...new Set(entries.map(x=>x.month.slice(0,4)))].sort().reverse();
    const year = field("السنة","","select",[["","جميع الأعوام"],...years.map(y=>[y,arabic(y)])]);
    const source = field("المصدر","","select",[["","الجميع"],...Object.entries(modes)]);
    const plan = field("الخطة","","select",[["","الجميع"],...a.plans.map(p=>[p.id,p.name])]);
    button("الختمة وخريطة الحفظ",()=>showStats(),row());
    const output = element("section"); body.append(output);
    function draw() {
      output.replaceChildren();
      const time = new Map(), types = new Map();
      let total = 0, browsed = 0;
      for (const e of entries) {
        if (!e.month.startsWith(year.value) || (source.value && e.mode !== source.value) || (plan.value && e.plan !== plan.value)) continue;
        const key = year.value ? e.month : e.month.slice(0,4);
        total += e.count;
        if (e.mode === "browse") browsed += e.count;
        time.set(key,(time.get(key)||0)+e.count);
        types.set(e.kind,(types.get(e.kind)||0)+e.count);
      }
      output.append(element("h3","نشاط الصفحات · "+arabic(total)),element("p","منها "+arabic(browsed)+" تصفحًا. يشمل النشاط الصفحات الجزئية والتكرار. يتطلب إنجاز الخطة تسميع الصفحة كاملة أو تسجيلها يدويًا."));
      for (const group of [time,types]) {
        output.append(element("h3",group === types ? "حسب النشاط" : year.value ? "حسب الشهر" : "حسب السنة"));
        for (const [key,n] of [...group.entries()].sort(([x],[y])=>y.localeCompare(x))) {
          const node = element("progress");
          node.max = total; node.value = n;
          node.setAttribute("aria-label",key);
          output.append(wrapped("p",key+" · "+arabic(n)+" صفحة"),node);
        }
      }
    }
    year.onchange = source.onchange = plan.onchange = draw;
    draw();
  }
  Object.assign(window,{todayCard,showBookmarks,showPlans,showHistory,showActivity,logVoice,logBrowse,cleanActivity});
  if(state.activity?.history?.length)setTimeout(cleanActivity,0);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) cleanActivity(); });
})();
