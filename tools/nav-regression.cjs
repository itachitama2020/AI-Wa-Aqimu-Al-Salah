"use strict";
const assert=require("node:assert/strict");

module.exports=async function navigationRegression(page){
  const migrated=await page.evaluate(()=>{
    const part={kind:"chapter",first:"1:1",last:"1:7"};
    const list={name:"legacy",reciter:"husary",items:[{...part,reciter:"abasitm"},part]};
    const saved=normalize({reciter:"salama",playlists:[list],favoriteReciters:["salama","m152","unknown"]});
    const restored=saved.playlists[0];
    return [saved.reciter,saved.favoriteReciters,restored.reciter,playlistTracks(restored.items,restored.reciter).voices];
  });
  assert.deepEqual(migrated,["m152",["m152"],"m118",[[0,"m51"],[7,"m118"]]]);
  // Chromium can re-hit-test a trusted touch on release after layout shifts.
  // Simulate the banner appearing or timing out between down and up.
  const touch=await page.context().newCDPSession(page);
  const settings=".settings-services button";
  try{
    const point=await page.locator("#pageButton").boundingBox();
    await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[
      {x:point.x+point.width/2,y:point.y+point.height/2}
    ]});
    const search=page.locator('#verseSearchBar input[type="search"]');
    try{
      await search.waitFor({state:"visible",timeout:2500});
    }finally{
      await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    }
    assert(await search.evaluate(field=>document.activeElement===field),"long press should focus search");
    await search.fill("الحمد لله رب العالمين");
    await page.locator('.verse-results [data-verse="1:2"]').waitFor({timeout:3000});
    for(const [query,key] of [["الله لا إله إلا هو","2:255"],["ٱللَّـٰهُ نُورُ","24:35"],["إبراهيم ربه","2:124"],["بني إسرائيل","2:40"]]){
      await search.fill(query);
      assert(await page.locator('.verse-results [data-verse="'+key+'"]').count(),query);
    }
    await search.fill("الذين");
    assert.equal(await page.locator(".locationTabs").count(),0);
    const scopes=page.locator(".result-scope").first().locator("button");
    assert.equal(await scopes.count(),3);
    assert(await page.locator(".search-word .search-letters").count());
    await scopes.nth(0).tap();
    const picks=page.locator(".search-filters select");
    assert.equal(await picks.nth(1).inputValue(),"1");
    assert.deepEqual(await picks.first().locator("option").evaluateAll(opts=>opts.map(o=>o.value)),["0","1","2"]);
    await scopes.nth(1).tap();
    assert.equal(await picks.nth(2).inputValue(),"1");
    await scopes.nth(2).tap();
    assert.equal(await picks.first().inputValue(),"1");
    assert.equal(await page.locator(".verse-results .entry").count(),1);
    await picks.first().selectOption("2");
    assert(await page.locator(".verse-results .entry").evaluateAll(nodes=>nodes.length>0 && nodes.every(n=>n.dataset.verse.startsWith("2:"))));
    await search.fill("");
    assert.equal(await picks.nth(2).inputValue(),"0");
    await page.locator("#closePanel").tap();
    await page.locator("#locationPicker").tap();
    assert.equal(await page.locator(".locationTabs [aria-selected=true]").textContent(),"السور");
    await page.locator("#closePanel").tap();
    for(const remove of [false,true]){
      const [x,y]=await page.evaluate(remove=>{
        showSettings();
        const [tafsir,update,backup]=[...body.querySelectorAll(".settings-services button")].slice(3);
        const other=remove?backup:tafsir;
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
        return document.elementFromPoint(x,y).closest(".settings-services button")?.textContent;
      },{x,y,remove});
      await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      assert.equal(shifted,remove?"النسخ الاحتياطي والاستعادة":"التفسير ومعاني الكلمات");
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
    await page.locator(settings).nth(2).tap();
    const option=page.locator(".speech-experiments label").nth(1);
    await option.tap({position:{x:120,y:20}});
    assert.equal(await page.evaluate(()=>state.colorReading),true,"intentional label tap");
    await option.locator("input").tap();
    assert.equal(await page.evaluate(()=>state.colorReading),false,"intentional checkbox tap");
    await page.locator("#backPanel").tap();
    await page.locator(settings).nth(4).locator("svg").tap();
    assert.equal(await page.textContent("#panelTitle"),"تحديثات التطبيق");
    await page.locator("#backPanel").tap();
    await page.locator(settings).nth(6).press("Enter");
    assert.equal(await page.locator("#panelBody .mode-switch").count(),0,"stable sharing stays unchanged");
    await page.locator("#closePanel").tap();
    assert.deepEqual(await page.evaluate(()=>regWatches),["update:true","update:false","share:true","share:false"]);
    const official="https://github.com/itachitama2020/Warattil-Quran-AI/releases/latest/download/Warattil-Quran-AI.apk";
    await page.evaluate(url=>{
      Host.officialLink=()=>url;
      window.shareCalls=[];
      window.priorService=Host.service;
      Host.service=(...args)=>shareCalls.push(args);
      showSharing();
    },official);
    const shareButton=name=>page.getByRole("button",{name,exact:true}).tap();
    assert((await page.textContent("#panelBody")).includes(official));
    await shareButton("مشاركة رابط التنزيل");
    await shareButton("الإصدار الرسمي");
    await shareButton("مشاركة رابط التنزيل");
    await shareButton("إرسال ملف التطبيق APK");
    await shareButton("النسخة التجريبية (بيتا)");
    await shareButton("إرسال ملف التطبيق APK");
    await shareButton("تحميل النسخة الرسمية");
    assert.deepEqual(await page.evaluate(()=>shareCalls),[
      ["link",""],["link","official"],["apk","official"],["apk",""],["officialDownload",""]
    ]);
    await page.evaluate(()=>{
      closeScreen();delete Host.officialLink;Host.service=priorService;
    });
    assert.deepEqual(await page.evaluate(()=>regWatches.slice(4)),[
      "share:true","share:false","share:true","share:false","share:true","share:false"
    ]);
    await page.evaluate(()=>{
      const check=(condition,label)=>{if(!condition)throw Error(label);};
      showSettings();
      const update=body.querySelectorAll("nav button")[4];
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
      check(body.querySelector(".mode-switch button:first-child").getAttribute("aria-pressed")==="true","backup options retry");
      closeScreen();
      check(visits.map(v=>v[0]).join()==="true,false,true,false","backup lifetime");
      check(visits[0][1]!==visits[2][1],"backup revision");
    });
    // Test physical direction, not just the DOM order of an RTL grid.
    await page.evaluate(()=>{
      const prefs={backup:"manual",update:"notify"};
      Host.options=()=>JSON.stringify(prefs);
      Host.service=(key,mode)=>{prefs[key]=mode;};
      Host.downloadState=()=>"{}";
      showSettings();
    });
    for(const row of [5,4]){
      const open=()=>page.locator(settings).nth(row).tap();
      const back=()=>page.locator("#backPanel").tap();
      await open();
      const mode=page.locator(".mode-switch");
      const auto=mode.getByRole("button",{name:"تلقائي"});
      const manual=mode.getByRole("button",{name:"يدوي"});
      const a=await auto.boundingBox(),m=await manual.boundingBox();
      assert(a.x>m.x,"automatic must be on the right");
      const selected=async automatic=>{
        assert.equal(await auto.getAttribute("aria-pressed"),String(automatic));
        assert.equal(await manual.getAttribute("aria-pressed"),String(!automatic));
        if(row===4){
          const alert=page.locator(".feedback-option input");
          assert.equal(await alert.isVisible(),!automatic);
          if(!automatic)assert(await alert.isChecked(),"preserve manual notification");
        }
      };
      const swipe=async (from,to)=>{
        const send=(type,pos)=>touch.send("Input.dispatchTouchEvent",{type,touchPoints:pos?[pos]:[]});
        const x=from.x+from.width/2,y=from.y+from.height/2;
        await send("touchStart",{x,y});
        await send("touchMove",{x:x+(to.x-from.x)/2,y});
        await send("touchMove",{x:to.x+to.width/2,y});
        await send("touchEnd");
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      };
      await selected(false);
      await swipe(m,a);await selected(true);
      await swipe(a,m);await selected(false);
      await auto.tap();await back();await open();await selected(true);
      await manual.tap();await back();await open();
      assert.equal(await manual.getAttribute("aria-pressed"),"true");
      await back();
    }
    await page.locator("#closePanel").tap();
  }finally{await touch.detach();}
};
