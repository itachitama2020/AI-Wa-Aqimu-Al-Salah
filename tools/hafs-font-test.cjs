"use strict";
module.exports=async (page,all=false)=>{
  const result=await page.evaluate(async all=>{
    const check=(ok,msg)=>{if(!ok)throw Error(msg)};
    let count=0;
    for(const p of all?Array.from({length:604},(_,i)=>i+1):[1,2,3,17,144,262,451,597,604]){
      const key=Quran.madinah[p][0];
      state.edition="print";state.page=p;state.selection=key;state.hide=false;resetWords(key);
      await render();
      const svg=reader.firstElementChild;
      check(svg.dataset.page===String(p)&&reader.dataset.mode==="print","print page "+p);
      const words=svg.querySelectorAll("[data-token]");
      for(const word of words){
        const box=word.getBBox();
        check(box.width>0&&box.height>0&&box.height<48,"bad bounds "+p+" "+word.dataset.token+" "+box.height);
      }
      count+=new Set([...words].map(x=>x.dataset.token)).size;
      if(![1,2,3,17,144,262,451,597,604].includes(p))continue;
      get("hide").click();
      check([...words].every(x=>x.classList.contains("word-hidden")),"hide "+p);
      hint();
      check([...words].every(x=>x.classList.contains("word-hidden")===(x.dataset.token!==key+":1")),"hint "+p);
      get("hide").click();
      const glyph=svg.querySelector("[data-token] path");
      get("mic").click();
      check(listener==="active"&&reader.firstElementChild===svg&&glyph.isConnected&&pageDirectory()==="hafs","mic changes edition "+p);
      get("endRecitation").click();
      check(reader.firstElementChild===svg&&listener==="idle","stop changes print "+p);
    }
    return count;
  },all);
  if(all&&result!==77433)throw Error("print token count "+result);
  console.log("Hafs stable font and token check",result);
};
