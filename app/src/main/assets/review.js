"use strict";

(() => {
  const model = () => ({active:"", groups:[], ...state.review});
  const order = (a,b) => ordinals.get(a) - ordinals.get(b);
  const types = {memorize:"حفظ جديد",review:"مراجعة"};

  let pendingHold=null;
  function cancelReviewHold(){pendingHold?.();}
  // A short touch never changes the page or starts a test. Suppress the
  // release click even when the new screen is already under the finger.
  function hold(control, action) {
    control.addEventListener("pointerdown",e=>{
      if(!e.isPrimary || e.button!==0 || document.hidden || control.disabled)return;
      cancelReviewHold();
      const readerControl=control===get("review");
      if(readerControl!==panel.hidden)return;
      const listeners=new AbortController();
      const opts={capture:true,signal:listeners.signal};
      function cancel(){
        clearTimeout(timer);
        listeners.abort();
        if(pendingHold===cancel)pendingHold=null;
      }
      pendingHold=cancel;
      // A second finger, a navigation or loss of capture invalidates the
      // entire hold, even if the original button later reappears in place.
      for(const name of ["pointerdown","pointerup","pointercancel","visibilitychange","keydown"])
        document.addEventListener(name,cancel,opts);
      for(const name of ["blur","pagehide"])window.addEventListener(name,cancel,{signal:listeners.signal});
      for(const name of ["pointerleave","lostpointercapture","blur"])
        control.addEventListener(name,cancel,{signal:listeners.signal});
      document.addEventListener("pointermove",move=>{
        if(move.pointerId===e.pointerId && Math.hypot(move.clientX-e.clientX,move.clientY-e.clientY)>12)cancel();
      },opts);
      const timer=setTimeout(()=>{
        if(pendingHold!==cancel)return;
        cancel();
        if(!control.isConnected || document.hidden || control.disabled || readerControl!==panel.hidden ||
          control.closest("[inert],[hidden]") || !control.getClientRects().length)return;
        if(e.isTrusted && !control.contains(document.elementFromPoint(e.clientX,e.clientY)))return;
        const consume=e=>{
          cleanup();
          if(e.detail){e.preventDefault();e.stopImmediatePropagation();}
        };
        function cleanup(){
          document.removeEventListener("click",consume,true);
          document.removeEventListener("pointerdown",cleanup,true);
          document.removeEventListener("keydown",cleanup,true);
        }
        document.addEventListener("click",consume,true);
        document.addEventListener("pointerdown",cleanup,true);
        document.addEventListener("keydown",cleanup,true);
        action();
      },550);
    });
    control.addEventListener("contextmenu",e=>e.preventDefault());
  }
  function setupReview(){
    const control=get("review");
    hold(control,()=>{
      const {active,groups}=model();
      const group=groups.find(item=>item.id===active);
      if(group)window.exam.prepare(group);
      else showReviewGroups();
    });
    control.setAttribute("aria-description","اضغط مطوّلًا لفتح اختبار الحفظ، أو افتحه من القائمة الرئيسية");
  }
  function showReviewGroups(parent=null) {
    const back=typeof parent==="function"?parent:null;
    openPanel("اختبار الحفظ",back);
    const shell=element("div");shell.className="exam";body.append(shell);
    const {active,groups}=model();
    const hero=element("section");hero.className="exam-hero";
    hero.append(element("h3",groups.length?"اختر محفوظك":"ما الذي تحفظه؟"),
      element("p",groups.length?"ابدأ من مطلع قصير وأكمل من حفظك. لكل سؤال تلميحان، ولا يتكرر المقطع في الجلسة.":"أنشئ مجموعة من السور أو الأجزاء أو الصفحات أو الآيات المتفرقة لبدء الاختبار."));
    shell.append(hero);
    if(listener!=="idle" && !window.exam?.capturing()){shell.append(element("p","أوقف التسميع في المصحف أولًا ثم عد إلى الاختبار."));return;}
    const list=element("div");list.className="exam-list";shell.append(list);
    const sorted=[...groups].sort((a,b)=>Number(b.id===active)-Number(a.id===active));
    function appendGroup(group){
      const line=element("div");line.className="exam-item";list.append(line);
      const choose=button("",()=>{
        if(listener!=="idle" && !window.exam?.capturing())return;
        if(active===group.id || commit({review:{active:group.id,groups}}))window.exam.prepare(group);
      },line);
      choose.append(element("strong",group.name),element("small",types[group.kind]+" · "+arabic(group.keys.length)+" آية"+(active===group.id?" · آخر اختيار":"")));
      if(group.id===active)choose.setAttribute("aria-current","true");
      hold(choose,()=>editGroup(group));
      button("تعديل",()=>editGroup(group),line).setAttribute("aria-label","تعديل "+group.name);
    }
    pagedRows(sorted,appendGroup,list,24,"exam-more");
    const dock=element("div");dock.className="exam-group-dock";shell.append(dock);
    button("＋",addReviewGroup,dock,"exam-add").setAttribute("aria-label","إضافة مجموعة جديدة");
  }
  function addReviewGroup(){editGroup();}
  function editGroup(original) {
    if(listener!=="idle" && !window.exam?.capturing()) return notice("أوقف التسميع قبل تعديل مجموعات المراجعة.");
    const draft = {name:original?.name || "",kind:original?.kind || "review",
      selected:new Set(original?.keys || [])};
    const chooseScope=()=>pick(draft,edit,original?edit:showReviewGroups);
    function edit() {
      openPanel(original ? "تعديل المجموعة" : "اسم المجموعة",original?showReviewGroups:chooseScope);
      const label = element("label","اسم المجموعة");
      const input = element("input");
      input.maxLength = 60;
      input.enterKeyHint="done";
      input.autocomplete="off";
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
      button("تعديل التحديد",chooseScope,row());
      const saveGroup=button("حفظ وتفعيل",()=>{
        const name = draft.name.trim();
        if(!name) {input.focus();return notice("اكتب اسم المجموعة.");}
        if(!draft.selected.size) return notice("حدّد آية واحدة على الأقل.");
        const group = {id:original?.id || Date.now().toString(36),name,kind:draft.kind,
          keys:[...draft.selected].sort(order)};
        const groups = model().groups.filter(g=>g.id!==group.id);
        if(commit({review:{groups:[group,...groups],active:group.id}})){
          input.blur();
          window.exam.prepare(group);
        }
      },row(),"primary");
      input.onkeydown=e=>{
        if(e.key==="Enter" && !e.isComposing){e.preventDefault();saveGroup.click();}
      };
      if(!original)input.focus({preventScroll:true});
      if(original) button("حذف المجموعة",()=>{
        if(!confirm("حذف مجموعة «"+original.name+"»؟"))return;
        const m=model(),groups=m.groups.filter(g=>g.id!==original.id);
        const active=m.active===original.id ? "" : m.active;
        if(!commit({review:{groups,active}}))return;
        showReviewGroups();
      },row());
    }
    if(original)edit();else chooseScope();
  }

  // Avoid scanning all 6,236 verses once per chapter on each tab switch.
  let chapters;
  function chapter(s){
    if(!chapters){
      chapters=new Map();
      for(const key of allKeys){
        const id=key.split(":")[0];
        if(!chapters.has(id))chapters.set(id,[]);
        chapters.get(id).push(key);
      }
    }
    return chapters.get(String(s)) || [];
  }
  function pick(draft,accept,back) {
    const selected = new Set(draft.selected);
    openPanel("نطاق الحفظ",back);
    const tabs=element("div");tabs.className="review-modes";body.append(tabs);
    const modes={juz:"الأجزاء",surah:"السور",page:"الصفحات"};
    let mode=draft.mode || "juz";
    for(const [value,label] of Object.entries(modes)){
      const tab=button(label,()=>setMode(value),tabs);
      tab.dataset.mode=value;
    }
    const menu=element("select");
    menu.setAttribute("aria-label","المزيد من طرق التحديد");
    menu.add(new Option("المزيد",""));
    menu.options[0].disabled=true;
    for(const [id,label] of Object.entries({
      hizb:"الأحزاب",verse:"آيات سورة",mixed:"آيات متفرقة ونطاقات",chosen:"المحدّد فقط"
    }))menu.add(new Option(label,id));
    tabs.append(menu);
    menu.onchange=()=>setMode(menu.value);
    function setMode(value){
      mode=value;
      for(const tab of tabs.querySelectorAll("button"))tab.setAttribute("aria-pressed",tab.dataset.mode===mode);
      menu.value=owns(modes,mode)?"":mode;
      menu.classList.toggle("chosen",!!menu.value);
      redraw();
    }
    const content=element("section");content.className="review-options";body.append(content);
    const tools = row(), counter = element("strong");
    tools.classList.add("review-apply");
    counter.setAttribute("role","status");
    tools.append(counter);
    const apply=button("موافق",()=>{
      if(!selected.size)return;
      draft.selected=selected;draft.mode=mode;accept();
    },tools,"primary");
    function count(){
      counter.textContent="المحدّد · "+arabic(selected.size)+" آية";
      apply.disabled=!selected.size;
    }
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
    }
    const clear=button("مسح التحديد",()=>{
      if(selected.size && confirm("مسح تحديد جميع الآيات؟")) {selected.clear();count();redraw();}
    },body,"review-clear");
    body.insertBefore(clear,tools);
    count();setMode(mode);
  }
  Object.assign(window,{setupReview,showReviewGroups,addReviewGroup,cancelReviewHold});
})();
