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

  // Measure the target in thousandths of a printed line. Inside one long
  // ayah only an allowed pause can end a short question. Never cut a word.
  function segment(run, deck, widths, target, extend){
    let tokens=[],length=0;
    const flush=()=>{
      if(tokens.length)deck.push({tokens,lines:length/1000});
      tokens=[];length=0;
    };
    for(const verse of run){
      const width=widths[ordinals.get(verse[0].key)];
      for(let i=0;i<verse.length;i++){
        tokens.push(verse[i]);
        length+=Math.round(width*(i+1)/verse.length)-Math.round(width*i/verse.length);
        const end=i===verse.length-1;
        if(length>=target && (end || (!extend && /[ۖۗۘۚ]/u.test(verse[i].text))))flush();
      }
    }
    flush();
  }

  // Compare verse openings in the whole selection, even those inside a
  // question. Once an opening is unique, its remaining words need no work.
  function prompts(verses) {
    const shared=new Map();
    let groups=[verses];
    for(let depth=0;groups.length;depth++){
      const next=[];
      for(const group of groups){
        const buckets=new Map();
        for(const verse of group){
          if(depth>=verse.length)continue;
          const part=normalize(verse[depth].text);
          let bucket=buckets.get(part);
          if(!bucket){bucket=[];buckets.set(part,bucket);}
          bucket.push(verse);
        }
        for(const bucket of buckets.values()){
          if(bucket.length<2)continue;
          for(const verse of bucket)shared.set(verse[0].key,depth+1);
          next.push(bucket);
        }
      }
      groups=next;
    }
    return shared;
  }

  function build(keys,{lines=2,extend=true}={}) {
    const target=Math.min(15,Math.max(2,Math.round(lines)||2))*1000;
    const selected = [...new Set(keys)].filter(validKey).sort((a,b)=>ordinals.get(a)-ordinals.get(b));
    if (!selected.length) return [];
    const verses = selected.map(key=>{
      const verse=words(key),page=pageFor(key);
      for(const token of verse)token.page=page;
      return verse;
    });
    const widths=pageMap()===Quran.madinah?examLines.madinah:examLines.v4;
    const deck = [];
    let run = [];
    for (let i=0; i<verses.length; i++) {
      const first = verses[i][0];
      if (run.length && (
          ordinals.get(first.key) !== ordinals.get(selected[i-1])+1)) {
        segment(run,deck,widths,target,extend);
        run = [];
      }
      run.push(verses[i]);
    }
    segment(run,deck,widths,target,extend);
    const index = prompts(verses);
    for (let i=deck.length-1; i>0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [deck[i],deck[j]] = [deck[j],deck[i]];
    }
    return deck.map(({tokens,lines}) => {
      const {key} = tokens[0];
      const shared=tokens[0].word===1?(index.get(key)||0):0;
      const boundary=tokens.findIndex(t=>t.key!==key);
      const length=boundary===-1?tokens.length:boundary;
      // Identical openings use the printed reference to disambiguate. Don't
      // give away an entire answer to tell two similar beginnings apart.
      const limit = Math.min(tokens.length-1, Math.max(2,length));
      const needed = Math.max(2,shared+1);
      const ambiguous = shared > 0 && (needed > limit || shared >= length);
      const prompt = Math.min(limit, ambiguous ? 2 : needed);
      return {key, lines, endKey:tokens[tokens.length-1].key, tokens, prompt, ambiguous, page:tokens[0].page};
    });
  }

  function score({total,errors=0,hints=0,unknown=false}){
    return total>0 && !unknown && !errors && !hints ? 100 : 0;
  }

  window.ExamEngine = {words,build,score};
})();
