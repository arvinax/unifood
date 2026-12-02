(() => {
  if (globalThis.universityFoodPortalLoaded) return;
  globalThis.universityFoodPortalLoaded = true;

  const { clean, read } = globalThis.foodReservations;
  const clickable = 'a, button, [role="tab"], [role="button"], [role="option"], [role="menuitem"], [data-restaurant-id], [onclick], li';
  const activeSelector = '.active, .selected, [aria-selected="true"], [aria-current="page"], [aria-current="true"]';
  const weekLinks = {
    previous: ["PreWeek", "هفته قبل"],
    current: ["CurrentWeek", "این هفته"],
    next: ["NextWeek", "هفته بعد"]
  };
  let picker;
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

  function selectorFor(element) {
    const parts = [];
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      const id = node.id && `#${CSS.escape(node.id)}`;
      if (id && document.querySelectorAll(id).length === 1) return [id, ...parts].join(" > ");
      const index = Array.from(node.parentElement.children)
        .filter(sibling => sibling.localName === node.localName).indexOf(node) + 1;
      parts.unshift(`${CSS.escape(node.localName)}:nth-of-type(${index})`);
    }
    return ["body", ...parts].join(" > ");
  }

  function describe(element) {
    if (!usable(element) || element.closest("#mainTable")) return [];
    const selector = selectorFor(element);
    if (element.tagName === "SELECT") {
      return Array.from(element.options)
        .filter(option => option.value && !option.disabled && !option.parentElement.disabled)
        .map(option => ({ selector, value: option.value, label: clean(option.textContent) }))
        .filter(control => control.label && !/^(لطفاً?\s+)?انتخاب کنید/.test(control.label));
    }
    const label = controlLabel(element);
    if (!safeLink(element) || !label || label.length > 160) return [];
    return [{ selector, tag: element.localName, label }];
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
    return { snapshot: read(document), active: active.length === 1 ? active[0] : -1 };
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

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function startPicker(previous) {
    if (picker) return;
    const choices = previous.slice();
    const host = element("div");
    const shadow = host.attachShadow({ mode: "closed" });
    const style = new CSSStyleSheet();
    style.replaceSync(`
      :host { all: initial; position: fixed; bottom: 18px; left: 18px; z-index: 2147483647; }
      section { direction: rtl; box-sizing: border-box; color: #17382e; background: #fff;
        width: min(382px, calc(100vw - 36px)); max-height: calc(100vh - 36px); overflow: auto;
        padding: 18px; border: 1px solid #c4dbcf; border-radius: 15px;
        box-shadow: 0 12px 48px #10241d30; font: 13px/1.75 Tahoma, Arial, sans-serif; }
      h2 { font-size: 16px; margin: 0; } p { margin: 7px 0; }
      ul { list-style: none; padding: 0; margin: 10px 0; max-height: 27vh; overflow: auto; }
      li { display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 5px 8px; margin-bottom: 4px; background: #edf5f0; border-radius: 7px; }
      button { font: inherit; border: 0; border-radius: 7px; padding: 6px 10px;
        color: #1a5742; background: #e8f1eb; cursor: pointer; }
      button:focus-visible { outline: 2px solid #186b53; outline-offset: 2px; }
      .save { background: #154e3c; color: white; margin-left: 7px; }
      button:disabled { opacity: .5; cursor: default; }
      .hint { min-height: 20px; color: #865429; }
    `);
    shadow.adoptedStyleSheets = [style];
    const panel = element("section");
    panel.lang = "fa";
    const title = element("h2", "معرفی تب‌های رستوران");
    const instructions = element("p", "روی تب‌های رستوران یا فهرست انتخاب رستوران کلیک کن. فهرست پایین را بررسی کن و موارد اضافی را بردار.");
    const list = element("ul");
    const hint = element("p", "", "hint");
    hint.setAttribute("role", "status");
    const save = element("button", "ذخیره و جمع‌آوری", "save");
    const close = element("button", "بستن");
    panel.append(title, instructions, list, hint, save, close);
    shadow.append(panel);
    const listeners = new AbortController();

    function cancel() {
      listeners.abort();
      host.remove();
      picker = null;
    }

    function showChoices() {
      list.replaceChildren(...choices.map((choice, index) => {
        const row = element("li", choice.label);
        const remove = element("button", "برداشتن");
        remove.setAttribute("aria-label", `برداشتن ${choice.label}`);
        remove.onclick = () => {
          choices.splice(index, 1);
          showChoices();
        };
        row.append(remove);
        return row;
      }));
      save.disabled = choices.length === 0;
    }

    function pick(target) {
      const control = target?.closest?.(`select, ${clickable}`);
      const group = control?.closest('.nav-tabs, [role="tablist"]');
      const alternatives = !choices.length && group ?
        Array.from(group.querySelectorAll('[role="tab"], [data-toggle="tab"], [data-bs-toggle="tab"], :scope > li > a, :scope > li > button')) : [];
      const options = [control, ...alternatives].flatMap(describe);
      if (!options.length) {
        hint.textContent = "روی خودِ تب یا فهرست انتخاب رستوران کلیک کن.";
        return;
      }
      for (const choice of options) {
        const alreadyPicked = choices.some(saved => saved.selector === choice.selector && saved.value === choice.value);
        if (!alreadyPicked) choices.push(choice);
      }
      hint.textContent = "";
      showChoices();
    }

    function intercept(event) {
      if (event.composedPath().includes(host) || event.button !== 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "pointerdown" || event.detail === 0) pick(event.target);
    }

    const listenerOptions = { capture: true, signal: listeners.signal };
    window.addEventListener("pointerdown", intercept, listenerOptions);
    window.addEventListener("click", intercept, listenerOptions);
    window.addEventListener("keydown", event => {
      if (event.key === "Escape") cancel();
    }, listenerOptions);
    close.onclick = cancel;
    save.onclick = async () => {
      save.disabled = true;
      try {
        const result = await chrome.runtime.sendMessage({ type: "choose", controls: choices });
        if (!result.ok) throw new Error(result.error);
        cancel();
      } catch (error) {
        hint.textContent = error.message || "فهرست ذخیره نشد. دوباره امتحان کن.";
        save.disabled = false;
      }
    };
    picker = { cancel };
    document.body.append(host);
    showChoices();
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "inspect") reply(inspect(message.controls));
    if (message.type === "activate") {
      picker?.cancel();
      navigate(message.control, reply);
    }
    if (message.type === "week" && Object.hasOwn(weekLinks, message.week)) navigateWeek(message.week, reply);
    if (message.type === "pick") {
      startPicker(message.controls);
      reply({ ok: true });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.portal) connectObserver(changes.portal.newValue);
  });
  chrome.storage.local.get("portal").then(({ portal }) => connectObserver(portal)).catch(() => {});
})();
