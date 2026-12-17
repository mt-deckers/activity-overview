import { load } from "./load.js";

// Chart.js has no built-in way to draw a label inside a bar, so draw it manually
Chart.register({
  id: "centerLabel",
  afterDatasetsDraw(chart) {
    const text = chart.options.plugins.centerLabel?.text;
    if (!text) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.font = "12px sans-serif";
    ctx.fillStyle = "#111827";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, chartArea.left + chartArea.width / 2, (chartArea.top + chartArea.bottom) / 2);
    ctx.restore();
  },
});

const fade = (hex, alpha) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
};

const el = (tag, className, html) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
};

// one decimal everywhere: enough for a 24 km swim total, not so much that a 2700 km
// year turns into noise. Fixed locale, so the page reads the same wherever it is opened.
const fmtKm = (n) =>
  n.toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The highlight strip: the configured window, as a row of cards. A computed slot
 *  shows a number the charts could also tell you; a text slot shows whatever the data
 *  could not know. Both look the same on purpose -- the point is the summary, not
 *  where each figure came from. */
const renderHighlights = (h) => {
  const host = document.getElementById("highlights");
  if (!h || !h.items.length) return;

  host.appendChild(el("h2", "text-2xl font-bold mb-1 text-center", h.title));
  host.appendChild(el("p", "mb-6 text-center text-sm text-gray-500", h.range));

  // up to three across on a wide screen, stacked on a phone; a fourth card wraps
  const grid = el("div", "grid grid-cols-1 sm:grid-cols-3 gap-4");
  for (const item of h.items) {
    const value = item.type === "text" ? item.value : `${fmtKm(item.value)} ${item.unit}`;
    // a sport card borrows that sport's colour from the registry; everything else is ink
    const style = item.color ? ` style="color:${item.color}"` : "";
    grid.appendChild(el("div", "bg-white p-4 rounded shadow text-center", `
      <div class="text-2xl font-bold break-words"${style}>${value}</div>
      ${item.label ? `<div class="mt-1 text-sm text-gray-600">${item.label}</div>` : ""}
      ${item.note ? `<div class="mt-1 text-xs text-gray-400">${item.note}</div>` : ""}
    `));
  }
  host.appendChild(grid);
  host.appendChild(el("br"));
};

const renderGoals = (goals, yearly) => {
  const list = document.getElementById("goals");
  // ml-6 clears the ✔/○ column, so a sub-line sits under the title rather than the marker
  const subLine = "mt-1 ml-6 text-xs text-gray-500";

  goals.forEach((goal, i) => {
    // no progress object at all means the entry is a plain record, not something to tick off
    const hasProgress = goal.progress !== undefined;
    const { activity, target, completed, done: explicitDone } = goal.progress ?? {};
    // `done` is three-state: true, false, or "retired" -- a goal given up on rather than
    // met or missed. Retiring is always a manual edit; nothing here infers it from the
    // clock. A retired goal keeps its row, greyed, with no marker and no bar: it is
    // neither ticked off nor still running.
    const retired = explicitDone === "retired";
    // a yearly goal derives its value from the activity data; a dated one states it
    const isYearly = activity !== undefined;
    const label = isYearly ? goal.year : goal.date;
    if (label === undefined) return;
    const unit = goal.unit ?? "km";

    let achieved, done;
    if (isYearly) {
      // sum across multiple activities for combo goals, e.g. walked + ran
      achieved = [].concat(activity).reduce((sum, a) => sum + (yearly[a]?.[goal.year] || 0), 0);
      done = !retired && achieved >= target;
    } else {
      achieved = completed;
      // only comparable numbers can decide this for us; otherwise the file says so
      done =
        retired
          ? false
          : typeof achieved === "number" && typeof target === "number"
            ? achieved >= target
            : explicitDone === true;
    }

    const numeric = typeof achieved === "number" && typeof target === "number";
    // a finished yearly goal drops its bar; a dated one keeps it, so >100% stays visible.
    // a retired one never draws one -- a part-filled track is exactly the "still running"
    // look retiring is meant to remove
    const showBar = numeric && !retired && !(isYearly && done);
    // a dated goal with no bar prints its result verbatim, met or missed. a retired goal
    // says nothing on its own; anything worth recording goes in `subtext`, by hand
    const note = !isYearly && !showBar && !retired && achieved !== undefined ? achieved : null;
    // hidden rather than dropped, so the text still lines up with the ticked entries
    // █ ▓ ▒ ░       ▱ ▰      ●
    const marker =
      hasProgress && !retired
        ? `<span class="${done ? "text-green-500" : "text-gray-400"} mr-2">${done ? "✔" : "○"}</span>`
        : `<span class="mr-2">●</span>`;

    const li = el("li", `bg-white p-3 rounded shadow${retired ? " text-gray-400" : ""}`, `
      <div class="flex items-center">
        ${marker}
        <span>${label} &middot; ${goal.text}</span>
      </div>
      ${goal.subtext ? `<div class="${subLine}">${goal.subtext}</div>` : ""}
      ${showBar ? `<canvas id="goalProgress-${i}" height="10" class="mt-2"></canvas>` : ""}
      ${note === null ? "" : `<div class="${subLine}">${note}</div>`}
    `);
    list.appendChild(li);

    if (!showBar) return;
    const remaining = Math.max(target - achieved, 0);
    const percent = ((achieved / target) * 100).toFixed(1);
    // an over-target bar fills the whole track, in green rather than part-red
    const over = achieved >= target;

    new Chart(document.getElementById(`goalProgress-${i}`).getContext("2d"), {
      type: "bar",
      data: {
        labels: [label],
        datasets: over
          ? [{ label: "Done", data: [achieved], backgroundColor: "#10B981" }]
          : [
              { label: "Done", data: [achieved], backgroundColor: "#EF4444" },
              { label: "Remaining", data: [remaining], backgroundColor: "#E5E7EB" },
            ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        scales: {
          x: { stacked: true, max: Math.max(target, achieved), display: false },
          y: { stacked: true, display: false },
        },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false },
          title: { display: false },
          centerLabel: { text: `${achieved.toFixed(1)} / ${target} ${unit} (${percent}%)` },
        },
      },
    });
  });
};

const chart = (canvas, type, labels, datasets) =>
  new Chart(canvas.getContext("2d"), {
    type,
    data: { labels, datasets },
    options: { responsive: true, scales: { y: { beginAtZero: true } } },
  });

/** One monthly line chart and one yearly bar chart per unit, so a sport counted in
 *  reps never ends up sharing an axis with kilometres. */
const renderCharts = (d) => {
  const host = document.getElementById("charts");
  for (const [unit, sports] of Object.entries(d.unitGroups)) {
    const name = (s) => `${d.registry[s].label} (${unit})`;

    host.appendChild(el("h2", "text-2xl font-bold mb-6 text-center", `Monthly &middot; ${unit}`));
    const monthly = el("canvas", "bg-white rounded-lg shadow p-4");
    host.appendChild(monthly);
    chart(monthly, "line", d.months, sports.map((s) => ({
      label: name(s),
      data: d.monthly[s],
      borderColor: d.registry[s].color,
      backgroundColor: fade(d.registry[s].color, 0.1),
      fill: true,
      tension: 0.3,
    })));

    host.appendChild(el("br"));
    host.appendChild(el("h2", "text-2xl font-bold mb-6 text-center", `Yearly Summary &middot; ${unit}`));
    const yearly = el("canvas", "bg-white rounded-lg shadow p-4");
    host.appendChild(yearly);
    chart(yearly, "bar", d.years, sports.map((s) => ({
      label: name(s),
      data: d.years.map((y) => d.yearly[s][y]),
      backgroundColor: d.registry[s].color,
    })));
    host.appendChild(el("br"));
  }
};

/** The amendments, folded away rather than deleted -- every number the watch could not
 *  know is one click from visible, with the reason it was changed. A native <details>,
 *  so it needs no state and no script to open. */
const renderAmendments = (amendments, registry) => {
  const host = document.getElementById("amendments");
  if (!amendments.length) return;
  const box = el("details");
  box.appendChild(el("summary", "text-2xl font-bold mb-4 text-center text-gray-400", "Amendments"));
  const list = el("ul", "space-y-1 text-xs text-gray-500");
  for (const a of amendments) {
    const sign = a.add < 0 ? "−" : "+";
    list.appendChild(el("li", "bg-white px-3 py-2 rounded shadow", `
      <span class="font-mono">${a.month}</span>
      &middot; ${registry[a.sport]?.label ?? a.sport}
      <span class="${a.add < 0 ? "text-red-500" : "text-green-600"}">${sign}${Math.abs(a.add)}</span>
      ${a.note ? `&mdash; ${a.note}` : ""}
    `));
  }
  box.appendChild(list);
  host.appendChild(box);
};

load()
  .then((d) => {
    renderHighlights(d.highlights);
    renderCharts(d);
    renderGoals(d.goals, d.yearly);
    renderAmendments(d.amendments, d.registry);
  })
  .catch((err) => {
    // a missing or malformed data file otherwise fails silently into an empty page
    console.error(err);
    document.getElementById("charts").appendChild(
      el("p", "bg-white p-4 rounded shadow text-red-600", `Could not load the data: ${err.message}`),
    );
  });
