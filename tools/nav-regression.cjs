"use strict";
const assert=require("node:assert/strict");

module.exports=async function navigationRegression(page){
  // Chromium can re-hit-test a trusted touch on release after layout shifts.
  // Simulate the banner appearing or timing out between down and up.
  const touch=await page.context().newCDPSession(page);
  const settings=".settings-services button";
  try{
    for(const remove of [false,true]){
      const [x,y]=await page.evaluate(remove=>{
        showSettings();
        const [backup,update]=body.querySelectorAll(".settings-services button");
        const other=remove?body.querySelectorAll(".speech-experiments label")[1]:backup;
        const center=el=>{const r=el.getBoundingClientRect();return r.y+r.height/2;};
        const banner=get("panelStatus");
        banner.style.height=Math.abs(center(other)-center(update))+"px";
        if(!remove)banner.hidden=true;
        const rect=update.getBoundingClientRect();
        return [rect.x+rect.width/2,center(update)];
      },remove);
      await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
      const shifted=await page.evaluate(({x,y,remove})=>{
        get("panelStatus").hidden=remove;
        return document.elementFromPoint(x,y).closest(remove?".speech-experiments label":".settings-services button")?.textContent;
      },{x,y,remove});
      await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      assert.equal(shifted,remove?"تلوين أخطاء القراءة":"النسخ الاحتياطي والاستعادة");
      assert.deepEqual(await page.evaluate(()=>{
        const banner=get("panelStatus");
        banner.hidden=false;banner.style.removeProperty("height");
        return [get("panelTitle").textContent,state.colorReading];
      }),["الإعدادات",false],"retargeted tap changed screen or recitation options");
    }
    await page.evaluate(()=>{
      window.regWatches=[];
      Host.watchSharing=on=>regWatches.push("share:"+on);
      Host.watchUpdates=on=>regWatches.push("update:"+on);
      Host.downloadState=()=>"{}";
      Host.options=()=>"{}";
    });
    const option=page.locator(".speech-experiments label").nth(1);
    await option.tap({position:{x:120,y:20}});
    assert.equal(await page.evaluate(()=>state.colorReading),true,"intentional label tap");
    await option.locator("input").tap();
    assert.equal(await page.evaluate(()=>state.colorReading),false,"intentional checkbox tap");
    await page.locator(settings).nth(1).locator("svg").tap();
    assert.equal(await page.textContent("#panelTitle"),"تحديثات التطبيق");
    await page.locator("#backPanel").tap();
    await page.locator(settings).nth(2).press("Enter");
    await page.locator("#closePanel").tap();
    assert.deepEqual(await page.evaluate(()=>regWatches),["update:true","update:false","share:true","share:false"]);
    await page.evaluate(()=>{
      const check=(condition,label)=>{if(!condition)throw Error(label);};
      showSettings();
      const update=body.querySelectorAll("nav button")[1];
      const send=(el,type)=>el.dispatchEvent(new PointerEvent(type,{
        bubbles:true,cancelable:true,pointerId:63,isPrimary:true,detail:1
      }));
      send(get("panelTitle"),"pointerdown");
      send(update,"click");
      check(update.isConnected,"a touch in whitespace must not activate a button");
      send(update,"pointerdown");
      send(update,"pointercancel");
      check(!pressedView?.control,"canceled touch retained a control");
      send(update,"click");
      check(update.isConnected,"canceled touch opened updates");
      send(update,"pointerdown");
      closeScreen();
      check(!pressedView?.control,"left screen retained a control");
      let failed=true;
      Host.options=()=>failed?'{"readFailed":true}':'{"backup":"auto","update":"notify"}';
      Host.downloadState=()=>'{"percent":37}';
      showUpdates();
      const retry=()=>{
        check(!body.querySelector(".mode-switch"),"unavailable options replaced by defaults");
        failed=false;
        [...body.querySelectorAll("button")].find(b=>b.textContent==="إعادة المحاولة").click();
      };
      const oldVisit=panelVisit;
      panelNotice(oldVisit,"اختبار");
      check(get("panelStatus").textContent==="اختبار","active update result");
      check(body.querySelector("progress").value===37,"download hidden by failed prefs");
      retry();
      check(body.querySelector("input").checked,"update options retry");
      panelNotice(oldVisit,"نتيجة قديمة");
      check(!get("panelStatus").textContent,"previous visit overwrote new update panel");
      const visits=[];
      Host.watchBackups=(on,id)=>visits.push([on,id]);
      showBackups();
      failed=true;
      window.backupChanged();
      retry();
      check(body.querySelector(".mode-switch button:last-child").getAttribute("aria-pressed")==="true","backup options retry");
      closeScreen();
      check(visits.map(v=>v[0]).join()==="true,false,true,false","backup lifetime");
      check(visits[0][1]!==visits[2][1],"backup revision");
    });
  }finally{await touch.detach();}
};
