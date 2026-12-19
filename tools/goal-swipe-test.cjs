const assert=require("node:assert/strict");
module.exports=async page=>{
 const cdp=await page.context().newCDPSession(page);
 const prior=await page.evaluate(()=>state.activity);
 const swipe=async (selector,distance)=>{
  const row=page.locator(selector).first();
  await row.scrollIntoViewIfNeeded();
  const box=await row.boundingBox();
  const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
  for(const [type,dx] of [["touchStart",0],["touchMove",distance/2],["touchMove",distance],["touchEnd",distance]]){
   await cdp.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"?[]:[{x:x+dx,y}]});
  }
 };
 try{
  await page.evaluate(()=>{
   state.activity={plans:[],active:"",history:[],totals:{}};
   showMenu();
   const tap=t=>[...body.querySelectorAll("button")].find(x=>x.textContent===t).click();
   tap("＋ إضافة خطة");body.querySelectorAll(".goal-suggestions button")[1].click();tap("حفظ");
  });
  assert.equal(await page.locator(".goal-overflow").count(),0);
  for(const [row,toggle] of [[".goal-line .goal-open",".goal-line .goal-open"],[".goal-view",".goal-tools"]]){
   if(row===".goal-view")await page.evaluate(()=>showPlans());
   const control=page.locator(toggle).first();
   for(const distance of [-36,52]){
    await swipe(row,distance);
    await page.locator(toggle+'[aria-expanded="true"]').first().waitFor({timeout:1800});
    for(const label of ["تعديل","أرشفة","حذف"]){
     assert(await page.getByText(label,{exact:true}).first().isVisible(),label);
    }
    assert(await page.evaluate(()=>body.scrollWidth<=body.clientWidth+1),"action overflow");
    if(row===".goal-view")await control.tap();else await swipe(row,-distance);
    assert.equal(await control.getAttribute("aria-expanded"),"false");
   }
  }
 }finally{
  await cdp.detach();
  await page.evaluate(a=>{state.activity=a;showMenu()},prior);
 }
};
