"use strict";

// Tilawa ref-v3 is one-based. V4 has one final numbered medallion per verse.
// The last two reference tokens of 37:130 share one printed group.
const ERROR_LIMIT=10;
function joinedWord(){return state.edition==="mono"||state.edition==="color";}
const errorKinds=new Set(["wrong_word","omitted_word","skipped_passage","added_word","omission","insertion","substitution"]);
function errorSummary(e){
  const item={key:e.key,date:e.date,kind:errorKinds.has(e.kind)?e.kind:"other"};
  if(Number.isInteger(e.word)&&e.word>=1&&e.word<=500)item.word=e.word;
  if(typeof e.recording==="string" && /^\d{13}-[a-f0-9]{32}$/.test(e.recording)){
    item.recording=e.recording;
    item.at=Number.isInteger(e.at)&&e.at>=0?e.at:0;
  }
  return item;
}
// Temporary session references support corrections without scanning older errors.
const errorsByWord=new Map();
function clearLiveErrors(){
  liveErrors.clear();
  errorsByWord.clear();
}
function removeLiveError(id){
  const previous=liveErrors.get(id);
  if(!previous)return;
  const key=previous.key+":"+previous.word;
  const group=errorsByWord.get(key);
  group.delete(id);
  if(!group.size)errorsByWord.delete(key);
  liveErrors.delete(id);
}
const practiceWords = {
  next: null, first: null, correct: new Set(), baseline: new Map(),
  pending: new Map(), retryable: new Set(), hints: new Set(), evidence: new Set()
};
function refOf(token) {
  if (!token) return null;
  const [surah,ayah,word] = token.split(":").map(Number);
  const ref = {surah,ayah,word};
  return tokenOf(ref) === token ? ref : null;
}
function orderOf(token) {
  if (!token) return -1;
  const [s,a,n] = token.split(":");
  return ordinals.get(s+":"+a)*1000 + Number(n);
}
// The replay cursor belongs to presentation only. Never overwrite the saved
// reading boundary, hints, page or credit when following a repeated ayah.
function clearReplayView() {
  window.cancelReadingTurn?.();
  const w=practiceWords;
  if(!w.echo)return;
  w.echo=w.echoKey=w.echoHint=null;
  if(w.echoPage!=null)window.showReplayPage?.(null);
  w.echoPage=null;
}
function showRepeat(token,key,anchor,settled=false) {
  window.cancelReadingTurn?.();
  const w=practiceWords;
  if(listener!=="active")return;
  const endTurn=nextPageAtEnd(key,token);
  const wait=!settled && endTurn && displayPage()===endTurn.page-1;
  if(token===anchor) {
    if(w.echo){clearReplayView();paint();}
    if(wait && window.deferReadingTurn?.(endTurn,()=>followReadingPosition())){paint();return;}
    followReadingPosition();
    return;
  }
  // The repeated page may end before the gold marker. Advance the
  // temporary viewport on each pass, never the actual reading boundary.
  const turn=wait && window.deferReadingTurn?.(endTurn,()=>showRepeat(token,key,anchor,true)) ? null : endTurn;
  if(turn && turn.page===state.page){
    clearReplayView();
    paint();
    return;
  }
  if(!turn && w.echo===token)return;
  if(w.echoKey!==key || orderOf(token)<orderOf(w.echo) || orderOf(token)>=orderOf(w.echoHint))
    w.echoHint=null;
  w.echo=token;
  const page=turn ? turn.page : pageMap()[state.page].includes(key)?null:pageFor(key);
  const changed=page!==w.echoPage || key!==w.echoKey;
  const hadOverlay=w.echoPage!=null;
  w.echoPage=page;
  w.echoKey=key;
  if(changed && (page!==null || hadOverlay))
    window.showReplayPage?.(page,turn?.key || key);
  paint();
}
function resetWords(key, restore = false) {
  const w = practiceWords;
  clearReplayView();
  w.heard=w.heardAt=null;
  w.trail=null;
  w.voiceAt=0;
  w.shortGap=null;
  w.pace=[];
  w.next = w.first = (validKey(key) ? key : pageMap()[state.page][0]) + ":1";
  w.correct.clear();
  w.baseline.clear();
  w.pending.clear();
  w.retryable.clear();
  w.evidence.clear();
  w.hints.clear();
  clearLiveErrors();
  w.gap = null;
  w.replay = null;
  w.through = null;
  current = null;
  // The visible page after stopping can differ from the recitation anchor.
  // Restore the verified anchor independently, and only accept a disclosure
  // boundary from its own page. Explicit navigation calls resetWords(key).
  current = restore ? refOf(state.lastWord) : null;
  const page = current ? pageFor(keyFrom(current)) : state.page;
  const onPage = token => {
    const ref = restore && refOf(token);
    return ref && pageMap()[page].includes(keyFrom(ref));
  };
  if (current) w.next = following(state.lastWord);
  else delete state.lastWord;
  if (onPage(state.shownThrough) && orderOf(state.shownThrough)>=orderOf(state.lastWord))
    w.through = state.shownThrough;
  else if (current) state.shownThrough = w.through = state.lastWord;
  else delete state.shownThrough;
  if (w.through && !current && onPage(state.hintFrom)) {
    let token = state.hintFrom;
    while (token && orderOf(token) <= orderOf(w.through) && w.hints.size < 500) {
      w.hints.add(token);
      token = following(token);
    }
    w.next = following(w.through);
  } else delete state.hintFrom;
}

// Free location is an acquisition step, not a license to move the cursor on
// every recognizer relocation. Only explicit navigation resets the anchor.
function beginWordTracking(free) {
  const w = practiceWords;
  const anchor = tokenOf(current);
  clearReplayView();
  w.heard=w.heardAt=null;
  w.trail=null;
  w.voiceAt=0;
  w.shortGap=null;
  w.free = free;
  w.locating = free && !anchor && !w.through;
  w.resuming = !!anchor;
  w.gap = null;
  w.replay = null;
  if (anchor) w.next = following(anchor);
  else if (w.through) w.next = following(w.through);
}
// Revealing a hint does not count as having recited it.
function expose(token) {
  const w = practiceWords;
  if (orderOf(token) > orderOf(w.through)) w.through = token;
  state.shownThrough = w.through;
}
function remember(word) {
  const token = tokenOf(word);
  if (orderOf(token) <= orderOf(tokenOf(current))) return;
  current = word;
  delete state.hintFrom;
  state.lastWord = token;
  expose(token);
}
// Built once per SVG. A paint usually changes just two words, so avoid
// walking SVG descendants, splitting tokens or rewriting unchanged styles.
let paintRows = [];
// QPC V4 encodes trailing signs as an additional glyph advanced to the
// right. Keep the original contours, vertical placement and word ownership.
// Do this once while attached, before layoutRows measures the row. The Hafs
// print has fixed verse outlines and never enters this path.
function alignWaqf(svg) {
  const candidates = new Set();
  for (const path of svg.querySelectorAll('g[data-token] > path[transform]:not([transform="translate(0 0)"])'))
    candidates.add(path.parentNode);
  for (const group of candidates) {
    const key = group.dataset.wordVerse;
    const first = group.dataset.token === key + ":1";
    const prefix = first && Quran.verses[key].startsWith("Ã›Å¾");
    const paths = Array.from(group.querySelectorAll(':scope > path[transform]'));
    const advanced = paths.filter(path => path.transform.baseVal.getItem(0).matrix.e > 0);
    // An initial rub sign, or the joined groups at 37:130 and 40:77,
    // advances the letters themselves. Only a distinct final advance
    // following a rub is a suffix (22:60). 36:52 has two stacked signs.
    const advance = advanced.at(-1)?.transform.baseVal.getItem(0).matrix.e;
    if (!advance) continue;
    if (prefix && advanced[0].transform.baseVal.getItem(0).matrix.e === advance) continue;
    if (!prefix && advanced.length > 1 && group.dataset.token !== "36:52:6") continue;
    const marks = advanced.filter(path => path.transform.baseVal.getItem(0).matrix.e === advance);
    // Sajdah overlines are short rectangular paths, not trailing signs.
    if (marks.some(path => !path.getAttribute("d").includes("Q"))) {
      for (const path of marks) path.setAttribute("transform","translate(0 0)");
      continue;
    }
    const left = Math.min(...paths.filter(path => !marks.includes(path)).map(path =>
      path.getBBox().x + path.transform.baseVal.getItem(0).matrix.e));
    const right = Math.max(...marks.map(path => {
      const box = path.getBBox();
      return box.x + box.width;
    }));
    if (!Number.isFinite(left) || !Number.isFinite(right)) continue;
    for (const path of marks) {
      path.setAttribute("transform","translate(" + (left - right - 100) + " 0)");
      path.dataset.waqf = "1";
    }
  }
}

// The original Hafs file contains compound paths. Split only at verified
// contour boundaries. A new run needs an absolute move because its preceding
// contour is no longer in the same path. Never round or redraw the glyphs.
function mapHafsWords(page){
  const {content,wordGroups,paintRows}=page;
  const data=atob(hafsContourIndex[content.dataset.page]);
  const byte=i=>data.charCodeAt(i);
  const u24=i=>byte(i)|(byte(i+1)<<8)|(byte(i+2)<<16);
  const point=i=>((u24(i)<<8)>>8)/1000;
  const keys=Quran.madinah[content.dataset.page],tokens=[null];
  if(keys.length!==byte(0))throw Error("Hafs verse index mismatch");
  // Hafs stores verse markers separately, sometimes bottom-to-top.
  // Sort once by baseline and right-to-left position in page coordinates.
  const marks=Array.from(content.querySelectorAll(".ayah-mark"),node=>{
    const point=node.children[1];
    return {node,x:Number(point?.getAttribute("ayah:x")),y:Number(point?.getAttribute("ayah:y"))};
  });
  marks.sort((a,b)=>Math.abs(a.y-b.y)<2 ? b.x-a.x : a.y-b.y);
  for(const [i,key] of keys.entries()){
    const row=[],words=[];
    wordGroups.set(key,words);paintRows.push({key,row,mark:marks[i]?.node,last:key+":"+byte(i+1)});
    for(let j=1;j<=byte(i+1);j++){
      const token=key+":"+j;
      tokens.push({key,token,row,words,index:j-1,end:orderOf(token)});
    }
  }
  const paths=content.querySelectorAll("#content path:not([data-rub])");
  let path,d;
  for(let i=1+keys.length;i<data.length;i+=11){
    const next=paths[byte(i)];
    if(path!==next){
      path=next;d=path.getAttribute("d");
    }
    const start=u24(i+2),last=i+11===data.length||byte(i+11)!==byte(i);
    const end=last?d.length:u24(i+13);
    if(d[start]!=="m")throw Error("Hafs path index mismatch");
    const piece=path.cloneNode(false);
    const run=d.slice(start,end).replace(/^m-?[\d.]+(?:e-?\d+)? ?-?[\d.]+(?:e-?\d+)?/,"").trimStart();
    piece.setAttribute("d","m"+point(i+5)+" "+point(i+8)+(/^[a-z]/i.test(run)?"":" ")+run);
    const item=tokens[byte(i+1)];
    if(item){
      const node=document.createElementNS(content.namespaceURI,"g");
      node.dataset.token=item.token;
      node.append(piece);
      path.before(node);
      item.words[item.index]??=node;
      item.row.push({node,token:item.token,end:item.end,score:0});
    }else path.before(piece);
    if(last)path.remove();
  }
}
function mapWords(content, directory) {
  const svgGroups=new Map(),wordGroups=new Map(),paintRows=[];
  const page={content,svgGroups,wordGroups,paintRows};
  if (directory === "hafs") {
    for (const node of content.querySelectorAll('[id^="verse-"]')) {
      const key = allKeys[Number(node.id.slice(6)) - 1];
      if (key) { node.dataset.wordVerse = key; svgGroups.set(key, [node]); }
    }
    return page;
  }
  for (const node of content.querySelectorAll("[data-word-verse]")) {
    const key = node.dataset.wordVerse;
    if (!svgGroups.has(key)) svgGroups.set(key, []);
    svgGroups.get(key).push(node);
  }
  for (const [key, groups] of svgGroups) {
    const words = groups.slice(0, -1);
    wordGroups.set(key, words);
    groups[groups.length - 1].dataset.verseNumber = key;
    groups[groups.length - 1].classList.add("medallion");
    groups[groups.length - 1].removeAttribute("data-word-verse");
    const row = words.map((node,i) => {
      const token = key + ":" + (i+1);
      node.dataset.token = token;
      const partner = joinedWord() && token==="37:130:3" ? "37:130:4" : null;
      return {node,token,partner,end:orderOf(partner || token),score:0};
    });
    paintRows.push({key,row,mark:groups.at(-1),last:row.at(-1)?.token});
  }
  return page;
}
// Count a verse outside the visible SVG only on first use. The reference
// has 1Ã¢â‚¬â€œ128 words per verse. Never cache page-specific SVG geometry here.
let textWordCounts;
function wordCount(key) {
  if (wordGroups.has(key)) return wordGroups.get(key).length + Number(key === "37:130" && wordGroups.get(key).length===3);
  const index=ordinals.get(key);
  textWordCounts ??= new Uint8Array(allKeys.length);
  if (textWordCounts[index]) return textWordCounts[index];
  const [chapter, verse] = key.split(":").map(Number);
  const count=Quran.verses[key].trim().split(/\s+/u).filter(word => /\p{L}/u.test(word)).length
    - (verse === 1 && chapter !== 1 && chapter !== 9 ? 4 : 0)
    + Number(["2:181", "8:6", "13:37"].includes(key));
  textWordCounts[index]=count;
  return count;
}
function tokenOf(word) {
  const key = keyFrom(word);
  if (!validKey(key) || !Number.isInteger(word.word) || word.word < 1 || word.word > wordCount(key)) return null;
  return key + ":" + word.word;
}
function following(token) {
  const key = token.slice(0, token.lastIndexOf(":"));
  const n = Number(token.split(":")[2]);
  if (n < wordCount(key)) return key + ":" + (n + 1);
  const index = ordinals.get(key)+1;
  const next = allKeys[index];
  return next ? next + ":1" : null;
}
// The word just read belongs to the old page. The first word of the next
// page is a destination only, never evidence, a hint or a completed visit.
function nextPageAtEnd(key,token){
  if(token!==key+":"+wordCount(key))return null;
  const page=pageFor(key),pages=pageMap();
  if(page>=604 || pages[page]?.at(-1)!==key)return null;
  const first=pages[page+1]?.[0];
  return first && first===allKeys[ordinals.get(key)+1] ? {page:page+1,key:first} : null;
}
function followReadingPosition(allowDelay=false){
  if(!current)return false;
  const key=keyFrom(current);
  const turn=nextPageAtEnd(key,key+":"+current.word);
  if(turn && allowDelay && listener==="active" && window.deferReadingTurn){
    if(state.page!==turn.page-1)jump(turn.page-1,key,true);
    if(window.deferReadingTurn(turn,()=>followReadingPosition()))return false;
  }
  const page=turn?.page || pageFor(key),target=turn?.key || key;
  if(state.page!==page){jump(page,target,true);return true;}
  if(state.selection!==target){state.selection=target;refreshLabels();}
  return false;
}
function wordRect(node, name) {
  let shade=node.querySelector("."+name);
  if (!shade) {
    const box = node.getBBox();
    shade = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    for (const name of ["x", "y", "width", "height"]) shade.setAttribute(name, box[name]);
    shade.setAttribute("rx", 240);
    shade.classList.add(name);
    node.prepend(shade);
  }
  return shade;
}
function shadeWord(node, score) {
  if (!score) { node.querySelector(".memory-shade")?.remove(); return; }
  const shade=wordRect(node,"memory-shade");
  shade.setAttribute("fill", score < 0 ? "var(--skipped)" : "var(--incorrect)");
  shade.setAttribute("opacity", (isHidden() ? .17 : .055) + Math.abs(score) * (isHidden() ? .064 : .023));
}
// Commits and backup restores replace marks with a new array. Keep only
// one index per live large list, and avoid allocating it for small lists.
const bookmarkIndexes=new WeakMap();
function hasBookmark(key){
  const marks=state.marks;
  if(marks.length<=64)return marks.includes(key);
  let index=bookmarkIndexes.get(marks);
  if(!index){index=new Set(marks);bookmarkIndexes.set(marks,index);}
  return index.has(key);
}
let paintPending=false;
function paint() {
  window.printFollow?.();
  // Changes made while away from the reader need just one paint on return.
  paintPending=!panel.hidden;
  if(paintPending)return;
  paintPageRows(paintRows);
}
function paintPageRows(rows) {
  const w = practiceWords;
  const replay = listener==="active" && w.echo;
  const focus = tokenOf(current);
  const replayEnd = replay && orderOf(w.echoHint || replay);
  // A single global boundary keeps earlier pages visible even on a cache miss.
  const through = focus ? orderOf(w.through) : -1;
  const listening = listener === "active" || listener === "stopping";
  const masked = isHidden();
  const showErrors=listening && errorsByWord.size && (state.colorOmissions || state.colorReading);
  const feedback=token=>{
    const group=errorsByWord.get(token);
    let result="";
    if(group)for(const error of group.values()){
      const skip=isOmission(error.kind);
      if(skip?state.colorOmissions:state.colorReading)result=skip?"skip":"bad";
    }
    return result;
  };
  const maskMarks=masked && state.hideVerseMarks;
  for (const entry of rows) {
    const {key,row,mark,last}=entry;
    if(mark && (maskMarks || entry.concealed)){
      // Match the last printed word, including a hint or a masked replay.
      const end=entry.lastOrder ??= orderOf(last);
      const concealed=!!(maskMarks && (state.replayMask && replay && key===w.echoKey ?
        end>replayEnd : end>through && !w.hints.has(last) && !w.correct.has(last)));
      if(entry.concealed!==concealed){
        mark.classList.toggle("concealed-marker",concealed);
        entry.concealed=concealed;
      }
    }
    const marked = hasBookmark(key) || Boolean(state.notes[key]);
    for (const cell of row) {
      const {node,token,partner} = cell;
      const cursor = !!focus && (focus===token || focus===partner);
      const active = listening && cursor;
      const echo = !!replay && !cursor && (replay===token || replay===partner);
      const correct = w.correct.has(token) && (!partner || w.correct.has(partner));
      const hidden = masked && !cursor && !echo && (state.replayMask && replay && key===w.echoKey ?
        cell.end>replayEnd : cell.end>through && !correct && !w.hints.has(token));
      const color = active ? "here" : echo ? "echo" : listening ?
        (showErrors && (feedback(token) || (partner && feedback(partner)))) || (correct ? "right" : "") : "";
      // Only an explicit replay hint can uncover the gold marker early.
      const cover=!!(active && masked && state.replayMask && replay &&
        (!w.echoHint || orderOf(w.echoHint)<cell.end));
      const flags = Number(active) + 2*Number(hidden) + 4*Number(marked && !hidden) + 8*Number(echo) + 16*Number(cover);
      const previous = cell.flags;
      if (previous!==flags) {
        if((previous ^ flags) & 16){
          if(cover)wordRect(node,"gold-mask");
          else node.querySelector(".gold-mask")?.remove();
          node.classList.toggle("gold-covered",cover);
        }
        node.classList.toggle("reciting", active);
        node.classList.toggle("repeating", echo);
        node.classList.toggle("word-hidden", hidden);
        node.classList.toggle("verse-mark", marked && !hidden);
        cell.flags = flags;
      }
      if (cell.color!==color) node.dataset.feedback = cell.color = color;
      if (!state.colorReading && !state.colorOmissions && !cell.score) continue;
      const score = state.practice?.[token] || (partner && state.practice?.[partner]) || 0;
      const shade = (score < 0 ? state.colorOmissions : state.colorReading) ? score : 0;
      if (cell.score!==shade || (shade && cell.masked!==masked)) {
        shadeWord(node,shade);
        cell.score=shade;
        cell.masked=masked;
      }
    }
  }
}
function hint() {
  if (!isHidden()) return;
  window.finishReadingTurn?.();
  const w = practiceWords;
  if (state.replayMask && w.echo && listener==="active") {
    // Reveal just the next printed word here, never beyond the real boundary.
    let next=following(w.echoHint || w.echo);
    if(joinedWord() && next==="37:130:4")next=following(next);
    if(next && keyFrom(refOf(next))===w.echoKey && orderOf(next)<=orderOf(w.through)){
      w.echoHint=joinedWord() && next==="37:130:3"?"37:130:4":next;
      paint();
      return;
    }
    // Once the previous ayah's hidden tail is exhausted, the gold cover
    // belongs to a different ayah. Reveal that cover on this tap only.
    const revealGold=w.echoKey!==keyFrom(current);
    clearReplayView();
    paint();
    if(revealGold)return;
  }
  if (!w.first || (listener==="idle" && current && !pageMap()[state.page].includes(keyFrom(current)) &&
      nextPageAtEnd(keyFrom(current),tokenOf(current))?.page!==state.page))
    resetWords(state.selection || pageMap()[state.page][0]);
  let token = w.through ? following(w.through) : w.next;
  // A single SVG group represents both references in this ayah.
  if (joinedWord() && token==="37:130:4") token=following(token);
  const ref = refOf(token);
  const loading=reader.classList.contains("loading-page");
  if (!ref || (!loading && !wordGroups.has(keyFrom(ref))) || !pageMap()[state.page].includes(keyFrom(ref))) {
    notice("Ã™â€žÃ˜Â§ Ã˜ÂªÃ™Ë†Ã˜Â¬Ã˜Â¯ Ã™Æ’Ã™â€žÃ™â€¦Ã˜Â© Ã˜Â£Ã˜Â®Ã˜Â±Ã™â€° Ã™â€žÃ™â€žÃ˜ÂªÃ™â€žÃ™â€¦Ã™Å Ã˜Â­ Ã™â€¡Ã™â€ Ã˜Â§.");
    return;
  }
  if (!current) state.hintFrom ||= token;
  w.hints.add(token);
  if (joinedWord() && token === "37:130:3") w.hints.add("37:130:4");
  expose(joinedWord() && token === "37:130:3" ? "37:130:4" : token);
  w.locating = false;
  w.gap = null;
  if(!loading)paint();
  queueReaderSave();
  get("hint").setAttribute("aria-label","Ã˜ÂªÃ™â€žÃ™â€¦Ã™Å Ã˜Â­ Ã˜Â§Ã™â€žÃ™Æ’Ã™â€žÃ™â€¦Ã˜Â© Ã˜Â§Ã™â€žÃ˜ÂªÃ˜Â§Ã™â€žÃ™Å Ã˜Â©");
}
function isOmission(kind) {
  return ["omission", "omitted_word", "skipped_passage"].includes(kind);
}
// Recalculate from the pre-session value. Repeated position updates and
// suspected/confirmed/resolved transitions never multiply a single mistake.
function rescore(token) {
  if(!state.colorOmissions && !state.colorReading)return;
  const w = practiceWords;
  state.practice ||= {};
  if (!w.baseline.has(token)) w.baseline.set(token, state.practice[token] || 0);
  const before = w.baseline.get(token);
  const mistakes=errorsByWord.get(token);
  const omission=mistakes?isOmission([...mistakes.values()].at(-1).kind):before<0;
  if(omission?!state.colorOmissions:!state.colorReading)return;
  const score = mistakes ? (omission ? -1 : 1) *
    Math.min(8, Math.abs(before) + mistakes.size * 2)
    : before - (w.correct.has(token) ? Math.sign(before) : 0);
  if (score) state.practice[token] = score;
  else delete state.practice[token];
}
function resumeBoundary(w,anchor) {
  // Hints disclose words but grant no recitation credit. The two reference
  // positions printed together at 37:130 share a single visible boundary.
  if(joinedWord() && w.through==="37:130:3")return following("37:130:4");
  return w.through && w.through!==anchor ? following(w.through) : w.next;
}
// Only consider unobserved words before the first matched word. Count
// evidence at that first endpoint so later speech cannot pay for a skip.
function confirmReadingGap(w, event, previous, cursor, first, token) {
  const time = event.timeMs, voice = event.voiceMs;
  if (!Number.isFinite(time) || time <= w.heardAt) return null;
  const pending = previous?.pair && previous.expected === cursor ? previous : null;
  // Duplicating the second lock is neither a new match nor a new gap.
  if (pending && (time <= pending.time ||
      (token === pending.heard && first === token && pending.matches.length > 1))) {
    w.gap = pending;
    return null;
  }
  const continuing = pending && (following(pending.heard) === first ||
    (orderOf(first) >= orderOf(pending.start) && orderOf(first) <= orderOf(pending.heard) &&
     orderOf(token) > orderOf(pending.heard)));
  const start = continuing ? pending.start : first;
  let missing = 0;
  for (let t = cursor; t !== start; t = following(t)) {
    if (!t || ++missing > 3) return null;
    const verse = t.slice(0,t.lastIndexOf(":"));
    if (t.endsWith(":1") && orderOf(start) > orderOf(verse+":"+wordCount(verse))) return null;
  }
  const matches = continuing ? pending.matches.slice() : [];
  for (let t = continuing ? following(pending.heard) : first; t; t = following(t)) {
    matches.push(t);
    if (t === token) break;
  }
  // A single omission needs a fresh recognized successor, not a voice budget.
  // Keep this after the whole-verse check and never credit the missing word.
  if (missing === 1) return matches;

  if (pending && (!Number.isFinite(voice) || voice <= pending.voice)) {
    w.gap = pending;
    return null;
  }
  const short = w.shortGap;
  if (short && short.expected === cursor && orderOf(token) > orderOf(short.end)) return null;
  const pace = w.pace.length ? w.pace.reduce((a,b)=>a+b,0)/w.pace.length : 400;
  const minimum = Math.max(180,Math.min(800,pace)) / 2;
  // Freeze the evidence at the first lock. Later words strengthen the
  // context only. Reserve at least one speech frame before trusting a gap.
  const voiced = voice - w.voiceAt;
  let weak;
  if (continuing) {
    if (voice - pending.voice < minimum * (matches.length - pending.matches.length)) {
      w.gap = pending;
      return null;
    }
    weak = pending.weak;
  } else {
    if (!Number.isFinite(voice) || !Number.isFinite(w.voiceAt) ||
        voiced < minimum * (missing + matches.length - 1) + 20) {
      w.shortGap = {expected:cursor, end:token};
      return null;
    }
    weak = voiced < minimum * (missing + matches.length);
  }
  w.shortGap = null;
  if (matches.length < (weak ? 3 : 2)) {
    w.gap = {pair:true, expected:cursor, start, heard:token, time, voice, matches, weak};
    return null;
  }
  return matches;
}
// A weak endpoint is evidence of location, never credit for recitation.
// Keep only the last endpoint. Each next position must prove adjacency.
function followProvisional(w,previous,event,token,cursor,recognized) {
  const best=event.observed[0], time=event.timeMs, voice=event.voiceMs;
  const prior=previous?.cursor===cursor ? previous : null;
  if(!Number.isFinite(time) || !Number.isFinite(voice) ||
     !Number.isFinite(best.per) || best.per<0 || best.per>.25 ||
     !(best.per===0 || best.confidence>=.6) ||
     event.observed.some(x=>x!==best && x.per!=null && x.per<=best.per && tokenOf(x.word)!==token))return null;
  // A rolling decoder can report the same endpoint several times.
  // Never count the duplicate as either confirmation.
  if(prior && prior.token===token && time>=prior.time && voice>=prior.voice){
    w.trail={...prior,time,voice};
    return null;
  }
  if(!(time>(prior ? prior.time : w.heardAt)) ||
     !(voice-(prior ? prior.voice : w.voiceAt)>=20))return null;
  if(!prior){
    if(recognized || token!==cursor)return null;
  }else if(token!==following(prior.token) || keyFrom(best.word)!==prior.key)return null;
  // Preserve the ordinary single-miss path and never cross a whole ayah.
  if(recognized && prior?.recognized)return prior.token;
  w.trail={cursor,token,key:keyFrom(best.word),time,voice,recognized};
  return null;
}
function engineEvent(raw) {
  const event = parse(raw);
  if (window.exam?.capturing()) {window.exam.event(event);return;}
  if (listener !== "active" && listener !== "stopping") return;
  const w = practiceWords;
  // Only consecutive position packets may bridge a missing observation.
  // An intervening checker update does not break that sequence.
  const gap = w.gap, trail = w.trail;
  if (event.type === "position") {
    w.gap = null;
    w.trail = null;
  }
  if (event.type === "position" && event.withdrawn?.length) {
    for (const ref of event.withdrawn) {
      const token = tokenOf(ref);
      if (w.evidence.delete(token)) w.retryable.add(token);
      if (token && w.correct.delete(token)) rescore(token);
    }
    w.gap = null;
    paint();
  }
  if (event.type === "position" && w.free && event.state === "lost") {
    w.resuming=!!current;
    // Wait for the expected word, even if the recognizer reacquires a
    // different reading of the same phrase after silence.
    w.gap = null;
    return;
  }
  // A word can be acoustically exact but occur in several places. On
  // resumption we already know which occurrence follows the gold word.
  // This exception never applies to an omission or to initial location.
  if(event.type==="position" && event.state==="ambiguous" && current && w.next &&
      (w.resuming || (Number.isFinite(w.heardAt) && event.timeMs-w.heardAt>=2500)) &&
      !event.hold && !event.spanHold && !event.withdrawn?.length && !event.relocated){
    const expected=event.observed?.find(x=>x.per===0 && tokenOf(x.word)===w.next &&
      (!x.span || (tokenOf(x.span.start)===w.next && tokenOf(x.span.end)===w.next)));
    // After a breath, an ambiguous word may fit the ayah being repeated
    // just as well as the next opening. Silence alone cannot break that tie.
    if(expected?.word.word===1 && (w.replay || event.observed.some(x=>
      x.per===0 && keyFrom(x.word)===keyFrom(current))))return;
    if(expected){event.state="locked";event.observed=[expected];}
  }
  // Other ambiguous candidates need a separate locked confirmation.
  if(event.type==="position" && event.state==="ambiguous" && current &&
      !event.hold && !event.spanHold && !event.withdrawn?.length && !event.relocated){
    const next=resumeBoundary(w,tokenOf(current));
    const candidate=event.observed?.[0];
    if(next && candidate?.per===0 && candidate.word?.surah===current.surah){
      const heard=tokenOf(candidate.word);
      if(heard && (heard===next || heard===following(next)))
        w.gap={expected:w.next,heard};
    }
    return;
  }
  if (event.type === "position" && event.state === "locked" && event.observed?.length) {
    const best = event.observed[0];
    const token = tokenOf(best.word);
    if (!token || event.hold || event.spanHold) return;
    const key = keyFrom(best.word);
    const relocatedTo = event.relocated && tokenOf(event.relocated.to);
    let relocation = event.relocated && tokenOf(event.relocated.from) !== relocatedTo;
    const spanStart = tokenOf(best.span?.start);
    const aligned = spanStart && tokenOf(best.span?.end)===token && orderOf(spanStart)<=orderOf(token);
    const exactSpan = best.per === 0 && aligned;
    if (w.free && w.locating && !current && !w.through) {
      w.first = w.next = exactSpan && best.span.start.surah===best.word.surah &&
        orderOf(spanStart)<=orderOf(token) ? spanStart : token;
      w.locating = false;
      w.gap = null;
    }
    const steps = [];
    const position = orderOf(token);
    if (!current && position<orderOf(w.first)) return;
    const lowError = Number.isFinite(best.per) && best.per>=0 && best.per<=.15;
    const clear = best.per===0 || ((best.per==null || lowError) && best.confidence>=.8);
    const usable = clear || (best.per==null ? best.confidence>=.45 : lowError && best.confidence>=.6);
    // Gold is the last spoken word. A hint can move the visible boundary
    // farther without granting credit. Resume just after that boundary.
    const anchor = tokenOf(current);
    const resumeAt = resumeBoundary(w,anchor);
    // Gold is already complete. A lock on its successor is sufficient
    // even at a verse boundary. No prefix or later word is required.
    const recognized=anchor && usable && !event.withdrawn?.length &&
      (lowError || best.confidence>=.6) && (!best.span || aligned);
    const direct=recognized && token===w.next;
    const oneMiss=recognized && w.next && token===following(w.next);
    // A late lock on word two must not sneak through single-omission recovery.
    if(anchor && key!==keyFrom(current) && position>orderOf(anchor) &&
        Number.isFinite(event.timeMs) && Number.isFinite(w.heardAt) && event.timeMs<=w.heardAt)return;
    if(anchor && token===w.next && best.word.word===1){
      // Keep the opening concealed. Only subsequent independent endpoints
      // can establish progress in this ayah after an uncertain opening.
      if(!usable && resumeAt===token && !event.relocated && !event.withdrawn?.length &&
         (!event.expected || tokenOf(event.expected)===token) && (!best.span || aligned) &&
         best.word.surah===current.surah){
        followProvisional(w,trail,event,token,resumeAt,false);
        return;
      }
      // A rolling recognition window may still describe the previous
      // ayah. Neither old audio nor a weak replay endpoint establishes
      // the new opening. A fresh isolated lock or the next word still
      // works immediately, without requiring the reader to repeat gold.
      const competing=event.observed.some(x=>x!==best && x.word &&
        keyFrom(x.word)===keyFrom(current) && x.per!=null && x.per<=(best.per??.15));
      const overlap=spanStart && spanStart!==token;
      if(!direct || competing || (overlap && event.expected && tokenOf(event.expected)!==token) ||
          (w.replay && (!clear || overlap)))return;
      // If a weak rolling window could still be the end of the old ayah,
      // require fresh evidence. A duplicate packet is not a second hearing.
      if(overlap && !clear && !(gap?.opening===token && gap.start===spanStart &&
          Number.isFinite(event.timeMs) && event.timeMs>gap.time)){
        w.gap={opening:token,start:spanStart,time:event.timeMs};
        return;
      }
    }
    // A relock after a breath can point directly at the first hidden word,
    // or at the second after one omission. Do not accept a remote relocation
    // or use an overlapping replay window to justify a longer jump.
    if(relocation && current && resumeAt && (current.surah===best.word.surah ||
        ((best.per===0 || direct || oneMiss) && best.word.surah===current.surah+1 && best.word.ayah===1)) &&
        !event.withdrawn?.length && (relocatedTo===token || (exactSpan && relocatedTo===spanStart))){
      const start=exactSpan && orderOf(spanStart)<position ? spanStart : token;
      if(direct || start===resumeAt || following(resumeAt)===start ||
          (clear && (token===resumeAt || token===following(resumeAt))))relocation=false;
    }
    const compatible=!event.expected || tokenOf(event.expected)===token || tokenOf(event.expected)===w.next;
    // Long-gap evidence cannot confirm itself via the single-word retry path.
    const continuous = usable && !event.withdrawn?.length && !relocation && gap && !gap.pair && gap.expected===w.next;
    const completeSpan=exactSpan && spanStart!==token && best.span.start.surah===best.word.surah;
    const exactRun=completeSpan && !relocation;
    const supportsPrevious = continuous && (following(gap.heard)===token ||
      (exactRun && following(gap.heard)===spanStart));
    const repeated = position <= orderOf(w.through);
    const earlier = position <= orderOf(anchor);
    // Replay is anchored to the gold word, never to the last blue word.
    // Repeating in steps cannot walk the reader back across more ayahs.
    const anchorIndex=earlier ? ordinals.get(keyFrom(current)) : -1;
    if(earlier && ordinals.get(key)!==anchorIndex &&
        (ordinals.get(key)+1!==anchorIndex || current.word>(joinedWord()?replayLimits:classicLimits)[anchorIndex])){
      if(w.echo){clearReplayView();paint();}
      w.replay=null;
      return;
    }
    const local=!current || keyFrom(current)===key ||
      Math.abs(pageFor(key)-pageFor(keyFrom(current)))<=1;
    if (current && best.word.surah!==current.surah) {
      // Earlier pages are replay only. Do not treat another chapter after
      // a relock as a continuation of the current recitation.
      if (earlier) {
        if(!w.free || !local || !clear || relocation)return;
      } else {
        const opening=best.word.surah+":1:1";
        if (relocation || !local || best.word.surah!==current.surah+1) return;
        const explicit=exactRun && spanStart===opening;
        const corroborated=supportsPrevious && (gap.heard===opening || gap.prior?.includes(opening));
        const missedOpening=resumeAt===opening && best.word.ayah===1 && (clear || oneMiss) &&
          (token===following(opening) || (exactRun && spanStart===following(opening)));
        if(!explicit && !corroborated && !missedOpening && !w.hints.has(opening)){
          if(token!==opening)return;
          if(w.next!==opening && !(resumeAt && following(resumeAt)===opening && clear)){
            if(usable && !event.withdrawn?.length)w.gap={expected:w.next,heard:token};
            return;
          }
        }
      }
    }
    // Tilawa can re-lock on a repeated phrase and then report a span
    // straddling the saved word, with no event for the next word alone.
    // Track the replay privately. It must never change the reading boundary.
    if (earlier && (w.free || position>=orderOf(w.first))) {
      if (clear || (lowError && best.confidence>=.6)) {
        if(token!==anchor && (best.per===0 || lowError))w.replay=token;
        // Audio timestamps distinguish a genuinely repeated word from the
        // same position packet being delivered twice.
        const timed=Number.isFinite(event.timeMs);
        if(listener==="active" && (w.heard!==token || (timed && event.timeMs>w.heardAt))){
          // Repeating just the final gold word produces no blue cursor,
          // but it is still a replay for the next opening's evidence.
          if(token===anchor && w.heard===token && best.word.word===wordCount(key))w.replay=token;
          w.shortGap=null;
          w.voiceAt=event.voiceMs;
          w.heard=token;
          w.heardAt=timed?event.timeMs:null;
          if(typeof readingAdvanced==="function")readingAdvanced();
          showRepeat(token,key,anchor);
        }
      }
      w.gap = null;
    }
    if(earlier && typeof rememberRecording==="function" && best.per===0 && !relocation)
      rememberRecording(key,key);
    // A skipped word remains individually retryable without moving the anchor.
    const missed=earlier && position>=orderOf(w.first) && !w.evidence.has(token);
    if (earlier && !(best.per===0 && !relocation &&
        (!best.span || spanStart===token) &&
        (missed || w.retryable.has(token) || [...w.pending.values()].some(item=>item.token===token)))) return;
    let cursor = repeated || token===w.next ? token : resumeAt;
    if (!cursor) return;
    if (!current && cursor!==token && Number(cursor.split(":")[0])!==best.word.surah) return;
    let confirmed=null;
    if(current && !earlier && !repeated && local && compatible && !event.relocated &&
        !event.withdrawn?.length && (!best.span || aligned) && best.word.surah===current.surah &&
        (trail || (!usable && token===cursor))){
      confirmed=followProvisional(w,trail,event,token,cursor,recognized);
      if(confirmed){
        steps.push(confirmed);
        cursor=token;
      }else if(w.trail && recognized && token!==following(resumeAt) && !exactRun){
        return;
      }
    }
    if(current && !earlier && !usable)return;
    const stable=local && compatible && lowError && aligned && !event.withdrawn?.length;
    // A weak verse opening can be confirmed by a fresh lock on the same
    // word after a breath. Re-delivery of one timestamp is not new audio.
    const reaffirmed=stable && continuous && gap.heard===token && gap.start===spanStart &&
      Number.isFinite(gap.time) && Number.isFinite(event.timeMs) && event.timeMs>gap.time;
    const confirms=supportsPrevious || reaffirmed || (local && continuous && gap.heard===token && clear);
    // Direct matches and exact spans covering the expected word proceed
    // immediately. A recovery must account for every uncovered word.
    let recovered=!!confirmed;
    const confirmsExpected = supportsPrevious && gap.heard === cursor;
    if (current && !earlier && !confirmsExpected && position > orderOf(cursor)) {
      const start = completeSpan ? spanStart : token;
      if (orderOf(start) > orderOf(cursor)) {
        if (!recognized || !local || !compatible ||
            (event.relocated && relocatedTo !== token && relocatedTo !== start)) return;
        const matches = confirmReadingGap(w,event,gap,cursor,start,token);
        if (!matches) return;
        steps.push(...matches.slice(0,-1));
        cursor=token;
        recovered=true;
      }
    }
    if(current && !earlier && relocation && !recovered)return;
    const overlaps = w.replay && anchor && spanStart && tokenOf(best.span?.end)===token &&
      best.span.start.surah===current.surah && orderOf(spanStart)<=orderOf(anchor);
    // A slightly imperfect match can locate the endpoint of a resumed
    // phrase. Do not score intermediate words as correct on this evidence.
    // Rolling windows routinely start before the cursor, even without a replay.
    const resumed = overlaps && !earlier && (w.free || orderOf(spanStart)>=orderOf(w.first)) &&
      compatible &&
      (exactSpan || (Number.isFinite(best.per) && best.per>=0 && best.per<=.15 && best.confidence>=.6));
    if (resumed && local && cursor!==token && (!exactSpan || relocation)) cursor=token;
    // Two observed words can arrive in a single span. Credit only its
    // explicit overlap with the unread text, never the gap before it.
    if ((exactRun || recovered) && orderOf(cursor)<position) {
      if(orderOf(spanStart)>orderOf(cursor)){
        if(confirms && gap.prior)
          steps.push(...gap.prior.filter(t=>orderOf(t)<orderOf(spanStart)));
        if(supportsPrevious && following(gap.heard)===spanStart)steps.push(gap.heard);
        cursor=spanStart;
      }
      while (cursor && cursor !== token) {
        steps.push(cursor);
        cursor = following(cursor);
      }
    }
    if (cursor !== token) {
      if (steps.length || relocation || !usable || event.withdrawn?.length) return;
      if (confirms) {
        if (gap.prior) steps.push(...gap.prior);
        if (supportsPrevious) steps.push(gap.heard);
      } else if (!local || (!clear && !oneMiss)) {
        // Keep only a possible single omission for the following packet.
        w.gap={expected:w.next,heard:token,start:stable?spanStart:null,time:event.timeMs};
        return;
      }
    }
    // Acquisition has no anchor. During continuous recitation, don't expose
    // an uncertain opening until the next word corroborates it.
    if (current && !earlier && best.word.word===1 && !direct && !oneMiss && !clear && !reaffirmed && !recovered) {
      if (usable && !relocation) w.gap={expected:w.next,heard:token,prior:steps,
        start:stable?spanStart:null,time:event.timeMs};
      return;
    }
    if (!earlier) w.gap = null;
    steps.push(token);
    for (const step of steps) {
      const blockers = [...w.pending].filter(([,item]) => item.token === step);
      // A direct, clean repetition can correct a single word without a run-up.
      // A span that merely crosses a confirmed mistake cannot clear it.
      w.evidence.add(step);
      const retry = step === token && repeated && best.per === 0 && !relocation &&
        (!best.span || spanStart === token) && blockers.every(([id]) =>
          ["omission","omitted_word","substitution","wrong_word"].includes(liveErrors.get(id)?.kind));
      if (blockers.length && retry) {
        for (const [id] of blockers) {
          w.pending.delete(id);
          removeLiveError(id);
          state.errors = state.errors.filter(e=>e.id!==id);
        }
      } else if (blockers.length) continue;
      w.retryable.delete(step);
      w.correct.add(step);
      rescore(step);
    }
    // A single locked phrase can straddle a page boundary. Include only
    // pages with actual evidence, never pages jumped over by a relocation.
    if(steps.length>1 || earlier){
      let previousKey=earlier?null:key;
      for(const step of steps){
        const verse=step.slice(0,step.lastIndexOf(":"));
        if(verse!==previousKey)visited.add(pageFor(verse));
        previousKey=verse;
      }
    }
    if (earlier) {
      // Correct the historical error without moving the visible cursor,
      // changing the page, or changing what the next word must be.
      paint();
      queueReaderSave();
      return;
    }
    clearReplayView();
    w.trail=null;
    w.resuming=false;
    if (direct && !w.shortGap && !w.replay && w.heard===anchor && Number.isFinite(event.voiceMs)) {
      const elapsed=event.voiceMs-w.voiceAt;
      if (elapsed>=100 && elapsed<=1200) {
        w.pace.push(elapsed);
        if (w.pace.length>20) w.pace.shift();
      }
    }
    w.shortGap=null;
    w.voiceAt=event.voiceMs;
    w.heard=token;
    w.heardAt=Number.isFinite(event.timeMs)?event.timeMs:null;
    w.replay = null;
    w.next = following(token);
    if(typeof rememberRecording==="function")rememberRecording(exactSpan && !relocation && orderOf(spanStart)<=position ? keyFrom(best.span.start) : key,key);
    remember(best.word);
    if(typeof readingAdvanced==='function')readingAdvanced();
    queueReaderSave();
    const page = pageMap()[state.page].includes(key) ? state.page : pageFor(key);
    visited.add(page);
    if(window.queueGoalProgress && !panel.hidden)window.queueGoalProgress();
    if(!followReadingPosition(true))paint();
    return;
  }
  if (event.type !== "checker") return;
  const token = tokenOf(event.location);
  if (!token || typeof event.id !== "string" || !event.id) return;
  const key = keyFrom(event.location);
  const id = sessionId + "/" + event.id;
  if (id.length > 120) return;
  if (event.state === "suspected" || event.state === "confirmed") {
    if (w.locating) return;
    const chapter=current?.surah || Number(w.first?.split(":")[0]);
    if (chapter && chapter!==event.location.surah && !w.evidence.has(token))return;
    const rawKind=event.class || event.errorClass;
    const kind=errorKinds.has(rawKind)?rawKind:"other";
    const prior=liveErrors.get(id);
    if(prior && prior.key===key && prior.word===event.location.word &&
        (event.state==="suspected" || prior.kind===kind))return;
    const at = w.pending.get(id)?.at ?? (Number.isSafeInteger(event.timeMs) && event.timeMs >= 0
      ? event.timeMs : host?.audioTime?.() || 0);
    w.pending.set(id, {token, at});
    if (w.correct.delete(token)) rescore(token);
    if (event.state === "suspected") { paint(); return; }
    const mistake={id,key,word:event.location.word,at,recording:host?.recordingId?.() || "",kind,date:Date.now()};
    if(prior){
      removeLiveError(id);
      rescore(prior.key+":"+prior.word);
    }
    liveErrors.set(id,mistake);
    if(!errorsByWord.has(token))errorsByWord.set(token,new Map());
    errorsByWord.get(token).set(id,mistake);
    state.errors=[...state.errors.filter(error=>error.id!==id),mistake].slice(-ERROR_LIMIT);
    notice(describeError(mistake));
  } else if (event.state === "resolved" || event.state === "uncertain") {
    const prior=liveErrors.get(id);
    if(!prior && !w.pending.has(id) && !w.evidence.has(token))return;
    w.pending.delete(id);
    removeLiveError(id);
    if(prior && (prior.key!==key || prior.word!==event.location.word))rescore(prior.key+":"+prior.word);
    state.errors = state.errors.filter(error => error.id !== id);
    if (event.state === "resolved" && w.evidence.has(token) &&
        ![...w.pending.values()].some(item => item.token === token)) {
      w.correct.add(token);
      if (token === w.next) {
        w.next = following(token);
        remember(event.location);
      }
    }
  } else return;
  rescore(token);
  queueReaderSave();
  paint();
}
