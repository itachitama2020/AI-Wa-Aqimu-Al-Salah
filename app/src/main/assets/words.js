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
  w.replayedAnchor=null;
  w.trail=null;
  w.voiceAt=0;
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

function beginWordTracking(free) {
  const w = practiceWords;
  const anchor = tokenOf(current);
  clearReplayView();
  w.heard=w.heardAt=null;
  w.replayedAnchor=null;
  w.trail=null;
  w.voiceAt=0;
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
// Measure from the gold cursor, never from a hint, replay or rejected lock.
function withinForwardStep(anchor, token) {
  // Up to two missing words: from 10 accept 11, 12 or 13, never 14.
  let cursor = anchor;
  for (let skipped = 0; skipped <= 2; skipped++) {
    cursor = following(cursor);
    if (!cursor) return false;
    if (cursor === token) return true;
  }
  return false;
}
function engineEvent(raw) {
  const event = parse(raw);
  if (window.exam?.capturing()) {window.exam.event(event);return;}
  if (listener !== "active" && listener !== "stopping") return;
  const w = practiceWords;
  if (event.type === "position") {
    if (event.state !== "locked") return;
    const best = event.observed?.[0];
    const word = best?.word;
    const token = word && tokenOf(word);
    if (!token) return;
    const key = keyFrom(word);
    const anchor = tokenOf(current);
    if (!anchor) {
      w.first = token;
      if (w.through && keyFrom(refOf(w.through)) !== key) {
        w.through = null;
        w.hints.clear();
      }
    } else if (orderOf(token) <= orderOf(anchor)) {
      if (token !== anchor && !replayWithinThree(anchor,token)) {
        if (w.echo) { clearReplayView(); paint(); }
        return;
      }
      // Duplicate packets must not keep restarting the delayed page turn.
      if (w.heard === token && (token === anchor || token === w.echo) &&
          (!Number.isFinite(event.timeMs) || event.timeMs <= w.heardAt)) return;
      w.heard = token;
      w.heardAt = event.timeMs;
      if (typeof readingAdvanced === "function") readingAdvanced();
      if (token !== anchor) w.replayedAnchor = anchor;
      showRepeat(token,key,anchor);
      return;
    } else if (!withinForwardStep(anchor, token)) {
      return;
    } else if (word.word === 1 && token === following(anchor)) {
      // An old rolling window during replay must not expose the next opening.
      // A new lock on the opening itself still advances immediately.
      const start = best.span?.start && tokenOf(best.span.start);
      if ((Number.isFinite(w.heardAt) && Number.isFinite(event.timeMs) && event.timeMs <= w.heardAt) ||
          (w.replayedAnchor === anchor && start && orderOf(start) <= orderOf(anchor) &&
            (!event.expected || tokenOf(event.expected) !== token))) return;
    }
    clearReplayView();
    w.replayedAnchor = null;
    w.heard = token;
    w.heardAt = event.timeMs;
    w.locating = false;
    current = word;
    state.lastWord = token;
    delete state.hintFrom;
    w.next = following(token);
    expose(token);
    // Only the actual locked endpoint counts toward goals, never a skipped passage.
    w.evidence.add(token);
    if (![...w.pending.values()].some(item=>item.token===token)) {
      w.correct.add(token);
      rescore(token);
    }
    if(typeof rememberRecording==="function")rememberRecording(key,key);
    if(typeof readingAdvanced==="function")readingAdvanced();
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
  if (event.state === "confirmed") {
    const rawKind=event.class || event.errorClass;
    const kind=errorKinds.has(rawKind)?rawKind:"other";
    const prior=liveErrors.get(id);
    if(prior && prior.key===key && prior.word===event.location.word &&
        prior.kind===kind)return;
    const at = w.pending.get(id)?.at ?? (Number.isSafeInteger(event.timeMs) && event.timeMs >= 0
      ? event.timeMs : host?.audioTime?.() || 0);
    w.pending.set(id, {token, at});
    if (w.correct.delete(token)) rescore(token);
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
    }
  } else return;
  rescore(token);
  queueReaderSave();
  paint();
}
