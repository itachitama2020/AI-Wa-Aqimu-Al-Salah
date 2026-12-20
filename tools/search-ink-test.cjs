const {chromium}=require("playwright");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"../app/src/main/assets");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
 try{
  const page=await browser.newPage({viewport:{width:390,height:410}});
  await page.setContent('<html dir=rtl lang=ar><body class=navigator><div class="verse-results"></div></body></html>');
  for(const name of ["reader.css","glass.css","search-ink.css"])await page.addStyleTag({path:path.join(root,name)});
  await page.addStyleTag({content:".verse-results{width:350px;font-size:20px;padding:15px}body{display:block}"});
  await page.addScriptTag({path:path.join(root,"quran.js")});
  const script=fs.readFileSync(path.join(root,"reader.js"),"utf8");
  await page.addScriptTag({content:script.match(/function verseSearchText[^]*?\n\}/)[0]});
  await page.addScriptTag({path:path.join(root,"search-ink.js")});
  console.log(await page.evaluate(()=>{
    const list=document.querySelector(".verse-results");
    const check=(value,label)=>{if(!value)throw Error(label);};
    const words=new Set();
    for(const verse of Object.values(Quran.verses)){
      const parts=verse.match(/\S+/g);
      check(parts.map(verseSearchText).filter(Boolean).join(" ")===verseSearchText(verse),verse);
      parts.forEach(w=>words.add(w));
    }
    for(const word of words){
      const key=verseSearchText(word);if(!key)continue;
      const cuts=searchInkCuts(word,key).filter(i=>i!==undefined);
      check(cuts.at(-1)===word.length && cuts.every((n,i)=>!i||n>cuts[i-1]),word);
      const item=document.createElement("span");
      highlightVerse(item,word,key);
      check(item.textContent===word && item.querySelector(".search-letters")?.textContent===word,word);
    }
    const sample=(text,q,count)=>{
      const el=document.createElement("span");list.append(el);
      const plain=document.createElement("span");
      plain.style.whiteSpace="nowrap";plain.style.width="max-content";
      el.append(plain);plain.textContent=text;
      const width=plain.getBoundingClientRect().width;
      highlightVerse(plain,text,verseSearchText(q));
      check(plain.textContent===text && plain.querySelectorAll(".search-word").length===count,text);
      check(Math.abs(plain.getBoundingClientRect().width-width)<.1,"joining "+q);
      plain.style.cssText="";
      return [...plain.querySelectorAll(".search-letters")].map(v=>v.textContent);
    };
    check(sample("ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ","حمد",1)[0]==="حَمْدُ","marks");
    sample("ٱلرَّحْمَٰنِ ٱلرَّحِيمِ","الرحمن الرحيم",2);
    sample("فِيهِ ۛ هُدًى","فيه هدى",2);
    sample("وَمِنَ ٱلنَّاسِ مَن يَقُولُ","من",2);
    sample("ٱلصَّلَوٰةَ وَءَامَنُوا۟","لاة وامن",2);
    for(const ui of ["light","dark","calm"]){
      document.body.dataset.ui=ui;
      const w=list.querySelector(".search-word"),l=w.querySelector(".search-letters");
      for(const node of [w,l]){
        const st=getComputedStyle(node);
        check(st.backgroundColor==="rgba(0, 0, 0, 0)" && st.boxShadow==="none" && st.borderTopWidth==="0px","no box "+ui);
      }
      check(getComputedStyle(w).color!==getComputedStyle(l).color && getComputedStyle(l).textShadow!=="none","ink "+ui);
    }
    return {words:words.size,verses:Object.keys(Quran.verses).length};
  }));
  if(process.argv.includes("--preview"))await page.screenshot({path:".toolchain/search-ink.png"});
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
