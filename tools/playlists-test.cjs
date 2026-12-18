"use strict";
const assert=require("node:assert/strict");

// Keep a separate bridge through a real reload, without replacing the smoke
// suite's Host or its current recording/navigation state.
module.exports=async reader=>{
 const page=await reader.context().browser().newPage({hasTouch:true,viewport:reader.viewportSize()});
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(()=>{
   window.plays=[];
   window.Host={
    initial:()=>sessionStorage.getItem("saved")||"{}",
    save:data=>{sessionStorage.setItem("saved",data);return true;},
    verseAction:(action,data)=>{if(action==="play")plays.push(JSON.parse(data));}
   };
  });
  const tap=selector=>page.locator(selector).tap();
  const lists=()=>page.evaluate(()=>state.playlists);
  const choose=async(kind,number)=>{
   await tap('.pl-kinds [data-kind="'+kind+'"]');
   await tap('.pl-grid [data-number="'+number+'"]');
   await tap(".pl-done");
  };
  await page.goto(reader.url());
  await page.waitForSelector("[data-token]",{state:"attached"});
  const mic=await page.locator("#mic").boundingBox();
  await page.mouse.move(mic.x+mic.width/2,mic.y+mic.height/2);
  await page.mouse.down();
  try{
   const bar=await page.waitForSelector("#verseLayer .audio-quick");
   const bounds=await bar.boundingBox();
   assert(bounds.y>=0 && bounds.y+bounds.height<=mic.y,"shortcut must clear the held mic");
  }finally{await page.mouse.up();}
  await page.evaluate(()=>verseUI.dismiss());
  await tap("#playlists");
  await tap(".pl-create");
  assert(await page.locator(".pl-save").isDisabled());
  await page.fill(".pl-screen input","مجموعة مختارة");
  await choose("chapter",1);
  await choose("page",2);
  await tap('.pl-kinds [data-kind="verse"]');
  await page.getByLabel("من سورة",{exact:true}).selectOption("2");
  await page.getByLabel("من آية",{exact:true}).selectOption("6");
  await page.getByLabel("إلى آية",{exact:true}).selectOption("7");
  await tap(".pl-done");
  await choose("juz",30);
  await tap(".pl-save");
  const mixed=[
   {kind:"chapter",first:"1:1",last:"1:7"},
   {kind:"page",first:"2:1",last:"2:5"},
   {kind:"verse",first:"2:6",last:"2:7"},
   {kind:"juz",first:"78:1",last:"114:6"}
  ];
  assert.deepEqual(await lists(),[{name:"مجموعة مختارة",items:mixed}]);
  await tap(".pl-create");
  await page.fill(".pl-screen input","المعوذتان");
  await tap('.pl-kinds [data-kind="chapter"]');
  await page.fill(".pl-screen input","١١");
  for(const n of [114,113])await tap('.pl-grid [data-number="'+n+'"]');
  await tap(".pl-done");
  await tap('.pl-items .pl-row:first-child [aria-label="تحريك لأسفل"]');
  await tap(".pl-save");
  assert.deepEqual((await lists())[1].items.map(item=>item.first),["113:1","114:1"]);

  // A physical press followed by release must open management exactly once
  // and never dispatch a play or trigger the control beneath the pointer.
  await page.locator(".pl-play").first().click({delay:650});
  await tap('[aria-label="تحريك لأسفل"]');
  assert.equal((await lists())[1].name,"مجموعة مختارة");
  await tap(".pl-edit");
  await page.fill(".pl-screen input","مراجعة المساء");
  await choose("page",3);
  await page.locator(".pl-items .pl-remove").last().tap();
  await tap(".pl-save");
  assert.deepEqual(await page.evaluate(()=>plays),[]);
  await page.reload();
  await tap("#playlists");
  assert.deepEqual(await page.locator(".pl-summary strong").allTextContents(),["المعوذتان","مراجعة المساء"]);
  assert.deepEqual((await lists())[1].items,mixed);
  await tap('[aria-label="خيارات المعوذتان"]');
  page.once("dialog",dialog=>dialog.accept());
  await tap(".pl-remove");
  assert.equal((await lists()).length,1);
  await tap(".pl-play");
  const requests=await page.evaluate(()=>plays);
  assert.equal(requests.length,1);
  assert.equal(requests[0].source,"afasy");
  assert.deepEqual(requests[0].keys,await page.evaluate(()=>[
   ...allKeys.slice(0,14),...allKeys.slice(ordinals.get("78:1"))
  ]));
  // RecitationQueueTest verifies each break produces a 5000 ms gap.
  // No break between page 2 and 2:6. Index 0 only applies on a repeat.
  assert.deepEqual(requests[0].breaks,[0,7,14]);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
};
