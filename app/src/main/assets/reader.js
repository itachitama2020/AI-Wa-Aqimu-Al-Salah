"use strict";

// Older Android WebViews can lack Array.at even when the reader syntax is supported.
if(!Array.prototype.at)Object.defineProperty(Array.prototype,"at",{
  configurable:true,writable:true,value:function(index){
    const i=Math.trunc(Number(index))||0;
    return this[i<0?this.length+i:i];
  }
});
const get = (id) => document.getElementById(id);
const reader = get("reader");
const panel = get("panel");
const body = get("panelBody");
const screenHeading = panel.querySelector(".sheet-heading");
if (window.ResizeObserver) new ResizeObserver(() => {
  panel.style.scrollPaddingBlockStart = (screenHeading.offsetHeight+4)+"px";
  panel.style.setProperty("--reader-heading",screenHeading.offsetHeight+"px");
}).observe(screenHeading);
const themes = {
  white:["أبيض","#ffffff"],
  ivory:["عاجي","#fffdf4"],
  gold:["ذهبي دافئ","#fcf1d7"],
  coffee:["قهوة فاتحة جدًا","#f4e9dc"],
  wheat:["قمحي فاتح","#f3dfb2"],
  latte:["قهوة بالحليب","#ead8c5"],
  cream:["شامواه","#fff4b6"],
  honey:["عسلي","#ffde9b"],
  parchment:["رَقّ عتيق","#ecd199"],
  straw:["ورق مخطوط","#e0bf84"],
  apricot:["مشمشي","#ffd4b2"],
  claypaper:["طيني وردي","#e8bca7"],
  rose:["وردي","#fce8eb"],
  blush:["وردي خوخي","#f7c7c2"],
  petal:["زهري","#fad2e8"],
  lilac:["بنفسجي فاتح","#eeeaff"],
  lavender:["خزامى","#d9cbf0"],
  periwinkle:["نيلي فاتح","#c6d3fa"],
  sky:["سماوي شفيف","#e6f6ff"],
  blue:["أزرق المصحف","#cdebf9"],
  aqua:["فيروزي فاتح","#bdece8"],
  mint:["نعناعي","#dcf7ec"],
  eucalyptus:["أخضر كافوري","#bcdcc6"],
  pistachio:["أخضر فستقي","#d5ebae"],
  spring:["أخضر ربيعي","#ecf5cb"],
  olivepaper:["زيتوني فاتح","#d9d9ad"],
  mist:["صاجي فاتح","#e2e9df"],
  fog:["ضبابي","#e9edf1"],
  pearlgray:["رمادي لؤلؤي","#cdd5dd"],
  night:["أسود","#000000"]
};
const editions = {
  classic:"حفص • تخطيط المدينة القديم",
  "classic-color":"حفص • تخطيط المدينة القديم مع تلوين التجويد",
  print: "مصحف المدينة • حفص",
  color: "المدينة ١٤٤١ هـ • أحكام التجويد الملوّنة",
  mono: "المدينة ١٤٤١ هـ • حبر موحّد"
};
function classicEdition(id){return id==="classic"||id==="classic-color";}

const host = window.Host;
const defaults = () => ({
  ui: "light", paperUI:false, review:{active:"",groups:[]}, awake:false, spacing:true, weight:"medium", practice: {}, activity: {}, theme: "gold", edition: "print", page: 1, hide: false, pronunciation: false,
  sessionCue:"vibrate", replayMask:false, hideVerseMarks:false, stopMode:"both", silenceSeconds:30, silenceConfigured:true,
  colorReading:false, colorOmissions:false, speechDefaults:true, commentary:"easy", reciter:"m123",favoriteReciters:[],
  selection: null, marks: [], notes: {}, lists: {}, playlists: [], errors: [], tested: {}, khatma: [],
  readingSeconds: 0, listeningSeconds: 0
});
const parse = (text) => { try { return JSON.parse(text) || {}; } catch (_) { return {}; } };
const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const validKey = (key) => typeof key==='string' && owns(Quran.verses, key);
const allKeys = Object.keys(Quran.verses);
const ordinals = new Map();
for(let i=0;i<allKeys.length;i++)ordinals.set(allKeys[i],i);
const pageNumber = (value) => Math.max(1, Math.min(604, Math.trunc(Number(value) || 1)));

// Stable installations may still use EveryAyah IDs. Migrate only matching
// reader/style pairs, leaving unnamed tracks to inherit their list's reader.
const legacyVoices=new Map([
  ["afasy","m123"],["salama","m152"],["husary","m118"],["ahusm","m119"],["ahust","m332"],
  ["aghamdi","m30"],["abasitm","m51"],["abasitr","m53"],["asudais","m54"],["amaher","m102"],["aminr","m112"]
]);
function restoreVoice(id){
  const voice=legacyVoices.get(id)??id;
  return voiceById.has(voice)?voice:undefined;
}
function restoreTrack(track){
  if(!owns(track,"reciter"))return track;
  const id=restoreVoice(track.reciter);
  if(id)return id===track.reciter?track:{...track,reciter:id};
  const {reciter,...rest}=track;
  return rest;
}
function normalize(input) {
  const result = defaults();
  if(Array.isArray(input.playlists))result.playlists=input.playlists.filter(validPlaylist)
    .map(list=>({...restoreTrack(list),items:list.items.map(restoreTrack)}));
  if (["light","dark","calm"].includes(input.ui)) result.ui = input.ui;
  if(isRecord(input.examSettings))result.examSettings=input.examSettings;
  if(isRecord(input.review) && Array.isArray(input.review.groups))result.review=input.review;
  if(["original","medium","bold","heavy"].includes(input.weight))result.weight=input.weight;
  if(input.stopMode==="end")result.stopMode="end";
  // Older releases stored 0 even when the user never configured a timeout.
  if(input.silenceConfigured===true && input.silenceSeconds===0)result.silenceSeconds=0;
  if(Number.isInteger(input.silenceSeconds) && input.silenceSeconds>=10 && input.silenceSeconds<=300)
    result.silenceSeconds=input.silenceSeconds;
  result.awake=input.awake===true;
  result.replayMask=input.replayMask===true;
  result.hideVerseMarks=input.hideVerseMarks===true;
  if(input.sessionCue==="sound")result.sessionCue="sound";
  result.paperUI=input.paperUI===true;
  result.spacing=input.spacing!==false;
  if (isRecord(input.practice)) result.practice = input.practice;
  if (isRecord(input.activity)) result.activity = input.activity;
  const theme = ({silver:"mist",sage:"mist",sand:"latte",peach:"coffee",linen:"ivory",oat:"gold",clay:"latte",stone:"mist"})[input.theme] || input.theme;
  if (owns(themes, theme)) result.theme = theme;
  if (owns(editions, input.edition)) result.edition = input.edition;
  if(typeof otherPrints!=="undefined" && otherPrints.some(([id])=>id===input.printSource))result.printSource=input.printSource;
  if(input.printSource==="hafs-old")result.edition="mono";
  if(input.printSource==="tajweed-old")result.edition="color";
  result.page = pageNumber(input.page);
  result.hide = input.hide === true;
  result.zoomed = input.zoomed === true;
  for (const name of ["lastWord","shownThrough","hintFrom"]) {
    if (typeof input[name] === "string" && /^\d{1,3}:\d{1,3}:\d{1,3}$/.test(input[name]))
      result[name] = input[name];
  }
  result.pronunciation = input.speechDefaults === true && input.pronunciation === true;
  result.colorReading = input.colorReading === true;
  result.colorOmissions = input.colorOmissions === true;
  result.reciter=restoreVoice(input.reciter)??result.reciter;
  if(Array.isArray(input.favoriteReciters))
    result.favoriteReciters=[...new Set(input.favoriteReciters.map(restoreVoice).filter(Boolean))].slice(0,10);
  if (["easy","short","words"].includes(input.commentary)) result.commentary=input.commentary;
  result.selection = validKey(input.selection) ? input.selection : null;
  if (Array.isArray(input.marks)) result.marks = [...new Set(input.marks.filter(validKey))];
  if (isRecord(input.notes)) {
    result.notes = Object.fromEntries(Object.entries(input.notes)
      .filter(([key, text]) => validKey(key) && typeof text === "string")
      .map(([key, text]) => [key, text.slice(0, 1500)]));
  }
  if (isRecord(input.lists)) {
    result.lists = Object.fromEntries(Object.entries(input.lists).filter(([name, keys]) =>
      name.length > 0 && name.length <= 50 && Array.isArray(keys))
      .map(([name, keys]) => [name, [...new Set(keys.filter(validKey))]]));
  }
  if(Array.isArray(input.errors))result.errors=input.errors
    .filter(e=>e && validKey(e.key) && Number.isSafeInteger(e.date) && e.date>=0)
    .sort((a,b)=>a.date-b.date).slice(-ERROR_LIMIT).map(errorSummary);
  if (isRecord(input.tested)) result.tested = Object.fromEntries(Object.entries(input.tested)
    .filter(([page, value]) => /^[1-9][0-9]{0,2}$/.test(page) && Number(page) <= 604 &&
      ["clean", "review"].includes(value)));
  if (Array.isArray(input.khatma)) {
    const pages = input.khatma.map((page) => typeof page === "string" && /^[1-9][0-9]{0,2}$/.test(page)
      ? Number(page) : page);
    result.khatma = [...new Set(pages.filter((page) => Number.isInteger(page) && page >= 1 && page <= 604))];
  }
  for (const field of ["readingSeconds", "listeningSeconds"]) {
    if (Number.isSafeInteger(input[field]) && input[field] >= 0) result[field] = input[field];
  }
  return result;
}

let migrateErrors=false;
let stateReadable = true;
let state;
try {
  const raw = host ? host.initial() : localStorage.getItem("reader") || "{}";
  const initial = JSON.parse(raw);
  if (!isRecord(initial)) throw Error("reader-state");
  state = normalize(initial);
  migrateErrors=Array.isArray(initial.errors) && JSON.stringify(initial.errors)!==JSON.stringify(state.errors);
} catch (_) {
  stateReadable = false;
  state = defaults();
}
let generation = 0;
let statusTimer;
let panelBack = null;
let listener = "idle";
let sessionId = "";
let visited = new Set();
let current = null;

let liveErrors = new Map();
let svgGroups = new Map();
let wordGroups = new Map();
let gesture;
let suppressClick = false;
// The canonical verse order also gives both boundaries of each chapter.
const chapterSizes=new Map();
for(const id of Object.keys(Quran.chapters)){
  const n=Number(id), end=ordinals.get((n+1)+":1") ?? allKeys.length;
  chapterSizes.set(n,end-ordinals.get(n+":1"));
}
function chapterKeys(id){
  const start=ordinals.get(id+":1");
  return start===undefined?[]:allKeys.slice(start,start+chapterSizes.get(Number(id)));
}
let classicPages;
function pageMap(edition=state.edition){
  if(!classicEdition(edition))return edition==="print"?Quran.madinah:Quran.v4;
  if(!classicPages){
    classicPages={};
    for(let p=1;p<=604;p++)classicPages[p]=allKeys.slice(classicBreaks[p-1],classicBreaks[p]);
  }
  return classicPages;
}
// Index each layout once. Preserve the first page for verses spanning a break.
const pageIndexes=new WeakMap();
function pageFor(key,edition=state.edition){
  const pages=pageMap(edition);
  if(!pageIndexes.has(pages)){
    const index=new Map();
    for(const [page,keys] of Object.entries(pages)){
      if(!Array.isArray(keys))continue;
      for(const id of keys)if(!index.has(id))index.set(id,Number(page));
    }
    pageIndexes.set(pages,index);
  }
  return pageIndexes.get(pages).get(key)||1;
}
const numberFormat = new Intl.NumberFormat("ar-u-nu-arab", {useGrouping: false});
const arabic = (number) => numberFormat.format(Number(number));
const keyFrom = (word) => word ? word.surah + ":" + word.ayah : null;

function isHidden(){return state.hide;}
let lightEnabled=false,wordLightTimer=null;
function clearWordLight(){
  if(wordLightTimer!==null)clearTimeout(wordLightTimer);
  wordLightTimer=null;
}
function readingAdvanced(){
  if(listener!=="active" || document.hidden || (!panel.hidden && !window.exam?.capturing()))return;
  clearWordLight();
  // A short hold spans natural breaths. Android controls the idle timeout.
  wordLightTimer=setTimeout(()=>{wordLightTimer=null;syncLight();},5000);
  syncLight();
}
function syncLight(){
  const visible=!document.hidden && (panel.hidden || !!window.exam?.capturing());
  if(!visible || listener!=="active")clearWordLight();
  const manual=listener==="idle" && !pausedSession && panel.hidden && state.awake;
  const next=visible && (manual || wordLightTimer!==null);
  if(lightEnabled===next)return;
  lightEnabled=next;
  host?.keepAwake?.(next);
}
document.addEventListener("visibilitychange",syncLight);
function closeOpenPanel() {
  if(closePaperPicker())return true;
  if (window.verseUI?.dismiss()) return true;
  if (panel.hidden) return false;
  if (panelBack) panelBack();
  else closeScreen();
  return true;
}

// Navigation changes are cheap in memory. Batch the durable Android write
// during successive swipes and flush it on background or before backup.
let readerSaveTimer=null,unsaved=false,pageSaveDeadline=0;
function queueReaderSave(pageChanged=false){
  unsaved=true;
  // Coalesce swipes until quiet, with a bounded checkpoint for long runs.
  if(pageChanged){
    const now=performance.now();
    if(!pageSaveDeadline)pageSaveDeadline=now+2000;
    clearTimeout(readerSaveTimer);
    readerSaveTimer=setTimeout(()=>save(),Math.max(0,Math.min(450,pageSaveDeadline-now)));
  }else if(readerSaveTimer===null){
    readerSaveTimer=setTimeout(()=>save(),listener==="active"?3000:250);
  }
}
function flushReaderSave(){return !unsaved || save();}
document.addEventListener("visibilitychange",()=>{if(document.hidden)flushReaderSave();});
window.addEventListener("pagehide",flushReaderSave);
function save(value = state) {
  clearTimeout(readerSaveTimer);readerSaveTimer=null;pageSaveDeadline=0;
  if (!stateReadable) {
    readerError("تعذر قراءة بياناتك المحفوظة. يمكنك متابعة القراءة، لكن حفظ التغييرات متوقف.");
    return false;
  }
  try {
    const json = JSON.stringify({...value,errors:value.errors.slice(-ERROR_LIMIT).map(errorSummary)});
    if (!host) localStorage.setItem("reader", json);
    else if (host.save(json) === false) throw Error("save");
    unsaved=false;
    return true;
  } catch (_) {
    if(value===state)unsaved=true;
    readerError("تعذر حفظ التغيير. حاول مرة أخرى.");
    return false;
  }
}
function commit(changes) {
  const next = {...state, ...changes};
  if (!save(next)) return false;
  state = next;
  return true;
}
function applyBackup(value) {
  let restored;
  try{restored=JSON.parse(value);}catch(_){}
  if(!isRecord(restored) || !Object.keys(restored).length){
    readerError("تعذّر قراءة بيانات النسخة المستعادة.");
    return;
  }
  clearTimeout(readerSaveTimer);readerSaveTimer=null;unsaved=false;pageSaveDeadline=0;
  stateReadable = true;
  state = normalize(restored);
  pausedSession=null;
  window.sessionControls.update(stopIntent?"stopping":listener,false,false,stopIntent==="pause");
  current = null;
  clearLiveErrors();
  resetWords(state.selection || pageMap()[state.page][0]); setTimeout(()=>cleanActivity(true),0); closeScreen();
  render();
  notice("استُعيدت الإعدادات وبيانات القراءة.");
}
function readerError(text) {
  if (!panel.hidden || !get("verseLayer").hidden) return notice(text);
  openPanel("تعذّر إكمال العملية");
  const reason=element("p",text);
  reason.setAttribute("role","alert");body.append(reason);
  button("العودة إلى المصحف",closeScreen,body,"primary");
}
function notice(text) {
  if (window.exam?.message(text)) return;
  // Keep reader geometry and text completely free of notification bars.
  if (panel.hidden) return;
  const banner = get("panelStatus");
  banner.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { banner.textContent = ""; },6500);
}
function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}
function button(text, action, parent = body, css = "") {
  const button = element("button", text);
  button.type = "button";
  button.className = css;
  button.addEventListener("click", function(event){
    if(this.isConnected)action.call(this,event);
  });
  parent.append(button);
  return button;
}
function row() {
  const node = element("div"); node.className = "row"; body.append(node); return node;
}
let readerFocus,previewTimer;
// WebView can hit-test a tap again on release. An async notice appearing
// or expiring moves buttons even within one screen. Require the same
// control (including its icon or label), not just the same screen.
// Keyboard and accessibility activations do not have a physical pointer.
let pressedView=null, panelVisit=0;
window.panelNotice=(revision,text)=>{
  if(revision===panelVisit && !panel.hidden)notice(text);
};
function tapControl(target){
  const control=target.closest?.("button,label,input,select,textarea,a,[role=button],[data-word-verse]");
  return control?.control || control;
}
function invalidatePress(){
  if(pressedView){pressedView.control=null;pressedView.cancelled=true;}
}
document.addEventListener("pointerdown",event=>{
  if(event.isPrimary)pressedView={id:event.pointerId,control:tapControl(event.target)};
},true);
document.addEventListener("pointercancel",event=>{
  if(pressedView?.id===event.pointerId)invalidatePress();
},true);
document.addEventListener("click",event=>{
  const down=pressedView;
  if(!down || !event.detail || event.pointerId===-1)return;
  if(event.pointerId!=null && event.pointerId!==down.id)return;
  pressedView=null;
  if(down.cancelled || down.control!==tapControl(event.target)){
    event.preventDefault();
    event.stopImmediatePropagation();
  }
},true);
document.addEventListener("visibilitychange",()=>{if(document.hidden)invalidatePress();});
function leavePanel(){
  if(panel.classList.contains("search-panel")){
    get("verseSearchBar")?.remove();
    panel.classList.remove("search-panel");
  }
  ++panelVisit;
  clearTimeout(contentTimer);refreshContent=null;
  invalidatePress();
  if(panel.dataset.backups){
    delete panel.dataset.backups;
    host?.watchBackups?.(false,panelVisit);
  }
  // Detach the long index before a focused tab loses its navigator styles.
  if(panel.classList.contains("navigator"))body.querySelector(".picker")?.remove();
  window.cancelGoals?.();
  if(window.downloadChanged){
    host?.watchUpdates?.(false,panelVisit);
    delete window.downloadChanged;
  }
  if(panel.dataset.sharing){
    delete panel.dataset.sharing;
    host?.watchSharing?.(false,panelVisit);
  }
  delete window.backupChanged;
  delete window.refreshRecordings;
  clearTimeout(previewTimer);
  if(panel.dataset.audio==="true"){
    delete panel.dataset.audio;
    if(listener==="idle")host?.audio?.("stop","",0);
  }
}

function closeScreen() {
  window.exam?.leave();
  if (panel.hidden) return;
  leavePanel();
  panel.hidden = true;
  get("readingView").inert = false;
  syncReadingClock();
  body.replaceChildren();
  clearTimeout(statusTimer);
  document.body.classList.remove("in-settings");
  panelBack = null;
  syncLight();
  if (readerFocus?.isConnected) readerFocus.focus({preventScroll:true});
  // The page might have changed while a settings screen was visible.
  const displayed=reader.querySelector("svg");
  if(displayed?.dataset.page===String(displayPage())){
    fitPage(displayed);
    if(paintPending)paint();
  }
}
function openPanel(title, back = null) {
  closePaperPicker();
  window.cancelReadingTurn?.();
  window.exam?.leave();
  leavePanel();
  cancelPageGesture();
  window.verseUI?.dismiss();
  if (panel.hidden) {
    readerFocus = document.activeElement;
    get("readingView").inert = true;
  }
  clearTimeout(statusTimer);
  panel.hidden = false;
  if(practiceWords.echo){clearReplayView();paint();}
  clearTimeout(warmTimer);
  syncReadingClock();
  panel.classList.remove("navigator");
  document.body.classList.add("in-settings");
  const heading = get("panelTitle");
  heading.textContent = title;
  panelBack = back;
  get("backPanel").hidden = !back;
  body.replaceChildren();
  get("panelStatus").textContent = "";
  syncLight();
  panel.scrollTop = 0;
  heading.focus({preventScroll:true});
}
// Temporary page for recitation replay. Only jump() changes the saved position.
let replayPage=null,replayKey=null;
let pendingReadingTurn=null;
window.cancelReadingTurn=()=>{
  if(!pendingReadingTurn)return;
  clearTimeout(pendingReadingTurn.timer);
  pendingReadingTurn=null;
};
window.finishReadingTurn=()=>{
  const job=pendingReadingTurn;
  if(!job)return;
  window.cancelReadingTurn();
  if(listener!=="active" || listenerOwner!==job.owner || current!==job.anchor ||
      displayPage()!==job.turn.page-1 || !panel.hidden || gesture)return;
  const front=reader.firstElementChild;
  job.advance();
  const side=reader.firstElementChild;
  if(front && side && front!==side && +front.dataset.page===job.turn.page-1 &&
      +side.dataset.page===job.turn.page && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    animatePageTurn({width:reader.clientWidth,front,side,dir:1},1,0);
};
window.deferReadingTurn=(turn,advance)=>{
  if(listener!=="active" || !panel.hidden || displayPage()!==turn.page-1)return false;
  window.cancelReadingTurn();
  const job={turn,advance,anchor:current,owner:listenerOwner};
  pendingReadingTurn=job;
  // Use the dwell time to prepare only the next page, reusing the normal cache.
  if(!state.printSource){
    const directory=pageDirectory(),file=pagePath(directory,turn.page);
    if(!readyPages.has(file))loadSource(file).then(svg=>{
      if(pendingReadingTurn===job && directory===pageDirectory() && !gesture)
        preparePage(svg,file,turn.page,directory);
    }).catch(()=>{}); // The visible renderer handles missing pages and retries.
  }
  job.timer=setTimeout(()=>{if(pendingReadingTurn===job)window.finishReadingTurn();},900);
  return true;
};
function displayPage(){ return replayPage ?? state.page; }
window.showReplayPage=(page,key)=>{
  const before=displayPage();
  replayPage=page;
  replayKey=page==null?null:key;
  if(before!==displayPage())render();
  else refreshLabels();
};
function jump(page, key = null, keepReview = false, swipe = false) {
  if(!keepReview)clearReplayView();
  const keepRange=swipe && window.verseUI?.pageTurn();
  if(!keepRange)window.verseUI?.dismiss();
  const resetPaused=listener==="idle" && (current || practiceWords.through);
  if (!keepReview && !resetPaused && pageNumber(page) === state.page &&
      (!key || key === keyFrom(current) || (!current && key === state.selection))) {
    closeScreen();
    if (reader.querySelector("svg")?.dataset.page!==String(state.page)) render();
    return;
  }
  state.page = pageNumber(page); pageSince=Date.now(); lastBrowse=null;
  state.selection = key;
  const followingSession=activePassage || pausedSession;
  if(!keepReview && followingSession){
    // Browsing changes the viewport, not the recognition state. Let the
    // first new observation (even a repeated word) bring the reader back.
    practiceWords.heard=practiceWords.heardAt=null;
  }else if (!keepReview && listener==="idle") {
    resetWords(key || pageMap()[state.page][0]);
    practiceWords.locating = !!practiceWords.free;
  }
  if (!keepReview || listener==="idle") closeScreen();
  render(keepRange);
  queueReaderSave(true);
}
function selectVerse(key) { jump(pageFor(key), key); }
// A playback cursor can turn a page without dismissing the transport or
// clearing the paused recognition session. Never commit an audio selection
// as a spoken word.
window.followPlayback=key=>{
  if(!validKey(key)||!panel.hidden||listener!=="idle")return;
  const page=pageFor(key);
  if(state.page===page && state.selection===key && replayPage==null)return;
  const turn=displayPage()!==page;
  replayPage=replayKey=null;
  state.page=page;state.selection=key;
  pageSince=Date.now();lastBrowse=null;
  if(turn)render(true);
  else refreshLabels();
  queueReaderSave(turn);
};
// Keep the paper exact. Bound the lightness of related surfaces separately
// so menu text and controls stay legible even for pure white and black.
let appliedPalette, linkedKeys=[];
function applyPaperPalette() {
  const id = state.ui + "/" + (state.paperUI ? state.theme : "independent");
  if (appliedPalette === id) return;
  const body = document.body;
  const dark = state.ui === "dark", calm = state.ui === "calm";
  body.dataset.ui = state.ui;
  if (!state.paperUI) {
    for (const key of linkedKeys) body.style.removeProperty("--"+key);
    linkedKeys=[];
    appliedPalette=id;
    host?.paperBars?.(dark ? 0x171d1b : calm ? 0x284e55 : 0x065146);
    return;
  }
  const rgb = themes[state.theme][1].slice(1).match(/../g).map(x=>parseInt(x,16));
  const lo = Math.min(...rgb), spread = Math.max(...rgb)-lo;
  const tint = rgb.map(c=>(c-lo)/Math.max(12,spread));
  const strength = (calm ? .55 : 1) * (.55 + .45*Math.min(1,spread/80));
  const shade = (base,range) => "#" + tint.map(t=>
    Math.round(base + t*range*strength).toString(16).padStart(2,"0")).join("");
  const night = state.theme==="night";
  const depth = Math.round((255-(lo+spread/2))/8);
  const wood = shade(night?12:(dark?17:36)-depth, dark?32:34);
  const moss = shade(night?36:dark?32:49, dark?36:33);
  const palette = {
    wood,moss,glass:"linear-gradient(112deg,"+wood+","+moss+" 50%,"+wood+")",
    panel:dark?"#000000":shade(calm?218:232,calm?34:23),
    shell:dark?"#000000":shade(calm?206:222,33),
    card:dark?shade(27,26):shade(calm?236:245,10),
    paper:dark?shade(17,18):shade(calm?226:238,17),
    edge:dark?shade(61,30):shade(183,42),
    trim:dark?shade(88,38):shade(144,47),
    pale:dark?shade(43,32):shade(197,44),
    ink:dark?shade(232,23):shade(20,19),
    muted:dark?shade(186,32):shade(55,26),
    accent:dark?shade(175,73):shade(33,47),
    pearl:"#ffffff",leaf:shade(231,24)
  };
  linkedKeys=Object.keys(palette);
  for(const [key,value] of Object.entries(palette))body.style.setProperty("--"+key,value);
  appliedPalette=id;
  host?.paperBars?.(parseInt(wood.slice(1),16));
}
function refreshLabels() {
  const keys = pageMap()[displayPage()] || [];
  const key = replayKey || (keys.includes(state.selection) ? state.selection : keys[0]);
  const chapter = key?.split(":")[0];
  const juz = Math.max(1, Quran.juz.filter((first) => ordinals.get(first) <= ordinals.get(key)).length);
  applyPaperPalette();
  reader.dataset.theme = state.theme;
  reader.dataset.masked=String(isHidden());
  get("position").textContent = Quran.chapters[chapter].split(" ").slice(1).join(" ") || Quran.chapters[chapter];
  get("position").dataset.chapter=chapter;
  get("position").setAttribute("aria-label",Quran.chapters[chapter]);
  reader.dataset.weight=state.weight;
  get("pronounce").setAttribute("aria-pressed",state.pronunciation);
  syncLight();
  get("juz").textContent = "الجزء " + arabic(juz);
  get("pageButton").textContent = arabic(displayPage());
  showHizb(key);
  get("locationPicker").setAttribute("aria-label", [Quran.chapters[chapter],get("juz").textContent,"صفحة "+arabic(displayPage()),get("hizbText").getAttribute("aria-label"),"فتح الفهرس"].join("، "));
  get("pageButton").setAttribute("aria-label","صفحة " + arabic(displayPage()));
  get("hide").setAttribute("aria-pressed", isHidden());
  const pausedAway=listener==="idle" && pausedSession && current && !keys.includes(keyFrom(current)) &&
    nextPageAtEnd(keyFrom(current),tokenOf(current))?.page!==displayPage();
  const hintButton=get("hint");
  const masked=isHidden();
  hintButton.disabled = masked && !!pausedAway;
  hintButton.classList.toggle("paper-mode",!masked);
  hintButton.setAttribute("aria-label",masked?"تلميح كلمة واحدة":"لون الورق");
  if(masked)closePaperPicker();
  get("hide").setAttribute("aria-label",isHidden()?"إظهار الكلمات":"إخفاء الكلمات");
}
// Reuse the displayed SVG and its word lookup maps when reversing a swipe
// or toggling the printed edition. Never keep more than three live pages.
const readyPages=new Map(), pendingPages=new Map();
let warmTimer;
function pagePath(directory,page){
  return "pages/"+directory+"/"+String(page).padStart(3,"0")+".svg";
}
function loadSource(file){
  if(pendingPages.has(file)){
    const entry=pendingPages.get(file);
    pendingPages.delete(file);pendingPages.set(file,entry);
    return entry.request;
  }
  const controller=new AbortController();
  const request=readPage(file,controller.signal);
  const entry={request,controller};
  pendingPages.set(file,entry);
  request.catch(()=>{if(pendingPages.get(file)===entry)pendingPages.delete(file);});
  if(pendingPages.size>3){
    const [oldest,stale]=pendingPages.entries().next().value;
    pendingPages.delete(oldest);
    stale.controller.abort();
  }
  return request;
}
function pageDirectory(){
  if(classicEdition(state.edition))return state.edition;
  if(state.edition==="print")return "hafs";
  return state.edition==="color"?"tajweed":"mono";
}
function warmPages(directory,page){
  clearTimeout(warmTimer);
  if(!panel.hidden || document.hidden)return;
  warmTimer=setTimeout(()=>{
    if(!panel.hidden || document.hidden || page!==displayPage() || directory!==pageDirectory())return;
    // Warm adjacent pages only in the visible edition. The alternate SVG
    // is needed only if the reader actually toggles masking or recitation.
    for(const next of [page+1,page-1]){
      if(next<1 || next>604)continue;
      const file=pagePath(directory,next);
      if(!readyPages.has(file))loadSource(file);
    }
  },180);
}
let pendingVisible=null;
window.pageArrived=(token,ok)=>{
  if(pendingVisible?.token===token)pendingVisible.finish(ok);
};
function fetchVisible(file,token){
  return new Promise(resolve=>{
    const timer=setTimeout(()=>window.pageArrived(token,false),75000);
    pendingVisible={token,finish(ok){clearTimeout(timer);pendingVisible=null;resolve(ok);}};
    host.fetchPage(file,token);
  });
}
function preparePage(svg,file,page,directory){
  const existing=readyPages.get(file);
  if(existing)return existing;
  if(svg.localName!=="svg")throw Error("asset");
  const content=document.adoptNode(svg);
  content.setAttribute("aria-hidden","true");
  content.dataset.page=String(page);
  if(directory!=="hafs"&&!classicEdition(directory))fixHeadings(content,page);
  const entry=mapWords(content,directory);
  if(directory==="hafs"){
    // Quarter signs use original contour offsets before the words are split.
    printStars(content,entry.svgGroups);
    mapHafsWords(entry);
  }
  pendingPages.delete(file);
  readyPages.set(file,entry);
  if(readyPages.size>3){
    const victim=[...readyPages.keys()].find(k=>!readyPages.get(k).content.isConnected && k!==file);
    readyPages.delete(victim??readyPages.keys().next().value);
  }
  return entry;
}
async function render(keepRange=false) {
  cancelPageGesture();
  pendingVisible?.finish(false);
  refreshLabels();
  const request=++generation, page=displayPage();
  clearTimeout(warmTimer);
  clearTimeout(tapTimer);tapTimer=null;
  if(keepRange!==true)window.verseUI?.dismiss();
  window.leavePrint?.();
  if(state.printSource && !isHidden())return renderPrint(state.printSource,page,request);
  const directory=pageDirectory();
  const mode=classicEdition(directory)?(directory==="classic"?"mono":"color"):state.edition;
  const file=pagePath(directory,page);
  try{
    let entry=readyPages.get(file);
    if(!entry){
      // Never pair a new page number with the previous page's text.
      reader.classList.add("loading-page");
      if(reader.firstElementChild?.dataset.page!==String(page)){
        reader.replaceChildren();
        svgGroups=new Map();wordGroups=new Map();paintRows=[];
      }
      reader.setAttribute("aria-busy","true");
      let svg;
      try{svg=await loadSource(file);}
      catch(error){
        if(request!==generation||classicEdition(directory)||!host?.fetchPage)throw error;
        const waiting=element("div","جارٍ تحميل الصفحة "+arabic(page)+"…");
        waiting.className="load";waiting.setAttribute("role","status");
        reader.replaceChildren(waiting);
        if(!await fetchVisible(file,request)||request!==generation)throw error;
        svg=await loadSource(file);
      }
      if(request!==generation)return;
      entry=preparePage(svg,file,page,directory);
    }
    if(request!==generation)return;
    readyPages.delete(file);readyPages.set(file,entry);
    svgGroups=entry.svgGroups;wordGroups=entry.wordGroups;paintRows=entry.paintRows;
    reader.dataset.mode=mode;
    if(reader.firstElementChild!==entry.content)reader.replaceChildren(entry.content);
    reader.classList.remove("awaiting-mask");
    fitPage(entry.content);
    paint();
    window.verseUI?.refreshSelection();
    warmPages(directory,page);
  }catch(_){
    if(request!==generation)return;
    pendingPages.delete(file);readyPages.delete(file);
    svgGroups=new Map();wordGroups=new Map();paintRows=[];
    const message=element("div");
    message.className="load";
    message.append(element("p","تعذّر عرض الصفحة. تحقّق من الاتصال والمساحة ثم أعد المحاولة."));
    if(classicEdition(directory))button("طبعة المصحف",()=>showDownloads(true),message);
    button("إعادة المحاولة",render,message);
    reader.replaceChildren(message);
  }finally{
    if(request===generation){
      reader.classList.remove("loading-page");
      reader.removeAttribute("aria-busy");
    }
  }
}
function readPage(path,signal) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    signal?.addEventListener("abort",()=>request.abort(),{once:true});
    request.open("GET", path);
    // Preload and parse adjacent pages once, while the reader is idle.
    request.responseType="document";
    request.overrideMimeType("image/svg+xml");
    request.onload = () => {
      const svg=request.responseXML?.documentElement;
      if(svg?.localName==="svg" && (request.status===0 || request.status===200))resolve(svg);
      else reject(Error("page"));
    };
    request.timeout=8000;
    request.ontimeout=request.onabort=request.onerror=reject;
    request.send();
  });
}
function verseLabel(key) {
  const [surah, ayah] = key.split(":");
  return Quran.chapters[surah] + " · آية " + arabic(ayah);
}
function showPageVerses() {
  openPanel("آيات الصفحة " + arabic(displayPage()), showMenu);
  const entries = element("div");
  entries.className = "stack";
  body.append(entries);
  for (const key of pageMap()[state.page] || []) {
    const hidden = isHidden();
    const label = hidden ? verseLabel(key) : verseLabel(key) + " · " + Quran.verses[key];
    button(label, () => verseMenu(key, showPageVerses), entries, "entry");
  }
}
function verseMenu(key, back = null) {
  if(pageMap()[state.page].includes(key)){state.selection = key; refreshLabels(); queueReaderSave();}
  openPanel(verseLabel(key), back);
  const verse = element("p", isHidden() ? "الكلمات مخفية" : Quran.verses[key]); verse.className = "verse"; body.append(verse);
  const options = row();
  if(pageMap()[state.page].includes(key))button("أدوات الآية",()=>{
    closeScreen();window.verseUI.open(key,innerWidth/2,innerHeight/2);
  },options);
  button("سمّع من هذه الآية", () => { closeScreen(); start(key); }, options, "primary");
  button(state.marks.includes(key) ? "إزالة الفاصل" : "حفظ فاصل", () => {
    const marks = state.marks.includes(key) ? state.marks.filter((mark) => mark !== key) : [...state.marks, key];
    if (commit({marks})) { paint(); verseMenu(key, back); }
  }, options);
  const note = element("textarea");
  note.setAttribute("aria-label", "ملاحظتي"); note.placeholder = "ملاحظتي على الآية";
  note.maxLength = 1500; note.value = state.notes[key] || ""; body.append(note);
  const actions = row();
  button("حفظ الملاحظة", () => {
    const notes = {...state.notes};
    if (note.value.trim()) notes[key] = note.value.trim();
    else delete notes[key];
    if (!commit({notes})) return;
    paint(); closeScreen(); notice("تم تحديث الملاحظة.");
  }, actions);
  button("أضف إلى قائمة", () => listPicker(key, () => verseMenu(key, back)), actions);
  const errors = state.errors.filter((error) => error.key === key);
  if (!isHidden() && errors.length) {
    body.append(element("h3", "أخطاء التسميع المحفوظة"));
    for (const error of errors.slice(-8).reverse()) body.append(element("p", describeError(error)));
  }
}
function listPicker(key, back) {
  openPanel("حفظ في قائمة", back);
  pagedRows(Object.entries(state.lists),([name,verses])=>{
    button(name, () => {
      if (!verses.includes(key) && !commit({lists: {...state.lists, [name]: [...verses, key]}})) return;
      closeScreen(); notice("أُضيفت الآية إلى القائمة.");
    }, row());
  });
  const field = element("input"); field.setAttribute("aria-label", "اسم القائمة الجديدة"); field.placeholder = "اسم القائمة الجديدة"; field.maxLength = 50; body.append(field);
  button("إنشاء القائمة", () => {
    const name = field.value.trim();
    if (!name || owns(state.lists, name)) return;
    if (!commit({lists: {...state.lists, [name]: [key]}})) return;
    closeScreen(); notice("تم إنشاء القائمة.");
  }, row(), "primary");
}
// Bound synchronous DOM work even for thousands of saved verses.
function pagedRows(items,append,parent=body,limit=40,css=""){
  let cursor=0;
  function appendBatch(){
    const end=Math.min(cursor+limit,items.length);
    while(cursor<end)append(items[cursor++]);
  }
  appendBatch();
  if(cursor===items.length)return;
  const more=button("عرض المزيد",()=>{
    const tail=parent.lastElementChild;
    appendBatch();
    const first=tail.nextElementSibling;
    // Keep subsequent sections after the newly appended batch.
    while(tail.nextElementSibling)parent.insertBefore(tail.nextElementSibling,more);
    if(cursor===items.length)more.remove();
    if(first){
      const target=first.matches("button,h3")?first:first.querySelector("button");
      if(target?.matches("h3"))target.tabIndex=-1;
      target?.focus();
    }
  },parent,css);
}
function showList(name, keys, back = showBookmarks) {
  openPanel(name, back);
  pagedRows(keys,key=>{
    const line = row();
    button(verseLabel(key)+(state.notes[key]?" · "+state.notes[key]:""), () => selectVerse(key), line);
    const remove = button("إزالة", () => {
      const lists = {...state.lists, [name]: keys.filter((item) => item !== key)};
      if (commit({lists})) showList(name, lists[name], back);
    }, line);
    remove.setAttribute("aria-label", "إزالة " + verseLabel(key));
  });
  button("حذف القائمة", () => {
    if (!confirm("حذف هذه القائمة؟")) return;
    const lists = {...state.lists};
    delete lists[name];
    if (commit({lists})) back();
  }, row());
}
function locationTabs(active) {
  openPanel("فهرس المصحف");
  panel.classList.add("navigator");
  const tabs=element("div");
  tabs.className="locationTabs";
  tabs.setAttribute("role","tablist");
  tabs.setAttribute("aria-label","التنقل في المصحف");
  body.append(tabs);
  for(const [name,open] of [["السور",showIndex],["الأجزاء",showJuz],["الأحزاب",showHizbIndex],["الصفحات",showPage],["بحث",showVerseSearch]]) {
    const tab=button(name,()=>{
      if(open!==active) open();
      body.querySelector(".locationTabs [aria-selected=true]")?.focus({preventScroll:true});
    },tabs);
    tab.setAttribute("role","tab");
    tab.setAttribute("aria-selected",String(open===active));
  }
}
// Keep all entries searchable and keyboard-accessible. Group long indexes
// for content-visibility, laying out the current group at actual text size.
function pickerRows(list,chunked) {
  let group=list,count=0;
  return (label,select,current)=>{
    if(chunked && count++%20===0){
      group=element("div");group.className="page-chunk";list.append(group);
    }
    const entry=button(label,select,group,"entry");
    if(current){
      if(chunked){
        group.classList.add("eager");
        group.previousElementSibling?.classList.add("eager");
      }
      centerEntry(entry);
    }
  };
}
function showIndex() {
  locationTabs(showIndex);
  const field = element("input"); field.setAttribute("aria-label", "اسم السورة أو رقمها"); field.placeholder = "اسم السورة أو رقمها"; body.append(field);
  const stack = element("div"); stack.className = "stack picker"; body.append(stack);
  const clean = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/ٱ/g, "ا");
  function update() {
    stack.replaceChildren();
    const query = clean(field.value.trim()).replace(/[٠-٩]/g, (char) => String("٠١٢٣٤٥٦٧٨٩".indexOf(char)));
    const append=pickerRows(stack,!query),chapter=get("position").dataset.chapter;
    for (const [i, name] of Object.entries(Quran.chapters)) {
      if (query && !clean(name).includes(query) && !i.startsWith(query)) continue;
      append(arabic(i) + " · " + name, () => selectVerse(i + ":1"), !query && i===chapter);
    }
  }
  field.oninput = update; update();
}
// Normalize a copy for matching. Keep the Uthmani text intact for display.
function verseSearchText(text) {
  return text.normalize("NFKD")
    .replace(/ۦ(?=[ء-غف-ي])/g,"ي").replace(/[\u0640\u064b-\u065f\u06d6-\u06ed\ufeff]/g,"")
    .replace(/ٱ|ءا/g,"ا").replace(/ىٰ/g,"ى").replace(/وٰة/g,"اة")
    .replace(/للٰه/g,"لله").replace(/رحمٰن/g,"رحمن").replace(/هٰذ/g,"هذ").replace(/ذٰلك/g,"ذلك").replace(/الٰه/g,"اله").replace(/ٰ/g,"ا")
    .replace(/ى/g,"ي").replace(/اءي/g,"ايي").replace(/\s+/g," ").trim();
}
function centerEntry(entry) {
  entry.setAttribute("aria-current","true");
  requestAnimationFrame(() => {
    if (panel.hidden || !entry.isConnected) return;
    const list=entry.closest(".picker");
    if(list)list.scrollTop+=entry.getBoundingClientRect().top-list.getBoundingClientRect().top -
      (list.clientHeight-entry.offsetHeight)/2;
  });
}
function showPage() {
  locationTabs(showPage);
  const field = element("input");
  field.inputMode = "numeric"; field.enterKeyHint = "go"; field.maxLength = 3;
  field.placeholder = "رقم الصفحة من ١ إلى ٦٠٤"; field.setAttribute("aria-label","رقم الصفحة");
  field.pattern="[0-9٠-٩۰-۹]*";
  body.append(field);

  function submitPage() {
    const n = Number(field.value);
    if (n >= 1 && n <= 604) {
      field.blur();
      jump(n);
      reader.tabIndex=-1;
      reader.focus({preventScroll:true});
    } else notice("اختر صفحة من ١ إلى ٦٠٤");
  }
  const list = element("div"); list.className = "stack picker"; body.append(list);
  function filter() {
    field.value = field.value.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16)).replace(/\D/g,"").slice(0,3);
    list.replaceChildren();
    const q = field.value;
    const append=pickerRows(list,!q);
    for(let p=1;p<=604;p++){
      if(q && !String(p).startsWith(q)) continue;
      const first = pageMap()[p][0];
      append("صفحة " + arabic(p) + "  ·  " + verseLabel(first), ()=>jump(p), !q && p===displayPage());
    }
    if (q) list.scrollTop = 0;
    clearTimeout(previewTimer);
    const target=Number(q);
    if(!state.printSource && target>=1 && target<=604)previewTimer=setTimeout(()=>{
      if(document.hidden || !field.isConnected || panel.hidden || field.value!==q)return;
      const file=pagePath(pageDirectory(),target);
      if(!readyPages.has(file))loadSource(file);
    },100);
  }
  const controls=row();
  button("السابقة",()=>jump(state.page-1),controls).disabled=state.page===1;
  button(state.zoomed?"الحجم الأصلي":"تكبير",()=>{
    commit({zoomed:!state.zoomed}); fitPage(reader.querySelector("svg")); closeScreen();
  },controls);
  button("التالية",()=>jump(state.page+1),controls).disabled=state.page===604;
  field.oninput=filter; field.onkeydown=e=>{
    if(e.key==="Enter"){
      e.preventDefault();
      if(!e.repeat) submitPage();
    }
  };
  filter();
}
function showJuz() {
  locationTabs(showJuz);
  const list = element("div"); list.className = "stack picker"; body.append(list);
  Quran.juz.forEach((key,i)=>{
    const label="الجزء "+arabic(i+1);
    const entry=button(label+" · "+verseLabel(key),()=>selectVerse(key),list,"entry");
    if(label===get("juz").textContent)centerEntry(entry);
  });
}
function showHizbIndex(){
  locationTabs(showHizbIndex);
  const list=element("div");
  list.className="stack picker";
  body.append(list);
  const currentHizb=Math.floor(Number(get("hizbText").dataset.quarter)/4);
  const append=pickerRows(list,true);
  hizbStarts.forEach((key,i)=>append("الحزب "+arabic(i+1)+" · "+verseLabel(key),()=>selectVerse(key),i===currentHizb));
}
function showMenu(){
  openPanel("القائمة الرئيسية",null,true);
  todayCard();
  const list=element("div"); list.className="stack menu-links"; body.append(list);
  for(const [name,action] of [["الخطط والختمات",showPlans],
    ["سجل القراءة",showHistory],["التسجيلات الصوتية",showRecordings],["الإحصائيات والإنجازات",showActivity],
    ["متتبع الأخطاء",()=>showErrors()],["آيات الصفحة",showPageVerses],["تقدّم المصحف",showStats]]) button(name,action,list,"entry");
}
function choice(label, choices, selected, change) {
  body.append(element("h3", label));
  const select = element("select"); select.setAttribute("aria-label", label);
  for (const [id, name] of Object.entries(choices)) {
    const option = element("option", name); option.value = id; select.append(option);
  }
  select.value = selected;
  select.onchange=()=>{
    if(change(select.value)===false)select.value=selected;
    else selected=select.value;
  };
  body.append(select);
}
function chooseEdition(value) {
  if (!owns(editions,value))return false;
  clearReplayView();
  const key=state.selection || pageMap()[state.page][0];
  if(!commit({edition:value,printSource:null,page:pageFor(key,value)}))return false;
  render();
  return true;
}
function showSettings() {
  openPanel("الإعدادات",null,true);
  settingsLinks("أقسام الإعدادات",[
    ["القراءات والمصاحف",showReadingSettings,"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 9h4M5 13h4M15 9h4M15 13h4"],
    ["المظهر",showAppearanceSettings,"M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 2-2c0-1-1-2-1-3a2 2 0 0 1 2-2h2a3 3 0 0 0 3-3c0-5-4-8-9-8ZM7 12h.1M9 8h.1M14 7h.1M17 10h.1"],
    ["التسميع",showRecitationSettings,"M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0ZM5 10v1a7 7 0 1 0 14 0v-1M12 18v4m-4 0h8"],
    ["التفسير ومعاني الكلمات",()=>window.verseUI.library(),"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"],
    ["التحديثات",showUpdates,"M21 10a9 9 0 0 0-15-4L3 9m0-6v6h6M3 14a9 9 0 0 0 15 4l3-3m0 6v-6h-6"],
    ["النسخ الاحتياطي والاستعادة",showBackups,"M6 18a5 5 0 0 1-1-9.9A7 7 0 0 1 18.5 9a4.5 4.5 0 0 1 0 9M12 21V10m-4 4 4-4 4 4"],
    ["مشاركة التطبيق",showSharing,"M8 11l8-5M8 13l8 5M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0"],
  ]);
}
function settingsLinks(title,links){
  const services=element("nav");
  services.className="settings-services";
  services.setAttribute("aria-label",title);
  body.append(services);
  const svgNS="http://www.w3.org/2000/svg";
  for(const [label,open,d] of links){
    const item=button(label,open,services);
    const icon=document.createElementNS(svgNS,"svg");
    icon.setAttribute("viewBox","0 0 24 24");
    icon.setAttribute("aria-hidden","true");
    const line=document.createElementNS(svgNS,"path");
    line.setAttribute("d",d);
    icon.append(line);
    item.prepend(icon);
  }
}
function showRecitationSettings(){
  openPanel("التسميع",showSettings);
  window.sessionControls.settings();
  const experiments=element("section");
  experiments.className="speech-experiments";
  experiments.setAttribute("aria-label","خيارات التسميع التجريبية");
  experiments.append(element("h3","التلوين وفحص النطق"));
  body.append(experiments);
  for (const [field,label] of [["colorOmissions","تلوين النسيان والتخطّي"],["colorReading","تلوين أخطاء القراءة"],["pronunciation","فحص النطق"]]){
    const item=element("label",label);
    item.className="feedback-option";
    const toggle=element("input");
    toggle.type="checkbox";
    toggle.checked=state[field];
    toggle.disabled=field==="pronunciation" && listener!=="idle";
    toggle.onchange=()=>{
      if(!commit({[field]:toggle.checked}))toggle.checked=state[field];
      refreshLabels();paint();
    };
    item.append(toggle);experiments.append(item);
  }
  const helpText=element("p","تلوين الأخطاء والنسيان وفحص النطق ميزات تجريبية لا تزال قيد التطوير.");
  helpText.id="speechHelp";helpText.hidden=true;
  const help=button("؟",()=>{
    helpText.hidden=!helpText.hidden;
    help.setAttribute("aria-expanded",!helpText.hidden);
  },experiments,"speech-help");
  help.setAttribute("aria-label","عن التلوين وفحص النطق");
  help.setAttribute("aria-expanded","false");help.setAttribute("aria-controls",helpText.id);
  experiments.append(helpText);
  body.append(element("p","فحص النطق متاح من أقصى يسار شريط التسميع قبل بدء الجلسة."));
  body.append(element("p","التسميع عبر Tilawa. نتائج النطق للمراجعة مع معلّم. يجري التعرف محليًا بعد تنزيل النموذج أول مرة."));
}
function addPaperColors(parent,quick=false){
  const swatches=element("div"); swatches.className="swatches"; parent.append(swatches);
  for(const [theme,[label,color]] of Object.entries(themes)){
    const sample=button("",()=>{if(commit({theme})) {
      refreshLabels();
      if(quick)return closePaperPicker();
      for(const item of swatches.children)item.setAttribute("aria-pressed",item===sample);
    }},swatches);
    sample.setAttribute("aria-label",label);sample.setAttribute("aria-pressed",state.theme===theme);
    sample.style.backgroundColor=color;
  }
}
function closePaperPicker(){
  const popup=get("paperPicker");
  if(!popup)return false;
  popup.remove();
  get("readingView").inert=false;
  get("hint").focus({preventScroll:true});
  return true;
}
function openPaperPicker(){
  if(!panel.hidden || get("paperPicker"))return;
  window.verseUI?.dismiss();
  const popup=element("div"),card=element("section");
  popup.id="paperPicker";
  card.setAttribute("role","dialog");
  card.setAttribute("aria-modal","true");
  card.setAttribute("aria-label","لون الورق");
  popup.onclick=e=>{if(e.target===popup)closePaperPicker();};
  const title=element("h2","لون الورق");
  card.append(title);
  button("×",closePaperPicker,title).setAttribute("aria-label","إغلاق");
  addPaperColors(card,true);
  popup.append(card);
  document.body.append(popup);
  get("readingView").inert=true;
  card.querySelector('[aria-pressed=true]').focus({preventScroll:true});
}
function showAppearanceSettings(){
  openPanel("المظهر",showSettings);
  choice("مظهر التطبيق",{light:"فاتحة",dark:"داكنة",calm:"الوضع الهادئ"},state.ui,ui=>{if(!commit({ui}))return false;refreshLabels();});
  const link=element("label","تطبيق لون الورق على كامل التطبيق");
  link.className="feedback-option";
  const input=element("input");
  input.type="checkbox";
  input.id="paperUI";
  input.checked=state.paperUI;
  input.onchange=()=>{
    if(!commit({paperUI:input.checked}))input.checked=state.paperUI;
    refreshLabels();
  };
  link.append(input);
  body.append(link,element("h3","لون الورق"));
  addPaperColors(body);
}
function showReadingSettings(){
  openPanel("القراءات والمصاحف",showSettings);
  settingsLinks("القراءات والمصاحف",[
    ["طبعة المصحف",()=>showDownloads(true),"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"],
    ["تحميل الأصوات",()=>showDownloads(false),"M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"]
  ]);
  choice("سماكة خط المصحف",{original:"الأصلية",medium:"متوسطة",bold:"سميكة",heavy:"أكثر سماكة"},state.weight,weight=>{
    if(!commit({weight}))return false;
    refreshLabels();
  });
  choice("تباعد أسطر طبعة الكلمات",{auto:"يتكيّف مع مساحة الشاشة",fixed:"الأصلي"},state.spacing?"auto":"fixed",mode=>{
    if(!commit({spacing:mode==="auto"}))return false;
    fitPage(reader.querySelector("svg"));
  });
  body.append(element("p","يُحفظ التباعد الأصلي في رسم حفص الموحّد."));
  window.sessionControls.screenSettings();
}
function backup(action) {
  if (listener !== "idle") {
    notice("أوقف التسميع أولًا لاستخدام النسخ والاستعادة.");
    return;
  }
  if(action==="upload" && (!stateReadable || !flushReaderSave())){
    notice("تعذّر حفظ آخر التغييرات. لم تُرفع نسخة قديمة.");
    return;
  }
  host?.backup(action);
}
// A fast second touch after a swipe may have no synthesized click.
// Only complete a tap on the original control and consume its later click.
function finishTouchTap(e,control){
  if(e.pointerType!=="touch" || pressedView?.id!==e.pointerId || pressedView.cancelled ||
     pressedView.control!==control || !control.contains(document.elementFromPoint(e.clientX,e.clientY)))return;
  invalidatePress();
  control.click();
}
function modeSwitch(label,auto,change){
  const group=element("div");
  group.className="mode-switch";
  group.setAttribute("role","group");group.setAttribute("aria-label",label);
  const automatic=button("تلقائي",()=>select(true),group);
  const manual=button("يدوي",()=>select(false),group);
  function draw(value){
    auto=value;
    manual.setAttribute("aria-pressed",!value);
    automatic.setAttribute("aria-pressed",value);
  }
  function select(value){
    if(auto===value)return;
    draw(value);change(value);
  }
  let start=null,drag=false;
  group.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return;
    drag=false;start=e.clientX;
    e.target.setPointerCapture(e.pointerId);
  };
  group.onpointercancel=()=>{start=null;};
  group.onpointerup=e=>{
    if(!e.isPrimary||start===null)return;
    const dx=e.clientX-start;start=null;
    if(Math.abs(dx)>=24){drag=true;select(dx>0);return;}
    if(e.target===automatic || e.target===manual)finishTouchTap(e,e.target);
  };
  group.addEventListener("click",e=>{
    if(drag&&e.detail){e.stopPropagation();drag=false;}
  },true);
  draw(auto);body.append(group);
  return draw;
}
function settingsRetry(retry) {
  const error=element("p","تعذّر قراءة الخيارات المحفوظة.");
  error.setAttribute("role","alert");
  body.append(error);
  button("إعادة المحاولة",retry,row());
}
function showBackups() {
  openPanel("النسخ الاحتياطي والاستعادة", showSettings,true);
  panel.dataset.backups="true";
  host?.watchBackups?.(true,panelVisit);
  const actions=row();
  button("حفظ",()=>backup("upload"),actions,"primary");
  button("استعادة",()=>backup("download"),actions);
  const prefs=parse(host?.options?.());
  if(prefs.readFailed)return settingsRetry(showBackups);
  const draw=modeSwitch("طريقة النسخ",prefs.backup==="auto",value=>{
    if(listener!=="idle"){window.backupChanged();notice("أوقف التسميع أولًا.");return;}
    if(value && (!stateReadable || !flushReaderSave())){
      window.backupChanged();
      notice("تعذّر حفظ آخر التغييرات. أعد المحاولة بعد معالجة مشكلة الحفظ.");
      return;
    }
    host?.service("backup",value?"auto":"manual");
  });
  const date=element("p");date.id="lastBackup";date.setAttribute("role","status");
  const error=element("p");error.setAttribute("role","alert");
  body.append(date,error,element("p","تُحفظ الإعدادات وموضع القراءة والقوائم والملاحظات في Google Drive. عند تغيّر البيانات يُجدول النسخ التلقائي كل ١٥ دقيقة. قد يؤخّره أندرويد. لا يشمل التسجيلات أو النموذج."));
  function drawBackup(info){
    if(info.readFailed){
      delete window.backupChanged;
      body.replaceChildren(actions);
      return settingsRetry(showBackups);
    }
    draw(info.backup==="auto");lastBackup(info.last);
    error.textContent=info.backupError||"";error.hidden=!error.textContent;
  }
  window.backupChanged=()=>{if(date.isConnected)drawBackup(parse(host?.options?.()));};
  drawBackup(prefs);
}
function lastBackup(time){
  const p=get("lastBackup");if(p)p.textContent=time?"آخر نسخ ناجح · "+new Date(time).toLocaleString("ar-IQ"):"لم تُحفظ نسخة ناجحة بعد";
}
function showSharing(){
  openPanel("مشاركة التطبيق",showSettings,true);
  const officialLink=host?.officialLink?.();
  let channel="";
  if(officialLink){
    const group=element("div");
    group.className="mode-switch";
    group.setAttribute("role","group");
    group.setAttribute("aria-label","النسخة المراد مشاركتها");
    function select(value){
      if(value!==channel){
        // Invalidate a pending file chooser when switching channels.
        host?.watchSharing?.(false,panelVisit);
        host?.watchSharing?.(true,panelVisit);
      }
      channel=value;
      beta.setAttribute("aria-pressed",String(!channel));
      official.setAttribute("aria-pressed",String(!!channel));
    }
    const beta=button("النسخة التجريبية (بيتا)",()=>select(""),group);
    const official=button("الإصدار الرسمي",()=>select("official"),group);
    select("");
    body.append(group);
  }
  button("مشاركة رابط التنزيل",()=>host?.service("link",channel),row());
  button("إرسال ملف التطبيق APK",()=>host?.service("apk",channel),row());
  if(officialLink){
    const url=element("p",officialLink);
    url.dir="ltr";
    url.style.overflowWrap="anywhere";
    body.append(element("h3","رابط أحدث إصدار رسمي"),url);
    button("تحميل النسخة الرسمية",()=>host.service("officialDownload",""),row(),"primary");
  }
  panel.dataset.sharing="true";
  host?.watchSharing?.(true,panelVisit);
}
function updateOptions(){
  const prefs=parse(host?.options?.());
  if(prefs.readFailed)return settingsRetry(showUpdates);
  const notify=element("label","تنبيه عند توفر تحديث");
  notify.className="feedback-option";
  const toggle=element("input");toggle.type="checkbox";toggle.checked=prefs.update==="notify";
  toggle.onchange=()=>host?.service("update",toggle.checked?"notify":"manual");
  notify.append(toggle);notify.hidden=prefs.update==="auto";
  modeSwitch("طريقة التحديث",notify.hidden,value=>{
    notify.hidden=value;
    host?.service("update",value?"auto":toggle.checked?"notify":"manual");
  });
  body.append(notify,element("p","الإصدار المثبّت "+(prefs.version||"")));
}
function showUpdates(){
  openPanel("تحديثات التطبيق",showSettings,true);
  const check=button("تحديث",()=>{
    check.disabled=true;
    host?.service("check","");
  },row(),"primary download-action");
  check.insertAdjacentHTML("beforeend",'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/></svg>');
  updateOptions();
  const status=element("p");
  const phase=element("span"), amount=element("span");
  phase.setAttribute("role","status");
  amount.setAttribute("aria-hidden","true");
  status.append(phase,amount);
  const progress=element("progress");
  progress.className="update-progress";
  progress.max=100;
  progress.setAttribute("aria-label","تنزيل تحديث التطبيق");
  body.append(status,progress);
  const note=element("p","بعض الإشعارات معطّلة. يمكنك متابعة التنزيل هنا.");
  body.append(note);
  const alerts=button("تفعيل إشعارات التنزيل",()=>host?.service("notifications",""),row());
  body.append(element("p","يستمر التنزيل في الخلفية ويُستأنف عند انقطاع الشبكة. بعد التحقق من الملف، تفتح شاشة التثبيت عند وجود التطبيق في الواجهة. وافق إذا طلب أندرويد ذلك. الفحص التلقائي والتنبيه مجدولان كل ١٢ ساعة. التنزيل التلقائي عبر شبكة غير محدودة."));
  function refreshDownload(){
    if(document.hidden || panel.hidden || !status.isConnected)return;
    const info=parse(host?.downloadState?.());
    const active=info.percent>=0;
    const text=active?info.retrying || (info.percent===100?"جارٍ التحقق من الملف…":"جارٍ التنزيل في الخلفية"):
      info.failed?info.reason || "تعذّر إكمال التحديث. أعد المحاولة.":
      info.ready?"الإصدار "+info.ready+" جاهز للتثبيت.":"";
    if(phase.textContent!==text)phase.textContent=text;
    const detail=active?" "+arabic(info.percent)+"٪"+(info.amount?" · "+info.amount:""):"";
    if(amount.textContent!==detail)amount.textContent=detail;
    status.hidden=!text;
    progress.hidden=!active;
    if(active)progress.value=info.percent;
    check.disabled=active || info.checking===true;
    check.dataset.ready=String(!!info.ready);
    note.hidden=alerts.parentElement.hidden=info.visible!==false;
  }
  window.downloadChanged=refreshDownload;
  host?.watchUpdates?.(true,panelVisit);
  refreshDownload();
}
let recordingPosition=null;
function rememberRecording(first,last){
  if(!recordingPosition || !validKey(last))return;
  recordingPosition.first ||= validKey(first)?first:last;
  recordingPosition.last=last;
}
function recordingLabel(item,date){
  const when=date.toLocaleDateString("ar-IQ",{year:"numeric",month:"short",day:"numeric"});
  if(!validKey(item.first)||!validKey(item.last))return when;
  const label=key=>{
    const [s,a]=key.split(":");
    return Quran.chapters[s].replace(/^\S+\s+/u,"")+" "+arabic(a);
  };
  return when+" · "+label(item.first)+(item.first===item.last?"":" إلى "+label(item.last));
}
function recordingList(){
  try{
    const items=JSON.parse(host?.recordings?.()||"[]");
    return Array.isArray(items)?items.slice(0,100).filter(item=>item?.id && Number.isFinite(item.duration) && Number.isFinite(item.date) && Number.isFinite(new Date(item.date).getTime())):null;
  }catch(_){return null;}
}
function audioCard(item,parent,back){
  const card=element("section");card.className="session-row";parent.append(card);
  const date=new Date(item.date),seconds=Math.floor(item.duration/1000);
  card.append(element("strong",recordingLabel(item,date)),element("small",date.toLocaleTimeString("ar-IQ")+" · "+arabic(Math.floor(seconds/60))+" د "+arabic(seconds%60)+" ث"));
  const controls=element("div");controls.className="row";card.append(controls);
  button("تشغيل",()=>host.audio("play",item.id,0),controls);
  button("مشاركة",()=>host.audio("share",item.id,0),controls);
  const count=state.errors.filter(e=>e.recording===item.id).length;
  if(count)button("الأخطاء · "+arabic(count),()=>showErrors(item.id,back),card);
  if(validKey(item.last))button("متابعة القراءة",()=>selectVerse(item.last),card);
}
function showRecordings(only="",back=showMenu){
  openPanel("التسجيلات الصوتية",back);
  panel.dataset.audio="true";
  body.append(element("p","تُحفظ آخر ١٠٠ جلسة على هذا الجهاز فقط."));
  const day=element("input");day.type="date";day.setAttribute("aria-label","يوم التسجيل");body.append(day);
  button("إيقاف التشغيل",()=>host?.audio("stop","",0),row());
  const list=element("div");body.append(list);
  let recordings;
  day.onchange=()=>{
    list.replaceChildren();
    recordings??=recordingList();
    if(!Array.isArray(recordings)){
      list.append(element("p","تعذّر قراءة قائمة التسجيلات. أعد فتحها للمحاولة."));
      return;
    }
    const matches=recordings.filter(item=>{
      if(typeof only==="string" && only && item.id!==only)return false;
      const date=new Date(item.date);
      return !day.value || day.value===new Date(item.date-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
    });
    pagedRows(matches,item=>audioCard(item,list,()=>showRecordings(only,back)),list,15);
    if(!list.childElementCount)list.append(element("p","لا توجد تسجيلات هنا."));
  };
  if(typeof only==="string" && only)day.hidden=true;
  window.refreshRecordings=()=>{recordings=undefined;day.onchange();};
  day.onchange();
}
const types = {wrong_word:"كلمة خاطئة",omitted_word:"كلمة متروكة",skipped_passage:"تجاوز مقطع",added_word:"كلمة زائدة", omission: "تجاوز", insertion: "زيادة", substitution: "استبدال" };
function describeError(error) {
  const kind = types[error.kind] || "ملاحظة تسميع";
  return kind+(error.word?" · الكلمة "+arabic(error.word):"");
}
function showStats() {
  openPanel("تقدّم القراءة والحفظ",showMenu);
  body.append(element("p", "قراءة " + arabic(Math.floor(state.readingSeconds / 60)) + " د · تسميع " +
    arabic(Math.floor(state.listeningSeconds / 60)) + " د"));
  body.append(element("p", "الختمة " + arabic(state.khatma.length) + " من ٦٠٤ صفحات"));
  button(state.khatma.includes(state.page) ? "إلغاء إتمام هذه الصفحة" : "أتممت هذه الصفحة", () => {
    const khatma = state.khatma.includes(state.page) ? state.khatma.filter((p) => p !== state.page) : [...state.khatma, state.page];
    if (commit({khatma})) showStats();
  }, row());
  button("سجل أخطاء التسميع (" + arabic(state.errors.length) + ")", ()=>showErrors(), row());
  body.append(element("h3", "خريطة الحفظ"));
  body.append(element("p", "أخضر للجلسة من دون تنبيه في الصفحة، وبرتقالي لصفحة عليها تنبيه."));
  const map = element("div"); map.className = "page-map"; body.append(map);
  for (let page = 1; page <= 604; page++) {
    const cell = button(arabic(page), () => jump(page), map);
    const score = state.tested[page];
    if (score) cell.dataset.score = score;
    const status = score === "clean" ? "دون تنبيه" : score === "review" ? "تحتاج مراجعة" : "لم تُختبر";
    cell.setAttribute("aria-label", "صفحة " + arabic(page) + "، " + status);
  }
}
function showErrors(recording="",back=showMenu,one=null) {
  const reopen=()=>showErrors(recording,back,one);
  openPanel("متتبع الأخطاء",back);
  panel.dataset.audio="true";
  button("إيقاف الصوت",()=>host?.audio("stop","",0),row());
  body.append(element("p","يُحفظ ملخّص آخر ١٠ أخطاء مؤكدة فقط، دون نصّ التلاوة."));
  if (!state.errors.length) body.append(element("p", "لا توجد أخطاء محفوظة."));
  const history = state.errors.filter(e=>(!one || e===one) && (!recording || e.recording===recording)).reverse();
  const available=history.some(e=>e.recording)?new Set((recordingList()||[]).map(r=>r.id)):null;
  for (const error of history) {
    const line = row();
    button(verseLabel(error.key) + " · " + describeError(error), () => selectVerse(error.key), line, "entry");
    if(error.recording){
      const controls=row();
      if(available.has(error.recording))button("مقطع الخطأ التقريبي",()=>host.audio("clip",error.recording,error.at||0),controls);
      button("اختيار تلاوة الآية من ملف",()=>host.audio("import",error.key,0),controls);
      button("سماع التلاوة المقارنة",()=>host.audio("reference",error.key,0),controls);
      button("تحديد موضع المقارنة",()=>{
        openPanel("مقطع التلاوة · "+verseLabel(error.key),reopen);
        panel.dataset.audio="true";
        body.append(element("p","لملف سورة كاملة، حدّد ثانية بداية المقطع المطابق ونهايته. اتركهما فارغين لسماع الملف كاملًا."));
        const fields=["البداية بالثواني","النهاية بالثواني"].map(label=>{
          const input=element("input");input.inputMode="numeric";input.placeholder=label;input.setAttribute("aria-label",label);
          body.append(input);return input;
        });
        button("حفظ وتشغيل",()=>{
          const [from,to]=fields.map(input=>Number(input.value.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16))));
          if(![from,to].every(n=>Number.isInteger(n)&&n>=0&&n<=86400) || (from+to>0 && to<=from))return notice("تحقّق من وقت البداية والنهاية.");
          host.segment(error.key,from,to);
        },row(),"primary");
      },controls);
    }
    const remove = button("حذف", () => {
      const errors = state.errors.filter((entry) => entry !== error);
      if (commit({errors})) {if(one)back();else reopen();}
    }, line);
    remove.setAttribute("aria-label", "حذف " + describeError(error) + "، " + verseLabel(error.key));
  }

}
let pausedSession=null, stopIntent=null, activePassage=null;
window.screenSleep=()=>{
  if(activePassage && !stopIntent && !window.exam?.capturing())stopIntent="pause";
  flushReaderSave();
  clearWordLight();
  syncLight();
};
// Keep callbacks tied to the exact microphone request. No polling during
// ordinary recitation; reconcile interrupted starts/stops and foreground only.
let listenerOwner=0,stopTicket=0,stopProbe=0,stopRetried=false,examStop=null;
const ownsListener=()=>!!activePassage||!!window.exam?.capturing();
function endStopProbe(){
  clearTimeout(stopProbe);stopProbe=0;stopTicket++;stopRetried=false;
}
function beginListener(){
  endStopProbe();examStop=null;
  listenerOwner=listenerOwner%2147483646+1;
  listenState("loading");
  watchStop();
  return listenerOwner;
}
function waitingForNative(){
  return !!(stopIntent||examStop||listener==="stopping"||listener==="loading");
}
function watchStop(){
  if(!host?.checkListening||stopProbe||document.hidden||!waitingForNative())return;
  const ticket=stopTicket;
  stopProbe=setTimeout(()=>{
    stopProbe=0;
    if(ticket!==stopTicket||document.hidden||!waitingForNative())return;
    watchStop();
    host.checkListening(ticket,listenerOwner);
  },1200);
}
window.syncListening=()=>{
  if(!document.hidden&&ownsListener()){
    host?.checkListening?.(stopTicket,listenerOwner);
    watchStop();
  }
};
window.nativeListening=(owner,status,background)=>{
  if(owner!==listenerOwner||!ownsListener())return;
  if(background)window.screenSleep();
  // Capture is real but no SDK session exists yet. Stop is available,
  // pause and word events wait for the actual session acknowledgement.
  if(status==="capturing"){
    if(listener==="loading" && !stopIntent && activePassage)
      window.sessionControls.update("capturing",false,false);
    return;
  }
  listenState(status);
};
window.nativeWord=(owner,raw)=>{
  if(owner===listenerOwner&&ownsListener())engineEvent(raw);
};
function requestExamStop(discard){
  examStop=discard?"discard":"finish";
  watchStop();
  try{
    if(discard&&host.cancelExam)host.cancelExam(listenerOwner);
    else host.finishListening(listenerOwner,false);
    return true;
  }catch(_){
    examStop=null;
    window.syncListening();
    return false;
  }
}
window.reconcileListening=(ticket,native,owner=listenerOwner)=>{
  if(ticket!==stopTicket||owner!==listenerOwner||!ownsListener())return;
  if(native==="idle"){
    if(!stopIntent&&!examStop&&listener==="active"&&!window.exam?.capturing())stopIntent="pause";
    listenState("idle");
  }else if(native==="stopping"){
    if(listener!=="stopping")listenState("stopping");
  }else if((stopIntent||examStop)&&!stopRetried){
    stopRetried=true;
    if(examStop==="discard"&&host.cancelExam)host.cancelExam(owner);
    else host.finishListening(owner,stopIntent==="pause");
  }else if(!stopIntent&&!examStop&&native==="active"&&listener==="loading"){
    listenState("active");
  }
};
window.stopRecitation=pause=>{
  if(!pause && pausedSession && listener==="idle" && !window.exam?.capturing()){
    // The recording and its activity were already closed at pause.
    host?.endPausedCue?.(state.sessionCue);
    activePassage=pausedSession;
    stopIntent="end";
    listenState("idle");
    return;
  }
  if(!activePassage || stopIntent || !["active","loading"].includes(listener))return;
  stopIntent=pause?"pause":"end";
  // Lock the buttons before the asynchronous Android acknowledgement. Keep
  // the real listener state until its last recognition events are drained.
  window.sessionControls.update("stopping",false,false,!!pause);
  watchStop();
  try{host.finishListening(listenerOwner,!!pause);}
  catch(_){
    if(activePassage && listener!=="stopping"){
      endStopProbe();stopIntent=null;
      window.sessionControls.update(listener,!!pausedSession,false);
      readerError("تعذر طلب إيقاف التسميع. حاول مجددًا.");
    }
  }
};
window.silencePause=id=>{
  if(listener==="active" && activePassage?.timeout &&
      id && recordingPosition?.id===id)window.stopRecitation(true);
};
// The notice is device-local and can only be acknowledged, never reset by
// a reader backup. Do not fetch the complete service settings at every tap.
let audioNoticeSeen=false;
function start(key, free = false) {
  if (listener !== "idle" || activePassage || window.exam?.capturing() || !host?.start || !validKey(key)) return;
  if(!audioNoticeSeen && host.options){
    if(!parse(host.options()).audioNotice){
      if(!confirm("سيُحفظ آخر ١٠٠ تسجيل للتسميع على جهازك فقط. بدء التسميع؟"))return;
      host.service("audioNotice","seen");
    }
    audioNoticeSeen=true;
  }
  window.verseUI?.stop();
  const resume=free && pausedSession;
  if(resume){
    key=resume.key;free=resume.free;
  }else{
    pausedSession=null;
    resetWords(key);
  }
  const [surah, ayah] = key.split(":").map(Number);
  activePassage={key,free,credited:resume?.credited || new Set(),timeout:state.silenceSeconds,hidden:isHidden() && resume?.hidden!==false};
  stopIntent=null;
  visited=new Set();
  beginWordTracking(free);
  sessionId=Date.now().toString(36);
  const owner=beginListener();
  try{
    host.sessionCue?.(state.sessionCue);
    host.silenceTimeout?.(activePassage.timeout);
    activePassage.owner=owner;
    host.start(surah,ayah,chapterSizes.get(surah),state.pronunciation,free,false,false,owner,resume?.owner||0);
  }catch(_){
    if(listener==="loading")listenState("idle");
    readerError("تعذّر بدء التسميع. حاول مجددًا.");
    return;
  }
  // Queue microphone acquisition before any SVG layout or page loads.
  if(listener==="loading")refreshListenerSurface("loading");
}
function listenState(value) {
  if(value!=="idle"&&!ownsListener())return;
  // beginListener already entered loading before the native acknowledgement.
  if(value===listener && (value==="loading" || value==="stopping"))return;
  if((value==="loading" || value==="active") && (listener==="stopping" || stopIntent || examStop))return;
  if(value==="loading" && listener==="active")return;
  if(value==="idle"||value==="active")endStopProbe();
  if(value==="idle")examStop=null;
  const testing=!!window.exam?.capturing();
  try{
    applyListenerState(value,testing);
  }finally{
    // UI cleanup must not depend on history, feedback, storage or SVG paint.
    if(value==="idle"&&!testing&&activePassage){
      pausedSession=stopIntent==="pause"?activePassage:null;
      activePassage=stopIntent=null;
    }
    listener=value;
    get("pronounce").disabled=value!=="idle";
    get("review").disabled=value!=="idle";
    window.sessionControls.update(value,!!pausedSession,testing && value!=="idle",stopIntent==="pause");
    window.printFollow?.();
    if(value==="stopping")watchStop();
    if(testing)window.exam.listen(value);
    else if(value==="idle" && !panel.hidden)window.refreshTodayCard?.();
  }
}
function applyListenerState(value,testing){
  const closingSession=!testing && value==="idle" && !!activePassage;
  const keepPosition=stopIntent==="pause" || (pausedSession && listener==="loading" && !stopIntent);
  let savedWithHistory=false;
  const endedRecording=value==="idle"?recordingPosition?.id:null;
  if(value==="active" && !recordingPosition && host?.recordingRange){
    const id=host.recordingId();
    if(id)recordingPosition={id};
  }else if(value==="idle" && recordingPosition){
    const {id,first,last}=recordingPosition;
    recordingPosition=null;
    if(first && last)host.recordingRange(id,first,last);
    window.refreshRecordings?.();
  }
  if(!testing && value!=="active")clearReplayView();
  if(!testing && value==="active")pausedSession=null;
  if (!testing && value === "idle" && (listener === "active" || listener === "stopping")) {

    for (const error of liveErrors.values()) state.tested[pageFor(error.key)] = "review";
    if(visited.size) {
      const credited=activePassage?.credited || new Set(),completed=[];
      let verses=0;
      for(const page of visited){
        let full=true;
        for(const key of pageMap()[page]){
          let n=wordCount(key);
          while(n && practiceWords.correct.has(key+":"+n))n--;
          if(n)full=false;
          else if(!credited.has(key)){credited.add(key);verses++;}
        }
        if(full)completed.push(page);
      }
      // logVoice commits the entire reader state. Exclude the finished
      // cursor from that same snapshot, but keep practiceWords for scoring.
      if(closingSession && !keepPosition){
        delete state.lastWord;
        delete state.shownThrough;
        delete state.hintFrom;
      }
      savedWithHistory=logVoice([...visited],completed,activePassage?.hidden===true,host?.audioTime?.() || 0,endedRecording,verses);
    }
  }
  if(closingSession){
    // A pause ends the physical recording, not the reading position.
    // Preserve accepted words across segments so a page can still be completed.
    if(keepPosition){
      pausedSession=activePassage;
      practiceWords.gap=null;
      practiceWords.replay=null;
    }else{
      pausedSession=null;
      // End on the last actual page. Replay pages are display-only.
      resetWords(state.selection || pageMap()[state.page][0]);
    }
    pageSince=Date.now();lastBrowse=null;
    activePassage=stopIntent=null;
    if(!savedWithHistory)save();
  }
  listener = value;
  syncLight();
  if(value==="idle"){practiceWords.free=false;practiceWords.locating=false;}
  if(!testing && value!=="loading")refreshListenerSurface(value);
}
function refreshListenerSurface(value){
    if(value==="active" && current && followReadingPosition()){
      // jump() has already requested the correct page.
    }else {refreshLabels();paint();}
}
let tapTimer, tapPoint;
// The source enlarges the last short rows of many surahs. Use one em
// size, keeping the glyphs proportional and distributing spare space in RTL.
// Reserve space for the complete marker (including its digits) before
// distributing the gaps. All dimensions here are in the 345-unit page.
const markerWidth=19.2;
// The two opening pages of the print use a smaller drawing frame.
const printFrame=svg=>Number(svg.dataset.page)<=2 ? .8 : 1;
function fitPrintMarkers(svg){
  if(svg.dataset.laidOut)return;
  const offsets=printMarkerOffsets[svg.dataset.page];
  const marks=svg.querySelectorAll(".ayah-mark");
  if(!marks.length)return;
  const m=svg.getScreenCTM().inverse().multiply(marks[0].getScreenCTM());
  const transforms=Array.from(marks,(mark,i)=>{
    const b=mark.getBBox(),cx=b.x+b.width/2,cy=b.y+b.height/2;
    const scale=markerWidth*printFrame(svg)/(b.width*Math.abs(m.a));
    const [dx,dy]=offsets?.[i]||[0,0];
    return "translate("+(cx+dx/(2*m.a))+" "+(cy+dy/(2*m.d))+") scale("+scale+") translate("+(-cx)+" "+(-cy)+")";
  });
  marks.forEach((mark,i)=>mark.setAttribute("transform",transforms[i]));
  svg.dataset.laidOut="1";
}
// QPC 1441 layout, is_centered on ayah rows before Ad-Duha.
// Old Madinah has no short rows in this range outside the opening spread.
const centeredV4Ends=new Set(["13:43","53:62","55:78","58:22","80:42","88:26","89:30"]);
function fitTextRow(row,y,classic,opening){
  let ink=0,fixed=0,left=Infinity,right=-Infinity;
  for(const item of row){
    const {node,box,x,em}=item;
    const mark=node.classList.contains("medallion");
    if(mark)fixed+=markerWidth;
    item.scale=mark?markerWidth/box.width:classic?em:.00702;
    item.dy=mark?(box.y+box.height/2)*(item.scale-(classic?em:.00702)):0;
    ink+=item.scale*box.width;
    left=Math.min(left,x+box.x*em);
    right=Math.max(right,x+(box.x+box.width)*em);
  }
  const slots=row.length-1;
  // Use the 0.0.7 layout for the opening spread and Ad-Duha through An-Nas.
  // Check the row itself because a page may contain more than one surah.
  const first=row[0].node.dataset;
  const key=first.wordVerse || first.verseNumber || first.sign || first.token;
  const preserve=opening || parseInt(key,10)>=93;
  if(preserve && classic && !fixed)return;
  const end=row[row.length-1].node.dataset.verseNumber;
  const centered=!classic && centeredV4Ends.has(end);
  const span=preserve && fixed?Math.min(329,Math.max(classic?right-left:325,ink+1.3*slots)):325;
  // Keep the number at its standard size and reserve clear space on
  // both sides. Scale only crowded lines, equally on both axes.
  const available=span-fixed-(classic || (preserve && fixed)?1.3:.8)*slots;
  if(ink-fixed>available+.00001 && available>0){
    const factor=available/(ink-fixed);
    for(const item of row)if(!item.node.dataset.verseNumber)item.scale*=factor;
    ink=fixed+available;
  }
  const space=slots?Math.max(0,(span-ink)/slots):0;
  const gap=preserve||centered?Math.min(classic?12:6,space):space;
  let cursor=(345+ink+slots*gap)/2;
  for(const {node,box,scale,dy} of row){
    const x=cursor-(box.x+box.width)*scale;
    node.dataset.baseTransform="translate("+x+" "+(y+dy)+") scale("+scale+" "+(-scale)+")";
    cursor-=box.width*scale+gap;
  }
}
function layoutRows(svg) {
  const opening=Number(svg.dataset.page)<=2;
  if(svg.dataset.classic){
    const lines=new Map();
    for(const node of svg.querySelectorAll(":scope > g[transform]")){
      node.dataset.baseline=node.transform.baseVal.getItem(0).matrix.f;
      node.dataset.baseTransform=node.getAttribute("transform");
      const list=node.transform.baseVal,first=list.getItem(0).matrix;
      if(node.dataset.token || node.dataset.verseNumber || node.dataset.sign){
        if(!lines.has(first.f))lines.set(first.f,[]);
        lines.get(first.f).push({node,box:node.getBBox(),x:first.e,em:Math.abs(list.getItem(1).matrix.a)});
      }
      const flower=node.querySelector("[data-flower]");
      if(flower){
        const kind=division(node.dataset.wordVerse||node.dataset.sign);
        if(kind)flower.dataset.rub=kind;
        if(kind==="crowned"){
          const box=flower.getBBox(),m=flower.transform.baseVal.getItem(0).matrix;
          crown(node,box.x+box.width/2+m.e,box.y+box.height/2+m.f,box.width/8);
        }
      }
    }
    for(const [y,row] of lines)fitTextRow(row,y,true,opening);
    svg.dataset.laidOut="1";
    return;
  }
  // A detached subpixel contour far outside the word on page 289
  // inflates its hit box by 83 units. Match only this exact source defect.
  if(svg.dataset.page==="289"){
    const stray="M14109 1387H14082Q14093 1403 14100 1403Q14109 1401 14109 1387Z";
    const path=svg.querySelector('[data-token="17:69:14"] path[d*="M14109 1387"]');
    if(path)path.setAttribute("d",path.getAttribute("d").replace(stray,""));
  }
  alignWaqf(svg);
  wordStars(svg);
  const rows = new Map();
  for (const node of svg.querySelectorAll(":scope > g[transform]")) {
    const list = node.transform.baseVal;
    const y = list.getItem(0).matrix.f;
    node.dataset.baseline = y;
    node.dataset.baseTransform = node.getAttribute("transform");
    if (node.dataset.heading || list.numberOfItems < 2) continue;
    // Sajdah bars in the source are offset by the advance width a second
    // time. Keep each bar above its word, inside the same word group.
    for (const path of node.querySelectorAll('path[transform]:not([transform="translate(0 0)"])')) {
      if (/^M-?\d+ \d+(?:H-?\d+V\d+H-?\d+|V\d+H-?\d+V\d+)Z/.test(path.getAttribute("d")))
        path.setAttribute("transform","translate(0 0)");
    }
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push({node, box:node.getBBox(), x:list.getItem(0).matrix.e,
      em:Math.abs(list.getItem(list.numberOfItems-1).matrix.a)});
  }
  for (const [y,row] of rows)fitTextRow(row,y,false,opening);
  svg.dataset.laidOut = "1";
}
function fitPage(svg){
  if (!svg || !panel.hidden || !reader.clientWidth || !reader.clientHeight) return;
  if(svg.dataset.source && window.fitPrint)return window.fitPrint();
  const print = reader.dataset.mode === "print";
  const signature=[reader.clientWidth,reader.clientHeight,state.zoomed,state.spacing,print].join("/");
  if (svg.dataset.fit === signature) return;
  // Keep a fixed frame per edition. Invisible verse hit areas and decorations
  // near the margins must never change the zoom factor between pages.
  const inset = state.zoomed ? (print ? 2 : 7) : 0;
  const width = 345 - 2*inset;
  const height = 550-2*inset;
  const room = width * reader.clientHeight / Math.max(1,svg.clientWidth) - height;
  const extra = !print && state.spacing ? Math.max(0,Math.min(room-4,110)) : 0;
  if(print)fitPrintMarkers(svg);
  if (!print) {
    if (!svg.dataset.laidOut) layoutRows(svg);
    for (const node of svg.querySelectorAll(":scope > g[data-baseline]")) {
      const shift=(Number(node.dataset.baseline)-275)*extra/550;
      node.setAttribute("transform","translate(0 "+shift+") "+node.dataset.baseTransform);
    }
  }
  // Hafs pages 1 and 2 use a displaced original frame for the opening spread.
  if(!svg.dataset.origin)svg.dataset.origin=svg.viewBox.baseVal.x+" "+svg.viewBox.baseVal.y;
  const [ox,oy]=print?svg.dataset.origin.split(" ").map(Number):[0,0];
  const box=[ox+inset,oy+inset-extra/2,width,height+extra];
  // Center the opening spread after line spacing, including the heading
  // and basmala. Keep the same scale while individual words are hidden.
  if(svg.dataset.page==="1" || svg.dataset.page==="2"){
    const ext=svg.getBBox();
    if(ext.width && ext.height){
      if(print){
        box[2]=width*printFrame(svg);
        box[3]=height*printFrame(svg);
      }
      box[0]=ext.x+(ext.width-box[2])/2;
      box[1]=ext.y+(ext.height-box[3])/2;
    }
  }
  svg.setAttribute("viewBox",box.join(" "));
  svg.dataset.fit=signature;
  if(svg===reader.firstElementChild)window.verseUI?.refreshSelection();
}
if(window.ResizeObserver)new ResizeObserver(()=>fitPage(reader.querySelector("svg"))).observe(reader);
else window.addEventListener("resize",()=>fitPage(reader.querySelector("svg")));
reader.onclick = event=>{
  if(suppressClick || event.target.closest("button"))return;
  const key=event.target.closest("[data-word-verse]")?.dataset.wordVerse;
  if(tapTimer && tapPoint.page===state.page && Math.hypot(event.clientX-tapPoint.x,event.clientY-tapPoint.y)<48){
    clearTimeout(tapTimer);tapTimer=null;commit({zoomed:!state.zoomed});fitPage(reader.querySelector("svg"));return;
  }
  clearTimeout(tapTimer);tapPoint={x:event.clientX,y:event.clientY,page:state.page};
  tapTimer=setTimeout(()=>{
    tapTimer=null;
    if(panel.hidden && !document.hidden && !window.verseUI?.tap() && validKey(key))verseMenu(key);
  },300);
};
// Only the first SVG owns the reading cursor. The neighboring page borrows
// its own cached word map and is not committed until the finger lifts.
let finishSlide=null;
const pageShift=x=>"translate3d("+x+"px,0,0)";
function detachPreview(g){
  if(g?.front)g.front.style.transform="";
  if(g?.side){
    g.side.classList.remove("page-neighbor");
    g.side.style.transform="";
    g.side.remove();g.side=null;
  }
}
function cancelPageGesture(){
  finishSlide?.();detachPreview(gesture);
  gesture=null;clearTimeout(tapTimer);tapTimer=null;
}
function positionPreview(g){
  const offset=g.side?g.dx:Math.sign(g.dx)*Math.min(16,Math.abs(g.dx)*.12);
  g.front.style.transform=pageShift(offset);
  if(g.side)g.side.style.transform=pageShift(offset-g.dir*g.width);
}
async function previewNeighbor(g,dir){
  detachPreview(g);
  g.dir=dir;
  const target=g.page+dir;
  if(target<1 || target>604 || !dir)return;
  const directory=pageDirectory(),file=pagePath(directory,target);
  try{
    let entry=readyPages.get(file);
    if(!entry){
      const svg=await loadSource(file);
      if(g!==gesture || g.dir!==dir || g.side || directory!==pageDirectory())return;
      entry=preparePage(svg,file,target,directory);
    }
    g.side=entry.content;
    g.side.classList.add("page-neighbor");
    reader.append(g.side);
    fitPage(g.side);
    paintPageRows(entry.paintRows);
    positionPreview(g);
  }catch(_){
    // On a cache miss only a committed page can request a remote download.
    if(g===gesture && dir===g.dir){
      if(g.side){detachPreview(g);readyPages.delete(file);}
      pendingPages.delete(file);
    }
  }
}
function settleSwipe(g,dir){
  const from=g.front,side=g.side,sign=g.dir;
  const start=g.dx||0;
  detachPreview(g);
  if(dir)jump(g.page+dir,null,false,true);
  const current=reader.firstElementChild;
  if(!side || !from || current!==(dir?side:from) || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  animatePageTurn({front:from,side,dir:sign,width:g.width},dir,start);
}
function animatePageTurn(g,dir,start){
  const {front:from,side,dir:sign}=g;
  if(!g.width)return;
  const other=dir?from:side;
  other.classList.add("page-neighbor");
  reader.append(other);
  const end=dir*g.width;
  const timing={duration:Math.round(95+100*Math.abs(end-start)/g.width),easing:"cubic-bezier(.2,.7,.25,1)",fill:"both"};
  const slide=(node,x)=>node.animate([{transform:pageShift(start-x)},{transform:pageShift(end-x)}],timing);
  const a=slide(from,0),b=slide(side,sign*g.width);
  const done=()=>{
    if(finishSlide!==done)return;
    finishSlide=null;
    other.remove();other.classList.remove("page-neighbor");
    a.cancel();b.cancel();
  };
  finishSlide=done;b.onfinish=done;
}
reader.addEventListener("pointercancel",cancelPageGesture);
reader.addEventListener("pointerdown",event=>{
  finishSlide?.();
  if(!event.isPrimary || event.button!==0){cancelPageGesture();return;}
  if(event.target.closest("button"))return;
  // A second contact may be a hold. Defer the previous tap action while preserving double tap.
  clearTimeout(tapTimer);
  gesture={x:event.clientX,y:event.clientY,id:event.pointerId,at:event.timeStamp,
    page:displayPage(),width:reader.clientWidth,lastX:event.clientX,lastAt:event.timeStamp};
});
reader.addEventListener("pointermove",event=>{
  if(!gesture || event.pointerId!==gesture.id)return;
  const dx=Math.abs(event.clientX-gesture.x),dy=Math.abs(event.clientY-gesture.y);
  if(!gesture.dragging && dx+dy<10)return;
  clearTimeout(tapTimer);tapTimer=null;
  const g=gesture;
  if(!g.dragging && (dx<10 || dx<dy*1.08))return;
  if(!g.dragging){
    g.dragging=true;
    if(!reader.hasPointerCapture(event.pointerId))reader.setPointerCapture(event.pointerId);
    const front=reader.firstElementChild;
    if(front?.dataset.page===String(g.page) && !front.dataset.source)g.front=front;
  }
  const dt=event.timeStamp-g.lastAt;
  if(dt>0)g.velocity=(event.clientX-g.lastX)/dt;
  g.lastX=event.clientX;g.lastAt=event.timeStamp;
  g.dx=Math.max(-g.width,Math.min(g.width,event.clientX-g.x));
  if(g.front){
    const dir=Math.sign(g.dx);
    if(g.dir!==dir)previewNeighbor(g,dir);
    positionPreview(g);
  }
});
reader.addEventListener("pointerup",event=>{
  if(!gesture || gesture.id!==event.pointerId)return;
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  const elapsed=event.timeStamp-gesture.at;
  const g=gesture;gesture=null;
  if(!g.dragging && Math.hypot(dx,dy)<10)return;
  clearTimeout(tapTimer);tapTimer=null;
  suppressClick=true;
  setTimeout(()=>suppressClick=false,240);
  const velocity=event.timeStamp-g.lastAt<100?(g.velocity||0):0;
  const sign=Math.sign(dx);
  const distance=Math.abs(dx);
  const fast=elapsed<220 || velocity*sign>.35;
  const commitTurn=distance>=(fast?10:g.width*.26) && (g.dragging || distance>=Math.abs(dy)*1.08)
    && velocity*sign>-.35 && pageNumber(g.page+sign)!==g.page;
  if(g.dir && sign!==g.dir)detachPreview(g);
  settleSwipe(g,commitTurn?sign:0);
});
get("index").onclick = showMenu;
const locationPicker=get("locationPicker");
locationPicker.setAttribute("aria-description","اضغط مطولًا للبحث عن كلمة في القرآن");
locationPicker.onclick=showIndex;
locationPicker.oncontextmenu=event=>event.preventDefault();
let locationHold;
function cancelLocationHold() {
  if (!locationHold) return;
  clearTimeout(locationHold.timer);
  locationHold=null;
}
locationPicker.onpointerdown=event=>{
  cancelLocationHold();
  if (!event.isPrimary || event.button!==0) return;
  const {pointerId,clientX,clientY}=event;
  // Suppress the compatibility mousedown on the newly opened sheet.
  // Otherwise lifting a finger blurs search and dismisses the keyboard.
  if (event.pointerType==="touch") event.preventDefault();
  locationPicker.setPointerCapture(pointerId);
  const timer=setTimeout(()=>{
    locationHold=null;
    if (!panel.hidden || document.hidden || pressedView?.control!==locationPicker) return;
    invalidatePress();
    showVerseSearch();

  },480);
  locationHold={timer,pointerId,clientX,clientY};
};
locationPicker.onpointermove=event=>{
  const start=locationHold;
  if (start && start.pointerId===event.pointerId &&
      Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY)>12) {
    cancelLocationHold();
    invalidatePress();
  }
};
locationPicker.onpointerup=locationPicker.onpointercancel=locationPicker.onlostpointercapture=cancelLocationHold;
get("savedVerses").onclick=()=>showBookmarks(null);
get("settings").onclick=showSettings;
get("pronounce").onclick=()=>{
  if(listener==="idle" && commit({pronunciation:!state.pronunciation})){
    refreshLabels();

  }
};
get("hint").onclick = () => isHidden() ? hint() : openPaperPicker();
get("backPanel").onclick = closeOpenPanel;
get("closePanel").onclick = closeScreen;
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && closeOpenPanel()) event.preventDefault();
});
get("hide").onclick = () => {
    cancelPageGesture();
    state.hide=!state.hide;
    if(activePassage && !state.hide)activePassage.hidden=false;
    if(pausedSession && !state.hide)pausedSession.hidden=false;
    if(state.printSource) {
      if(isHidden())reader.classList.add("awaiting-mask");
      render();
    } else { refreshLabels();paint(); }
    queueReaderSave();
};
get("mic").onclick = () => {
  if(!panel.hidden || document.hidden || window.exam?.capturing())return;
  if (listener !== "idle") window.stopRecitation(false);
  else start(state.selection || pageMap()[state.page][0],true);
};
let lastBrowse=null, pageSince=Date.now();
let readingTimer=null;
function syncReadingClock(){
  const visible=!document.hidden && panel.hidden && stateReadable;
  if(!visible){
    clearInterval(readingTimer);readingTimer=null;
    pageSince=Date.now();
    return;
  }
  if(readingTimer!==null)return;
  pageSince=Date.now();
  readingTimer=setInterval(()=>{
    if(reader.getAttribute("aria-busy") || !reader.querySelector("svg"))return;
    state.readingSeconds+=15;
    if(listener==="active")state.listeningSeconds+=15;
    unsaved=true;
    if(listener==="idle" && !isHidden() && Date.now()-pageSince>=12000 && lastBrowse!==state.page){
      if(logBrowse(state.page))lastBrowse=state.page;
    }
  },15000);
}
document.addEventListener("visibilitychange",()=>{
  syncReadingClock();
  if(document.hidden){
    cancelPageGesture();clearTimeout(warmTimer);clearTimeout(previewTimer);
  }else {
    window.downloadChanged?.();refreshContent?.();
    window.syncListening();
  }
});
syncReadingClock();
setupReview();
resetWords(state.selection||pageMap()[state.page][0]);
render();
if(migrateErrors)queueReaderSave();
if (!stateReadable) readerError("تعذر قراءة بياناتك المحفوظة. يمكنك متابعة القراءة، لكن حفظ التغييرات متوقف.");
