const { today } = globalThis.foodReservations;
const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat("fa-IR", { useGrouping: false });
const savedTime = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "Asia/Tehran", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit"
});
const months = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const mealOrder = ["صبحانه", "ناهار", "شام"];
const mealStyles = new Map([["صبحانه", "meal-type breakfast"], ["شام", "meal-type dinner"]]);
const portalFiles = ["parser.js", "portal.js"];
let portal;
let scan;
let reservations = {};
let tab;
let page = null;
let supported = false;
let busy = false;
let notice = "";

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

function rowFor(reservation) {
  const li = node("li", "meal");
  const mealStyle = mealStyles.get(reservation.meal) || "meal-type";
  const details = node("div");
  const description = node("p", "", reservation.restaurant);
  if (reservation.count > 1) description.append(` · ${number.format(reservation.count)} پرس`);
  if (reservation.received) description.append(node("span", "received", " · دریافت شده"));
  details.append(node("strong", "", reservation.food), description);
  li.append(node("span", mealStyle, reservation.meal), details);
  return li;
}

function renderResults() {
  const records = Object.values(reservations);
  const currentDate = today();
  const restaurant = $("restaurant").value;
  const futureOnly = $("future").checked;
  const rows = records.flatMap(record => record.rows.map(row => ({ ...row, restaurant: record.restaurant })))
    .filter(row => (!restaurant || row.restaurant === restaurant) && (!futureOnly || row.date >= currentDate));
  $("total").textContent = number.format(rows.length);
  $("empty").hidden = rows.length > 0;
  $("empty").textContent = !records.length ? "با اتصال به صفحهٔ رزرو، فهرست اینجا نمایش داده می‌شه." :
    futureOnly ? "برای این بازه رزروی ذخیره نشده." : "رزروی برای نمایش در هفته‌های بررسی‌شده وجود نداره.";
  const list = $("results");
  list.hidden = rows.length === 0;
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
  list.replaceChildren(...dates.map(date => {
    const dayRows = days.get(date).sort((a, b) => mealOrder.indexOf(a.meal) - mealOrder.indexOf(b.meal) ||
      a.restaurant.localeCompare(b.restaurant, "fa"));
    const section = node("section", "day");
    const dayName = dayRows[0].day;
    const heading = node("h2", "day-title", `${dayName ? `${dayName}، ` : ""}${dateText(date, true)}`);
    if (date === currentDate) heading.append(node("span", "today-label", "امروز"));
    const meals = node("ul", "meals");
    meals.append(...dayRows.map(rowFor));
    section.append(heading, meals);
    return section;
  }));
}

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
  const configured = portal?.controls.length > 0;
  const collect = $("collect");
  collect.textContent = !portal ? "اتصال به سامانه" : !configured ? "معرفی تب‌ها" : "جمع‌آوری همه";
  collect.title = !portal ? "اتصال به سامانهٔ رزرو غذا" : !configured ? "معرفی تب‌های رستوران" : "جمع‌آوری همهٔ رستوران‌ها";
  collect.disabled = busy || running || !supported;
  $("setup").hidden = !configured || !supported;
  $("setup").disabled = busy || running;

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
  if (notice) status = notice;
  else if (running) status = `در حال بررسی ${number.format(scan.done)} از ${number.format(scan.total)} تب${scan.current ? ` · ${scan.current}` : ""}`;
  else if (scan?.state === "partial") status = `خواندن این تب‌ها برای ${formatRange(scan)} کامل نشد: ${scan.missed.join("، ")}`;
  else if (scan?.state === "error") status = scan.message;
  else if (!supported) status = "برای به‌روزرسانی، صفحهٔ رزرو غذا را باز کن.";
  else if (!portal) status = "برای ذخیرهٔ رزروها، دسترسی به همین سامانه را تأیید کن.";
  else if (!configured) status = "تب‌های رستوران را یک‌بار معرفی کن تا افزونه همه را بررسی کنه.";
  else if (scan?.state === "complete") status = `${number.format(scan.done)} تب برای ${formatRange(scan)} بررسی شد.`;
  else status = "صفحهٔ رزرو رو تا پایان جمع‌آوری باز بگذار.";
  const issue = Boolean(notice || scan?.state === "partial" || scan?.state === "error");
  const showActivity = running || issue;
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

async function detectPage() {
  page = null;
  supported = false;
  if (!tab?.url || !/^https?:\/\//.test(tab.url)) return;
  const url = new URL(tab.url);
  if (portal && url.origin !== portal.origin) return;
  try {
    if (!portal) {
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () =>
        Boolean(document.querySelector('#mainTable #myTabContent6 .restTXT') &&
          document.querySelector('#mainTable #myTabContent6 [id="TopDateDiv"] .backWeek1'))
      });
      supported = result;
      return;
    }
    page = await toTab({ type: "inspect" }).catch(async () => {
      await inject();
      return toTab({ type: "inspect" });
    });
    supported = Boolean(page?.snapshot);
  } catch {
    supported = false;
  }
}

async function background(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) throw new Error(result?.error || "عملیات انجام نشد. دوباره امتحان کن.");
}

async function withButton(action) {
  notice = "";
  busy = true;
  renderControls();
  try {
    await action();
  } catch (error) {
    notice = /[\u0600-\u06ff]/.test(error.message) ? error.message : "عملیات انجام نشد. صفحهٔ رزرو را باز نگه دار و دوباره امتحان کن.";
  } finally {
    busy = false;
    renderControls();
  }
}

async function pick() {
  await toTab({ type: "pick", controls: portal.controls });
  window.close();
}

$("setup").onclick = () => withButton(pick);
$("collect").onclick = () => withButton(async () => {
  if (!portal) {
    const { protocol, hostname } = new URL(tab.url);
    const granted = await chrome.permissions.request({ origins: [`${protocol}//${hostname}/*`] });
    if (!granted) throw new Error("برای اتصال باید دسترسی به سامانه را تأیید کنی.");
    await inject();
    await background({ type: "connect", tabId: tab.id });
    ({ portal } = await chrome.storage.local.get("portal"));
    await detectPage();
  } else if (!portal.controls.length) {
    await pick();
  } else {
    await background({ type: "collect", tabId: tab.id });
  }
});

$("restaurant").onchange = renderResults;
$("future").onchange = renderResults;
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
  const [tabs, local] = await Promise.all([chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get(["portal", "reservations"])]);
  [tab] = tabs;
  portal = local.portal;
  reservations = local.reservations || {};
  renderRecords();
  await Promise.all([detectPage(), background({ type: "scan-state" })]);
  ({ scan } = await chrome.storage.session.get("scan"));
  renderControls();
}

initialize().catch(() => {
  notice = "افزونه نتونست داده‌ها رو بارگذاری کنه. دوباره بازش کن.";
  renderControls();
});
