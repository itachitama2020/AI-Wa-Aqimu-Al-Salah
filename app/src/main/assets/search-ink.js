"use strict";

// Project normalized offsets only inside visible matching words. Keep every
// original combining mark with its letter and never rewrite the displayed text.
function searchInkCuts(word, normalized) {
  const cuts=[0];
  const bases=/[ء-غف-يٱ]/g;
  let letter;
  while((letter=bases.exec(word))){
    const prefix=verseSearchText(word.slice(0,letter.index));
    // Context can change a prefix (e.g. الصَّلَوٰةَ, ذَٰلِكَ, ءَامَنُوا).
    const at=normalized.startsWith(prefix)?prefix.length:
      normalized.length-verseSearchText(word.slice(letter.index)).length;
    if(cuts[at]===undefined)cuts[at]=letter.index;
  }
  cuts[normalized.length]=word.length;
  return cuts;
}

function highlightVerse(container,text,query){
  const normalized=verseSearchText(text);
  let hit=query?normalized.indexOf(query):-1;
  if(hit<0){container.textContent=text;return;}
  const fragment=document.createDocumentFragment();
  let cursor=0,offset=0;
  const words=/\S+/g;
  let match;
  while(hit>=0 && (match=words.exec(text))){
    const word=match[0],key=verseSearchText(word);
    if(!key)continue; // a standalone recitation sign
    const start=offset,end=start+key.length;
    offset=end+1;
    if(hit>=end)continue;
    const outer=document.createElement("mark");
    outer.className="search-word";
    fragment.append(text.slice(cursor,match.index),outer);
    cursor=words.lastIndex;
    const cuts=searchInkCuts(word,key);
    let position=0;
    while(hit>=0 && hit<end){
      let from=Math.max(0,hit-start),to=Math.min(key.length,hit+query.length-start);
      // A single grapheme may expand to multiple normalized letters.
      while(from>0 && cuts[from]===undefined)from--;
      while(to<key.length && cuts[to]===undefined)to++;
      const left=Math.max(position,cuts[from]),right=cuts[to];
      if(right>left){
        const part=document.createElement("span");
        part.className="search-letters";
        part.textContent=word.slice(left,right);
        outer.append(word.slice(position,left),part);
        position=right;
      }
      if(hit+query.length>end)break; // continue the phrase on the next word
      hit=normalized.indexOf(query,hit+query.length);
    }
    outer.append(word.slice(position));
  }
  fragment.append(text.slice(cursor));
  container.replaceChildren(fragment);
}
