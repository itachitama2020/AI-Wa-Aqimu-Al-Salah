const assert=require("node:assert/strict");
module.exports=async page=>{
await page.setViewportSize({width:390,height:920});
await page.evaluate(()=>{
const make=(id,name,score100)=>({id,name,kind:"review",keys:["2:1","2:2"],score100});
state.review={active:"g1",groups:[make("g1","مراجعة البقرة",8250),make("g2","اختبار ثان",10000),make("g3","تجربة",0)]};
showReviewGroups()});

const cards=page.locator(".review-range");
assert.equal(await page.locator(".review-grip").count(),0);
const touch=await page.context().newCDPSession(page);
const send=(type,x,y)=>touch.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"?[]:[{x,y}]});
try{
 const a=await cards.first().boundingBox(),b=await cards.nth(1).boundingBox();
 const x=a.x+a.width/2,y=a.y+30;
 await send("touchStart",x,y);
 await page.waitForSelector(".review-range.moving",{timeout:1800});
 await send("touchMove",x,y+12);await send("touchMove",x,b.y+30);await send("touchEnd");
 assert.deepEqual(await page.evaluate(()=>state.review.groups.map(g=>g.id)),["g2","g1","g3"]);
 assert.equal(await page.evaluate(()=>state.review.active),"g1");
 await send("touchStart",x,y);await send("touchMove",x-65,y);await send("touchEnd");
 await page.waitForSelector(".review-range.revealed",{timeout:1600});
 await send("touchStart",x-70,y);await send("touchMove",x,y);await send("touchEnd");
 await page.waitForSelector(".review-range.revealed",{state:"detached",timeout:1600});
 await page.waitForFunction(()=>document.querySelector(".review-range>button").getBoundingClientRect().left>=document.querySelector(".review-range").getBoundingClientRect().left-1);
 await page.waitForTimeout(100);
 await cards.first().locator("button").first().tap();
 assert.equal(await page.evaluate(()=>state.review.active),"g2");
 assert.deepEqual(await page.locator(".range-selected").evaluateAll(rows=>rows.map(n=>n.dataset.range)),["g2"]);
 assert.notEqual(await cards.first().evaluate(n=>getComputedStyle(n).boxShadow),"none");
 await cards.first().locator(".grade-reset").tap();
 assert.deepEqual(await page.evaluate(()=>state.review.groups.map(g=>g.score100??null)),[null,8250,0]);
}finally{await touch.detach();}
};
