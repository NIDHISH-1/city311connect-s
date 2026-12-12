const NS = "http://www.w3.org/2000/svg";

function svgNode(tag, attrs, label) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (label !== undefined) node.textContent = label;
  return node;
}

function empty(target, text) {
  const item = document.createElement("p");
  item.className = "no-data";
  item.textContent = text;
  target.replaceChildren(item);
}

function countLabel(count) {
  return count.toLocaleString("en-US");
}

export function boroughChart(target, entries) {
  if (!target) return;
  if (!entries.length) {
    empty(target, "No boroughs in this view.");
    return;
  }
  const available = 272;
  const rowHeight = 40;
  const left = 114;
  const top = 12;
  const bottom = top + rowHeight * entries.length;
  const max = Math.max(1, ...entries.map(([, count]) => count));
  const chart = svgNode("svg", {
    viewBox: "0 0 490 " + (bottom + 30),
    role: "img",
    "aria-label": entries.map(([name, count]) => name + ": " + count).join(", "),
  });

  for (let tick = 0; tick <= 4; tick++) {
    const x = left + available * tick / 4;
    chart.append(
      svgNode("line", {x1: x, x2: x, y1: 0, y2: bottom, class: "guide"}),
      svgNode("text", {x, y: bottom + 19, "text-anchor": "middle", class: "axis"},
        countLabel(Math.round(max * tick / 4))),
    );
  }

  entries.forEach(([name, count], index) => {
    const y = top + index * rowHeight;
    const width = available * count / max;
    const label = name.toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
    const track = svgNode("rect", {x: left, y, width: available, height: 20, rx: 4, class: "bar-track"});
    const bar = svgNode("rect", {x: left, y, width, height: 20, rx: 4, class: "borough-bar bar-anim"});
    bar.append(svgNode("title", {}, label + ": " + countLabel(count)));
    chart.append(
      svgNode("text", {x: left - 10, y: y + 14, "text-anchor": "end", class: "axis axis-label"}, label),
      track,
      bar,
      svgNode("text", {x: left + width + 7, y: y + 14, class: "axis axis-value"}, countLabel(count)),
    );
  });
  target.replaceChildren(chart);
}

export function dayChart(target, entries) {
  if (!target) return;
  if (!entries.length) {
    empty(target, "No readable dates in this view.");
    return;
  }
  const normalized = entries.map(entry => (
    Array.isArray(entry)
      ? {day: entry[0], weekday: "", count: entry[1]}
      : entry
  ));
  const shown = normalized.slice(-20);
  const left = 50;
  const top = 16;
  const floor = 162;
  const width = 418;
  const max = Math.max(1, ...shown.map(item => item.count));
  const step = width / shown.length;
  const chart = svgNode("svg", {
    viewBox: "0 0 490 198",
    role: "img",
    "aria-label": shown.map(item => (
      (item.weekday ? item.day + " (" + item.weekday + ")" : item.day) + ": " + item.count
    )).join(", "),
  });

  for (let tick = 0; tick <= 3; tick++) {
    const y = floor - (floor - top) * tick / 3;
    chart.append(
      svgNode("line", {x1: left, x2: left + width, y1: y, y2: y, class: "guide"}),
      svgNode("text", {x: left - 8, y: y + 4, "text-anchor": "end", class: "axis"},
        countLabel(Math.round(max * tick / 3))),
    );
  }

  shown.forEach(({day, weekday, count}, index) => {
    const x = left + index * step + step / 2;
    const barWidth = Math.min(step * .68, 48);
    const height = (floor - top) * count / max;
    const bar = svgNode("rect", {
      x: x - barWidth / 2, y: floor - height, width: barWidth, height, rx: 4, class: "day-bar bar-anim",
    });
    const fullLabel = weekday ? day + " (" + weekday + ")" : day;
    bar.append(svgNode("title", {}, fullLabel + ": " + countLabel(count)));
    chart.append(bar);
    chart.append(svgNode("text", {
      x, y: Math.max(12, floor - height - 5), "text-anchor": "middle", class: "axis axis-value",
    }, countLabel(count)));
    if (index % Math.ceil(shown.length / 7) === 0) {
      const axisText = day.slice(5).replace("-", "/") + (weekday ? " " + weekday : "");
      chart.append(svgNode("text", {x, y: floor + 20, "text-anchor": "middle", class: "axis axis-label"}, axisText));
    }
  });
  target.replaceChildren(chart);
}

export function agencyChart(target, groups) {
  if (!target) return;
  if (!groups.length) {
    empty(target, "No agency groups in this view.");
    return;
  }
  const topGroups = [...groups]
    .sort((a, b) => b.total - a.total || a.agency.localeCompare(b.agency))
    .slice(0, 7);
  const available = 266;
  const rowHeight = 36;
  const left = 72;
  const top = 12;
  const bottom = top + rowHeight * topGroups.length;
  const max = Math.max(1, ...topGroups.map(g => g.total));
  const chart = svgNode("svg", {
    viewBox: "0 0 490 " + (bottom + 28),
    role: "img",
    "aria-label": topGroups.map(g => `${g.agency}: ${g.total} total, ${g.unresolved} unresolved`).join(", "),
  });

  for (let tick = 0; tick <= 4; tick++) {
    const x = left + available * tick / 4;
    chart.append(
      svgNode("line", {x1: x, x2: x, y1: 0, y2: bottom, class: "guide"}),
      svgNode("text", {x, y: bottom + 18, "text-anchor": "middle", class: "axis"},
        countLabel(Math.round(max * tick / 4))),
    );
  }

  topGroups.forEach((group, index) => {
    const y = top + index * rowHeight;
    const totalW = available * group.total / max;
    const openW = group.total ? totalW * (group.unresolved / group.total) : 0;
    const track = svgNode("rect", {x: left, y, width: available, height: 18, rx: 4, class: "bar-track"});
    const totalBar = svgNode("rect", {x: left, y, width: totalW, height: 18, rx: 4, class: "agency-bar bar-anim"});
    totalBar.append(svgNode("title", {}, `${group.agency}: ${countLabel(group.total)} total (${countLabel(group.unresolved)} unresolved)`));
    chart.append(
      svgNode("text", {x: left - 10, y: y + 13, "text-anchor": "end", class: "axis axis-label"}, group.agency),
      track,
      totalBar,
    );
    if (openW > 0) {
      const openBar = svgNode("rect", {
        x: left, y, width: Math.max(2.5, openW), height: 18, rx: 3, class: "open-overlay-bar bar-anim",
      });
      openBar.append(svgNode("title", {}, `${group.agency} unresolved: ${countLabel(group.unresolved)}`));
      chart.append(openBar);
    }
    chart.append(
      svgNode("text", {x: left + totalW + 7, y: y + 13, class: "axis axis-value"},
        `${countLabel(group.total)} (${countLabel(group.unresolved)} open)`),
    );
  });

  target.replaceChildren(chart);
}

export function statusChart(target, rows) {
  if (!target) return;
  if (!rows.length) {
    empty(target, "No requests in this view.");
    return;
  }
  const openCount = rows.filter(r => r.unresolved).length;
  const closedCount = rows.length - openCount;
  const mismatchCount = rows.filter(r => r.statusMismatch).length;
  const buckets = [
    {label: "Resolved / Closed", count: closedCount, cls: "status-bar-green"},
    {label: "Open / Unresolved", count: openCount, cls: "status-bar-amber"},
    {label: "Status/Date Mismatch", count: mismatchCount, cls: "status-bar-indigo"},
  ];
  const available = 222;
  const rowHeight = 48;
  const left = 148;
  const top = 14;
  const bottom = top + rowHeight * buckets.length;
  const max = Math.max(1, rows.length);
  const chart = svgNode("svg", {
    viewBox: "0 0 490 " + (bottom + 26),
    role: "img",
    "aria-label": buckets.map(b => `${b.label}: ${b.count}`).join(", "),
  });

  for (let tick = 0; tick <= 4; tick++) {
    const x = left + available * tick / 4;
    chart.append(
      svgNode("line", {x1: x, x2: x, y1: 0, y2: bottom, class: "guide"}),
      svgNode("text", {x, y: bottom + 18, "text-anchor": "middle", class: "axis"},
        Math.round(100 * tick / 4) + "%"),
    );
  }

  buckets.forEach((bucket, index) => {
    const y = top + index * rowHeight;
    const width = bucket.count > 0 ? Math.max(3, available * bucket.count / max) : 0;
    const pct = ((bucket.count / rows.length) * 100).toFixed(1) + "%";
    const track = svgNode("rect", {x: left, y, width: available, height: 22, rx: 5, class: "bar-track"});
    const bar = svgNode("rect", {x: left, y, width, height: 22, rx: 5, class: `${bucket.cls} bar-anim`});
    bar.append(svgNode("title", {}, `${bucket.label}: ${countLabel(bucket.count)} (${pct})`));
    chart.append(
      svgNode("text", {x: left - 10, y: y + 15, "text-anchor": "end", class: "axis axis-label"}, bucket.label),
      track,
      bar,
      svgNode("text", {x: left + width + 7, y: y + 15, class: "axis axis-value"}, `${countLabel(bucket.count)} (${pct})`),
    );
  });

  target.replaceChildren(chart);
}
