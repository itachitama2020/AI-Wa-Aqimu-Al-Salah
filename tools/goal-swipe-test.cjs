const assert=require("node:assert/strict");
module.exports=async page=>{
 const cdp=await page.context().newCDPSession(page);
 const prior=await page.evaluate(()=>state.activity);
 const swipe=async (selector,distance)=>{
  const row=page.locator(selector).first();
  await row.scrollIntoViewIfNeeded();
  const box=await row.boundingBox();
  const x=Math.round(Math.max(48,box.x+box.width/2)),y=Math.round(box.y+box.height/2);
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
   for(const distance of (row===".goal-view"?[-36,52]:[-36,-52])){
    await swipe(row,distance);
    await page.locator(toggle+'[aria-expanded="true"]').first().waitFor({timeout:1800});
    for(const label of ["تعديل","أرشفة","حذف"]){
     assert(await (row===".goal-view"?page.getByText(label,{exact:true}):page.locator('.goal-actions button[aria-label="'+label+'"]')).first().isVisible(),label);
    }
    assert(await page.evaluate(()=>body.scrollWidth<=body.clientWidth+1),"action overflow");
    if(row!==".goal-view"){
     const priorSize=page.viewportSize();
     try{
      for(const width of [280,320,390,680]){
       await page.setViewportSize({width,height:780});
       const clipped=await control.evaluate(async el=>{
        const row=el.closest(".swipe-shell");
        await Promise.all(row.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{})));
        const shell=row.getBoundingClientRect();
        return [el,el.querySelector("progress"),...row.querySelectorAll(".goal-actions button")].some(n=>{
         const b=n.getBoundingClientRect();
         return b.left<shell.left-1 || b.right>shell.right+1 || b.top<shell.top-1 || b.bottom>shell.bottom+1;
        });
       });
       assert(!clipped,"goal frame at "+width);
      }
     }finally{await page.setViewportSize(priorSize);}
    }
    if(row===".goal-view")await control.tap();else {await page.waitForTimeout(240);await swipe(distance===-52?".goal-actions .action-archive":".goal-line .goal-open",40);await page.waitForTimeout(240);}
    assert.equal(await control.getAttribute("aria-expanded"),"false");
   }
  }
 }finally{
  await cdp.detach();
  await page.evaluate(a=>{state.activity=a;showMenu()},prior);
 }
};
