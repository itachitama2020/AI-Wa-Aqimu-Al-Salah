"use strict";

const recitationSources=[
  ["m123","مشاري العفاسي · مرتل","",false,"MP3Quran"],
  ["hadr","ياسر سلامة · حدر","",false,"Internet Archive"],
  ["m152","ياسر سلامة · مرتل","استعاذة الفاتحة بصوت الحصري",false,"MP3Quran"],
  ["m118","محمود خليل الحصري · مرتل","",false,"MP3Quran"],
  ["m119","محمود خليل الحصري · مجوّد","",false,"MP3Quran"],
  ["m332","محمود خليل الحصري · معلّم","",false,"MP3Quran"],
  ["m5","أحمد بن علي العجمي · مرتل","",false,"MP3Quran"],
  ["m24","خليفة الطنيجي · مرتل","",false,"MP3Quran"],
  ["m30","سعد الغامدي · مرتل","",false,"MP3Quran"],
  ["m51","عبدالباسط عبدالصمد · مجوّد","",false,"MP3Quran"],
  ["m53","عبدالباسط عبدالصمد · مرتل","",false,"MP3Quran"],
  ["m54","عبدالرحمن السديس · مرتل","",false,"MP3Quran"],
  ["m76","علي جابر · مرتل","استعاذة الفاتحة بصوت الحصري",false,"MP3Quran"],
  ["m81","فارس عباد · مرتل","استعاذة الفاتحة بصوت الحصري",false,"MP3Quran"],
  ["m102","ماهر المعيقلي · مرتل","",false,"MP3Quran"],
  ["m112","محمد صديق المنشاوي · مرتل","",false,"MP3Quran"],
];
// [stable id, display name, approximate download size, whole chapter, provider]
const voiceById=new Map(recitationSources.map(row=>[row[0],row]));
// Keep the same DOM nodes, active queries and download handlers when ordering
// the list. The star never selects or starts a recording.
const arabicNames=new Intl.Collator("ar",{sensitivity:"base"});
const alphabeticalVoices=recitationSources.slice().sort((a,b)=>arabicNames.compare(a[1],b[1]));
function orderedReciters(){
  if(!state.favoriteReciters.length)return alphabeticalVoices;
  const favorites=new Set(state.favoriteReciters);
  const top=[],rest=[];
  for(const row of alphabeticalVoices)(favorites.has(row[0])?top:rest).push(row);
  return top.concat(rest);
}
function reciterStar(row,id,parent=row){
  row.dataset.reciterRow=id;
  const star=button("",()=>{
    const favorites=state.favoriteReciters;
    const removing=favorites.includes(id);
    if(!removing && favorites.length>=10)return;
    const next=removing?favorites.filter(value=>value!==id):[id,...favorites];
    if(!commit({favoriteReciters:next}))return;
    const container=row.parentNode;
    const rows=new Map([...container.children].filter(node=>node.dataset.reciterRow)
      .map(node=>[node.dataset.reciterRow,node]));
    for(const [key] of orderedReciters()){
      const entry=rows.get(key);
      if(entry){
        container.append(entry);
        refreshStar(entry.querySelector(".reciter-star"),key);
      }
    }
    star.focus({preventScroll:true});
  },parent,"reciter-star");
  star.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 15 9l7 .8-5.2 4.8 1.4 7-6.2-3.5-6.2 3.5 1.4-7L2 9.8 9 9Z"/></svg>';
  refreshStar(star,id);
}
function refreshStar(star,id){
  const active=state.favoriteReciters.includes(id);
  star.disabled=!active && state.favoriteReciters.length>=10;
  star.setAttribute("aria-pressed",String(active));
  const label=voiceById.get(id)[1];
  star.setAttribute("aria-label",(active?"إزالة من المفضلة · ":star.disabled?"المفضلة مكتملة · ":"إضافة إلى المفضلة · ")+label);
  star.title=star.disabled?"الحد ١٠ قراء. أزل قارئًا أولًا.":star.getAttribute("aria-label");
}
function matchesVoice(name,query){
  const normalize=text=>text.normalize("NFD").replace(/[\u064b-\u065f\sـ]/gu,"").replace(/ى/g,"ي");
  return normalize(name).includes(normalize(query));
}
const otherPrints=[
  ["warsh-kfqc","مصحف المدينة • ورش عن نافع","٣٤٥ م.ب قبل الضغط"],
  ["qalon-kfqc","مصحف المدينة • قالون عن نافع","٣٠٨ م.ب قبل الضغط"]
];
// Optional prints share the reader's header, gestures, session controls,
// page lifecycle and saved position. Only the page surface differs.
function openPrint(source){
  if(!otherPrints.some(([id])=>id===source))return;
  clearReplayView();
  const saved=listener==="idle"&&!pausedSession?host?.printPosition?.(source):0;
  const page=saved>=1&&saved<=604?saved:state.page;
  if(!commit({printSource:source,hide:false,page,selection:page===state.page?state.selection:null}))return;
  render();
  return true;
}
function renderPrint(source,page,request){
  const area=reader,n=page;
  const label=otherPrints.find(([id])=>id===source)[1];
  const ns="http://www.w3.org/2000/svg",abort=new AbortController();
  const line=element("div");
  line.className="print-line";line.hidden=true;
  let viewport,frame,lastToken,highlight,marked=[];
  reader.dataset.mode="facsimile";
  reader.classList.remove("awaiting-mask");
  reader.setAttribute("aria-busy","true");
  svgGroups=new Map();wordGroups=new Map();paintRows=[];
  const loading=element("p","جارٍ فتح الصفحة "+arabic(page)+"…");
  loading.className="load";area.replaceChildren(loading);
  const visible=()=>request===generation;
  function failed(){
    if(!visible())return;
    reader.removeAttribute("aria-busy");
    const box=element("div");box.className="load";
    box.append(element("p","تعذّر فتح الصفحة. راجع تنزيل الطبعة."));
    button("إعادة المحاولة",()=>render(),box);
    button("طبعة المصحف",()=>showDownloads(true),box);
    area.replaceChildren(box);
  }
  function fit(){
    if(!viewport||!panel.hidden)return;
    const [x,y,w,h]=frame;
    let box=frame;
    if(!state.zoomed && page<=2){
        const ext=viewport.getBBox();
        if(ext.width&&ext.height)box=[ext.x+ext.width/2-w/2,ext.y+ext.height/2-h/2,w,h];
    }
    if(state.zoomed){
        const ext=viewport.getBBox();
        if(ext.width&&ext.height)box=[ext.x-1,ext.y-1,ext.width+2,ext.height+2];
    }
    viewport.setAttribute("viewBox",box.join(" "));
    viewport.style.aspectRatio=box[2]+"/"+box[3];
  }
  function mark(){
    for(const node of marked)node.setAttribute("fill-opacity","0");
    marked=[];
    if(!highlight||!viewport)return;
    const [s,a]=highlight.split(":");
    if(!a)return;
    marked=viewport.querySelectorAll('.ayahPolygon[surah="'+s+'"][ayah="'+a+'"]');
    for(const node of marked){
      node.setAttribute("fill","#f5bb20");
      node.setAttribute("fill-opacity",".34");
    }
  }
  function follow(){
    if(!viewport)return;
    const gold=tokenOf(current);
    const token=(listener==="active"||pausedSession) && (practiceWords.echo||gold);
    if(token===lastToken)return;
    lastToken=token;
    if(!token){
      line.hidden=true;line.replaceChildren();
      highlight=null;mark();return;
    }
    const ref=refOf(token),key=keyFrom(ref);
    const parts=Quran.verses[key].trim().split(/\s+/u).filter(x=>/\p{L}/u.test(x));
    if(ref.ayah===1 && ref.surah!==1 && ref.surah!==9)parts.splice(0,4);
    const turn=nextPageAtEnd(key,token);
    const index=ordinals.get(key);
    const [number,printed,...cuts]=madaniIndex[index];
    const verse=number+cuts.filter(c=>ref.word>c).length;

    const nextMark=turn||key==="1:1"?null:ref.surah+":"+verse;
    if(highlight!==nextMark){highlight=nextMark;mark();}
    const destination=printed;
    line.hidden=!!turn||page!==destination;
    if(line.hidden)return;
    // Keep the original print intact. The synchronized line uses the
    // Hafs recognizer reference on the two Madani-last vector editions.
    const n=ref.word-1;
    const caption=element("small",verseLabel(key)+" · حفص");
    line.replaceChildren(caption);
    if(parts.length!==wordCount(key)){
      line.append(element("span","الكلمة "+arabic(ref.word)));
      return;
    }
    for(let i=Math.max(n-2,0);i<=Math.min(n+2,parts.length-1);i++){
      const word=element("span",parts[i]),id=key+":"+(i+1);
      word.className=id===gold?"gold":id===token?"blue":practiceWords.correct.has(id)?"read":"";
      line.append(word);
    }
  }
  window.printFollow=follow;
  window.fitPrint=fit;
  window.leavePrint=()=>{
    delete window.printArrived;delete window.printFollow;
    delete window.fitPrint;delete window.leavePrint;abort.abort();
  };
    window.printArrived=async(token,chapter)=>{
      if(token!==request||!visible())return;
      if(!chapter)return failed();
      const path="prints/"+source+"/"+String(n).padStart(3,"0");
      try{
        const svg=await readPage(path+".svg",abort.signal);
        if(!visible())return;
        frame=svg.getAttribute("viewBox").trim().split(/\s+/).map(Number);
        svg.setAttribute("aria-label",label+" • صفحة "+arabic(n));
        viewport=svg;svg.dataset.page=String(page);svg.dataset.source=source;
        area.replaceChildren(svg,line);
        reader.removeAttribute("aria-busy");
        fit();follow();
        if(replayPage==null)host?.rememberPrint?.(source,n);
      }catch(_){failed();}
    };
    if(host?.printPage)host.printPage(source,n,request);else failed();
  }

let contentTimer,refreshContent;
function audioChapters(source,label,back){
  openPanel(label,back);
  const search=element("input");
  search.type="search";search.className="reciter-search";
  search.placeholder="اسم السورة أو رقمها";search.setAttribute("aria-label",search.placeholder);
  const status=element("small"),grid=element("div");
  grid.className="audio-chapters";
  body.append(search,status,grid);
  const rows=[],requests=new Map();
  for(let n=1;n<=114;n++){
    const id=String(n),name=Quran.chapters[n];
    const row=button("",()=>{
      if(row.disabled)return;
      const on=row.dataset.pending!=="true" || !!row.dataset.retry;
      try{host.offlineDownload(source+":"+id,on);}
      catch(_){notice("تعذّر تغيير التنزيل.");return;}
      requests.set(id,{on,until:Date.now()+4000});
      row.disabled=true;
      clearTimeout(contentTimer);contentTimer=setTimeout(refreshContent,350);
    },grid);
    const icon=element("b");icon.setAttribute("aria-hidden","true");
    row.append(element("span",arabic(n)+" · "+name),icon);
    rows.push({id,name,row,icon});
  }
  search.oninput=()=>{
    const q=search.value.trim().replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16));
    for(const {id,name,row} of rows)row.hidden=!!q && !id.startsWith(q) && !matchesVoice(name,q);
    panel.scrollTop=0;
  };
  refreshContent=()=>{
    clearTimeout(contentTimer);
    if(document.hidden)return;
    let data;
    try{data=JSON.parse(host?.offlineStatus?.()||"{}")[source];}catch(_){}
    const pending=new Set(data?.pending||[]),stored=new Set(data?.stored||[]);
    status.textContent=data?.error || (data?.enabled && stored.size<114?"جارٍ تحميل الكل":arabic(stored.size)+" من ١١٤ سورة");
    for(const {id,name,row,icon} of rows){
      const done=stored.has(id),waiting=!done && (data?.enabled || pending.has(id));
      const request=requests.get(id);
      if(request && (done || !!waiting===request.on || Date.now()>=request.until))requests.delete(id);
      row.disabled=!!data?.enabled || !data || !host?.offlineDownload || done || requests.has(id);
      row.classList.toggle("saved",done);
      row.dataset.pending=String(!!waiting);
      const retry=waiting && !!data?.error;
      row.dataset.retry=retry?"true":"";
      row.setAttribute("aria-label",(done?"تم تحميل ":retry?"إعادة تحميل ":waiting?"إيقاف تحميل ":"تحميل ")+name);
      icon.textContent=done?"✓":retry?"↻":waiting?"■":"↓";
    }
    if(requests.size || pending.size || (data?.enabled && stored.size<114))contentTimer=setTimeout(refreshContent,2000);
  };
  refreshContent();
}
function showDownloads(books=false,query=""){
  openPanel(books?"طبعة المصحف":"تحميل الأصوات",showReadingSettings);
  body.append(element("p",books?
    "اضغط الصورة لتكبير الصفحة ٥٩٧ من سورة العلق.":
    "تعمل التلاوات عبر الإنترنت تلقائيًا. نزّل تلاوة القارئ الذي تختاره للاستماع دون اتصال."));
  body.append(element("small","يستمر التنزيل في الخلفية على شبكة غير محدودة مثل واي فاي. تظل الملفات المحفوظة متاحة بعد الإيقاف."));

  const sources=books?[
    ["print",editions.print,"٩٥ م.ب"],
    ["color",editions.color,"٧٠ م.ب"],
    ["mono",editions.mono,"٧٠ م.ب"],
    ["classic",editions.classic,"٤٧٫٦ م.ب"],
    ["classic-color",editions["classic-color"],"٤٨ م.ب"],
    ...otherPrints
  ]:orderedReciters();
  const items=[];
  if(!books){
    const search=element("input");
    search.type="search";search.className="reciter-search";search.placeholder="ابحث عن قارئ أو رواية";
    search.value=query;
    search.setAttribute("aria-label",search.placeholder);
    const empty=element("p","لا توجد تلاوة بهذا الاسم.");empty.hidden=true;
    search.oninput=()=>{
      panel.scrollTop=0;query=search.value;
      let visible=0;
      for(const card of body.querySelectorAll(".content-card")){
        card.hidden=!matchesVoice(voiceById.get(card.dataset.source)[1],search.value);
        if(!card.hidden)visible++;
      }
      empty.hidden=visible!==0;
    };
    body.append(search,empty);
  }
  for(const [source,label,size,chapter] of sources){
    const bySurah=!books;
    const description=books?label:label+(chapter?" · سور كاملة":" · آيات");
    const optional=books&&classicEdition(source);
    const automatic=books&&source==="print";
    if(source==="warsh-kfqc")body.append(element("h3","روايات أخرى"),element("p","ورش وقالون بتخطيط متجهي على مستوى الآية. التسميع والإخفاء بمرجع حفص."));
    if(books && source==="color")body.append(element("h3","طبعات اختيارية"));
    const card=element("section");card.className="content-card";card.dataset.source=source;
    const heading=element("h3",label);
    heading.id="download-"+source;
    card.setAttribute("aria-labelledby",heading.id);
    const info=element("small"),bar=element("progress"),actions=element("div");
    actions.className="row";
    bar.setAttribute("aria-label","تقدم تحميل "+description);
    const details=element("div");details.className="content-info";
    if(books)card.append(heading);
    else{
      const title=element("div");title.className="reciter-line";
      title.append(heading);card.append(title);
      reciterStar(card,source,title);
    }
    if(books){
      card.classList.add("edition-card");
      const thumb=button("",()=>{
        const offset=panel.scrollTop;
        openPanel(label,()=>{showDownloads(true);panel.scrollTop=offset;});
        const page=element("img");
        page.src=img.src;page.alt=img.alt;
        page.className="edition-full";
        body.append(page);
      },card,"edition-thumb");
      const img=element("img");
      img.alt="معاينة الصفحة ٥٩٧ • "+label;
      img.loading="lazy";img.decoding="async";
      img.src="previews/"+source+".png";
      thumb.append(img);
    }
    const check=element("span");
    check.className="content-done";check.hidden=true;
    check.setAttribute("role","img");check.setAttribute("aria-label",(books?"الطبعة المختارة • ":"اكتمل تحميل ")+description);
    details.append(info,bar,check,actions);
    card.append(details);body.append(card);
    let requested=null,deadline=0;
    function select(on){
      if(requested!==null)return;
      requested=on;deadline=Date.now()+4000;
      toggle.disabled=retry.disabled=true;
      try{host.offlineDownload(source,on);}
      catch(_){requested=null;notice("تعذّر تغيير التنزيل. حاول مجددًا.");}
      clearTimeout(contentTimer);
      contentTimer=setTimeout(()=>refreshContent?.(),350);
    }
    const toggle=button("",()=>select(toggle.dataset.on!=="true"),actions);
    if(!books)button("حسب السورة",()=>{
      const offset=panel.scrollTop;
      audioChapters(source,label,()=>{showDownloads(false,query);panel.scrollTop=offset;});
    },actions).setAttribute("aria-label","تحميل حسب السورة · "+label);
    const retry=button("إعادة المحاولة",()=>select(true),actions);
    retry.setAttribute("aria-label","إعادة محاولة تنزيل "+description);
    const view=books?button("اختيار",()=>{
      if(owns(editions,source)?chooseEdition(source):openPrint(source))refreshContent?.();
    },actions,"edition-choose"):null;
    if(view)view.setAttribute("aria-label","اختيار "+label);
    items.push(data=>{
      const d=data[source],n=d?.count||0,total=d?.total||(books?604:bySurah?114:6236);
      const active=d?.enabled??automatic,done=n>=total,pending=!!d?.pending?.length;
      // The packaged first page alone is not a paused download.
      const seeded=books && (source==="color" || source==="mono") && !active && n===1;
      if(books){
        const selected=source===(state.printSource||state.edition);
        check.hidden=!selected;
        card.classList.toggle("is-selected",selected);
        view.hidden=selected||!done;
      }else check.hidden=!done;
      if(requested!==null&&(active===requested||Date.now()>=deadline))requested=null;
      const detail=done?"مكتمل":d?.error||((active||pending)?(d?.active?"جارٍ التحميل":"بانتظار التنزيل"):
        n&&!seeded?"متوقف":books?"اختياري":"عبر الإنترنت");
      const text=[books?"":chapter?"سور كاملة":"آيات",size,detail,n&&!seeded&&!(books&&done)?(optional?arabic(n)+"٪":arabic(n)+" من "+arabic(total)+(books?" صفحة":bySurah?" سورة":" آية")):""].filter(Boolean).join(" · ");
      if(info.textContent!==text)info.textContent=text;
      bar.max=total;bar.value=n;bar.hidden=done||seeded||(!n&&!active);
      toggle.hidden=done;
      toggle.disabled=retry.disabled=requested!==null||!host?.offlineDownload||!d;
      toggle.dataset.on=String(active);
      toggle.textContent=active?"إيقاف التحميل":!books?"تحميل الكل":n&&!seeded?"استكمال التحميل":"تحميل";
      toggle.setAttribute("aria-label",toggle.textContent+" "+description);
      retry.hidden=!active||done||!d?.error;
      return requested!==null||!!d&&(active||pending)&&!done;
    });
  }
  if(!books && query)body.querySelector(".reciter-search").oninput();
  refreshContent=()=>{
    clearTimeout(contentTimer);
    if(document.hidden)return;
    let data={};
    try{data=JSON.parse(host?.offlineStatus?.()||"{}")||{};}catch(_){}
    if(items.map(draw=>draw(data)).some(Boolean))contentTimer=setTimeout(refreshContent,2500);
  };
  refreshContent();
}
