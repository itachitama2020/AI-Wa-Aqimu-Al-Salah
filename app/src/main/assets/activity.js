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
      if(e.minutes || e.seconds || e.recording || e.verses){summaries.push(e);continue;}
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
    })) && !store({...a,history,pastDays:archiveDays(a,cutoff)}))return;
    cleanedDay=today;
  }
  // One daily bit per observed word on unfinished pages. No audio or text.
  // Keep out-of-order activity distinct from strict completion.
  function readBits(value){
    if(!value || value==="*")return "";
    try{return atob(value);}catch(_){return "";}
  }
  // An unfinished portion survives midnight. Daily repeats start fresh.
  const validMasks=(p,stamp)=>p.readPages && (p.readDay===stamp || (!p.repeat && !p.manzil));
  function nextCycle(p){
    const start=new Date();
    const next={...p,done:[],startDay:day(start),cycleStart:start.getTime()};
    delete next.partialUnits;delete next.readDay;delete next.readPages;
    if(p.until){
      const span=p.duration?p.duration-1:Math.max(0,dayNumber(p.until)-dayNumber(p.startDay||p.until));
      start.setDate(start.getDate()+span);
      next.until=day(start);
    }
    return next;
  }
  function restartGoal(id){
    if(listener!=="idle" || pausedSession)return notice("أنه جلسة التسميع قبل بدء دورة جديدة.");
    const a=data(),p=a.plans.find(x=>x.id===id && !x.archived);
    if(!p || p.repeat || portion(p).next!==null)return continuePlan(id);
    const next=nextCycle(p);
    if(!store({...a,plans:a.plans.map(q=>q.id===id?next:q),active:id}))return;
    sharedPages.delete(id);audioPage=null;continuePlan(id);
  }
  function record(entries, completed = null, projection = null, masks = null) {
    const a = data(), totals = projection ? null : {...a.totals};
    // Recording changes progress only. Keep inactive plans and reuse the
    // range index for the changed plan, without mutating committed progress.
    const touched=new Set(entries.map(e=>e.plan)),todayStamp=day(new Date());
    const plans=a.plans.map(p=>{
      if(!touched.has(p.id))return p;
      const next={...p};
      if(validMasks(next,todayStamp))next.readPages={...p.readPages};
      else {delete next.readDay;delete next.readPages;}
      const index=selectedPages.get(p);
      if(index)selectedPages.set(next,index);
      if(projection)previewProgress.set(next,projection.get(p));
      return next;
    });
    const added = [];
    for (const e of entries) {
      if (!valid(e.from) || !valid(e.to) || e.from > e.to) return false;
      const p = plans.find(x => x.id === e.plan && !x.archived);
      const kind = p?.kind || e.kind || (e.mode === "voice" ? "تلاوة" : "قراءة");
      const key = [day(new Date(e.date)).slice(0, 7), e.mode, kind, e.plan].join("|");
      if(!projection)totals[key] = (totals[key] || 0) + e.to - e.from + 1;
      const ordered=p?.strict && !p.repeat;
      const eligible=!ordered || e.partial || (()=>{
        const done=new Set(p.done),order=bounds(p).order;
        const pending=order.filter(n=>!done.has(n));
        const assigned=pending.filter(n=>n>=e.from && n<=e.to);
        return assigned.every((n,i)=>n===pending[i]);
      })();
      added.push(eligible?{...e,kind}:{...e,kind,partial:true});
      if(p && (e.mode==="manual" || e.mode==="voice") && day(new Date(e.date))===todayStamp){
        for(let page=e.from;page<=e.to;page++){
          if(eligible && !e.partial){
            if(p.readPages)delete p.readPages[page];
          }else{
            const value=e.partial?masks?.get(page):"*";
            if(!value || p.readPages?.[page]==="*")continue;
            p.readDay=todayStamp;
            (p.readPages??={})[page]=value;
          }
        }
      }
      // A page visit is activity, but doesn't certify completion of a plan.
      if (p && eligible && !e.partial && (e.mode !== "browse" || p.browse)) {
        const done = new Set(p.done);
        const range=bounds(p,p.manzil?day(new Date(e.date)):"").map;
        for (let i = Math.max(e.from, p.from); i <= Math.min(e.to, p.to); i++) if((!completed || completed.includes(i)) && range.has(i)) done.add(i);
        p.done = [...done].sort((x,y) => x-y);
      }
    }
    for(const p of plans)if(hasUnit(p) && entries.some(e=>e.plan===p.id && (e.mode!=="browse" || p.browse)))
      creditUnits(p,day(new Date(entries[0].date)));
    // A menu opened during recitation may project today's credit. Do not
    // archive, rotate cycles, update counters or write a second session.
    if(projection)return {...a,plans,history:added.concat(a.history)};
    for(const p of plans)if(touched.has(p.id) && p.readPages && !Object.keys(p.readPages).length){
      delete p.readDay;delete p.readPages;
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
    const restarted=[];
    for(const p of plans){
      if(p.repeat || !p.done.length || !touched.has(p.id))continue;
      const previous=a.plans.find(q=>q.id===p.id);
      if(p.done.length===previous.done.length || p.done.length!==bounds(p).order.length)continue;
      p.cycles=[...(p.cycles||[]),day(new Date(entries[0].date))].slice(-10);
      if(p.autoCycle){
        plans[plans.indexOf(p)]=nextCycle(p);
        restarted.push(p.id);
      }
    }
    const saved=store({...a, plans, totals, history,pastDays:archiveDays(a,cutoff)});
    if(saved)for(const id of restarted){
      sharedPages.delete(id);if(a.active===id)audioPage=null;
    }
    return saved;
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
  // Only a completed track proves that its entire chapter was played.
  window.creditChapterListening=id=>{
    const a=state.activity,p=a?.plans.find(x=>x.id===a.active);
    if(!p?.listen || p.archived || p.memory)return;
    const pages=new Set(chapterKeys(id).map(key=>pageFor(key)));
    const entries=[];
    const map=bounds(p).map;
    for(const page of pages){
      if(!map.has(page))continue;
      const keys=selectedKeys(p,page);
      if(keys.length && keys.every(key=>key.startsWith(id+":")))
        entries.push({mode:"listen",plan:p.id,from:page,to:page,date:Date.now()});
      else for(const key of keys)if(key.startsWith(id+":"))window.creditListening(key);
    }
    if(entries.length)record(entries);
  };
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
  function logVoice(pages,completed,hidden=isHidden(),elapsedMs=0,recording=null,verses=0,preview=false) {
    const sorted = [...new Set(pages)].filter(valid).sort((x,y) => x-y);
    const entries = [], date = Date.now(), a = data();
    const today=new Date(date),credit=new Set(completed);
    const eligible=p=>!p.archived && !p.noVoice && (!p.memory || hidden) && (!p.manzil || p.startDay<=day(today));
    const projection=preview?new Map():null;
    const active=a.plans.find(p=>p.id===a.active && eligible(p));
    const covers=(p,page)=>{
      if(p.from>page || page>p.to || !bounds(p).map.has(page))return false;
      if(credit.has(page) || listener==="idle" || !practiceWords.evidence.size)return true;
      // Two different goals can start on one sheet. Match spoken verses,
      // not the sheet number alone.
      const keys=selectedKeys(p,page);
      if(keys.length===pageMap()[page].length)return true;
      return keys.some(key=>{
        const n=wordCount(key);
        for(let i=1;i<=n;i++)if(practiceWords.evidence.has(key+":"+i))return true;
        return false;
      });
    };
    // A different active goal must not absorb unrelated reading. Never double
    // the history or guess between two matching goals.
    function match(page){
      if(active && covers(active,page))return active;
      let only;
      for(const p of a.plans){
        if(!eligible(p) || !onDay(p,today) || !covers(p,page) || (!p.repeat && p.done.includes(page)))continue;
        if(only)return null;
        only=p;
      }
      return only;
    }
    const strictUnits=new Map(),masks=new Map(),stamp=day(today);
    for (const page of sorted) {
      const last = entries[entries.length-1];
      const p=match(page),plan=p?.id || "";
      if(p && listener!=="idle" && !window.exam?.capturing() && (!credit.has(page) || (p.strict && hasUnit(p)))){
        // A fully heard sheet can contain the next, not-yet-assigned unit.
        const whole=credit.delete(page);
        const keys=selectedKeys(p,page);
        // Reading credit and error scoring are distinct. A pronunciation
        // error can still have speech evidence. Hints and skipped words cannot.
        const read=p.kind==="قراءة" && !p.memory;
        const previous=readBits(validMasks(p,stamp) && p.readPages[page]);
        const bits=[];
        let offset=0;
        const complete=key=>{
          const size=wordCount(key);
          if(allowed && !allowed.includes(unitNumber(p.unit,key))){
            offset+=size;
            return false;
          }
          let covered=0;
          for(let i=1;i<=size;i++,offset++){
            const token=key+":"+i,byte=offset>>3,flag=1<<(offset&7);
            if(whole || (previous.charCodeAt(byte)&flag) || practiceWords.correct.has(token) ||
                (read && practiceWords.evidence.has(token))){
              bits[byte]=(bits[byte]||0)|flag;
              covered++;
            }
          }
          return covered>0;
        };
        const unit=hasUnit(p);
        if(unit && p.strict && !strictUnits.has(p))strictUnits.set(p,portion(p).numbers);
        const allowed=strictUnits.get(p),prior=unit?unitDates(p):null;
        // Join verified verses across stops on an ordinary page too. Keep
        // partial IDs in memory only and release them after page completion.
        if(preview && !projection.has(p))projection.set(p,new Set(sharedProgress(p)));
        const seen=preview?projection.get(p):sharedProgress(p,true);
        for(const key of keys)if(complete(key))seen.add(key);
        if(keys.length && keys.every(key=>seen.has(key) || prior?.has(unitNumber(p.unit,key)))){
          credit.add(page);
          if(!unit)for(const key of keys)seen.delete(key);
        }else if(bits.length)masks.set(page,btoa(String.fromCharCode(...bits)));
      }
      const partial=!credit.has(page);
      if (last && last.plan===plan && last.partial===partial && page === last.to+1) last.to++;
      else entries.push({mode:"voice", date, plan, from:page, to:page, partial});
    }
    // Attribute the measured session only once. A session spanning both
    // assigned and unassigned pages must not overcredit a timed goal.
    const minutes=Math.min(1440,Math.floor(elapsedMs/60000));
    if((elapsedMs>0 || recording || verses) && entries.length){
      const summary=entries.find(e=>!e.plan) || entries[0];
      if(minutes)summary.minutes=minutes;
      if(verses)summary.verses=verses;
      if(elapsedMs>0)summary.seconds=Math.min(86400,Math.max(1,Math.floor(elapsedMs/1000)));
      if(typeof recording==="string" && /^[0-9]{13}-[a-f0-9]{32}$/.test(recording))summary.recording=recording;
    }
    return entries.length > 0 && record(entries,[...credit],projection,masks);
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
    const renewed=new Map(a.plans.filter(p=>p.cycleStart && !p.repeat).map(p=>[p.id,{start:p.cycleStart,done:new Set(p.done)}]));
    const start = midnight.setHours(0,0,0,0);
    const end = midnight.setDate(midnight.getDate()+1);
    for (const e of a.history) {
      if (!e.plan || (e.mode === "browse" && !browsable.has(e.plan)) || !(e.date>=start && e.date<end)) continue;
      if (!byPlan.has(e.plan)) byPlan.set(e.plan,{pages:new Set(),minutes:0});
      const progress=byPlan.get(e.plan);
      const cycle=renewed.get(e.plan);
      if(!cycle || e.date>cycle.start)progress.minutes+=e.seconds?e.seconds/60:e.minutes||0;
      if(!e.partial)for(let n=e.from;n<=e.to;n++)if(!cycle || cycle.done.has(n))progress.pages.add(n);
    }
    for(const progress of byPlan.values()){
      progress.elapsed=progress.minutes;
      progress.minutes=Math.floor(progress.minutes+1e-8);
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
  const sharedPages=new Map(),previewProgress=new WeakMap();
  function sharedProgress(p,create=false){
    if(previewProgress.has(p))return previewProgress.get(p);
    const stamp=p.repeat?day(new Date()):"";
    const saved=sharedPages.get(p.id);
    if(saved && saved.ranges===p.ranges && saved.stamp===stamp && saved.memory===p.memory)return saved.seen;
    if(!create)return null;
    const seen=new Set();
    sharedPages.set(p.id,{ranges:p.ranges,stamp,memory:p.memory,seen});
    return seen;
  }
  function nextKey(p,page,preferred){
    const keys=selectedKeys(p,page),seen=sharedProgress(p);
    const credited=readCoverage(p,null,true,page).get(page)?.byKey;
    const prior=hasUnit(p)?unitDates(p):null;
    const pending=k=>!seen?.has(k) && !credited?.has(k) && !prior?.has(unitNumber(p.unit,k));
    return (preferred && keys.find(k=>unitNumber(p.unit,k)===preferred && pending(k))) ||
      keys.find(pending) || keys[0] || pageMap()[page]?.[0];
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
  const policies={
    hold:["إكمال الورد الحالي","يبقى الورد حتى تكمله ثم تنتقل إلى التالي."],
    calendar:["الالتزام بالجدول","يبدأ ورد اليوم في موعده ويظل الفائت متاحًا للتعويض."],
    spread:["إعادة توزيع المتبقي","يُقسّم المتبقي على أيام القراءة الباقية حتى الموعد."],
    collect:["تجميع الفائت","يُضاف الفائت إلى ورد اليوم دون تغيير بقية الجدول."]
  };
  // Boundaries use the original ordered scope, never the number of history rows.
  function sessionWidth(p,remaining,slots){
    const round=p.rounding==="nearest"?Math.round:p.rounding==="down"?Math.floor:Math.ceil;
    return p.until?Math.max(1,round(remaining/Math.max(1,slots))):p.daily||1;
  }
  function assignment(p,order,done,date,todayCount){
    const policy=p.policy || "hold",due=onDay(p,date);
    const rest=order.filter(n=>!done.has(n));
    const start=p.startDay || day(date),first=new Date(start+"T12:00:00");
    const slots=p.until?Math.max(1,dueDays(p,first)):Math.ceil(order.length/(p.daily||1));
    const elapsed=Math.max(0,dueDays({...p,until:day(date)},first)-(due?1:0));
    const expired=p.until?day(date)>p.until:elapsed>=slots;
    if(policy==="spread"){
      const available=rest.length+todayCount;
      const days=p.until?dueDays(p,date):slots-elapsed;
      const target=Math.min(available,Math.ceil(available/Math.max(1,days)));
      return {count:todayCount,target,pending:due?rest.slice(0,Math.max(0,target-todayCount)):[],expired};
    }
    const missing=order.findIndex(n=>!done.has(n));
    let lo=0,hi=0;
    // The same rounding as the session preview. At most one pass per scope.
    for(let i=0;hi<order.length;i++){
      lo=hi;
      hi=Math.min(order.length,lo+sessionWidth(p,order.length-lo,slots-i));
      if(policy==="hold"?missing<hi:i>=elapsed)break;
    }
    const late=policy==="hold"?[]:order.slice(0,lo).filter(n=>!done.has(n));
    if(policy==="collect")lo=0;
    const selected=order.slice(lo,hi),pending=selected.filter(n=>!done.has(n));
    return {selected,target:selected.length,count:selected.length-pending.length,pending:due?pending:[],late,expired};
  }
  function unitPortion(p,date){
    const groups=unitGroups(p),dates=unitDates(p),seen=sharedProgress(p),done=new Set(p.done);
    const due=onDay(p,date),order=[...groups.keys()];
    const task=assignment(p,order,dates,date,unitCount(p,null,day(date)));
    const numbers=task.pending,left=numbers.length;
    const rest=left?numbers:order.filter(n=>!dates.has(n));
    const pending=new Set();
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
    return {...task,next,remaining:size-done.size,due,size,pending:[...pending],numbers};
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
    if(!p.repeat && !p.anyAmount && !p.manzil){
      const task=assignment(p,order,done,date,count);
      return {...task,next:task.pending[0]??next,remaining,due:onDay(p,date),size:order.length};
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
  function taskKey(p,task){
    const page=task.next;
    return nextKey(p,page,task.numbers?.[0]);
  }
  function dailyText(p,task){
    const {next,due,pending}=task;
    if(next===null)return p.repeat?"اكتمل وِرد اليوم":"أتممت هذا الهدف";
    if(!due)return "راحة اليوم · "+schedule(p);
    if(!pending.length)return "تم وِرد اليوم · متابعة اختيارية من ص "+arabic(next);
    const start=verseLabel(taskKey(p,task));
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
  function continuePlan(id,chosen=null) {
    const a=data(),p=a.plans.find(x=>x.id===id && !x.archived);
    if(!p)return showMenu();
    if(listener!=="idle" || pausedSession)return notice("أنه جلسة التسميع الحالية قبل الانتقال إلى هدف آخر.");
    const task=portion(p,completedToday(a).get(p.id));
    const page=chosen?pageFor(chosen):task.next ?? bounds(p).order[0];
    if(chosen && !selectedKeys(p,page).includes(chosen))return;
    const first=chosen || (task.next===null?selectedKeys(p,page)[0]:taskKey(p,task));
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
  function goalSnapshot(a){
    const live=a.plans.length && activePassage && (listener==="active" || listener==="stopping") && visited.size;
    return live && logVoice([...visited],[],activePassage.hidden,host?.audioTime?.() || 0,null,0,true) || a;
  }
  function verseRange(first,last){
    if(first===last)return verseLabel(first);
    if(first.split(":")[0]===last.split(":")[0])
      return Quran.chapters[first.split(":")[0]]+" · من الآية "+arabic(first.split(":")[1])+" إلى "+arabic(last.split(":")[1]);
    return "من "+verseLabel(first)+" إلى "+verseLabel(last);
  }
  function entryRange(entries){
    const spans=[];
    let previous;
    for(const {key} of entries){
      if(!previous || ordinals.get(key)!==ordinals.get(previous)+1)spans.push([key,key]);
      else spans.at(-1)[1]=key;
      previous=key;
    }
    return spans.map(pair=>verseRange(...pair)).join("، ");
  }
  function sessionData(p,today,task){
    const groups=hasUnit(p)?unitGroups(p):null;
    const order=groups?[...groups.keys()]:bounds(p).order;
    const done=new Set(p.repeat?p.done.filter(n=>today?.pages.has(n)):p.done);
    const coverage=readCoverage(p,null,true),seen=sharedProgress(p),dates=unitDates(p);
    const openEnded=p.dailyMinutes || p.anyAmount;
    const slots=p.until?dueDays(p,new Date((p.startDay||day(new Date()))+"T12:00:00")):0;
    const parts=[];
    const active=task.numbers || task.pending;
    const selected=task.selected || (p.repeat || p.manzil?order:
      p.policy==="spread" && !openEnded?[...order.filter(n=>done.has(n) && today?.pages.has(n)),...active]:active);
    const date=new Date(p.startDay+"T12:00:00");
    const dated=p.startDay && Number.isFinite(+date) && p.days!==0 && !p.repeat && !p.manzil && !openEnded && p.policy!=="spread";
    for(let i=0;i<order.length;){
      const width=p.repeat || p.manzil?order.length:openEnded?1:sessionWidth(p,order.length-i,slots-parts.length);
      const units=order.slice(i,i+width);
      let label="";
      if(dated){
        for(let j=0;j<7 && !onDay(p,date);j++)date.setDate(date.getDate()+1);
        label=weekdays[date.getDay()]+" · "+arabic(date.getDate())+"/"+arabic(date.getMonth()+1);
        date.setDate(date.getDate()+1);
      }
      parts.push({units,label,index:parts.length});
      i+=width;
    }
    // A redistributed session may span more than one original calendar slot.
    if(p.policy==="spread" && !openEnded && selected.length && task.due && !p.repeat && !p.manzil){
      const currentUnits=new Set(selected);
      const remaining=parts.map(part=>part.units.filter(n=>!currentUnits.has(n))).filter(units=>units.length);
      const at=remaining.findIndex(units=>units.some(n=>!done.has(n)));
      remaining.splice(at<0?remaining.length:at,0,selected);
      parts.length=0;
      remaining.forEach((units,index)=>parts.push({index,units,label:""}));
    }
    const anchor=active[0]??selected[0];
    const current=task.due && !p.archived?parts.find(part=>part.units.includes(anchor)):null;
    function entriesFor(units){
      const entries=[];
      const add=(page,keys,complete)=>{
        const part=coverage.get(page);
        for(const key of keys)entries.push({key,read:!!(complete || done.has(page) || seen?.has(key) || part?.part===1 || part?.byKey?.has(key))});
      };
      for(const n of units){
        if(groups)for(const [page,keys] of groups.get(n))add(page,keys,dates.has(n));
        else add(n,selectedKeys(p,n),false);
      }
      return entries;
    }
    return {parts,current,entriesFor,openEnded,selected};
  }
  function sessionMeter(parent,count,total,caption){
    const ratio=total?Math.min(1,count/total):0;
    const line=element("div");line.className="session-count";
    line.append(element("span",caption),element("strong",arabic(Math.round(ratio*100))+"٪"));
    const meter=element("progress");meter.className="session-progress";
    meter.max=total||1;meter.value=count;meter.setAttribute("aria-label",caption);
    parent.append(line,meter);
  }
  function sessionView(p,entries,name,back){
    openPanel(name,back,true);
    const hero=element("section");hero.className="goal-overview goal-session";
    const left=entries.filter(e=>!e.read),count=entries.length-left.length;
    hero.append(element("small",p.name),element("h3",entryRange(entries)));
    sessionMeter(hero,count,entries.length,"اكتملت "+arabic(count)+" من "+arabic(entries.length)+" · المتبقي "+arabic(left.length));
    const bar=element("div"),rows=element("div");
    bar.className="session-count";rows.className="session-verses";
    bar.append(element("h3","آيات الجلسة"));body.append(hero,bar,rows);
    let only=false;
    function draw(){
      rows.replaceChildren();
      pagedRows(only?left:entries,({key,read})=>{
        const verse=button("",()=>continuePlan(p.id,key),rows,"portion-verse");
        verse.disabled=!!p.archived;
        const mark=element("span",read?"✓":"");
        mark.className="portion-mark"+(read?" complete":"");
        mark.setAttribute("role","img");mark.setAttribute("aria-label",read?"مكتملة":"متبقية");
        const next=key===left[0]?.key;
        verse.classList.toggle("portion-next",next);
        verse.append(mark,element("strong",verseLabel(key)+(next?" · تابع من هنا":"")),element("p",Quran.verses[key]));
      },rows,32);
    }
    if(count && left.length){
      const filter=button("المتبقية فقط",()=>{
        only=!only;filter.textContent=only?"كل الآيات":"المتبقية فقط";
        filter.setAttribute("aria-pressed",String(only));draw();
      },bar,"session-filter");
      filter.setAttribute("aria-pressed","false");
    }
    draw();
  }
  function showPortions(p,plan,again){
    const {parts,current,entriesFor,openEnded}=plan;
    title(openEnded?"الآيات بحسب الصفحة":"جلسات الخطة");
    const list=element("div");list.className="goal-portions";body.append(list);
    // Keep today's session reachable even beyond the first batch.
    const ordered=current && current.index>=24?[current,...parts.filter(x=>x!==current)]:parts;
    pagedRows(ordered,part=>{
      const entries=entriesFor(part.units);
      if(!entries.length)return;
      const count=entries.filter(e=>e.read).length;
      const done=count===entries.length,active=part===current;
      const name=active?"ورد اليوم":openEnded?"صفحة "+arabic(part.units[0]):part.label || "الجلسة "+arabic(part.index+1);
      const card=button("",()=>sessionView(p,entries,name,again),list,"session-card");
      if(active)card.setAttribute("aria-current","true");
      const mark=element("span",done?"✓":arabic(part.index+1));
      mark.className="portion-mark"+(done?" complete":"");
      const caption=element("span");
      caption.append(element("strong",name),element("small",entryRange(entries)));
      const status=done?"مكتملة":count || active?arabic(count)+" من "+arabic(entries.length):
        current && part.index>current.index?"قادمة":"لم تبدأ";
      const arrow=element("span","‹");arrow.setAttribute("aria-hidden","true");
      card.append(mark,caption,element("small",status),arrow);
    },list,24);
  }
  function details(id,back){
    const a=data(),p=a.plans.find(x=>x.id===id);
    if(!p)return back();
    const again=()=>details(id,back);
    openPanel(p.name,back,true);
    const snapshot=goalSnapshot(a),live=snapshot.plans.find(x=>x.id===id)||p;
    const today=completedToday(snapshot).get(id);
    const task=portion(live,today),plan=sessionData(live,today,task);
    const hero=element("section");hero.className="goal-overview goal-session";
    const note=element("div");note.className="session-count";
    note.append(element("strong",task.due?"ورد اليوم":"راحة اليوم"),element("small",plan.current && !plan.openEnded?
      "الجلسة "+arabic(plan.current.index+1)+" من "+arabic(plan.parts.length):schedule(p)));
    hero.append(note,element("h3",p.name));
    if(task.due && plan.selected.length && !plan.openEnded && task.next!==null){
      const entries=plan.entriesFor(plan.selected);
      const read=entries.filter(e=>e.read).length;
      hero.append(element("p",entryRange(entries)));
      sessionMeter(hero,read,entries.length,"قرأت "+arabic(read)+" من "+arabic(entries.length)+" آية");
    }else hero.append(element("p",dailyText(live,task)));
    if(task.next!==null && task.late?.length){
      const missed=task.late.map(n=>hasUnit(p)?spanLabel(p.unit,n):"ص "+arabic(n));
      const past=element("details");
      past.append(element("summary","الفائت · "+arabic(missed.length)),element("p",missed.join("، ")));
      hero.append(past);
    }
    if(task.next!==null && task.expired && p.policy==="spread"){
      hero.append(element("p","انتهت المهلة · المتبقي "+arabic(task.remaining)+" صفحة. تابع القراءة أو مدّد الخطة."));
      button("تمديد الخطة",()=>editPlan(p,again),hero);
    }
    if(!p.archived){
      if(task.next===null && !p.repeat)button("بدء دورة جديدة",()=>restartGoal(id),hero,"primary");
      else button(task.next===null?"العودة للبداية":"متابعة من "+verseLabel(taskKey(live,task)),()=>continuePlan(id),hero,"primary");
    }
    body.append(hero);
    showPortions(live,plan,again);
    title("تقدّم الخطة");
    const meter=rangeMeter(live,today);
    body.append(meter,element("small",meter.getAttribute("aria-valuetext")));
    if(!p.repeat && !p.archived){
      const label=element("label","إعادة الهدف تلقائيًا بعد إتمامه");
      const toggle=element("input");
      label.className="feedback-option";toggle.type="checkbox";toggle.className="goal-auto-restart";
      toggle.checked=!!p.autoCycle;
      toggle.onchange=()=>{
        const current=data(),goal=current.plans.find(item=>item.id===id);
        if(!goal)return;
        const restart=toggle.checked && portion(goal).next===null;
        const changed={...(restart?nextCycle(goal):goal),autoCycle:toggle.checked};
        if(!store({...current,plans:current.plans.map(item=>item.id===id?changed:item)})){
          toggle.checked=!!goal.autoCycle;return;
        }
        if(restart){sharedPages.delete(id);if(current.active===id)audioPage=null;again();}
      };
      label.append(toggle);body.append(label);
    }
    if(!p.noManual)button("إضافة قراءة خارج التطبيق",()=>manual(id,again),row());
    if(p.cycles?.length){title("مرات الإتمام الأخيرة");info([...p.cycles].reverse().join(" · "));}
    title("الأيام السبعة الأخيرة");
    const week=element("div"),summary=element("section");
    week.className="goal-week";summary.className="goal-summary";
    summary.setAttribute("aria-live","polite");
    body.append(week,summary);
    const history=new Map(),durations=new Map(),sessions=new Map(),weekStart=since(new Date(),"week");
    for(const e of a.history){
      if(e.date<weekStart || e.plan!==id || (e.mode==="browse" && !p.browse))continue;
      const stamp=day(new Date(e.date));
      if(!history.has(stamp)){
        history.set(stamp,new Set());
        sessions.set(stamp,[]);
      }
      sessions.get(stamp).push(e);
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
      const status=count>=target?"مكتمل":count || sessions.has(stamp)?"جزئي":!scheduled?"راحة":offset?"فاتك":"اليوم";
      const text=[weekdays[date.getDay()],stamp,status,arabic(count)+" "+(p.dailyMinutes?"دقيقة":hasUnit(p)?unitNames[p.unit]:"صفحة")].join(" · ");
      const item=button("",()=>{
        for(const cell of week.children)cell.setAttribute("aria-pressed",String(cell===item));
        const label=text+(!p.dailyMinutes && durations.has(stamp)?" · "+arabic(durations.get(stamp))+" دقيقة":"");
        summary.replaceChildren(element("strong",label));
        const entries=sessions.get(stamp);
        if(!entries)return;
        const fmt=new Intl.DateTimeFormat("ar-IQ",{hour:"numeric",minute:"2-digit"});
        pagedRows(entries,e=>{
          const description=[modes[e.mode],range(e),e.partial?"جزئي":"",
            e.mode==="manual" && new Date(e.date).getHours()===0?"":fmt.format(e.date),
            e.minutes?arabic(e.minutes)+" دقيقة":"",e.count>1?"التكرار "+arabic(e.count):""];
          button(description.filter(Boolean).join(" · "),()=>jump(e.from),summary,"goal-day-entry");
        },summary,12,"goal-batch");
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
  function goalContents(open,title,subtitle){
    const name=element("span",title),detail=element("small",subtitle);
    name.className="goal-name";detail.className="goal-detail";
    open.append(name,detail);
  }
  function readCoverage(p,today,includeKeys=false,onlyPage=null){
    const partial=new Map();
    if(!validMasks(p,day(new Date())))return partial;
    const entries=onlyPage===null?Object.entries(p.readPages):[[onlyPage,p.readPages[onlyPage]]];
    for(const [id,value] of entries){
      if(!value)continue;
      const page=Number(id);
      if(today?.pages.has(page))continue;
      const keys=selectedKeys(p,page);
      if(!keys.length)continue;
      if(value==="*"){partial.set(page,{part:1,words:0,verses:keys.length});continue;}
      const raw=readBits(value),byKey=includeKeys || hasUnit(p)?new Map():null;
      let offset=0,words=0,verses=0,part=0;
      for(const key of keys){
        const n=wordCount(key);
        let count=0;
        for(let i=0;i<n;i++,offset++)if(raw.charCodeAt(offset>>3)&(1<<(offset&7)))count++;
        words+=count;
        if(count){verses++;part++;byKey?.set(key,1);}
      }
      if(words)partial.set(page,{part:part/keys.length,words,verses,byKey});
    }
    return partial;
  }
  function drawReading(line,open,p,allToday){
    const task=portion(p,allToday.get(p.id));
    const {count,target,next,due}=task;
    const total=next===null;
    const label=total ? (p.repeat?"تم اليوم":"تمت الخطة") : !due?"راحة":p.anyAmount?(count?"تم اليوم":"أي مقدار"):arabic(count)+" من "+arabic(target)+(p.dailyMinutes?" دقيقة":"");
    line.dataset.status=total || (due && count>=target)?"done":due?"active":"rest";
    const summary=dailyText(p,task);
    const today=allToday.get(p.id);
    const coverage=readCoverage(p,today);
    let pages=0,covered=0,words=0;
    for(const item of coverage.values()){
      pages+=item.part;
      covered+=item.verses;
      words+=item.words;
    }
    const partial=covered?" · آيات مقروءة "+arabic(covered):words?" · كلمات مقروءة "+arabic(words):"";
    let shown=count+pages;
    if(p.dailyMinutes)shown=today?.elapsed || 0;
    if(hasUnit(p) && (today?.pages.size || coverage.size)){
      shown=count;
      const dates=unitDates(p);
      for(const [n,parts] of unitGroups(p)){
        if(dates.has(n))continue;
        for(const [page,keys] of parts){
          const item=coverage.get(page);
          if(today?.pages.has(page) || item?.part===1)shown+=1/parts.size;
          else if(item?.byKey)for(const key of keys)shown+=(item.byKey.get(key)||0)/(keys.length*parts.size);
        }
      }
    }
    open.setAttribute("aria-label",p.name+"، "+p.kind+"، "+label+partial+"، "+summary+"، "+(total ? p.repeat?"العودة للبداية":"بدء دورة جديدة" :
      "متابعة من صفحة "+arabic(next)));
    if (data().active===p.id) open.setAttribute("aria-current","true");
    if(p.manzil)line.classList.add("goal-manzil");
    let subtitle=summary;
    if(!total && due && task.pending.length && !p.dailyMinutes && !p.anyAmount){
      const first=taskKey(p,task);
      const lastPage=task.pending.at(-1);
      const keys=selectedKeys(p,lastPage);
      const last=task.numbers?keys.filter(k=>unitNumber(p.unit,k)===task.numbers.at(-1)).at(-1):keys.at(-1);
      subtitle=verseRange(first,last||first)+" · "+label;
    }
    subtitle+=partial;
    open.dataset.next=next==null?"":String(next);
    let meter=open.querySelector("progress");
    if(!meter){
      goalContents(open,p.name,subtitle);
      meter=element("progress");
      meter.setAttribute("aria-hidden","true");
      open.append(meter);
    }else{
      open.querySelector(".goal-detail").textContent=subtitle;
    }
    meter.max=target || 1; meter.value=total ? meter.max : Math.min(shown,target);
    meter.classList.toggle("has-reading",!!(meter.value>0 || words || today?.pages.size));
    line.dataset.complete=String(total);
  }
  function goalLine(card,p,allToday) {
    const wrap=element("div"), line=element("div"), actions=element("div");
    line.className="goal-line"; actions.className="goal-actions";
    wrap.append(line,actions); card.append(wrap);
    line.dataset.plan=p.id;
    const open=button("",()=>line.dataset.complete==="true" && !p.repeat?restartGoal(p.id):continuePlan(p.id),line,"goal-open");
    drawReading(line,open,p,allToday);
    open.setAttribute("aria-description","اسحب لليسار للتعديل أو الأرشفة أو الحذف، ولليمين للإغلاق.");
    const tray=rowTray(wrap,open,actions);
    rowAction(line,"details","تفاصيل "+p.name,()=>details(p.id,showMenu));
    // Never pass an uncommitted live projection to a mutating action.
    const persisted=action=>()=>{
      const current=data().plans.find(plan=>plan.id===p.id);
      if(current)action(current,showMenu);
    };
    rowAction(actions,"edit","تعديل",persisted(editPlan));
    rowAction(actions,"archive","أرشفة",persisted(archivePlan));
    rowAction(actions,"delete","حذف",persisted(deletePlan));
    swipeActions(line,actions,null,null,target=>{
      const dest=target.parentElement;
      if(!wrap.isConnected || dest.parentElement!==card)return;
      const after=!!(wrap.compareDocumentPosition(dest)&Node.DOCUMENT_POSITION_FOLLOWING);
      if(movePlan(p.id,target.dataset.plan))card.insertBefore(wrap,after?dest.nextSibling:dest);
    },tray);
  }
  function movePlan(id,target){
    const current=data(),all=current.plans.slice();
    const from=all.findIndex(q=>q.id===id),to=all.findIndex(q=>q.id===target);
    if(from===to || from<0 || to<0 || all[from].archived || all[to].archived)return;
    all.splice(to,0,all.splice(from,1)[0]);
    return store({...current,plans:all}) && all;
  }
  function swipeActions(line,actions,expand,toggle,reorder,tray){
    let start, moved=false,hold,target;
    if(reorder){
      line.addEventListener("touchmove",e=>{
        if(start?.lifted && e.cancelable)e.preventDefault();
      },{passive:false});
      line.oncontextmenu=e=>e.preventDefault();
    }
    toggle?.addEventListener("pointerup",e=>{
      if(!line.contains(toggle) || !moved)finishTouchTap(e,toggle);
    });
    line.addEventListener("pointerdown",e=>{
      if (!e.isPrimary || e.button!==0) return;
      start={id:e.pointerId,x:e.clientX,y:e.clientY};
      if(reorder && !e.target.closest(".action-details")){
        // Keep a mouse release outside the row from arming a stale hold.
        const source=e.target.closest(".goal-open");
        if(source && e.isTrusted && e.pointerType==="mouse")source.setPointerCapture(e.pointerId);
        hold=setTimeout(()=>{
          if(!line.isConnected || !start || moved || document.hidden || panel.hidden)return;
          start.lifted=moved=true;
          invalidatePress();
          line.classList.add("goal-lifted");
          if(e.isTrusted && !line.hasPointerCapture(e.pointerId))line.setPointerCapture(e.pointerId);
        },440);
      }
      moved=false;
    });
    function reset(){
      clearTimeout(hold);
      target?.classList.remove("goal-drop");target=null;
      line.classList.remove("goal-lifted");
      start=null;
      line.style.removeProperty("transform");
    }
    line.addEventListener("pointercancel",()=>{reset();tray?.cancel();});
    line.addEventListener("lostpointercapture",e=>{
      if(e.target===line && e.pointerId===start?.id){reset();tray?.cancel();}
    });
    line.addEventListener("pointermove",e=>{
      if (start?.id!==e.pointerId) return;
      if(start.lifted){
        const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest(".goal-line");
        target?.classList.remove("goal-drop");
        target=dest && dest!==line && dest.closest(".today-card")===line.closest(".today-card")?dest:null;
        target?.classList.add("goal-drop");
        const edge=panel.getBoundingClientRect();
        if(e.clientY>edge.bottom-36)panel.scrollTop+=16;
        else if(e.clientY<edge.top+76)panel.scrollTop-=16;
        return;
      }
      const x=e.clientX-start.x, y=Math.abs(e.clientY-start.y);
      if(!moved){
        if(Math.max(Math.abs(x),y)<9)return;
        moved=true;
        if(y>=Math.abs(x))return reset();
        line.setPointerCapture(e.pointerId);
      }
      if(tray)return tray.drag(x);
      line.style.transform="translateX("+Math.max(-22,Math.min(22,x*.4))+"px)";
    });
    line.addEventListener("pointerup",e=>{
      if (start?.id!==e.pointerId) return;
      if(start.lifted){
        const dest=target;
        reset();
        if(dest && !document.hidden && !panel.hidden)reorder(dest);
        return;
      }
      const signed=e.clientX-start.x,dx=Math.abs(signed),dy=Math.abs(e.clientY-start.y);
      reset();
      if(tray)return tray.release(signed,dy);
      if (dx<24 || dx<1.2*dy) return;
      moved=true;
      expand(actions.hidden);
    });
    line.addEventListener("click",e=>{
      if (e.detail && moved) {
        e.preventDefault();
        e.stopPropagation();
      }
    },true);
  }
  let goalTimer;
  // History is replaced after a successful commit. Keep one derived summary
  // for the current local day, never a second copy of the session list.
  // Once details expire, retain only daily counters. Monthly totals
  // are independent and must not be increased again during compaction.
  function addDay(days,e){
    const key=day(new Date(e.date));
    const item=days[key]??=[0,0,0,0,0];
    if(!e.partial)item[0]+=(e.to-e.from+1)*(e.count||1);
    item[1]+=e.seconds || (e.minutes||0)*60;
    if(e.mode==="voice"){item[2]=1;item[3]+=e.verses||0;item[4]+=e.seconds|| (e.minutes||0)*60;}
  }
  function archiveDays(a,cutoff){
    let old=a.pastDays;
    for(const e of a.history)if(e.date<cutoff){
      if(old===a.pastDays)old={...old};
      const key=day(new Date(e.date));
      if(old[key]===a.pastDays?.[key] && old[key])old[key]=old[key].slice();
      addDay(old,e);
    }
    return old;
  }
  const recent=new WeakMap();
  function activitySummary(history){
    const stamp=day(new Date()),past=state.activity?.pastDays;
    const previous=recent.get(history);
    if(previous?.stamp===stamp && previous.past===past)return previous;
    const daily=Object.create(null);
    for(const e of history)addDay(daily,e);
    if(past)for(const [key,values] of Object.entries(past)){
      if(!daily[key])daily[key]=values;
      else daily[key]=values.map((n,i)=>i===2?Math.max(n,daily[key][i]):n+daily[key][i]);
    }
    const dates=Object.keys(daily).sort(),days=new Set(dates);
    let recited=0,engaged=0,spoken=0;
    let streak=0,longest=0,last=-Infinity,total=0;
    const earned={};
    for(const key of dates){
      const n=dayNumber(key),[pages,,voice]=daily[key];
      streak=n===last+1?streak+1:1;
      longest=Math.max(longest,streak);last=n;
      total+=pages;recited+=daily[key][3];engaged+=daily[key][1];spoken+=daily[key][4];
      if(voice)earned.voice??=key;
      if(total>=1)earned.first??=key;
      if(total>=100)earned.hundred??=key;
      if(total>=604)earned.volume??=key;
      if(streak>=3)earned.three??=key;
      if(streak>=7)earned.week??=key;
      if(streak>=30)earned.month??=key;
    }
    if(dayNumber(stamp)-last>1)streak=0;
    const [pages,seconds]=daily[stamp]||[0,0];
    const result={total,recited,engaged,spoken,stamp,pages,minutes:Math.floor(seconds/60),seconds,streak,longest,days,daily,earned,past};
    recent.set(history,result);
    return result;
  }
  function dashboardTabs(container,current){
    const tabs=element("nav");tabs.className="dashboard-tabs";
    tabs.setAttribute("aria-label","أقسام لوحة المتابعة");
    for(const [label,open] of [["الرئيسية",showMenu],["الأهداف",showPlans],
      ["الحفظ",()=>showProgress("memory")],["النشاط",activityBoard]]){
      const tab=button(label,()=>{if(current!==open)open();},tabs);
      if(open===current)tab.setAttribute("aria-current","page");
    }
    container.append(tabs);
  }
  function headingRow(parent,caption,action){
    const header=element("div");header.className="metric-heading";
    header.append(element("h3",caption));
    if(action)button("عرض الكل",action,header);
    parent.append(header);
    return header;
  }
  const milestones=[
    ["first","البداية","أتمّ صفحة واحدة","١"],
    ["voice","صوتك","سجّل نشاط تسميع صوتي","♫"],
    ["three","ثلاثة أيام","واصل القراءة ثلاثة أيام متتالية","٣"],
    ["week","أسبوع","واصل القراءة سبعة أيام متتالية","٧"],
    ["hundred","مئة صفحة","أتمّ مئة صفحة مع احتساب التكرار","١٠٠"],
    ["month","ثلاثون يومًا","واصل القراءة ثلاثين يومًا متتالية","٣٠"],
    ["volume","٦٠٤ صفحات","أتمّ ما يعادل ٦٠٤ صفحات مع احتساب التكرار","۞"]
  ];
  function badges(parent,stats,back,all=false){
    if(!all)headingRow(parent,"الإنجازات",()=>{
      showAwards(stats,back);
    });
    const list=element("div");list.className=all?"awards expanded":"awards";
    const detail=element("p");detail.setAttribute("role","status");detail.hidden=true;
    const ordered=[...milestones].sort(([a],[b])=>Number(!!stats.earned[b])-Number(!!stats.earned[a]));
    for(const [id,name,rule,icon] of ordered){
      const when=stats.earned[id];
      const b=button("",()=>{
        detail.hidden=false;
        detail.textContent=name+" · "+rule+" · "+(when?"تحقق في "+when:"لم يتحقق بعد");
        for(const item of list.children)item.setAttribute("aria-pressed",String(item===b));
      },list);
      b.dataset.earned=String(!!when);
      b.setAttribute("aria-label",name+" · "+rule+" · "+(when||"غير مكتسب"));
      b.append(element("b",icon),element("span",name));
      if(all && when)b.append(element("small",when));
    }
    parent.append(list,detail);
  }
  const timeLabel=seconds=>seconds>=3600?arabic(Math.floor(seconds/3600))+" س "+arabic(Math.floor(seconds%3600/60))+" د":
    seconds>=60?arabic(Math.floor(seconds/60))+" د "+arabic(seconds%60)+" ث":arabic(seconds)+" ث";
  function activityDates(count){
    const d=new Date();d.setHours(12,0,0,0);
    d.setDate(d.getDate()-count+1);
    return Array.from({length:count},()=>{const key=day(d);d.setDate(d.getDate()+1);return key;});
  }
  function calendar(parent,stats){
    const head=headingRow(parent,"متتبّع النشاط");
    const cursor=new Date();cursor.setDate(1);
    const month=element("strong"),grid=element("div");grid.className="month-grid";
    const prev=button("›",()=>{cursor.setMonth(cursor.getMonth()-1);draw();},head);
    prev.setAttribute("aria-label","الشهر السابق");
    head.append(month);
    const next=button("‹",()=>{cursor.setMonth(cursor.getMonth()+1);draw();},head);
    next.setAttribute("aria-label","الشهر التالي");
    parent.append(grid);
    function draw(){
      const today=new Date(),start=day(cursor);
      next.disabled=start.slice(0,7)>=stats.stamp.slice(0,7);
      prev.disabled=start.slice(0,7)<=day(new Date(since(today,"year"))).slice(0,7);
      month.textContent=cursor.toLocaleDateString("ar-IQ",{month:"short",year:"numeric"});
      grid.replaceChildren();
      for(const name of shortDays)grid.append(element("small",name));
      for(let i=0;i<cursor.getDay();i++)grid.append(element("i"));
      const d=new Date(cursor),cutoff=day(new Date(since(today,"year")));
      for(;d.getMonth()===cursor.getMonth();d.setDate(d.getDate()+1)){
        const key=day(d),entry=stats.daily[key];
        const b=button(arabic(d.getDate()),()=>showHistory({stamp:key,back:activityBoard}),grid);
        b.dataset.level=!entry?"0":entry[0]>=10?"3":entry[0]>=3?"2":"1";
        b.disabled=key>stats.stamp || key<cutoff;
        b.setAttribute("aria-label",key+(entry?" · "+arabic(entry[0])+" صفحة · "+timeLabel(entry[1]):""));
        if(key===stats.stamp)b.setAttribute("aria-current","date");
      }
    }
    draw();
  }
  function trend(stats,index,label){
    const head=headingRow(body,label);
    const period=element("select");
    period.setAttribute("aria-label","فترة "+label);
    for(const n of [3,7,14,30,90,365])period.add(new Option("آخر "+arabic(n)+(n<=7?" أيام":" يومًا"),String(n)));
    head.append(period);
    const chart=element("div");chart.className="trend-chart";
    const caption=element("span");caption.setAttribute("role","status");
    const box=element("section");box.className="trend-card";box.append(chart,caption);body.append(box);
    const show=n=>index?timeLabel(n):arabic(n)+" صفحة";
    period.onchange=()=>{
      chart.replaceChildren();
      const dates=activityDates(Number(period.value)),stride=Math.ceil(dates.length/7);
      const points=[];
      for(let i=0;i<dates.length;i+=stride){
        const slice=dates.slice(i,i+stride);
        const amount=slice.reduce((n,key)=>n+(stats.daily[key]?.[index]||0),0);
        points.push({amount,from:slice[0],to:slice.at(-1)});
      }
      const max=Math.max(1,...points.map(p=>p.amount));
      caption.textContent="المجموع · "+show(points.reduce((n,p)=>n+p.amount,0));
      for(const p of points){
        const text=(p.from===p.to?p.from:p.from+" إلى "+p.to)+" · "+show(p.amount);
        const b=button("",()=>{caption.textContent=text;},chart);
        b.setAttribute("aria-label",text);
        const line=element("i");line.style.height=(p.amount?Math.max(4,Math.round(p.amount/max*80)):2)+"px";
        b.append(line,element("small",arabic(Number(p.from.slice(-2)))+"/"+arabic(Number(p.from.slice(5,7)))));
      }
    };
    period.onchange();
  }
  function memoryKeys(){
    return state.review?.groups?.find(g=>g.id==="memory")?.keys || [];
  }
  function progressGrid(parent,stats,period=0){
    const grid=element("div");grid.className="progress-grid";
    const cutoff=period?activityDates(period)[0]:"";
    let {total,engaged,recited,spoken}=stats;
    if(cutoff){
      total=engaged=recited=spoken=0;
      for(const [key,[pages,t,,v,voice]] of Object.entries(stats.daily)){
        if(key<cutoff || key>stats.stamp)continue;
        total+=pages;engaged+=t;recited+=v;spoken+=voice;
      }
    }
    function tile(name,value,icon,go,percent){
      const b=button("",go,grid);
      b.append(element("span",icon),element("small",name),element("strong",value));
      if(percent!=null){
        const meter=element("progress");meter.max=100;meter.value=percent>100?percent%100||100:percent;
        meter.setAttribute("aria-label",name);b.append(meter);
      }
    }
    const pct=Math.round(total*10000/604)/100,mem=Math.round(memoryKeys().length*10000/allKeys.length)/100;
    tile("إتمام المصحف",arabic(pct)+"٪","۞",()=>showProgress("pages"),pct);
    if(!period)tile("المحفوظات",arabic(mem)+"٪","◈",()=>showProgress("memory"),mem);
    tile("وقت النشاط",timeLabel(engaged),"◷",()=>showActivity());
    tile("آيات سُمّعت",arabic(recited),"۝",()=>showHistory({back:activityBoard,source:"voice"}));
    if(parent===body){
      tile("وقت التسميع",timeLabel(spoken),"◉",()=>showHistory({back:activityBoard,source:"voice"}));
      tile("الإنجازات",arabic(Object.values(stats.earned).filter(d=>d>=cutoff).length),"★",()=>showAwards(stats,activityBoard));
    }
    parent.append(grid);
    return grid;
  }
  function showAwards(stats,back){
    openPanel("الإنجازات",back);badges(body,stats,back,true);
  }
  function showProgress(kind){
    const memory=kind==="memory",a=data(),stats=activitySummary(a.history);
    openPanel(memory?"تقدّم الحفظ":"إتمام المصحف",showMenu);
    if(!memory){
      info(arabic(stats.total)+" صفحة مكتملة مع التكرار في السجل · ما يعادل "+arabic(Math.floor(stats.total/604))+" ختمة من حيث المقدار.");
      info("التغطية أدناه للصفحات المختلفة في آخر عام. تكرار الصفحة لا يملأ موضع صفحة أخرى.");
      const seen=new Set();
      for(const e of a.history)if(!e.partial)for(let n=e.from;n<=e.to;n++)seen.add(n);
      bar("الصفحات المختلفة",seen.size,604);
      const map=element("div");map.className="page-map";body.append(map);
      let first=1;
      const more=button("عرض المزيد",()=>{
        const stop=Math.min(first+100,605);
        for(;first<stop;first++){
          const page=first,b=button(arabic(page),()=>jump(page),map);
          if(seen.has(page))b.dataset.score="clean";
          b.setAttribute("aria-label","صفحة "+arabic(page)+(seen.has(page)?" · مكتملة":""));
        }
        more.hidden=first>604;
      },row());
      more.click();return;
    }
    const keys=new Set(memoryKeys());
    info("بحسب الآيات التي حددتها في «محفوظاتي» داخل الاختبار.");
    bar("الآيات المحفوظة",keys.size,allKeys.length);
    button("تعديل محفوظاتي",()=>showReviewGroups(()=>showProgress("memory")),row());
    const counts=new Map();
    for(const key of keys){
      const id=key.split(":")[0];counts.set(id,(counts.get(id)||0)+1);
    }
    pagedRows(Object.entries(Quran.chapters),([id,name])=>{
      const count=counts.get(id)||0,size=chapterSizes.get(Number(id));
      const b=button(name+" · "+arabic(count)+" من "+arabic(size),()=>selectVerse(id+":1"),row(),"entry");
      const meter=element("progress");meter.max=size;meter.value=count;b.append(meter);
    });
  }
  function activityBoard(){
    cleanActivity();
    openPanel("النشاط",showMenu,true);
    dashboardTabs(body,activityBoard);
    const a=data(),stats=activitySummary(a.history);
    activityStrip(body,a,activityBoard);
    const sessions=button("",()=>showHistory({back:activityBoard}),row(),"entry session-index");
    sessions.append(element("strong","سجل الجلسات"),element("small",arabic(a.history.length)+" ملخّصًا"));
    badges(body,stats,activityBoard);
    calendar(body,stats);
    trend(stats,0,"الصفحات");trend(stats,1,"وقت النشاط");
    title("الإحصائيات");
    const tabs=element("div");tabs.className="metric-tabs";body.append(tabs);
    let grid;
    for(const [label,n] of [["اليوم",1],["أسبوع",7],["شهر",30],["عام",365],["الكل",0]]){
      const b=button(label,()=>{
        grid?.remove();grid=progressGrid(body,stats,n);
        tabs.after(grid);
        for(const item of tabs.children)item.setAttribute("aria-pressed",String(item===b));
      },tabs);
      if(!n)b.click();
    }
    info("تشمل الأوقات مدد الجلسات المسجّلة أو المُدخلة. يُحتسب عدد الآيات المكتملة في التسميع من هذا الإصدار.");
    button("تفاصيل جميع الأعوام",showActivity,row());
  }
  function activityStrip(container,a,back=showMenu){
    const stats=activitySummary(a.history);
    const strip=element("div");strip.className="goal-activity";
    const streak=button("",showActivity,strip,"goal-streak");
    streak.append(element("span","🔥"),element("strong",arabic(stats.streak)+" يوم"));
    streak.setAttribute("aria-label","السلسلة الحالية · "+arabic(stats.streak)+" يوم");
    const open=button("",()=>showHistory({back}),strip,"goal-calendar");
    const cursor=new Date();
    cursor.setDate(cursor.getDate()-3);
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
  let progressTimer;
  window.cancelGoals=()=>{clearTimeout(goalTimer);clearTimeout(progressTimer);progressTimer=null;};
  // Only a visible dashboard needs live progress. Preserve the row being
  // swiped and coalesce recognition bursts without saving extra sessions.
  window.queueGoalProgress=()=>{
    if(progressTimer || !body.querySelector(".today-card .goal-line"))return;
    progressTimer=setTimeout(()=>{
      progressTimer=null;
      if(panel.hidden || !activePassage || listener!=="active" || !visited.size)return;
      const projected=logVoice([...visited],[],activePassage.hidden,host?.audioTime?.() || 0,null,0,true);
      if(!projected)return;
      const today=completedToday(projected);
      const plans=new Map(projected.plans.map(p=>[p.id,p]));
      for(const line of body.querySelectorAll(".today-card .goal-line")){
        const p=plans.get(line.dataset.plan);
        if(p)drawReading(line,line.querySelector(".goal-open"),p,today);
      }
    },300);
  };
  window.refreshTodayCard=()=>{
    const card=body.querySelector(":scope > .today-card");
    if(card && !panel.hidden)todayCard(body,card);
  };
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
    const projected=goalSnapshot(a);
    const plans=(projected || a).plans.filter(p=>!p.archived && onDay(p,new Date()));
    if(plans.length){
      const today=completedToday(projected || a);
      planBatches(card,plans,p=>goalLine(card,p,today));
    }
    button("＋ إضافة خطة",()=>createGoal(showMenu),card,"goal-add");
    const stats=activitySummary(a.history);
    const summary=element("section");summary.className="dashboard-summary";
    summary.append(element("h3","التقدّم"));
    progressGrid(summary,stats);
    headingRow(summary,"النشاط",activityBoard);
    if(a.history.length){
      const e=a.history[0];
      const b=button("",()=>sessionDetails(e,showMenu),summary,"session-row");
      b.append(element("strong",summaryLabel(e)),element("small",new Date(e.date).toLocaleString("ar-IQ")+" · متابعة القراءة ‹"));
    }else button("＋ إضافة جلسة",()=>manual(a.active,showMenu),summary,"session-row");
    badges(summary,stats,showMenu);
    card.append(summary);
    if (previous) previous.replaceWith(card);
    else container.append(card);
    const now=new Date(), tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
    goalTimer=setTimeout(()=>{
      if (!panel.hidden && card.isConnected) {
        todayCard(container,card);
      }
    },tomorrow.getTime()-now.getTime()+100);
  }
  // The thin strip represents positions in the chosen range, including
  // non-adjacent and reverse-ordered portions, not just an overall percent.
  function rangeMeter(p,today){
    const {order,map}=bounds(p);
    const done=new Set(p.done.filter(n=>(!p.repeat || today?.pages.has(n)) && map.has(n)));
    const coverage=readCoverage(p,today);
    let extra=0;
    for(const [page,item] of coverage)if(!done.has(page))extra+=item.part;
    const meter=element("progress");
    meter.className="goal-range-track";
    if(done.size || extra)meter.classList.add("has-reading");
    meter.max=order.length;
    meter.value=done.size+extra;
    meter.setAttribute("aria-label",p.repeat?"إنجاز اليوم":"إنجاز النطاق");
    meter.setAttribute("aria-valuetext",arabic(done.size)+" من "+arabic(order.length)+" صفحة"+(extra?" وقراءة إضافية":""));
    if((done.size || extra) && done.size<order.length){
      const stops=[],pct=x=>(100*x/order.length).toFixed(4)+"%";
      let start=0;
      for(let n=1;n<=order.length;n++){
        if(n<order.length && !coverage.has(order[start]) && !coverage.has(order[n]) && done.has(order[start])===done.has(order[n]))continue;
        const part=done.has(order[start])?1:coverage.get(order[start])?.part||0;
        const edge=start+part*(n-start);
        if(part)stops.push("#2acb81 "+pct(start)+" max("+pct(edge)+",calc("+pct(start)+" + 2px))");
        if(part<1)stops.push("var(--trim) "+pct(edge)+" "+pct(n));
        start=n;
      }
      meter.style.setProperty("--range","linear-gradient(to left,"+stops.join(",")+")");
      meter.style.setProperty("--fill","transparent");
    }
    return meter;
  }
  function showPlans(visibleRows) {
    openPanel("الخطط والختمات", showMenu,true);
    dashboardTabs(body,showPlans);
    const a = data();
    button("＋ بدء هدف جديد", () => createGoal(showPlans), row(),"goal-start-new");
    title("الأهداف النشطة");
    info("اسحب الهدف يمينًا أو يسارًا لعرض خياراته، واسحب المقبض لترتيبه.");
    const plans=a.plans.filter(p=>!p.archived),date=new Date();
    const today=a.plans.some(p=>p.repeat && !p.archived)?completedToday(a):null;
    function move(id,target){
      const all=movePlan(id,target);
      if(all){
        const to=all.findIndex(q=>q.id===id);
        // Preserve the user's expanded batches when reordering a long list.
        // Ensure the moved card stays reachable across a batch boundary.
        const y=panel.scrollTop,visible=new Map();
        for(const el of body.querySelectorAll(".goal-list-card")){
          const due=el.dataset.group==="true";
          visible.set(due,(visible.get(due)||0)+1);
        }
        const due=onDay(all[to],date),position=all.filter(q=>!q.archived && onDay(q,date)===due).indexOf(all[to]);
        visible.set(due,Math.max(position+1,visible.get(due)||0));
        showPlans(visible);
        panel.scrollTop=y;
        const placed=[...body.querySelectorAll(".goal-list-card")].find(el=>el.dataset.id===id);
        placed?.querySelector(".goal-tools").focus({preventScroll:true});
        placed?.scrollIntoView({block:"nearest"});
      }
    }
    function appendPlan(p,list){
      const active = p.id === a.active;
      const card=element("section");card.className="goal-list-card";body.append(card);
      const position=list.indexOf(p);
      card.dataset.group=String(onDay(p,date));
      card.dataset.id=p.id;
      const toggle=button("",()=>expand(tools.hidden),card,"goal-tools");
      toggle.setAttribute("aria-label","خيارات "+p.name);
      const icon=element("span");
      icon.className="goal-date-icon";
      icon.setAttribute("aria-hidden","true");
      icon.textContent=p.until && day(date)>p.until && p.done.length<bounds(p).order.length?"!":"•";
      if(icon.textContent==="!")icon.classList.add("goal-late");
      toggle.append(icon);
      const item=button("",()=>details(p.id,showPlans),card,"goal-view");
      item.setAttribute("aria-label","تفاصيل "+p.name);
      if(active)item.setAttribute("aria-current","true");
      const arrow=element("span","‹");arrow.setAttribute("aria-hidden","true");
      item.append(element("strong",p.name),element("small",goalSummary(p)),arrow);
      card.append(rangeMeter(p,today?.get(p.id)));
      const tools=element("div");tools.hidden=true;body.append(tools);
      function expand(visible){
        tools.hidden=!visible;
        toggle.setAttribute("aria-expanded",String(visible));
        if(visible)tools.scrollIntoView({block:"nearest"});
      }
      expand(false);
      swipeActions(item,tools,expand,toggle);
      if(list.length>1){
        let drag=null,until=0;
        const reset=()=>{
          drag?.target?.classList.remove("goal-drop");
          drag=null;
        };
        toggle.onpointerdown=e=>{
          if(!e.isPrimary || e.button!==0)return;
          drag={id:e.pointerId,y:e.clientY};
          toggle.setPointerCapture(e.pointerId);
        };
        toggle.onpointermove=e=>{
          if(drag?.id!==e.pointerId || Math.abs(e.clientY-drag.y)<10 && !drag.moved)return;
          drag.moved=true;
          const target=document.elementFromPoint(e.clientX,e.clientY)?.closest(".goal-list-card");
          drag.target?.classList.remove("goal-drop");
          drag.target=target!==card && target?.dataset.group===card.dataset.group ? target:null;
          drag.target?.classList.add("goal-drop");
        };
        toggle.onpointercancel=toggle.onlostpointercapture=reset;
        toggle.onpointerup=e=>{
          if(drag?.id!==e.pointerId)return;
          if(drag.moved)until=performance.now()+500;
          const target=drag.target;
          reset();
          if(target)move(p.id,target.dataset.id);
        };
        toggle.addEventListener("click",e=>{
          if(e.detail && performance.now()<until)e.stopImmediatePropagation();
        },true);
        const order=row();tools.append(order);
        button("نقل لأعلى",()=>move(p.id,list[position-1]?.id),order).disabled=position===0;
        button("نقل لأسفل",()=>move(p.id,list[position+1]?.id),order).disabled=position===list.length-1;
      }
      const line = row();tools.append(line);
      button(active ? "إيقاف التتبع" : "تفعيل", () => {
        if (store({...data(),active:active ? "" : p.id})) showPlans();
      },line);
      button("متابعة",()=>continuePlan(p.id),line);
      button("تعديل", () => editPlan(p),line).setAttribute("aria-label","تعديل " + p.name);
      button("أرشفة",()=>archivePlan(p,showPlans),line);
      button("حذف",()=>deletePlan(p,showPlans),line);
      if(!p.noManual){
        const extra=row();tools.append(extra);
        button("إضافة قراءة",()=>manual(p.id,showPlans),extra).setAttribute("aria-label","إضافة قراءة إلى "+p.name);
      }
    }
    for(const due of [true,false]){
      title(due?"أهداف اليوم":"الأهداف القادمة");
      const list=plans.filter(p=>onDay(p,date)===due);
      if(!list.length){
        const empty=element("p",due?"لا توجد أهداف لليوم.":"لا توجد أهداف قادمة.");
        empty.className="goal-no-items";body.append(empty);
      }else {
        const size=visibleRows instanceof Map?Math.max(24,visibleRows.get(due)||0):24;
        pagedRows(list,p=>appendPlan(p,list),body,size,"goal-batch");
      }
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
      const prior=a.plans.find(x=>x.id===id);
      if(prior?.readDay===day(new Date()) && prior.startDay===p.startDay){
        p.readDay=prior.readDay;p.readPages=prior.readPages;
      }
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
    name.placeholder="اختياري";name.maxLength=60;
    const kind=field("النية",kinds.includes(source.kind)?source.kind:"",
      "select",[...kinds.map(k=>[k,k]),["","نوع آخر"]]);
    function pair(...labels){
      const group=element("div");group.className="goal-pair";
      labels[0].before(group);group.append(...labels);return group;
    }
    pair(name.parentElement,kind.parentElement).classList.add("goal-setup");
    const custom=field("النوع المخصص",kind.value?"":source.kind || "");
    custom.maxLength=40;
    const list=element("div");list.className="goal-ranges";body.append(list);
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
          if(u==="p")input.addEventListener("input",preview);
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
    const amount=field("طريقة التقسيم",source.dailyMinutes?"minutes":source.repeat?"repeat":source.until?(source.duration?"duration":"flex"):source.anyAmount?"any":hasUnit(source)?source.unit:"fixed","select",[
      ["duration","حسب المدة"],["fixed","صفحات يوميًا"],["minutes","دقائق يوميًا"],
      ["s","سور يوميًا"],["j","أجزاء يوميًا"],["h","أحزاب يوميًا"],
      ["flex","تاريخ الإتمام"],["repeat","تكرار النطاق"],["any","أي مقدار"]]);
    const daily=field("صفحات في اليوم",source.daily || 1,"digits");
    const minutes=field("دقائق لكل جلسة",source.dailyMinutes||10,"digits");
    minutes.maxLength=4;
    minutes.oninput=()=>{minutes.value=minutes.value.replace(/[^0-9٠-٩۰-۹]/g,"").slice(0,4);preview();};
    const until=field("تاريخ الإتمام",source.until || "","date");
    until.min=day(new Date());
    const weeks=!source.duration || (source.weeks && source.duration%7===0);
    const length=field("المدة",weeks?(source.duration||7)/7:source.duration,"digits");
    const duration=field("الوحدة",weeks?"weeks":"days","select",[["days","أيام"],["weeks","أسابيع"]]);
    const period=pair(length.parentElement,duration.parentElement);
    period.className="goal-duration custom";
    pair(amount.parentElement,daily.parentElement,minutes.parentElement,until.parentElement,period);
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
    pair(timing.parentElement,memory.parentElement);
    const policy=field("عند تأخر الورد",source.policy||"hold","select",
      Object.entries(policies).map(([key,[label]])=>[key,label]));
    const hint=element("small");
    policy.parentElement.append(hint);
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
      period.hidden=amount.value!=="duration";
      minutes.parentElement.hidden=amount.value!=="minutes";
      const unit=amount.value==="fixed"?"p":amount.value;
      daily.parentElement.hidden=!units[unit];
      if(units[unit])daily.parentElement.firstChild.textContent=units[unit]+" في اليوم";
      until.parentElement.hidden=amount.value!=="flex";
      days.hidden=timing.value!=="days";
      browse.parentElement.hidden=listen.parentElement.hidden=memory.checked;
      policy.parentElement.hidden=["repeat","minutes","any"].includes(amount.value);
      hint.textContent=policies[policy.value][1];
      strict.parentElement.hidden=amount.value==="repeat" || (!policy.parentElement.hidden && policy.value==="calendar");
      if(!policy.parentElement.hidden && policy.value==="spread")rounding.parentElement.hidden=true;
      autoCycle.parentElement.hidden=amount.value==="repeat";
      preview();
    }
    const summary=element("p");summary.className="goal-summary";body.append(summary);
    const previewList=element("details");previewList.className="goal-options";body.append(previewList);
    const previewHead=element("summary","معاينة الخطة");previewList.append(previewHead);
    previewList.ontoggle=()=>{if(previewList.open)drawSessions();};
    function drawSessions(){
      const p=draft();previewList.replaceChildren(previewHead);
      if(p.error || p.dailyMinutes || p.anyAmount)return;
      let unitsList=hasUnit(p)?[...unitGroups(p).keys()]:bounds(p).order;
      if(p.duration && p.done.length){
        const completed=new Set(p.done);
        unitsList=unitsList.filter(n=>!completed.has(n));
      }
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
      if(!policy.parentElement.hidden)p.policy=policy.value;
      if(!strict.parentElement.hidden && strict.checked)p.strict=true;
      if(!autoCycle.parentElement.hidden && autoCycle.checked)p.autoCycle=true;
      if(source.cycles)p.cycles=source.cycles;
      if(source.cycleStart)p.cycleStart=source.cycleStart;
      if(!p.kind || p.kind.includes("|"))return {error:"أدخل نوعًا دون الرمز |."};
      if(!p.days && timing.value==="days")return {error:"حدد يومًا واحدًا على الأقل."};
      if(amount.value==="fixed" || ["s","j","h"].includes(amount.value)){
        if(amount.value!=="fixed")p.unit=amount.value;
        p.daily=numeric(daily);
        const limit=hasUnit(p)?unitGroups(p).size:order.length;
        if(!valid(p.daily) || p.daily>limit)return {error:"اختر عددًا من ١ إلى "+arabic(limit)+"."};
      }else if(amount.value==="flex" || amount.value==="duration"){
        if(amount.value==="duration"){
          if(!p.days)return {error:"اختر أيام القراءة لتقسيم المدة."};
          if(duration.value==="weeks")p.weeks=true;
          p.duration=numeric(length)*(p.weeks?7:1);
          if(!Number.isInteger(p.duration) || p.duration<1 || p.duration>999)
            return {error:p.weeks?"اختر مدة من ١ إلى ١٤٢ أسبوعًا.":"اختر مدة من ١ إلى ٩٩٩ يومًا."};
          // Renaming an existing goal must never postpone its deadline.
          if(old?.duration===p.duration && old.until>=day(new Date()))p.until=old.until;
          else{
            const end=new Date();end.setHours(12,0,0,0);
            end.setDate(end.getDate()+p.duration-1);p.until=day(end);
          }
        }else{
          if(!until.value || until.value<day(new Date()))return {error:"حدد تاريخًا من اليوم فصاعدًا."};
          p.until=until.value;
        }
        if(!p.duration && p.policy!=="spread" && rounding.value!=="up")p.rounding=rounding.value;
        if(!dueDays(p,new Date()))return {error:"حدد يومًا للقراءة قبل انتهاء المهلة."};
      }else if(amount.value==="minutes"){
        p.dailyMinutes=numeric(minutes);
        if(!Number.isInteger(p.dailyMinutes) || p.dailyMinutes<1 || p.dailyMinutes>1440)
          return {error:"اختر مدة من دقيقة واحدة إلى ١٤٤٠ دقيقة."};
        if(!manualCredit.checked && !voice.checked)return {error:"فعّل التسميع أو إضافة الجلسات لتسجيل الدقائق."};
      }else if(amount.value==="repeat")p.repeat=true;
      else p.anyAmount=true;
      if(p.duration && old)p.done=retained(p,old.done);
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
      const {target,size,remaining}=portion(p);
      const count=p.duration?dueDays(p,new Date()):0;
      summary.textContent=(p.duration?(remaining?(p.done.length?"المتبقي ":"")+arabic(remaining)+" صفحة ÷ "+arabic(count)+(count>=3 && count<=10?" أيام قراءة · ":" يوم قراءة · ")+
        arabic(target)+" صفحة "+(remaining%count?"في أول يوم":"يوميًا")+" · حتى "+p.until:"اكتمل النطاق"):
        goalSummary(p)+" · "+arabic(size)+" صفحة")+
        (decode(p.ranges).some(r=>r.u==="s" && r.a>r.b)?" · ترتيب السور معكوس":"")+
        (hasUnit(p)?" · يُحتسب من كل "+unitNames[p.unit]+" ما يقع ضمن النطاق فقط.":"")+
        (p.until && !p.duration?" · الورد الأول "+arabic(target)+" صفحة":"");
    }
    daily.oninput=()=>{daily.value=daily.value.replace(/[^0-9٠-٩۰-۹]/g,"").slice(0,3);preview();};
    length.addEventListener("input",preview);
    policy.onchange=duration.onchange=until.onchange=timing.onchange=amount.onchange=memory.onchange=controls;
    custom.oninput=preview;
    advanced.addEventListener("change",preview);
    kind.onchange=()=>{memory.checked=["حفظ جديد","مراجعة الحفظ القديم"].includes(kind.value);controls();};
    controls();
    function retained(p,done){
      // Different surahs can share one page. Retain credit only if all the
      // verses now required on that page were already covered by the goal.
      return done.filter(n=>{
        if(!bounds(p).map.has(n))return false;
        if(p.ranges===old.ranges)return true;
        const before=new Set(selectedKeys(old,n));
        return selectedKeys(p,n).every(key=>before.has(key));
      });
    }
    button("حفظ",()=>{
      const p=draft();if(p.error)return notice(p.error);
      const a=data();p.id=old?.id || Date.now().toString(36);
      const prior=old && a.plans.find(item=>item.id===old.id);
      const done=prior?.done || [];
      if(prior && validMasks(prior,day(new Date())) && prior.memory===p.memory && prior.ranges===p.ranges){
        p.readDay=prior.readDay;p.readPages=prior.readPages;
      }
      p.done=retained(p,done);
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
    const part=element("details");
    part.className="goal-options manual-verses";
    part.append(element("summary","تحديد آيات من الصفحة"));
    const first=field("من آية","","select"),last=field("إلى آية","","select");
    part.append(first.parentElement,last.parentElement);
    body.append(part);
    function refreshPart(){
      const p=a.plans.find(x=>x.id===plan.value),n=numeric(from);
      part.open=false;
      part.hidden=!p || date.value!==day(new Date()) || !valid(n) || n!==numeric(to);
      first.replaceChildren();last.replaceChildren();
      if(part.hidden)return;
      const keys=selectedKeys(p,n);
      part.hidden=keys.length<2;
      if(part.hidden)return;
      first.add(new Option("كل الصفحة",""));
      for(const key of keys){
        const text=verseLabel(key);
        first.add(new Option(text,key));last.add(new Option(text,key));
      }
      last.disabled=true;
    }
    first.onchange=()=>{
      last.disabled=!first.value;
      if(first.value)last.value=first.value;
    };
    for(const input of [from,to])input.addEventListener("input",refreshPart);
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
    plan.addEventListener("change",refreshPart);
    date.onchange=()=>{if(a.plans.find(x=>x.id===plan.value)?.manzil)plan.onchange();refreshPart();};
    plan.onchange();refreshPart();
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
      let masks=null;
      if(p && first.value && !part.hidden){
        if(entry.from!==entry.to || date.value!==day(now))return notice("حدّد صفحة واحدة من قراءة اليوم.");
        const keys=selectedKeys(p,entry.from),lo=keys.indexOf(first.value),hi=keys.indexOf(last.value);
        if(lo<0 || hi<lo)return notice("تحقّق من ترتيب الآيات.");
        const prior=readBits(validMasks(p,date.value) && p.readPages[entry.from]);
        const bits=[];
        let offset=0,full=true;
        keys.forEach((key,i)=>{
          const n=wordCount(key);
          for(let j=0;j<n;j++,offset++){
            const byte=offset>>3,flag=1<<(offset&7);
            if((i>=lo && i<=hi) || (prior.charCodeAt(byte)&flag))bits[byte]=(bits[byte]||0)|flag;
            else full=false;
          }
        });
        entry.verses=hi-lo+1;
        entry.partial=!full;
        if(!full)masks=new Map([[entry.from,btoa(String.fromCharCode(...bits))]]);
      }
      if (record([entry],null,null,masks)) {back(); notice("حُفظت القراءة.");}
    },row(),"primary");
  }
  function summaryLabel(e){
    return [modes[e.mode],e.partial?"جزئي":"",range(e),e.verses?arabic(e.verses)+" آية":"",
      e.seconds||e.minutes?timeLabel(e.seconds||e.minutes*60):"",e.count>1?"التكرار "+arabic(e.count):""].filter(Boolean).join(" · ");
  }
  function sessionDetails(e,back){
    openPanel("تفاصيل الجلسة",back);
    title(summaryLabel(e));
    info(new Date(e.date).toLocaleString("ar-IQ"));
    const plan=data().plans.find(p=>p.id===e.plan);
    if(plan)button(plan.name,()=>details(plan.id,()=>sessionDetails(e,back)),row());
    if(e.recording){
      const items=recordingList();
      const item=items?.find(r=>r.id===e.recording);
      if(item){
        panel.dataset.audio="true";
        audioCard(item,body,()=>sessionDetails(e,back));
        button("إيقاف الصوت",()=>host?.audio?.("stop","",0),row());
      }else info(items?"لم يعد صوت هذه الجلسة ضمن التسجيلات المتاحة على هذا الجهاز.":"تعذّرت قراءة التسجيلات.");
    }
    button("متابعة القراءة · ص "+arabic(e.to),()=>jump(e.to),row(),"primary");
    if(e.from!==e.to)button("بداية المقطع",()=>jump(e.from),row());
  }
  function showHistory(options={}) {
    cleanActivity();
    const back=options.back || showMenu;
    openPanel("سجل القراءة",back);
    const a=data(),head=element("div");head.className="metric-heading";body.append(head);
    const count=element("strong");head.append(count);
    const add=button("＋",()=>manual(a.active,reopen),head);
    add.setAttribute("aria-label","إضافة جلسة");
    const tabs=element("div");tabs.className="metric-tabs";body.append(tabs);
    let tab=options.tab||"all",audio;
    for(const [id,label] of [["all","الجميع"],["audio","التسجيلات"],["errors","الأخطاء"]]){
      const b=button(label,()=>{tab=id;refresh();},tabs);b.dataset.id=id;
    }
    const mode=field("المصدر",options.source||"","select",[["","الجميع"],...Object.entries(modes)]);
    const period=field("الفترة",options.stamp?"day":options.period||"","select",[["","كل السجل"],["today","اليوم"],["week","آخر سبعة أيام"],["month","آخر شهر"],["year","آخر عام"],["day","يوم محدد"]]);
    const picked=field("اختر اليوم",options.stamp||day(new Date()),"date");
    picked.max=day(new Date());picked.min=day(new Date(since(new Date(),"year")));
    const hint=element("small");body.append(hint);
    const list=element("div");list.className="stack session-list";body.append(list);
    function reopen(){showHistory({tab,back,source:mode.value,period:period.value,stamp:period.value==="day"?picked.value:""});}
    function refresh(){
      list.replaceChildren();
      if(panel.dataset.audio==="true" && listener==="idle")host?.audio?.("stop","",0);
      delete panel.dataset.audio;
      for(const b of tabs.children)b.setAttribute("aria-pressed",String(b.dataset.id===tab));
      picked.parentElement.hidden=period.value!=="day";
      mode.parentElement.hidden=tab!=="all";
      const cutoff=period.value?since(new Date(),period.value):0;
      const inPeriod=e=>period.value==="day"?day(new Date(e.date))===picked.value:e.date>=cutoff;
      if(tab==="audio"){
        panel.dataset.audio="true";audio??=recordingList();
        const items=audio?.filter(inPeriod)||[];
        count.textContent=arabic(items.length)+" تسجيل";
        hint.textContent="آخر ١٠٠ تسجيل على هذا الجهاز";
        if(items.length)button("إيقاف التشغيل",()=>host?.audio?.("stop","",0),list);
        else list.append(element("p",audio?"لا توجد تسجيلات هنا.":"تعذّرت قراءة التسجيلات."));
        pagedRows(items,item=>audioCard(item,list,reopen),list,15);return;
      }
      if(tab==="errors"){
        const errors=state.errors.filter(inPeriod).reverse();
        count.textContent=arabic(errors.length)+" أخطاء";
        hint.textContent="آخر ١٠ أخطاء مؤكدة";
        if(!errors.length)list.append(element("p","لا توجد أخطاء لهذه الفترة."));
        for(const e of errors){
          const b=button("",()=>showErrors(e.recording||"",reopen,e),list,"session-row");
          b.append(element("strong",verseLabel(e.key)),element("span",describeError(e)),element("small",new Date(e.date).toLocaleString("ar-IQ")));
        }
        return;
      }
      const matches=a.history.filter(e=>(!mode.value || e.mode===mode.value) && inPeriod(e));
      count.textContent=arabic(matches.length)+" ملخّصًا";
      hint.textContent="سجل عام واحد · تُجمع القراءات المتشابهة في اليوم نفسه";
      const plans=new Map(a.plans.map(p=>[p.id,p.name]));
      if(!matches.length)list.append(element("p","لا توجد قراءات لهذه الفترة."));
      pagedRows(matches,e=>{
        const b=button("",()=>sessionDetails(e,reopen),list,"session-row");
        b.append(element("strong",plans.get(e.plan)||e.kind),element("span",summaryLabel(e)),element("small",new Date(e.date).toLocaleString("ar-IQ")+" · تفاصيل ‹"));
      },list);
    }
    window.refreshRecordings=()=>{audio=null;if(tab==="audio")refresh();};
    picked.onchange=period.onchange=mode.onchange=refresh;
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
