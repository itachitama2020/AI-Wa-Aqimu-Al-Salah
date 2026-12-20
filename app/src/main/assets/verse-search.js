"use strict";
function showVerseSearch() {
  openPanel("البحث في القرآن");
  panel.classList.add("navigator","search-panel");
  const bar=element("div"), field=element("input");
  bar.id="verseSearchBar";
  get("panelTitle").after(bar);
  field.type="search";
  field.enterKeyHint="search";
  field.placeholder="كلمة أو عبارة من القرآن";
  field.setAttribute("aria-label",field.placeholder);
  bar.append(field);
  const filters=element("div"), status=element("div"), list=element("div");
  filters.className="search-filters";
  filters.hidden=true;
  const toggle=button("",()=>{
    filters.hidden=!filters.hidden;
    toggle.setAttribute("aria-expanded",String(!filters.hidden));
    if(!filters.hidden)refreshFilters();
  },bar);
  toggle.setAttribute("aria-label","تصفية البحث");
  toggle.setAttribute("aria-expanded","false");
  const ns="http://www.w3.org/2000/svg";
  const icon=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
  icon.setAttribute("viewBox","0 0 24 24");
  path.setAttribute("d","M3 5h18L14 13v5l-4 2v-7Z");
  icon.append(path);toggle.append(icon);
  status.className="verse-search-status";
  status.setAttribute("role","status");
  list.className="stack picker verse-results";
  body.append(filters,status,list);

  const names=["السورة","الجزء","الحزب"],scope=[0,0,0],index=[];
  const starts=[null,Quran.juz.map(k=>ordinals.get(k)),hizbStarts.map(k=>ordinals.get(k))];
  function group(i,kind){
    if(kind===0)return parseInt(allKeys[i],10);
    const boundaries=starts[kind];
    let n=boundaries.length;
    while(n>1 && i<boundaries[n-1])n--;
    return n;
  }
  const label=(kind,n)=>kind===0?Quran.chapters[n]:names[kind]+" "+arabic(n);
  let revision=0,found=[];
  const selectors=names.map((name,kind)=>{
    const select=element("select");
    select.setAttribute("aria-label",name);
    select.onchange=()=>{scope[kind]=Number(select.value);display();};
    filters.append(select);
    return select;
  });
  function accepts(i,except=-1){
    return scope.every((n,k)=>!n || k===except || group(i,k)===n);
  }
  function refreshFilters(){
    selectors.forEach((select,k)=>{
      const values=new Set();
      if(!verseSearchText(field.value)){
        // Allow choosing a scope before typing, without indexing any text.
        for(let i=0;i<allKeys.length;i++)if(accepts(i,k))values.add(group(i,k));
      }else{
        for(const i of found)if(accepts(i,k))values.add(group(i,k));
      }
      if(scope[k])values.add(scope[k]);
      select.replaceChildren(new Option("كل "+["السور","الأجزاء","الأحزاب"][k],"0"));
      for(const n of values)select.add(new Option(label(k,n),String(n)));
      select.value=String(scope[k]);
      select.classList.toggle("scoped",!!scope[k]);
    });
  }
  function display(){
    const query=verseSearchText(field.value);
    const matches=scope.some(Boolean)?found.filter(i=>accepts(i)):found;
    if(!filters.hidden)refreshFilters();
    toggle.classList.toggle("scoped",scope.some(Boolean));
    status.textContent=!query?"":matches.length?"النتائج "+arabic(matches.length):"لا توجد آيات مطابقة";
    list.replaceChildren();
    list.scrollTop=0;
    list.onscroll=null;
    list.hidden=!query||!matches.length;
    if(list.hidden)return;
    let offset=0;
    function append(){
      const end=Math.min(matches.length,offset+20);
      for(;offset<end;offset++){
        const i=matches[offset],key=allKeys[i];
        const result=element("article"),head=element("div");
        result.className="search-result";
        head.className="result-scope";
        result.append(head);
        for(const k of [1,2,0]){
          const n=group(i,k);
          const title=k===0?verseLabel(key)+" · صفحة "+arabic(pageFor(key)):label(k,n);
          const chip=button(title,()=>{
            scope[k]=scope[k]===n?0:n;
            filters.hidden=false;
            toggle.setAttribute("aria-expanded","true");
            display();
          },head);
          chip.setAttribute("aria-pressed",String(scope[k]===n));
          chip.setAttribute("aria-label","تصفية حسب "+title);
        }
        const entry=button("",()=>selectVerse(key),result,"entry");
        entry.dataset.verse=key;
        const text=element("span");
        highlightVerse(text,Quran.verses[key],query);
        entry.append(text);
        list.append(result);
      }
      if(offset<matches.length){
        const more=button("المزيد",()=>{more.remove();append();},list,"more-verses");
        list.onscroll=()=>{
          if(list.scrollHeight-list.scrollTop-list.clientHeight<160)more.click();
        };
      }else list.onscroll=null;
    }
    append();
  }
  function update(){
    const request=++revision,query=verseSearchText(field.value);
    list.replaceChildren();list.onscroll=null;list.hidden=true;found=[];
    if(!query){
      scope.fill(0);
      display();
      return;
    }
    status.textContent="جارٍ البحث…";
    function scan(){
      if(request!==revision||!field.isConnected)return;
      const end=Math.min(index.length+500,allKeys.length);
      while(index.length<end)index.push(verseSearchText(Quran.verses[allKeys[index.length]]));
      if(index.length<allKeys.length){setTimeout(scan,0);return;}
      for(let i=0;i<index.length;i++)if(index[i].includes(query))found.push(i);
      display();
    }
    scan();
  }
  field.oninput=update;
  field.onkeydown=e=>{if(e.key==="Enter")field.blur();};
  field.focus({preventScroll:true});
  update();
}
