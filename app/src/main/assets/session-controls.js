"use strict";

window.sessionControls=(()=>{
  const group=document.getElementById("sessionButtons");
  const mic=document.getElementById("mic");
  const pause=document.getElementById("pauseRecitation");
  const end=document.getElementById("endRecitation");
  pause.onclick=()=>{if(!pause.hidden)window.stopRecitation(true);};
  end.onclick=()=>{if(!end.hidden)window.stopRecitation(false);};
  function update(status,paused,testing,pausing=false){
    const stopping=status==="stopping";
    const active=(status==="active" || status==="capturing") && !testing;
    // A stop tap locks the controls synchronously. Android acknowledges it
    // later; leave the same spinner and accessibility focus untouched.
    if(stopping && !testing && mic.dataset.phase===status && mic.disabled &&
        group.querySelector('button[aria-busy="true"]'))return;
    const focused=group.contains(document.activeElement);
    group.setAttribute("aria-busy",String(stopping || status==="loading"));
    mic.dataset.phase=status;
    // Keep the visible controls in their existing slots until native idle.
    // A second stopping acknowledgement must not move the ring to the mic.
    const waiting=stopping && !testing;
    const busy=waiting && mic.hidden ? (pausing && !pause.hidden ? pause : end) :
      (waiting || status==="loading") && !testing ? mic : null;
    for(const button of [mic,pause,end]){
      if(button===busy)button.setAttribute("aria-busy","true");
      else button.removeAttribute("aria-busy");
    }
    pause.disabled=waiting;
    end.disabled=waiting || status==="loading";
    if(waiting){
      mic.disabled=true;
      busy.setAttribute("aria-label",pausing?"جارٍ الإيقاف المؤقت":"جارٍ الإيقاف");
      return;
    }
    pause.setAttribute("aria-label","إيقاف مؤقت");
    end.setAttribute("aria-label","إنهاء التسميع");
    mic.classList.toggle("running",active);
    mic.disabled=stopping || testing;
    if(active)mic.setAttribute("aria-label","أوقف التسميع");
    if(stopping)mic.setAttribute("aria-label","جارٍ الإيقاف");
    else if(status==="loading")mic.setAttribute("aria-label","إلغاء بدء التسميع");
    mic.hidden=active;
    mic.classList.toggle("resume",status==="idle" && paused);
    if(status==="idle")mic.setAttribute("aria-label",paused?"استئناف التسميع":"ابدأ التسميع");
    pause.hidden=!active || status==="capturing" || state.stopMode==="end";
    end.hidden=!active && !(paused && (status==="idle" || status==="loading") && !testing);
    group.parentElement.classList.toggle("two-actions",!end.hidden && (!pause.hidden || !mic.hidden));
    if(focused && !group.contains(document.activeElement)){
      (active ? (pause.hidden?end:pause) : mic).focus({preventScroll:true});
    }
  }
  function toggle(id,label,change){
    const item=element("label",label);
    item.className="feedback-option";
    const input=element("input");
    input.type="checkbox";input.id=id;input.checked=state[id];
    input.onchange=()=>{
      if(!commit({[id]:input.checked})){input.checked=state[id];return;}
      change();
    };
    item.append(input);body.append(item);
  }
  function settings(){
    body.append(element("h3","التحكم بالتسميع"));
    const cues=element("div");
    cues.id="sessionCue";cues.className="mode-switch";
    cues.setAttribute("role","group");
    cues.setAttribute("aria-label","تنبيه بدء التسميع وإيقافه");
    body.append(element("p","تنبيه البدء والاستئناف والإيقاف"),cues);
    const drawCue=()=>{for(const btn of cues.children)btn.setAttribute("aria-pressed",btn.dataset.cue===state.sessionCue);};
    for(const [value,label] of [["vibrate","اهتزاز خفيف"],["sound","صوت خفيف"]]){
      const btn=button(label,()=>{if(state.sessionCue!==value && commit({sessionCue:value}))drawCue();},cues);
      btn.dataset.cue=value;
    }
    drawCue();
    toggle("replayMask","إخفاء الآية عند التكرار",()=>{clearReplayView();paint();});
    body.append(element("p","هذا الخيار لإعادة إخفاء بقية الآية أثناء تكرارها."));
    const option=element("label","إظهار زر الإيقاف المؤقت");
    option.className="feedback-option";
    const showPause=element("input");
    showPause.type="checkbox";showPause.id="showPause";
    showPause.checked=state.stopMode!=="end";
    showPause.onchange=()=>{
      if(!commit({stopMode:showPause.checked?"both":"end"}))showPause.checked=state.stopMode!=="end";
      if(listener==="active")update(listener,false,false);
    };
    option.append(showPause);
    body.append(option,element("p","يبقى زر الإنهاء متاحًا دائمًا لبدء جلسة جديدة من أي موضع."));
    const auto=element("label","إيقاف مؤقت عند الصمت");
    auto.className="feedback-option";
    const enabled=element("input");
    enabled.type="checkbox";enabled.id="silenceEnabled";
    enabled.setAttribute("aria-controls","silenceDelay");
    auto.append(enabled);
    const delay=element("div");
    delay.id="silenceDelay";
    const text=element("label");
    const slider=element("input");
    slider.id="silenceSeconds";slider.type="range";slider.min="10";slider.max="300";slider.step="1";
    text.htmlFor=slider.id;
    delay.append(text,slider);
    const unlimited=element("p","بلا حد زمني للصمت. يتوقف التسميع مؤقتًا عند انطفاء الشاشة.");
    body.append(auto,delay,unlimited);
    function preview(){
      const duration=Number(slider.value);
      const seconds=duration===300?"٥ دقائق":arabic(duration)+" ثانية";
      text.textContent="مدة الصمت · "+seconds;
      slider.setAttribute("aria-valuetext",seconds);
    }
    function sync(){
      enabled.checked=!!state.silenceSeconds;
      delay.hidden=!enabled.checked;
      unlimited.hidden=enabled.checked;
      slider.value=String(state.silenceSeconds || 30);
      preview();
    }
    enabled.onchange=()=>{
      commit({silenceSeconds:enabled.checked?Number(slider.value):0});
      sync();
    };
    slider.oninput=preview;
    slider.onchange=()=>{
      if(enabled.checked && !commit({silenceSeconds:Number(slider.value)}))sync();
    };
    sync();
    if(listener!=="idle")body.append(element("p","تسري مدة الصمت ونوع التنبيه عند تشغيل الميكروفون مجددًا."));
  }
  function screenSettings(){
    body.append(element("h3","إضاءة الشاشة"));
    toggle("awake","إبقاء الشاشة مضاءة أثناء التصفح",syncLight);
    body.append(element("p","أثناء التسميع تبقى الشاشة مضاءة تلقائيًا مع القراءة وتكرار الكلمات، وتعود لمهلة الهاتف عند الخمول."));
  }
  return {update,settings,screenSettings};
})();
