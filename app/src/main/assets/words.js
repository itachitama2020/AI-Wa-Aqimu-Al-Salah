"use strict";

// Tilawa ref-v3 is one-based. V4 has one final numbered medallion per verse.
// The last two reference tokens of 37:130 share one printed group.
const practiceWords = {
  next: null, first: null, correct: new Set(), baseline: new Map(),
  pending: new Map(), hints: new Set()
};
function resetWords(key) {
  const w = practiceWords;
  w.next = w.first = (validKey(key) ? key : pageMap()[state.page][0]) + ":1";
  w.correct.clear();
  w.baseline.clear();
  w.pending.clear();

  w.hints.clear();
  liveErrors.clear();
  revealed.clear();
  current = null;
}
function mapWords(content, directory) {
  svgGroups = new Map();
  wordGroups = new Map();
  if (directory === "hafs") {
    for (const node of content.querySelectorAll('[id^="verse-"]')) {
      const key = allKeys[Number(node.id.slice(6)) - 1];
      if (key) { node.dataset.wordVerse = key; svgGroups.set(key, [node]); }
    }
    return;
  }
  for (const node of content.querySelectorAll("[data-word-verse]")) {
    const key = node.dataset.wordVerse;
    if (!svgGroups.has(key)) svgGroups.set(key, []);
    svgGroups.get(key).push(node);
  }
  for (const [key, groups] of svgGroups) {
    const words = groups.slice(0, -1);
    wordGroups.set(key, words);
    groups[groups.length - 1].classList.add("medallion");
    groups[groups.length - 1].removeAttribute("data-word-verse");
    words.forEach((node, i) => node.dataset.token = key + ":" + (i + 1));
  }
}
function wordCount(key) {
  if (wordGroups.has(key)) return wordGroups.get(key).length + Number(key === "37:130");
  const [chapter, verse] = key.split(":").map(Number);
  return Quran.verses[key].trim().split(/\s+/u).filter(word => /\p{L}/u.test(word)).length
    - (verse === 1 && chapter !== 1 && chapter !== 9 ? 4 : 0)
    + Number(["2:181", "8:6", "13:37"].includes(key));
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
  let index = ordinals.get(key)+1;
  while(index<allKeys.length && !reviewContains(allKeys[index])) index++;
  const next = allKeys[index];
  return next ? next + ":1" : null;
}
function shadeWord(node, score) {
  let shade = node.querySelector(".memory-shade");
  if (!score) { shade?.remove(); return; }
  if (!shade) {
    const box = node.getBBox();
    shade = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    for (const name of ["x", "y", "width", "height"]) shade.setAttribute(name, box[name]);
    shade.setAttribute("rx", 240);
    shade.classList.add("memory-shade");
    node.prepend(shade);
  }
  shade.setAttribute("fill", score < 0 ? "var(--skipped)" : "var(--incorrect)");
  shade.setAttribute("opacity", (isHidden() ? .17 : .055) + Math.abs(score) * (isHidden() ? .064 : .023));
}
function paint() {
  const w = practiceWords;
  const focus = tokenOf(current);
  const errors = new Map([...liveErrors.values()].map(err=>[err.key+":"+err.word,err]));
  for (const [key, groups] of svgGroups) {
    const marked = state.marks.includes(key) || Boolean(state.notes[key]);
    for (const node of groups) {
      const token = node.dataset.token;
      if (!token) continue;
      const compound = token === "37:130:3";
      const ids = compound ? [token, "37:130:4"] : [token];
      const seen = reviewContains(key) && ids.every(id => reviewHint(id) || w.correct.has(id) || w.hints.has(id));
      const hidden = isHidden() && !seen;
      const score = ids.map(id => state.practice?.[id] || 0).find(Boolean) || 0;
      const mistake = ids.map(id=>errors.get(id)).find(Boolean);
      const color = mistake ? (isOmission(mistake.kind) ? "skip" : "bad")
        : ids.includes(focus) ? "here" : ids.every(id => w.correct.has(id)) ? "right" : "";
      if (node.dataset.feedback !== color) node.dataset.feedback = color;
      node.classList.toggle("word-hidden", hidden);
      node.classList.toggle("verse-mark", marked && !hidden);
      shadeWord(node, score);
    }
  }
}
function hint() {
  if (!isHidden()) return;
  const w = practiceWords;
  const keys = pageMap()[state.page];
  if (!w.first) resetWords(state.selection || keys[0]);
  let ready = false;
  for (const key of keys) {
    for (const node of wordGroups.get(key) || []) {
      const token = node.dataset.token;
      if (token === w.next || (token === "37:130:3" && w.next === "37:130:4")) ready = true;
      if (!ready || !reviewContains(key) || reviewHint(token) || w.hints.has(token)) continue;
      w.hints.add(token);
      if (token === "37:130:3") w.hints.add("37:130:4");
      paint();
      get("hint").setAttribute("aria-label","تلميح الكلمة التالية");
      return;
    }
  }
  notice("لا توجد كلمة أخرى للتلميح هنا.");
}
function isOmission(kind) {
  return ["omission", "omitted_word", "skipped_passage"].includes(kind);
}
// Recalculate from the pre-session value. Repeated position updates and
// suspected/confirmed/resolved transitions never multiply a single mistake.
function rescore(token) {
  const w = practiceWords;
  state.practice ||= {};
  if (!w.baseline.has(token)) w.baseline.set(token, state.practice[token] || 0);
  const before = w.baseline.get(token);
  const mistakes = [...liveErrors.values()].filter(err => err.key + ":" + err.word === token);
  const score = mistakes.length ? (isOmission(mistakes[mistakes.length - 1].kind) ? -1 : 1) *
    Math.min(8, Math.abs(before) + mistakes.length * 2)
    : before - (w.correct.has(token) ? Math.sign(before) : 0);
  if (score) state.practice[token] = score;
  else delete state.practice[token];
}
function engineEvent(raw) {
  const event = parse(raw);
  const w = practiceWords;
  if(event.type==="position" && event.withdrawn?.length) {
    for(const ref of event.withdrawn){
      const token=tokenOf(ref);
      if(!token || !w.correct.delete(token)) continue;
      rescore(token);
      if(token===tokenOf(current))current=null;
      if(!w.free && !w.pending.size && !w.rewound)w.next=token;
      w.rewound=true;
    }
    w.rewound=false;
    paint();
  }
  if (event.type === "position" && w.free && event.state === "lost") {
    w.locating = true;
    return;
  }
  if (event.type === "position" && event.state === "locked" && event.observed?.length) {
    const best = event.observed[0];
    const token = tokenOf(best.word);
    if (!token) return;
    const key = keyFrom(best.word);
    if (!reviewContains(key) || event.hold || event.spanHold) return;
    const relocation = event.relocated && tokenOf(event.relocated.from) !== tokenOf(event.relocated.to);
    if (w.free && (w.locating || relocation)) {
      // The engine, not the displayed page, supplies the starting point.
      // Do not award earlier words when the first match starts mid-verse.
      // A locked position has already passed the tracker’s confidence and ambiguity tests.
      const start = tokenOf(best.span?.start);
      w.first = w.next = best.per===0 && start && tokenOf(best.span?.end)===token &&
        reviewContains(keyFrom(best.span.start)) ? start : token;
      w.locating = false;
      w.hints.clear();
      current = null;

    }
    if (!w.first) resetWords(state.selection || pageMap()[state.page][0]);
    // Only perfect contiguous evidence can fill an initial lock spanning multiple words.
    let cursor = w.next;
    const steps = [];
    const start = tokenOf(best.span?.start);
    if (cursor && best.per === 0 && (start === cursor || w.correct.has(start)) &&
        tokenOf(best.span?.end) === token) {
      while (cursor && cursor !== token && steps.length < 80) {
        steps.push(cursor);
        cursor = following(cursor);
      }
    }
    if (cursor !== token) return;

    steps.push(token);
    for (const step of steps) {
      const blockers = [...w.pending].filter(([,item]) => item.token === step);
      if(blockers.length){
        // Only new direct evidence for this exact word can recover a confirmed gap.
        if(step!==token || best.per!==0 || blockers.some(([id])=>!liveErrors.has(id))) break;
        for(const [id] of blockers){
          w.pending.delete(id);
          liveErrors.delete(id);
        }
      }
      w.correct.add(step);
      w.next = following(step);
      rescore(step);
    }
    if (!w.correct.has(token)) { paint(); return; }
    current = best.word;
    const page = pageMap()[state.page].includes(key) ? state.page : pageFor(key);
    visited.add(page);
    if (state.page !== page) jump(page, key, true);
    else {
      if(state.selection!==key){state.selection=key;refreshLabels();}
      paint();
    }
    return;
  }
  if (event.type !== "checker") return;
  const token = tokenOf(event.location);
  if (!token || typeof event.id !== "string" || !event.id) return;
  const key = keyFrom(event.location);
  if (!reviewContains(key))return;
  const id = sessionId + "/" + event.id;
  if (id.length > 120) return;
  if (event.state === "suspected" || event.state === "confirmed") {
    const at = w.pending.get(id)?.at ?? (Number.isSafeInteger(event.timeMs) && event.timeMs >= 0
      ? event.timeMs : host?.audioTime?.() || 0);
    w.pending.set(id, {token, at});
    if (w.correct.has(token)) {
      w.next = token;
      let rewind = token;
      while (rewind && w.correct.delete(rewind)) {
        rescore(rewind);
        rewind = following(rewind);
      }
      current = null;
    }
    if (event.state === "suspected") { paint(); return; }
    const kind = event.class || event.errorClass;
    const mistake = {id, key, word:event.location.word, at, recording:host?.recordingId?.() || "",
      kind: typeof kind === "string" ? kind.slice(0, 120) : "",
      expected: typeof event.expected === "string" ? event.expected.slice(0, 200) : "", date:Date.now()};
    liveErrors.set(id, mistake);
    state.errors = [...state.errors.filter(error => error.id !== id), mistake];
    notice(describeError(isHidden() ? {...mistake, expected:""} : mistake));
  } else if (event.state === "resolved" || event.state === "uncertain") {
    w.pending.delete(id);
    liveErrors.delete(id);
    state.errors = state.errors.filter(error => error.id !== id);
    if (event.state === "resolved" && token === w.next &&
        ![...w.pending.values()].some(item => item.token === token)) {
      w.correct.add(token);
      w.next = following(token);
      current = event.location;
    }
  } else return;
  rescore(token);
  save();
  paint();
}
