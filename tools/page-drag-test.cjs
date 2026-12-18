"use strict";
const assert=require("node:assert/strict");

module.exports=async reader=>{
 const page=await reader.context().browser().newPage({hasTouch:true,viewport:reader.viewportSize()});
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 try{
  await page.addInitScript(()=>window.Host={initial:()=>"{}",save:()=>true});
  await page.goto(reader.url());
  await page.waitForSelector('#reader svg[data-page="1"] [data-token]',{state:"attached"});
  const bounds=await page.locator("#reader").boundingBox();
  const y=Math.round(bounds.y+bounds.height/2);
  const x=fraction=>Math.round(bounds.x+bounds.width*fraction);
  const session=await page.context().newCDPSession(page);
  // Let Chromium deliver genuine touch, pointer and compatibility click events.
  const touch=(type,x,timestamp)=>session.send("Input.dispatchTouchEvent",{
   type,timestamp,touchPoints:x==null?[]:[{id:1,x,y}]
  });
  const down=x=>touch("touchStart",x),move=x=>touch("touchMove",x);
  const release=async(expected,why,timestamp,event="touchEnd")=>{
   await touch(event,null,timestamp);
   await page.waitForTimeout(350);
   const actual=await page.evaluate(()=>({
    page:state.page,visible:displayPage(),
    pages:Array.from(document.querySelectorAll("#reader svg[data-page]"),s=>Number(s.dataset.page)),
    panel:!panel.hidden,overlay:!get("verseLayer").hidden,zoomed:!!state.zoomed
   }));
   assert.deepEqual(actual,{page:expected,visible:expected,pages:[expected],panel:false,overlay:false,zoomed:false},why);
  };
  await down(x(.25));
  await move(x(.36));await move(x(.58));
  await page.waitForFunction(()=>document.querySelector('#reader svg[data-page="2"]'),null,{timeout:2500});
  const preview=await page.evaluate(()=>{
   const box=page=>document.querySelector('#reader svg[data-page="'+page+'"]').getBoundingClientRect();
   const current=box(1),next=box(2);
   return state.page===1 && next.left<current.left && next.right>0 && current.left>0 && current.left<innerWidth;
  });
  assert(preview,"next page must slide into view on the left without committing");
  await move(x(.37));await move(x(.25));await page.waitForTimeout(140);
  await release(1,"reversing before release must cancel the swipe without opening a verse");
  await down(x(.25));await move(x(.58));
  await page.waitForSelector('#reader svg[data-page="2"]',{timeout:2500});
  await release(1,"touch cancellation must remove the preview and keep the original page",undefined,"touchCancel");

  for(const direction of [1,-1]){
   // Keep the flick at 30 ms even when CI delays individual CDP commands.
   const at=Date.now()/1000;
   await touch("touchStart",x(.5),at);
   await touch("touchMove",x(.5)+direction*18,at+.020);
   await release(direction===1?2:1,"short flick should turn exactly once, direction "+direction,at+.030);
  }
  for(const [from,to,target] of [[.14,.86,2],[.14,.86,3],[.86,.14,2]]){
   await down(x(from));
   for(let i=1;i<=5;i++)await move(x(from+(to-from)*i/5));
   await page.waitForTimeout(140);
   await release(target,"a long drag held still before release should finish on page "+target);
  }
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
};
