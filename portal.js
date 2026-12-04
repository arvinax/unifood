(() => {
  if (globalThis.universityFoodPortalLoaded) return;
  globalThis.universityFoodPortalLoaded = true;

  const { clean, read } = globalThis.foodReservations;
  const activeSelector = '.active, .selected, [aria-selected="true"], [aria-current="page"], [aria-current="true"]';
  const weekLinks = {
    previous: ["PreWeek", "هفته قبل"],
    current: ["CurrentWeek", "این هفته"],
    next: ["NextWeek", "هفته بعد"]
  };
  let captureTimer;
  let lastSaved = "";

  function usable(element) {
    return element && !element.matches(':disabled, [aria-disabled="true"]') &&
      !element.closest('[inert], [hidden], [aria-hidden="true"]') && element.getClientRects().length > 0;
  }

  function safeLink(element) {
    if (!usable(element) || element.matches('input, textarea, label, option, summary')) return false;
    if (element.tagName === "BUTTON" && element.form && element.type !== "button") return false;
    if (element.tagName !== "A") return true;
    const href = element.getAttribute("href")?.trim();
    if (element.hasAttribute("download") || !["", "_self"].includes(element.target.toLowerCase())) return false;
    if (!href || /^javascript:\s*(?:void\s*\(\s*0\s*\)\s*)?;?$/i.test(href)) return true;
    try {
      return new URL(href, location.href).origin === location.origin;
    } catch {
      return false;
    }
  }

  function controlLabel(element) {
    return clean(element.getAttribute("aria-label") || element.textContent);
  }

  function resolve(control) {
    const element = document.querySelector(control.selector);
    if ("value" in control) {
      if (!usable(element) || element.tagName !== "SELECT" || element.closest("#mainTable")) return null;
      const option = Array.from(element.options).find(option => option.value === control.value &&
        clean(option.textContent) === control.label && !option.disabled && !option.parentElement.disabled);
      return option ? { element, active: element.value === control.value } : null;
    }
    const matches = node => node?.localName === control.tag && !node.closest("#mainTable") &&
      safeLink(node) && controlLabel(node) === control.label;
    let tab = element;
    if (!matches(tab)) {
      const candidates = Array.from(document.getElementsByTagName(control.tag)).filter(matches);
      if (candidates.length !== 1) return null;
      [tab] = candidates;
    }
    const active = tab.matches(activeSelector) ||
      Boolean(tab.closest("li, .nav-item")?.matches(activeSelector));
    return { element: tab, active };
  }

  function inspect(controls = []) {
    const active = controls.flatMap((control, index) => resolve(control)?.active ? [index] : []);
    return { snapshot: read(document), origin: location.origin, active: active.length === 1 ? active[0] : -1 };
  }

  function navigate(control, reply) {
    const match = resolve(control);
    reply({ ok: Boolean(match) });
    if (!match) return;
    if ("value" in control) {
      match.element.value = control.value;
      match.element.dispatchEvent(new Event("input", { bubbles: true }));
      match.element.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      match.element.click();
    }
  }

  function navigateWeek(week, reply) {
    const [id, label] = weekLinks[week];
    const link = document.querySelector(`#mainTable #myTab6 #${id}`);
    const withoutSpaces = text => clean(text).replace(/[\s\u200c\u0654]/g, "");
    const ok = safeLink(link) && withoutSpaces(link.textContent) === withoutSpaces(label);
    reply({ ok: Boolean(ok) });
    if (ok) link.click();
  }

  async function capture() {
    const snapshot = read(document);
    if (!snapshot) return;
    const fingerprint = JSON.stringify(snapshot);
    if (fingerprint === lastSaved) return;
    const result = await chrome.runtime.sendMessage({ type: "capture", snapshot, capturedAt: Date.now() });
    if (result.ok) lastSaved = fingerprint;
  }

  function queueCapture() {
    clearTimeout(captureTimer);
    captureTimer = setTimeout(() => capture().catch(() => {}), 450);
  }

  const observer = new MutationObserver(mutations => {
    if (mutations.some(mutation => {
      const target = mutation.target.parentElement && mutation.target.nodeType !== 1 ?
        mutation.target.parentElement : mutation.target;
      return target.closest?.("#mainTable") || Array.from(mutation.addedNodes)
        .some(node => node.id === "mainTable" || node.querySelector?.("#mainTable"));
    })) queueCapture();
  });

  function connectObserver(portal) {
    observer.disconnect();
    if (portal?.origin !== location.origin) return;
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["data-prechecked", "data-precount", "checked", "aria-busy"]
    });
    queueCapture();
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "inspect") reply(inspect(message.controls));
    if (message.type === "activate") navigate(message.control, reply);
    if (message.type === "week" && Object.hasOwn(weekLinks, message.week)) navigateWeek(message.week, reply);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.portal) connectObserver(changes.portal.newValue);
  });
  chrome.storage.local.get("portal").then(({ portal }) => connectObserver(portal)).catch(() => {});
})();
