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

  // Fixed-point line lengths from print geometry. Partition an entire
  // contiguous selection without gaps, never cutting a verse. Prefer a
  // partition wholly inside 5–7½ lines whenever one exists. Otherwise
  // minimize unavoidable departures from that interval, then balance.
  function segment(run, deck, widths) {
    const cost=[0],previous=[],balance=[0],lengths=[];
    for(let end=1;end<=run.length;end++){
      let lines=0;
      cost[end]=balance[end]=Infinity;
      for(let start=end-1;start>=0;start--){
        const width=widths[ordinals.get(run[start][0].key)];
        if(start<end-1 && (width>7500 || lines>7500))break;
        lines+=width;
        const delta=Math.max(5000-lines,0,lines-7500);
        const candidate=cost[start]+delta*delta;
        const spread=balance[start]+(lines-6250)**2;
        if(candidate<cost[end] || (candidate===cost[end] && spread<balance[end])){
          cost[end]=candidate;balance[end]=spread;previous[end]=start;lengths[end]=lines;
        }
      }
    }
    for(let end=run.length;end;end=previous[end]){
      deck.push({tokens:run.slice(previous[end],end).flat(),lines:lengths[end]/1000});
    }
  }

  // Compare each possible verse opening in the *whole selection*, even when
  // it lies inside another question.
  // The longest shared prefix in a sorted list occurs with a neighbour.
  function prompts(verses) {
    const openings = verses.map(span => {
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
    const widths=pageMap()===Quran.madinah?examLines.madinah:examLines.v4;
    const deck = [];
    let run = [];
    for (let i=0; i<verses.length; i++) {
      const first = verses[i][0];
      if (run.length && (first.key.endsWith(":1") ||
          ordinals.get(first.key) !== ordinals.get(selected[i-1])+1)) {
        segment(run,deck,widths);
        run = [];
      }
      run.push(verses[i]);
    }
    segment(run,deck,widths);
    const index = prompts(verses);
    for (let i=deck.length-1; i>0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [deck[i],deck[j]] = [deck[j],deck[i]];
    }
    return deck.map(({tokens,lines}) => {
      const {key,token} = tokens[0];
      const {parts,shared} = index.get(token);
      // Identical openings use the printed reference to disambiguate. Don't
      // give away an entire answer to tell two similar beginnings apart.
      const limit = Math.min(tokens.length-1, Math.max(2,parts.length));
      const needed = Math.max(2,shared+1);
      const ambiguous = shared > 0 && (needed > limit || shared >= parts.length);
      const prompt = Math.min(limit, ambiguous ? 2 : needed);
      return {key, lines, endKey:tokens[tokens.length-1].key, tokens, prompt, ambiguous, page:pages.get(key)};
    });
  }

  // Count each answer position once; prompted words aren't in total. An
  // assisted word costs half a word and must not also be counted as an error.
  function score({total, errors=0, hints=0, unknown=false}) {
    if (unknown || !Number.isFinite(total) || total<=0) return 0;
    const lost = Math.max(0,errors) + Math.max(0,hints)/2;
    const value=100*(1-lost/total);
    return Math.max(0,total>=100 ? Math.round(value*100)/100 : Math.round(value));
  }

  window.ExamEngine = {words,build,score};
})();
