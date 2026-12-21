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
    playlistPosition:uid=>sessionStorage.getItem(uid)||"",
    forgetPlaylist:uid=>sessionStorage.removeItem(uid),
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
  await page.evaluate(()=>showDownloads());
  const starIds=await page.evaluate(()=>recitationSources.filter(row=>!row[3]).slice(1,11).map(([id])=>id));
  const alphabetical=await page.evaluate(()=>recitationSources.slice().sort((a,b)=>a[1].localeCompare(b[1],"ar",{sensitivity:"base"})).map(row=>row[0]));
  const displayed=selector=>page.locator(selector+" [data-reciter-row]").evaluateAll(rows=>rows.map(e=>e.dataset.reciterRow));
  assert.deepEqual(await displayed("#panelBody"),alphabetical);
  const ranked=ids=>alphabetical.filter(id=>ids.includes(id)).concat(alphabetical.filter(id=>!ids.includes(id)));
  for(const id of starIds)await page.locator('[data-reciter-row="'+id+'"] .reciter-star').evaluate(b=>b.click());
  assert.deepEqual(await page.evaluate(()=>state.favoriteReciters),starIds.slice().reverse());
  assert.deepEqual(await displayed("#panelBody"),ranked(starIds));
  assert.equal(await page.locator('.reciter-star[aria-pressed=true]').count(),10);
  assert(await page.locator(".reciter-star[aria-pressed=false]").first().isDisabled());
  await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
  await tap("#reader");await tap(".audio-quick .voice-choice");
  assert.deepEqual(await displayed(".voice-list"),ranked(starIds));
  await page.locator(".voice-list .reciter-star").first().tap();
  assert.equal(await page.evaluate(()=>state.favoriteReciters.length),9);
  assert.deepEqual(await displayed(".voice-list"),ranked(starIds.filter(id=>id!==ranked(starIds)[0])));
  assert.deepEqual(await page.evaluate(()=>plays),[]);
  await page.reload();await page.waitForSelector("[data-token]",{state:"attached"});
  await tap("#reader");
  await page.waitForSelector("#verseLayer .audio-quick");
  await tap("#reader");
  await page.waitForSelector("#verseLayer .audio-quick",{state:"hidden"});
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
  assert.deepEqual(await lists(),[{name:"مجموعة مختارة",items:mixed,playback:{each:1,count:1,speed:1,delay:0}}]);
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
  // Simulate the native service's persisted stop results for two lists.
  const points=[];
  for(const [i,index,offset] of [[0,3,1550],[1,12,4210]]){
    await page.locator(".pl-play").nth(i).tap();
    points.push(await page.evaluate(({index,offset})=>{
      const {uid,keys,source}=plays.at(-1);
      sessionStorage.setItem(uid,JSON.stringify({index,key:keys[index],offset,source}));
      return uid;
    },{index,offset}));
    await page.reload();
    await tap("#playlists");
  }
  assert.notEqual(points[0],points[1]);
  for(const [i,index,offset] of [[0,3,1550],[1,12,4210],[0,0,0],[1,12,4210]]){
    assert.equal(await page.locator(".pl-resume").count(),2);
    await page.locator(offset?".pl-resume":".pl-restart").nth(i).tap();
    const request=await page.evaluate(()=>plays.at(-1));
    assert.equal(request.uid,points[i]);
    assert.equal(request.index,index);
    assert.equal(request.key,request.keys[index]);
    assert.equal(request.offset,offset);
    await page.reload();
    await tap("#playlists");
  }
  await tap('[aria-label="خيارات المعوذتان"]');
  page.once("dialog",dialog=>dialog.accept());
  await tap(".pl-remove");
  assert.equal((await lists()).length,1);
  assert.equal(await page.evaluate(uid=>sessionStorage.getItem(uid),points[0]),null);
  await tap(".pl-restart");
  const requests=await page.evaluate(()=>plays);
  assert.equal(requests.length,1);
  assert.equal(requests[0].source,"m123");
  assert.deepEqual(requests[0].keys,await page.evaluate(()=>[
   ...allKeys.slice(0,14),...allKeys.slice(ordinals.get("78:1"))
  ]));
  // RecitationQueueTest verifies each break produces a 5000 ms gap.
  // No break between Fatiha and Baqara, nor page 2 and 2:6. Index 0 only applies on a repeat.
  assert.deepEqual(requests[0].breaks,[0,14]);
  await page.reload();await tap("#playlists");
  await tap('[aria-label="خيارات مراجعة المساء"]');await tap(".pl-edit");
  await tap(".pl-reader");
  assert.equal(await page.locator(".pl-screen [data-reciter-row]").first().getAttribute("data-reciter-row"),ranked(starIds)[1]);
  await tap('[data-voice="m152"]');
  await page.locator(".pl-item-reader").first().tap();
  await tap('[data-voice="m332"]');
  await page.locator(".pl-item-reader").nth(1).tap();
  assert.equal(await page.locator('[data-voice="m332"]').count(),1);
  await tap('[data-voice="m118"]');
  const saved={each:3,count:2,speed:1.4,delay:4};
  await page.evaluate(p=>window.playbackSettings(p),saved);
  await tap(".pl-save");await page.reload();await tap("#playlists");
  await tap(".pl-play");
  const continued=await page.evaluate(()=>plays.at(-1));
  assert.equal(continued.source,"m152");
  assert.equal(continued.index,12);
  assert.equal(continued.offset,0);
  await page.reload();await tap("#playlists");await tap(".pl-restart");
  const multi=await page.evaluate(()=>plays.at(-1));
  assert.equal(multi.source,"m332");
  for(const [key,value] of Object.entries(saved))assert.equal(multi[key],value);
  assert.equal(await page.evaluate(()=>plays.length),1);
  assert.equal(await page.locator(".audio-scope,.voice-picker,.audio-message").count(),0);
  assert.deepEqual(multi.voices,[[0,"m332"],[7,"m118"],[12,"m152"]]);
  assert.deepEqual(multi.keys.slice(6,9),["1:7","2:1","2:2"]);
  assert.equal(await page.evaluate(()=>state.reciter),"m123");
  // A global timed reader must also preserve the list identity,
  // including across stop and restart, without displaying a scope chooser.
  await page.evaluate(()=>commit({reciter:"m332",playlists:[{name:"سور",items:[
    {kind:"verse",first:"113:1",last:"113:2"},{kind:"verse",first:"113:3",last:"113:5"},
    {kind:"chapter",first:"114:1",last:"114:6"}
  ]}]}));
  await page.reload();await tap("#playlists");await tap(".pl-play");
  const full=await page.evaluate(()=>plays[0]);
  assert.match(full.uid,/^[0-9a-f]{32}$/);
  assert.deepEqual(full.keys,await page.evaluate(()=>allKeys.slice(ordinals.get("113:1"))));
  assert.equal(full.source,"m332");
  await page.evaluate(uid=>sessionStorage.setItem(uid,JSON.stringify({
    key:"114:1",index:5,source:"m332",offset:2000
  })),full.uid);
  await page.reload();await tap("#playlists");await tap(".pl-play");
  const resumed=await page.evaluate(()=>plays[0]);
  assert.equal(resumed.index,5);
  assert.equal(resumed.offset,2000);
  assert.equal(resumed.uid,full.uid);
  // Stable chapter-only queues used index 1 for the second surah.
  await page.evaluate(uid=>sessionStorage.setItem(uid,JSON.stringify({
    key:"114:1",index:1,source:"m332",offset:4500
  })),full.uid);
  await page.reload();await tap("#playlists");await tap(".pl-play");
  const migrated=await page.evaluate(()=>plays[0]);
  assert.equal(migrated.index,5);
  assert.equal(migrated.offset,0);
  await page.evaluate(()=>{
    const [list]=state.playlists;
    commit({playlists:[{...list,items:[...list.items,list.items.at(-1)]}]});
  });
  await page.reload();await tap("#playlists");await tap(".pl-play");
  assert.equal(await page.evaluate(()=>plays[0].index||0),0);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
};
