"use strict";

// A question lives in the panel only. It never replaces the reader's saved
// page, disclosure cursor, or ordinary recitation evidence.
(() => {
  let session=null, capture=null;
  const visible=s=>!!s && s===session && !panel.hidden && s.root?.isConnected && s.root.parentNode===body;
  const node=(tag,css,text)=>{const el=element(tag,text);el.className=css;return el;};
  const percent=n=>arabic(n)+"٪";
  const coord=ref=>ref && [ref.surah,ref.ayah,ref.word].join(":");
  const groups=()=>showReviewGroups();
  function heading(text){
    const title=get("panelTitle");
    title.textContent=text;panel.scrollTop=0;title.focus({preventScroll:true});
    const shell=node("div","exam");body.replaceChildren(shell);
    session.root=shell;
    return shell;
  }
  function banner(title,text){
    const hero=node("section","exam-hero");
    hero.append(element("h3",title),element("p",text));return hero;
  }
  function reference(q){
    if(q.key===q.endKey)return verseLabel(q.key);
    const [s,start]=q.key.split(":");
    return Quran.chapters[s]+" · الآيات "+arabic(start)+" إلى "+arabic(q.endKey.split(":")[1]);
  }
  function prepare(group){
    if(listener!=="idle" && !capture)return;
    openPanel("اختبار الحفظ");
    const deck=ExamEngine.build(group.keys);
    if(!deck.length)return groups();
    session={group,deck,results:[],pages:new Set()};
    question();
  }
  function consent(){
    if(!host?.start){notice("التسميع متاح في تطبيق أندرويد.");return false;}
    if(host.options && !parse(host.options()).audioNotice){
      if(!confirm("سيُحفظ آخر ١٠٠ تسجيل للتسميع على جهازك فقط. بدء التسميع؟"))return false;
      host.service("audioNotice","seen");
    }
    return true;
  }
  function dock(root,quiz){
    const actions=node("div","exam-actions exam-dock"+(quiz?" exam-quiz":""));
    actions.setAttribute("role","group");
    actions.setAttribute("aria-label","أدوات اختبار الحفظ");
    const choose=button("",groups,actions,"exam-groups");
    choose.setAttribute("aria-label","مجموعات الحفظ");
    choose.append(get("review").querySelector("svg").cloneNode(true));
    const add=button("＋",()=>window.addReviewGroup(),actions,"exam-add");
    add.setAttribute("aria-label","إضافة مجموعة جديدة");
    root.classList.add("exam-with-dock");
    root.append(actions);
    return actions;
  }
  function question(){
    const s=session;
    if(s.results.length===s.deck.length)return results();
    const q=s.deck[s.results.length];
    const a={q,index:new Map(q.tokens.map((t,i)=>[t.token,i])),next:q.prompt,
      hints:new Set(),seen:new Set(),errors:new Map(),omissions:new Set(),offset:0};
    s.attempt=a;
    const root=heading("اختبار الحفظ");
    const meta=node("div","exam-meta");meta.append(element("span",s.group.name),
      element("span","السؤال "+arabic(s.results.length+1)+" من "+arabic(s.deck.length)));
    const card=node("section","exam-card");
    a.ref=node("div","exam-reference");a.prompt=node("p","exam-prompt");
    a.bar=element("progress");a.bar.max=q.tokens.length-q.prompt;
    a.bar.setAttribute("aria-label","تقدّم الإجابة");
    a.status=node("p","exam-status");a.status.setAttribute("role","status");
    card.append(a.ref,a.prompt,a.bar);root.append(meta,card,a.status);
    a.finish=button("إنهاء الاختبار",()=>{
      if(confirm("إنهاء الاختبار؟ ستُحسب الأسئلة المكتملة فقط."))stop("finish");
    },root,"exam-finish");
    const actions=dock(root,true);
    a.mic=button("",()=>capture?stop("pause"):record(),actions,"primary exam-mic");
    for(const icon of get("mic").querySelectorAll("svg"))a.mic.append(icon.cloneNode(true));
    a.help=button("",hintWord,actions,"exam-help");
    a.count=node("span","exam-count");
    a.help.append(get("hint").querySelector("svg").cloneNode(true),a.count);
    a.skip=button("لا أعرف",()=>stop("unknown"),actions,"exam-skip");
    update(a);
    a.status.textContent=q.ambiguous?"المطلع متشابه. انتبه إلى رقم الآية.":"اضغط الميكروفون وأكمل من حفظك.";
  }
  function update(a){
    const {q,next}=a,tokens=q.tokens;
    const latest=tokens[Math.max(0,next-1)];
    const opening=next===q.prompt;
    const ending=!!capture?.intent || listener==="stopping" || !!(capture && capture.a!==a);
    const live=!!capture && capture.a===a;
    const label=ending?"جارٍ الإيقاف…":live?(listener==="active"?"إيقاف مؤقت":"إلغاء التهيئة"):(next>q.prompt?"متابعة التسميع":"بدء التسميع");
    a.mic.setAttribute("aria-label",label);
    a.mic.classList.toggle("is-listening",live);
    a.mic.disabled=a.finish.disabled=a.skip.disabled=ending;
    a.help.disabled=ending || a.hints.size>=2 || next>=tokens.length;
    const remaining=arabic(2-a.hints.size);
    if(a.count.textContent!==remaining){
      a.count.textContent=remaining;
      a.help.setAttribute("aria-label","إظهار كلمة · تبقّى "+remaining+" من ٢");
    }
    // Avoid rebuilding the Quran text on repeated tracker updates, pauses
    // and audio state changes when no word or assessment has changed.
    const signature=[next,a.hints.size,...a.errors.entries(),...a.omissions].join("/");
    if(a.rendered===signature)return;
    a.rendered=signature;
    a.ref.textContent=opening || latest.key===q.key?reference(q):verseLabel(latest.key);
    a.bar.value=next-q.prompt;
    const bad=new Set(a.errors.values()),colors=new Map();
    for(const [id,i] of a.errors){
      if(a.omissions.has(id)){if(state.colorOmissions)colors.set(i,"exam-omission");}
      else if(state.colorReading)colors.set(i,"exam-miss");
    }
    const content=document.createDocumentFragment();
    for(let i=0;i<next;i++){
      const t=tokens[i];
      if(!opening && t.key!==latest.key)continue;
      if(opening && i && tokens[i-1].key!==t.key)content.append(" ﴿"+arabic(tokens[i-1].key.split(":")[1])+"﴾");
      if(!t.joined && content.childNodes.length)content.append(" ");
      const css=a.hints.has(i)?"exam-revealed":bad.has(i)?(colors.get(i)||""):i<q.prompt?"":"exam-good";
      content.append(node("span",css+(i===next-1 && i>=q.prompt?" exam-current":""),t.text));
    }
    if(next<tokens.length)content.append(" …");
    a.prompt.replaceChildren(content);
    a.prompt.scrollTop=a.prompt.scrollHeight;
  }
  function hintWord(){
    if(!visible(session) || !session.attempt)return;
    const a=session.attempt;
    if(a.hints.size>=2 || capture?.intent || a.next>=a.q.tokens.length)return;
    a.hints.add(a.next);
    a.status.textContent=a.q.tokens[a.next].text+" · بقي من التلميحات "+arabic(2-a.hints.size)+" من ٢";
    advance(a);
  }
  function record(){
    if(capture || listener!=="idle" || document.hidden || !visible(session) || !session.attempt || !consent())return;
    const s=session,a=s.attempt;
    if(a.next>=a.q.tokens.length)return settle(s,a,"complete");
    const [surah,first]=a.q.key.split(":").map(Number);
    const last=Number(a.q.endKey.split(":")[1]);
    capture={s,a,intent:null,serial:++a.offset};
    a.status.textContent="جارٍ تهيئة الميكروفون…";
    update(a);syncLight();
    // On resume, listening may start inside a long ayah. Free location is
    // filtered against the exact token range below, never the entire mushaf.
    const partial=a.next>a.q.prompt+5;
    const startAyah=Number(a.q.tokens[a.next].key.split(":")[1]);
    try{host.sessionCue?.(state.sessionCue);host.start(surah,partial?startAyah:first,last,state.pronunciation,partial);}
    catch(_){listenState("idle");message("تعذّر بدء التسميع. حاول مرة أخرى.");}
  }
  function stop(intent){
    if(!visible(session) || !session.attempt || (capture && capture.s!==session))return;
    if(!capture)return settle(session,session.attempt,intent);
    if(capture.intent)return;
    capture.intent=intent;
    update(capture.a);
    host.finishListening();
  }
  function leave(){
    window.cancelReviewHold?.();
    if(!session)return;
    const s=session;session=null;
    if(capture && capture.s===s){
      capture.intent="exit";
      if(host.cancelExam)host.cancelExam();else host.finishListening();
    }
    if(s.pages.size)logVoice([...s.pages],[]);
  }
  function message(text){
    if(capture && capture.s!==session)return true;
    const a=session?.attempt;
    if(!a?.status.isConnected)return false;
    if(a.status.textContent!==text)a.status.textContent=text;
    return true;
  }
  function listen(value){
    const c=capture;
    if(!c)return;
    if(value==="idle"){
      capture=null;syncLight();
      if(visible(c.s))settle(c.s,c.a,c.intent || "pause");
      else if(visible(session) && session.attempt)update(session.attempt);
      return;
    }
    if(!visible(c.s))return;
    if(value==="active")message("أستمع إليك…");
    if(value==="stopping" && !c.intent)message("جارٍ حفظ التسجيل…");
    update(c.a);
  }
  function event(e){
    const c=capture;
    if(!c || !visible(c.s))return;
    const {a}=c, {q}=a;
    const idx=ref=>a.index.get(coord(ref));
    if(e.type==="checker" && typeof e.id==="string"){
      const id=c.serial+"/"+e.id,position=idx(e.location);
      if(e.state==="resolved" || e.state==="uncertain"){
        a.errors.delete(id);a.omissions.delete(id);
      }else if(e.state==="confirmed" && position>=q.prompt){
        a.errors.set(id,position);
        if(isOmission(e.class || e.errorClass || ""))a.omissions.add(id);
        else a.omissions.delete(id);
      }
      advance(a);return;
    }
    if(e.type!=="position")return;
    for(const ref of e.withdrawn || []){
      const i=idx(ref);
      if(i>=q.prompt)a.seen.delete(i);
    }
    const best=e.observed?.[0];
    const first=q.tokens[0],last=q.tokens[q.tokens.length-1];
    const sameSpan=!!best?.span?.start && coord(best.span.end)===coord(best.word);
    const ordinal=ref=>ordinals.get(keyFrom(ref))*1000+ref?.word;
    let end=idx(best?.word),from=idx(best?.span?.start);
    const credible=sameSpan && (best.per===0 || (best.per<=.25 && best.confidence>=.5));
    if(credible){
      // A recognizer chunk can straddle either endpoint of a long ayah.
      const lo=ordinals.get(first.key)*1000+first.word,hi=ordinals.get(last.key)*1000+last.word;
      if(from===undefined && ordinal(best.span.start)<lo && end!==undefined)from=0;
      if(end===undefined && from!==undefined && ordinal(best.word)>hi)end=q.tokens.length-1;
    }
    const before=a.next;
    const locked=e.state==="locked" && !e.hold && !e.spanHold && end>=q.prompt;
    if(locked){
      const begin=credible && from<=end ? Math.max(from,q.prompt) : end;
      rememberRecording(q.tokens[begin].key,q.tokens[end].key);
      // Position spans are provisional tracking evidence. Only a confirmed
      // checker event costs a word, even when the recognizer revises a span.
      if(credible && from<=end){
        for(let i=Math.max(from,q.prompt);i<=end;i++)a.seen.add(i);
      }else a.seen.add(end);
      if(end>a.next && !a.seen.has(a.next))message("أعد الكلمة بعد آخر موضع ظاهر.");
      else message("أستمع إليك…");
      for(const i of a.seen)c.s.pages.add(q.tokens[i].page);
    }
    advance(a);
    if(locked && !c.intent && end<a.next && a.seen.has(end)){
      const forward=a.next>before && a.next>(a.lightThrough??q.prompt) && a.seen.has(before);
      const repeat=end<before && (best.per===0 || (best.per>=0 && best.per<=.15 && best.confidence>=.6)) &&
        (end!==c.heard || (Number.isFinite(e.timeMs) && e.timeMs>c.heardAt));
      if(forward || repeat){
        c.heard=end;c.heardAt=e.timeMs??-1;
        if(forward)a.lightThrough=a.next;
        readingAdvanced();
      }
    }
  }
  function advance(a){
    const bad=new Set(a.errors.values());
    let i=a.q.prompt;
    while(i<a.q.tokens.length && (a.seen.has(i) || a.hints.has(i) || bad.has(i)))i++;
    a.next=i;update(a);
    if(i===a.q.tokens.length && !capture?.intent)stop("complete");
  }
  function settle(s,a,intent){
    if(!visible(s) || a!==s.attempt)return;
    if(intent==="finish")return results();
    if((intent==="pause" || intent==="complete") && a.next<a.q.tokens.length){
      update(a);message("توقّف التسميع. يمكنك المتابعة من موضعك.");return;
    }
    const unknown=intent==="unknown";
    const errors=new Set([...a.errors.values()].filter(i=>!a.hints.has(i))).size;
    const total=a.q.tokens.length-a.q.prompt,hints=a.hints.size;
    const score=ExamEngine.score({total,errors,hints,unknown:unknown || !a.seen.size});
    s.results.push({q:a.q,score,unknown,errors,hints,total});
    s.attempt=null;
    if(unknown)return study(a);
    question();
  }
  function study(a){
    const root=heading("مراجعة السورة"),s=session;
    const missed=a.q.tokens[Math.min(a.next,a.q.tokens.length-1)],key=missed.key;
    const surah=key.split(":")[0];
    root.append(banner(Quran.chapters[surah],"الآية "+arabic(key.split(":")[1])+" · الكلمة "+arabic(missed.word)+" من الآية. سُجّلت لهذا السؤال درجة صفر."));

    const passage=node("p","exam-surah");
    passage.tabIndex=0;
    passage.setAttribute("aria-label",Quran.chapters[surah]);
    let target;
    for(const k of allKeys){
      if(!k.startsWith(surah+":"))continue;
      const span=element("span",Quran.verses[k].trim()+" ﴿"+arabic(k.split(":")[1])+"﴾ ");
      if(k===key){
        const words=ExamEngine.words(k);
        const source=Quran.verses[k].trim();
        const prefix=k.endsWith(":1") && surah!=="1" && surah!=="9"?source.split(/\s+/u).slice(0,4).join(" ")+" ":"";
        span.replaceChildren(prefix);
        for(const word of words){
          if(word.word>1 && !word.joined)span.append(" ");
          if(word.token===missed.token){
            target=node("span","exam-current",word.text);
            span.append(target);
          }else span.append(word.text);
        }
        span.append(" ﴿"+arabic(k.split(":")[1])+"﴾ ");
      }
      passage.append(span);
    }
    root.append(passage);
    requestAnimationFrame(()=>{
      if(!visible(s) || !target?.isConnected)return;
      passage.scrollTop+=target.getBoundingClientRect().top-passage.getBoundingClientRect().top-passage.clientHeight/3;
      if(innerHeight<=440)target.scrollIntoView({block:"center"});
    });
    if(s.results.length<s.deck.length)button("إنهاء الاختبار",results,root,"exam-finish");
    button(s.results.length<s.deck.length?"اختبرني بسؤال جديد":"عرض النتيجة",question,dock(root,false),"primary");
  }
  function results(){
    const s=session;
    s.done=true;s.attempt=null;
    const root=heading("نتيجة الاختبار");
    if(s.pages.size){logVoice([...s.pages],[]);s.pages.clear();}
    const done=s.results;
    if(!done.length)root.append(banner(s.group.name,"لم تكتمل إجابة. لم تُحتسب درجة."));
    else{
      const average=items=>{
        const mean=items.reduce((sum,r)=>sum+r.score,0)/items.length;
        return percent(mean===100?100:Math.min(99.99,Math.round(mean*100)/100));
      };
      root.append(banner(s.group.name,"الأسئلة المكتملة "+arabic(done.length)+" من "+arabic(s.deck.length)+". الدرجة هي متوسط الأسئلة المكتملة."),
        node("div","exam-score",average(done)));
      const chapters=new Map();
      for(const r of done){
        const id=r.q.key.split(":")[0];
        if(!chapters.has(id))chapters.set(id,[]);
        chapters.get(id).push(r);
      }
      function list(title){
        const box=node("div","exam-results");
        root.append(element("h3",title),box);
        return (label,score)=>{
          const row=node("div","exam-row");
          row.append(element("span",label),element("strong",score));box.append(row);
        };
      }
      const summary=list("تقييم السور");
      for(const [id,items] of chapters)summary(Quran.chapters[id],average(items));
      root.append(element("small","هذا تقدير لمتابعة الحفظ بحسب ما التقطه المحرّك. لا يقيّم أحكام التجويد."));
    }

    if(done.length){
      const section=node("div","exam-results");root.append(element("h3","تفاصيل الأسئلة"),section);
      let n=0;
      function more(){
        for(const r of done.slice(n,n+24)){
          const row=node("div","exam-row");
          const details=r.unknown?"لا أعرف":"الأخطاء "+arabic(r.errors)+" · التلميحات "+arabic(r.hints);
          const text=element("span",reference(r.q));text.append(element("br"),element("small",details));
          row.append(text,element("strong",percent(r.score)));section.append(row);
        }
        n+=24;
        if(n<done.length)button("عرض المزيد",e=>{e.currentTarget.remove();more();},root);
      }
      more();
    }
    button("اختبار جديد",()=>prepare(s.group),dock(root,false),"primary");
  }
  window.exam={prepare,leave,listen,event,message,capturing:()=>!!capture};
})();
