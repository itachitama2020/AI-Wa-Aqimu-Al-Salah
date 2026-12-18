"use strict";

(() => {
  const model = () => ({active:"", groups:[], ...state.review});
  const order = (a,b) => ordinals.get(a) - ordinals.get(b);
  const types = {memorize:"حفظ جديد",review:"مراجعة"};

  let pendingHold=null;
  function cancelReviewHold(){pendingHold?.();}
  // Consume a hold's release click so it cannot start recording or
  // trigger playback underneath the editor.
  function hold(control, action) {
    control.addEventListener("pointerdown",e=>{
      if(!e.isPrimary || e.button!==0 || document.hidden || control.disabled || (control===get("mic") && listener!=="idle"))return;
      cancelReviewHold();
      const readerControl=!!control.closest("#readingView");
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
      for(const name of ["pointerdown","pointercancel","visibilitychange","keydown"])
        document.addEventListener(name,cancel,opts);
      // Android may deliver release before a delayed timer on a busy frame.
      document.addEventListener("pointerup",up=>{
        if(up.pointerId!==e.pointerId)return;
        if(up.timeStamp-e.timeStamp>=550 && Math.hypot(up.clientX-e.clientX,up.clientY-e.clientY)<=12)fire();
        else cancel();
      },opts);
      for(const name of ["blur","pagehide"])window.addEventListener(name,cancel,{signal:listeners.signal});
      for(const name of ["pointerleave","lostpointercapture","blur"])
        control.addEventListener(name,cancel,{signal:listeners.signal});
      document.addEventListener("pointermove",move=>{
        if(move.pointerId===e.pointerId && Math.hypot(move.clientX-e.clientX,move.clientY-e.clientY)>12)cancel();
      },opts);
      const timer=setTimeout(fire,550);
      function fire(){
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
      }
    });
    control.addEventListener("contextmenu",e=>e.preventDefault());
  }
  const memoryId="memory";
  function setupReview(){
    get("review").onclick=()=>{
      if(panel.hidden && !document.hidden && listener==="idle")showReviewGroups();
    };
    get("playlists").onclick=()=>{
      if(panel.hidden && !document.hidden)window.openPlaylists();
    };
    const mic=get("mic");
    mic.setAttribute("aria-description","اضغط مطوّلًا للاستماع واختيار القارئ");
    hold(mic,()=>{
      if(listener==="idle")window.verseUI.quick();
    });
  }
  function showReviewGroups(parent=null) {
    const back=typeof parent==="function"?parent:null;
    openPanel("اختبار",back);
    const shell=element("div");shell.className="exam review-home";body.append(shell);
    const {active,groups}=model(),memory=groups.find(g=>g.id===memoryId);
    const chosen=groups.find(g=>g.id===active) || memory || {
      name:"الزلزلة إلى الناس",keys:allKeys.slice(ordinals.get("99:1")),kind:"review",id:"starter"
    };
    const hero=element("section");hero.className="exam-hero review-config";shell.append(hero);
    if(listener!=="idle" && !window.exam?.capturing()){hero.append(element("p","أوقف التسميع في المصحف أولًا ثم عد إلى الاختبار."));return;}
    const options=window.exam.options();
    const duration=options.mode==="unlimited"?"بلا حد":options.mode==="minutes"?arabic(options.minutes)+" د":arabic(options.questions)+" سؤال";
    const temp=button("⌛",()=>{window.exam.toggleTemporary();syncTemp();},hero,"review-clock");
    temp.setAttribute("aria-label","جلسة مؤقتة");
    function syncTemp(){
      const enabled=window.exam.options().temporary;
      temp.setAttribute("aria-pressed",String(enabled));
      temp.textContent=enabled?"⌛ مؤقتة":"⌛";
    }
    syncTemp();
    const controls=element("div");controls.className="review-test-controls";hero.append(controls);
    for(const [label,value,symbol] of [["مدة الجلسة",duration,"◷"],["طول السؤال",arabic(options.lines)+" أسطر","☷"]]){
      const option=button("",()=>window.exam.settings(),controls);
      option.append(element("span",symbol),element("strong",value),element("small",label));
    }
    button("☰",()=>window.exam.settings(),controls).setAttribute("aria-label","إعدادات الاختبار");
    function start(group){
      if(listener!=="idle" && !window.exam?.capturing())return;
      if(!groups.includes(group) || active===group.id ||
        commit({review:{active:group.id,groups}}))window.exam.start(group);
    }
    const rail=element("div");rail.className="review-suggestions";
    shell.append(element("h3","✦ مقترح لك"),rail);
    function suggest(name,summary,keys,symbol){
      if(!keys.length)return;
      const card=button("",()=>window.exam.start({name,keys,kind:"review"}),rail);
      card.append(element("span",symbol),element("strong",name),element("small",summary),element("small",verseLabel(keys[0])),element("b","▶ بدء الاختبار"));
    }
    if(memory){
      const weak=[...new Set(state.errors.map(e=>e.key))].filter(k=>memory.keys.includes(k));
      suggest("مواطن الضعف","اختبر الآيات التي أخطأت فيها",weak,"◎");
      const familiar=memory.keys.filter(k=>state.tested[pageFor(k)]==="clean" && !weak.includes(k));
      suggest("إحماء","ابدأ بآيات مألوفة",familiar,"☕");
      const position=Math.floor(Math.random()*memory.keys.length);
      suggest("بداية عشوائية","مقطع من محفوظاتك",memory.keys.slice(position,position+12),"✦");
      suggest("مراجعة اليوم","من الصفحة التي تقرؤها",pageMap()[state.page].filter(k=>memory.keys.includes(k)),"▣");
    }else button("＋ أضف محفوظاتك لاقتراح اختباراتك",()=>editGroup(null,true),rail,"review-memory");
    const title=element("div");title.className="exam-row";
    title.append(element("h3","✪ نطاقاتك"));shell.append(title);
    const list=element("div");list.className="exam-list";shell.append(list);
    const custom=groups.filter(g=>g.id!==memoryId);
    const edit=button("تعديل",()=>{
      const editing=list.classList.toggle("editing");
      edit.textContent=editing?"تم":"تعديل";
      for(const item of list.querySelectorAll(".review-actions"))item.hidden=!editing;
    },title);
    edit.hidden=!groups.length;
    function reorder(group,target){
      if(!target || group===target)return;
      const next=[...custom];
      const dest=next.indexOf(target);
      next.splice(next.indexOf(group),1);next.splice(dest,0,group);
      if(commit({review:{active,groups:memory?[memory,...next]:next}}))showReviewGroups(back);
    }
    function appendGroup(group){
      const line=element("div");line.className="exam-item review-range";list.append(line);
      line.dataset.range=group.id;
      if(group===memory)line.classList.add("review-personal");
      const choose=button("",()=>start(group),line);
      const icon=group.name.match(/^(📖|🌙|🌿|⭐|🕌|💎)\s*/u);
      choose.append(element("span",group===memory?"🧠":icon?.[1] || "📖"),
        element("strong",group.name.slice(icon?.[0].length||0) || group.name),
        element("small",group===memory?"الحفظ":verseLabel(group.keys[0])+(group.keys.length>1?" – "+verseLabel(group.keys.at(-1)):"")),
        element("b","▶"));
      if(group.id===active)choose.setAttribute("aria-current","true");
      const i=custom.indexOf(group);
      if(i>=0 && custom.length>1){
        const grip=button("⠿",()=>{actions.hidden=!actions.hidden;},line,"review-grip");
        grip.setAttribute("aria-label","ترتيب "+group.name);
        grip.onpointerdown=e=>{
          if(!e.isPrimary || e.button!==0)return;
          grip.setPointerCapture(e.pointerId);
          line.classList.add("moving");
        };
        grip.onlostpointercapture=()=>line.classList.remove("moving");
        grip.onpointerup=e=>{
          if(!grip.hasPointerCapture(e.pointerId))return;
          const id=document.elementFromPoint(e.clientX,e.clientY)?.closest(".review-range")?.dataset.range;
          reorder(group,custom.find(g=>g.id===id));
        };
      }
      const actions=element("div");actions.className="review-actions";line.append(actions);
      actions.hidden=!list.classList.contains("editing");
      let origin;
      choose.onpointerdown=e=>{if(e.isPrimary)origin=e.clientX;};
      choose.onpointercancel=()=>{origin=null;};
      choose.onpointerup=e=>{
        if(origin!=null && Math.abs(e.clientX-origin)>35){
          actions.hidden=e.clientX<origin;
          choose.addEventListener("click",block,true);
          function block(event){event.stopImmediatePropagation();event.preventDefault();}
          setTimeout(()=>choose.removeEventListener("click",block,true),350);
        }
        origin=null;
      };
      button("تعديل",()=>editGroup(group,group===memory),actions);
      button("حذف",()=>remove(group),actions);
      if(i>0)button("رفع",()=>reorder(group,custom[i-1]),actions);
      if(i>=0 && i<custom.length-1)button("خفض",()=>reorder(group,custom[i+1]),actions);
    }
    if(memory)appendGroup(memory);
    pagedRows(custom,appendGroup,list,24,"exam-more");
    const dock=element("div");dock.className="exam-group-dock";shell.append(dock);
    const current=button("",()=>{if(groups.includes(chosen))editGroup(chosen,chosen===memory);else addReviewGroup();},dock,"review-current");
    current.append(element("span","✎ النطاق الحالي"),element("strong",chosen.name));
    button("＋",addReviewGroup,dock,"exam-add").setAttribute("aria-label","إنشاء نطاق مخصّص");
    button("▶",()=>start(chosen),dock,"review-start").setAttribute("aria-label","بدء الاختبار");
  }
  function remove(group){
    if(!confirm("حذف «"+group.name+"»؟"))return;
    const m=model(),groups=m.groups.filter(g=>g.id!==group.id);
    if(commit({review:{groups,active:m.active===group.id?"":m.active}}))showReviewGroups();
  }
  function addReviewGroup(){editGroup();}
  function editGroup(original,memory=false) {
    if(listener!=="idle" && !window.exam?.capturing()) return notice("أوقف التسميع قبل تعديل مجموعات المراجعة.");
    const draft = {name:memory?"محفوظاتي":original?.name || "",kind:memory?"memorize":original?.kind || "review",
      selected:new Set(original?.keys || [])};
    const chooseScope=()=>pick(draft,edit,showReviewGroups);
    function edit() {
      openPanel(original ? "تعديل المجموعة" : "اسم المجموعة",chooseScope);
      const label = element("label","اسم المجموعة");
      const input = element("input");
      input.maxLength = 60;
      input.enterKeyHint="done";
      input.autocomplete="off";
      input.value = draft.name;
      input.oninput = ()=>{ draft.name=input.value; };
      label.append(input); body.append(label);
      if(memory)label.hidden=true;
      if(!memory){
        const emojis=row();
        for(const symbol of ["📖","🌙","🌿","⭐","🕌","💎"])button(symbol,()=>{
          const name=symbol+" "+draft.name.replace(/^(📖|🌙|🌿|⭐|🕌|💎)\s*/u,"");
          if(name.length<=60)input.value=draft.name=name;
          else notice("اختصر الاسم لإضافة الرمز.");
        },emojis);
      }
      const line = row();
      if(!memory)for(const [id,text] of Object.entries(types)){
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
        const group = {id:memory?memoryId:original?.id || Date.now().toString(36),name,kind:draft.kind,
          keys:[...draft.selected].sort(order)};
        const prior=model().groups;
        const groups=original?prior.map(g=>g.id===group.id?group:g):[group,...prior];
        if(commit({review:{groups,active:group.id}})){
          input.blur();
          showReviewGroups();
        }
      },row(),"primary");
      input.onkeydown=e=>{
        if(e.key==="Enter" && !e.isComposing){e.preventDefault();saveGroup.click();}
      };
      if(memory){saveGroup.click();return;}
      if(!original)input.focus({preventScroll:true});
      if(original) button("حذف المجموعة",()=>remove(original),row());
    }
    chooseScope();
  }

  function pick(draft,accept,back) {
    const selected = new Set(draft.selected);
    openPanel("نطاق الحفظ",back);
    const tabs=element("div");tabs.className="review-modes";body.append(tabs);
    const modes={surah:"السور",juz:"الأجزاء",hizb:"الأحزاب",rub:"الأرباع",page:"الصفحات"};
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
      verse:"آيات سورة",mixed:"آيات متفرقة ونطاقات",chosen:"المحدّد فقط"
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
          for(const id of chapterKeys(surah.value))ayah.add(new Option(arabic(id.split(":")[1]),id));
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
      const tiles=new WeakMap();
      let drag,timer;
      function clear(){
        clearTimeout(timer);
        grid.classList.remove("selecting");
        drag=null;
      }
      grid.oncontextmenu=e=>e.preventDefault();
      grid.onpointerdown=e=>{
        clear();
        const tile=tiles.get(e.target);
        if(!tile || !e.isPrimary || e.button!==0)return;
        timer=setTimeout(()=>{
          if(!grid.isConnected || !e.target.hasPointerCapture(e.pointerId))return;
          drag={id:e.pointerId,add:e.target.getAttribute("aria-pressed")!=="true"};
          grid.classList.add("selecting");
          tile(drag.add);
        },360);
        e.target.setPointerCapture(e.pointerId);
      };
      grid.addEventListener("touchmove",e=>{if(drag && e.cancelable)e.preventDefault();},{passive:false});
      grid.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        const target=document.elementFromPoint(e.clientX,e.clientY);
        if(target && drag.last!==target && tiles.has(target)){
          drag.last=target;tiles.get(target)(drag.add);
        }
      };
      grid.onpointercancel=clear;
      grid.onpointerup=e=>{
        if(drag){
          function block(event){event.stopImmediatePropagation();event.preventDefault();}
          grid.addEventListener("click",block,true);
          setTimeout(()=>grid.removeEventListener("click",block,true),350);
        }
        clear();
      };
      function tile(text,keys,label=text){
        const item=button(text,()=>{ change(keys,item.getAttribute("aria-pressed")!=="true"); sync(); },grid);
        function sync(){
          const hits = keys.reduce((n,k)=>n+Number(selected.has(k)),0);
          item.setAttribute("aria-pressed",hits===keys.length?"true":hits?"mixed":"false");
          item.setAttribute("aria-label",label);
        }
        tiles.set(item,include=>{change(keys,include);sync();});
        sync();
      }
      if(mode==="surah"){
        grid.classList.add("review-names");
        for(const [id,name] of Object.entries(Quran.chapters))tile(name,chapterKeys(id));
      }else if(mode==="juz" || mode==="hizb" || mode==="rub"){
        const starts = mode==="juz" ? Quran.juz : mode==="rub"?quarterStarts:hizbStarts;
        starts.forEach((key,i)=>{
          const end = ordinals.get(starts[i+1]) ?? allKeys.length;
          tile(arabic(i+1),allKeys.slice(ordinals.get(key),end),
            (mode==="juz"?"الجزء ":mode==="rub"?"الربع ":"الحزب ")+arabic(i+1));
        });
      }else if(mode==="page"){
        for(const [n,keys] of Object.entries(pageMap()))tile(arabic(n),keys,"صفحة "+arabic(n));
      }else if(mode==="verse"){
        const s=selector("السورة",Object.entries(Quran.chapters),
          (state.selection || pageMap()[state.page][0]).split(":")[0]);
        s.onchange=()=>{
          grid.replaceChildren();
          for(const key of chapterKeys(s.value))tile(arabic(key.split(":")[1]),[key],verseLabel(key));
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
  Object.assign(window,{setupReview,showReviewGroups,addReviewGroup,cancelReviewHold,holdReaderControl:hold});
})();
