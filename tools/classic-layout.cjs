// Run offline with Node 24 on the pinned MIT sources in SOURCES.txt.
const fs=require('node:fs'),path=require('node:path'),{stripTypeScriptTypes}=require('node:module');
const dir=process.argv[2];
function read(file){return fs.readFileSync(path.join(dir,file),'utf8')}
const source=read("quran_text_verified.ts").replace("export { quranText };","")+
  read("qurantext.service.ts").replace(/^import .*$/m,"const quranTextOldMadinah=quranText;").replaceAll("export ","");
(async()=>{
 const code=stripTypeScriptTypes(source,{mode:"transform"});
 const {quranTextService:q}=await import('data:text/javascript;base64,'+Buffer.from(code+'\nexport {quranTextService};').toString('base64'));
 const pages=q.quranText.map((page,i)=>page.map((text,j)=>[text,q.getLineInfo(i,j),Object.fromEntries(q.getTajweed(i,j))]));
 fs.writeFileSync(path.join(dir,'classic.json'),JSON.stringify(pages));
})().catch(e=>{console.error(e.message);process.exitCode=1});
