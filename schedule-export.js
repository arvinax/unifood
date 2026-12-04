(() => {
  const title = "برنامهٔ رزرو غذای دانشگاه";
  const family = '"Noto Sans Arabic", Tahoma, Arial, "DejaVu Sans", sans-serif';
  const fonts = {
    title: `700 24px ${family}`,
    heading: `700 15px ${family}`,
    food: `700 17px ${family}`,
    detail: `400 14px ${family}`
  };
  const width = 640;
  const padding = 26;
  const contentWidth = width - padding * 2;
  const rowPadding = 12;

  function text(days) {
    return [title, ...days.map(({ label, rows }) => [label, ...rows.map(row =>
      `• ${row.meal} — ${row.food}\n  ${row.details}`
    )].join("\n"))].join("\n\n");
  }

  function wrap(context, value, available) {
    const lines = [];
    let line = "";
    for (const part of value.match(/[^\s+]+[+]?|[+]+|\s+/gu) || []) {
      const next = line + part;
      if (context.measureText(next.trimEnd()).width <= available) {
        line = next;
        continue;
      }
      if (line.trim()) lines.push(line.trim());
      line = "";
      for (const char of part.trimStart()) {
        if (line && context.measureText(line + char).width > available) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    if (line.trim()) lines.push(line.trim());
    return lines;
  }

  function rectangle(context, color, x, y, w, h) {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  }

  function linesAt(context, lines, font, color, x, y, step) {
    context.font = font;
    context.fillStyle = color;
    for (const [index, line] of lines.entries()) context.fillText(line, x, y + step * index);
  }

  async function png(days, credit) {
    const sample = `${title} ${credit} ${days[0].rows[0].food}`;
    await Promise.all([document.fonts.load(fonts.food, sample), document.fonts.load(fonts.detail, sample)]);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.direction = "rtl";

    const groups = days.map(({ label, rows }) => ({ label, rows: rows.map(row => {
      const available = contentWidth - rowPadding * 2;
      context.font = fonts.food;
      const food = wrap(context, `${row.meal} — ${row.food}`, available);
      context.font = fonts.detail;
      const details = wrap(context, row.details, available);
      return { food, details, height: 16 + food.length * 26 + details.length * 21 };
    }) }));
    const height = 115 + groups.reduce((total, group) => total + 45 +
      group.rows.reduce((sum, row) => sum + row.height, 0), 0);
    // Bound pixel size so even a long saved schedule can fit in a single image.
    const scale = Math.min(2, 16_000 / height, Math.sqrt(12_000_000 / (width * height)));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.scale(scale, scale);
    context.direction = "rtl";
    context.textAlign = "right";
    context.textBaseline = "middle";
    rectangle(context, "#f5f7f4", 0, 0, canvas.width / scale, canvas.height / scale);
    rectangle(context, "#165340", 0, 0, canvas.width / scale, 60);
    linesAt(context, [title], fonts.title, "#ffffff", width - padding, 31, 0);

    let y = 75;
    for (const group of groups) {
      rectangle(context, "#e0ede5", padding, y, contentWidth, 35);
      linesAt(context, [group.label], fonts.heading, "#164d3a", width - padding - rowPadding, y + 18, 0);
      y += 35;
      for (const row of group.rows) {
        rectangle(context, "#ffffff", padding, y, contentWidth, row.height);
        const right = width - padding - rowPadding;
        linesAt(context, row.food, fonts.food, "#20362e", right, y + 19, 26);
        linesAt(context, row.details, fonts.detail, "#51675c", right, y + 17 + row.food.length * 26, 21);
        y += row.height;
        rectangle(context, "#d8e3db", padding, y - 1, contentWidth, 1);
      }
      y += 10;
    }
    linesAt(context, [credit], fonts.detail, "#51675c", width - padding, height - 20, 0);
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("PNG encoding failed"));
    }, "image/png"));
  }

  globalThis.reservationExports = Object.freeze({ text, png });
})();
