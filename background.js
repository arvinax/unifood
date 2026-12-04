importScripts("parser.js");

const { clean, today } = globalThis.foodReservations;
const portalScript = "university-food-portal";
const portalFiles = ["parser.js", "portal.js"];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let writes = Promise.resolve();
let scanning = false;

function saveSnapshot(snapshot, capturedAt = Date.now()) {
  const saving = writes.then(async () => {
    const { reservations = {} } = await chrome.storage.local.get("reservations");
    const key = JSON.stringify([snapshot.restaurant, snapshot.from, snapshot.to]);
    if (reservations[key]?.capturedAt > capturedAt) return;
    reservations[key] = { ...snapshot, capturedAt };
    await chrome.storage.local.set({ reservations });
  });
  writes = saving.catch(() => {});
  return saving;
}

function tabMessage(tabId, message) {
  return chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => null);
}

function inspect(tabId, controls = []) {
  return tabMessage(tabId, { type: "inspect", controls });
}

function sameWeek(a, b) {
  return a.from === b.from && a.to === b.to;
}

function containsDate(snapshot, date) {
  return snapshot.from <= date && date <= snapshot.to;
}

async function waitForSchedule(tabId, controls, accepts) {
  const deadline = Date.now() + 8_000;
  let previous = "";
  let stableSince;
  while (Date.now() < deadline) {
    const page = await inspect(tabId, controls);
    const fingerprint = page?.snapshot && accepts(page) ? JSON.stringify(page) : "";
    if (fingerprint && fingerprint === previous && Date.now() - stableSince >= 450) return page;
    if (fingerprint !== previous) stableSince = Date.now();
    previous = fingerprint;
    await wait(200);
  }
  return null;
}

async function showWeek(tabId, controls, page, wanted) {
  if (sameWeek(page.snapshot, wanted)) return page;
  const currentDate = today();
  const isCurrent = containsDate(wanted, currentDate);
  const direction = containsDate(wanted, today(-7)) ? "previous" : "next";
  if (![today(-7), currentDate, today(7)].some(date => containsDate(wanted, date))) return null;
  const sameRestaurant = next => next.snapshot.restaurant === page.snapshot.restaurant;
  if (!containsDate(page.snapshot, currentDate)) {
    if (!(await tabMessage(tabId, { type: "week", week: "current" }))?.ok) return null;
    const current = await waitForSchedule(tabId, controls, next => sameRestaurant(next) && containsDate(next.snapshot, currentDate));
    if (!current) return null;
    if (isCurrent) return sameWeek(current.snapshot, wanted) ? current : null;
  }
  if (isCurrent || !(await tabMessage(tabId, { type: "week", week: direction }))?.ok) return null;
  return waitForSchedule(tabId, controls, next => sameRestaurant(next) && sameWeek(next.snapshot, wanted));
}

async function selectRestaurant(tabId, controls, page, index) {
  const control = controls[index];
  const current = page?.snapshot?.restaurant;
  const label = clean(control.label).replace(/^رستوران\s*[:：]\s*/, "");
  if (current && (page.active === index || (page.active < 0 && current === label))) return page;
  if (!(await tabMessage(tabId, { type: "activate", control }))?.ok) return null;
  return waitForSchedule(tabId, controls, next => next.snapshot.restaurant !== current &&
    (next.active < 0 || next.active === index));
}

function publish(scan) {
  return chrome.storage.session.set({ scan });
}

async function collectRestaurants(tabId, controls, original) {
  const wanted = original.snapshot;
  const scan = { state: "running", from: wanted.from, to: wanted.to, total: controls.length, done: 0, missed: [] };
  const order = controls.map((_, index) => index);
  if (original.active >= 0) order.unshift(...order.splice(original.active, 1));
  const retry = [];
  let page = original;

  async function collect(index) {
    const selected = await selectRestaurant(tabId, controls, page, index);
    // Keep the last known restaurant as the baseline after a timeout.
    if (!selected) return false;
    page = selected;
    const week = await showWeek(tabId, controls, selected, wanted);
    if (!week) return false;
    page = week;
    await saveSnapshot(week.snapshot);
    scan.done += 1;
    return true;
  }

  for (const index of order) {
    scan.current = controls[index].label;
    await publish(scan);
    if (!(await collect(index))) retry.push(index);
  }
  for (const index of retry) {
    scan.current = controls[index].label;
    await publish(scan);
    if (!(await collect(index))) scan.missed.push(controls[index].label);
  }
  scan.state = scan.missed.length ? "partial" : "complete";
  delete scan.current;
  await publish(scan);
}

async function startScan(tabId, portal) {
  if (scanning) throw new Error("جمع‌آوری دیگری در حال اجراست.");
  if (!portal?.controls?.length) throw new Error("برای جمع‌آوری خودکار، فهرستی از سلف‌ها تنظیم نشده.");
  scanning = true;
  try {
    const tab = await chrome.tabs.get(tabId);
    const page = await inspect(tabId, portal.controls);
    if (!tab.url || new URL(tab.url).origin !== portal.origin || !page?.snapshot) {
      throw new Error("صفحهٔ رزرو غذا را باز کن و بعد دوباره جمع‌آوری را بزن.");
    }
    await saveSnapshot(page.snapshot);
    await publish({ state: "running", from: page.snapshot.from, to: page.snapshot.to,
      total: portal.controls.length, done: 0, missed: [] });
    collectRestaurants(tabId, portal.controls, page).catch(() =>
      publish({ state: "error", message: "جمع‌آوری متوقف شد. صفحهٔ رزرو را باز کن و دوباره امتحان کن." })
    ).finally(() => { scanning = false; });
  } catch (error) {
    scanning = false;
    throw error;
  }
}

function portalPattern(url) {
  return `${url.protocol}//${url.hostname}/*`;
}

async function registerPortalScript(pattern) {
  const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: [portalScript] });
  if (!scripts.length) {
    await chrome.scripting.registerContentScripts([{
      id: portalScript, matches: [pattern], js: portalFiles, runAt: "document_idle", persistAcrossSessions: true
    }]);
  }
}

async function connect(tabId, origin) {
  const page = await inspect(tabId);
  if (page?.origin !== origin || !page?.snapshot || !/^https?:\/\//.test(origin)) {
    throw new Error("جدول رزرو غذا در تب فعلی پیدا نشد. دوباره صفحهٔ سلف رو باز کن.");
  }
  const pattern = portalPattern(new URL(origin));
  const { portal: existing } = await chrome.storage.local.get("portal");
  if (existing && existing.origin !== origin) throw new Error("افزونه به سامانهٔ دیگری وصل است.");
  if (!(await chrome.permissions.contains({ origins: [pattern] }))) throw new Error("دسترسی به سامانه تأیید نشده است.");
  await registerPortalScript(pattern);
  const portal = existing || { origin, controls: [] };
  await chrome.storage.local.set({ portal });
  await saveSnapshot(page.snapshot);
}

async function handle(message, sender) {
  const fromPopup = sender.url === chrome.runtime.getURL("popup.html");
  if (fromPopup && message.type === "connect") return connect(message.tabId, message.origin);
  const { portal } = await chrome.storage.local.get("portal");
  if (fromPopup && message.type === "collect") return startScan(message.tabId, portal);
  if (fromPopup && message.type === "scan-state") {
    const { scan } = await chrome.storage.session.get("scan");
    if (scan?.state === "running" && !scanning) {
      await publish({ state: "error", message: "جمع‌آوری نیمه‌تمام ماند. دوباره جمع‌آوری را بزن." });
    }
    return;
  }
  if (!portal || !sender.tab || sender.frameId !== 0 || sender.origin !== portal.origin) {
    throw new Error("این صفحه به سامانهٔ متصل‌شده تعلق ندارد.");
  }
  if (message.type === "capture") return saveSnapshot(message.snapshot, message.capturedAt);
  throw new Error("درخواست شناخته نشد.");
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== "update") return;
  try {
    const { portal } = await chrome.storage.local.get("portal");
    if (!portal?.origin) return;
    // Chrome clears dynamically registered content scripts on extension updates.
    const pattern = portalPattern(new URL(portal.origin));
    if (await chrome.permissions.contains({ origins: [pattern] })) await registerPortalScript(pattern);
  } catch (error) {
    console.warn("Could not restore automatic reservation capture", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  handle(message, sender).then(() => reply({ ok: true }), error =>
    reply({ ok: false, error: error.message || "عملیات انجام نشد." })
  );
  return true;
});
