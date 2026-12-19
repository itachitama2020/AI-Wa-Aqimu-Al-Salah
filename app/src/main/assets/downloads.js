"use strict";

const recitationSources=[
  ["afasy","مشاري العفاسي","٨٥٨ م.ب",false,"EveryAyah"],
  ["salama","ياسر سلامة","١٥٥٣ م.ب",false,"EveryAyah"],
  ["hadr","ياسر سلامة · الحدر الطبيعي","٩٩٥ م.ب",true,"Internet Archive"],
  ["california","مشاري العفاسي · كاليفورنيا ١٤٣٠هـ","١٦٨٦ م.ب",true,"Internet Archive"],
  ["husary","محمود خليل الحصري","١٢٣٠ م.ب",false,"EveryAyah"],
  ["ashatri","أبو بكر الشاطري","٧٤٨ م.ب",false,"EveryAyah"],
  ["m4","أبو بكر الشاطري · مرتل","",true,"MP3Quran"],
  ["m259","أحمد النفيس · مرتل","",true,"MP3Quran"],
  ["m5","أحمد بن علي العجمي · مرتل","",true,"MP3Quran"],
  ["m199","أحمد خضر الطرابلسي · قالون","",true,"MP3Quran"],
  ["m9","أحمد نعينع · مرتل","",true,"MP3Quran"],
  ["m10","أكرم العلاقمي · مرتل","",true,"MP3Quran"],
  ["awibrahim","إبراهيم الدوسري · ورش","٢١٧٧ م.ب",false,"EveryAyah"],
  ["m178","إبراهيم الدوسري · ورش","",true,"MP3Quran"],
  ["makkah1425","الحرم المكي · 1425 هـ","",true,"Internet Archive"],
  ["makkah1440","الحرم المكي · 1440 هـ","",true,"Internet Archive"],
  ["m13","الزين محمد أحمد · مرتل","",true,"MP3Quran"],
  ["m217","بندر بليلة · مرتل","",true,"MP3Quran"],
  ["saleh","حسن صالح · ورش","",true,"السبيل"],
  ["m21","خالد القحطاني · مرتل","",true,"MP3Quran"],
  ["m24","خليفة الطنيجي · مرتل","",true,"MP3Quran"],
  ["m27","رشيد بلعالية · ورش","",true,"MP3Quran"],
  ["balashia","رشيد بلعشية · ورش","",true,"Internet Archive"],
  ["aghamdi","سعد الغامدي","٤٤٤ م.ب",false,"EveryAyah"],
  ["m30","سعد الغامدي · مرتل","",true,"MP3Quran"],
  ["ashuraim","سعود الشريم","٥٣٠ م.ب",false,"EveryAyah"],
  ["m31","سعود الشريم · مرتل","",true,"MP3Quran"],
  ["m32","سهل ياسين · مرتل","",true,"MP3Quran"],
  ["m43","صلاح البدير · مرتل","",true,"MP3Quran"],
  ["m46","صلاح عبد الرحمن بوخاطر · مرتل","",true,"MP3Quran"],
  ["abasitm","عبد الباسط عبد الصمد · مجود","٣٣٧٧ م.ب",false,"EveryAyah"],
  ["abasitr","عبد الباسط عبد الصمد · مرتل","٩٠٤ م.ب",false,"EveryAyah"],
  ["asudais","عبد الرحمن السديس","٦٠٧ م.ب",false,"EveryAyah"],
  ["alili","عبد العزيز عليلي","",true,"Way2Quran"],
  ["tafsiraudio","عبد الله الأسمري · المختصر الصوتي","١٢٧٥ م.ب",true,"Internet Archive"],
  ["ajuhany","عبد الله الجهني","١١٧٧ م.ب",false,"EveryAyah"],
  ["abasfar","عبد الله بصفر · مجوّد","٨٦٠ م.ب",false,"EveryAyah"],
  ["m51","عبدالباسط عبدالصمد · مجوّد","",true,"MP3Quran"],
  ["m53","عبدالباسط عبدالصمد · مرتل","",true,"MP3Quran"],
  ["m52","عبدالباسط عبدالصمد · ورش","",true,"MP3Quran"],
  ["m54","عبدالرحمن السديس · مرتل","",true,"MP3Quran"],
  ["m302","عبدالرحمن الشحات · مرتل","",true,"MP3Quran"],
  ["m225","عبدالرحمن العوسي · مرتل","",true,"MP3Quran"],
  ["m65","عبدالرشيد صوفي · السوسي","",true,"MP3Quran"],
  ["m258","عبدالرشيد صوفي · مرتل","",true,"MP3Quran"],
  ["m56","عبدالعزيز الزهراني · مرتل","",true,"MP3Quran"],
  ["m59","عبدالله المطرود · مرتل","",true,"MP3Quran"],
  ["m243","عبدالله الموسى · مرتل","",true,"MP3Quran"],
  ["m60","عبدالله بصفر · مرتل","",true,"MP3Quran"],
  ["m62","عبدالله عواد الجهني · مرتل","",true,"MP3Quran"],
  ["m67","عبدالمحسن القاسم · مرتل","",true,"MP3Quran"],
  ["ahudhaify","علي الحذيفي","٨٥٥ م.ب",false,"EveryAyah"],
  ["m75","علي بن عبدالرحمن الحذيفي · قالون","",true,"MP3Quran"],
  ["m74","علي بن عبدالرحمن الحذيفي · مرتل","",true,"MP3Quran"],
  ["m76","علي جابر · مرتل","",true,"MP3Quran"],
  ["asuesy","علي حجاج السويسي · مجود","١٧٧١ م.ب",false,"EveryAyah"],
  ["m77","علي حجاج السويسي · مرتل","",true,"MP3Quran"],
  ["shuba","فؤاد الخامري · شعبة","",true,"السبيل"],
  ["m81","فارس عباد · مرتل","",true,"MP3Quran"],
  ["amaher","ماهر المعيقلي","٦١٤ م.ب",false,"EveryAyah"],
  ["maherharam","ماهر المعيقلي · الحرمين","١٨٠٢ م.ب",true,"Internet Archive"],
  ["m102","ماهر المعيقلي · مرتل","",true,"MP3Quran"],
  ["aayyoub","محمد أيوب","٩٢٦ م.ب",false,"EveryAyah"],
  ["m109","محمد أيوب · مرتل","",true,"MP3Quran"],
  ["m106","محمد الطبلاوي · مرتل","",true,"MP3Quran"],
  ["ajibreel","محمد جبريل","٧٥٣ م.ب",false,"EveryAyah"],
  ["m111","محمد جبريل · مرتل","",true,"MP3Quran"],
  ["m198","محمد رشاد الشريف · مرتل","",true,"MP3Quran"],
  ["aminr","محمد صديق المنشاوي · مرتل","١٦٥٧ م.ب",false,"EveryAyah"],
  ["m112","محمد صديق المنشاوي · مرتل","",true,"MP3Quran"],
  ["m114","محمد صديق المنشاوي · معلّم","",true,"MP3Quran"],
  ["m210","محمد عبدالكريم · ورش · الأصبهاني","",true,"MP3Quran"],
  ["radio","محمود خليل الحصري · تسجيل الإذاعة","٤٢٩ م.ب",true,"Internet Archive"],
  ["m270","محمود خليل الحصري · قالون","",true,"MP3Quran"],
  ["ahusm","محمود خليل الحصري · مجود","١٧٧٠ م.ب",false,"EveryAyah"],
  ["m119","محمود خليل الحصري · مجوّد","",true,"MP3Quran"],
  ["m118","محمود خليل الحصري · مرتل","",true,"MP3Quran"],
  ["ahust","محمود خليل الحصري · معلم","٢٧٥٣ م.ب",false,"EveryAyah"],
  ["m332","محمود خليل الحصري · معلّم","",true,"MP3Quran"],
  ["m120","محمود خليل الحصري · ورش","",true,"MP3Quran"],
  ["m121","محمود علي البنا · مرتل","",true,"MP3Quran"],
  ["m123","مشاري العفاسي · مرتل","",true,"MP3Quran"],
  ["m125","مصطفى إسماعيل · مرتل","",true,"MP3Quran"],
  ["m129","مفتاح السلطني · الدوري عن أبي عمرو","",true,"MP3Quran"],
  ["m245","منصور السالمي · مرتل","",true,"MP3Quran"],
  ["aqatami","ناصر القطامي","١١٧٥ م.ب",false,"EveryAyah"],
  ["m86","ناصر القطامي · مرتل","",true,"MP3Quran"],
  ["m89","هاني الرفاعي · مرتل","",true,"MP3Quran"],
  ["ayasser","ياسر الدوسري","١٤٩٦ م.ب",false,"EveryAyah"],
  ["m92","ياسر الدوسري · مرتل","",true,"MP3Quran"],
  ["m152","ياسر سلامة · مرتل","",false,"MP3Quran",true],
  ["m14","ياسين الجزائري · ورش","",true,"MP3Quran"],
].filter(row=>!row[3]); // Shared by streaming, playlists, downloads and selection restore.
// [stable id, display name, approximate download size, whole chapter, provider]
const voiceById=new Map(recitationSources.map(row=>[row[0],row]));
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
function showDownloads(books=false){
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
  ]:recitationSources;
  const items=[];
  if(!books){
    const search=element("input");
    search.type="search";search.placeholder="ابحث عن قارئ أو رواية";
    search.setAttribute("aria-label",search.placeholder);
    const empty=element("p","لا توجد تلاوة بهذا الاسم.");empty.hidden=true;
    search.oninput=()=>{
      let visible=0;
      for(const card of body.querySelectorAll(".content-card")){
        card.hidden=!matchesVoice(voiceById.get(card.dataset.source)[1],search.value);
        if(!card.hidden)visible++;
      }
      empty.hidden=visible!==0;
    };
    body.append(search,empty);
  }
  for(const [source,label,size,chapter,,timed] of sources){
    const bySurah=chapter||timed;
    const description=books?label:label+(chapter?" · سور كاملة":" · آيات");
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
    bar.setAttribute("aria-label","تقدم تحميل "+description);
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
    const retry=button("إعادة المحاولة",()=>select(true),actions);
    retry.setAttribute("aria-label","إعادة محاولة تنزيل "+description);
    const view=books?button("اختيار",()=>{
      if(owns(editions,source)?chooseEdition(source):openPrint(source))refreshContent?.();
    },actions,"edition-choose"):null;
    if(view)view.setAttribute("aria-label","اختيار "+label);
    items.push(data=>{
      const d=data[source],n=d?.count||0,total=d?.total||(books?604:bySurah?114:6236);
      const active=d?.enabled??core,done=n>=total;
      if(books){
        const selected=source===(state.printSource||state.edition);
        check.hidden=!selected;
        card.classList.toggle("is-selected",selected);
        view.hidden=selected||!done;
      }else check.hidden=!done;
      if(requested!==null&&(active===requested||Date.now()>=deadline))requested=null;
      const detail=done?"مكتمل":d?.error||(active?(d?.active?"جارٍ التحميل":"بانتظار التنزيل"):
        n?"متوقف":books?"اختياري":"عبر الإنترنت");
      const text=[books?"":chapter?"سور كاملة":"آيات",size,detail,n&&!(books&&done)?(optional?arabic(n)+"٪":arabic(n)+" من "+arabic(total)+(books?" صفحة":bySurah?" سورة":" آية")):""].filter(Boolean).join(" · ");
      if(info.textContent!==text)info.textContent=text;
      bar.max=total;bar.value=n;bar.hidden=done||(!n&&!active);
      toggle.hidden=done;
      toggle.disabled=retry.disabled=requested!==null||!host?.offlineDownload||!d;
      toggle.dataset.on=String(active);
      toggle.textContent=active?"إيقاف التحميل":n?"استكمال التحميل":"تحميل";
      toggle.setAttribute("aria-label",toggle.textContent+" "+description);
      retry.hidden=!active||done||!d?.error;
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
