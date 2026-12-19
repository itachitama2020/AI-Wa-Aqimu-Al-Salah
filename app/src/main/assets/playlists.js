"use strict";

// Store exact verse boundaries, so a later change of edition cannot change
// what a saved page plays. Only expand the selected list at playback time.
const playlistKinds={chapter:"سور",juz:"أجزاء",page:"صفحات",verse:"آيات"};
function validPlaylist(list){
  if(!isRecord(list)||typeof list.name!=="string"||!list.name.trim()||list.name.length>80||
     !Array.isArray(list.items)||!list.items.length||list.items.length>2000)return false;
  let count=0;
  for(const part of list.items){
    if(!isRecord(part)||typeof part.kind!=="string"||!owns(playlistKinds,part.kind)||!validKey(part.first)||!validKey(part.last))return false;
    const n=ordinals.get(part.last)-ordinals.get(part.first)+1;
    if(n<1 || (count+=n)>12472)return false;
  }
  return true;
}
function fullChapters(part){
  const [s,v]=part.last.split(":").map(Number);
  return part.first.endsWith(":1") && v===chapterSizes.get(s);
}
// Several consecutive pages or verse ranges can form a complete surah.
// Join only the playback view, preserving the original editable items.
function playableParts(items,fallback){
  const parts=[];
  for(const part of items){
    const id=voiceById.has(part.reciter)?part.reciter:fallback;
    const previous=parts.at(-1);
    if(previous && previous.reciter===id && voiceById.get(id)[3] &&
        previous.last.split(":")[0]===part.first.split(":")[0] &&
        ordinals.get(part.first)===ordinals.get(previous.last)+1){
      previous.last=part.last;
    }else{
      parts.push({first:part.first,last:part.last,reciter:id});
    }
  }
  return parts.some(part=>voiceById.get(part.reciter)[3]&&!fullChapters(part))?null:parts;
}
function playlistTracks(items,preferred){
  const fallback=voiceById.has(preferred)?preferred:state.reciter;
  // Resolve the default here too: the generic chapter player collapses
  // verse indices after resume lookup and cannot retain the playlist ID.
  const scheduled=voiceById.has(preferred)||voiceById.get(fallback)[3]||items.some(p=>voiceById.has(p.reciter));
  const voices=[],voiceLabels={};
  const keys=[],breaks=[];
  const parts=playableParts(items,fallback);
  if(!parts)return null;
  let previous=parts.length>1?parts.at(-1).last:null;
  for(const {first,last,reciter:id} of parts){
    const [,label,,whole]=voiceById.get(id);
    if(scheduled && voices.at(-1)?.[1]!==id){
      voices.push([keys.length,id]);voiceLabels[id]=label;
    }
    if(previous && (ordinals.get(first)!==ordinals.get(previous)+1 ||
        first.split(":")[0]!==previous.split(":")[0]))breaks.push(keys.length);
    if(whole){
      const end=Number(last.split(":")[0]);
      for(let surah=Number(first.split(":")[0]);surah<=end;surah++)keys.push(surah+":1");
    }else{
      for(let i=ordinals.get(first);i<=ordinals.get(last);i++)keys.push(allKeys[i]);
    }
    previous=last;
  }
  return {keys,breaks,...(scheduled?{voices,voiceLabels}:{})};
}
window.openPlaylists=(()=>{
  function box(parent,css){
    const node=element("div");node.className=css;parent.append(node);return node;
  }
  function screen(title,back){
    openPanel(title,back);
    return box(body,"pl-screen");
  }
  function item(kind,n){
    if(kind==="juz")return {kind,first:Quran.juz[n-1],last:allKeys[(ordinals.get(Quran.juz[n])??allKeys.length)-1]};
    if(kind==="chapter")return {kind,first:n+":1",last:n+":"+chapterSizes.get(n)};
    const keys=pageMap()[n];
    return {kind,first:keys[0],last:keys.at(-1)};
  }
  function caption(part){
    const {kind,first,last}=part;
    if(kind==="chapter"){
      const n=Number(first.split(":")[0]);
      if(first===n+":1"&&item(kind,n).last===last)return Quran.chapters[n];
    }
    if(kind==="juz"){
      const n=Quran.juz.indexOf(first)+1;
      if(n&&item(kind,n).last===last)return "الجزء "+arabic(n);
    }
    if(kind==="page"){
      const n=pageFor(first),page=pageMap()[n];
      if(page[0]===first && page.at(-1)===last)return "صفحة "+arabic(n);
    }
    const [s,a]=first.split(":"),[t,b]=last.split(":");
    if(first===last)return verseLabel(first);
    return Quran.chapters[s]+" "+arabic(a)+" – "+(s===t?"":Quran.chapters[t]+" ")+arabic(b);
  }
  function moved(list,i,delta){
    const copy=list.slice();
    copy.splice(i+delta,0,...copy.splice(i,1));
    return copy;
  }
  // One gesture owner per screen, including long lists. Only adjacent rows
  // move during preview. The underlying model changes once, on release.
  function sortable(container,move,menu){
    let lifted=false;
    container.addEventListener("touchmove",e=>{
      if(lifted && e.cancelable)e.preventDefault();
    },{passive:false});
    container.addEventListener("contextmenu",e=>{
      if(e.target.closest(".pl-play,.pl-part"))e.preventDefault();
    });
    container.addEventListener("pointerdown",start=>{
      const button=start.target.closest(".pl-play,.pl-part");
      if(!button || !start.isPrimary || start.button!==0 || panel.hidden)return;
      const row=button.closest(".pl-row"),next=row.nextElementSibling;
      // Take capture before a descendant gets implicit touch capture. Switching
      // owners mid-drag fires lostpointercapture and can abort a valid gesture.
      if(start.isTrusted)button.setPointerCapture(start.pointerId);
      const index=Number(row.dataset.order),visit=panelVisit;
      const events=new AbortController(),opts={capture:true,signal:events.signal};
      const valid=()=>row.isConnected && !document.hidden && !panel.hidden && visit===panelVisit;
      let target=index,y=start.clientY,dragging=false,frame=0,offset=0,shift=0;
      const holdMs=440,timer=setTimeout(lift,holdMs);
      function lift(){
        if(!valid())return cancel();
        lifted=true;
        offset=start.clientY-row.getBoundingClientRect().top;
        row.classList.add("pl-lifted");
      }
      function cancel(){
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        events.abort();
        if(lifted)invalidatePress();
        lifted=false;
        row.classList.remove("pl-lifted");
        row.style.transform="";
        if(row.isConnected && next!==row.nextElementSibling && (!next || next.parentNode===container))
          container.insertBefore(row,next);
      }
      function draw(){
        frame=0;
        if(!valid())return cancel();
        const top=screenHeading.getBoundingClientRect().bottom,bottom=panel.getBoundingClientRect().bottom;
        const dy=Math.max(-16,Math.min(16,Math.min(0,y-top-48)*.35+Math.max(0,y-bottom+48)*.35));
        const before=panel.scrollTop;
        // A translated row can extend scrollHeight. Bound auto-scroll by
        // actual neighbours rather than chasing the lifted row indefinitely.
        if(dy && (dy>0?row.nextElementSibling:row.previousElementSibling)?.matches(".pl-row"))
          panel.scrollTop+=dy;
        if(before!==panel.scrollTop)frame=requestAnimationFrame(draw);
        const rect=row.getBoundingClientRect(),h=rect.height;
        const wanted=Math.max(top,Math.min(bottom-h,y-offset));
        // Move siblings around the captured button to keep pointer capture.
        const middle=wanted+h/2;
        for(const dir of [-1,1]){
          while(true){
            const neighbor=dir<0?row.previousElementSibling:row.nextElementSibling;
            if(!neighbor?.classList.contains("pl-row"))break;
            const box=neighbor.getBoundingClientRect();
            // Enter the near quarter before swapping. A centre-to-centre
            // drop can land a fraction of a CSS pixel short of the midpoint.
            if(dir*(middle-box.top-box.height/2)<-box.height*.25)break;
            container.insertBefore(neighbor,dir<0?row.nextElementSibling:row);
            target+=dir;
          }
        }
        const current=row.getBoundingClientRect().top;
        shift+=wanted-current;
        row.style.transform="translateY("+shift+"px)";
      }
      function track(e){
        if(e.pointerId!==start.pointerId)return;
        if(!dragging && Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<10)return;
        if(!lifted && e.timeStamp-start.timeStamp>=holdMs)lift();
        if(!lifted){invalidatePress();return cancel();}
        dragging=true;
        y=e.clientY;
        if(!frame)frame=requestAnimationFrame(draw);
      }
      function release(e){
        if(e.pointerId!==start.pointerId)return;
        if(!lifted && e.timeStamp-start.timeStamp>=holdMs)lift();
        if(!valid() || !lifted)return cancel();
        if(dragging && frame){cancelAnimationFrame(frame);draw();}
        cancel();
        if(!dragging)menu?.(index);
        else if(target!==index)move(index,target-index);
      }
      for(const name of ["pointerdown","pointercancel","visibilitychange","keydown"])
        document.addEventListener(name,cancel,opts);
      for(const name of ["blur","pagehide"])window.addEventListener(name,cancel,{signal:events.signal});
      button.addEventListener("lostpointercapture",e=>{
        if(e.target===button && e.pointerId===start.pointerId)cancel();
      },opts);
      document.addEventListener("pointermove",track,opts);
      document.addEventListener("pointerup",release,opts);
    });
  }
  function moveButtons(target,i,length,move){
    for(const [delta,text,label] of [[-1,"↑","تحريك لأعلى"],[1,"↓","تحريك لأسفل"]]){
      const btn=button(text,()=>move(delta),target,"pl-icon");
      btn.setAttribute("aria-label",label);
      btn.disabled=i+delta<0||i+delta>=length;
    }
  }
  function readPoint(uid){
    if(!uid)return null;
    try{
      const p=JSON.parse(host?.playlistPosition?.(uid)||"null");
      if(Number.isInteger(p?.index) && p.index>=0 && validKey(p.key))return p;
    }catch(_){}
    return null;
  }
  function home(){
    const root=screen("قوائم التشغيل");
    const lists=state.playlists;
    const add=button("＋  قائمة جديدة",()=>editor(-1),root,"primary pl-create");
    add.setAttribute("aria-label","إضافة قائمة تشغيل");
    if(!lists.length){
      const empty=box(root,"pl-empty");
      empty.append(element("strong","اختر ما تحب سماعه"),element("p","اجمع سورًا وأجزاءً وصفحات وآيات في قائمة باسمك المفضّل."));
      return;
    }
    sortable(root,(i,delta)=>{
      const scroll=i+delta===0?0:panel.scrollTop;
      if(commit({playlists:moved(lists,i,delta)})){home();panel.scrollTop=scroll;}
    },manage);
    lists.forEach(({name,items},i)=>{
      const card=box(root,"pl-row");
      card.dataset.order=i;
      function launch(restart){
        if(listener!=="idle"){notice("أوقف التسميع قبل الاستماع.");return;}
        let uid=lists[i].uid;
        // Assign a stable identity on first playback, including pre-upgrade lists.
        if(!/^[0-9a-f]{32}$/.test(uid)||lists.some((other,j)=>j!==i && other.uid===uid)){
          uid=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
          const playlists=lists.slice();
          playlists[i]={...lists[i],uid};
          if(!commit({playlists}))return;
        }
        const tracks=playlistTracks(items,lists[i].reciter);
        if(!tracks){editor(i);notice("اختر قارئًا يدعم الآيات للمقاطع التي لا تشمل سورة كاملة.");return;}
        const {keys,breaks,voices,voiceLabels}=tracks;
        const sourceAt=index=>voices?voices.reduce((id,[at,next])=>at<=index?next:id,state.reciter):state.reciter;
        const go=(index=0,offset=0)=>{
          if(listener!=="idle")return;
          closeScreen();
          window.verseUI.startRange(keys,false,breaks,{uid,index,offset,...(voices?{source:sourceAt(index),voices,voiceLabels}:{})},lists[i].playback);
        };
        const point=restart?null:readPoint(uid);
        if(!point)return go();
        if(keys[point.index]!==point.key){
          // Older queues counted a complete chapter as one entry. Restore only
          // a unique opening verse, never a chapter-relative playback offset.
          if(!point.key.endsWith(":1"))return go();
          const start=keys.indexOf(point.key);
          return start>point.index && start===keys.lastIndexOf(point.key)?go(start):go();
        }
        // A different reciter can have entirely different timings.
        const ms=point.source===sourceAt(point.index) && Number.isSafeInteger(point.offset) && point.offset>0?point.offset:0;
        go(point.index,ms);
      }
      const point=readPoint(lists[i].uid);
      const play=button("",()=>launch(false),card,"pl-play"+(point?" pl-resume":""));
      const badge=box(play,"pl-badge");
      badge.setAttribute("aria-hidden","true");
      const summary=box(play,"pl-summary");
      const title=point?"إكمال · "+verseLabel(point.key):caption(items[0])+(items.length>1?"  ·  +"+arabic(items.length-1):"");
      summary.append(element("strong",name),element("small",title));
      play.setAttribute("aria-label",(point?"إكمال ":"تشغيل ")+name);
      const restart=button("",()=>launch(true),card,"pl-icon pl-restart");
      restart.setAttribute("aria-label","من البداية · "+name);
      restart.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1.3 7M4 4v6h6"/><path d="m11 9 4 3-4 3z" fill="currentColor" stroke="none"/></svg>';
      const menu=()=>manage(i);
      play.setAttribute("aria-description","اضغط مطوّلًا للخيارات، أو اسحب بعد الضغط لتغيير الترتيب");
      button("⋯",menu,card,"pl-icon").setAttribute("aria-label","خيارات "+name);
    });
  }
  function manage(i){
    const lists=state.playlists,selected=lists[i];
    const root=screen("خيارات القائمة",home);
    root.append(element("h3",selected.name));
    button("تعديل القائمة",()=>editor(i),root,"primary pl-edit");
    if(lists.length>1){
      const bar=box(root,"pl-row");
      bar.append(element("span","الترتيب  "+arabic(i+1)+" من "+arabic(lists.length)));
      moveButtons(bar,i,lists.length,delta=>{
        if(commit({playlists:moved(lists,i,delta)}))manage(i+delta);
      });
    }
    button("حذف القائمة",()=>{
      if(confirm("حذف قائمة «"+selected.name+"»؟") &&
         commit({playlists:lists.filter((_,n)=>n!==i)})){
        if(selected.uid)host?.forgetPlaylist?.(selected.uid);
        home();
      }
    },root,"pl-remove");
  }
  function editor(i){
    const base=state.playlists[i];
    const draft={name:base?.name||"",reciter:base?.reciter,items:base?.items.map(p=>({...p}))||[]};
    function pickVoice(part){
      const target=part||draft;
      const root=screen(part?"قارئ "+caption(part):"قارئ القائمة",renderEditor);
      const search=element("input");search.type="search";search.className="reciter-search";search.placeholder="ابحث عن قارئ";root.append(search);
      function option(id,text){
        const row=id?box(root,"reciter-line"):root;
        const b=button(text,()=>{
          if(id)target.reciter=id;else delete target.reciter;
          renderEditor();
        },row,"pl-option");
        if(id)reciterStar(row,id);
        b.dataset.voice=id;b.setAttribute("aria-pressed",String((target.reciter||"")===id));
      }
      option("",part?"اتباع قارئ القائمة":"اتباع قارئ التطبيق");
      const partial=part?!fullChapters(part):draft.items.some(p=>!p.reciter&&!fullChapters(p));
      for(const [id,name,,whole] of orderedReciters())if(!whole||!partial)
        option(id,name+(whole?" · سور كاملة":" · آيات"));
      search.oninput=()=>{for(const row of root.querySelectorAll("[data-reciter-row]"))
        row.hidden=!matchesVoice(voiceById.get(row.dataset.reciterRow)[1],search.value);};
    }
    function renderEditor(){
      const root=screen(base?"تعديل قائمة التشغيل":"قائمة تشغيل جديدة",home);
      const name=element("input");
      name.placeholder="اسم قائمة التشغيل";name.setAttribute("aria-label",name.placeholder);
      name.maxLength=80;name.value=draft.name;name.oninput=()=>{draft.name=name.value;};
      root.append(name);
      button("قارئ القائمة · "+(voiceById.get(draft.reciter)?.[1]||"اتباع قارئ التطبيق"),()=>pickVoice(null),root,"pl-reader");
      function add(kind,replace=-1){
        choose(kind,replace<0?null:draft.items[replace],renderEditor,parts=>{
          const items=draft.items.slice();
          if(replace>=0 && items[replace].reciter)
            for(const part of parts)part.reciter=items[replace].reciter;
          if(replace<0)items.push(...parts);else items.splice(replace,1,...parts);
          if(!validPlaylist({name:"م",items})){
            notice("القائمة طويلة جدًا. وزّع المقاطع على قائمتين.");return;
          }
          draft.items=items;
          renderEditor();
        });
      }
      const tabs=box(root,"pl-kinds");
      for(const [kind,label] of Object.entries(playlistKinds)){
        button("＋ "+label,()=>add(kind),tabs).dataset.kind=kind;
      }
      const save=button("حفظ القائمة",()=>{
        const list={name:draft.name.trim(),items:draft.items,playback:window.verseUI.playlistPreferences()};
        if(voiceById.has(draft.reciter))list.reciter=draft.reciter;
        if(!playableParts(list.items,list.reciter||state.reciter)){
          notice("التسجيل المختار للسور الكاملة فقط. اختر قارئ آيات للمقطع.");return;
        }
        if(!list.name){name.focus();notice("اكتب اسم القائمة.");return;}
        if(!validPlaylist(list)){notice("أضف مقطعًا واحدًا على الأقل.");return;}
        const playlists=state.playlists.slice();
        playlists[base?i:playlists.length]=list;
        if(base?.uid && base.items.length===list.items.length && base.items.every((p,n)=>p.first===list.items[n].first && p.last===list.items[n].last && !!voiceById.get(p.reciter||base.reciter||state.reciter)?.[3]===!!voiceById.get(list.items[n].reciter||list.reciter||state.reciter)?.[3]))list.uid=base.uid;
        if(commit({playlists})){
          if(base?.uid && !list.uid)host?.forgetPlaylist?.(base.uid);
          home();
        }
      },root,"primary pl-save");
      save.disabled=!draft.items.length;
      root.append(element("small","فاصل ٥ ثوانٍ بين المواضع المنفصلة."));
      const rows=box(root,"pl-items");
      function movePart(j,delta){
        draft.items=moved(draft.items,j,delta);draw();
      }
      sortable(rows,movePart);
      function draw(){
        rows.replaceChildren();save.disabled=!draft.items.length;
        draft.items.forEach((part,j)=>{
          const line=box(rows,"pl-row");
          line.dataset.order=j;
          const change=button(arabic(j+1)+" · "+caption(part),()=>add(part.kind,j),line,"pl-part");
          change.setAttribute("aria-label","تعديل "+caption(part));
          change.setAttribute("aria-description","اضغط مطوّلًا ثم اسحب لتغيير الترتيب");
          const voice=button(voiceById.get(part.reciter)?.[1]||"قارئ القائمة",()=>pickVoice(part),line,"pl-item-reader");
          voice.setAttribute("aria-label","قارئ "+caption(part)+" · "+voice.textContent);
          moveButtons(line,j,draft.items.length,delta=>movePart(j,delta));
          button("×",()=>{draft.items.splice(j,1);draw();},line,"pl-icon pl-remove")
            .setAttribute("aria-label","إزالة "+caption(part));
        });
      }
      draw();
    }
    renderEditor();
  }
  function choose(kind,original,back,done){
    const root=screen("اختيار "+playlistKinds[kind],back);
    if(kind==="verse"){
      const key=original?.first||pageMap()[displayPage()][0];
      function boundary(title,start){
        const group=box(root,"pl-bound");
        group.append(element("strong",title));
        const chapter=element("select"),verse=element("select");
        chapter.setAttribute("aria-label",title+" سورة");verse.setAttribute("aria-label",title+" آية");
        for(const [id,label] of Object.entries(Quran.chapters))chapter.add(new Option(arabic(id)+" · "+label,id));
        chapter.value=start.split(":")[0];
        const fill=()=>{
          verse.replaceChildren();
          for(let n=1;n<=chapterSizes.get(Number(chapter.value));n++)verse.add(new Option(arabic(n),String(n)));
        };
        chapter.onchange=fill;fill();verse.value=start.split(":")[1];
        group.append(chapter,verse);
        return {read:()=>chapter.value+":"+verse.value,set:k=>{chapter.value=k.split(":")[0];fill();verse.value=k.split(":")[1];}};
      }
      const from=boundary("من",key),to=boundary("إلى",original?.last||key);
      const [a,b]=root.querySelectorAll(".pl-bound");
      let adjusted=!!original && original.first!==original.last;
      a.onchange=()=>{if(!adjusted || ordinals.get(to.read())<ordinals.get(from.read()))to.set(from.read());};
      b.onchange=()=>{adjusted=true;};
      button("موافق",()=>{
        const first=from.read(),last=to.read();
        if(ordinals.get(first)>ordinals.get(last)){notice("اختر آية نهاية بعد البداية أو نفس الآية.");return;}
        done([{kind,first,last}]);
      },root,"primary pl-done");
      return;
    }
    const selected=new Map();
    const search=element("input");
    search.placeholder=kind==="chapter"?"اسم السورة أو رقمها":kind==="page"?"رقم الصفحة":"رقم الجزء";
    search.setAttribute("aria-label",search.placeholder);
    search.type="search";if(kind!=="chapter")search.inputMode="numeric";
    root.append(search);
    const ok=button("موافق",()=>done([...selected.values()]),root,"primary pl-done");
    const grid=box(root,"pl-grid pl-"+kind);
    const count={page:604,juz:30,chapter:114}[kind];
    const clean=s=>s.normalize("NFKD").replace(/\p{M}/gu,"").replace(/ٱ/g,"ا").replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16));
    function update(){
      ok.disabled=!selected.size;ok.textContent="موافق"+(selected.size?"  ·  "+arabic(selected.size):"");
    }
    function filter(){
      const q=clean(search.value.trim()),frag=document.createDocumentFragment();
      for(let n=1;n<=count;n++){
        const label=kind==="chapter"?Quran.chapters[n]:kind==="juz"?"الجزء "+arabic(n):arabic(n);
        if(q&&!String(n).startsWith(q)&&!(kind==="chapter"&&clean(label).includes(q)))continue;
        const btn=button((kind==="chapter"?arabic(n)+" · ":"")+label,()=>{
          if(selected.has(n))selected.delete(n);else selected.set(n,item(kind,n));
          btn.setAttribute("aria-pressed",selected.has(n));update();
        },frag);
        btn.dataset.number=n;btn.setAttribute("aria-pressed",selected.has(n));
      }
      if(!frag.childNodes.length)frag.append(element("p","لا توجد نتائج"));
      grid.replaceChildren(frag);grid.scrollTop=0;
    }
    update();search.oninput=filter;filter();
  }
  return home;
})();
