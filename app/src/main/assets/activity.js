"use strict";

// Dates use the reader's local civil day, including across DST and leap years.
(() => {
  const modes = {voice: "تسميع صوتي", browse: "تصفح", manual: "قراءة مضافة"};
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
    const plans = a.plans.map(p => ({...p, done: [...p.done]}));
    const added = [];
    for (const e of entries) {
      if (!valid(e.from) || !valid(e.to) || e.from > e.to) return false;
      const p = plans.find(x => x.id === e.plan && !x.archived);
      const kind = p?.kind || e.kind || (e.mode === "voice" ? "تلاوة" : "قراءة");
      const key = [day(new Date(e.date)).slice(0, 7), e.mode, kind, e.plan].join("|");
      totals[key] = (totals[key] || 0) + e.to - e.from + 1;
      added.push({...e, kind});
      // A page visit is activity, but doesn't certify completion of a plan.
      if (p && !e.partial && e.mode !== "browse") {
        const done = new Set(p.done);
        for (let i = Math.max(e.from, p.from); i <= Math.min(e.to, p.to); i++) if(!completed || completed.includes(i)) done.add(i);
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
    return store({...a, plans, totals, history});
  }
  function trackedPage(a,page) {
    return a.plans.find(p=>p.id===a.active && !p.archived && p.from<=page && p.to>=page)?.id || "";
  }
  function logBrowse(page) {
    return record([{mode:"browse", date:Date.now(), plan:trackedPage(data(),page), from:page, to:page}]);
  }
  function logVoice(pages,completed) {
    const sorted = [...new Set(pages)].filter(valid).sort((x,y) => x-y);
    const entries = [], date = Date.now(), a = data();
    for (const page of sorted) {
      const last = entries[entries.length-1];
      const partial = !completed?.includes(page), plan = trackedPage(a,page);
      if (last && last.plan===plan && last.partial===partial && page === last.to+1) last.to++;
      else entries.push({mode:"voice", date, plan, from:page, to:page, partial});
    }
    return entries.length > 0 && record(entries,completed);
  }
  function showBookmarks(back=showMenu) {
    const reopen=()=>showBookmarks(back);
    openPanel("العلامات المحفوظة", back);
    title("علامات القراءة");
    const keysHere=pageMap()[state.page];
    const key = keysHere.includes(state.selection)?state.selection:keysHere[0];
    if (!state.marks.includes(key)) button("حفظ موضعي · " + verseLabel(key), () => {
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
        for (const key of allKeys) {
          if (key.startsWith(surah.value+":") && !existing.has(key)) keys.push(key);
        }
      }
      if (previous) delete lists[previous];
      if (commit({lists:{...lists,[id]:keys}})) back();
    },row(),"primary");
  }
  // Daily credit counts distinct completed pages, not visits or partial audio.
  function completedToday(a) {
    const byPlan = new Map(), midnight = new Date();
    const start = midnight.setHours(0,0,0,0);
    const end = midnight.setDate(midnight.getDate()+1);
    for (const e of a.history) {
      if (!e.plan || e.mode === "browse" || e.partial || !(e.date>=start && e.date<end)) continue;
      if (!byPlan.has(e.plan)) byPlan.set(e.plan, new Set());
      const pages = byPlan.get(e.plan);
      for (let n=e.from;n<=e.to;n++) pages.add(n);
    }
    return byPlan;
  }
  function portion(p, pages) {
    const done = new Set(p.done);
    let count = 0, next = null;
    for (let n=p.from;n<=p.to;n++) {
      if (done.has(n) && pages?.has(n)) count++;
      if (next === null && !done.has(n)) next = n;
    }
    const target = Math.max(0,Math.min(p.daily || 1, p.to-p.from+1-done.size+count));
    return {count, target, next};
  }
  function continuePlan(id) {
    const a = data(), p = a.plans.find(x=>x.id===id && !x.archived);
    if (!p) return showMenu();
    if (store({...a,active:id})) jump(portion(p).next ?? p.from);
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
    if (store({...a,active:a.active===p.id ? "" : a.active,plans:a.plans.filter(x=>x.id!==p.id)})) back();
  }
  function planBatches(parent,plans,append){
    pagedRows(plans,append,parent,24,"goal-batch");
  }
  function showArchive(back) {
    openPanel("أرشيف الخطط",back,true);
    const archived=data().plans.filter(p=>p.archived);
    if (!archived.length) info("لا توجد خطط مؤرشفة.");
    const refresh=()=>showArchive(back);
    planBatches(body,archived,p=>{
      title(p.name);
      info(p.kind + " · " + range(p));
      bar("الإنجاز",p.done.length,p.to-p.from+1);
      const actions=row();
      button("استعادة",()=>archivePlan(p,refresh),actions);
      button("حذف",()=>deletePlan(p,refresh),actions);
    });
  }
  function goalLine(card,p,allToday) {
    const wrap=element("div"), line=element("div"), actions=element("div");
    line.className="goal-line"; actions.className="goal-actions";
    wrap.append(line,actions); card.append(wrap);
    const {count,target,next}=portion(p,allToday.get(p.id));
    const total=next===null;
    const label=total ? "تمت الخطة" : arabic(count)+" / "+arabic(target);
    const open=button("",()=>continuePlan(p.id),line,"goal-open");
    open.setAttribute("aria-label",p.name+"، "+p.kind+"، "+(total ? "تمت الخطة، العودة للبداية" :
      "إنجاز اليوم "+arabic(count)+" من "+arabic(target)+"، متابعة من صفحة "+arabic(next)));
    if (data().active===p.id) open.setAttribute("aria-current","true");
    const name=element("span",p.name), score=element("bdi",label);
    name.className="goal-name"; score.className="goal-score"; score.dir=total ? "rtl" : "ltr";
    const meter=element("progress");
    meter.max=target || 1; meter.value=total ? meter.max : Math.min(count,target);
    meter.setAttribute("aria-hidden","true");
    open.append(name,score,meter);
    const toggle=button("⋯",()=>expand(actions.hidden),line,"goal-more");
    toggle.setAttribute("aria-label","خيارات "+p.name);
    function expand(visible) {
      actions.hidden=!visible;
      toggle.setAttribute("aria-expanded",String(visible));
    }
    expand(false);
    button("تعديل",()=>editPlan(p,showMenu),actions);
    button("أرشفة",()=>archivePlan(p,showMenu),actions);
    button("حذف",()=>deletePlan(p,showMenu),actions);
    button("إضافة قراءة",()=>manual(p.id,showMenu),actions);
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
  window.cancelGoals=()=>clearTimeout(goalTimer);
  function todayCard(container=body, previous=null) {
    clearTimeout(goalTimer);
    const a=data();
    const card=element("section"); card.className="today-card";
    card.setAttribute("aria-label","أهداف اليوم");
    const head=element("div"); head.className="goal-head";
    head.append(element("h3","أهداف اليوم"));
    if (a.plans.some(p=>p.archived)) button("الأرشيف",()=>showArchive(showMenu),head);
    card.append(head);
    const plans=a.plans.filter(p=>!p.archived);
    if (!plans.length) card.append(element("p","أضف وردك الأول للقراءة أو الحفظ أو المراجعة."));
    if(plans.length){
      const today=completedToday(a);
      planBatches(card,plans,p=>goalLine(card,p,today));
    }
    button("＋ إضافة خطة",()=>editPlan(null,showMenu),card,"goal-add");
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
    const a = data();
    button("＋ خطة جديدة", () => editPlan(), row(),"primary");
    if (a.plans.some(p=>p.archived)) button("الأرشيف",()=>showArchive(showPlans),row());
    info("التسميع الكامل للصفحة والقراءة المضافة يحدّثان إنجاز الخطة. يُسجّل التصفح دون إتمام الصفحة.");
    planBatches(body,a.plans.filter(x=>!x.archived),p=>{
      const active = p.id === a.active;
      title(p.name + (active ? " · نشطة" : ""));
      info(p.kind + " · " + range(p) + " · الصفحات يوميًا " + arabic(p.daily || 1));
      bar("الإنجاز", p.done.length, p.to-p.from+1);
      const line = row();
      button(active ? "إيقاف التتبع" : "تفعيل", () => {
        if (store({...data(),active:active ? "" : p.id})) showPlans();
      },line);
      button("متابعة",()=>continuePlan(p.id),line);
      button("تعديل", () => editPlan(p),line).setAttribute("aria-label","تعديل " + p.name);
      button("أرشفة",()=>archivePlan(p,showPlans),line);
      button("إضافة قراءة", () => manual(p.id,showPlans),row()).setAttribute("aria-label","إضافة قراءة إلى " + p.name);
    });
    button("سجل القراءة", showHistory, row());
  }
  function editPlan(old,back=showPlans) {
    openPanel(old ? "تعديل الخطة" : "خطة جديدة", back,true);
    const name = field("اسم الخطة",old?.name || "");
    name.maxLength = 60;
    const kind = field("نوع الخطة", old ? (kinds.includes(old.kind) ? old.kind : "") : kinds[0],
      "select", [...kinds.map(k => [k,k]),["","نوع آخر"]]);
    const custom = field("النوع المخصص",kind.value ? "" : old?.kind || "");
    custom.maxLength = 40;
    kind.onchange = () => custom.parentElement.hidden = !!kind.value;
    kind.onchange();
    const from = field("من صفحة",old?.from || 1,"digits"), to = field("إلى صفحة",old?.to || 604,"digits");
    const daily = field("عدد الصفحات يوميًا",old?.daily || 1,"digits");
    button("حفظ", () => {
      const a = data();
      const p = {id:old?.id || Date.now().toString(36), name:name.value.trim(),kind:kind.value || custom.value.trim(),
        from:numeric(from), to:numeric(to), daily:numeric(daily),archived:false,done:[]};
      if (!p.name || !p.kind || p.kind.includes("|")) return notice("أدخل اسم الخطة ونوعها دون الرمز | في النوع.");
      if (!valid(p.from) || !valid(p.to) || p.from > p.to) return notice("أدخل نطاق صفحات صحيحًا من ١ إلى ٦٠٤.");
      if (!valid(p.daily) || p.daily>p.to-p.from+1) return notice("أدخل عددًا يوميًا من صفحة واحدة إلى عدد صفحات الخطة.");
      // The microphone can finish while this form is open. Merge the latest progress.
      const done = old ? a.plans.find(item=>item.id===old.id)?.done || [] : [];
      p.done = done.filter(n => n >= p.from && n <= p.to);
      if (p.done.length < done.length && !confirm("سيُستبعد إنجاز الصفحات خارج النطاق الجديد من هذه الخطة. متابعة؟")) return;
      const plans = old ? a.plans.map(x => x.id === p.id ? p : x) : [p,...a.plans];
      if (store({...a, plans, active:old ? a.active : p.id})) back();
    }, row(),"primary");
    if (old) button("حذف الخطة",()=>deletePlan(old,back),row());
  }
  function manual(id,back) {
    openPanel("إضافة قراءة",back);
    const a = data();
    const plan = field("الخطة",id,"select",[["","الإجمالي فقط"],...a.plans.filter(p=>!p.archived).map(p=>[p.id,p.name+" · "+range(p)])]);
    const kind = field("النشاط","قراءة","select",kinds.map(k=>[k,k]));
    const date = field("تاريخ القراءة",day(new Date()),"date");
    date.max = date.value; date.min = day(new Date(since(new Date(),"year")));
    const from = field("من صفحة",state.page,"digits"), to = field("إلى صفحة",state.page,"digits");
    plan.onchange = () => {
      kind.parentElement.hidden = !!plan.value;
      const p = a.plans.find(x=>x.id === plan.value);
      if (p) from.value = to.value = state.page>=p.from && state.page<=p.to ? state.page : portion(p).next ?? p.from;
    };
    plan.onchange();
    button("حفظ القراءة", () => {
      const now = new Date(), p = a.plans.find(x=>x.id === plan.value);
      const entry = {mode:"manual",date:new Date(date.value+"T00:00:00").getTime(),plan:plan.value,
        kind:kind.value,from:numeric(from),to:numeric(to)};
      if (!Number.isFinite(entry.date) || entry.date < since(now,"year") || entry.date > now.getTime())
        return notice("اختر تاريخًا ضمن العام الماضي حتى اليوم.");
      if (date.value === day(now)) entry.date = now.getTime();
      if (!valid(entry.from) || !valid(entry.to) || entry.from > entry.to ||
          (p && (entry.from < p.from || entry.to > p.to))) return notice("تحقق من أرقام الصفحات ونطاق الخطة.");
      if (record([entry])) {back(); notice("حُفظت القراءة.");}
    },row(),"primary");
  }
  function showHistory() {
    cleanActivity();
    openPanel("سجل القراءة",showMenu);
    const a = data();
    button("＋ إضافة قراءة",()=>manual(a.active,showHistory),row(),"primary");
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
          const label = [fmt.format(e.date),modes[e.mode],e.partial?"جزئي":"",p?.name,e.kind,range(e),e.count>1?"التكرار "+arabic(e.count):""].filter(Boolean).join(" · ");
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
