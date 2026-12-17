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
    end.hidden=!active || state.stopMode==="pause";
    group.parentElement.classList.toggle("two-actions",!pause.hidden && !end.hidden);
    if(focused && !group.contains(document.activeElement)){
      (active ? (pause.hidden?end:pause) : mic).focus({preventScroll:true});
    }
  }
  function settings(){
    body.append(element("h3","التحكم بالتسميع"));
    const modes=element("div");
    modes.id="stopMode";modes.className="mode-switch";
    modes.setAttribute("role","group");
    modes.setAttribute("aria-label","أزرار الإيقاف أثناء التسميع");
    const keys=["pause","both","end"];
    function draw(){
      const index=keys.indexOf(state.stopMode || "both");
      for(let i=0;i<3;i++)modes.children[i].setAttribute("aria-pressed",i===index);
    }
    function select(i){
      const stopMode=keys[i];
      if(!stopMode || state.stopMode===stopMode || !commit({stopMode}))return;
      draw();
      if(listener==="active")update(listener,false,false);
    }
    ["مؤقت فقط","كلاهما","نهائي فقط"].forEach((text,i)=>button(text,()=>select(i),modes));
    let start=null,drag=false;
    modes.onpointerdown=e=>{
      if(!e.isPrimary)return;
      drag=false;start=e.clientX;
      e.target.setPointerCapture(e.pointerId);
    };
    modes.onpointercancel=()=>{start=null;};
    modes.onpointerup=e=>{
      if(!e.isPrimary || start===null)return;
      const dx=e.clientX-start;
      start=null;
      if(Math.abs(dx)<24)return;
      drag=true;
      const index=keys.indexOf(state.stopMode || "both");
      select(index-Math.sign(dx));
    };
    modes.addEventListener("click",e=>{
      if(drag && e.detail){drag=false;e.stopPropagation();}
    },true);
    draw();
    body.append(modes,element("p","التوقف المؤقت يحفظ موضعك للاستئناف. إنهاء التسميع يتيح البدء من أي موضع."));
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
    slider.id="silenceSeconds";slider.type="range";slider.min="10";slider.max="60";slider.step="1";
    text.htmlFor=slider.id;
    delay.append(text,slider);
    body.append(auto,delay);
    function preview(){
      const seconds=arabic(slider.value)+" ثانية";
      text.textContent="مدة الصمت · "+seconds;
      slider.setAttribute("aria-valuetext",seconds);
    }
    function sync(){
      enabled.checked=!!state.silenceSeconds;
      delay.hidden=!enabled.checked;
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
