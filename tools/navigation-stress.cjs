"use strict";
// Run with node tools/reader-smoke.cjs --navigation-only. Measure script + forced
// layout per transition, and frame intervals separately. No network or native I/O.
module.exports=async page=>{
  await page.setViewportSize({width:384,height:810});
  await page.evaluate(async()=>{
    await document.fonts.ready;
    state.page=50;
    await render();
    if(!reader.querySelector("[data-token]"))throw Error("missing page");
  });
  for(const large of [false,true]){
    const results=await page.evaluate(async large=>{
      if(large){
        state.marks=allKeys.slice();
        state.notes=Object.fromEntries(allKeys.map(k=>[k,"مثال"]));
        state.lists={مجموعة:allKeys};
      }
      const samples={}, frames=[], totals=[];
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
      const click=id=>()=>get(id).click();
      let last=await frame();
      function run(name,action,title){
        const start=performance.now();
        action();
        const height=(panel.hidden?reader:body).offsetHeight;
        const end=performance.now();
        if(!height || (title?panel.hidden||get("panelTitle").textContent!==title:!panel.hidden))
          throw Error(name+" wrong destination "+get("panelTitle").textContent);
        if(title && !panel.contains(document.activeElement))throw Error(name+" lost focus");
        if(!title && (body.children.length||reader.firstElementChild?.dataset.page!=="50"))
          throw Error(name+" stale reader");
        (samples[name]??=[]).push(end-start);
      }
      const main="القائمة الرئيسية", marks="العلامات المحفوظة", settings="الإعدادات", index="فهرس المصحف";
      const back=click("backPanel"),close=click("closePanel");
      const routes=[
        ["menu",click("index"),main],["close",close],
        ["menu",click("index"),main],["plans",()=>body.querySelectorAll(".menu-links button")[0].click(),"الخطط والختمات"],
        ["backMenu",closeOpenPanel,main],["history",()=>body.querySelectorAll(".menu-links button")[1].click(),"سجل القراءة"],
        ["backMenu",back,main],["close",close],["settings",click("settings"),settings],
        ["share",()=>[...body.querySelectorAll("nav button")].find(b=>b.textContent==="مشاركة التطبيق").click(),"مشاركة التطبيق"],
        ["backSettings",back,settings],["close",closeOpenPanel],["marks",click("savedVerses"),marks],
        ["close",close],["index",click("locationPicker"),index],
        ["pages",()=>body.querySelectorAll("[role=tab]")[3].click(),index],
        ["hizb",()=>body.querySelectorAll("[role=tab]")[2].click(),index],
        ["juz",()=>body.querySelectorAll("[role=tab]")[1].click(),index],["close",close]
      ];
      for(let i=0;i<30;i++){
        for(const route of routes){
          run(...route);
          const next=await frame();
          if(i>0)frames.push(next-last);
          last=next;
        }
      }
      const stats=values=>{
        values.sort((a,b)=>a-b);
        const [median,p95,p99,max]=[0.5,0.95,0.99,1].map(f=>+values[Math.ceil(f*values.length)-1].toFixed(2));
        const mean=+(values.reduce((sum,x)=>sum+x,0)/values.length).toFixed(2);
        return {mean,median,p95,p99,max};
      };
      for(const [name,values] of Object.entries(samples)){
        totals.push(...values);samples[name]=stats(values);
      }
      return {large,n:totals.length,ms:stats(totals),frames:stats(frames),over33:frames.filter(n=>n>33.4).length,samples};
    },large);
    console.log(JSON.stringify(results));
  }
  // The page must stay in view after lazy rows near it acquire their real height.
  for(const [width,height] of [[320,700],[700,320],[1440,900]]){
    await page.setViewportSize({width,height});
    await page.evaluate(async()=>{
      document.documentElement.style.fontSize="22px";
      for(const n of [1,19,20,21,22,99,100,234,500,603,604]){
        state.page=n;showPage();
        for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
        const item=body.querySelector(".picker [aria-current=true]");
        const rect=item.getBoundingClientRect(),list=item.closest(".picker").getBoundingClientRect();
        if(rect.bottom<=list.top||rect.top>=list.bottom||!readerUnavailable())throw Error("page not visible "+n+" at "+innerWidth);
      }
    });
  }
  console.log("33 large-text picker cases passed");
};
