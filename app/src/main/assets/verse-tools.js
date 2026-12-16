"use strict";
(() => {
  const layer=get("verseLayer"), rail=get("pageRail"), preview=rail.querySelector("output");
  const stopButton=get("stopVerse");
  const names={easy:"التفسير الميسّر",short:"المختصر في تفسير القرآن الكريم",words:"غريب القرآن ومعاني الكلمات"};
  const icons={
    book:'<path d="M2 4q5-2 10 1 5-3 10-1v15q-5-1-10 1-5-2-10-1ZM12 5v15"/>',
    play:'<path fill="currentColor" d="M6 4v16l14-8Z"/>',
    save:'<path d="M5 3h14v18l-7-5-7 5Z"/>',
    share:'<circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-4M9 14l6 4"/>',
    image:'<rect x="2" y="3" width="20" height="18" rx="3"/><circle cx="8" cy="9" r="2"/><path d="m3 18 5-5 3 3 5-6 6 7"/>',
    copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16H3V3h13v2"/>',
    multi:'<path d="m2 6 2 2 4-4M11 6h11M2 14l2 2 4-4m3 2h11M11 20h11"/>',
    note:'<path d="M21 4H3v14h5v4l5-4h8ZM7 9h10M7 13h6"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>'
  };
  let serial=0, selected=[], anchor, multiple=false, timer, held, play=null;
  const requests=new Map(), available=new Set();
  function native(action, args={}, callback=()=>{}) {
    const id=++serial;
    if (!host?.verseAction) { callback("failed","افتح الميزة في تطبيق أندرويد.");return id; }
    if (!["stop","cancelImage","share"].includes(action))requests.set(id,callback);
    host.verseAction(action,JSON.stringify({id,...args}));
    return id;
  }
  window.verseReply=(id,kind,value)=>{
    const receive=requests.get(id);
    if(kind!=="playing")requests.delete(id);
    receive?.(kind,value);
  };
  native("list",{},(kind,ids)=>{
    if(kind==="list")for(const name of ids.split(","))if(owns(names,name))available.add(name);
  });
  function syncPage(){
    rail.setAttribute("aria-valuenow",state.page);
    rail.setAttribute("aria-valuetext","صفحة "+arabic(state.page));
    rail.style.setProperty("--portion",(state.page-1)/603);
  }
  syncPage();
  let dragging=null,startY=0,startPage=1;
  function slide(e) {
    const box=rail.getBoundingClientRect();
    const dy=e.clientY-startY;
    dragging=Math.abs(dy)<3?startPage:pageNumber(startPage+Math.round(603*dy/Math.max(1,box.height-36)));
    rail.style.setProperty("--portion",(dragging-1)/603);
    preview.hidden=false;
    preview.textContent="صفحة "+arabic(dragging);
  }
  rail.onpointerdown=e=>{
    if(!e.isPrimary)return;
    dismiss();clearTimeout(tapTimer);tapTimer=null;
    startY=e.clientY;startPage=state.page;
    rail.setPointerCapture(e.pointerId);slide(e);
  };
  rail.onpointermove=e=>{if(dragging!==null && rail.hasPointerCapture(e.pointerId))slide(e);};
  rail.onpointerup=e=>{
    if(dragging===null || !e.isPrimary)return;
    slide(e);const page=dragging;dragging=null;preview.hidden=true;
    if(page!==state.page)jump(page);
    syncPage();
  };
  rail.onpointercancel=()=>{dragging=null;preview.hidden=true;syncPage();};
  rail.onkeydown=e=>{
    const next={ArrowUp:state.page-1,ArrowDown:state.page+1,Home:1,End:604,PageUp:state.page-10,PageDown:state.page+10};
    if(owns(next,e.key)){e.preventDefault();jump(next[e.key]);}
  };
  function mark(){
    for(const [key,groups] of svgGroups){
      for(const g of groups){
        const active=selected.includes(key);
        g.classList.toggle("verse-selected",active);
        g.querySelector(".selection-ink")?.remove();
        if(!active || !g.dataset.token)continue;
        const box=g.getBBox(),rect=document.createElementNS(g.namespaceURI,"rect");
        for(const field of ["x","y","width","height"])rect.setAttribute(field,box[field]);
        rect.setAttribute("rx","280");
        rect.setAttribute("class","selection-ink");g.prepend(rect);
      }
    }
  }
  let pendingImage=null;
  function dismiss(){
    if(pendingImage!==null){
      requests.delete(pendingImage);pendingImage=null;native("cancelImage");
    }
    clearTimeout(timer);held=null;
    if(layer.hidden)return false;
    selected=[];multiple=false;layer.hidden=true;layer.replaceChildren();mark();
    return true;
  }
  function open(key,x,y) {
    if(!validKey(key))return;
    selected=[key];anchor={x,y};multiple=false;
    layer.hidden=false;mark();wheel();
  }
  function icon(title,id,action,parent) {
    const btn=button("",action,parent,"round-tool");
    btn.title=title;btn.setAttribute("aria-label",title);
    btn.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[id]+'</svg>';
    return btn;
  }
  function wheel(){
    layer.replaceChildren();multiple=false;
    const ring=element("div");ring.className="verse-wheel";layer.append(ring);
    ring.setAttribute("role","dialog");ring.setAttribute("aria-label","أدوات الآية");
    const x=Math.max(100,Math.min(innerWidth-100,anchor.x));
    const y=Math.max(104,Math.min(innerHeight-104,anchor.y));
    ring.style.left=x+"px";ring.style.top=y+"px";
    [
      ["حفظ في قائمة","save",()=>saveSheet(true)],
      ["تشغيل وتكرار","play",playSheet],
      ["مشاركة النص","share",()=>share("share")],
      ["مشاركة صورة","image",()=>share("image")],
      ["نسخ النص","copy",()=>share("copy")],
      ["تحديد آيات أخرى","multi",chooseMore],
      ["ملاحظة","note",()=>saveSheet(false)],
      ["التفسير","book",()=>commentary(selected[0])]
    ].forEach(([title,id,fn],i)=>{
      const btn=icon(title,id,fn,ring);
      const angle=i*Math.PI/4;
      btn.style.left=(50+36*Math.sin(angle))+"%";
      btn.style.top=(50-36*Math.cos(angle))+"%";
    });
    const exit=icon("إغلاق","close",dismiss,ring);exit.classList.add("hub");ring.prepend(exit);exit.focus({preventScroll:true});
  }
  function card(title) {
    layer.replaceChildren();
    const box=element("section");box.className="verse-card";
    box.setAttribute("role","dialog");box.setAttribute("aria-label",title);
    box.classList.toggle("lower",anchor.y<innerHeight*.46);
    const head=element("div");head.className="verse-card-title";
    head.append(element("h3",title));
    icon("إغلاق","close",dismiss,head);box.append(head);
    layer.append(box);box.tabIndex=-1;box.focus({preventScroll:true});
    return box;
  }
  function chooseMore(){
    multiple=true;layer.replaceChildren();
    const line=element("div");line.className="selection-bar";layer.append(line);
    button("تم · "+arabic(selected.length),wheel,line,"primary");
    button("آيات الصفحة",()=>{
      multiple=false;
      const box=card("اختيار الآيات");
      const done=button("تم",wheel,box,"primary");
      for(const key of svgGroups.keys()){
        const btn=button(verseLabel(key),()=>{
          toggleVerse(key);
          btn.setAttribute("aria-pressed",selected.includes(key));
          done.disabled=!selected.length;
          mark();
        },box,"verse-choice");
        btn.setAttribute("aria-pressed",selected.includes(key));
      }
    },line);
    icon("إلغاء","close",dismiss,line);
  }
  function toggleVerse(key){
    if(selected.includes(key))selected=selected.filter(v=>v!==key);
    else selected.push(key);
    selected.sort((a,b)=>ordinals.get(a)-ordinals.get(b));
  }
  function share(action){
    const text=selected.map(key=>{
      const [s,a]=key.split(":");
      let verse=Quran.verses[key].trim();
      if(a==="1" && s!=="1" && s!=="9")verse=verse.split(/\s+/u).slice(4).join(" ");
      return "﴿"+verse+"﴾\n"+verseLabel(key);
    }).join("\n\n");
    const box=card(action==="image"?"تجهيز الصورة…":action==="copy"?"نسخ النص":"مشاركة النص");
    if(text.length>18000){box.append(element("p","حدّد آيات أقل."));return;}
    const job=native(action,{text},(kind,value)=>{
      if(action==="image")pendingImage=null;
      if(!box.isConnected)return;
      if(kind==="failed")box.append(element("p",value));
      else dismiss();
    });
    if(action==="image" && requests.has(job))pendingImage=job;
    if(action==="share")dismiss();
  }
  function saveSheet(listMode){
    const box=card(listMode?"حفظ في قائمة":"ملاحظة");
    const keys=selected.slice();
    box.append(element("p",keys.length===1?verseLabel(keys[0]):"عدد الآيات المحددة "+arabic(keys.length)));
    const lists=element("select"),name=element("input");
    if(listMode){
      lists.setAttribute("aria-label","اختيار القائمة");
      lists.add(new Option("قائمة جديدة",""));
      for(const label of Object.keys(state.lists))lists.add(new Option(label,label));
      name.placeholder="اسم القائمة الجديدة";name.maxLength=50;name.setAttribute("aria-label",name.placeholder);
      lists.onchange=()=>{name.hidden=!!lists.value;};
      box.append(lists,name);
    }
    const note=element("textarea");
    note.maxLength=1500;note.placeholder=keys.length>1?"إضافة ملاحظة لكل آية":"ملاحظة على الآية";
    note.setAttribute("aria-label",note.placeholder);
    if(keys.length===1)note.value=state.notes[keys[0]]||"";
    const msg=element("p");msg.setAttribute("role","alert");box.append(note,msg);
    button("حفظ",()=>{
      const label=lists.value || name.value.trim(),notes={...state.notes};
      if(listMode && !label){name.focus();msg.textContent="أدخل اسم القائمة.";return;}
      for(const key of keys){
        if(note.value.trim()){
          const full=(keys.length>1 && notes[key]?notes[key]+"\n":"")+note.value.trim();
          if(full.length>1500){msg.textContent="الملاحظة طويلة جدًا.";return;}
          notes[key]=full;
        }else if(keys.length===1)delete notes[key];
      }
      const changes={notes};
      if(listMode){
        const prior=owns(state.lists,label)?state.lists[label]:[];
        changes.lists={...state.lists,[label]:[...new Set([...prior,...keys])]};
      }
      if(commit(changes)){paint();dismiss();}
      else msg.textContent="تعذّر الحفظ.";
    },box,"primary");
  }
  function download(source,button,done){
    button.disabled=true;button.textContent="جارٍ التنزيل…";
    native("download",{source},(kind,text)=>{
      button.disabled=false;
      if(kind==="download"){
        available.add(source);
        if(button.isConnected)done();
      }else button.textContent=text+" اضغط للمحاولة.";
    });
  }
  function library(){
    openPanel("التفسير ومعاني الكلمات",showSettings);
    body.append(element("p","اختر كتابًا لتنزيله والرجوع إليه دون إنترنت. المصدر الموسوعة القرآنية · quranpedia.net"));
    const entries=new Map();
    function refreshBooks(){
      for(const [id,button] of entries)if(available.has(id)){
        button.textContent=names[id]+(id===state.commentary?" · المختار":" · اختيار");
      }
    }
    for(const [source,title] of Object.entries(names)){
      const btn=button(title+(available.has(source)?(source===state.commentary?" · المختار":" · اختيار"):" · تنزيل"),()=>{
        const done=()=>{commit({commentary:source});refreshBooks();};
        if(available.has(source))done();else download(source,btn,done);
      },row(),"entry");
      entries.set(source,btn);
    }
  }
  function commentary(key){
    const box=card("تفسير الآية");
    const source=state.commentary;
    const select=element("select");select.setAttribute("aria-label","كتاب التفسير");
    for(const [id,label] of Object.entries(names))select.add(new Option(label,id));
    select.value=source;
    select.onchange=()=>{if(commit({commentary:select.value}))commentary(key);};
    box.append(select);
    if(selected.length>1){
      const verse=element("select");verse.setAttribute("aria-label","الآية");
      for(const id of selected)verse.add(new Option(verseLabel(id),id));
      verse.value=key;verse.onchange=()=>commentary(verse.value);box.append(verse);
    }else box.append(element("small",verseLabel(key)));
    const content=element("p");content.className="explanation";content.setAttribute("role","status");box.append(content);
    if(!available.has(source)){
      const btn=button("تنزيل الكتاب",()=>download(source,btn,()=>commentary(key)),box,"primary");
    }else{
      content.textContent="جارٍ فتح التفسير…";
      native("read",{source,key},(kind,text)=>{
        if(content.isConnected)content.textContent=text || "لا يوجد شرح لهذه الآية في هذا الكتاب. اختر كتابًا آخر.";
      });
    }
    box.append(element("small","الموسوعة القرآنية · quranpedia.net"));
  }
  function stop(){
    if(!play)return;
    clearTimeout(play.timer);play=null;
    stopButton.hidden=true;
    native("stop");
  }
  stopButton.onclick=stop;
  document.addEventListener("visibilitychange",()=>{if(document.hidden){stop();if(pendingImage!==null)dismiss();}});
  function playSheet(){
    const box=card("تشغيل التحديد");
    if(listener!=="idle"){box.append(element("p","أوقف التسميع قبل تشغيل التلاوة."));return;}
    function field(title,choices){
      const label=element("label",title), select=element("select");label.append(select);box.append(label);
      for(const [value,name] of choices)select.add(new Option(name,String(value)));
      return select;
    }
    const source=field("القارئ", [["afasy","مشاري العفاسي"],["husary","محمود خليل الحصري"]]);
    const count=field("تكرار التحديد",[[1,"مرة واحدة"],[2,"مرتان"],[3,"٣ مرات"],[5,"٥ مرات"],[-1,"عدد مخصّص"],[0,"بلا نهاية"]]);
    const custom=element("input");custom.type="number";custom.required=true;custom.inputMode="numeric";custom.min="1";custom.max="9999";custom.value="10";
    custom.hidden=true;custom.setAttribute("aria-label","عدد مرات التكرار");box.append(custom);
    count.onchange=()=>{custom.hidden=count.value!=="-1";};
    const each=field("تكرار كل آية", [1,2,3,4,5,0].map(n=>[n,n?arabic(n):"بلا نهاية"]));
    if(selected.length>1)box.append(element("small","عند تكرار كل آية بلا نهاية يستمر تشغيل الآية الأولى حتى الإيقاف."));
    const delay=field("الفاصل بالثواني",Array.from({length:11},(_,i)=>[i,arabic(i)]));
    box.append(element("small","التلاوة عبر الإنترنت · EveryAyah.com"));
    button("تشغيل",()=>{
      const rounds=count.value==="-1"?Number(custom.value):Number(count.value);
      if(count.value==="-1" && (!Number.isInteger(rounds)||rounds<1||rounds>9999)){custom.focus();custom.reportValidity();return;}
      stop();
      play={keys:selected.slice(),index:0,rounds,round:1,each:Number(each.value),repeat:1,delay:Number(delay.value),source:source.value};
      dismiss();stopButton.hidden=false;playOne(play);
    },box,"primary");
  }
  function playOne(p){
    if(play!==p)return;
    const key=p.keys[p.index];
    stopButton.setAttribute("aria-label","إيقاف · "+verseLabel(key));
    native("play",{key,source:p.source},(kind,text)=>{
      if(play!==p || kind==="playing")return;
      if(kind==="ended"){
        if(p.each && ++p.repeat>p.each){
          p.repeat=1;p.index++;
          if(p.index===p.keys.length){
            p.index=0;
            if(p.rounds && ++p.round>p.rounds){stop();return;}
          }
        }
        p.timer=setTimeout(()=>playOne(p),p.delay*1000);
      }else{
        stop();
        if(kind==="failed" && panel.hidden && layer.hidden){
          layer.hidden=false;
          card("التلاوة").append(element("p",text));
        }
      }
    });
  }
  function keyAt(target){return target.closest("[data-word-verse]")?.dataset.wordVerse || target.closest("[data-verse-number]")?.dataset.verseNumber;}
  reader.addEventListener("contextmenu",e=>e.preventDefault());
  reader.addEventListener("pointerdown",e=>{
    if (!e.isPrimary || !layer.hidden) return;
    const key=keyAt(e.target);
    if(!validKey(key))return;
    held={x:e.clientX,y:e.clientY};
    timer=setTimeout(()=>{
      if(!held)return;
      clearTimeout(tapTimer);tapTimer=null;gesture=null;
      open(key,held.x,held.y);
      held=null;
    },460);
  },true);
  reader.addEventListener("pointermove",e=>{
    if(held && Math.hypot(e.clientX-held.x,e.clientY-held.y)>10){held=null;clearTimeout(timer);}
  });
  for(const type of ["pointerup","pointercancel"])document.addEventListener(type,()=>{
    held=null;clearTimeout(timer);
  },true);
  // When a long press ends, consume its synthetic click. A later tap on
  // another word can extend the selection without entering the verse editor.
  let skipClick=false;
  reader.addEventListener("pointerup",()=>{
    if (!layer.hidden && !multiple) {skipClick=true;setTimeout(()=>{skipClick=false;},320);}
  },true);
  document.addEventListener("pointerdown",e=>{
    skipClick=false;
    if(layer.hidden || layer.contains(e.target))return;
    if(!multiple || !reader.contains(e.target)) {
      if(reader.contains(e.target)){skipClick=true;suppressClick=true;setTimeout(()=>suppressClick=false,360);}
      dismiss();
    }
  },true);
  document.addEventListener("click",e=>{
    if(skipClick && e.detail){skipClick=false;e.preventDefault();e.stopImmediatePropagation();}
  },true);
  reader.addEventListener("click",e=>{
    if(layer.hidden)return;
    e.stopImmediatePropagation();
    if(!multiple){dismiss();return;}
    const key=keyAt(e.target);
    if(validKey(key)){
      toggleVerse(key);
      if(!selected.length){dismiss();return;}
      mark();chooseMore();
    }
  },true);
  layer.addEventListener("keydown",e=>{
    if(e.key==="Escape"){dismiss();return;}
    if(e.key!=="Tab")return;
    const controls=[...layer.querySelectorAll("button,input,select,textarea")].filter(b=>!b.disabled && !b.hidden);
    const i=controls.indexOf(document.activeElement);
    if(i===-1 || (e.shiftKey ? i===0 : i===controls.length-1)){
      e.preventDefault();controls[e.shiftKey?controls.length-1:0]?.focus();
    }
  });
  window.verseUI={syncPage,open,dismiss,stop,library};
})();
