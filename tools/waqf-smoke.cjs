const {chromium} = require("playwright");
const {resolve} = require("node:path");
const assert = require("node:assert/strict");
const {readFile} = require("node:fs/promises");
const root = resolve(__dirname,"../app/src/main/assets");
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
  try {
    const page = await browser.newPage();
    for (const name of ["quran","words"]) await page.addScriptTag({path:resolve(root,name+".js")});
    let total = 0;
    for (let i=1; i<=604; i++) {
      const source = await readFile(resolve(root,"pages/tajweed/"+String(i).padStart(3,"0")+".svg"),"utf8");
      const result = await page.evaluate(source => {
        const svg = new DOMParser().parseFromString(source,"image/svg+xml").documentElement;
        document.body.replaceChildren(svg);
        const counters = new Map();
        for (const group of svg.querySelectorAll("g[data-word-verse]")) {
          const key = group.dataset.wordVerse;
          const index = (counters.get(key)||0)+1;
          counters.set(key,index);
          group.dataset.token = key+":"+index;
        }
        alignWaqf(svg);
        const tokens = [];
        for (const mark of svg.querySelectorAll("[data-waqf]")) {
          const group = mark.parentNode;
          const right = mark.getBoundingClientRect().right;
          for (const other of group.children) {
            if (!other.dataset.waqf && right >= other.getBoundingClientRect().left)
              throw Error("Incorrect RTL position "+group.dataset.token);
          }
          tokens.push(group.dataset.token);
        }
        return tokens;
      },source);
      if (i===5) {
        for (const key of ["2:25:12","2:25:24","2:25:27","2:25:31","2:26:11"])
          assert.ok(result.includes(key),key);
        assert.ok(!result.includes("2:26:1"));
      }
      total += result.length;
    }
    console.log({total});
    assert.equal(total,4282);
  } finally {await browser.close()}
})().catch(e => {console.error(e);process.exitCode=1});
