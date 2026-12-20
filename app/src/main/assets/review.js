"use strict";

function rowAction(parent,kind,label,run){
  const icons={
    edit:"M9.7 2.5h4.6l.6 2.4 1.8 1 2.4-.7 2.3 4-1.8 1.7v2.2l1.8 1.7-2.3 4-2.4-.7-1.8 1-.6 2.4H9.7l-.6-2.4-1.8-1-2.4.7-2.3-4 1.8-1.7v-2.2L2.6 9.2l2.3-4 2.4.7 1.8-1ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
    archive:"M3 4h18v5H3zM5 9v11h14V9M10 13h4",
    delete:"M7 3h10q4 0 4 4v10q0 4-4 4H7q-4 0-4-4V7q0-4 4-4ZM9 9l6 6m0-6-6 6",
    details:"M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 16v-4m4 4V7m4 9v-6"
  };
  const b=button("",run,parent,"action-"+kind);
  b.setAttribute("aria-label",label);b.title=label;
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const path=document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d",icons[kind]);svg.append(path);b.append(svg);
}
function bindTrayDrag(surface,tray,move){
  let origin,hold,target;
  const row=surface.closest(".review-range");
  function reset(){
    clearTimeout(hold);
    row?.classList.remove("moving");
    target?.classList.remove("drop-range");
    target=origin=null;
  }
  if(move){
    surface.oncontextmenu=e=>e.preventDefault();
    surface.addEventListener("touchmove",e=>{
      if(origin?.lifting && e.cancelable)e.preventDefault();
    },{passive:false});
  }
  surface.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return;
    reset();
    origin={x:e.clientX,y:e.clientY,id:e.pointerId};
    if(e.isTrusted)(e.target.closest("button")||surface).setPointerCapture(e.pointerId);
    if(move && !e.target.closest(".grade-reset"))hold=setTimeout(()=>{
      if(!origin || !surface.isConnected || document.hidden || panel.hidden)return;
      origin.lifting=true;
      invalidatePress();
      row.classList.add("moving");
    },440);
  };
  surface.onpointercancel=()=>{reset();tray.cancel();};
  surface.onlostpointercapture=e=>{if(origin?.id===e.pointerId)surface.onpointercancel();};
  surface.onpointermove=e=>{
    if(origin?.id!==e.pointerId)return;
    if(origin.lifting){
      const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest(".review-range");
      target?.classList.remove("drop-range");
      target=dest && dest!==row && !dest.classList.contains("review-personal")?dest:null;
      target?.classList.add("drop-range");
      if(e.clientY<80)panel.scrollTop-=16;
      else if(e.clientY>innerHeight-100)panel.scrollTop+=16;
      return;
    }
    const dx=e.clientX-origin.x,dy=Math.abs(e.clientY-origin.y);
    if(Math.max(Math.abs(dx),dy)>8)clearTimeout(hold);
    if(Math.abs(dx)>8 && Math.abs(dx)>dy)tray.drag(dx);
  };
  surface.onpointerup=e=>{
    if(origin?.id!==e.pointerId)return;
    const dx=e.clientX-origin.x,dy=Math.abs(e.clientY-origin.y);
    const lifted=origin.lifting,id=target?.dataset.range;
    reset();
    if(lifted){
      invalidatePress();
      if(id && surface.isConnected && !document.hidden && !panel.hidden)move(id);
      return;
    }
    tray.release(dx,dy);
  };
}
function rowTray(shell,control,actions){
  shell.classList.add("swipe-shell");
  actions.classList.add("swipe-tray");
  function reveal(show){
    shell.style.removeProperty("--pull");
    shell.classList.remove("pulling");
    shell.classList.toggle("revealed",show);
    actions.hidden=!show;
    control.setAttribute("aria-expanded",String(show));
  }
  reveal(false);
  control.setAttribute("aria-keyshortcuts","ArrowLeft ArrowRight");
  control.onkeydown=e=>{
    if(e.key==="ArrowLeft" || e.key==="ArrowRight"){
      e.preventDefault();reveal(e.key==="ArrowLeft");
    }
  };
  let width;
  const tray={
    drag(dx){
      if(!shell.classList.contains("pulling")){
        shell.classList.add("pulling");
        width=actions.offsetWidth;
        invalidatePress();
      }
      shell.style.setProperty("--pull",Math.min(0,Math.max(-width,dx-(actions.hidden?0:width)))+"px");
    },
    cancel(){reveal(!actions.hidden);},
    release(dx,dy){
      if(Math.abs(dx)<24 || Math.abs(dx)<1.2*dy)return reveal(!actions.hidden);
      invalidatePress();reveal(dx<0);
    }
  };
  bindTrayDrag(actions,tray);
  return tray;
}

(() => {
  const model = () => ({active:"", groups:[], ...state.review});
  const order = (a,b) => ordinals.get(a) - ordinals.get(b);
  const types = {memorize:"حفظ جديد",review:"مراجعة"};

  const memoryId="memory";
  function setupReview(){
    get("review").onclick=()=>{
      if(panel.hidden && !document.hidden && listener==="idle")showReviewGroups();
    };
    get("playlists").onclick=()=>{
      if(panel.hidden && !document.hidden)window.openPlaylists();
    };
  }
  function showReviewGroups(parent=null) {
    const back=typeof parent==="function"?parent:null;
    openPanel("اختبار",back);
    const shell=element("div");shell.className="exam review-home";body.append(shell);
    const {active,groups}=model(),memory=groups.find(g=>g.id===memoryId);
    let chosen=groups.find(g=>g.id===active) || memory || groups[0] || {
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
      temp.textContent=enabled?"◷ جلسة مؤقتة ✓":"◷ جلسة مؤقتة";
    }
    syncTemp();
    const controls=element("div");controls.className="review-test-controls";hero.append(controls);
    for(const [label,value,symbol] of [["مدة الجلسة",duration,"◷"],["طول السؤال",arabic(options.lines)+" أسطر","☷"]]){
      const option=button("",()=>window.exam.settings(),controls);
      option.append(element("span",symbol),element("strong",value),element("small",label));
    }
    button("☰",()=>window.exam.settings(),controls).setAttribute("aria-label","إعدادات الاختبار");
    const selectedName=element("bdi",chosen.name);
    selectedName.className="review-selection";
    selectedName.setAttribute("aria-live","polite");
    get("panelTitle").append(selectedName);
    let selectedButton;
    function select(group,control){
      if(group.id && model().active!==group.id && !commit({review:{active:group.id,groups}}))return;
      chosen=group;
      selectedName.textContent=group.name;
      selectedButton?.setAttribute("aria-pressed","false");
      selectedButton?.closest(".review-range")?.classList.remove("range-selected");
      control.closest(".review-range")?.classList.add("range-selected");
      selectedButton=control;
      control.setAttribute("aria-pressed","true");
    }
    const rail=element("div");rail.className="review-suggestions";
    shell.append(element("h3","✦ مقترح لك"),rail);
    function suggest(name,summary,keys,symbol){
      if(!keys.length)return;
      const card=button("",()=>select({name,keys,kind:"review"},card),rail);
      card.setAttribute("aria-pressed","false");
      card.append(element("span",symbol),element("strong",name),element("small",summary),element("small",verseLabel(keys[0])));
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
    function reorder(group,target){
      if(!target || group===target)return;
      const next=[...custom];
      const dest=next.indexOf(target);
      next.splice(next.indexOf(group),1);next.splice(dest,0,group);
      if(commit({review:{active:model().active,groups:memory?[memory,...next]:next}}))showReviewGroups(back);
    }
    function appendGroup(group){
      const line=element("div");line.className="exam-item review-range";list.append(line);
      line.dataset.range=group.id;
      if(group===memory)line.classList.add("review-personal");
      const choose=button("",()=>select(group,choose),line);
      const icon=group.name.match(/^(📖|🌙|🌿|⭐|🕌|💎)\s*/u);
      choose.append(element("span",group===memory?"🧠":icon?.[1] || "📖"),
        element("strong",group.name.slice(icon?.[0].length||0) || group.name),
        element("small",group===memory?"الحفظ":verseLabel(group.keys[0])+(group.keys.length>1?" – "+verseLabel(group.keys.at(-1)):"")),
        element("b","✓"));
      choose.setAttribute("aria-pressed",String(group===chosen));
      if(group===chosen){selectedButton=choose;line.classList.add("range-selected");}
      const i=custom.indexOf(group);
      const move=i>=0 && custom.length>1
        ?id=>reorder(group,custom.find(g=>g.id===id)):null;
      const score=element("div");score.className="review-grade";
      const meter=element("progress"),value=element("bdi");
      meter.max=100;
      meter.setAttribute("aria-label","درجة آخر اختبار من مئة");
      const reset=button("",()=>{
        const updated=groups.map(g=>{
          if(g!==group)return g;
          const {score100,...clean}=g;
          return clean;
        });
        const y=panel.scrollTop;
        if(commit({review:{active:model().active,groups:updated}})){
          showReviewGroups(back);panel.scrollTop=y;
        }
      },score,"grade-reset");
      reset.setAttribute("aria-label","تصفير نتيجة "+group.name);
      reset.title="تصفير نتيجة الاختبار";
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      const path=document.createElementNS(svg.namespaceURI,"path");
      svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
      path.setAttribute("d","M4 4v6h6M4 10a8 8 0 1 1 1 6");
      svg.append(path);reset.append(svg);
      const graded=Number.isInteger(group.score100)&&group.score100>=0&&group.score100<=10000;
      reset.disabled=!graded;
      meter.value=graded?group.score100/100:0;
      value.textContent=graded?arabic(meter.value)+"٪":"لم يُختبر";
      score.prepend(meter,value);line.append(score);
      const actions=element("div");actions.className="review-actions";line.append(actions);
      const tray=rowTray(line,choose,actions);
      choose.setAttribute("aria-description","اسحب لليسار للتعديل أو الحذف ولليمين للإغلاق.");
      if(move){
        choose.setAttribute("aria-description",choose.getAttribute("aria-description")+" اضغط مطولًا واسحب لتغيير الترتيب.");
        choose.setAttribute("aria-keyshortcuts","ArrowLeft ArrowRight Alt+ArrowUp Alt+ArrowDown");
        choose.addEventListener("keydown",e=>{
          if(!e.altKey || !["ArrowUp","ArrowDown"].includes(e.key))return;
          e.preventDefault();reorder(group,custom[i+(e.key==="ArrowUp"?-1:1)]);
        });
      }
      bindTrayDrag(choose,tray,move);
      bindTrayDrag(score,tray,move);
      rowAction(actions,"edit","تعديل",()=>editGroup(group,group===memory));
      rowAction(actions,"delete","حذف",()=>remove(group));
    }
    if(memory)appendGroup(memory);
    pagedRows(custom,appendGroup,list,24,"exam-more");
    const dock=element("div");dock.className="exam-group-dock";shell.append(dock);
    const home=button("المصحف",closeScreen,dock,"review-home-link");
    home.setAttribute("aria-label","العودة إلى المصحف");
    const begin=button("",()=>{
      if(listener==="idle")window.exam.start(chosen);
    },dock,"review-start");
    begin.setAttribute("aria-label","بدء الاختبار");
    const play=document.createElementNS("http://www.w3.org/2000/svg","svg");
    play.setAttribute("viewBox","0 0 24 24");play.setAttribute("aria-hidden","true");
    const triangle=document.createElementNS(play.namespaceURI,"path");
    triangle.setAttribute("d","M6 4.6Q6 2.4 8 3.5L21 11Q22.6 12 21 13L8 20.5Q6 21.6 6 19.4Z");
    play.append(triangle);begin.append(play);
    button("＋",addReviewGroup,dock,"exam-add").setAttribute("aria-label","إنشاء نطاق مخصّص");
  }
  function remove(group){
    if(!confirm("حذف «"+group.name+"»؟"))return;
    const m=model(),groups=m.groups.filter(g=>g.id!==group.id);
    if(commit({review:{groups,active:m.active===group.id?"":m.active}}))showReviewGroups();
  }
  function addReviewGroup(){editGroup();}
  function editGroup(original,memory=false) {
    if(listener!=="idle" && !window.exam?.capturing()) return notice("أوقف التسميع قبل تعديل مجموعات المراجعة.");
    const draft = {name:original?.name || (memory?"محفوظاتي":""),kind:memory?"memorize":original?.kind || "review",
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
      if(memory && !original)label.hidden=true;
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
        if(original?.score100!=null && original.kind===group.kind &&
          original.keys.length===group.keys.length && original.keys.every((v,i)=>v===group.keys[i]))
          group.score100=original.score100;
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
      if(memory && !original){saveGroup.click();return;}
      if(!original)input.focus({preventScroll:true});
      if(original) button("حذف المجموعة",()=>remove(original),row());
    }
    if(original)edit();else chooseScope();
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
  Object.assign(window,{setupReview,showReviewGroups,addReviewGroup});
})();
