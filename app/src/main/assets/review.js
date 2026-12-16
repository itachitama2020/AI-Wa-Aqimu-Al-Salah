"use strict";

// A review is a transient mask. Saving a group never changes the ordinary hide
// setting, and its opening words are neither answers nor progress.
(() => {
  let session = null;
  const model = () => ({active:"", groups:[], ...state.review});
  const reviewActive = () => !!session;
  const reviewStartKey = () => session?.start || null;
  const reviewHint = token => !!session?.openings.has(token);
  const reviewContains = key => !session || session.selected.has(key);
  const order = (a,b) => ordinals.get(a) - ordinals.get(b);
  const types = {memorize:"حفظ جديد",review:"مراجعة"};

  function tokens(key) {
    const [s,a] = key.split(":").map(Number);
    // Quran.verses includes introductory basmalas, the V4 word groups do not.
    const text = Quran.verses[key].replace(/[\u0640\u06e5\u06e6]/gu,"")
      .replace(/\p{M}/gu,"").replace(/[ٱأإآ]/gu,"ا");
    const words = text.split(/\s+/u).filter(w => /\p{L}/u.test(w));
    if (a === 1 && s !== 1 && s !== 9) words.splice(0,4);
    if (["2:181","8:6","13:37"].includes(key)) {
      const i = words.indexOf("بعدما");
      if (i !== -1) words.splice(i,1,"بعد","ما");
    }
    return words;
  }
  function prepare(group) {
    const selected = new Set(group.keys.filter(validKey));
    const pages = Object.entries(pageMap()).filter(([,keys]) => keys.some(k => selected.has(k)))
      .map(([page])=>Number(page));
    // Collapse identical verses before comparison. Their numbers distinguish
    // them without exposing the entire repeated verse. The longest common
    // prefix of sorted distinct strings occurs with an adjacent string.
    const distinct = new Map();
    for (const key of selected) {
      const words = tokens(key), signature = words.join(" ");
      if (!distinct.has(signature)) distinct.set(signature,{words,keys:[],length:words.length>=8?2:1});
      distinct.get(signature).keys.push(key);
    }
    const sorted = [...distinct.keys()].sort();
    for(let i=1;i<sorted.length;i++) {
      const a = distinct.get(sorted[i-1]), b = distinct.get(sorted[i]);
      let n = 0;
      while (n<a.words.length && n<b.words.length && a.words[n] === b.words[n]) n++;
      a.length = Math.max(a.length,n+1);
      b.length = Math.max(b.length,n+1);
    }
    const openings = new Set();
    for(const {keys,length,words} of distinct.values()) {
      for(const key of keys) {
        const n = Math.min(length,words.length);
        for(let i=1;i<=n;i++) openings.add(key+":"+i);
        if (key==="37:130" && n===3) openings.add(key+":4");
      }
    }
    return {group,selected,pages,openings};
  }
  function exitReview() {
    session = null;
    get("review").setAttribute("aria-pressed","false");
    get("review").setAttribute("aria-label","مراجعة الحفظ");
  }
  function next(group) {
    if (listener!=="idle") return notice("أوقف التسميع قبل الانتقال إلى مراجعة أخرى.");
    if (!group) return showReviewGroups();
    const review = session?.group === group ? session : prepare(group);
    if (!review.pages.length) return notice("أضف آيات إلى المجموعة أولًا.");
    const choices = review.pages.length===1 ? review.pages : review.pages.filter(p=>p!==state.page);
    const page = choices[Math.floor(Math.random()*choices.length)];
    review.start = pageMap()[page].find(key => review.selected.has(key));
    session = review;
    get("review").setAttribute("aria-pressed","true");
    get("review").setAttribute("aria-label","صفحة مراجعة عشوائية · "+group.name);
    reader.replaceChildren();
    jump(page,review.start,true);
  }

  // Use a real button for keyboard/AT activation. Movement and pointer
  // cancellation must not trigger either action while scrolling the list.
  function hold(control, action) {
    let timer, consumed = false, origin;
    const cancel = () => { clearTimeout(timer); origin = null; };
    control.addEventListener("pointerdown",e=>{
      if(!e.isPrimary || e.button!==0) return;
      cancel();
      consumed = false;
      origin = e;
      timer = setTimeout(()=>{
        if(!control.isConnected || document.hidden) return;
        consumed = true;
        cancel();
        action();
      },550);
    });
    control.addEventListener("pointermove",e=>{
      if(origin && Math.hypot(e.clientX-origin.clientX,e.clientY-origin.clientY)>12){
        consumed = true;
        cancel();
      }
    });
    for(const name of ["pointerup","pointercancel","pointerleave","blur"]) control.addEventListener(name,cancel);
    control.addEventListener("contextmenu",e=>e.preventDefault());
    control.addEventListener("click",e=>{
      if(consumed && e.detail!==0) { e.preventDefault(); e.stopImmediatePropagation(); }
      consumed = false;
    },true);
  }
  function setupReview() {
    const control = get("review");
    hold(control,showReviewGroups);
    control.onclick = ()=>{
      const {groups,active} = model();
      next(groups.find(g=>g.id===active));
    };
    exitReview();
  }
  function showReviewGroups(parent=null) {
    const back = typeof parent==="function" ? parent : null;
    openPanel("مجموعات الحفظ والمراجعة",back,true);
    const {active,groups} = model();
    if (session) button("إنهاء المراجعة",()=>{
      exitReview(); resetWords(state.selection || pageMap()[state.page][0]); closeScreen(); render();
    },row());
    button("＋ مجموعة جديدة",()=>editGroup(),row(),"primary");
    body.append(element("p",groups.length ?
      "اضغط مجموعة لبدء المراجعة، أو اضغط مطوّلًا لتعديلها. زر المراجعة ينقلك كل مرة إلى صفحة عشوائية." :
      "أنشئ مجموعة لتظهر لك بدايات الآيات التي اخترتها فقط."));
    for(const group of groups) {
      const line = row();
      line.classList.add("review-line");
      const label = (active===group.id ? "✓ " : "")+group.name;
      const choose = button(label,()=>{
        if(listener!=="idle") return notice("أوقف التسميع أولًا.");
        if(active===group.id || commit({review:{active:group.id,groups}})) next(group);
      },line,"entry");
      choose.append(element("small",types[group.kind]+" · "+arabic(group.keys.length)+" آية"));
      choose.setAttribute("aria-pressed",active===group.id);
      hold(choose,()=>editGroup(group));
      button("تعديل",()=>editGroup(group),line).setAttribute("aria-label","تعديل "+group.name);
    }
  }
  function editGroup(original) {
    if(listener!=="idle") return notice("أوقف التسميع قبل تعديل مجموعات المراجعة.");
    const draft = {name:original?.name || "",kind:original?.kind || "review",
      selected:new Set(original?.keys || [])};
    function edit() {
      openPanel(original ? "تعديل المجموعة" : "مجموعة جديدة",showReviewGroups,true);
      const label = element("label","اسم المجموعة");
      const input = element("input");
      input.maxLength = 60;
      input.value = draft.name;
      input.oninput = ()=>{ draft.name=input.value; };
      label.append(input); body.append(label);
      const line = row();
      for(const [id,text] of Object.entries(types)){
        const kind=button(text,()=>{
          draft.kind=id;
          for(const item of line.children)item.setAttribute("aria-pressed",item===kind);
        },line);
        kind.setAttribute("aria-pressed",id===draft.kind);
      }
      body.append(element("h3","الآيات المختارة · "+arabic(draft.selected.size)));
      button("تحديد الآيات أو إزالتها",()=>pick(draft,edit),row());
      button("حفظ وتفعيل",()=>{
        const name = draft.name.trim();
        if(!name) {input.focus();return notice("اكتب اسم المجموعة.");}
        if(!draft.selected.size) return notice("حدّد آية واحدة على الأقل.");
        const group = {id:original?.id || Date.now().toString(36),name,kind:draft.kind,
          keys:[...draft.selected].sort(order)};
        const groups = model().groups.filter(g=>g.id!==group.id);
        if(commit({review:{groups:[group,...groups],active:group.id}})) next(group);
      },row(),"primary");
      if(original) button("حذف المجموعة",()=>{
        if(!confirm("حذف مجموعة «"+original.name+"»؟"))return;
        const m=model(),groups=m.groups.filter(g=>g.id!==original.id);
        const active=m.active===original.id ? "" : m.active;
        if(!commit({review:{groups,active}}))return;
        if(session?.group.id===original.id){ exitReview(); resetWords(state.selection); render(); }
        showReviewGroups();
      },row());
    }
    edit();
  }

  const chapter = s => allKeys.filter(k=>k.startsWith(s+":"));
  function pick(draft,back) {
    const selected = new Set(draft.selected);
    openPanel("تحديد الآيات",back,true);
    const tools = row(), counter = element("strong");
    tools.classList.add("review-line");
    counter.setAttribute("role","status");
    counter.className = "entry";
    tools.append(counter);
    const apply=()=>{ draft.selected=selected; back(); };
    button("موافق",apply,tools,"primary");
    const menu = element("select");
    for(const [value,title] of Object.entries({
      surah:"السور",juz:"الأجزاء",hizb:"الأحزاب",page:"الصفحات",verse:"آيات سورة",mixed:"آيات متفرقة ونطاقات",chosen:"المحدّد فقط"
    })) menu.add(new Option(title,value));
    menu.setAttribute("aria-label","طريقة التحديد");
    const content=element("section");
    body.append(menu,content);
    function count(){counter.textContent="المحدّد · "+arabic(selected.size);}
    function change(keys,include){
      for(const key of keys) { if(include)selected.add(key); else selected.delete(key); }
      count();
    }
    function selector(label, items, current) {
      const parent = element("label",label);
      const select=element("select");
      for(const [id,text] of items) select.add(new Option(text,id));
      if(current) select.value=current;
      parent.append(select);content.append(parent);
      return select;
    }
    function mixed() {
      const start = state.selection || pageMap()[state.page][0];
      function endpoint(label) {
        const surah=selector(label,Object.entries(Quran.chapters),start.split(":")[0]);
        const ayah=selector(label.replace("سورة","آية"),[]);
        const update=()=>{
          ayah.replaceChildren();
          for(const id of chapter(surah.value))ayah.add(new Option(arabic(id.split(":")[1]),id));
        };
        surah.onchange=update;
        update();ayah.value=start;
        return {surah,ayah};
      }
      const from=endpoint("من سورة"), to=endpoint("إلى سورة");
      const align=()=>{
        to.surah.value=from.surah.value;
        to.surah.onchange();to.ayah.value=from.ayah.value;
      };
      from.surah.addEventListener("change",align);
      from.ayah.onchange=align;
      const line=element("div");line.className="row";content.append(line);
      const feedback=element("p");content.append(feedback);
      for(const add of [true,false])button(add?"إضافة":"إزالة",()=>{
        const first=ordinals.get(from.ayah.value),last=ordinals.get(to.ayah.value);
        if(last<first)return notice("اختر نهاية تلي البداية.");
        change(allKeys.slice(first,last+1),add);
        feedback.textContent=(add?"أضيفت":"أزيلت")+" الآيات من "+verseLabel(from.ayah.value)+" إلى "+verseLabel(to.ayah.value);
      },line);
      content.append(element("p","يمكنك إضافة أكثر من نطاق أو اختيار آية واحدة، ثم الضغط على موافق."));
    }
    function redraw(){
      content.replaceChildren();
      const mode=menu.value;
      if(mode==="mixed")return mixed();
      const grid=element("div");
      grid.className="review-grid";
      function tile(text,keys,label=text){
        const item=button(text,()=>{ change(keys,item.getAttribute("aria-pressed")!=="true"); sync(); },grid);
        function sync(){
          const hits = keys.reduce((n,k)=>n+Number(selected.has(k)),0);
          item.setAttribute("aria-pressed",hits===keys.length?"true":hits?"mixed":"false");
          item.setAttribute("aria-label",label);
        }
        sync();
      }
      if(mode==="surah"){
        grid.classList.add("review-names");
        for(const [id,name] of Object.entries(Quran.chapters))tile(name,chapter(id));
      }else if(mode==="juz" || mode==="hizb"){
        const starts = mode==="juz" ? Quran.juz : hizbStarts;
        starts.forEach((key,i)=>{
          const end = ordinals.get(starts[i+1]) ?? allKeys.length;
          tile(arabic(i+1),allKeys.slice(ordinals.get(key),end),
            (mode==="juz"?"الجزء ":"الحزب ")+arabic(i+1));
        });
      }else if(mode==="page"){
        for(const [n,keys] of Object.entries(pageMap()))tile(arabic(n),keys,"صفحة "+arabic(n));
      }else if(mode==="verse"){
        const s=selector("السورة",Object.entries(Quran.chapters),
          (state.selection || pageMap()[state.page][0]).split(":")[0]);
        s.onchange=()=>{
          grid.replaceChildren();
          for(const key of chapter(s.value))tile(arabic(key.split(":")[1]),[key],verseLabel(key));
        };
        s.onchange();
      }else{
        grid.classList.add("review-names");
        const keys=[...selected].sort(order);
        if(!keys.length)content.append(element("p","لا توجد آيات محددة."));
        let offset=0;
        function more(){
          for(const key of keys.slice(offset,offset+80))tile(verseLabel(key),[key]);
          offset+=80;
          if(offset<keys.length)button("عرض المزيد",e=>{e.currentTarget.remove();more();},grid);
        }
        more();
      }
      content.append(grid);
      if (grid.children.length>20) button("تأكيد التحديد",apply,content,"primary");
    }
    menu.onchange=redraw;
    count();redraw();
    button("مسح التحديد",()=>{
      if(selected.size && confirm("مسح تحديد جميع الآيات؟")) {selected.clear();count();redraw();}
    },row());
  }
  Object.assign(window,{setupReview,showReviewGroups,reviewActive,reviewHint,reviewStartKey,reviewContains,exitReview});
})();
