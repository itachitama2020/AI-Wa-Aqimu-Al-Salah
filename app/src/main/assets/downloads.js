"use strict";

const recitationSources=[
  ["afasy","مشاري العفاسي","٨٥٨ م.ب"],
  ["husary","محمود خليل الحصري","١٫٢٣ غ.ب"],
  ["salama","ياسر سلامة","١٫٥٥ غ.ب"]
];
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
  closeScreen();
  render();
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
    button("تحميل طبعات المصحف",()=>showDownloads(true),box);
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
function showDownloads(books=false){
  openPanel(books?"تحميل طبعات المصحف":"تحميل الأصوات",showSettings);
  body.append(element("p",books?
    "لمعاينة أول سورة العلق، اضغط صورة الصفحة ٥٩٧. يمكنك إيقاف كل طبعة أو استكمالها بشكل مستقل.":
    "تعمل التلاوات عبر الإنترنت تلقائيًا. نزّل تلاوة القارئ الذي تختاره للاستماع دون اتصال."));
  body.append(element("small","يستمر التنزيل في الخلفية على شبكة غير محدودة مثل واي فاي. تظل الملفات المحفوظة متاحة بعد الإيقاف."));

  const sources=books?[
    ["print",editions.print,"٩٥ م.ب"],
    ["color",editions.color,"٧٠ م.ب"],
    ["mono",editions.mono,"٧٠ م.ب"],
    ["classic",editions.classic,"٤٧٫٦ م.ب"],
    ["classic-color",editions["classic-color"],"٤٨ م.ب"],
    ...otherPrints
  ]:recitationSources;
  const items=[];
  for(const [source,label,size] of sources){
    const optional=books&&classicEdition(source);
    const core=books&&owns(editions,source)&&!optional;
    if(source==="warsh-kfqc")body.append(element("h3","روايات أخرى"),element("p","ورش وقالون بتخطيط متجهي على مستوى الآية. التسميع والإخفاء بمرجع حفص."));
    if(source==="classic")body.append(element("h3","طبعات اختيارية"));
    const card=element("section");card.className="content-card";card.dataset.source=source;
    const heading=element("h3",label);
    heading.id="download-"+source;
    card.setAttribute("aria-labelledby",heading.id);
    const info=element("small"),bar=element("progress"),actions=element("div");
    actions.className="row";
    bar.setAttribute("aria-label","تقدم تحميل "+label);
    const details=element("div");details.className="content-info";
    card.append(heading);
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
    check.setAttribute("role","img");check.setAttribute("aria-label","اكتمل تحميل "+label);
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
    const retry=button("إعادة المحاولة",()=>select(true),actions);
    retry.setAttribute("aria-label","إعادة محاولة تنزيل "+label);
    const view=books?button("فتح المصحف",()=>{
      if(!owns(editions,source))openPrint(source);
      else if(chooseEdition(source))closeScreen();
    },actions):null;
    if(view)view.setAttribute("aria-label","فتح "+label);
    items.push(data=>{
      const d=data[source],n=d?.count||0,total=d?.total||(books?604:6236);
      const active=d?.enabled??core,done=n>=total;
      check.hidden=!done;
      if(requested!==null&&(active===requested||Date.now()>=deadline))requested=null;
      const detail=done?"مكتمل":d?.error||(active?(d?.active?"جارٍ التحميل":"بانتظار التنزيل"):
        n?"متوقف":books?"اختياري":"عبر الإنترنت");
      const text=[size,detail,n?(optional?arabic(n)+"٪":arabic(n)+" من "+arabic(total)+(books?" صفحة":" آية")):""].filter(Boolean).join(" · ");
      if(info.textContent!==text)info.textContent=text;
      bar.max=total;bar.value=n;bar.hidden=done||(!n&&!active);
      toggle.hidden=done;
      toggle.disabled=retry.disabled=requested!==null||!host?.offlineDownload||!d;
      toggle.dataset.on=String(active);
      toggle.textContent=active?"إيقاف التحميل":n?"استكمال التحميل":"تحميل";
      toggle.setAttribute("aria-label",toggle.textContent+" "+label);
      retry.hidden=!active||done||!d?.error;
      if(view)view.hidden=optional?!done:!core&&!n&&!active;
      return requested!==null||!!d&&active&&!done;
    });
  }
  refreshContent=()=>{
    clearTimeout(contentTimer);
    if(document.hidden)return;
    let data={};
    try{data=JSON.parse(host?.offlineStatus?.()||"{}")||{};}catch(_){}
    if(items.map(draw=>draw(data)).some(Boolean))contentTimer=setTimeout(refreshContent,2500);
  };
  refreshContent();
}
