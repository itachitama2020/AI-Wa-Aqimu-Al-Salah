const assert=require("node:assert/strict");
module.exports=async function testSelection(page){
 const touch=await page.context().newCDPSession(page);
 const finger=(type,x,y)=>touch.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"?[]:[{x,y}]});
 const turn=async (reverse,number)=>{
   const [x,end]=reverse?[255,60]:[60,255];
   await finger("touchStart",x,330);
   await finger("touchMove",end,330);
   await finger("touchEnd");
   await page.waitForSelector('#reader svg[data-page="'+number+'"]',{timeout:2000});
 };
 const range=()=>page.evaluate(()=>{
   const copy=document.querySelector('.verse-wheel [aria-label="نسخ النص"]');
   if(!copy)throw Error("missing copy");
   copy.click();
   return window.copied;
 });
 const open=(key)=>page.evaluate(key=>verseUI.open(key,150,500),key);
 const select=key=>page.evaluate(key=>{
   const token=reader.querySelector('[data-word-verse="'+key+'"]');
   if(!token)throw Error("unavailable "+key);
   token.dispatchEvent(new MouseEvent("click",{bubbles:true}));
 },key);
 await page.evaluate(()=>{
   Host.verseAction=(act,raw)=>{
     const {id,text}=JSON.parse(raw);
     if(act==="copy"){window.copied=text;verseReply(id,"copied","");}
   };
   state.notes={"1:1":"ملاحظة","1:3":"نص","1:4":" "};
   state.marks=["1:2"];
   state.lists={"قسم":["1:3"]};
 });
 const glow=()=>page.evaluate(()=>[...document.querySelectorAll(".verse-wheel .recorded")].map(b=>b.title));
 for(const [key,expected] of [["1:1",["ملاحظة"]],["1:2",["حفظ في قائمة"]],["1:3",["حفظ في قائمة","ملاحظة"]],["1:4",[]]]){
   await open(key);
   assert.deepEqual(await glow(),expected);
 }
 const point=async key=>{
   const box=await page.locator('[data-token="'+key+':1"]').boundingBox();
   return [box.x+box.width/2,box.y+box.height/2];
 };
 await page.evaluate(()=>verseUI.dismiss());
 await finger("touchStart",...await point("1:1"));
 await page.waitForTimeout(530);
 await finger("touchEnd");
 await page.touchscreen.tap(...await point("1:2"));
 assert.equal((await range()).split("﴿").length-1,2,"hold then touch");
 await open("1:3");await select("1:1");
 assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll(".recorded")].map(b=>b.dataset.count)),["٢","٢"]);
 assert.equal((await range()).split("﴿").length-1,3,"inclusive reversed range");
 await open("1:1");await select("1:1");
 assert.equal((await range()).split("﴿").length-1,1,"same verse");
 await open("1:7");await turn(false,2);await select("2:2");
 const text=await range();
 assert.equal(text.split("﴿").length-1,3,"cross-page");
 for(const key of ["1:7","2:1","2:2"])assert.ok(text.includes(await page.evaluate(key=>verseLabel(key),key)));
 await open("2:2");await turn(true,1);await select("1:7");
 assert.equal(await range(),text,"reverse page turn");
 await turn(false,2);
 assert.equal(await page.locator(".selection-bands,.verse-selected").count(),0,"no stale cached bands");
 await touch.detach();
};
