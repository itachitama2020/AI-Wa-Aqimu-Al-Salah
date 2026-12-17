"use strict";

window.sessionControls=(()=>{
  const group=document.getElementById("sessionButtons");
  const mic=document.getElementById("mic");
  const pause=document.getElementById("pauseRecitation");
  const end=document.getElementById("endRecitation");
  pause.onclick=()=>window.stopRecitation(true);
  end.onclick=()=>window.stopRecitation(false);
  function update(status,paused,testing){
    const active=status==="active" && !testing;
    const focused=group.contains(document.activeElement);
    mic.hidden=active;
    mic.classList.toggle("resume",status==="idle" && paused);
    if(status==="idle")mic.setAttribute("aria-label",paused?"استئناف التسميع":"ابدأ التسميع");
    pause.hidden=!active || state.stopMode==="end";
    end.hidden=!active && !(paused && status==="idle" && !testing);
    group.parentElement.classList.toggle("two-actions",!end.hidden && (!pause.hidden || !mic.hidden));
    if(focused && !group.contains(document.activeElement)){
      (active ? (pause.hidden?end:pause) : mic).focus({preventScroll:true});
    }
  }
  function settings(){
    body.append(element("h3","التحكم بالتسميع"));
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
    if(listener!=="idle")body.append(element("p","تُطبّق مدة الصمت عند تشغيل الميكروفون مجددًا."));
  }
  return {update,settings};
})();
