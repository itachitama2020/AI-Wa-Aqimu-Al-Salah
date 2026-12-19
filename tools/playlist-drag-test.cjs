"use strict";
const assert=require("node:assert/strict");

module.exports=async reader=>{
 const page=await reader.context().browser().newPage({hasTouch:true,viewport:reader.viewportSize()});
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.setDefaultTimeout(5000);
 try{
  const verse=n=>({kind:"verse",first:"2:"+n,last:"2:"+n});
  const items=Array.from({length:22},(_,i)=>verse(i+1));
  items.push(verse(10));
  const initial=Array.from({length:16},(_,i)=>({name:"قائمة "+i,items:i?[verse(i)]:items}));
  await page.addInitScript(playlists=>{
   window.plays=[];
   window.Host={
    initial:()=>sessionStorage.getItem("saved")||JSON.stringify({playlists}),
    save:data=>{sessionStorage.setItem("saved",data);return true;},
    verseAction:(action,data)=>{if(action==="play")plays.push(JSON.parse(data));}
   };
  },initial);
  await page.goto(reader.url());
  await page.waitForSelector("[data-token]",{state:"attached"});
  const session=await page.context().newCDPSession(page);
  const touch=(type,point)=>session.send("Input.dispatchTouchEvent",{
   type,touchPoints:point?[{id:1,...point}]:[]
  });
  const lists=()=>page.evaluate(()=>state.playlists);
  const swap=async(selector,a,b)=>{
   const rows=page.locator(selector);
   const point=async i=>{
    const rect=await rows.nth(i).boundingBox();
    return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
   };
   await touch("touchStart",await point(a));
   await page.waitForSelector(".pl-lifted");
   await touch("touchMove",await point(b));
   await touch("touchEnd");
   await page.waitForSelector(".pl-lifted",{state:"detached"});
  };
  const drag=async(selector,down,cancel=false)=>{
   const row=down?page.locator(selector).first():page.locator(selector).last();
   await row.evaluate(el=>el.scrollIntoView({block:"center"}));
   const rect=await row.boundingBox(),x=rect.x+rect.width/2;
   await touch("touchStart",{x,y:rect.y+rect.height/2});
   await page.waitForSelector(".pl-lifted");
   const y=down?page.viewportSize().height-8:78;
   await touch("touchMove",{x,y});
   await page.waitForFunction(d=>{
    const row=document.querySelector(".pl-lifted");
    return row && !(d?row.nextElementSibling:row.previousElementSibling)?.matches(".pl-row");
   },down);
   await touch(cancel?"touchCancel":"touchEnd");
   await page.waitForSelector(".pl-lifted",{state:"detached"});
  };
  await page.tap("#playlists");
  // Starting on the nested play icon must not lose pointer capture to its parent.
  await swap(".pl-badge",0,1);
  assert.equal((await lists())[1].name,initial[0].name);
  await swap(".pl-play",1,0);
  assert.deepEqual(await lists(),initial);
  await drag(".pl-play",true,true);
  assert.deepEqual(await lists(),initial,"cancel must not commit a preview");
  await drag(".pl-play",true);
  assert.deepEqual(await lists(),initial.slice(1).concat(initial[0]));
  await drag(".pl-play",false);
  assert.deepEqual(await lists(),initial);
  await page.locator(".pl-play").first().click({delay:630});
  await page.tap(".pl-edit");
  await swap(".pl-part",0,1);
  assert.match(await page.locator(".pl-part").nth(1).textContent(),/١$/);
  await swap(".pl-part",1,0);
  await drag(".pl-part",true);
  await drag(".pl-part",false);
  await drag(".pl-part",false,true);
  assert.equal(await page.locator(".pl-lifted").count(),0);
  assert.equal(await page.evaluate(()=>plays.length),0);
  await drag(".pl-part",false);
  assert.deepEqual(await lists(),initial,"draft must not be persisted before saving");
  await page.tap(".pl-save");
  await page.reload();
  await page.tap("#playlists");
  const sorted=[items.at(-1),...items.slice(0,-1)];
  assert.deepEqual((await lists())[0].items,sorted);
  await page.locator(".pl-play").first().tap();
  const requests=await page.evaluate(()=>plays);
  assert.equal(requests.length,1);
  assert.deepEqual(requests[0].keys,sorted.map(v=>v.first));
  assert.deepEqual(requests[0].breaks,[0,1]);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
};
