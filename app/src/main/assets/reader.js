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
  theme: "gold", edition: "color", page: 1, hide: false, pronunciation: false,
  selection: null, marks: [], notes: {}, lists: {}, errors: [], tested: {}, khatma: [],
  readingSeconds: 0, listeningSeconds: 0
});
const parse = (text) => { try { return JSON.parse(text) || {}; } catch (_) { return {}; } };
const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const validKey = (key) => Object.hasOwn(Quran.verses, key);
const pageNumber = (value) => Math.max(1, Math.min(604, Math.trunc(Number(value) || 1)));

function normalize(input) {
  const result = defaults();
  if (Object.hasOwn(themes, input.theme)) result.theme = input.theme;
  if (Object.hasOwn(editions, input.edition)) result.edition = input.edition;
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
      date: error.date
    }));
  if (isRecord(input.tested)) result.tested = Object.fromEntries(Object.entries(input.tested)
    .filter(([page, value]) => /^[1-9][0-9]{0,2}$/.test(page) && Number(page) <= 604 &&
      ["clean", "review"].includes(value)));
  if (Array.isArray(input.khatma)) result.khatma = [...new Set(input.khatma.map(pageNumber))];
  for (const field of ["readingSeconds", "listeningSeconds"]) {
    if (Number.isSafeInteger(input[field]) && input[field] >= 0) result[field] = input[field];
  }
  return result;
}

let state = normalize(parse(host?.initial() ?? localStorage.getItem("reader")));
let generation = 0;
let statusTimer;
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

function closeOpenPanel() {
  if (!panel.open) return false;
  panel.close();
  return true;
}

function save() {
  const json = JSON.stringify(state);
  if (host) {
    if (host.save(json) === false) notice("تعذر حفظ التغيير لأن مساحة بيانات القراءة تجاوزت الحد الحالي.");
  }
  else localStorage.setItem("reader", json);
}
function applyBackup(value) {
  state = normalize(parse(value));
  current = null;
  revealed.clear();
  liveErrors.clear();
  save();
  render();
  notice("استُعيدت الإعدادات وبيانات القراءة.");
}
function notice(text) {
  const banner = get("status");
  banner.textContent = text;
  banner.hidden = false;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => banner.hidden = true, 6500);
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
function openPanel(title) {
  get("panelTitle").textContent = title;
  body.replaceChildren();
  if (!panel.open) panel.showModal();
}
function jump(page, key = null) {
  state.page = pageNumber(page);
  state.selection = key;
  if (panel.open) panel.close();
  save();
  render();
}
function selectVerse(key) { jump(pageFor(key), key); }
function refreshLabels() {
  const keys = pageMap()[state.page] || [];
  const key = keys[0];
  const chapter = key?.split(":")[0];
  const juz = Math.max(1, Quran.juz.filter((first) => ordinals.get(first) <= ordinals.get(key)).length);
  document.body.dataset.theme = state.theme;
  reader.dataset.mode = state.edition;
  get("position").textContent = [Quran.chapters[chapter], "الجزء " + arabic(juz)].filter(Boolean).join(" · ");
  get("pageButton").textContent = "صفحة " + arabic(state.page);
  get("next").disabled = state.page === 604;
  get("previous").disabled = state.page === 1;
  get("hide").setAttribute("aria-pressed", state.hide);
  get("hint").disabled = !state.hide;
}
async function render() {
  refreshLabels();
  const request = ++generation;
  const directory = state.edition === "print" ? "hafs" : "tajweed";
  const file = "pages/" + directory + "/" + String(state.page).padStart(3, "0") + ".svg";
  try {
    const svgText = await readPage(file);
    if (request !== generation) return;
    const svg = new DOMParser().parseFromString(svgText, "image/svg+xml").documentElement;
    if (svg.localName !== "svg") throw Error("asset");
    reader.replaceChildren(document.importNode(svg, true));
    svgGroups = new Map();
    wordGroups = new Map();
    if (directory === "tajweed") {
      for (const node of reader.querySelectorAll("[data-word-verse]")) {
        const key = node.dataset.wordVerse;
        if (!svgGroups.has(key)) svgGroups.set(key, []);
        svgGroups.get(key).push(node);
      }
      for (const [key, groups] of svgGroups) {
        const count = Quran.verses[key]?.trim().split(/\s+/u).filter((word) => /\p{L}/u.test(word)).length;
        if (groups.length === count || groups.length === count + 1) wordGroups.set(key, groups.slice(0, count));
      }
    } else {
      for (const node of reader.querySelectorAll('[id^="verse-"]')) {
        const key = allKeys[Number(node.id.slice(6)) - 1];
        if (key) { node.dataset.wordVerse = key; svgGroups.set(key, [node]); }
      }
    }
    paint();
  } catch (_) {
    if (request !== generation) return;
    const message = element("p", "تعذر عرض الصفحة. اضغط لإعادة المحاولة.");
    message.className = "load";
    message.onclick = render;
    reader.replaceChildren(message);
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
function paint() {
  for (const [key, groups] of svgGroups) {
    const words = wordGroups.get(key);
    const marked = state.marks.includes(key) || Boolean(state.notes[key]);
    const hasError = [...liveErrors.values()].some((error) => error.key === key);
    const currentKey = keyFrom(current);
    groups.forEach((node, i) => {
      const isWord = words?.includes(node);
      const isBoundary = words && !isWord;
      const past = currentKey && ordinals.get(key) < ordinals.get(currentKey);
      const seen = revealed.has(key) || past || (key === currentKey && (isWord ? i + 1 <= current.word : !words));
      node.classList.toggle("concealed", state.hide && !isBoundary && !seen);
      node.classList.toggle("focused", key === currentKey && (!words || (isWord && i + 1 === current.word)));
      node.classList.toggle("mistake", hasError);
      node.classList.toggle("verse-mark", marked);
    });
  }
}
function verseLabel(key) {
  const [surah, ayah] = key.split(":");
  return Quran.chapters[surah] + " · آية " + arabic(ayah);
}
function verseMenu(key) {
  state.selection = key; save();
  openPanel(verseLabel(key));
  const verse = element("p", Quran.verses[key]); verse.className = "verse"; body.append(verse);
  const options = row();
  button("سمّع من هذه الآية", () => { panel.close(); start(key); }, options, "primary");
  button(state.marks.includes(key) ? "إزالة الفاصل" : "حفظ فاصل", () => {
    if (state.marks.includes(key)) state.marks = state.marks.filter((mark) => mark !== key);
    else state.marks.push(key);
    save(); paint(); verseMenu(key);
  }, options);
  const note = element("textarea");
  note.setAttribute("aria-label", "ملاحظتي"); note.placeholder = "ملاحظتي على الآية";
  note.maxLength = 1500; note.value = state.notes[key] || ""; body.append(note);
  const actions = row();
  button("حفظ الملاحظة", () => {
    if (note.value.trim()) state.notes[key] = note.value.trim();
    else delete state.notes[key];
    save(); paint(); panel.close(); notice("تم تحديث الملاحظة.");
  }, actions);
  button("أضف إلى قائمة", () => listPicker(key), actions);
  const errors = state.errors.filter((error) => error.key === key);
  if (errors.length) {
    body.append(element("h3", "أخطاء التسميع المحفوظة"));
    for (const error of errors.slice(-8).reverse()) body.append(element("p", describeError(error)));
  }
}
function listPicker(key) {
  openPanel("حفظ في قائمة");
  for (const [name, verses] of Object.entries(state.lists)) {
    button(name, () => {
      if (!verses.includes(key)) verses.push(key);
      save(); panel.close(); notice("أُضيفت الآية إلى القائمة.");
    }, row());
  }
  const field = element("input"); field.placeholder = "اسم القائمة الجديدة"; field.maxLength = 50; body.append(field);
  button("إنشاء القائمة", () => {
    const name = field.value.trim();
    if (!name || Object.hasOwn(state.lists, name)) return;
    Object.defineProperty(state.lists, name, {value:[key], enumerable:true, configurable:true, writable:true});
    save(); panel.close(); notice("تم إنشاء القائمة.");
  }, row(), "primary");
}
function showMarks() {
  openPanel("الفواصل والقوائم");
  body.append(element("h3", "الفواصل والملاحظات"));
  const keys = [...new Set([...state.marks, ...Object.keys(state.notes)])];
  if (!keys.length) body.append(element("p", "اضغط على آية لحفظ فاصل أو كتابة ملاحظة."));
  const entries = element("div"); entries.className = "stack"; body.append(entries);
  for (const key of keys) button(verseLabel(key), () => selectVerse(key), entries, "entry");
  body.append(element("h3", "قوائم الآيات"));
  for (const [name, keys] of Object.entries(state.lists)) button(name, () => showList(name, keys), row());
}
function showList(name, keys) {
  openPanel(name);
  for (const key of keys) {
    const line = row();
    button(verseLabel(key), () => selectVerse(key), line);
    button("إزالة", () => { state.lists[name] = keys.filter((item) => item !== key); save(); showList(name, state.lists[name]); }, line);
  }
  button("حذف القائمة", () => {
    if (confirm("حذف هذه القائمة؟")) { delete state.lists[name]; save(); showMarks(); }
  }, row());
}
function showIndex() {
  openPanel("فهرس المصحف");
  const field = element("input"); field.placeholder = "اسم السورة أو رقمها"; body.append(field);
  const stack = element("div"); stack.className = "stack"; body.append(stack);
  const clean = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/ٱ/g, "ا");
  function update() {
    stack.replaceChildren();
    const query = clean(field.value.trim()).replace(/[٠-٩]/g, (char) => String("٠١٢٣٤٥٦٧٨٩".indexOf(char)));
    for (const [i, name] of Object.entries(Quran.chapters)) {
      if (!clean(name).includes(query) && !i.startsWith(query)) continue;
      button(arabic(i) + " · " + name, () => selectVerse(i + ":1"), stack, "entry");
    }
  }
  field.oninput = update; update();
}
function showPage() {
  openPanel("انتقال إلى صفحة أو جزء");
  const field = element("input"); field.type = "number"; field.min = 1; field.max = 604; field.value = state.page;
  field.setAttribute("aria-label", "رقم الصفحة"); body.append(field);
  button("افتح الصفحة", () => jump(field.value), row(), "primary");
  const select = element("select"); select.setAttribute("aria-label", "الجزء");
  Quran.juz.forEach((key, index) => { const option = element("option", "الجزء " + arabic(index + 1)); option.value = key; select.append(option); });
  body.append(select); button("افتح الجزء", () => selectVerse(select.value), row());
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
  openPanel("إعدادات القراءة");
  choice("خلفية المصحف", themes, state.theme, (value) => { state.theme = value; save(); refreshLabels(); });
  choice("طبعة المصحف", editions, state.edition, (value) => {
    const key = state.selection || pageMap()[state.page][0];
    state.edition = value; state.page = pageFor(key); save(); render();
  });
  const toggle = button(state.pronunciation ? "فحص النطق: مفعّل" : "فحص النطق: معطّل", () => {
    state.pronunciation = !state.pronunciation; save(); showSettings();
  }, row());
  toggle.setAttribute("aria-pressed", state.pronunciation);
  button("النسخ الاحتياطي والاستعادة", showBackups, row(), "primary");
  body.append(element("p", "التسميع عبر Tilawa. نتائج النطق للمراجعة مع معلّم. يجري التعرف محليًا بعد تنزيل النموذج أول مرة."));
}
function showBackups() {
  openPanel("النسخ الاحتياطي والاستعادة");
  body.append(element("p", "تشمل النسخة المظهر والإعدادات وموضع القراءة والفواصل والملاحظات والقوائم والأخطاء والختمة. تُستثنى التسجيلات والنموذج."));
  button("نسخ إلى Google Drive الخاص", () => host?.backup("upload"), row(), "primary");
  button("استعادة من Google Drive الخاص", () => host?.backup("download"), row());
  body.append(element("p", "يمكنك أيضًا حفظ ملف JSON في Drive من منتقي الملفات، أو مشاركته كمرفق بالبريد."));
  button("احفظ ملف النسخة", () => host?.backup("export"), row());
  button("أرسل ملف النسخة", () => host?.backup("share"), row());
  button("استعد من ملف", () => host?.backup("import"), row());
}
const types = { omission: "تجاوز", insertion: "زيادة", substitution: "استبدال" };
function describeError(error) {
  const kind = types[error.kind] || "ملاحظة تسميع";
  return kind + (error.expected ? " · المتوقع " + error.expected : "");
}
function showStats() {
  openPanel("تقدّم القراءة والحفظ");
  body.append(element("p", "قراءة " + arabic(Math.floor(state.readingSeconds / 60)) + " د · تسميع " +
    arabic(Math.floor(state.listeningSeconds / 60)) + " د"));
  body.append(element("p", "الختمة " + arabic(state.khatma.length) + " من ٦٠٤ صفحات"));
  button(state.khatma.includes(state.page) ? "إلغاء إتمام هذه الصفحة" : "أتممت هذه الصفحة", () => {
    state.khatma = state.khatma.includes(state.page) ? state.khatma.filter((p) => p !== state.page) : [...state.khatma, state.page];
    save(); showStats();
  }, row());
  button("سجل أخطاء التسميع (" + arabic(state.errors.length) + ")", showErrors, row());
  body.append(element("h3", "خريطة الحفظ"));
  body.append(element("p", "أخضر للجلسة من دون تنبيه في الصفحة، وبرتقالي لصفحة عليها تنبيه."));
  const map = element("div"); map.className = "page-map"; body.append(map);
  for (let page = 1; page <= 604; page++) {
    const cell = button(arabic(page), () => jump(page), map);
    if (state.tested[page]) cell.dataset.score = state.tested[page];
  }
}
function showErrors(offset = 0) {
  openPanel("سجل الأخطاء");
  if (!state.errors.length) body.append(element("p", "سيظهر هنا ما يرصد المحرك أثناء التسميع."));
  const history = state.errors.slice().reverse();
  for (const error of history.slice(offset, offset + 60)) {
    const line = row();
    button(verseLabel(error.key) + " · " + describeError(error), () => selectVerse(error.key), line, "entry");
    button("حذف", () => { state.errors = state.errors.filter((entry) => entry !== error); save(); showErrors(Math.min(offset, Math.max(0, state.errors.length - 1))); }, line);
  }
  const navigation = row();
  if (offset > 0) button("أحدث", () => showErrors(Math.max(0, offset - 60)), navigation);
  if (history.length > offset + 60) button("أقدم", () => showErrors(offset + 60), navigation);
}
function start(key) {
  if (listener !== "idle" || !host || !validKey(key)) return;
  const [surah, ayah] = key.split(":").map(Number);
  const last = allKeys.filter((item) => item.startsWith(surah + ":")).length;
  current = null; visited = new Set(); revealed = new Set(); liveErrors = new Map();
  sessionId = Date.now().toString(36);
  host.start(surah, ayah, last, state.pronunciation);
}
function listenState(value) {
  if (value === "idle" && (listener === "active" || listener === "stopping")) {
    for (const page of visited) state.tested[page] = "clean";
    for (const error of liveErrors.values()) state.tested[pageFor(error.key)] = "review";
    save();
  }
  listener = value;
  const mic = get("mic");
  mic.textContent = ({idle: "ابدأ التسميع", loading: "إلغاء التحميل", active: "أوقف التسميع", stopping: "جارٍ الإيقاف"})[value];
  mic.disabled = value === "stopping";
}
function engineEvent(raw) {
  const event = parse(raw);
  if (event.type === "position" && event.state === "locked" && event.observed?.length) {
    const word = event.observed[0].word;
    const key = keyFrom(word);
    if (!validKey(key)) return;
    current = word;
    const page = pageMap()[state.page].includes(key) ? state.page : pageFor(key);
    visited.add(page);
    if (state.page !== page) jump(page, key);
    else paint();
  }
  if (event.type === "checker") {
    const key = keyFrom(event.location);
    if (!validKey(key)) return;
    const id = sessionId + "/" + event.id;
    if (event.state === "confirmed") {
      const mistake = {id, key, kind: event.class || event.errorClass || "",
        expected: event.expected || "", date: Date.now()};
      liveErrors.set(id, mistake);
      state.errors = [...state.errors.filter((error) => error.id !== id), mistake];
      notice(describeError(mistake));
    } else if (event.state === "resolved" || event.state === "uncertain") {
      liveErrors.delete(id);
      state.errors = state.errors.filter((error) => error.id !== id);
    }
    save(); paint();
  }
}
reader.onclick = (event) => {
  if (suppressClick) return;
  const key = event.target.closest("[data-word-verse]")?.dataset.wordVerse;
  if (validKey(key)) verseMenu(key);
  else if (state.hide) hint();
};
function hint() {
  const keys = pageMap()[state.page];
  const key = keys.find((value) => !revealed.has(value) &&
    (!current || ordinals.get(value) >= ordinals.get(keyFrom(current))));
  if (key) { revealed.add(key); paint(); notice("أُظهرت الآية للتلميح."); }
}
reader.addEventListener("pointerdown", (event) => { gesture = {x: event.clientX, y: event.clientY}; });
reader.addEventListener("pointerup", (event) => {
  if (!gesture) return;
  const dx = event.clientX - gesture.x; const dy = event.clientY - gesture.y; gesture = null;
  if (Math.abs(dx) >= 52 && Math.abs(dx) > 1.3 * Math.abs(dy)) {
    suppressClick = true; setTimeout(() => suppressClick = false, 300);
    jump(state.page + (dx > 0 ? 1 : -1));
  }
});
get("index").onclick = showIndex;
get("settings").onclick = showSettings;
get("previous").onclick = () => jump(state.page - 1);
get("next").onclick = () => jump(state.page + 1);
get("pageButton").onclick = showPage;
get("marks").onclick = showMarks;
get("stats").onclick = showStats;
get("hint").onclick = hint;
get("closePanel").onclick = () => panel.close();
get("hide").onclick = () => { state.hide = !state.hide; revealed.clear(); save(); refreshLabels(); paint(); };
get("mic").onclick = () => {
  if (listener !== "idle") host?.finishListening();
  else start(state.selection || pageMap()[state.page][0]);
};
setInterval(() => {
  if (!document.hidden) {
    state.readingSeconds += 15;
    if (listener === "active") state.listeningSeconds += 15;
    save();
  }
}, 15000);
render();
