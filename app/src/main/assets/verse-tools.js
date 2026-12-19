"use strict";
(() => {
  const layer=get("verseLayer");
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
    note:'<path d="M14 3H5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M7 1v4m4-4v4M6 9h5m-5 4h2m3 2 9-9 3 3-9 9-4 1zM18 8l3 3"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>'
  };
  let serial=0, selected=[], origin, anchor, multiple=false, timer, held, play=null;
  const requests=new Map(), available=new Set();
  function native(action, args={}, callback=()=>{}) {
    const id=++serial;
    if (!host?.verseAction) { callback("failed","افتح الميزة في تطبيق أندرويد.");return id; }
    if (!["stop","cancelImage","share","previous","next","pause","resume","configure","sync"].includes(action))requests.set(id,callback);
    try{host.verseAction(action,JSON.stringify({id,...args}));}
    catch(_){
      requests.delete(id);
      callback("failed","تعذّر إتمام الطلب. حاول مجددًا.");
    }
    return id;
  }
  window.verseReply=(id,kind,value)=>{
    const receive=requests.get(id);
    if(!["playing","paused","loading","credited"].includes(kind))requests.delete(id);
    receive?.(kind,value);
  };
  let booksLoaded=false;
  function loadBooks(container,done){
    native("list",{},(kind,ids)=>{
      if(kind==="list"){
        booksLoaded=true;
        for(const name of ids.split(","))if(owns(names,name))available.add(name);
      }
      if(!container.isConnected)return;
      if(booksLoaded)done();
      else container.textContent="تعذّر فتح قائمة التفاسير. أعد المحاولة.";
    });
  }
  // Work in page coordinates so selection follows zoom without allocating a
  // target per word. Do the geometry pass only on a hold or selection edit.
  function lineRuns(svg){
    const rows=new Map(), inverse=svg.getScreenCTM().inverse();
    for(const [key,groups] of svgGroups)for(const group of groups){
      const baseline=group.dataset.baseline;
      if(!baseline)continue;
      const box=group.getBBox(), matrix=inverse.multiply(group.getScreenCTM());
      const x=box.x*matrix.a+matrix.e, y=box.y*matrix.d+matrix.f;
      if(!rows.has(baseline))rows.set(baseline,{runs:[],top:Infinity,bottom:-Infinity});
      const row=rows.get(baseline);
      row.top=Math.min(row.top,y+matrix.d*box.height);
      row.bottom=Math.max(row.bottom,y);
      let run=row.runs.at(-1);
      if(run?.key!==key){
        run={key,left:Infinity,right:-Infinity};row.runs.push(run);
      }
      run.left=Math.min(run.left,x);
      run.right=Math.max(run.right,x+matrix.a*box.width);
    }
    const lines=Array.from(rows.values()).sort((a,b)=>a.top-b.top);
    return lines.flatMap((row,i)=>{
      const before=lines[i-1],after=lines[i+1];
      const top=before?Math.max(row.top-4,(before.bottom+row.top)/2):row.top-3;
      const bottom=after?Math.min(row.bottom+4,(row.bottom+after.top)/2):row.bottom+3;
      return row.runs.map(({key,left,right},j)=>{
        const prev=row.runs[j-1],next=row.runs[j+1];
        return {key,top,bottom,left:next?(next.right+left)/2:left-2,
          right:prev?(prev.left+right)/2:right+2};
      });
    });
  }
  // Adjacent SVGs remain cached when detached. Clear the original painted
  // elements even if a page turn has already replaced the visible document.
  let paintedBands=null;
  const paintedPaths=[];
  function clearMark(){
    paintedBands?.remove();paintedBands=null;
    for(const path of paintedPaths)path.classList.remove("verse-selected");
    paintedPaths.length=0;
  }
  function mark(){
    clearMark();
    const activeKeys=selected.length ? selected : play?.sounding && !play.chapter ? [play.sounding] : [];
    if(!activeKeys.length)return;
    const svg=reader.querySelector("svg");
    if(!svg)return;
    if(reader.dataset.mode==="print"){
      // The print already has exact per-verse polygons, including partial lines.
      for(const [key,[polygon]] of svgGroups)if(activeKeys.includes(key)){
        polygon.classList.add("verse-selected");paintedPaths.push(polygon);
      }
      return;
    }
    const bands=document.createElementNS(svg.namespaceURI,"g");
    bands.setAttribute("class","selection-bands");
    for(const {key,left,right,top,bottom} of lineRuns(svg)){
      if(!activeKeys.includes(key))continue;
      const rect=document.createElementNS(svg.namespaceURI,"rect");
      rect.setAttribute("x",left);rect.setAttribute("y",top);
      rect.setAttribute("width",right-left);rect.setAttribute("height",bottom-top);
      rect.setAttribute("rx",1.4);
      bands.append(rect);
    }
    if(bands.childElementCount){paintedBands=bands;svg.prepend(bands);}
  }
  let pendingImage=null;
  function dismiss(){
    if(pendingImage!==null){
      requests.delete(pendingImage);pendingImage=null;native("cancelImage");
    }
    clearTimeout(timer);held=null;
    if(layer.hidden)return false;
    origin=null;selected=[];multiple=false;layer.hidden=true;layer.classList.remove("audio-overlay");layer.replaceChildren();mark();
    return true;
  }
  function open(key,x,y) {
    if(!validKey(key))return;
    origin=key;selected=[key];anchor={x,y};multiple=false;
    layer.classList.remove("audio-overlay");layer.hidden=false;mark();wheel();
  }
  function icon(title,id,action,parent) {
    const btn=button("",action,parent,"round-tool");
    btn.title=title;btn.setAttribute("aria-label",title);
    btn.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[id]+'</svg>';
    return btn;
  }
  function status(btn,count,label){
    if(!count)return;
    btn.classList.add("recorded");
    if(selected.length>1)btn.dataset.count=arabic(count);
    btn.setAttribute("aria-description",label+" · "+arabic(count));
  }
  function positionWheel(ring,x,y){
    const frame=reader.getBoundingClientRect();
    const top=frame.height>=210?frame.top+105:104;
    const bottom=frame.height>=210?frame.bottom-105:innerHeight-104;
    ring.style.left=Math.max(100,Math.min(innerWidth-100,x))+"px";
    ring.style.top=Math.max(top,Math.min(bottom,y))+"px";
  }
  function savedCount(){
    // A long press usually selects one verse. Do not copy the entire library.
    if(selected.length===1){
      const key=selected[0];
      return hasBookmark(key) || Object.values(state.lists).some(keys=>keys.includes(key)) ? 1 : 0;
    }
    const missing=new Set(selected.filter(key=>!hasBookmark(key)));
    for(const keys of Object.values(state.lists)){
      if(!missing.size)break;
      for(const key of keys)missing.delete(key);
    }
    return selected.length-missing.size;
  }
  function wheel(){
    layer.replaceChildren();multiple=false;
    const ring=element("div");ring.className="verse-wheel";layer.append(ring);
    ring.setAttribute("role","dialog");ring.setAttribute("aria-label","أدوات الآية");
    positionWheel(ring,anchor.x,anchor.y);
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
      if(id==="note")status(btn,selected.filter(key=>state.notes[key]?.trim()).length,"آيات بملاحظات");
      if(id==="save")status(btn,savedCount(),"آيات محفوظة");
      const angle=i*Math.PI/4;
      btn.style.left=(50+36*Math.sin(angle))+"%";
      btn.style.top=(50-36*Math.cos(angle))+"%";
    });
    // Drag the hub to uncover verses underneath the wheel without losing the anchor.
    let drag=null,moved=false;
    const exit=icon("إغلاق","close",event=>{if(!moved||!event.detail)dismiss();},ring);
    exit.classList.add("hub");ring.prepend(exit);
    exit.setAttribute("aria-description","اسحب لتحريك الأدوات");
    exit.onpointerdown=e=>{
      moved=false;
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:ring.offsetLeft,top:ring.offsetTop};
      exit.setPointerCapture(e.pointerId);
    };
    exit.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!moved && Math.hypot(dx,dy)<8)return;
      moved=true;
      positionWheel(ring,drag.left+dx,drag.top+dy);
    };
    exit.onlostpointercapture=()=>{drag=null;};
    exit.focus({preventScroll:true});
  }
  function card(title,style="") {
    layer.replaceChildren();
    const box=element("section");box.className="verse-card";
    box.setAttribute("role","dialog");box.setAttribute("aria-label",title);
    if(style)box.classList.add(style);
    else box.classList.toggle("lower",(anchor?.y??innerHeight)<innerHeight*.46);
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
    if(!selected.includes(origin))origin=selected[0];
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
    if(!booksLoaded){
      const wait=element("p","جارٍ فتح الكتب…");
      body.append(wait);loadBooks(wait,library);return;
    }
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
  const passages=new Map();
  function commentary(key,source=available.has(state.commentary)?state.commentary:
    available.values().next().value || state.commentary){
    const box=card("تفسير الآية","commentary-card");
    if(!booksLoaded){
      const wait=element("p","جارٍ فتح الكتب…");
      box.append(wait);loadBooks(wait,()=>commentary(key));return;
    }
    const select=element("select");select.setAttribute("aria-label","كتاب التفسير");
    for(const [id,label] of Object.entries(names))select.add(new Option(label+(available.has(id)?"":" · تنزيل"),id));
    select.value=source;
    select.onchange=()=>{
      if(available.has(select.value))commit({commentary:select.value});
      commentary(key,select.value);
    };
    box.querySelector("h3").replaceWith(select);
    if(selected.length>1){
      const verse=element("select");verse.setAttribute("aria-label","الآية");
      for(const id of selected)verse.add(new Option(verseLabel(id),id));
      verse.value=key;verse.onchange=()=>commentary(verse.value,source);box.append(verse);
    }else box.append(element("small",verseLabel(key)));
    const content=element("p");content.className="explanation";content.setAttribute("role","status");box.append(content);
    if(!available.has(source)){
      const btn=button("تنزيل الكتاب وفتح التفسير",()=>download(source,btn,()=>{
        commit({commentary:source});
        commentary(key,source);
      }),box,"primary");
    }else{
      const id=source+"/"+key;
      if(passages.has(id))content.textContent=passages.get(id);
      else{
        const wait=setTimeout(()=>{if(content.isConnected)content.textContent="جارٍ فتح التفسير…";},150);
        native("read",{source,key},(kind,text)=>{
          clearTimeout(wait);
          if(kind==="read" && text){
            passages.set(id,text);
            if(passages.size>12)passages.delete(passages.keys().next().value);
          }
          if(content.isConnected)content.textContent=text || "لا يوجد شرح لهذه الآية في هذا الكتاب. اختر كتابًا آخر.";
        });
      }
    }
    box.append(element("small","الموسوعة القرآنية · quranpedia.net"));
  }
  // Android owns the queue, timing and audio focus. The page only mirrors
  // its current item and renders one control surface at a time.
  const settings={each:1,count:1,delay:0,speed:1,offlineOnly:false};
  const transportIcons={
    previous:'<path d="M20 5v14M5 5l11 7-11 7Z"/>',
    next:'<path d="M4 5v14M19 5 8 12l11 7Z"/>',
    pause:'<path stroke-width="4" d="M8 5v14M16 5v14"/>',
    stop:'<rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/>',
    options:'<path d="M3 5h5m5 0h8M3 12h10m5 0h3M3 19h2m5 0h11"/><circle cx="10.5" cy="5" r="2.5"/><circle cx="15.5" cy="12" r="2.5"/><circle cx="7.5" cy="19" r="2.5"/>',
    voice:'<path d="M3 11v3m4-7v10m5-14v18m5-14v10m4-7v4"/>',
    delay:'<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m0 4v4l3 2m3-8 2-2"/>',
    speed:'<path d="M4 19a10 10 0 1 1 16 0ZM12 15l5-6M5 12l2 1m1-6 1 2m3-3v2"/><circle cx="12" cy="15" r="1.3"/>',
    each:'<path d="M3 11V9a4 4 0 0 1 4-4h13l-3-3m3 3-3 3m4 5v2a4 4 0 0 1-4 4H4l3 3m-3-3 3-3m3-5 2-2v6"/>',
    count:'<path d="M3 12V9a4 4 0 0 1 4-4h13l-3-3m3 3-3 3m4 4v3a4 4 0 0 1-4 4H4l3 3m-3-3 3-3M9 10h6m-6 4h6"/>'
  };
  function glyph(id){
    return '<svg aria-hidden="true" viewBox="0 0 24 24">'+(transportIcons[id]||icons[id])+'</svg>';
  }
  function div(parent,css){
    const node=element("div");node.className=css;parent.append(node);return node;
  }
  function audioSheet(title,style){
    layer.hidden=false;
    layer.classList.add("audio-overlay");
    const box=card(title,style);
    box.classList.add("audio-sheet");
    const head=box.querySelector(".verse-card-title");
    let start;
    head.onpointerdown=e=>{if(!e.target.closest("button")){start=e.clientY;head.setPointerCapture(e.pointerId);}};
    head.onpointerup=e=>{if(start!=null && e.clientY-start>55)dismiss();start=null;};
    head.onpointercancel=()=>{start=null;};
    return box;
  }
  function here(){
    const page=pageMap()[displayPage()];
    return selected[0]||play?.key||(page.includes(state.selection)?state.selection:page[0]);
  }
  function locationOf(key){
    const [chapter,verse]=key.split(":"),at=ordinals.get(key);
    const position=list=>{
      let low=0,high=list.length;
      while(low+1<high){
        const mid=(low+high)>>1;
        if(ordinals.get(list[mid])<=at)low=mid;else high=mid;
      }
      return low;
    };
    const page=pageMap()[displayPage()]?.includes(key)?displayPage():pageFor(key);
    const quarter=position(quarterStarts);
    return {chapter,verse,page,quarter,hizb:1+Math.floor(quarter/4),juz:position(Quran.juz)};
  }
  function voiceButton(box,back){
    const [,label,,whole]=voiceById.get(back===playSheet?state.reciter:play?.source||state.reciter);
    const choice=button("",()=>chooseVoice(back),box,"voice-choice");
    choice.innerHTML=glyph("voice");
    const text=div(choice,"voice-title");
    text.append(element("b",label),element("span",whole?"سور كاملة · متصل":"آية بآية"));
    choice.setAttribute("aria-label","اختيار القارئ · "+label);
  }
  function chooseVoice(back,verseOnly=false){
    const box=audioSheet("اختيار القارئ","voice-picker");
    const search=element("input");search.type="search";search.placeholder="ابحث عن قارئ أو رواية";
    search.setAttribute("aria-label",search.placeholder);box.append(search);
    const list=div(box,"voice-list");
    for(const [id,label,,chapter] of orderedReciters()){
      if((verseOnly && chapter) || (play?.scheduled && back!==playSheet && !verseOnly && chapter!==play.chapter))continue;
      const row=div(list,"reciter-line");
      const item=button(label,()=>{
        if(state.reciter!==id && !commit({reciter:id}))return;
        if(!verseOnly && back!==playSheet && play && play.source!==id){
          if(chapter!==play.chapter){
            // Timings are not interchangeable. Never expand a partial
            // selection to a full chapter without the reader's consent.
            if(!play.chapter)return startRange(play.keys,play.kind==="paused",play.breaks);
            const next=[],boundaries=[],gaps=new Set(play.breaks);
            play.keys.forEach((k,i)=>{
              if(gaps.has(i))boundaries.push(next.length);
              next.push(...chapterKeys(k.split(":")[0]));
            });
            return startRange(next,play.kind==="paused",boundaries);
          }
          play.source=id;
          native("configure",{source:id,label,...preferences(chapter)});
        }
        back();
      },row);
      reciterStar(row,id);
      item.append(element("small",chapter?"سور كاملة":"آية بآية"));
      item.dataset.source=id;item.setAttribute("aria-pressed",id===(back===playSheet||verseOnly?state.reciter:play?.source||state.reciter));
    }
    const empty=element("p","لا توجد نتائج");empty.hidden=true;box.append(empty);
    search.oninput=()=>{
      let count=0;
      for(const row of list.children){
        row.hidden=!matchesVoice(voiceById.get(row.dataset.reciterRow)[1],search.value);
        row.firstElementChild.hidden=row.hidden;
        if(!row.hidden)count++;
      }
      empty.hidden=!!count;
    };
  }
  function preferences(chapter){
    return {...settings,each:chapter?1:settings.each};
  }
  function controls(box){
    const grid=div(box,"audio-tuning");
    for(const [id,title,low,high] of [["delay","الفاصل",0,10],["speed","السرعة",3,20],["each","تكرار الآية",1,6],["count","تكرار المقطع",1,6]]){
      const tile=div(grid,"audio-step");tile.dataset.setting=id;
      tile.innerHTML=glyph(id);
      tile.append(element("span",title));
      const output=element("b");output.dir=id==="delay"?"rtl":"ltr";output.setAttribute("aria-live","polite");
      const halves=div(tile,"audio-halves");
      const repeat=high===6;
      function value(){
        return id==="speed"?Math.round(settings.speed*10):repeat&&!settings[id]?6:settings[id];
      }
      function adjust(delta){
        const next=Math.max(low,Math.min(high,value()+delta));
        settings[id]=id==="speed"?next/10:repeat&&next===6?0:next;
        if(play && !box.classList.contains("audio-scope"))native("configure",preferences(play.chapter));
        update();
      }
      function stepButton(delta){
        const btn=button("",()=>adjust(delta),halves);
        btn.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14'+(delta>0?'M12 5v14':'')+'"/></svg>';
        return btn;
      }
      const minus=stepButton(-1),plus=stepButton(1);
      halves.append(output);
      function update(){
        const n=value(),unsupported=id==="each"&&(play && !box.classList.contains("audio-scope")?play.chapter:voiceById.get(state.reciter)[3]);
        const text=unsupported?"—":repeat&&n===6?"∞":id==="speed"?arabic(n/10)+"×":id==="delay"?arabic(n)+" ث":arabic(n);
        output.textContent=text;
        minus.disabled=unsupported||n===low;
        plus.disabled=unsupported||n===high;
        minus.setAttribute("aria-label","تقليل "+title+" · "+text);
        plus.setAttribute("aria-label","زيادة "+title+" · "+text);
      }
      tile.updateValue=update;update();
    }
  }
  function action(box,id,fn){
    return button("",fn,box,"audio-"+id);
  }
  function setAction(btn,id,label,large){
    btn.setAttribute("aria-label",label);
    btn.innerHTML=glyph(id);
    if(large)btn.append(element("span",label));
  }
  function toggle(){
    if(play)native(play.kind==="paused"?"resume":"pause");
    else playSheet();
  }
  function refreshControls(){
    const ui=layer.firstElementChild;
    if(!ui)return;
    const large=ui.classList.contains("audio-settings");
    const toggleBtn=ui.querySelector(".audio-toggle");
    if(!toggleBtn)return;
    const pause=play && play.kind!=="paused";
    setAction(toggleBtn,pause?"pause":"play",pause?"إيقاف مؤقت":play?"استئناف":"تشغيل",large);
    if(pause)toggleBtn.setAttribute("aria-label","إيقاف مؤقت");
    for(const id of ["previous","next","stop"]){
      const btn=ui.querySelector(".audio-"+id);
      if(!btn)continue;
      btn.disabled=!play || (id==="previous" && (play.index==null?play.key===play.keys[0]:play.index===0)) ||
        (id==="next" && (play.index==null?play.key===play.keys.at(-1):play.index===play.keys.length-1));
    }
    if(large){
      const {chapter,page,hizb,juz}=locationOf(here());
      ui.querySelector("h3").textContent=Quran.chapters[chapter]+"  ·  "+arabic(page)+"  ·  جزء "+arabic(juz+1)+"  ·  حزب "+arabic(hizb);
    }
  }
  function transport(box,large){
    const group=div(box,"audio-transport");
    setAction(action(group,"previous",()=>native("previous")),"previous","السابق",large);
    action(group,"toggle",toggle);
    setAction(action(group,"stop",()=>{stop();dismiss();}),"stop","إيقاف",large);
    setAction(action(group,"next",()=>native("next")),"next","التالي",large);
    refreshControls();
  }
  function options(){
    if(!panel.hidden || listener!=="idle")return;
    const box=audioSheet("خيارات التلاوة","audio-settings");
    voiceButton(box,options);transport(box,true);controls(box);
  }
  function positionBar(){
    if(!layer.hidden && layer.querySelector(".audio-quick,.audio-bar")){
      const top=document.querySelector("#readingView footer").getBoundingClientRect().top;
      layer.style.setProperty("--player-footer",Math.max(0,innerHeight-top)+"px");
    }
  }
  window.addEventListener("resize",positionBar);
  function bar(shortcut){
    if(!panel.hidden || listener!=="idle")return;
    layer.hidden=false;layer.replaceChildren();
    layer.classList.remove("audio-overlay");
    const box=div(layer,shortcut?"audio-quick":"audio-bar");
    positionBar();
    box.tabIndex=-1;box.setAttribute("role","toolbar");box.setAttribute("aria-label","الاستماع");
    if(shortcut){
      action(box,"toggle",toggle);
      voiceButton(box,quick);refreshControls();
    }else transport(box,false);
    setAction(action(box,"options",options),"options","خيارات التلاوة",false);
    box.focus({preventScroll:true});
  }
  function quick(){bar(true);}
  function tap(){
    if(listener!=="idle" || !panel.hidden)return false;
    if(layer.hidden)bar(!play);else dismiss();
    return true;
  }
  function playSheet(){
    if(listener!=="idle"){
      audioSheet("التلاوة","audio-message").append(element("p","أوقف التسميع قبل تشغيل التلاوة."));
      return;
    }
    if(selected.length>1)return startRange(selected.slice());
    const key=here(),{chapter,verse,page,quarter,hizb,juz}=locationOf(key);
    const box=audioSheet("الاستماع إلى","audio-scope");
    const grid=div(box,"audio-ranges");
    function range(id,title,keys){
      const btn=button(title,()=>startRange(keys()),grid);btn.dataset.range=id;
    }
    function span(starts,i){
      return allKeys.slice(ordinals.get(starts[i]),ordinals.get(starts[i+1]));
    }
    range("verse","آية "+arabic(verse),()=>[key]);
    range("page","صفحة "+arabic(page),()=>pageMap()[page]);
    range("chapter",Quran.chapters[chapter],()=>chapterKeys(chapter));
    range("remainder",Quran.chapters[chapter]+" من آية "+arabic(verse),()=>chapterKeys(chapter).slice(Number(verse)-1));
    range("juz","الجزء "+arabic(juz+1),()=>span(Quran.juz,juz));
    range("quarter","الربع "+arabic(quarter%4+1)+" · حزب "+arabic(hizb),()=>span(quarterStarts,quarter));
    range("quran","القرآن كاملًا من هنا",()=>allKeys.slice(ordinals.get(key)));
    button("مخصّص",()=>customRange(key),grid).dataset.range="custom";
    voiceButton(box,playSheet);
    const streaming=element("label","البث عند غياب الملف · أوقفه لتنزيل السورة عند تشغيلها");
    streaming.className="audio-streaming";
    const check=element("input");check.type="checkbox";check.checked=!settings.offlineOnly;
    check.onchange=()=>{settings.offlineOnly=!check.checked;};
    streaming.append(check);box.append(streaming);
    controls(box);
  }
  function customRange(key){
    const box=audioSheet("نطاق مخصّص","audio-custom");
    function entry(title){
      const line=div(box,"audio-boundary");
      line.append(element("span",title));
      const surah=element("select"),verse=element("select");
      surah.setAttribute("aria-label",title+" سورة");verse.setAttribute("aria-label",title+" آية");
      for(const [id,name] of Object.entries(Quran.chapters))surah.add(new Option(name,id));
      surah.value=key.split(":")[0];
      surah.onchange=()=>{
        verse.replaceChildren();
        for(let i=1;i<=chapterSizes.get(Number(surah.value));i++)verse.add(new Option(arabic(i),String(i)));
      };
      surah.onchange();verse.value=key.split(":")[1];line.append(surah,verse);
      return ()=>ordinals.get(surah.value+":"+verse.value);
    }
    const first=entry("من"),last=entry("إلى");
    const msg=element("p");msg.setAttribute("role","alert");box.append(msg);
    button("تشغيل",()=>{
      const a=first(),b=last();
      if(a>b){msg.textContent="اختر نهاية تلي البداية.";return;}
      startRange(allKeys.slice(a,b+1));
    },box,"primary");
  }
  function playlistPreferences(saved=settings){
    // Persist playback controls only. Network policy remains device-wide.
    const {each,count,speed,delay}=saved;
    if(![each,count].every(n=>Number.isInteger(n)&&n>=0&&n<=5) ||
       !Number.isInteger(delay)||delay<0||delay>10 ||
       !Number.isFinite(speed)||speed<0.3||speed>2)return null;
    return {each,count,speed:Math.round(speed*10)/10,delay};
  }
  function startRange(keys,paused=false,breaks=[],bookmark=null,playback=null){
    if(listener!=="idle" || document.hidden || !panel.hidden || !keys.length || window.exam?.capturing())return;
    const [source,label,,chapter]=voiceById.get(bookmark?.source||state.reciter);
    let queue=keys,transitions=breaks;
    if(chapter && !bookmark?.voices){
      // A list may contain the same surah twice or out of canonical order.
      const gaps=new Set(breaks);
      queue=[];transitions=[];
      for(let i=0;i<keys.length;){
        const id=keys[i].split(":")[0],n=chapterSizes.get(Number(id));
        let j=0;
        while(j<n && keys[i+j]===id+":"+(j+1) && (!j||!gaps.has(i+j)))j++;
        if(!n || j!==n){queue=null;break;}
        if(gaps.has(i))transitions.push(queue.length);
        queue.push(keys[i]);i+=n;
      }
      if(!queue){
        const chapters=[...new Set(keys.map(key=>key.split(":")[0]))];
        const box=audioSheet("هذا التسجيل للسور الكاملة","audio-message");
        box.append(element("p",label+" لا يتضمّن توقيتًا للآيات."));
        button("اختيار قارئ للآيات المحددة",()=>chooseVoice(()=>startRange(keys,paused,breaks),true),box,"primary");
        if(!breaks.length)button(chapters.length===1?"تشغيل "+Quran.chapters[chapters[0]]+" كاملة":"تشغيل السور كاملة",
          ()=>startRange(chapters.flatMap(chapterKeys),paused),box,"audio-whole");
        return;
      }
    }
    stop();dismiss();
    const saved=bookmark && playback && playlistPreferences(playback);
    const previousSettings=saved ? playlistPreferences() : null;
    if(saved)Object.assign(settings,saved);
    const resume=chapter && !bookmark?.voices?null:bookmark;
    const index=resume?.index||0;
    const p=play={previousSettings,keys:queue,key:queue[index],index,chapter,source,scheduled:!!bookmark?.voices,breaks:transitions,kind:paused?"paused":"loading"};
    stopButton.hidden=false;
    p.request=native("play",{source,label,key:p.key,keys:queue,breaks:transitions,paused,...resume,...preferences(chapter && !bookmark?.voices)},(kind,text)=>receive(p,kind,text));
  }
  function receive(p,kind,text){
    if(play!==p)return;
    if(kind==="credited"){
      if(!validKey(text))return;
      if(!p.chapter)window.creditListening?.(text);
      else if(p.source!=="tafsiraudio" && state.activity?.active)window.creditChapterListening?.(text.split(":")[0]);
      return;
    }
    if(kind==="playing" || kind==="paused" || kind==="loading"){
      if(!validKey(text))return;
      if(p.key===text && p.kind===kind)return;
      p.key=text;p.kind=kind;
      // Loading the next file may overlap the pause between verses.
      // Move the highlight only when Android reports playback.
      if(kind==="playing")p.sounding=text;
      else if(p.sounding!==text){
        p.sounding=null;
        if(!selected.length)clearMark();
      }
      refreshControls();
      if(kind==="playing" && !document.hidden && panel.hidden && !selected.length){
        window.followPlayback?.(text);mark();
      }
      return;
    }
    stop(false);
    if(kind==="failed" && panel.hidden && layer.hidden && !document.hidden){
      audioSheet("التلاوة","audio-message").append(element("p",text));
    }
  }
  function stop(send=true){
    if(!play)return;
    const current=play;play=null;
    if(current.previousSettings)Object.assign(settings,current.previousSettings);
    requests.delete(current.request);
    if(send)native("stop");
    stopButton.hidden=true;
    if(layer.querySelector(".audio-bar"))dismiss();else{refreshControls();mark();}
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){if(pendingImage!==null)dismiss();return;}
    if(play?.sounding && panel.hidden && !selected.length){window.followPlayback?.(play.sounding);mark();}
  });
  window.playbackOptions=()=>{
    if(!panel.hidden)closeScreen();
    options();
  };
  window.playbackSettings=data=>{
    if(data.id!=null && play?.request!==data.id)return;
    if(play && Number.isInteger(data.index)){
      play.index=data.index;
      if(voiceById.has(data.source) && play.source!==data.source){
        play.source=data.source;
        play.chapter=voiceById.get(data.source)[3];
        if(layer.querySelector(".audio-settings"))options();
        else if(layer.querySelector(".audio-quick"))quick();
      }
      refreshControls();
      if(data.speed==null)return;
    }
    for(const id of ["each","count","speed","delay","offlineOnly"])if(data[id]!=null)settings[id]=data[id];
    for(const tile of layer.querySelectorAll(".audio-step"))tile.updateValue();
  };
  window.playbackRestore=data=>{
    if(play || !voiceById.has(data.source) || !validKey(data.key))return;
    const p=play={scheduled:!!data.scheduled,keys:data.keys,key:data.key,breaks:data.breaks||[],chapter:voiceById.get(data.source)[3],source:data.source,request:data.id};
    stopButton.hidden=false;
    requests.set(data.id,(kind,text)=>receive(p,kind,text));
    window.playbackSettings(data);receive(p,data.kind,p.key);
  };
  native("sync");

  function keyAt(target,x,y){
    const direct=target.closest("[data-word-verse]")?.dataset.wordVerse ||
      target.closest("[data-verse-number]")?.dataset.verseNumber;
    if(direct)return direct;
    const svg=reader.querySelector("svg");
    if(!svg || svg.dataset.source || !svg.getScreenCTM())return;
    const inverse=svg.getScreenCTM().inverse();
    const point=new DOMPoint(x,y).matrixTransform(inverse);
    if(reader.dataset.mode==="print"){
      // Include the narrow unpainted seams between the print polygons.
      for(const dy of [0,-2,2])for(const dx of [0,-2,2]){
        const p=new DOMPoint(point.x+dx,point.y+dy);
        for(const [key,[polygon]] of svgGroups)if(polygon.isPointInFill(p))return key;
      }
      return;
    }
    let best,distance=12*inverse.a;
    for(const run of lineRuns(svg)){
      const dx=Math.max(0,run.left-point.x,point.x-run.right);
      const dy=Math.max(0,run.top-point.y,point.y-run.bottom);
      const d=Math.hypot(dx,dy);
      if(d<distance){distance=d;best=run.key;}
    }
    return best;
  }
  function cancelHold(){held=null;clearTimeout(timer);}
  function showHeld(){
    if(!held)return;
    const {target,x,y}=held;
    cancelHold();
    if(!target.isConnected || reader.classList.contains("loading-page"))return;
    if(!layer.hidden && !layer.querySelector(".audio-quick,.audio-bar"))return;
    const key=keyAt(target,x,y);
    if(!validKey(key))return;
    cancelPageGesture();
    skipClick=true;
    open(key,x,y);
  }
  reader.addEventListener("contextmenu",e=>{
    e.preventDefault();
    if(held && e.pointerType==="touch")showHeld();
  });
  reader.addEventListener("pointerdown",e=>{
    cancelHold();
    if(!e.isPrimary || e.button!==0 || e.target.closest("button"))return;
    if(!layer.hidden && !layer.querySelector(".audio-quick,.audio-bar"))return;
    held={target:e.target,x:e.clientX,y:e.clientY,id:e.pointerId};
    timer=setTimeout(showHeld,420);
  },true);
  reader.addEventListener("pointermove",e=>{
    if(held && e.pointerId===held.id && Math.hypot(e.clientX-held.x,e.clientY-held.y)>=10)cancelHold();
  });
  for(const type of ["pointerup","pointercancel"])document.addEventListener(type,cancelHold,true);
  // When a long press ends, consume its synthetic click. A later tap on
  // another word can extend the selection without entering the verse editor.
  let skipClick=false,touchStart;
  document.addEventListener("pointerdown",e=>{
    skipClick=false;touchStart=null;
    if(layer.hidden || layer.contains(e.target))return;
    if(reader.contains(e.target)){
      if(layer.querySelector(".audio-quick,.audio-bar"))return;
      if(multiple || layer.querySelector(".verse-wheel")){
        touchStart={x:e.clientX,y:e.clientY,id:e.pointerId};
        return;
      }
      skipClick=true;
    }
    dismiss();
  },true);
  reader.addEventListener("pointerup",e=>{
    if(touchStart?.id===e.pointerId && Math.hypot(e.clientX-touchStart.x,e.clientY-touchStart.y)>=10)
      skipClick=true;
    touchStart=null;
  },true);
  document.addEventListener("click",e=>{
    if(skipClick && e.detail && reader.contains(e.target)){
      skipClick=false;e.preventDefault();e.stopImmediatePropagation();
    }
  },true);
  reader.addEventListener("click",e=>{
    if(layer.hidden || layer.querySelector(".audio-quick,.audio-bar"))return;
    e.stopImmediatePropagation();
    if(reader.classList.contains("loading-page"))return;
    const key=keyAt(e.target,e.clientX,e.clientY);
    if(!validKey(key)){if(!multiple)dismiss();return;}
    if(multiple){
      toggleVerse(key);
      if(!selected.length){dismiss();return;}
      mark();chooseMore();return;
    }
    if(!layer.querySelector(".verse-wheel") || !validKey(origin)){dismiss();return;}
    const a=ordinals.get(origin),b=ordinals.get(key);
    selected=allKeys.slice(Math.min(a,b),Math.max(a,b)+1);
    anchor={x:e.clientX,y:e.clientY};
    mark();wheel();
  },true);
  function pageTurn(){
    if(layer.hidden || !(multiple || layer.querySelector(".verse-wheel")))return false;
    clearMark();
    return true;
  }
  layer.addEventListener("keydown",e=>{
    if(e.key==="Escape"){dismiss();return;}
    if(e.key!=="Tab")return;
    const controls=[...layer.querySelectorAll("button,input,select,textarea")].filter(b=>!b.disabled && !b.hidden);
    const i=controls.indexOf(document.activeElement);
    if(i===-1 || (e.shiftKey ? i===0 : i===controls.length-1)){
      e.preventDefault();controls[e.shiftKey?controls.length-1:0]?.focus();
    }
  });
  window.addEventListener("resize",()=>{
    const ring=layer.querySelector(".verse-wheel");
    if(ring)positionWheel(ring,ring.offsetLeft,ring.offsetTop);
  });
  window.verseUI={open,playSheet,quick,tap,dismiss,stop,library,pageTurn,startRange,playlistPreferences,refreshSelection(){if(play||selected.length)mark();}};
})();
