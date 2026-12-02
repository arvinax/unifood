(() => {
  const persianDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });

  function clean(text = "") {
    return text.replace(/\s+/g, " ").replace(/ي/g, "ی").replace(/ك/g, "ک").trim();
  }

  function latinDigits(text) {
    return text.replace(/[۰-۹٠-٩]/g, char => String(char.charCodeAt(0) & 15));
  }

  function dateIn(text = "") {
    const match = latinDigits(text).match(/\b(\d{4})\s*[/-]\s*(\d{1,2})\s*[/-]\s*(\d{1,2})\b/);
    if (!match || +match[2] < 1 || +match[2] > 12 || +match[3] < 1 || +match[3] > 31) return "";
    return [match[1], match[2].padStart(2, "0"), match[3].padStart(2, "0")].join("/");
  }

  function today(offset = 0) {
    const parts = persianDate.formatToParts(Date.now() + offset * 86_400_000);
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${fields.year}/${fields.month}/${fields.day}`;
  }

  function confirmed(input) {
    const previous = input.getAttribute("data-prechecked");
    return previous === null ? input.defaultChecked : /^(true|1)$/i.test(previous.trim());
  }

  function readFood(input, phone) {
    const cell = input.closest(".WeekMeal");
    const row = cell?.parentElement;
    const meal = clean(row?.querySelector(".TimeMeal")?.textContent);
    let dateLabel = cell?.querySelector('[id="DateDiv"]');
    if (phone) {
      dateLabel = row?.previousElementSibling;
      while (dateLabel && !dateLabel.matches(".dayContainer")) dateLabel = dateLabel.previousElementSibling;
    }
    const dateText = clean(dateLabel?.textContent);
    const date = dateIn(dateText);
    const day = clean(dateLabel?.querySelector(".day")?.textContent || dateText.split(/[-0-9۰-۹٠-٩]/)[0]);
    const label = input.closest(".reserveFoodFoodDiv")?.querySelector("label.reserveFoodCheckBox");
    const food = clean(Array.from(label?.childNodes || [])
      .filter(node => node.nodeType === 3)
      .map(node => node.textContent).join(" "));
    if (!date || !meal || !food) return null;
    const previousCount = Number(latinDigits(input.getAttribute("data-precount") || ""));
    const count = Number.isSafeInteger(previousCount) && previousCount > 0 ? previousCount : 1;
    return { date, day, meal, food, count, received: false };
  }

  function readBlock(block) {
    const layouts = [block.querySelector(".DesktopView"), block.querySelector(".PhoneView")].filter(Boolean);
    // The desktop and phone layouts contain the same reservations, with different element IDs.
    // Prefer the complete layout with more data so a hidden duplicate is never counted.
    const versions = layouts.map(layout => {
      const inputs = Array.from(layout.querySelectorAll("input.reserveFoodCheckBox"));
      const rows = inputs.filter(confirmed).map(input => readFood(input, layout.matches(".PhoneView")));
      return { count: inputs.length, rows };
    });
    const complete = versions.filter(version => version.rows.every(Boolean));
    complete.sort((a, b) => b.rows.length - a.rows.length || b.count - a.count);
    if (!complete.length || versions.some(version => version.rows.length > complete[0].rows.length)) return null;
    return complete[0].rows;
  }

  function setReceived(table, dates, rows) {
    for (const line of table?.querySelectorAll("tr") || []) {
      const meal = clean(line.querySelector(".TimeMeal")?.textContent);
      const cells = Array.from(line.querySelectorAll(".summeryTd"));
      if (!meal || cells.length !== dates.length) continue;
      for (const [index, cell] of cells.entries()) {
        const status = clean(cell.querySelector(".mytooltiptext")?.textContent);
        if (!/^دریافت\s+شده/.test(status)) continue;
        const matching = rows.filter(row => row.date === dates[index] && row.meal === meal);
        if (matching.length === 1) matching[0].received = true;
      }
    }
  }

  function read(document) {
    const root = document.querySelector("#mainTable");
    const schedule = root?.querySelector("#myTabContent6");
    const headings = Array.from(schedule?.querySelectorAll(".backrest .restTXT > span:first-child") || []);
    if (!headings.length || root.getAttribute("aria-busy") === "true") return null;

    const restaurant = clean(headings[0].textContent).replace(/^رستوران\s*[:：]\s*/, "");
    const rows = [];
    let dates = [];
    if (!restaurant) return null;
    for (const heading of headings) {
      const name = clean(heading.textContent).replace(/^رستوران\s*[:：]\s*/, "");
      if (name !== restaurant) continue;
      const block = heading.closest(".backrest").parentElement;
      const headerDates = Array.from(block.querySelectorAll('[id="TopDateDiv"] .backWeek1'))
        .map(header => dateIn(header.textContent)).filter(Boolean);
      if (!headerDates.length || (dates.length && String(dates) !== String(headerDates))) return null;
      dates = headerDates;
      const blockRows = readBlock(block);
      if (!blockRows || blockRows.some(row => !dates.includes(row.date))) return null;
      rows.push(...blockRows);
    }
    setReceived(root.querySelector(".summeryTable"), dates, rows);
    return { restaurant, from: dates[0], to: dates.at(-1), rows };
  }

  globalThis.foodReservations = Object.freeze({ clean, today, read });
})();
