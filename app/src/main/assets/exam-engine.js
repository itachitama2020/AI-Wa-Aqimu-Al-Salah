"use strict";

// Question coordinates match Tilawa ref-v3 (1-based within each ayah).
// The deck is transient: caller advances through it once without replacement.
(() => {
  const normalize = text => text.replace(/[\p{M}\u0640\u06e5\u06e6\s]/gu, "")
    .replace(/[ٱأإآ]/gu,"ا").replace(/ى/gu,"ي");
  const splitAfter = new Set(["2:181", "8:6", "13:37"]);

  function words(key) {
    if (!validKey(key)) return [];
    const parts = Quran.verses[key].trim().split(/\s+/u);
    const [surah, ayah] = key.split(":").map(Number);
    if (ayah === 1 && surah !== 1 && surah !== 9) parts.splice(0,4);
    const result = [];
    function add(text, joined = false) {
      const word = result.length + 1;
      result.push({key, word, text, token:key + ":" + word, joined});
    }
    let prefix = "";
    for (const part of parts) {
      // Pause signs aren't spoken words. Keep them with the original text.
      if (!/\p{L}/u.test(part)) {
        if (result.length) result[result.length-1].text += " " + part;
        else prefix += part + " ";
        continue;
      }
      // In three places the printed بعدما is two recognition positions.
      if (splitAfter.has(key) && normalize(part) === "بعدما") {
        const cut = part.indexOf("م");
        add(prefix + part.slice(0,cut));
        add(part.slice(cut), true);
      } else add(prefix + part);
      prefix = "";
    }
    return result;
  }

  // 77,433 reference words across 604 pages give about 43 words per third.
  // Minimize total deviation, rather than leaving a tiny last question.
  // Prefer complete ayahs, allowing marked pauses inside unusually long ones.
  function segment(run, deck) {
    const tokens = [], cuts = [0];
    for (const verse of run) {
      if (verse.length >= 55) {
        for (let n=8; n<=verse.length-8; n++) {
          if (/[ۖۗۘۚ]$/u.test(verse[n-1].text)) cuts.push(tokens.length+n);
        }
      }
      tokens.push(...verse);
      cuts.push(tokens.length);
    }
    const cost = [0], previous = [];
    for (let j=1; j<cuts.length; j++) {
      cost[j] = Infinity;
      for (let i=j-1; i>=0; i--) {
        const length = cuts[j]-cuts[i];
        // Always admit the adjacent cut, even if a long verse has no pause.
        if (length > 76 && i !== j-1) break;
        const penalty = tokens[cuts[i]].word === 1 ? 0 : 100;
        const candidate = cost[i] + (length-43)**2 + penalty;
        if (candidate < cost[j]) {
          previous[j] = i;
          cost[j] = candidate;
        }
      }
    }
    for (let j=cuts.length-1; j>0; j=previous[j]) {
      deck.push(tokens.slice(cuts[previous[j]],cuts[j]));
    }
  }

  // Compare each possible verse opening in the *whole selection*, even when
  // it lies inside another question. Also include mid-ayah question starts.
  // The longest shared prefix in a sorted list occurs with a neighbour.
  function prompts(verses, deck) {
    const candidates = [...verses];
    for (const span of deck) {
      if (span[0].word !== 1) candidates.push(span);
    }
    const openings = candidates.map(span => {
      const parts = [];
      for (const item of span) {
        if (item.key !== span[0].key) break;
        parts.push(normalize(item.text));
      }
      return {token:span[0].token, parts, signature:parts.join(" "), shared:0};
    });
    openings.sort((a,b) => a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0);
    for (let i=1; i<openings.length; i++) {
      const a = openings[i-1], b = openings[i];
      let n=0;
      while (n<a.parts.length && n<b.parts.length && a.parts[n]===b.parts[n]) n++;
      a.shared = Math.max(a.shared,n);
      b.shared = n;
    }
    return new Map(openings.map(entry => [entry.token,entry]));
  }

  function build(keys) {
    const selected = [...new Set(keys)].filter(validKey).sort((a,b)=>ordinals.get(a)-ordinals.get(b));
    if (!selected.length) return [];
    const pages = new Map();
    for (const [page,list] of Object.entries(pageMap())) {
      for (const key of list) pages.set(key, Number(page));
    }
    const verses = selected.map(key=>{
      const verse=words(key);
      for(const token of verse)token.page=pages.get(key);
      return verse;
    });
    const deck = [];
    let run = [];
    for (let i=0; i<verses.length; i++) {
      const first = verses[i][0];
      if (run.length && (first.key.endsWith(":1") ||
          ordinals.get(first.key) !== ordinals.get(selected[i-1])+1)) {
        segment(run,deck);
        run = [];
      }
      run.push(verses[i]);
    }
    segment(run,deck);
    const index = prompts(verses,deck);
    for (let i=deck.length-1; i>0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [deck[i],deck[j]] = [deck[j],deck[i]];
    }
    return deck.map(tokens => {
      const {key,token} = tokens[0];
      const {parts,shared} = index.get(token);
      // Identical openings use the printed reference to disambiguate. Don't
      // give away an entire answer to tell two similar beginnings apart.
      const limit = Math.min(tokens.length-1, Math.max(2,parts.length));
      const needed = Math.max(2,shared+1);
      const ambiguous = shared > 0 && (needed > limit || shared >= parts.length);
      const prompt = Math.min(limit, ambiguous ? 2 : needed);
      return {key, endKey:tokens[tokens.length-1].key, tokens, prompt, ambiguous, page:pages.get(key)};
    });
  }

  // Count each answer position once; prompted words aren't in total. An
  // assisted word costs half a word and must not also be counted as an error.
  function score({total, errors=0, hints=0, unknown=false}) {
    if (unknown || !Number.isFinite(total) || total<=0) return 0;
    const lost = Math.max(0,errors) + Math.max(0,hints)/2;
    return Math.max(0, Math.round(100 * (1 - lost/total)));
  }

  window.ExamEngine = {words,build,score};
})();
