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
    if (!["stop","cancelImage","share"].includes(action))requests.set(id,callback);
    try{host.verseAction(action,JSON.stringify({id,...args}));}
    catch(_){
      requests.delete(id);
      callback("failed","تعذّر إتمام الطلب. حاول مجددًا.");
    }
    return id;
  }
  window.verseReply=(id,kind,value)=>{
    const receive=requests.get(id);
    if(kind!=="playing")requests.delete(id);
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
  function mark(){
    const activeKeys=play ? (play.chapter?[]:[play.keys[play.index]]) : selected;
    const svg=reader.querySelector("svg");
    if(!svg)return;
    svg.querySelector(".selection-bands")?.remove();
    if(reader.dataset.mode==="print"){
      // The print already has exact per-verse polygons, including partial lines.
      for(const [key,[polygon]] of svgGroups)polygon.classList.toggle("verse-selected",activeKeys.includes(key));
      return;
    }
    if(!activeKeys.length)return;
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
    svg.prepend(bands);
  }
  let pendingImage=null;
  function dismiss(){
    if(pendingImage!==null){
      requests.delete(pendingImage);pendingImage=null;native("cancelImage");
    }
    clearTimeout(timer);held=null;
    if(layer.hidden)return false;
    origin=null;selected=[];multiple=false;layer.hidden=true;layer.replaceChildren();mark();
    return true;
  }
  function open(key,x,y) {
    if(!validKey(key))return;
    origin=key;selected=[key];anchor={x,y};multiple=false;
    layer.hidden=false;mark();wheel();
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
    positionWheel(ring,anchor.x,anchor.y<innerHeight/2?innerHeight:0);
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
  function stop(){
    if(!play)return;
    const current=play;play=null;mark();
    clearTimeout(current.timer);
    // A cancelled prepare may never reply, and a late completion must not
    // restart a previous repeat loop or credit it to the current goal.
    const pending=requests.delete(current.request);
    stopButton.hidden=true;
    stopButton.removeAttribute("aria-busy");
    if(pending)native("stop");
  }
  stopButton.onclick=stop;
  document.addEventListener("visibilitychange",()=>{if(document.hidden){stop();if(pendingImage!==null)dismiss();}});
  function playSheet(){
    const box=card("التلاوة","playback-card");
    if(listener!=="idle"){box.append(element("p","أوقف التسميع قبل تشغيل التلاوة."));return;}
    const scope=element("p",selected.length===1?verseLabel(selected[0]):"عدد الآيات المحدّدة · "+arabic(selected.length));
    scope.className="playback-scope";box.append(scope);
    const fields=element("div");fields.className="playback-fields";box.append(fields);
    function field(title,choices){
      const label=element("label",title), select=element("select");label.append(select);fields.append(label);
      for(const [value,name] of choices)select.add(new Option(name,String(value)));
      return select;
    }
    const source=field("القارئ",[]);
    const chapters=[...new Set(selected.map(k=>k.split(":")[0]))];
    const verseScope=scope.textContent;
    scope.setAttribute("role","status");
    const search=element("input");search.type="search";search.placeholder="ابحث عن قارئ أو رواية";
    search.setAttribute("aria-label",search.placeholder);
    source.parentElement.before(search);
    function populate(){
      source.replaceChildren();
      for(const whole of [false,true]){
        const group=element("optgroup");group.label=whole?"السورة كاملة من البداية":"الآيات المحددة";
        for(const [id,label,,chapter] of recitationSources){
          if(whole===chapter && matchesVoice(label,search.value))
            group.append(new Option(label,id));
        }
        if(group.childElementCount)source.append(group);
      }
      // Never switch to a different recording just because the filter changed.
      source.value=state.reciter;
      if(source.selectedIndex<0){
        const prompt=new Option(source.options.length?"اختر التلاوة":"لا توجد نتائج","");
        prompt.disabled=true;source.prepend(prompt);source.value="";
      }
    }
    populate();
    const count=field("تكرار التحديد",[[1,"مرة واحدة"],[2,"مرتان"],[3,"٣ مرات"],[5,"٥ مرات"],[-1,"عدد مخصّص"],[0,"بلا نهاية"]]);
    const custom=element("input");custom.type="number";custom.required=true;custom.inputMode="numeric";custom.min="1";custom.max="9999";custom.value="10";
    custom.hidden=true;custom.setAttribute("aria-label","عدد مرات التكرار");count.parentElement.after(custom);
    count.onchange=()=>{custom.hidden=count.value!=="-1";if(!custom.hidden){custom.focus();custom.select();}};
    const each=field("تكرار كل آية", [1,2,3,4,5,0].map(n=>[n,n?arabic(n):"بلا نهاية"]));
    const hint=element("small","سيستمر تشغيل الآية الأولى حتى الإيقاف.");
    hint.hidden=true;box.append(hint);
    const delay=field("الفاصل بالثواني",Array.from({length:11},(_,i)=>[i,arabic(i)]));
    const detail=element("small");box.append(detail);
    const start=button("تشغيل",()=>{
      if(listener!=="idle" || document.hidden || !panel.hidden || !selected.length || window.exam?.capturing())return;
      const rounds=count.value==="-1"?Number(custom.value):Number(count.value);
      if(count.value==="-1" && (!Number.isInteger(rounds)||rounds<1||rounds>9999)){custom.focus();custom.reportValidity();return;}
      stop();
      const voice=voiceById.get(source.value);
      if(!voice)return;
      const chapter=voice[3];
      play={keys:chapter?chapters.map(id=>id+":1"):selected.slice(),chapter,index:0,rounds,round:1,
        each:chapter?1:Number(each.value),repeat:1,delay:chapter?0:Number(delay.value),source:source.value};
      dismiss();stopButton.hidden=false;playOne(play);
    },box,"primary");
    start.insertAdjacentHTML("afterbegin",'<svg aria-hidden="true" viewBox="0 0 24 24">'+icons.play+'</svg>');
    function update(){
      const voice=voiceById.get(source.value),whole=!!voice?.[3];
      start.disabled=!voice;
      scope.textContent=whole?chapters.map(id=>Quran.chapters[id]).join("، ")+" · من البداية كاملة":verseScope;
      count.parentElement.firstChild.textContent=whole?(chapters.length>1?"تكرار السور":"تكرار السورة"):"تكرار التحديد";
      each.parentElement.hidden=delay.parentElement.hidden=whole;
      hint.hidden=whole||selected.length<2||each.value!=="0";
      detail.textContent=voice?"عبر الإنترنت أو من التنزيلات · "+voice[4]:"";
      start.lastChild.textContent=whole?(chapters.length>1?"تشغيل السور":"تشغيل السورة"):"تشغيل";
    }
    each.onchange=update;
    source.onchange=()=>{
      if(voiceById.has(source.value) && !commit({reciter:source.value}))source.value=state.reciter;
      update();
    };
    search.oninput=()=>{populate();update();};
    update();
  }
  function playOne(p){
    if(play!==p)return;
    if(listener!=="idle" || document.hidden || !panel.hidden || window.exam?.capturing())return stop();
    const key=p.keys[p.index];
    stopButton.setAttribute("aria-label","إيقاف · "+(p.chapter?Quran.chapters[key.split(":")[0]]:verseLabel(key)));
    stopButton.setAttribute("aria-busy","true");
    p.request=native("play",{key,source:p.source},(kind,text)=>{
      if(play!==p)return;
      stopButton.removeAttribute("aria-busy");
      if(kind==="playing"){mark();return;}
      if(kind==="ended"){
        if(!p.chapter)window.creditListening?.(key);
        else if(p.round===1 && p.source!=="tafsiraudio" && state.activity?.active)window.creditChapterListening?.(key.split(":")[0]);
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
    if(!target.isConnected || !layer.hidden || reader.classList.contains("loading-page"))return;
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
    if(!e.isPrimary || e.button!==0 || !layer.hidden || e.target.closest("button"))return;
    held={target:e.target,x:e.clientX,y:e.clientY,id:e.pointerId};
    timer=setTimeout(showHeld,420);
  },true);
  reader.addEventListener("pointermove",e=>{
    if(held && e.pointerId===held.id && Math.hypot(e.clientX-held.x,e.clientY-held.y)>15)cancelHold();
  });
  for(const type of ["pointerup","pointercancel"])document.addEventListener(type,cancelHold,true);
  // When a long press ends, consume its synthetic click. A later tap on
  // another word can extend the selection without entering the verse editor.
  let skipClick=false,touchStart;
  document.addEventListener("pointerdown",e=>{
    skipClick=false;touchStart=null;
    if(layer.hidden || layer.contains(e.target))return;
    if(reader.contains(e.target)){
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
    if(layer.hidden)return;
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
    // Remove highlights from the SVG before it enters the page cache.
    const svg=reader.querySelector("svg");
    svg?.querySelector(".selection-bands")?.remove();
    for(const path of svg?.querySelectorAll(".verse-selected")||[])path.classList.remove("verse-selected");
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
  window.verseUI={open,playSheet,dismiss,stop,library,pageTurn,refreshSelection(){if(play||selected.length)mark();}};
})();
