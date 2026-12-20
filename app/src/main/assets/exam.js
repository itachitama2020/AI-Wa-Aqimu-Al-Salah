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
    if(q.key.split(":")[0]!==q.endKey.split(":")[0])return verseLabel(q.key)+" – "+verseLabel(q.endKey);
    if(q.key===q.endKey)return verseLabel(q.key);
    const [s,start]=q.key.split(":");
    return Quran.chapters[s]+" · الآيات "+arabic(start)+" إلى "+arabic(q.endKey.split(":")[1]);
  }
  let temporary=false;
  const options=()=>({mode:"questions",questions:10,minutes:5,lines:2,extend:true,sound:true,vibration:true,...state.examSettings,temporary});
  function settings(){
    if(session || capture)return;
    openPanel("إعدادات الاختبار",groups);
    const root=node("section","exam-options");body.append(root);
    const o=options();
    const choices=(items,fn)=>{
      const row=node("div","exam-choices");root.append(row);
      for(const [key,label] of items)button(label,()=>fn(key),row);
      return row;
    };
    root.append(element("h3","مدة الجلسة"));
    const modes=choices([["questions","أسئلة"],["minutes","وقت"],["unlimited","بلا حد"]],k=>{o.mode=k;sync();});
    const presets=choices([0,1,2].map(i=>[i,""]),i=>{o[o.mode]=values()[i];sync();});
    const values=()=>o.mode==="questions"?[10,15,20]:[5,10,15];
    const label=element("label"),number=element("input");
    number.inputMode="numeric";number.maxLength=2;
    number.oninput=()=>{o[o.mode]=Number(number.value.replace(/[٠-٩۰-۹]/g,c=>c.charCodeAt(0)&15));};
    const stepper=node("div","exam-stepper");
    function change(delta){
      o[o.mode]=Math.max(1,Math.min(o.mode==="questions"?99:60,(o[o.mode]||0)+delta));sync();
    }
    button("−",()=>change(-1),stepper).setAttribute("aria-label","إنقاص");
    stepper.append(number);
    button("+",()=>change(1),stepper).setAttribute("aria-label","زيادة");
    root.append(label,stepper,presets,element("h3","طول السؤال"));
    const range=element("input"),value=element("output");
    range.type="range";range.min=2;range.max=15;range.setAttribute("aria-label","عدد الأسطر");
    const lengths=choices([[2,"قصير"],[5,"متوسط"],[12,"طويل"]],n=>{o.lines=n;sync();});
    range.oninput=()=>{o.lines=Number(range.value);sync();};
    root.append(range,value);
    function sync(){
      const unlimited=o.mode==="unlimited",max=o.mode==="questions"?99:60;
      stepper.hidden=label.hidden=presets.hidden=unlimited;
      label.textContent=o.mode==="questions"?"عدد الأسئلة (١–٩٩)":"الدقائق (١–٦٠)";
      number.setAttribute("aria-label",label.textContent);
      if(!unlimited)number.value=o[o.mode];
      [...presets.children].forEach((b,i)=>{b.textContent=arabic(values()[i]);b.setAttribute("aria-pressed",values()[i]===o[o.mode]);});
      [...modes.children].forEach((b,i)=>b.setAttribute("aria-pressed",["questions","minutes","unlimited"][i]===o.mode));
      [...lengths.children].forEach((b,i)=>b.setAttribute("aria-pressed",[2,5,12][i]===o.lines));
      range.value=o.lines;value.textContent=arabic(o.lines)+" سطرًا";
    }
    sync();
    for(const [k,text] of [["extend","مدّ السؤال إلى نهاية الآية"],["temporary","جلسة مؤقتة"],["sound","صوت إكمال السؤال"],["vibration","اهتزاز إكمال السؤال"]]){
      const row=element("label",text),check=element("input");check.type="checkbox";check.checked=o[k];
      check.onchange=()=>o[k]=check.checked;row.append(check);root.append(row);
    }
    root.append(element("small","الجلسة المؤقتة لا تحفظ التسجيل أو النشاط أو الأخطاء."));
    const error=element("p");error.setAttribute("role","status");root.append(error);
    button("تأكيد",()=>{
      for(const [key,max] of [["questions",99],["minutes",60]])if(!Number.isInteger(o[key]) || o[key]<1 || o[key]>max){
        o.mode=key;sync();number.focus();error.textContent="اختر قيمة بين ١ و"+arabic(max);return;
      }
      const {temporary:temp,...examSettings}=o;
      if(commit({examSettings})){temporary=temp;groups();}
    },root,"primary");
  }
  function start(group){
    if(listener!=="idle" || !consent())return;
    openPanel("اختبار");
    const root=node("div","exam-countdown");body.append(root);
    let n=3;
    const tick=()=>{
      if(!root.isConnected)return;
      if(document.hidden)return groups();
      if(!n){prepare(group,true);return;}
      root.textContent=arabic(n--);setTimeout(tick,1000);
    };
    tick();
  }
  function prepare(group,auto=false){
    if(listener!=="idle" && !capture)return;
    openPanel("اختبار");
    const opts=options(),deck=ExamEngine.build(group.keys,opts);
    if(!deck.length)return groups();
    session={group,opts,deck,results:[],pages:new Set(),remaining:opts.minutes*60000,showRef:true,streak:0,mistakes:0,correct:0};
    question(auto);
  }
  function clock(s){
    if(s.opts.mode!=="minutes" || s.timer)return;
    s.since=performance.now();
    s.timer=setInterval(()=>{
      if(!visible(s))return freeze(s);
      const ms=s.remaining-(performance.now()-s.since);
      if(ms<=0){freeze(s);stop("finish");return;}
      s.counter.textContent=time(ms);
    },250);
  }
  function time(ms){
    const sec=Math.ceil(ms/1000);
    return arabic(Math.floor(sec/60))+":"+(sec%60<10?"٠":"")+arabic(sec%60);
  }
  function freeze(s){
    if(!s.timer)return;
    clearInterval(s.timer);s.timer=null;s.remaining-=performance.now()-s.since;
  }
  function consent(){
    if(!host?.start){notice("التسميع متاح في تطبيق أندرويد.");return false;}
    if(!temporary && host.options && !parse(host.options()).audioNotice){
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
  function question(auto=false){
    const s=session, index=s.results.length;
    if(s.opts.mode==="questions" && index>=s.opts.questions)return results();
    if(index && index%s.deck.length===0){
      for(let i=s.deck.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [s.deck[i],s.deck[j]]=[s.deck[j],s.deck[i]];
      }
    }
    const q=s.deck[index%s.deck.length];
    const a={q,index:new Map(q.tokens.map((t,i)=>[t.token,i])),next:q.prompt,
      hints:new Set(),reveals:0,seen:new Set(),errors:new Map(),omissions:new Set(),offset:0};
    s.attempt=a;
    const root=heading("اختبار");
    const meta=node("div","exam-meta");
    s.counter=element("span",s.opts.mode==="minutes"?time(s.remaining):"السؤال "+arabic(index+1)+(s.opts.mode==="questions"?" من "+arabic(s.opts.questions):""));
    meta.append(element("span",s.opts.temporary?"مؤقتة":s.group.name),s.counter);
    const card=node("section","exam-card");
    const bar=node("div","exam-card-header");
    a.ref=node("div","exam-reference");a.prompt=node("p","exam-prompt");
    a.eye=button("",()=>{s.showRef=!s.showRef;update(a);},bar);
    a.eye.append(get("hide").querySelector("svg").cloneNode(true));
    bar.append(a.ref);
    a.skip=button("التالي",()=>stop("skip"),bar,"exam-skip");
    a.bar=element("progress");a.bar.max=q.tokens.length-q.prompt;
    a.bar.setAttribute("aria-label","تقدّم الإجابة");
    a.status=node("p","exam-status");a.status.setAttribute("role","status");
    a.lines=node("div","exam-lines");a.lines.setAttribute("aria-hidden","true");
    a.stats=node("button","exam-stats");
    a.details=node("div","exam-results");a.details.hidden=true;
    a.stats.setAttribute("aria-expanded","false");
    a.stats.onclick=()=>{
      a.details.hidden=!a.details.hidden;
      a.stats.setAttribute("aria-expanded",String(!a.details.hidden));
      if(!a.details.hidden)showMistakes(s,a);
    };
    card.append(bar,a.prompt,a.lines,a.bar);root.append(meta,card,a.status,a.stats,a.details);
    a.finish=button("إنهاء الاختبار",()=>{if(confirm("إنهاء الاختبار وعرض النتيجة؟"))stop("finish");},root,"exam-finish");
    const actions=node("div","exam-dock exam-actions exam-quiz");root.append(actions);root.classList.add("exam-with-dock");
    a.ayah=button("⇇",()=>hintWord(true),actions,"exam-double");
    a.ayah.setAttribute("aria-label","كشف بقية الآية");
    a.mic=button("",()=>capture?stop("pause"):record(),actions,"primary exam-mic");
    for(const shape of ["M8 5L20 12L8 19Z","M5 4H10V20H5ZM14 4H19V20H14Z"]){
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","currentColor");
      const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",shape);svg.append(path);a.mic.append(svg);
    }
    a.help=button("←",()=>hintWord(),actions,"exam-help");
    a.help.setAttribute("aria-label","كشف الكلمة التالية");
    let down,lastTap;
    card.onpointerdown=e=>{if(e.isPrimary&&!e.target.closest("button"))down=e;};
    card.onpointercancel=()=>down=null;
    card.onpointerup=e=>{
      const origin=down;down=null;
      if(!origin || origin.pointerId!==e.pointerId || !visible(s) || s.attempt!==a)return;
      const dx=Math.abs(e.clientX-origin.clientX),dy=Math.abs(e.clientY-origin.clientY);
      if(dx>55 && dx>dy*1.5){if(!a.skip.disabled)stop("skip");return;}
      if(dx+dy>15)return;
      if(lastTap && e.timeStamp-lastTap.timeStamp<350 && Math.hypot(e.clientX-lastTap.clientX,e.clientY-lastTap.clientY)<40){
        lastTap=null;hintWord();
      }else lastTap=e;
    };
    update(a);a.status.textContent="أكمل من حفظك";
    if(auto)record();
  }
  function update(a){
    const {q,next}=a,tokens=q.tokens;
    const latest=tokens[Math.max(0,next-1)];
    const opening=next===q.prompt;
    const ending=!!capture?.intent || listener==="stopping" || !!(capture && capture.a!==a);
    const live=!!capture && capture.a===a;
    const label=ending?"جارٍ الإيقاف…":live?(listener==="active"?"إيقاف مؤقت":"إلغاء التهيئة"):(next>q.prompt?"متابعة التسميع":"بدء التسميع");
    a.mic.setAttribute("aria-label",label);
    a.mic.classList.toggle("is-listening",live && listener!=="loading");
    if(ending || (live && listener==="loading"))a.mic.setAttribute("aria-busy","true");
    else a.mic.removeAttribute("aria-busy");
    a.mic.disabled=a.finish.disabled=a.skip.disabled=ending;
    a.help.disabled=a.ayah.disabled=ending || next>=tokens.length;
    const s=session;
    a.eye.setAttribute("aria-label",s.showRef?"إخفاء موضع السؤال":"إظهار موضع السؤال");
    a.ref.hidden=!s.showRef;
    // Avoid rebuilding the Quran text on repeated tracker updates, pauses
    // and audio state changes when no word or assessment has changed.
    const signature=[next,s.showRef,a.hints.size,...a.errors.entries(),...a.omissions].join("/");
    if(a.rendered===signature)return;
    a.rendered=signature;
    a.ref.textContent=opening || latest.key===q.key?reference(q):verseLabel(latest.key);
    a.bar.value=next-q.prompt;
    const bad=new Set(a.errors.values()),colors=new Map();
    for(const [id,i] of a.errors){
      if(a.omissions.has(id)){if(state.colorOmissions)colors.set(i,"exam-omission");}
      else if(state.colorReading)colors.set(i,"exam-miss");
    }
    const mistakes=s.mistakes+a.reveals+[...bad].filter(i=>!a.hints.has(i)).length;
    a.stats.textContent="س "+arabic(s.results.length+1)+" · الأخطاء "+arabic(mistakes)+" · "+(s.results.length?percent(Math.round(s.correct*100/s.results.length)):"—")+" · "+(s.streak>=3?"🔥 ":"متتالية ")+arabic(s.streak);
    if(!a.details.hidden && a.details.dataset.count!==String(mistakes)){a.details.dataset.count=String(mistakes);showMistakes(s,a);}
    const height=Math.ceil(q.lines*(tokens.length-next)/tokens.length);
    a.lines.style.height=(Math.min(15,height)*.68)+"em";
    const content=document.createDocumentFragment();
    for(let i=0;i<next;i++){
      const t=tokens[i];
      if(s.showRef && i && t.key.split(":")[0]!==tokens[i-1].key.split(":")[0])
        content.append(" "+Quran.chapters[t.key.split(":")[0]]+" ");
      if(i && tokens[i-1].key!==t.key)content.append(" ﴿"+arabic(tokens[i-1].key.split(":")[1])+"﴾");
      if(!t.joined && content.childNodes.length)content.append(" ");
      const css=a.hints.has(i)?"exam-revealed":bad.has(i)?(colors.get(i)||""):i<q.prompt?"":"exam-good";
      content.append(node("span",css+(i===next-1 && i>=q.prompt?" exam-current":""),t.text));
    }
    if(next<tokens.length)content.append(" …");
    a.prompt.replaceChildren(content);
    a.prompt.scrollTop=a.prompt.scrollHeight;
  }
  function hintWord(rest=false){
    const a=session?.attempt;
    if(!a || !visible(session) || a.help.disabled || capture?.intent || a.next>=a.q.tokens.length)return;
    const key=a.q.tokens[a.next].key;
    a.reveals++;
    for(let i=a.next;i<a.q.tokens.length && a.q.tokens[i].key===key;i++){
      if(!a.seen.has(i))a.hints.add(i);
      if(!rest)break;
    }
    a.status.textContent="احتُسب الكشف خطأً";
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
    const partial=a.next>a.q.prompt+5 || surah!==Number(a.q.endKey.split(":")[0]) || a.q.tokens[0].word!==1;
    const [startChapter,startAyah]=a.q.tokens[a.next].key.split(":").map(Number);
    const owner=beginListener();
    try{host.sessionCue?.(state.sessionCue);host.start(partial?startChapter:surah,partial?startAyah:first,partial?chapterSizes.get(startChapter):last,state.pronunciation,partial,s.opts.temporary,true,owner,0);}
    catch(_){listenState("idle");message("تعذّر بدء التسميع. حاول مرة أخرى.");}
  }
  function stop(intent){
    if(!visible(session) || !session.attempt || (capture && capture.s!==session))return;
    if(!capture)return settle(session,session.attempt,intent);
    if(capture.intent)return;
    capture.intent=intent;
    update(capture.a);
    if(!requestExamStop(false)&&capture){
      capture.intent=null;update(capture.a);
      message("تعذّر إيقاف التسميع. أعد المحاولة.");
    }
  }
  function leave(){
    if(!session)return;
    const s=session;session=null;freeze(s);clearTimeout(s.transition);
    if(capture && capture.s===s){
      capture.intent="exit";
      requestExamStop(true);
    }
    saveMistakes(s);
    if(!s.opts.temporary && s.pages.size)logVoice([...s.pages],[],true,s.elapsed||0);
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
      if(c.started && !c.s.opts.temporary)c.s.elapsed=(c.s.elapsed||0)+(host?.audioTime?.()||0);
      capture=null;freeze(c.s);syncLight();
      if(visible(c.s))settle(c.s,c.a,c.intent || "pause");
      else if(visible(session) && session.attempt)update(session.attempt);
      return;
    }
    if(!visible(c.s))return;
    if(value==="active"){c.started=true;clock(c.s);message("أستمع إليك…");}
    if(value==="stopping" && !c.intent)message(c.s.opts.temporary?"جارٍ إنهاء السؤال…":"جارٍ حفظ التسجيل…");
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
      if(!c.s.opts.temporary)rememberRecording(q.tokens[begin].key,q.tokens[end].key);
      // Position spans are provisional tracking evidence. Only a confirmed
      // checker event costs a word, even when the recognizer revises a span.
      for(let i=begin;i<=end;i++){
        if(a.seen.has(i))continue;
        a.seen.add(i);
        c.s.pages.add(q.tokens[i].page);
      }
      if(end>a.next && !a.seen.has(a.next))message("أعد الكلمة بعد آخر موضع ظاهر.");
      else message("أستمع إليك…");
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
  function correct(s,r,flag){
    flag.dismissed=!flag.dismissed;
    const delta=flag.dismissed?-1:1;
    r.errors+=delta;s.mistakes+=delta;
    const before=r.score;
    r.score=ExamEngine.score(r);
    s.correct+=(r.score-before)/100;
    s.errorsDirty=true;
    s.streak=0;
    for(let i=s.results.length-1;i>=0 && s.results[i].score;i--)s.streak++;
  }
  function showMistakes(s,a){
    a.details.replaceChildren();
    for(const r of s.results)for(const flag of r.flags){
      button((flag.dismissed?"استعادة":"تجاهل")+" · "+verseLabel(flag.token.key)+" · "+flag.token.text,()=>{
        correct(s,r,flag);update(a);showMistakes(s,a);
      },a.details);
    }
    for(const pos of new Set(a.errors.values())){
      if(a.hints.has(pos))continue;
      const token=a.q.tokens[pos];
      button("تجاهل · "+verseLabel(token.key)+" · "+token.text,()=>{
        for(const [id,i] of a.errors)if(i===pos){a.errors.delete(id);a.omissions.delete(id);}
        a.seen.add(pos);advance(a);showMistakes(s,a);
      },a.details);
    }
    const hints=s.results.reduce((n,r)=>n+r.hints,a.reveals);
    if(hints)a.details.append(element("small","التلميحات · "+arabic(hints)));
    if(!a.details.childElementCount)a.details.append(element("small","لا أخطاء مسجّلة"));
  }
  function saveMistakes(s){
    if(s.opts.temporary || !s.errorsDirty)return;
    s.previousErrors??=state.errors.slice(-ERROR_LIMIT);
    const errors=[];
    for(let i=s.results.length-1;i>=0 && errors.length<ERROR_LIMIT;i--){
      const flags=s.results[i].flags;
      for(let j=flags.length-1;j>=0 && errors.length<ERROR_LIMIT;j--){
        const f=flags[j];
        if(!f.dismissed)errors.push({key:f.token.key,word:f.token.word,date:f.date,kind:f.kind});
      }
    }
    if(commit({errors:s.previousErrors.concat(errors.reverse()).slice(-ERROR_LIMIT)}))s.errorsDirty=false;
  }
  function settle(s,a,intent){
    if(!visible(s) || a!==s.attempt)return;
    if(intent==="finish")return results();
    if((intent==="pause" || intent==="complete") && a.next<a.q.tokens.length){
      update(a);message("توقّف التسميع. يمكنك المتابعة من موضعك.");return;
    }
    const unknown=intent==="skip";
    const errors=new Set([...a.errors.values()].filter(i=>!a.hints.has(i))).size;
    const total=a.q.tokens.length-a.q.prompt,hints=a.reveals;
    const score=ExamEngine.score({total,errors,hints,unknown:unknown || !a.seen.size});
    const omitted=new Set([...a.omissions].map(id=>a.errors.get(id)));
    const flags=[...new Set(a.errors.values())].filter(i=>!a.hints.has(i)).map(i=>({
      token:a.q.tokens[i],dismissed:false,date:Date.now(),kind:omitted.has(i)?"omission":"other"
    }));
    if(flags.length)s.errorsDirty=true;
    s.results.push({q:a.q,score,unknown,errors,hints,total,flags});
    s.mistakes+=errors+hints;
    s.streak=score?s.streak+1:0;if(score)s.correct++;
    s.attempt=null;
    if(!unknown)host?.examCue?.(s.opts.sound,s.opts.vibration);
    const card=a.prompt.closest(".exam-card");
    card.dataset.result=unknown?"skip":score?"correct":"wrong";
    a.status.textContent=unknown?"تخطّيت السؤال":score?"إجابة صحيحة":"راجع هذا المقطع";
    for(const b of s.root.querySelectorAll("button"))b.disabled=true;
    s.transition=setTimeout(()=>{if(visible(s))question(true);},450);
  }
  function results(limit=24){
    const s=session;
    s.done=true;s.attempt=null;
    const root=heading("نتيجة الاختبار");
    if(!s.opts.temporary && s.pages.size){
      logVoice([...s.pages],[],true,s.elapsed||0);s.pages.clear();
    }
    saveMistakes(s);
    const done=s.results;
    if(!done.length)root.append(banner(s.group.name,"لم تكتمل إجابة. لم تُحتسب درجة."));
    else{
      const points=items=>{
        const mean=items.reduce((sum,r)=>sum+r.score,0)/items.length;
        return mean===100?10000:Math.min(9999,Math.round(mean*100));
      };
      const average=items=>percent(points(items)/100);
      const saved=!s.opts.temporary && s.group.id && state.review?.groups.find(g=>g.id===s.group.id);
      if(saved && saved.score100!==points(done)){
        const updated=state.review.groups.map(g=>g===saved?{...g,score100:points(done)}:g);
        commit({review:{...state.review,groups:updated}});
      }
      root.append(banner(s.group.name,"الإجابات الصحيحة "+arabic(s.correct)+" من "+arabic(done.length)+" · الأخطاء "+arabic(s.mistakes)),
        node("div","exam-score",average(done)));
      const meter=element("progress");
      meter.max=100;meter.value=points(done)/100;
      meter.className="exam-grade";
      meter.setAttribute("aria-label","درجة الاختبار من مئة");
      root.append(meter);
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
        for(const r of done.slice(n,n+limit)){
          const row=node("div","exam-row");
          const details=r.unknown?"تخطّيت السؤال":"الأخطاء "+arabic(r.errors)+" · التلميحات "+arabic(r.hints);
          const text=element("span",reference(r.q));text.append(element("br"),element("small",details));
          row.append(text,element("strong",percent(r.score)));section.append(row);
          for(const flag of r.flags){
            const toggle=button((flag.dismissed?"＋ استعادة الخطأ":"− تجاهل الخطأ")+" · "+flag.token.text,()=>{
              correct(s,r,flag);
              const y=panel.scrollTop;
              results(n);
              panel.scrollTop=y;
            },section,"exam-error-toggle");
            toggle.setAttribute("aria-pressed",String(flag.dismissed));
          }
        }
        n+=limit;limit=24;
        if(n<done.length)button("عرض المزيد",e=>{e.currentTarget.remove();more();},root);
      }
      more();
    }
    button("اختبار جديد",()=>start(s.group),dock(root,false),"primary");
  }
  window.exam={prepare,start,settings,options,toggleTemporary:()=>{if(!session)temporary=!temporary;return temporary;},temporary:()=>!!session?.opts.temporary,leave,listen,event,message,capturing:()=>!!capture};
})();
