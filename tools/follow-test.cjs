"use strict";
// Exercise the actual reader and page cache with deterministic recognition packets.
module.exports=async page=>{
 await page.evaluate(async()=>{
  const check=(ok,why)=>{if(!ok)throw Error(why+" @"+state.page+" "+state.lastWord)};
  const at=async n=>{
   for(let i=0;i<200;i++){
    if(!reader.hasAttribute("aria-busy") && +reader.querySelector("svg")?.dataset.page===n)return;
    await new Promise(r=>setTimeout(r,15));
   }
   throw Error("didn't render "+n+" actual "+displayPage());
  };
  let timeMs=0;
  const speak=(key,n)=>{const [surah,ayah]=key.split(":").map(Number);
    engineEvent(JSON.stringify({type:"position",state:"locked",timeMs:++timeMs,observed:[{word:{surah,ayah,word:n},per:0}]}));
  };
  const color=t=>reader.querySelector('[data-token="'+t+'"]')?.dataset.feedback;
  for(const edition of ["color","mono","print"]){
   state.edition=edition;state.hide=true;state.replayMask=false;
   jump(48);await at(48);get("mic").click();
   const last=wordCount("2:282");
   speak("2:282",last-1);speak("2:282",last);
   check(state.page===49 && state.selection==="2:283" && !visited.has(49),"turn without credit");
   await at(49);
   check(!reader.querySelector("[data-token]:not(.word-hidden)"),"no early reveal");
   jump(170);await at(170);check(state.lastWord==="2:282:"+last,"browse lost anchor");
   get("pauseRecitation").click();get("mic").click();await at(49);
   check(state.page===49,"resume at page break");
   for(let n=1;n<=6;n++)speak("2:283",n);
   speak("2:283",2);
   check(color("2:283:6")==="here" && color("2:283:2")==="echo" && color("2:283:3")==="right","two cursors");
   state.replayMask=true;speak("2:283",3);
   check(color("2:283:6")==="here" && !reader.querySelector(".reciting.word-hidden") && reader.querySelector('[data-token="2:283:4"].word-hidden'),"gold retained when masked");
   get("hide").click();
   check(!reader.querySelector(".word-hidden") && color("2:283:3")==="echo","unmasked replay");
   get("hide").click();speak("2:283",7);
   check(!reader.querySelector(".repeating") && color("2:283:7")==="here","resume");
   for(const n of [48,44,1,48]){
    jump(n);await at(n);state.zoomed=!state.zoomed;fitPage(reader.querySelector("svg"));paint();
    check(!reader.querySelector(".word-hidden") && state.lastWord==="2:283:7","prior page visible");
   }
   speak("2:283",8);await at(49);
   check(state.page===49 && color("2:283:8")==="here","follow after swipe");
   jump(312);speak("2:283",8);await at(49);
   check(state.page===49 && state.lastWord==="2:283:8","return on repeated anchor");
   get("endRecitation").click();
   state.hide=false;state.replayMask=false;
   jump(2);await at(2);get("mic").click();await at(2);
   const original=sessionId,passage=activePassage,stream=window.args;
   speak("2:1",1);
   for(let i=1;i<=6;i++){
    speak("2:2",i);
    const marker="2:2:"+i,read=practiceWords.correct.size;
    check(color(marker)==="here" && color("2:1:1")==="right","visible start and advance");
    for(let t=0;t<4;t++){
     get("hide").click();
     check(state.hide===(t%2===0) && !!reader.querySelector(".word-hidden")===state.hide,"eye controls visibility");
     check(color(marker)==="here" && state.lastWord===marker && practiceWords.correct.size===read,"eye retained words");
     check(sessionId===original && passage===activePassage && stream===window.args && listener==="active","eye restarted recorder");
    }
   }
   speak("2:2",1);get("hide").click();get("hide").click();
   check(color("2:2:1")==="echo" && color("2:2:6")==="here","eye retained echo");
   speak("2:2",7);check(color("2:2:7")==="here","continue after toggle");
   speak("2:5",wordCount("2:5"));await at(3);
   check(!reader.querySelector(".word-hidden") && state.page===3,"unmasked auto turn");
   get("endRecitation").click();
  }
  for(const n of [1,49,603,604]){
   jump(n);await at(n);get("mic").click();
   const key=pageMap()[n].at(-1);speak(key,wordCount(key));
   const wanted=Math.min(604,n+1);
   check(state.page===wanted,"chapter end or final page");await at(wanted);
   if(n<604){speak(pageMap()[wanted][0],1);check(current.word===1 && keyFrom(current)===pageMap()[wanted][0],"chapter opening");}
   get("endRecitation").click();
  }
 });
 console.log("Page following, resume, cache and dual cursors passed");
};
