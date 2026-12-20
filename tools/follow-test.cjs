"use strict";
// Exercise the actual reader and page cache with deterministic recognition packets.
module.exports=async page=>{
 await page.evaluate(async()=>{
  const check=(ok,why)=>{if(!ok)throw Error(why+" @"+state.page+" "+state.lastWord)};
  const at=async n=>{
   for(let i=0;i<200;i++){
    if(!reader.hasAttribute("aria-busy") && !reader.querySelector(".page-neighbor") && +reader.querySelector("svg")?.dataset.page===n)return;
    await new Promise(r=>setTimeout(r,15));
   }
   throw Error("didn't render "+n+" actual "+displayPage());
  };
  let timeMs=0,voiceMs=0;
  const speak=(key,n,from,voiced=800)=>{const [surah,ayah]=key.split(":").map(Number);
    const word={surah,ayah,word:n};
    const span=from===undefined?undefined:{start:{surah,ayah,word:from},end:word};
    engineEvent(JSON.stringify({type:"position",state:"locked",timeMs:timeMs+=Math.max(800,voiced),voiceMs:voiceMs+=voiced,observed:[{word,span,per:0}]}));
  };
  const color=t=>reader.querySelector('[data-token="'+t+'"]')?.dataset.feedback;
  for(const edition of ["color","mono","print","classic","classic-color"]){
   state.edition=edition;state.hide=true;state.replayMask=false;
   jump(48);await at(48);
   const mark=reader.querySelector(".medallion,.ayah-mark");
   check(mark && getComputedStyle(mark).visibility==="visible","default visible marks "+edition);
   const bounds=mark.getBoundingClientRect();
   showRecitationSettings();get("hideVerseMarks").click();closeScreen();
   check(getComputedStyle(mark).visibility==="hidden" && normalize(state).hideVerseMarks,"masked marks "+edition);
   get("hide").click();
   check(getComputedStyle(mark).visibility==="visible" && bounds.width===mark.getBoundingClientRect().width,"restore unchanged marks "+edition);
   get("hide").click();
   showRecitationSettings();get("hideVerseMarks").click();closeScreen();
   check(getComputedStyle(mark).visibility==="visible","independent marks setting "+edition);
   get("mic").click();
   const last=wordCount("2:282");
   speak("2:282",last-1);speak("2:282",last);
   check(state.page===48 && color("2:282:"+last)==="here","last word remains gold");
   if(edition==="color"){
     await new Promise(r=>setTimeout(r,250));
     check(state.page===48,"page turned too early");
     speak("2:282",last-1);
     await new Promise(r=>setTimeout(r,950));
     check(state.page===48 && color("2:282:"+(last-1))==="echo","replay should cancel turn");
     speak("2:282",last);
   }
   await at(49);
   check(state.page===49 && state.selection==="2:283" && !visited.has(49),"turn without credit");
   check(!reader.querySelector("[data-token]:not(.word-hidden)"),"no early reveal");
   get("pauseRecitation").click();
   get("hint").click();
   check(state.lastWord==="2:282:"+last && state.shownThrough==="2:283:1" &&
      reader.querySelectorAll("[data-token]:not(.word-hidden)").length===1 &&
      !practiceWords.correct.has("2:283:1"),"paused hint at automatic page turn");
   get("mic").click();await at(49);
   jump(170);await at(170);check(state.lastWord==="2:282:"+last,"browse lost anchor");
   get("pauseRecitation").click();get("mic").click();await at(49);
   check(state.page===49,"resume at page break");
   for(let n=1;n<=6;n++)speak("2:283",n);
   speak("2:283",2);
   check(color("2:283:6")==="here" && color("2:283:2")==="echo" && color("2:283:3")==="right","two cursors");
   state.replayMask=true;speak("2:283",3);
   check(color("2:283:6")==="here" && !reader.querySelector(".reciting.word-hidden") && reader.querySelector('[data-token="2:283:4"].word-hidden'),"gold retained when masked");
   const gold=reader.querySelector('[data-token="2:283:6"]');
   const covered=()=>gold.querySelector(".gold-mask");
   check(covered() && getComputedStyle(covered()).opacity==="1" && covered().getBBox().width>0 &&
     [...gold.querySelectorAll("path")].every(p=>getComputedStyle(p).visibility==="hidden"),"opaque gold mask");
   get("hide").click();
   check(!covered() && getComputedStyle(gold.querySelector("path")).visibility==="visible","restore gold letters");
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
   // Missing one observation per gap is recoverable as often as needed.
   // The skipped words are disclosed, never credited as directly heard.
   const marker=n=>"2:283:"+n;
   const anchored=n=>state.lastWord===marker(n) && current.word===n &&
     color(marker(n))==="here" && practiceWords.next===marker(n+1) &&
     reader.querySelector('[data-token="'+marker(n+1)+'"].word-hidden');
   speak("2:283",9);speak("2:283",10);
   speak("2:283",9);
   check(reader.querySelector(".gold-mask"),"mask before explicit hint");
   hint();
   check(!reader.querySelector(".gold-mask") && state.lastWord===marker(10) &&
     practiceWords.next===marker(11) && reader.querySelector('[data-token="2:283:11"].word-hidden'),"hint reveals only covered word");
   speak("2:283",6);
   check(reader.querySelector(".gold-mask"),"mask restored on another replay");
   speak("2:282",last-1);
   check(!practiceWords.echo && state.lastWord===marker(10) && state.page===49,"do not cross two rows");
   // Repetition and a long silent pause cannot justify two missing words.
   speak("2:283",10,undefined,3000);
   timeMs+=10000;
   for(const n of [13,14,15]){
    speak("2:283",n,undefined,0);
    check(anchored(10) && !practiceWords.correct.has(marker(n)),"silence cannot fund two omissions");
   }
   // One isolated omission needs only a locked successor, even without voice data.
   for(const n of [12,14]){
    speak("2:283",n,undefined,n===12?0:1600);
    check(anchored(n) && practiceWords.correct.has(marker(n)) && !practiceWords.correct.has(marker(n-1)) &&
      reader.querySelector('[data-token="'+marker(n-1)+'"]:not(.word-hidden)'),"isolated gap "+n);
   }
   for(const n of [19,19]){
    speak("2:283",n);
    check(anchored(14) && !practiceWords.correct.has(marker(n)) &&
      reader.querySelector('[data-token="'+marker(n)+'"].word-hidden'),"isolated distant lock");
   }
   for(const n of [20,21,22])speak("2:283",n);
   check(anchored(14) && !practiceWords.correct.has(marker(19)),"four missing words forbidden even with context");
   for(const n of [18,19]){
    speak("2:283",n,undefined,n===18?2400:800);
    check(anchored(n===18?14:19),"three omissions need two adjacent locks");
   }
   speak("2:283",20);
   check(anchored(20) && color(marker(18))==="right" && color(marker(19))==="right","normal follow after three voiced gaps");
   for(let n=15;n<=17;n++)check(!practiceWords.correct.has(marker(n)) && !color(marker(n)) &&
      reader.querySelector('[data-token="'+marker(n)+'"]:not(.word-hidden)'),"reveal without credit "+n);
   for(const n of [22,24]){
    speak("2:283",n,undefined,1600);
    check(anchored(n) && !practiceWords.correct.has(marker(n-1)),"isolated gap recovery "+n);
   }
   const relock=n=>{
     const word={surah:2,ayah:283,word:n};
     engineEvent(JSON.stringify({type:"position",state:"locked",timeMs:timeMs+=1600,voiceMs:voiceMs+=1600,
       observed:[{word,per:0}],relocated:{from:{...word,word:6},to:word}}));
   };
   engineEvent(JSON.stringify({type:"position",state:"lost"}));
   relock(25);check(anchored(25),"relock at next hidden word");
   relock(27);check(anchored(27) && !practiceWords.correct.has(marker(26)),"fast relock after one omission");
   get("hint").click();
   check(state.shownThrough===marker(28) && state.lastWord===marker(27),"keep gold after hint");
   get("pauseRecitation").click();get("mic").click();await at(49);
   relock(31);check(state.lastWord===marker(27),"two consecutive hidden words skipped");
   relock(30);check(anchored(30) && !practiceWords.correct.has(marker(28)) &&
      !practiceWords.correct.has(marker(29)),"relock after pause and hint");
   get("endRecitation").click();
   // A replay and a sequence of weak but contiguous observations are
   // context only until the recognizer locks onto two good successors.
   state.hide=true;state.replayMask=false;
   jump(49);await at(49);get("mic").click();await at(49);
   for(let n=1;n<=10;n++)speak("2:283",n,undefined,400);
   check(anchored(10),"gold before weak rolling context");
   for(let n=8;n<=10;n++)speak("2:283",n,undefined,400);
   const start={surah:2,ayah:283,word:8};
   for(let n=11;n<=16;n++){
     const word={...start,word:n};
     engineEvent(JSON.stringify({type:"position",state:"locked",timeMs:timeMs+=400,voiceMs:voiceMs+=400,
       expected:word,observed:[{word,span:{start,end:word},per:n<15 ? .17 : .08,confidence:.75}]}));
     if(n<16)check(anchored(10),"unconfirmed context moved gold at "+n);
   }
   check(anchored(16),"rolling context failed to unlock after replay");
   for(let n=11;n<=14;n++)check(!practiceWords.correct.has(marker(n)) && !practiceWords.evidence.has(marker(n)) && !color(marker(n)),"weak lock credited "+n);
   get("endRecitation").click();
   // A replay must not be mistaken for the beginning of the next verse.
   state.hide=true;state.replayMask=true;
   jump(2);await at(2);get("mic").click();await at(2);
   const ending=wordCount("2:2"),end="2:2:"+ending;
   const prior={surah:2,ayah:2,word:ending-1},opening={surah:2,ayah:3,word:1};
   const unseen=t=>reader.querySelector('[data-token="'+t+'"].word-hidden');
   speak("2:2",ending);speak("2:2",ending-1);
   get("hint").click();
   check(state.lastWord===end && !reader.querySelector(".gold-mask") && unseen("2:3:1"),"unmask repeated ending");
   get("hint").click();
   check(!unseen("2:3:1") && state.lastWord===end && !practiceWords.correct.has("2:3:1"),"hint across verse");
   speak("2:3",1);speak("2:2",ending-1);
   get("hint").click();
   check(reader.querySelector(".gold-mask") && !unseen(end),"replay prior verse before gold");
   get("hint").click();
   check(!reader.querySelector(".gold-mask") && unseen("2:3:2"),"unmask gold in following verse");
   get("hint").click();get("hint").click();
   check(!unseen("2:3:2") && !unseen("2:3:3") && unseen("2:3:4") &&
      state.lastWord==="2:3:1" && !practiceWords.correct.has("2:3:2"),"successive hints after prior verse");
   get("endRecitation").click();get("mic").click();
   speak("2:2",ending);speak("2:2",ending-1);
   const lockedOpening={type:"position",state:"locked",observed:[{word:opening,per:.12,
      confidence:.68,span:{start:prior,end:opening}}]};
   engineEvent(JSON.stringify({type:"position",state:"locked",timeMs,observed:[{word:opening,per:0}]}));
   check(state.lastWord===end && unseen("2:3:1"),"old audio disclosed the next verse");
   engineEvent(JSON.stringify({...lockedOpening,timeMs:++timeMs}));
   check(state.lastWord===end && unseen("2:3:1"),"weak replay window disclosed an unheard opening");
   speak("2:2",ending);
   timeMs+=3000;
   engineEvent(JSON.stringify({type:"position",state:"ambiguous",timeMs,
     observed:[{word:prior,per:0},{word:opening,per:0}]}));
   check(state.lastWord===end && unseen("2:3:1"),"ambiguous repetition after silence disclosed opening");
   speak("2:3",1);
   check(state.lastWord==="2:3:1" && !unseen("2:3:1"),"direct continuation after repetition");
   get("endRecitation").click();
   get("mic").click();
   speak("2:2",ending);speak("2:2",ending);
   engineEvent(JSON.stringify({...lockedOpening,timeMs:++timeMs}));
   check(state.lastWord===end && unseen("2:3:1"),"repeating gold disclosed next opening");
   speak("2:3",2);
   check(state.lastWord==="2:3:2" && !practiceWords.correct.has("2:3:1"),"skip one after replay without false credit");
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
   speak("2:3",5);speak("2:3",6);
   check(color("2:2:7")==="here" && !reader.querySelector(".word-hidden"),"visible blocks distant locks");
   for(let n=8;n<=wordCount("2:2");n++)speak("2:2",n);
   speak("2:3",1);
   speak("2:3",4,undefined,1800);
   check(color("2:3:1")==="here","two missing need another lock");
   speak("2:3",5);
   check(color("2:3:5")==="here" && color("2:3:4")==="right" && !color("2:3:3") &&
     !reader.querySelector(".word-hidden"),"visible recovery without false credit");
   for(let n=6;n<=wordCount("2:3");n++)speak("2:3",n);
   for(const key of ["2:4","2:5"]){
    for(let n=1;n<=wordCount(key);n++)speak(key,n);
   }
   await at(3);
   check(!reader.querySelector(".word-hidden") && state.page===3,"unmasked auto turn");
   get("endRecitation").click();
  }
  // Al-Ikhlas 2 is only two words, but may never be skipped as a whole.
  jump(604);await at(604);get("mic").click();
  speak("112:1",wordCount("112:1"));
  for(const n of [1,2,3])speak("112:3",n,undefined,2400);
  check(state.lastWord==="112:1:"+wordCount("112:1") && !practiceWords.correct.has("112:3:1"),"whole verse cannot be skipped");
  get("endRecitation").click();
  for(const n of [1,49,603,604]){
   jump(n);await at(n);get("mic").click();
   const key=pageMap()[n].at(-1);speak(key,wordCount(key));
   const wanted=Math.min(604,n+1);
   check(state.page===n,"chapter end visible");
   await at(wanted);check(state.page===wanted,"chapter end or final page");
   if(n<604){speak(pageMap()[wanted][0],1);check(current.word===1 && keyFrom(current)===pageMap()[wanted][0],"chapter opening");}
   get("endRecitation").click();
  }
 });
 console.log("Page following, resume, cache and dual cursors passed");
};
