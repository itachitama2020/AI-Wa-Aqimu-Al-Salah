"use strict";

const get = (id) => document.getElementById(id);
const reader = get("reader");
const panel = get("panel");
const body = get("panelBody");
const themes = {
  gold: "ذهبي دافئ", silver: "فضي بارد", ivory: "عاجي", sand: "رملي",
  sage: "أخضر هادئ", blue: "أزرق ضبابي", night: "أخضر ليلي"
};
const editions = {
  print: "مصحف المدينة • حفص",
  color: "التجويد الملوّن • المدينة ١٤٤١ هـ",
  mono: "صفحات التجويد • حبر موحّد"
};
const host = window.Host;
const defaults = () => ({
  ui: "light", review:{active:"",groups:[]}, awake:false, spacing:true, weight:"medium", practice: {}, activity: {}, theme: "gold", edition: "color", page: 1, hide: false, pronunciation: false,
  selection: null, marks: [], notes: {}, lists: {}, errors: [], tested: {}, khatma: [],
  readingSeconds: 0, listeningSeconds: 0
});
const parse = (text) => { try { return JSON.parse(text) || {}; } catch (_) { return {}; } };
const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const validKey = (key) => owns(Quran.verses, key);
const pageNumber = (value) => Math.max(1, Math.min(604, Math.trunc(Number(value) || 1)));

function normalize(input) {
  const result = defaults();
  if (["light","dark","calm"].includes(input.ui)) result.ui = input.ui;
  if(isRecord(input.review) && Array.isArray(input.review.groups))result.review=input.review;
  if(["original","medium","bold"].includes(input.weight))result.weight=input.weight;
  result.awake=input.awake===true;
  result.spacing=input.spacing!==false;
  if (isRecord(input.practice)) result.practice = input.practice;
  if (isRecord(input.activity)) result.activity = input.activity;
  if (owns(themes, input.theme)) result.theme = input.theme;
  if (owns(editions, input.edition)) result.edition = input.edition;
  result.page = pageNumber(input.page);
  result.hide = input.hide === true;
  result.pronunciation = input.pronunciation === true;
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
  if (Array.isArray(input.errors)) result.errors = input.errors.filter((error) =>
    isRecord(error) && validKey(error.key) && Number.isFinite(error.date))
    .map((error) => ({
      id: String(error.id || "").slice(0, 120), key: error.key,
      kind: String(error.kind || "").slice(0, 120), expected: String(error.expected || "").slice(0, 200),
      date: error.date, word:error.word, recording:error.recording, at:error.at
    }));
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

let stateReadable = true;
let state;
try {
  const raw = host ? host.initial() : localStorage.getItem("reader") || "{}";
  const initial = JSON.parse(raw);
  if (!isRecord(initial)) throw Error("reader-state");
  state = normalize(initial);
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
let revealed = new Set();
let liveErrors = new Map();
let svgGroups = new Map();
let wordGroups = new Map();
let gesture;
let suppressClick = false;
const allKeys = Object.keys(Quran.verses);
const ordinals = new Map(allKeys.map((key, index) => [key, index]));
const pageMap = (edition = state.edition) => edition === "print" ? Quran.madinah : Quran.v4;
const pageFor = (key) => Number(Object.keys(pageMap()).find((p) => pageMap()[p].includes(key)) || 1);
const numberFormat = new Intl.NumberFormat("ar-u-nu-arab", {useGrouping: false});
const arabic = (number) => numberFormat.format(Number(number));
const keyFrom = (word) => word ? word.surah + ":" + word.ayah : null;

function isHidden(){return state.hide || reviewActive();}
function syncLight(){host?.keepAwake?.(state.awake && !panel.open && !document.hidden);}
document.addEventListener("visibilitychange",syncLight);
function closeOpenPanel() {
  if (!panel.open) return false;
  if (panelBack) panelBack();
  else panel.close();
  return true;
}

function save(value = state) {
  if (!stateReadable) {
    notice("تعذر قراءة بياناتك المحفوظة. يمكنك متابعة القراءة، لكن حفظ التغييرات متوقف.");
    return false;
  }
  try {
    const json = JSON.stringify(value);
    if (!host) localStorage.setItem("reader", json);
    else if (host.save(json) === false) throw Error("save");
    return true;
  } catch (_) {
    notice("تعذر حفظ التغيير. حاول مرة أخرى.");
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
  exitReview();
  stateReadable = true;
  state = normalize(parse(value));
  current = null;
  revealed.clear();
  liveErrors.clear();
  resetWords(state.selection || pageMap()[state.page][0]); cleanActivity(); panel.close();
  render();
  notice("استُعيدت الإعدادات وبيانات القراءة.");
}
function notice(text) {
  const banner = get(panel.open ? "panelStatus" : "status");
  get("status").classList.add("status-empty");
  get("panelStatus").textContent = "";
  banner.textContent = text;
  banner.classList.remove("status-empty");
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    banner.classList.add("status-empty");
    banner.textContent = "";
  }, 6500);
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
  button.addEventListener("click", action);
  parent.append(button);
  return button;
}
function row() {
  const node = element("div"); node.className = "row"; body.append(node); return node;
}
function openPanel(title, back = null, full = false) {
  panel.classList.remove("navigator");
  panel.classList.toggle("full", full);
  document.body.classList.toggle("in-settings",full);
  const heading = get("panelTitle");
  heading.textContent = title;
  panelBack = back;
  get("backPanel").hidden = !back;
  body.replaceChildren();
  get("panelStatus").textContent = "";
  if (!panel.open) panel.showModal();
  syncLight();
  panel.scrollTop = 0;
  heading.focus();
}
function jump(page, key = null, keepReview = false) {
  if(!keepReview && reviewActive())exitReview();
  state.page = pageNumber(page); pageSince=Date.now(); lastBrowse=null;
  state.selection = key;
  if (listener === "idle" && (!keepReview || !practiceWords.free)) resetWords(key || pageMap()[state.page][0]);
  if (panel.open && listener==="idle") panel.close();
  save();
  render();
}
function selectVerse(key) { jump(pageFor(key), key); }
function refreshLabels() {
  const keys = pageMap()[state.page] || [];
  const key = keys.includes(state.selection) ? state.selection : keys[0];
  const chapter = key?.split(":")[0];
  const juz = Math.max(1, Quran.juz.filter((first) => ordinals.get(first) <= ordinals.get(key)).length);
  document.body.dataset.ui = state.ui;
  reader.dataset.theme = state.theme;
  get("position").textContent = Quran.chapters[chapter].split(" ").slice(1).join(" ") || Quran.chapters[chapter];
  get("position").dataset.chapter=chapter;
  get("position").setAttribute("aria-label",Quran.chapters[chapter]);
  reader.dataset.weight=state.weight;
  get("awake").setAttribute("aria-pressed",state.awake);
  get("pronounce").setAttribute("aria-pressed",state.pronunciation);
  syncLight();
  get("juz").textContent = "الجزء " + arabic(juz);
  get("pageButton").textContent = arabic(state.page);
  get("pageButton").setAttribute("aria-label","صفحة " + arabic(state.page));
  get("hide").setAttribute("aria-pressed", isHidden());
  get("hint").disabled = !isHidden();
  get("hide").setAttribute("aria-label",isHidden()?"إظهار الكلمات":"إخفاء الكلمات");
}
async function render() {
  refreshLabels();
  const request = ++generation;
  const directory = state.edition === "print" && !isHidden() && listener === "idle" ? "hafs" : "tajweed";
  reader.dataset.mode = directory === "tajweed" && state.edition === "print" ? "mono" : state.edition;
  const file = "pages/" + directory + "/" + String(state.page).padStart(3, "0") + ".svg";
  try {
    const svgText = await readPage(file);
    if (request !== generation) return;
    const svg = new DOMParser().parseFromString(svgText, "image/svg+xml").documentElement;
    if (svg.localName !== "svg") throw Error("asset");
    const content = document.importNode(svg, true);
    content.setAttribute("aria-hidden", "true");
    reader.replaceChildren(content);
    svgGroups = new Map(); wordGroups = new Map();
    if(directory==="tajweed")fixHeadings(content,state.page);
    mapWords(content, directory);
    paint();
    fitPage(content);
  } catch (_) {
    if (request !== generation) return;
    const message = element("div");
    message.className = "load";
    message.append(element("p", "تعذر عرض الصفحة."));
    button("إعادة المحاولة", render, message);
    reader.replaceChildren(message);
    notice("تعذر عرض الصفحة.");
  }
}
function readPage(path) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", path);
    request.onload = () => request.responseText && (request.status === 0 || request.status === 200)
      ? resolve(request.responseText) : reject(Error("page"));
    request.onerror = reject;
    request.send();
  });
}
function verseLabel(key) {
  const [surah, ayah] = key.split(":");
  return Quran.chapters[surah] + " · آية " + arabic(ayah);
}
function showPageVerses() {
  openPanel("آيات الصفحة " + arabic(state.page), showMenu);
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
  state.selection = key; save();
  openPanel(verseLabel(key), back);
  const verse = element("p", isHidden() ? "الكلمات مخفية" : Quran.verses[key]); verse.className = "verse"; body.append(verse);
  const options = row();
  button("سمّع من هذه الآية", () => { panel.close(); start(key); }, options, "primary");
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
    paint(); panel.close(); notice("تم تحديث الملاحظة.");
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
  for (const [name, verses] of Object.entries(state.lists)) {
    button(name, () => {
      if (!verses.includes(key) && !commit({lists: {...state.lists, [name]: [...verses, key]}})) return;
      panel.close(); notice("أُضيفت الآية إلى القائمة.");
    }, row());
  }
  const field = element("input"); field.setAttribute("aria-label", "اسم القائمة الجديدة"); field.placeholder = "اسم القائمة الجديدة"; field.maxLength = 50; body.append(field);
  button("إنشاء القائمة", () => {
    const name = field.value.trim();
    if (!name || owns(state.lists, name)) return;
    if (!commit({lists: {...state.lists, [name]: [key]}})) return;
    panel.close(); notice("تم إنشاء القائمة.");
  }, row(), "primary");
}
function showMarks() { showBookmarks(); }
function showList(name, keys) {
  openPanel(name, showMarks);
  for (const key of keys) {
    const line = row();
    button(verseLabel(key), () => selectVerse(key), line);
    const remove = button("إزالة", () => {
      const lists = {...state.lists, [name]: keys.filter((item) => item !== key)};
      if (commit({lists})) showList(name, lists[name]);
    }, line);
    remove.setAttribute("aria-label", "إزالة " + verseLabel(key));
  }
  button("حذف القائمة", () => {
    if (!confirm("حذف هذه القائمة؟")) return;
    const lists = {...state.lists};
    delete lists[name];
    if (commit({lists})) showMarks();
  }, row());
}
function showIndex() {
  openPanel("السور",null,true);
  panel.classList.add("navigator");
  const field = element("input"); field.setAttribute("aria-label", "اسم السورة أو رقمها"); field.placeholder = "اسم السورة أو رقمها"; body.append(field);
  const stack = element("div"); stack.className = "stack picker"; body.append(stack);
  const clean = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/ٱ/g, "ا");
  function update() {
    stack.replaceChildren();
    const query = clean(field.value.trim()).replace(/[٠-٩]/g, (char) => String("٠١٢٣٤٥٦٧٨٩".indexOf(char)));
    for (const [i, name] of Object.entries(Quran.chapters)) {
      if (!clean(name).includes(query) && !i.startsWith(query)) continue;
      const entry = button(arabic(i) + " · " + name, () => selectVerse(i + ":1"), stack, "entry");
      if (!query && i === get("position").dataset.chapter) centerEntry(entry);
    }
  }
  field.oninput = update; update();
}
function centerEntry(entry) {
  entry.setAttribute("aria-current","true");
  requestAnimationFrame(() => {
    if (entry.isConnected) entry.parentElement.scrollTop = entry.offsetTop -
      (entry.parentElement.clientHeight - entry.offsetHeight) / 2;
  });
}
function showPage() {
  openPanel("الصفحات",null,true);
  panel.classList.add("navigator");
  const field = element("input");
  field.inputMode = "numeric"; field.enterKeyHint = "go"; field.maxLength = 3;
  field.placeholder = "رقم الصفحة من ١ إلى ٦٠٤"; field.setAttribute("aria-label","رقم الصفحة");
  field.pattern="[0-9٠-٩۰-۹]*";
  const go = button("انتقال", () => {
    const n = Number(field.value);
    if (n >= 1 && n <= 604) {
      field.blur();
      jump(n);
      reader.tabIndex=-1;
      reader.focus({preventScroll:true});
    } else notice("اختر صفحة من ١ إلى ٦٠٤");
  },body,"primary");
  body.insertBefore(field,go);
  const list = element("div"); list.className = "stack picker"; body.append(list);
  function filter() {
    field.value = field.value.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16)).replace(/\D/g,"").slice(0,3);
    list.replaceChildren();
    const q = field.value;
    for(let p=1;p<=604;p++){
      if(q && !String(p).startsWith(q)) continue;
      const first = pageMap()[p][0];
      const entry = button("صفحة " + arabic(p) + "  ·  " + verseLabel(first), ()=>jump(p),list,"entry");
      if (!q && p===state.page) centerEntry(entry);
    }
    if (q) list.scrollTop = 0;
  }
  const controls=row();
  button("السابقة",()=>jump(state.page-1),controls).disabled=state.page===1;
  button(zoomed?"الحجم الأصلي":"تكبير",()=>{
    zoomed=!zoomed; fitPage(reader.querySelector("svg")); panel.close();
  },controls);
  button("التالية",()=>jump(state.page+1),controls).disabled=state.page===604;
  field.oninput=filter; field.onkeydown=e=>{
    if(e.key==="Enter"){
      e.preventDefault();
      if(!e.repeat) go.click();
    }
  };
  filter();
}
function showJuz() {
  openPanel("الأجزاء",null,true);
  panel.classList.add("navigator");
  const list = element("div"); list.className = "stack picker"; body.append(list);
  Quran.juz.forEach((key,i)=>{
    const label="الجزء "+arabic(i+1);
    const entry=button(label+" · "+verseLabel(key),()=>selectVerse(key),list,"entry");
    if(label===get("juz").textContent)centerEntry(entry);
  });
}
function showMenu(){
  openPanel("القائمة الرئيسية",null,true);
  button("العلامات المحفوظة",showBookmarks,row(),"entry");
  todayCard();
  const list=element("div"); list.className="stack"; body.append(list);
  for(const [name,action] of [["مجموعات الحفظ والمراجعة",()=>showReviewGroups(showMenu)],["الخطط والختمات",showPlans],
    ["سجل القراءة",showHistory],["التسجيلات الصوتية",showRecordings],["الإحصائيات والإنجازات",showActivity],
    ["متتبع الأخطاء",()=>showErrors()],["آيات الصفحة",showPageVerses],["تقدّم المصحف",showStats]]) button(name,action,list,"entry");
}
function choice(label, choices, selected, change) {
  body.append(element("h3", label));
  const select = element("select"); select.setAttribute("aria-label", label);
  for (const [id, name] of Object.entries(choices)) {
    const option = element("option", name); option.value = id; select.append(option);
  }
  select.value = selected; select.onchange = () => change(select.value); body.append(select);
}
function showSettings() {
  openPanel("الإعدادات",null,true);
  choice("واجهة التطبيق",{light:"فاتحة",dark:"داكنة",calm:"الوضع الهادئ"},state.ui,ui=>{if(commit({ui}))refreshLabels();});
  body.append(element("h3","خلفية المصحف"));
  const swatches=element("div"); swatches.className="swatches"; body.append(swatches);
  for(const [theme,label] of Object.entries(themes)){
    const sample=button("",()=>{if(commit({theme})) {
      refreshLabels();
      for(const item of swatches.children)item.setAttribute("aria-pressed",item===sample);
    }},swatches);
    sample.setAttribute("aria-label",label);sample.setAttribute("aria-pressed",state.theme===theme);
    sample.style.backgroundColor=({gold:"#fcf1d7",silver:"#eef0f2",ivory:"#fffdf4",sand:"#f4e2ca",sage:"#e7efd9",blue:"#e8f2f9",night:"#142924"})[theme];
  }
  choice("طبعة المصحف", editions, state.edition, (value) => {
    const key = state.selection || pageMap()[state.page][0];
    state.edition = value; state.page = pageFor(key); save(); render();
  });
  body.append(element("p","عند إخفاء الكلمات أو التسميع في طبعة حفص تُعرض الآيات نفسها بتخطيط المدينة ذي الحبر الموحّد لتحديد كل كلمة."));
  choice("سماكة خط المصحف",{original:"الأصلية",medium:"متوسطة",bold:"سميكة"},state.weight,weight=>{
    if(commit({weight})) refreshLabels();
  });
  choice("تباعد أسطر طبعة الكلمات",{auto:"يتكيّف مع مساحة الشاشة",fixed:"الأصلي"},state.spacing?"auto":"fixed",mode=>{
    if(commit({spacing:mode==="auto"}))fitPage(reader.querySelector("svg"));
  });
  body.append(element("p","يُحفظ التباعد الأصلي في رسم حفص الموحّد. فحص النطق متاح من أقصى يسار شريط التسميع قبل بدء الجلسة."));
  button("النسخ الاحتياطي والاستعادة", showBackups, row(), "primary");
  button("مشاركة التطبيق",showSharing,row());
  button("التحديثات",showUpdates,row());
  body.append(element("p", "التسميع عبر Tilawa. نتائج النطق للمراجعة مع معلّم. يجري التعرف محليًا بعد تنزيل النموذج أول مرة."));
}
function backup(action) {
  if (listener !== "idle") {
    notice("أوقف التسميع أولًا لاستخدام النسخ والاستعادة.");
    return;
  }
  host?.backup(action);
}
function showBackups() {
  openPanel("النسخ الاحتياطي والاستعادة", showSettings,true);
  const prefs=parse(host?.options?.());
  choice("طريقة النسخ",{manual:"يدوي",auto:"تلقائي يوميًا على هذا الجهاز"},prefs.backup||"manual",v=>host?.service("backup",v));
  const date=element("p");date.id="lastBackup"; body.append(date);
  lastBackup(prefs.last);
  button("حفظ الآن على الجهاز",()=>host?.service("save",""),row(),"primary");
  button("استعادة النسخة المحلية",()=>backup("local"),row());
  body.append(element("p","النسخة التلقائية خاصة بهذا الجهاز وتُحذف عند إزالة التطبيق. احفظ ملفًا خارجيًا للنقل أو لاستعادته بعد الحذف."));
  body.append(element("p", "تشمل النسخة المظهر والإعدادات وموضع القراءة والفواصل والملاحظات والقوائم والأخطاء والختمة. تُستثنى التسجيلات والنموذج."));
  button("نسخ إلى Google Drive الخاص", () => backup("upload"), row(), "primary");
  button("استعادة من Google Drive الخاص", () => backup("download"), row());
  body.append(element("p", "يمكنك حفظ ملف JSON في Drive عبر منتقي الملفات أو مشاركته بالبريد."));
  button("احفظ ملف النسخة", () => backup("export"), row());
  button("أرسل ملف النسخة", () => backup("share"), row());
  button("استعد من ملف", () => backup("import"), row());
}
function lastBackup(time){
  const p=get("lastBackup");if(p)p.textContent=time?"آخر نسخ ناجح · "+new Date(time).toLocaleString("ar-IQ"):"لم تُحفظ نسخة ناجحة بعد";
}
function showSharing(){
  openPanel("مشاركة التطبيق",showSettings,true);
  button("مشاركة رابط التنزيل",()=>host?.service("link",""),row());
  button("إرسال ملف التطبيق APK",()=>host?.service("apk",""),row());
}
function showUpdates(){
  openPanel("تحديثات التطبيق",showSettings,true);
  const prefs=parse(host?.options?.());
  body.append(element("p","الإصدار المثبّت "+(prefs.version||"")));
  choice("طريقة التحديث",{manual:"يدوي",notify:"تنبيه عند توفر تحديث",auto:"تنزيل تلقائي عبر شبكة غير محدودة"},prefs.update||"manual",v=>host?.service("update",v));
  const status=element("p");
  const phase=element("span"), amount=element("span");
  phase.setAttribute("role","status");
  amount.setAttribute("aria-hidden","true");
  status.append(phase,amount);
  const progress=element("progress");
  progress.max=100;
  progress.setAttribute("aria-label","تنزيل تحديث التطبيق");
  body.append(status,progress);
  const install=button("تثبيت التحديث",()=>host?.service("install",""),row(),"primary");
  const check=button("التحقق والتحديث الآن",()=>host?.service("check",""),row(),"primary");
  const note=element("p","بعض الإشعارات معطّلة. يمكنك متابعة التنزيل هنا.");
  body.append(note);
  const alerts=button("تفعيل إشعارات التنزيل",()=>host?.service("notifications",""),row());
  body.append(element("p","يستمر التنزيل اليدوي والتلقائي في الخلفية. بعد التحقق من الملف، اضغط على تثبيت التحديث ووافق في شاشة أندرويد."));
  function refreshDownload(){
    if(!panel.open || !status.isConnected)return;
    const info=parse(host?.downloadState?.());
    const active=info.percent>=0;
    const text=active?(info.percent===100?"جارٍ التحقق من الملف…":"جارٍ التنزيل في الخلفية"):
      info.failed?"تعذر إكمال التحديث. تحقق من الاتصال والمساحة ثم أعد المحاولة.":
      info.ready?"الإصدار "+info.ready+" جاهز للتثبيت.":"";
    if(phase.textContent!==text)phase.textContent=text;
    amount.textContent=active?" "+arabic(info.percent)+"٪"+(info.amount?" · "+info.amount:""):"";
    status.hidden=!text;
    progress.hidden=!active;
    if(active)progress.value=info.percent;
    check.disabled=active;
    install.parentElement.hidden=active || !info.ready;
    const label=info.failed && !active?"إعادة المحاولة":"التحقق والتحديث الآن";
    if(check.textContent!==label)check.textContent=label;
    check.classList.toggle("primary",install.parentElement.hidden);
    if(info.ready)install.textContent="تثبيت التحديث "+info.ready;
    note.hidden=alerts.parentElement.hidden=info.visible!==false;
    setTimeout(refreshDownload,1000);
  }
  refreshDownload();
}
function showRecordings(){
  openPanel("التسجيلات الصوتية",showMenu);
  body.append(element("p","تُحفظ آخر ١٠٠ جلسة على هذا الجهاز فقط."));
  const day=element("input");day.type="date";day.setAttribute("aria-label","يوم التسجيل");body.append(day);
  button("إيقاف التشغيل",()=>host?.audio("stop","",0),row());
  const list=element("div");body.append(list);
  day.onchange=()=>{
    list.replaceChildren();
    for(const item of JSON.parse(host?.recordings?.()||"[]")){
      const date=new Date(item.date);
      if(day.value && day.value!==new Date(item.date-date.getTimezoneOffset()*60000).toISOString().slice(0,10)) continue;
      list.append(element("h3",date.toLocaleString("ar-IQ")+" · "+arabic(Math.round(item.duration/1000))+" ث"));
      const line=element("div");line.className="row";list.append(line);
      button("تشغيل",()=>host.audio("play",item.id,0),line);
      button("مشاركة",()=>host.audio("share",item.id,0),line);
    }
    if(!list.childElementCount)list.append(element("p","لا توجد تسجيلات هنا."));
  };day.onchange();
}
const types = {wrong_word:"كلمة خاطئة",omitted_word:"كلمة متروكة",skipped_passage:"تجاوز مقطع",added_word:"كلمة زائدة", omission: "تجاوز", insertion: "زيادة", substitution: "استبدال" };
function describeError(error) {
  const kind = types[error.kind] || "ملاحظة تسميع";
  return kind + (error.expected ? " · المتوقع " + error.expected : "");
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
  button("سجل أخطاء التسميع (" + arabic(state.errors.length) + ")", showErrors, row());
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
function showErrors(offset = 0) {
  openPanel("متتبع الأخطاء", showMenu);
  button("إيقاف الصوت",()=>host?.audio("stop","",0),row());
  if (!state.errors.length) body.append(element("p", "سيظهر هنا ما يرصد المحرك أثناء التسميع."));
  const history = state.errors.slice().reverse();
  for (const error of history.slice(offset, offset + 60)) {
    const line = row();
    button(verseLabel(error.key) + " · " + describeError(error), () => selectVerse(error.key), line, "entry");
    if(error.recording){
      const controls=row();
      button("مقطع الخطأ التقريبي",()=>host.audio("clip",error.recording,error.at||0),controls);
      button("اختيار تلاوة الآية من ملف",()=>host.audio("import",error.key,0),controls);
      button("سماع التلاوة المقارنة",()=>host.audio("reference",error.key,0),controls);
      button("تحديد موضع المقارنة",()=>{
        openPanel("مقطع التلاوة · "+verseLabel(error.key),()=>showErrors(offset));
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
      if (commit({errors})) showErrors(Math.min(offset, Math.max(0, errors.length - 1)));
    }, line);
    remove.setAttribute("aria-label", "حذف " + describeError(error) + "، " + verseLabel(error.key));
  }
  const navigation = row();
  if (offset > 0) button("أحدث", () => showErrors(Math.max(0, offset - 60)), navigation);
  if (history.length > offset + 60) button("أقدم", () => showErrors(offset + 60), navigation);
}
function start(key, free = false) {
  if (listener !== "idle" || !host || !validKey(key)) return;
  if(host.options && !parse(host.options()).audioNotice){
    if(!confirm("سيُحفظ آخر ١٠٠ تسجيل للتسميع على جهازك فقط. بدء التسميع؟"))return;
    host.service("audioNotice","seen");
  }
  const [surah, ayah] = key.split(":").map(Number);
  const last = allKeys.filter((item) => item.startsWith(surah + ":")).length;
  current = null; visited = new Set(); revealed = new Set(); liveErrors = new Map();
  resetWords(key);
  practiceWords.free = free;
  practiceWords.locating = free;
  sessionId = Date.now().toString(36);
  paint();
  host.start(surah, ayah, last, state.pronunciation,free);
}
function listenState(value) {
  if (value === "idle" && (listener === "active" || listener === "stopping")) {
    for (const page of visited) state.tested[page] = "clean";
    for (const error of liveErrors.values()) state.tested[pageFor(error.key)] = "review";
    if(visited.size) {
      const completed = [...visited].filter(page => pageMap()[page].every(key =>
        Array.from({length:wordCount(key)},(_,i)=>key+":"+(i+1)).every(token=>practiceWords.correct.has(token))));
      logVoice([...visited],completed);
    }
    save();
  }
  listener = value;
  get("pronounce").disabled=value!=="idle";
  get("review").disabled=value!=="idle";
  if(value==="idle"){practiceWords.free=false;practiceWords.locating=false;}
  if(state.edition==="print" && (value==="loading" || value==="idle"))render();
  const mic = get("mic");
  mic.classList.toggle("running",value!=="idle");
  mic.ariaLabel = ({idle: "ابدأ التسميع", loading: "إلغاء التحميل", active: "أوقف التسميع", stopping: "جارٍ الإيقاف"})[value];
  mic.disabled = value === "stopping";
}
let zoomed=false, tapTimer, tapPoint;
function fitPage(svg){
  if(!svg || svg.localName!=="svg")return;
  if(!svg.dataset.original) svg.dataset.original=svg.getAttribute("viewBox");
  svg.setAttribute("viewBox",svg.dataset.original);
  const v=svg.viewBox.baseVal;
  if(reader.dataset.mode!=="print"){
    // Translate whole rows, keeping glyph contours, numbers and word hit areas together.
    const room = reader.clientWidth ? v.width * reader.clientHeight/reader.clientWidth - v.height : 0;
    const extra = state.spacing ? Math.max(0,Math.min(room-4,110)) : 0;
    const ratio = extra/v.height;
    for (const node of svg.querySelectorAll(":scope > g")){
      if(!node.dataset.baseTransform){
        node.dataset.baseTransform=node.getAttribute("transform");
        node.dataset.baseline=node.transform.baseVal.getItem(0).matrix.f;
      }
      const shift=(Number(node.dataset.baseline)-275)*ratio;
      node.setAttribute("transform","translate(0 "+shift+") "+node.dataset.baseTransform);
    }
    svg.setAttribute("viewBox",[0,-extra/2,345,550+extra].join(" "));
  }
  if(!zoomed)return;
  const nodes=[...svg.querySelectorAll(":scope > g")];
  const inverse=svg.getScreenCTM()?.inverse();
  if(!nodes.length||!inverse)return;
  let x=v.x+v.width,y=v.y+v.height,right=v.x,bottom=v.y;
  for(const n of nodes){
    const b=n.getBBox(), m=inverse.multiply(n.getScreenCTM());
    for(const i of [b.x,b.x+b.width])for(const j of [b.y,b.y+b.height]){
      const p=new DOMPoint(i,j).matrixTransform(m);
      x=Math.min(x,p.x);y=Math.min(y,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);
    }
  }
  const pad=v.width*.008;
  const dx=Math.max(0,Math.min(x-v.x,v.x+v.width-right)-pad);
  const dy=Math.max(0,Math.min(y-v.y,v.y+v.height-bottom)-pad);
  if(right>x && bottom>y) svg.setAttribute("viewBox",[v.x+dx,v.y+dy,v.width-2*dx,v.height-2*dy].join(" "));
}
if(window.ResizeObserver)new ResizeObserver(()=>fitPage(reader.querySelector("svg"))).observe(reader);
else window.addEventListener("resize",()=>fitPage(reader.querySelector("svg")));
reader.onclick = event=>{
  if(suppressClick || event.target.closest("button"))return;
  const key=event.target.closest("[data-word-verse]")?.dataset.wordVerse;
  if(tapTimer && Math.hypot(event.clientX-tapPoint.x,event.clientY-tapPoint.y)<48){
    clearTimeout(tapTimer);tapTimer=null;zoomed=!zoomed;fitPage(reader.querySelector("svg"));return;
  }
  clearTimeout(tapTimer);tapPoint={x:event.clientX,y:event.clientY};
  tapTimer=setTimeout(()=>{tapTimer=null;if(validKey(key) && !panel.open)verseMenu(key);},300);
};
reader.addEventListener("pointercancel",()=>{gesture=null;clearTimeout(tapTimer);tapTimer=null;});
reader.addEventListener("pointerdown", (event) => { gesture = {x: event.clientX, y: event.clientY}; });
reader.addEventListener("pointerup", (event) => {
  if (!gesture) return;
  const dx = event.clientX - gesture.x; const dy = event.clientY - gesture.y; gesture = null;
  if (Math.abs(dx) >= 52 && Math.abs(dx) > 1.3 * Math.abs(dy)) {
    clearTimeout(tapTimer);tapTimer=null;
    suppressClick = true; setTimeout(() => suppressClick = false, 300);
    jump(state.page + (dx > 0 ? 1 : -1));
  }
});
get("index").onclick = showMenu;
get("position").onclick=showIndex;
get("juz").onclick=showJuz;
get("settings").onclick=showSettings;
get("pageButton").onclick=showPage;
panel.addEventListener("close",()=>{document.body.classList.remove("in-settings");syncLight();});
get("awake").onclick=()=>{if(commit({awake:!state.awake}))refreshLabels();};
get("pronounce").onclick=()=>{
  if(listener==="idle" && commit({pronunciation:!state.pronunciation})){
    refreshLabels();
    notice(state.pronunciation?"فحص النطق مفعّل للجلسة التالية":"فحص النطق متوقف");
  }
};
get("hint").onclick = hint;
get("backPanel").onclick = closeOpenPanel;
get("closePanel").onclick = () => panel.close();
panel.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeOpenPanel();
});
get("hide").onclick = () => { if(commit({hide:!isHidden()})){
    if(reviewActive())exitReview();
    if(listener==="idle")resetWords(state.selection||pageMap()[state.page][0]);
    if(state.edition==="print" && listener==="idle") {
      if(isHidden()) reader.replaceChildren();
      render();
    } else { refreshLabels();paint(); }
  } };
get("mic").onclick = () => {
  if (listener !== "idle") host?.finishListening();
  else start(reviewStartKey() || state.selection || pageMap()[state.page][0],true);
};
let lastBrowse=null, pageSince=Date.now();
setInterval(() => {
  if (!document.hidden && !panel.open && stateReadable) {
    if(listener==="idle" && !isHidden() && Date.now()-pageSince>=12000 && lastBrowse!==state.page){logBrowse(state.page);lastBrowse=state.page;}
    state.readingSeconds += 15;
    if (listener === "active") state.listeningSeconds += 15;
    save();
  }
}, 15000);
setupReview();
resetWords(state.selection||pageMap()[state.page][0]);
render();
if (!stateReadable) notice("تعذر قراءة بياناتك المحفوظة. يمكنك متابعة القراءة، لكن حفظ التغييرات متوقف.");
