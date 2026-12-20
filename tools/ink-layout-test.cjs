module.exports=async page=>{
 for(const ed of ["classic-color","color","classic","print","mono"]){
 const res=await page.evaluate(async ed=>{
 Object.assign(state,{theme:"night",zoomed:true,spacing:true,edition:ed,weight:"heavy"});
 refreshLabels();const bad=[],scales=new Set();let count=0,aligned=0,largest=[0];
 for(let p=1;p<=604;p++){
 state.page=p;await render();const svg=reader.firstElementChild;
 if(svg.dataset.page!==String(p))throw Error("page "+p);
 const vb=svg.viewBox.baseVal;
 if(p===4 && (ed==="color"||ed==="classic-color")){
 const inks=[...svg.querySelectorAll('[data-token] path:is([fill="#09b000"],[fill="#2fadff"],[fill="#ff7b00"])')];
 if(!inks.length)throw Error("no palette");
 const tones=()=>inks.map(v=>getComputedStyle(v).fill+" "+getComputedStyle(v).stroke).join("|");
 const original=tones();
 for(const theme of Object.keys(themes)){
 reader.dataset.theme=theme;if(tones()!==original)throw Error("palette "+theme);
 }
 reader.dataset.theme="night";
 }
 const inv=svg.getScreenCTM().inverse();
 const marks=svg.querySelectorAll(".medallion,.ayah-mark");
 count+=marks.length;
 for(const mark of marks){
 const width=mark.getBBox().width*Math.abs(inv.multiply(mark.getScreenCTM()).a);
 if(Math.abs(width/(ed==="print"&&p<3?.8:1)-19.2)>.03)bad.push([p,"width",width]);
 if(ed.startsWith("classic")&&getComputedStyle(mark.lastElementChild).fill!=="rgb(16, 41, 31)")bad.push([p,"digit"]);
 }
 let prev;const rows=new Map();
 for(const g of svg.querySelectorAll(":scope > g[data-token],:scope > g.medallion,:scope > g[data-sign]")){
 const b=g.getBBox(),m=inv.multiply(g.getScreenCTM()),x=b.x*m.a+m.e,r=x+b.width*m.a;
 if(x<vb.x-.1||r>vb.x+vb.width+.1)bad.push([p,"bounds",x,r]);
 if(prev&&prev.y===g.dataset.baseline&&prev.x-r<.7)bad.push([p,"gap",prev.x-r]);
 if(p>2){
   const y=g.dataset.baseline;
   if(!rows.has(y))rows.set(y,{right:r,chapter:parseInt(g.dataset.token||g.dataset.verseNumber||g.dataset.sign,10)});
   const row=rows.get(y);row.left=x;row.end=g.dataset.verseNumber;
   if(prev?.y===y && prev.x-r>largest[0])largest=[prev.x-r,p,y];
 }
 prev={y:g.dataset.baseline,x};if(g.dataset.token){
   scales.add(m.a.toFixed(6));
   if(ed==="color" && Math.abs(m.a-.00702)>.000001)bad.push([p,"scale",m.a]);
 }
 }
 for(const {right,left,end,chapter} of rows.values()){
   if(chapter>=93)continue;

   if(Math.abs(right+left-345)>.03)bad.push([p,"center",left,right]);
   if(!ed.startsWith("classic")&&[255,528,534,545,586,593,594].includes(p)&&
      ["13:43","53:62","55:78","58:22","80:42","88:26","89:30"].includes(end)){
     if(left<=10.03)bad.push([p,"reference center",left,right]);
     continue;
   }
   if(Math.abs(left-10)>.03||Math.abs(right-335)>.03)bad.push([p,"edges",left,right]);
   else aligned++;
 }
 }
 return {count,aligned,largest,scales:scales.size,bad:bad.length,examples:bad.slice(0,6)}
 },ed);console.log(ed,JSON.stringify(res));if(res.count!==6236||res.bad||(ed!=="print"&&res.aligned!==(ed.startsWith("classic")?8719:8714)))process.exitCode=1;
 }
};
