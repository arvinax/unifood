const { today } = globalThis.foodReservations;
const scheduleExports = globalThis.reservationExports;
const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat("fa-IR", { useGrouping: false });
const savedTime = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "Asia/Tehran", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit"
});
const months = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const mealOrder = ["صبحانه", "ناهار", "شام"];
const mealStyles = new Map([["صبحانه", "meal-type breakfast"], ["شام", "meal-type dinner"]]);
const portalFiles = ["parser.js", "portal.js"];
const webUrl = /^https?:\/\//;
const openReservation = "داخل سامانه، صفحهٔ رزرو یکی از سلف‌ها رو باز کن و صبر کن جدول هفتگی نمایش داده بشه.";
let portal;
let scan;
let reservations = {};
let tab;
let page = null;
let pageIssue = openReservation;
let detection;
let busy = false;
let notice = null;
let makingImage = false;
let exportTimer;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function dateText(date, showYear = false) {
  const [year, month, day] = date.split("/").map(Number);
  const label = `${number.format(day)} ${months[month - 1]}`;
  return showYear ? `${label} ${number.format(year)}` : label;
}

function formatRange({ from, to }) {
  return `${dateText(from)} تا ${dateText(to, true)}`;
}

function selectOptions(restaurants) {
  const select = $("restaurant");
  const previous = select.value;
  select.replaceChildren(new Option("همهٔ رستوران‌ها", ""), ...restaurants.map(name => new Option(name, name)));
  select.value = restaurants.includes(previous) ? previous : "";
  select.disabled = restaurants.length === 0;
}

function reservationDetails(reservation) {
  const parts = [reservation.restaurant];
  if (reservation.count > 1) parts.push(`${number.format(reservation.count)} پرس`);
  if (reservation.received) parts.push("دریافت شده");
  return parts;
}

function rowFor(reservation) {
  const li = node("li", "meal");
  const mealStyle = mealStyles.get(reservation.meal) || "meal-type";
  const details = node("div");
  const parts = reservationDetails(reservation);
  const received = reservation.received ? parts.pop() : "";
  const description = node("p", "", parts.join(" · "));
  if (received) description.append(node("span", "received", ` · ${received}`));
  details.append(node("strong", "", reservation.food), description);
  li.append(node("span", mealStyle, reservation.meal), details);
  return li;
}

function savedRows() {
  return Object.values(reservations).flatMap(record => record.rows.map(row => ({ ...row, restaurant: record.restaurant })));
}

function groupSchedule(rows, currentDate) {
  const days = new Map();
  for (const row of rows) {
    if (!days.has(row.date)) days.set(row.date, []);
    days.get(row.date).push(row);
  }
  const dates = [...days.keys()].sort((a, b) => {
    const aPast = a < currentDate;
    const bPast = b < currentDate;
    return Number(aPast) - Number(bPast) || (aPast ? b.localeCompare(a) : a.localeCompare(b));
  });
  return dates.map(date => {
    const dayRows = days.get(date).sort((a, b) => mealOrder.indexOf(a.meal) - mealOrder.indexOf(b.meal) ||
      a.restaurant.localeCompare(b.restaurant, "fa"));
    const dayName = dayRows[0].day;
    const label = `${dayName ? `${dayName}، ` : ""}${dateText(date, true)}`;
    return { date, label, rows: dayRows };
  });
}

function renderResults() {
  const all = savedRows();
  const currentDate = today();
  const restaurant = $("restaurant").value;
  const futureOnly = $("future-only").checked;
  const rows = all.filter(row => (!restaurant || row.restaurant === restaurant) && (!futureOnly || row.date >= currentDate));
  $("total").textContent = number.format(rows.length);
  $("copy-text").disabled = !all.length;
  $("download-image").disabled = !all.length || makingImage;

  const empty = $("empty");
  empty.hidden = rows.length > 0;
  if (!rows.length) {
    if (!all.length) empty.textContent = "هنوز رزروی ذخیره نشده. برای ذخیره، صفحهٔ سلف رو توی سامانه باز کن.";
    else if (futureOnly) empty.textContent = "از امروز به بعد رزروی پیدا نشد. برای دیدن روزهای قبل، تیک «از امروز به بعد» رو بردار.";
    else empty.textContent = "برای این رستوران رزروی ذخیره نشده.";
  }

  const list = $("results");
  list.hidden = rows.length === 0;
  list.replaceChildren(...groupSchedule(rows, currentDate).map(({ date, label, rows }) => {
    const section = node("section", "day");
    const heading = node("h2", "day-title", label);
    if (date === currentDate) heading.append(node("span", "today-label", "امروز"));
    const meals = node("ul", "meals");
    meals.append(...rows.map(rowFor));
    section.append(heading, meals);
    return section;
  }));
}

function exportSchedule() {
  return groupSchedule(savedRows(), today()).map(({ label, rows }) => ({ label, rows: rows.map(row => ({
    meal: row.meal,
    food: row.food,
    details: reservationDetails(row).join(" · ")
  })) }));
}

function exportStatus(text, issue = false) {
  const status = $("export-status");
  clearTimeout(exportTimer);
  status.textContent = text;
  status.classList.toggle("issue", issue);
  exportTimer = setTimeout(() => { status.textContent = ""; }, 3000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    const field = node("textarea", "clipboard-text");
    field.readOnly = true;
    field.value = text;
    document.body.append(field);
    field.select();
    try {
      if (!document.execCommand("copy")) throw error;
    } finally {
      field.remove();
      $("copy-text").focus();
    }
  }
}

$("copy-text").onclick = async () => {
  const days = exportSchedule();
  if (!days.length) return;
  try {
    await copyText(scheduleExports.text(days));
    exportStatus("متن کل برنامه کپی شد.");
  } catch {
    exportStatus("کپی متن ممکن نشد. دوباره امتحان کن.", true);
  }
};

$("download-image").onclick = async () => {
  const days = exportSchedule();
  if (!days.length || makingImage) return;
  makingImage = true;
  $("download-image").disabled = true;
  try {
    const image = await scheduleExports.png(days, $("credit").textContent);
    const url = URL.createObjectURL(image);
    const link = node("a");
    link.href = url;
    link.download = `university-food-reservations-${today().replaceAll("/", "-")}.png`;
    link.hidden = true;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
    exportStatus("دانلود عکس کل برنامه شروع شد.");
  } catch {
    exportStatus("ساخت عکس ممکن نشد. دوباره امتحان کن.", true);
  } finally {
    makingImage = false;
    $("download-image").disabled = !savedRows().length;
  }
};

function renderRecords() {
  const records = Object.values(reservations);
  const newest = records.reduce((latest, record) => Math.max(latest, record.capturedAt), 0);
  const restaurants = [...new Set(records.map(record => record.restaurant))].sort((a, b) => a.localeCompare(b, "fa"));
  $("last-saved").textContent = newest ? `آخرین ذخیره ${savedTime.format(newest)}` : "هنوز داده‌ای ذخیره نشده";
  selectOptions(restaurants);
  renderResults();
}

function renderControls() {
  const running = scan?.state === "running";
  const configured = portal?.controls?.length > 0;
  const collect = $("collect");
  collect.textContent = portal ? "جمع‌آوری همه" : "اتصال به سامانه";
  collect.title = portal ? "جمع‌آوری همهٔ رستوران‌های تنظیم‌شده" : "اتصال به سامانهٔ رزرو غذا";
  collect.hidden = Boolean(portal) && (!configured || !page?.snapshot);
  collect.disabled = busy || running;

  const range = running ? scan : page?.snapshot;
  const week = $("week");
  week.hidden = !range;
  week.textContent = range ? `هفتهٔ باز در سامانه، ${formatRange(range)}` : "";
  const progress = $("progress");
  progress.hidden = !running;
  if (running) {
    progress.max = scan.total;
    progress.value = scan.done;
  }

  let status;
  if (notice) status = notice.text;
  else if (running) status = `در حال بررسی ${number.format(scan.done)} از ${number.format(scan.total)} تب${scan.current ? ` · ${scan.current}` : ""}`;
  else if (scan?.state === "partial") status = `خواندن این تب‌ها برای ${formatRange(scan)} کامل نشد: ${scan.missed.join("، ")}`;
  else if (scan?.state === "error") status = scan.message;
  else if (!page?.snapshot) status = pageIssue;
  else if (!portal) status = "برای ذخیرهٔ رزروها، دسترسی به همین سامانه را تأیید کن.";
  else if (!configured) status = "با باز کردن صفحهٔ هر سلف، رزروهای آن خودکار ذخیره می‌شن.";
  else if (scan?.state === "complete") status = `${number.format(scan.done)} تب برای ${formatRange(scan)} بررسی شد.`;
  else status = "صفحهٔ رزرو رو تا پایان جمع‌آوری باز بگذار.";
  const issue = Boolean(notice?.issue || scan?.state === "partial" || scan?.state === "error");
  const showActivity = running || issue || Boolean(notice);
  const activity = $("activity");
  activity.hidden = !showActivity;
  activity.classList.toggle("issue", issue);
  $("status").textContent = showActivity ? status : "";
  const detailsStatus = $("details-status");
  detailsStatus.hidden = showActivity;
  detailsStatus.textContent = showActivity ? "" : status;
}

function toTab(message) {
  return chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
}

function inject() {
  return chrome.scripting.executeScript({ target: { tabId: tab.id }, files: portalFiles });
}

async function readPage() {
  page = null;
  pageIssue = openReservation;
  if (tab?.id == null || (tab.url && !webUrl.test(tab.url))) return;
  const tabOrigin = tab.url ? new URL(tab.url).origin : "";
  if (portal && tabOrigin && tabOrigin !== portal.origin) return;
  try {
    const view = await toTab({ type: "inspect" }).catch(async () => {
      await inject();
      return toTab({ type: "inspect" });
    });
    const origin = view?.origin || tabOrigin;
    if (view?.snapshot && webUrl.test(origin) && (!portal || origin === portal.origin)) page = { ...view, origin };
  } catch {
    pageIssue = "افزونه به این تب دسترسی نداره. صفحهٔ رزرو رو تازه کن و افزونه رو از آیکنش روی همون تب باز کن.";
  }
}

function detectPage() {
  if (!detection) detection = readPage().finally(() => { detection = null; });
  return detection;
}

async function background(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) throw new Error(result?.error || "عملیات انجام نشد. دوباره امتحان کن.");
}

async function withButton(action) {
  notice = null;
  busy = true;
  renderControls();
  try {
    await action();
  } catch (error) {
    const text = /[\u0600-\u06ff]/.test(error.message) ? error.message : "عملیات انجام نشد. صفحهٔ رزرو را باز نگه دار و دوباره امتحان کن.";
    notice = { text, issue: true };
  } finally {
    busy = false;
    renderControls();
  }
}

$("collect").onclick = () => withButton(async () => {
  if (!portal) {
    if (!page?.snapshot) {
      await detectPage();
      if (!page?.snapshot) throw new Error(pageIssue);
      // The next click supplies the user gesture required for persistent site access.
      notice = { text: "جدول پیدا شد. دوباره «اتصال به سامانه» رو بزن تا دسترسی رو تأیید کنی." };
      return;
    }
    const origin = page.origin;
    const { protocol, hostname } = new URL(origin);
    const granted = await chrome.permissions.request({ origins: [`${protocol}//${hostname}/*`] });
    if (!granted) throw new Error("برای اتصال باید دسترسی به سامانه را تأیید کنی.");
    await background({ type: "connect", tabId: tab.id, origin });
    ({ portal } = await chrome.storage.local.get("portal"));
    await detectPage();
  } else if (portal.controls?.length) {
    await background({ type: "collect", tabId: tab.id });
  }
});

$("restaurant").onchange = renderResults;
$("future-only").onchange = renderResults;
$("help").onclick = () => $("guide").showModal();
const details = $("details");
document.addEventListener("click", event => {
  if (details.open && !details.contains(event.target)) details.open = false;
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !details.open) return;
  event.preventDefault();
  details.open = false;
  details.querySelector("summary").focus();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.reservations) {
    reservations = changes.reservations.newValue || {};
    renderRecords();
  }
  if (area === "local" && changes.portal) {
    portal = changes.portal.newValue;
    renderControls();
  }
  if (area === "session" && changes.scan) {
    scan = changes.scan.newValue;
    renderControls();
    if (scan?.state !== "running") detectPage().then(renderControls);
  }
});

async function initialize() {
  $("version").textContent = chrome.runtime.getManifest?.()?.version || "";
  const [tabs, local] = await Promise.all([chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get(["portal", "reservations"])]);
  [tab] = tabs;
  portal = local.portal;
  reservations = local.reservations || {};
  renderRecords();
  renderControls();
  const readScan = portal?.controls?.length ? background({ type: "scan-state" })
    .then(() => chrome.storage.session.get("scan")).catch(() => ({})) : Promise.resolve({});
  [, { scan }] = await Promise.all([detectPage(), readScan]);
  renderControls();
}

initialize().catch(() => {
  notice = { text: "افزونه نتونست داده‌ها رو بارگذاری کنه. دوباره بازش کن.", issue: true };
  renderControls();
});
