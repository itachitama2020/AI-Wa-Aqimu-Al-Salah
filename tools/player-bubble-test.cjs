"use strict";
const assert=require("node:assert/strict");

module.exports=async reader=>{
 const page=await reader.context().browser().newPage({hasTouch:true,viewport:reader.viewportSize()});
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(()=>{
   window.commands=[];
   window.Host={
    initial:()=>"{}", save:()=>true,
    start:()=>commands.push("record"),
    verseAction(action,data){
     if(action==="sync")return;
     commands.push(action);
     if(action==="play"){
      const {id,key}=JSON.parse(data);
      window.playId=id;
      queueMicrotask(()=>window.verseReply(id,"playing",key));
     }
    }
   };
  });
  await page.goto(reader.url());
  const word=page.locator('#reader [data-token="1:2:1"]');
  await word.waitFor();
  // Editions can put the verse hit area above the glyph. Tap as a finger does.
  const tap=async()=>{
   const r=await word.boundingBox();
   await page.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
  };
  const verifyBar=async selector=>{
   const bar=page.locator("#verseLayer "+selector);
   await bar.waitFor();
   assert.equal(await page.locator(".audio-quick,.audio-bar").count(),1);
   assert(await page.locator("#mic").isVisible(),"the mic must remain visible");
   const rect=await bar.boundingBox(),footer=await page.locator("footer").boundingBox();
   assert(rect.y>=0 && rect.y+rect.height<=footer.y+.5,selector+" must sit wholly above the footer");
   assert(rect.x>=0 && rect.x+rect.width<=page.viewportSize().width,selector+" must fit the viewport");
   assert(await page.locator("#panel").isHidden(),"a page tap must not also open the verse panel");
  };
  const verifyHidden=async()=>{
   // Wait through the delayed single-tap handler to catch accidental reopens.
   await page.waitForTimeout(400);
   assert(await page.locator("#verseLayer").isHidden());
   assert(await page.locator("#panel").isHidden());
  };
  await tap();await verifyBar(".audio-quick");
  await tap();await verifyHidden();
  assert.deepEqual(await page.evaluate(()=>commands),[],"toggling the bubble must not start audio");

  const view=()=>page.locator("#reader>svg").getAttribute("viewBox");
  const original=await view();
  const box=await word.boundingBox();
  const center=[box.x+box.width/2,box.y+box.height/2];
  await page.touchscreen.tap(...center);
  await page.touchscreen.tap(...center);
  await verifyHidden();
  assert.notEqual(await view(),original,"double tap should zoom the page");
  const touch=await page.context().newCDPSession(page);
  const zoomed=await word.boundingBox();
  await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[
   {x:zoomed.x+zoomed.width/2,y:zoomed.y+zoomed.height/2}
  ]});
  try{await page.waitForSelector(".verse-wheel");}
  finally{await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});}
  await page.waitForTimeout(400);
  assert(await page.locator(".verse-wheel").isVisible(),"a long press should select the verse");
  assert.equal(await page.locator(".audio-quick,.audio-bar").count(),0);
  await page.locator(".verse-wheel .hub").tap();

  await tap();await verifyBar(".audio-quick");
  await page.locator(".audio-quick .audio-toggle").tap();
  await page.locator('.audio-scope [data-range="verse"]').tap();
  await tap();await verifyBar(".audio-bar");
  assert(await page.locator(".audio-bar .audio-stop").isVisible());
  await tap();await verifyHidden();
  assert.deepEqual(await page.evaluate(()=>commands),["play"],"toggling controls must not interrupt playback");
  await page.evaluate(()=>window.verseReply(window.playId,"loading","1:3"));
  assert.equal(await page.locator("#reader .selection-bands").count(),0);
  await page.evaluate(()=>window.verseReply(window.playId,"playing","1:3"));
  assert.equal(await page.evaluate(()=>state.selection),"1:3");
  await page.evaluate(()=>window.verseReply(window.playId,"ended",""));
  assert.equal(await page.locator("#reader .selection-bands").count(),0);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
};
