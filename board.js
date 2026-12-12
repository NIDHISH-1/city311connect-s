import {readRequests} from "./csv.js";
import {asOf, boroughCompare, byBorough, changeCandidates, commonWindow, dayWindowCounts, distinct, elapsedStats, focusRows, handoffText, prepare, qualityNotes, reviewGroups, sampleFacts, shiftBriefing, toCsv} from "./counts.js";
import {agencyChart, boroughChart, dayChart, statusChart} from "./charts.js";

const byId = id => document.getElementById(id);
const numbers = new Intl.NumberFormat("en-US");
const asOfDates = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const shortMonths = new Intl.DateTimeFormat("en-US", {
  month: "short", timeZone: "UTC",
});
const shortDayDates = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", timeZone: "UTC",
});
const pageSize = 12;
const borough = byId("borough");
const problem = byId("problem");
const reviewGroup = byId("review-group");
const reviewSort = byId("review-sort");
const compareAgency = byId("compare-agency");
const upload = byId("upload");
const requestSearch = byId("request-search");
let requests = [];
let fileWindow = null;
let currentLogRows = [];
let focus = null;
let expandedRequestId = null;
let toastTimer = null;
const copyTimers = new WeakMap();
let currentPage = 0;
let loadVersion = 0;
let sortField = "createdStamp";
let sortDirection = -1;
const sortButtons = [...document.querySelectorAll("[data-sort]")];

function compareRows(left, right) {
  const a = left[sortField];
  const b = right[sortField];
  if (a === b) return left.id.localeCompare(right.id);
  if (a === null || a === "") return 1;
  if (b === null || b === "") return -1;
  const step = typeof a === "number" ? a - b : a.localeCompare(b);
  return step * sortDirection;
}

function updateSortLabels() {
  for (const button of sortButtons) {
    const header = button.closest("th");
    if (button.dataset.sort === sortField) {
      header.setAttribute("aria-sort", sortDirection === 1 ? "ascending" : "descending");
    } else {
      header.removeAttribute("aria-sort");
    }
  }
}

for (const button of sortButtons) {
  button.addEventListener("click", () => {
    const field = button.dataset.sort;
    if (field === sortField) {
      sortDirection *= -1;
    } else {
      sortField = field;
      sortDirection = 1;
    }
    updateSortLabels();
    newView();
  });
}

function selectOptions(select, values, placeholder) {
  select.replaceChildren(new Option(placeholder, ""));
  for (const value of values) select.add(new Option(value, value));
}

function hoursText(hours) {
  return Number.isFinite(hours) ? hours.toFixed(1) + " h" : "—";
}

function showToast(message) {
  const toast = byId("toast");
  if (!toast || !message) return;
  toast.textContent = message;
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
    toast.textContent = "";
  }, 2600);
}

function requestDetailRow(request) {
  const row = document.createElement("tr");
  row.className = "detail-row";
  const cell = document.createElement("td");
  cell.colSpan = 8;
  const card = document.createElement("div");
  card.className = "detail-card";
  const ageText = request.unresolved && Number.isFinite(request.ageHours)
    ? (request.ageHours / 24).toFixed(1) + " days vs file latest date"
    : "Resolved / closed";
  const flags = [];
  if (request.badTimes) flags.push("Closed before created");
  if (request.statusMismatch) flags.push("Status/closed-date mismatch");
  if (!request.borough || request.borough === "UNSPECIFIED") flags.push("Unspecified borough");
  const fields = [
    ["Unique Key", request.id || "—"],
    ["Created Timestamp", request.created || "Unreadable / blank"],
    ["Closed Timestamp", request.closed || "Blank"],
    ["Open Age", ageText],
    ["Quality Flags", flags.length ? flags.join(", ") : "None"],
  ];
  for (const [label, value] of fields) {
    const item = document.createElement("div");
    const title = document.createElement("span");
    title.textContent = label;
    const text = document.createTextNode(value);
    item.append(title, text);
    card.append(item);
  }
  cell.append(card);
  row.append(cell);
  return row;
}

function requestRow(request) {
  const row = document.createElement("tr");
  row.className = "req-row";
  const isExpanded = expandedRequestId === request.id;
  const ageText = request.unresolved && Number.isFinite(request.ageHours)
    ? (request.ageHours / 24).toFixed(1)
    : "—";
  const toggleRow = () => {
    expandedRequestId = isExpanded ? null : request.id;
    showTable(currentLogRows);
  };
  const cells = [
    request.id, request.created, request.problem, request.borough, request.agency,
    request.status, hoursText(request.elapsed), ageText,
  ];
  cells.forEach((value, idx) => {
    const cell = document.createElement("td");
    if (idx === 0) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "row-link";
      btn.textContent = value || "—";
      btn.setAttribute("aria-expanded", String(isExpanded));
      btn.setAttribute("aria-label", (isExpanded ? "Hide" : "Inspect") + " request " + (value || "unknown"));
      btn.addEventListener("click", event => {
        event.stopPropagation();
        toggleRow();
      });
      cell.append(btn);
    } else if (idx === 5 && value) {
      const chip = document.createElement("span");
      chip.className = "status-chip " + (request.unresolved ? "chip-open" : "chip-closed");
      chip.textContent = value;
      cell.append(chip);
    } else {
      cell.textContent = value || "—";
    }
    row.append(cell);
  });
  row.addEventListener("click", toggleRow);
  return row;
}

function showTable(visible) {
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  currentPage = Math.max(0, Math.min(currentPage, pages - 1));
  const first = currentPage * pageSize;
  const rows = [];
  for (const request of [...visible].sort(compareRows).slice(first, first + pageSize)) {
    rows.push(requestRow(request));
    if (expandedRequestId && request.id === expandedRequestId) {
      rows.push(requestDetailRow(request));
    }
  }
  if (!rows.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 8;
    cell.className = "no-data";
    cell.textContent = "No requests to show.";
    row.append(cell);
    rows.push(row);
  }
  byId("requests").replaceChildren(...rows);
  byId("page-label").textContent = visible.length
    ? (first + 1) + "–" + Math.min(visible.length, first + pageSize) + " of " + numbers.format(visible.length)
    : "0 requests";
  byId("prev").disabled = currentPage === 0;
  byId("next").disabled = currentPage === pages - 1;
}

function daysText(hours) {
  return Number.isFinite(hours) ? (hours / 24).toFixed(1) + " d" : "—";
}

function sortReviewGroups(groups, key) {
  return [...groups].sort((a, b) => {
    if (key === "unresolved") {
      return b.unresolved - a.unresolved || b.share - a.share ||
        (b.oldestHours ?? -1) - (a.oldestHours ?? -1) || a.agency.localeCompare(b.agency);
    }
    if (key === "oldestHours") {
      return (b.oldestHours ?? -1) - (a.oldestHours ?? -1) || b.share - a.share ||
        b.unresolved - a.unresolved || a.agency.localeCompare(b.agency);
    }
    return b.share - a.share || (b.oldestHours ?? -1) - (a.oldestHours ?? -1) ||
      b.unresolved - a.unresolved || a.agency.localeCompare(b.agency);
  });
}

function showReviewFirst(boroughRows) {
  const groupBy = reviewGroup.value || "agency";
  const byProblem = groupBy === "agency-problem";
  const headers = byProblem
    ? ["Agency", "Problem", "Requests", "Unresolved", "% unresolved", "Oldest unresolved (days)", "Median age of unresolved (days)"]
    : ["Agency", "Requests", "Unresolved", "% unresolved", "Oldest unresolved (days)", "Median age of unresolved (days)"];

  const headRow = document.createElement("tr");
  for (const label of headers) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headRow.append(th);
  }
  byId("review-head").replaceChildren(headRow);

  const {groups, smallGroups} = reviewGroups(boroughRows, groupBy);
  const sorted = sortReviewGroups(groups, reviewSort.value);
  const bodyRows = sorted.map(group => {
    const tr = document.createElement("tr");
    const groupProblem = byProblem ? group.problem : null;
    const isActive = focus !== null && focus.kind !== "change" &&
      focus.agency === group.agency && focus.problem === groupProblem;
    if (isActive) tr.className = "active-focus";

    const activateGroup = () => {
      focus = {kind: "unresolved", agency: group.agency, problem: groupProblem};
      sortField = "ageHours";
      sortDirection = -1;
      updateSortLabels();
      newView();
      byId("request-panel").scrollIntoView?.({behavior: "smooth", block: "start"});
      byId("focus-banner").focus?.({preventScroll: true});
    };
    tr.addEventListener("click", activateGroup);

    const agencyCell = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row-link";
    button.textContent = group.agency || "—";
    button.setAttribute(
      "aria-label",
      "Show unresolved requests for " + group.agency + (groupProblem ? " — " + groupProblem : ""),
    );
    button.setAttribute("aria-pressed", isActive ? "true" : "false");
    button.addEventListener("click", event => {
      event.stopPropagation();
      activateGroup();
    });
    agencyCell.append(button);
    tr.append(agencyCell);

    const cells = byProblem
      ? [
          {text: group.problem || "—"},
          {text: numbers.format(group.total), num: true},
          {text: numbers.format(group.unresolved), num: true},
          {text: (group.share * 100).toFixed(1) + "%", num: true},
          {text: daysText(group.oldestHours), num: true},
          {text: daysText(group.medianAgeHours), num: true},
        ]
      : [
          {text: numbers.format(group.total), num: true},
          {text: numbers.format(group.unresolved), num: true},
          {text: (group.share * 100).toFixed(1) + "%", num: true},
          {text: daysText(group.oldestHours), num: true},
          {text: daysText(group.medianAgeHours), num: true},
        ];
    for (const item of cells) {
      const td = document.createElement("td");
      if (item.num) td.className = "num";
      td.textContent = item.text;
      tr.append(td);
    }
    return tr;
  });

  if (!bodyRows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = headers.length;
    td.className = "no-data";
    td.textContent = "No groups with at least 20 requests to rank.";
    tr.append(td);
    bodyRows.push(tr);
  }
  byId("review-rows").replaceChildren(...bodyRows);

  const smallEl = byId("review-small");
  if (smallGroups > 0) {
    smallEl.hidden = false;
    smallEl.textContent = numbers.format(smallGroups) +
      (smallGroups === 1 ? " small group" : " small groups") + " (<20 requests) not ranked.";
  } else {
    smallEl.hidden = true;
    smallEl.textContent = "";
  }

  const caveatEl = byId("review-caveat");
  const dayCount = distinct(requests, "day").length;
  if (dayCount > 0) {
    caveatEl.hidden = false;
    caveatEl.textContent = "Based on the first requests of each of " + numbers.format(dayCount) +
      (dayCount === 1 ? " day" : " days") + "; not adjusted for population or full-day volume.";
  } else {
    caveatEl.hidden = true;
    caveatEl.textContent = "";
  }

  const ageNoteEl = byId("review-age-note");
  const ages = boroughRows
    .filter(row => row.unresolved && Number.isFinite(row.ageHours))
    .map(row => row.ageHours / 24);
  if (ages.length > 0) {
    const minDays = Math.min(...ages).toFixed(1);
    const maxDays = Math.max(...ages).toFixed(1);
    ageNoteEl.hidden = false;
    ageNoteEl.textContent = "Unresolved requests here are " + minDays + "–" + maxDays +
      " days old, which mostly reflects which days were sampled. Compare % unresolved, not age.";
  } else {
    ageNoteEl.hidden = true;
    ageNoteEl.textContent = "";
  }

  const detailStrip = byId("review-detail");
  const detailText = byId("review-detail-text");
  if (detailStrip && detailText) {
    const activeGroup = sorted.find(group =>
      focus !== null && focus.kind === "unresolved" &&
      focus.agency === group.agency &&
      focus.problem === (byProblem ? group.problem : null),
    );
    if (activeGroup) {
      detailStrip.hidden = false;
      detailText.textContent =
        "Selected desk: " + activeGroup.agency +
        (activeGroup.problem ? " · " + activeGroup.problem : "") +
        " — " + numbers.format(activeGroup.unresolved) + " of " +
        numbers.format(activeGroup.total) + " unresolved (" +
        (activeGroup.share * 100).toFixed(1) + "%), oldest " +
        daysText(activeGroup.oldestHours) + ".";
    } else {
      detailStrip.hidden = true;
      detailText.textContent = "";
    }
  }
}

function showBoroughCompare(problemRows) {
  const selectedAgency = compareAgency.value || null;
  const headers = [
    "Borough", "% unresolved", "Requests", "Unresolved",
    "Median close time (h)", "p90 (h)", "closed n",
  ];
  if (!selectedAgency) headers.push("NYPD share");

  const headRow = document.createElement("tr");
  for (const label of headers) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headRow.append(th);
  }
  byId("compare-head").replaceChildren(headRow);

  const entries = boroughCompare(problemRows, {agency: selectedAgency});
  const bodyRows = entries.map(entry => {
    const tr = document.createElement("tr");
    const classes = [];
    if (entry.smallSample) classes.push("small-sample");
    if (borough.value === entry.borough) classes.push("active-borough");
    if (classes.length) tr.className = classes.join(" ");

    const selectBorough = () => {
      if ([...borough.options].some(opt => opt.value === entry.borough)) {
        borough.value = entry.borough;
        newView();
      }
    };
    tr.addEventListener("click", selectBorough);

    const boroughCell = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row-link";
    button.textContent = entry.borough;
    button.setAttribute("aria-pressed", borough.value === entry.borough ? "true" : "false");
    button.addEventListener("click", event => {
      event.stopPropagation();
      selectBorough();
    });
    boroughCell.append(button);
    if (entry.smallSample) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "small sample";
      boroughCell.append(tag);
    }
    tr.append(boroughCell);

    const pct = (entry.shareUnresolved * 100).toFixed(1);
    const barCell = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.className = "share-cell";
    const track = document.createElement("span");
    track.className = "share-track";
    track.title = pct + "% unresolved (" + numbers.format(entry.unresolved) + " of " +
      numbers.format(entry.total) + ")";
    const fill = document.createElement("span");
    fill.className = "share-fill";
    fill.style.width = Math.max(0, Math.min(100, entry.shareUnresolved * 100)) + "%";
    fill.title = track.title;
    track.append(fill);
    const pctText = document.createElement("span");
    pctText.className = "share-value";
    pctText.textContent = pct + "%";
    wrap.append(track, pctText);
    barCell.append(wrap);
    tr.append(barCell);

    const metricCells = [
      numbers.format(entry.total),
      numbers.format(entry.unresolved),
      Number.isFinite(entry.medianCloseHours) ? entry.medianCloseHours.toFixed(1) : "—",
      Number.isFinite(entry.p90CloseHours) ? entry.p90CloseHours.toFixed(1) : "—",
      numbers.format(entry.closedN),
    ];
    if (!selectedAgency) {
      metricCells.push(Number.isFinite(entry.nypdShare) ? (entry.nypdShare * 100).toFixed(1) + "%" : "—");
    }
    for (const value of metricCells) {
      const td = document.createElement("td");
      td.className = "num";
      td.textContent = value;
      tr.append(td);
    }
    return tr;
  });

  if (!bodyRows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = headers.length;
    td.className = "no-data";
    td.textContent = "No boroughs to compare in this view.";
    tr.append(td);
    bodyRows.push(tr);
  }
  byId("compare-rows").replaceChildren(...bodyRows);

  const noteEl = byId("compare-note");
  const ranked = entries.filter(entry => !entry.smallSample);
  if (!entries.length) {
    noteEl.hidden = true;
    noteEl.textContent = "";
  } else if (!selectedAgency && ranked.length) {
    const shares = ranked.map(entry => entry.nypdShare * 100);
    const minPct = Math.round(Math.min(...shares));
    const maxPct = Math.round(Math.max(...shares));
    noteEl.hidden = false;
    noteEl.textContent = "Boroughs differ in population and in the mix of problems (for example NYPD handles " +
      minPct + "–" + maxPct + "% of requests across ranked boroughs and closes much faster than other agencies). " +
      "Use 'Compare within' to compare like with like. Not adjusted for population.";
  } else if (selectedAgency) {
    noteEl.hidden = false;
    noteEl.textContent = "Comparing within " + selectedAgency +
      " only. Boroughs differ in population and service demand; not adjusted for population.";
  } else {
    noteEl.hidden = false;
    noteEl.textContent = "Boroughs differ in population and in the mix of problems. " +
      "Use 'Compare within' to compare like with like. Not adjusted for population.";
  }
}

function formatShortWeekday(day, weekday) {
  const date = new Date(Date.parse(day + "T00:00:00Z"));
  return shortDayDates.format(date) + " (" + weekday + ")";
}

function showChanges(allRows, win, filters) {
  const candidates = changeCandidates(allRows, {window: win, filters});
  const dayCount = distinct(allRows, "day").length;
  const rows = candidates.map(c => {
    const tr = document.createElement("tr");
    const isActive = focus?.kind === "change" && focus.day === c.day && focus.problem === c.problem;
    if (isActive) tr.className = "active-focus";

    const dayLabel = formatShortWeekday(c.day, c.weekday);
    const activateChange = () => {
      focus = {
        kind: "change",
        day: c.day,
        weekday: c.weekday,
        problem: c.problem,
        windowEnd: c.windowEnd,
        windowLabel: c.windowLabel,
        baseline: c.baseline,
        count: c.count,
      };
      sortField = "createdStamp";
      sortDirection = -1;
      updateSortLabels();
      newView();
      byId("request-panel").scrollIntoView?.({behavior: "smooth", block: "start"});
      byId("focus-banner").focus?.({preventScroll: true});
    };
    tr.addEventListener("click", activateChange);

    const dayCell = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row-link";
    button.textContent = dayLabel;
    button.setAttribute("aria-label", "Show requests for " + dayLabel + " · " + c.problem);
    button.setAttribute("aria-pressed", isActive ? "true" : "false");
    button.addEventListener("click", event => {
      event.stopPropagation();
      activateChange();
    });
    dayCell.append(button);
    tr.append(dayCell);

    const problemCell = document.createElement("td");
    problemCell.textContent = c.problem;
    if (c.lead) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "lead, not a finding";
      problemCell.append(tag);
    }
    tr.append(problemCell);

    const cells = [
      {text: numbers.format(c.count), num: true},
      {text: c.baseline.toFixed(1), num: true},
      {text: Number.isFinite(c.ratio) ? c.ratio.toFixed(1) + "×" : "—", num: true},
    ];
    for (const item of cells) {
      const td = document.createElement("td");
      if (item.num) td.className = "num";
      td.textContent = item.text;
      tr.append(td);
    }
    return tr;
  });

  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5;
    td.className = "no-data";
    td.textContent = dayCount < 3
      ? "Needs at least 3 sampled days to compare."
      : "No standout single-day increases in this view.";
    tr.append(td);
    rows.push(tr);
  }
  byId("changes-rows").replaceChildren(...rows);

  const noteEl = byId("changes-note");
  if (dayCount < 3 || !win) {
    noteEl.textContent = "Needs at least 3 sampled days to compare.";
  } else {
    const others = dayCount - 1;
    noteEl.textContent = numbers.format(dayCount) + " days sampled; comparison uses only " + win.label +
      ". One day is compared against " + numbers.format(others) + (others === 1 ? " other" : " others") +
      " on different weekdays. Counts are early-morning requests only and cannot show why a change happened.";
  }
}

function scopedRows() {
  return focusRows(requests, {borough: borough.value, problem: problem.value}, null);
}

function showFocusBanner(count, visible) {
  const banner = byId("focus-banner");
  const handoffBox = byId("handoff-box");
  if (!focus) {
    banner.hidden = true;
    byId("focus-text").textContent = "";
    handoffBox.hidden = true;
    byId("handoff-text").textContent = "";
    byId("copy-status").textContent = "";
    return;
  }

  if (focus.kind === "quality") {
    banner.hidden = false;
    byId("focus-text").textContent = "Showing " + numbers.format(count) +
      (count === 1 ? " request" : " requests") + ": " + focus.label;
    handoffBox.hidden = true;
    byId("handoff-text").textContent = "";
    byId("copy-status").textContent = "";
    return;
  }

  if (focus.kind === "change") {
    const dayLabel = formatShortWeekday(focus.day, focus.weekday);
    const parts = [dayLabel + " · " + focus.problem + ", " + focus.windowLabel];
    if (borough.value) parts.push(borough.value);
    banner.hidden = false;
    byId("focus-text").textContent = "Showing " + numbers.format(count) +
      (count === 1 ? " request" : " requests") + ": " + parts.join(" · ");

    handoffBox.hidden = false;
    byId("handoff-text").textContent = handoffText(
      {...focus, count},
      {borough: borough.value || null},
    );
    return;
  }

  const parts = [focus.agency];
  if (focus.problem) parts.push(focus.problem);
  if (problem.value && problem.value !== focus.problem) parts.push(problem.value);
  if (borough.value) parts.push(borough.value);
  banner.hidden = false;
  byId("focus-text").textContent = "Showing " + numbers.format(count) +
    (count === 1 ? " unresolved request" : " unresolved requests") + ": " + parts.join(" · ");

  const matched = visible.filter(row =>
    row.agency === focus.agency && (focus.problem === null || row.problem === focus.problem),
  );
  const total = matched.length;
  const unresolved = matched.filter(row => row.unresolved).length;
  const group = {
    agency: focus.agency,
    problem: focus.problem || problem.value || null,
    total,
    unresolved,
    share: total ? unresolved / total : 0,
  };
  handoffBox.hidden = false;
  byId("handoff-text").textContent = handoffText(group, {
    borough: borough.value || null,
    asOf: asOf(requests),
    dayCount: distinct(requests, "day").length,
  });
}

function clearFocus() {
  if (!focus) return;
  focus = null;
  sortField = "createdStamp";
  sortDirection = -1;
  updateSortLabels();
}

function showChartCaptions(visible, dayEntries) {
  const boroughEntries = byBorough(visible);

  const boroughCaption = byId("borough-caption");
  if (boroughEntries.length) {
    boroughCaption.hidden = false;
    boroughCaption.textContent = "Raw counts, not adjusted for population or problem mix; see Compare boroughs.";
  } else {
    boroughCaption.hidden = true;
    boroughCaption.textContent = "";
  }

  const dayCaption = byId("day-caption");
  if (dayEntries.length) {
    dayCaption.hidden = false;
    dayCaption.textContent = "All days are cut to the same time window so they can be compared fairly.";
  } else {
    dayCaption.hidden = true;
    dayCaption.textContent = "";
  }
}

function showBriefing() {
  const bar = byId("briefing-bar");
  if (!requests.length) {
    bar.hidden = true;
    byId("briefing-text").textContent = "";
    byId("briefing-status").textContent = "";
    return;
  }
  bar.hidden = false;
  byId("briefing-text").textContent = shiftBriefing(requests, {
    borough: borough.value,
    problem: problem.value,
    asOf: asOf(requests),
    dayCount: distinct(requests, "day").length,
    window: fileWindow,
    windowLabel: fileWindow?.label ?? null,
  });
}

function showKpis(visible) {
  const total = visible.length;
  const openCount = visible.filter(row => row.unresolved).length;
  const resolvedCount = total - openCount;
  const openPct = total ? ((openCount / total) * 100).toFixed(1) + "%" : "0.0%";
  const resolvedPct = total ? ((resolvedCount / total) * 100).toFixed(1) + "%" : "0.0%";

  const totalMeta = byId("kpi-total-meta");
  if (totalMeta) {
    const scopeParts = [];
    if (borough.value) scopeParts.push(borough.value);
    if (problem.value) scopeParts.push(problem.value);
    totalMeta.textContent = scopeParts.length
      ? "Filtered by " + scopeParts.join(" · ")
      : "Full loaded dataset (" + numbers.format(distinct(visible, "day").length) + " sampled days)";
  }

  const openEl = byId("kpi-open");
  if (openEl) openEl.textContent = numbers.format(openCount);
  const openMeta = byId("kpi-open-meta");
  if (openMeta) openMeta.textContent = openPct + " unresolved in current view";

  const resolvedEl = byId("kpi-resolved");
  if (resolvedEl) resolvedEl.textContent = numbers.format(resolvedCount);

  const agencyReview = reviewGroups(visible, "agency");
  const totalAgencies = agencyReview.groups.length + agencyReview.smallGroups;
  const agenciesEl = byId("kpi-agencies");
  if (agenciesEl) agenciesEl.textContent = numbers.format(totalAgencies);
  const agenciesMeta = byId("kpi-agencies-meta");
  if (agenciesMeta) {
    agenciesMeta.textContent =
      numbers.format(agencyReview.groups.length) + " ranked (>=20) · " +
      numbers.format(agencyReview.smallGroups) + " small (<20)";
  }
}

function searchFilterRows(rows) {
  const q = requestSearch?.value?.trim().toLowerCase() || "";
  if (!q) return rows;
  return rows.filter(row =>
    (row.id || "").toLowerCase().includes(q) ||
    (row.problem || "").toLowerCase().includes(q) ||
    (row.agency || "").toLowerCase().includes(q) ||
    (row.borough || "").toLowerCase().includes(q) ||
    (row.status || "").toLowerCase().includes(q),
  );
}

function render() {
  const filters = {borough: borough.value, problem: problem.value};
  const visible = scopedRows();
  const problemRows = focusRows(requests, {problem: problem.value}, null);
  currentLogRows = searchFilterRows(focusRows(visible, {}, focus));
  byId("count").textContent = numbers.format(visible.length);
  const stats = elapsedStats(visible);
  byId("elapsed").textContent = stats ? hoursText(stats.median) : "—";
  byId("elapsed-meta").textContent = stats
    ? "p90 " + hoursText(stats.p90) + " · n = " + numbers.format(stats.n)
    : "—";
  showKpis(visible);
  showBriefing();
  showReviewFirst(visible);
  showBoroughCompare(problemRows);
  showChanges(requests, fileWindow, filters);
  showQualityNotes(requests);
  const dayEntries = visible.length ? dayWindowCounts(requests, fileWindow, filters) : [];
  byId("day-chart-title").textContent = fileWindow
    ? "Requests by day within the common window (" + fileWindow.label + ")"
    : "Requests by day within the common window";
  boroughChart(byId("borough-chart"), byBorough(visible));
  dayChart(byId("day-chart"), dayEntries);
  const allAgencyGroups = visible.length ? reviewGroups(visible, "agency").groups : [];
  agencyChart(byId("agency-chart"), allAgencyGroups);
  statusChart(byId("status-chart"), visible);
  showChartCaptions(visible, dayEntries);
  showFocusBanner(currentLogRows.length, visible);
  byId("download-csv").disabled = currentLogRows.length === 0;
  showTable(currentLogRows);
}

function showQualityNotes(rows) {
  const container = byId("quality-notes");
  const {
    blankClosed, badTimes, noBorough, statusMismatch,
    unreadableCreated, unreadableClosed, flatDays,
  } = qualityNotes(rows);
  const items = [];
  if (blankClosed > 0) {
    items.push({
      issue: "blankClosed",
      label: "blank Closed Date",
      text: numbers.format(blankClosed) + (blankClosed === 1 ? " request" : " requests") +
        " with a blank Closed Date",
    });
  }
  if (unreadableCreated > 0) {
    items.push({
      issue: "unreadableCreated",
      label: "blank or unreadable Created Date",
      text: numbers.format(unreadableCreated) + (unreadableCreated === 1 ? " request" : " requests") +
        " with a blank or unreadable Created Date (excluded from day charts, ages, and close-time stats)",
    });
  }
  if (unreadableClosed > 0) {
    items.push({
      issue: "unreadableClosed",
      label: "unreadable Closed Date",
      text: numbers.format(unreadableClosed) + (unreadableClosed === 1 ? " request" : " requests") +
        " with an unreadable Closed Date (excluded from close-time stats)",
    });
  }
  if (badTimes > 0) {
    items.push({
      issue: "badTimes",
      label: "closes before created",
      text: numbers.format(badTimes) + (badTimes === 1 ? " request" : " requests") +
        " that close before they were created",
    });
  }
  if (noBorough > 0) {
    items.push({
      issue: "noBorough",
      label: 'Borough "Unspecified" or blank',
      text: numbers.format(noBorough) + (noBorough === 1 ? " request" : " requests") +
        ' whose Borough is "Unspecified" or blank',
    });
  }
  if (statusMismatch > 0) {
    items.push({
      issue: "statusMismatch",
      label: "Status/Closed Date mismatch",
      text: numbers.format(statusMismatch) + (statusMismatch === 1 ? " request" : " requests") +
        " with a Status/Closed Date mismatch",
    });
  }
  const nodes = [];
  if (items.length) {
    const list = document.createElement("ul");
    for (const item of items) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quality-link";
      button.textContent = item.text;
      button.setAttribute(
        "aria-pressed",
        focus?.kind === "quality" && focus.issue === item.issue ? "true" : "false",
      );
      button.addEventListener("click", () => {
        borough.value = "";
        problem.value = "";
        focus = {kind: "quality", issue: item.issue, label: item.label};
        sortField = "createdStamp";
        sortDirection = -1;
        updateSortLabels();
        newView();
        byId("request-panel").scrollIntoView?.({behavior: "smooth", block: "start"});
        byId("focus-banner").focus?.({preventScroll: true});
      });
      li.append(button);
      list.append(li);
    }
    nodes.push(list);
  }
  if (flatDays) {
    const note = document.createElement("p");
    note.textContent = "Sample covers only the first requests of each day, so daily totals are not comparable.";
    nodes.push(note);
  }
  container.hidden = !nodes.length;
  container.replaceChildren(...nodes);

  const emptyEl = byId("quality-empty");
  if (emptyEl) emptyEl.hidden = items.length > 0;
  const badgeEl = byId("quality-badge");
  if (badgeEl) {
    badgeEl.textContent = items.length
      ? items.length + (items.length === 1 ? " finding" : " findings")
      : "Clean";
  }
  const bellEl = byId("quality-alert-pill");
  const bellText = byId("quality-bell-text");
  if (bellEl && bellText) {
    bellEl.classList?.toggle("is-clean", items.length === 0);
    bellText.textContent = items.length
      ? items.length + (items.length === 1 ? " quality notice" : " quality notices")
      : "No quality notices";
  }
}

function showAsOf(rows) {
  const el = byId("as-of");
  const latest = asOf(rows);
  if (latest === null) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = "Latest date in this file: " + asOfDates.format(latest) + ". Unresolved = status not Closed, or no closed date.";
}

function formatDayLabels(days) {
  let prevMonth = "";
  let prevYear = "";
  return days.map(entry => {
    const [year, month, day] = entry.day.split("-");
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    const monthLabel = shortMonths.format(date);
    const dayNum = String(Number(day));
    const label = month === prevMonth && year === prevYear ? dayNum : monthLabel + " " + dayNum;
    prevMonth = month;
    prevYear = year;
    return label;
  });
}

function showLimits(rows) {
  const container = byId("limits-computed");
  const facts = sampleFacts(rows);
  if (!facts.dayCount) {
    const p = document.createElement("p");
    p.textContent = "No dated requests loaded.";
    container.replaceChildren(p);
    return;
  }
  const labels = formatDayLabels(facts.days);
  const sameCount = facts.days.every(d => d.count === facts.days[0].count);
  const countText = sameCount
    ? numbers.format(facts.days[0].count) + (facts.days[0].count === 1 ? " request" : " requests") + " each"
    : facts.days.map(d => numbers.format(d.count)).join(", ") + " requests";
  const sameWindow = facts.days.every(d => d.window === facts.days[0].window);
  const windowText = sameWindow
    ? "only from " + facts.days[0].window
    : "only from " + facts.days.map((d, i) => labels[i] + " (" + d.window + ")").join("; ");

  const coverage = document.createElement("p");
  coverage.textContent = "This file covers " + numbers.format(facts.dayCount) +
    (facts.dayCount === 1 ? " day" : " days") + " (" + labels.join(", ") + "), " +
    countText + ", " + windowText + ".";

  const notes = [];
  if (facts.asOf !== null) notes.push("latest timestamp is " + asOfDates.format(facts.asOf));
  if (facts.quality.blankClosed > 0) notes.push(numbers.format(facts.quality.blankClosed) + " blank closed dates");
  if (facts.quality.unreadableCreated > 0) {
    notes.push(numbers.format(facts.quality.unreadableCreated) +
      " blank/unreadable created dates (excluded from day charts, ages, and close-time stats)");
  }
  if (facts.quality.unreadableClosed > 0) {
    notes.push(numbers.format(facts.quality.unreadableClosed) +
      " unreadable closed dates (excluded from close-time stats)");
  }
  if (facts.quality.badTimes > 0) notes.push(numbers.format(facts.quality.badTimes) + " negative close times");
  if (facts.quality.statusMismatch > 0) notes.push(numbers.format(facts.quality.statusMismatch) + " status/date mismatches");
  if (facts.quality.noBorough > 0) notes.push(numbers.format(facts.quality.noBorough) + " unspecified boroughs");

  const summary = document.createElement("p");
  summary.textContent = "File checks (" + numbers.format(facts.total) + " total rows): " + notes.join("; ") + ".";
  container.replaceChildren(coverage, summary);
}

function showFile(text, title) {
  requests = prepare(readRequests(text));
  fileWindow = commonWindow(requests);
  clearFocus();

  currentPage = 0;
  selectOptions(borough, distinct(requests, "borough"), "All boroughs");
  selectOptions(problem, distinct(requests, "problem"), "All problems");
  selectOptions(compareAgency, distinct(requests, "agency"), "All agencies");
  byId("source-name").textContent = title;
  const statusEl = byId("status");
  statusEl.classList?.remove("is-error");
  statusEl.textContent = numbers.format(requests.length) + " requests loaded";
  expandedRequestId = null;
  if (requestSearch) requestSearch.value = "";
  showAsOf(requests);
  showQualityNotes(requests);
  showLimits(requests);
  render();
}

function newView() {
  currentPage = 0;
  render();
}

byId("filters").addEventListener("submit", event => event.preventDefault());
byId("filters").addEventListener("reset", event => {
  event.preventDefault();
  borough.value = "";
  problem.value = "";
  if (requestSearch) requestSearch.value = "";
  expandedRequestId = null;
  clearFocus();
  newView();
});
byId("clear-focus").addEventListener("click", () => {
  clearFocus();
  newView();
});
byId("download-csv").addEventListener("click", () => {
  if (!currentLogRows.length) return;
  const latest = asOf(requests);
  const datePart = latest !== null ? new Date(latest).toISOString().slice(0, 10) : "unknown";
  const agencyPart = focus?.agency
    ? focus.agency.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")
    : focus?.kind === "change"
      ? focus.day
      : focus?.kind === "quality"
        ? focus.issue.toLowerCase()
        : "all";
  const sorted = [...currentLogRows].sort(compareRows);
  const blob = new Blob([toCsv(sorted, latest)], {type: "text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "city311-" + agencyPart + "-" + datePart + ".csv";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("Exported " + numbers.format(sorted.length) + " rows to CSV");
});
async function copyWithFeedback(text, button, statusEl, defaultLabel) {
  if (!text) return;
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      copied = document.execCommand("copy");
      area.remove();
    } catch {
      copied = false;
    }
  }
  const prevTimer = copyTimers.get(button);
  if (prevTimer) clearTimeout(prevTimer);
  if (copied) {
    statusEl.textContent = "";
    button.textContent = "Copied";
    showToast("Copied to clipboard");
    copyTimers.set(button, setTimeout(() => {
      button.textContent = defaultLabel;
      copyTimers.delete(button);
    }, 2000));
  } else {
    button.textContent = defaultLabel;
    statusEl.textContent = "Copy failed; select the text and copy manually.";
  }
}

byId("copy-handoff").addEventListener("click", () => {
  copyWithFeedback(
    byId("handoff-text").textContent,
    byId("copy-handoff"),
    byId("copy-status"),
    "Copy",
  );
});
byId("copy-briefing").addEventListener("click", () => {
  copyWithFeedback(
    byId("briefing-text").textContent,
    byId("copy-briefing"),
    byId("briefing-status"),
    "Copy shift briefing",
  );
});
borough.addEventListener("change", newView);
problem.addEventListener("change", newView);
reviewGroup.addEventListener("change", () => showReviewFirst(scopedRows()));
reviewSort.addEventListener("change", () => showReviewFirst(scopedRows()));
compareAgency.addEventListener("change", render);
byId("prev").addEventListener("click", () => { currentPage--; render(); });
byId("next").addEventListener("click", () => { currentPage++; render(); });
if (requestSearch) {
  requestSearch.addEventListener("input", () => {
    currentPage = 0;
    render();
  });
}

if (upload) {
  upload.addEventListener("change", async () => {
    const file = upload.files[0];
    if (!file) return;
    const version = ++loadVersion;
    upload.value = "";
    try {
      const text = await file.text();
      if (version === loadVersion) {
        showFile(text, file.name);
        showToast("Loaded " + file.name);
      }
    } catch (error) {
      if (version === loadVersion) {
        const statusEl = byId("status");
        statusEl.classList?.add("is-error");
        statusEl.textContent = "Could not load " + file.name + ": " + (error?.message || error);
        showToast("CSV load failed — keeping previous dataset");
      }
    }
  });
}

function initShell() {
  const shell = byId("app-shell");
  const sidebar = byId("sidebar");
  const backdrop = byId("sidebar-backdrop");
  const collapseBtn = byId("sidebar-collapse");
  const mobileMenuBtn = byId("mobile-menu-btn");
  const profileBtn = byId("profile-btn");
  const profileMenu = byId("profile-menu");
  const topbarTitle = byId("topbar-title");
  const topbarBreadcrumb = byId("topbar-breadcrumb");
  const navItems = [...document.querySelectorAll("[data-nav]")];

  if (typeof window !== "undefined") {
    try {
      const savedId = window.localStorage.getItem("city311_demo_authority_id");
      if (savedId) {
        if (byId("sidebar-operator")) byId("sidebar-operator").textContent = savedId;
        if (byId("menu-operator")) byId("menu-operator").textContent = savedId;
      }
    } catch {
      // Storage unavailable in restricted browser contexts.
    }
  }

  const closeDrawer = () => {
    sidebar?.classList?.remove("is-open");
    if (backdrop) backdrop.hidden = true;
    mobileMenuBtn?.setAttribute("aria-expanded", "false");
  };

  if (collapseBtn && shell) {
    collapseBtn.addEventListener("click", () => {
      const collapsed = shell.classList?.toggle("is-collapsed");
      collapseBtn.setAttribute("aria-expanded", String(!collapsed));
      collapseBtn.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
    });
  }

  if (mobileMenuBtn && sidebar) {
    mobileMenuBtn.addEventListener("click", () => {
      const open = sidebar.classList?.toggle("is-open");
      if (backdrop) backdrop.hidden = !open;
      mobileMenuBtn.setAttribute("aria-expanded", String(Boolean(open)));
    });
  }

  if (backdrop) {
    backdrop.addEventListener("click", closeDrawer);
  }

  const setActiveNav = (targetId, titleText) => {
    for (const link of navItems) {
      const active = link.dataset.nav === targetId;
      link.classList?.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (titleText && topbarTitle) topbarTitle.textContent = titleText;
    if (titleText && topbarBreadcrumb) topbarBreadcrumb.textContent = "Authority Portal / " + titleText;
  };

  for (const link of navItems) {
    link.addEventListener("click", () => {
      setActiveNav(link.dataset.nav, link.dataset.title);
      closeDrawer();
    });
  }

  if (profileBtn && profileMenu) {
    profileBtn.addEventListener("click", event => {
      event.stopPropagation();
      const willOpen = profileMenu.hidden;
      profileMenu.hidden = !willOpen;
      profileBtn.setAttribute("aria-expanded", String(willOpen));
    });
    document.addEventListener?.("click", event => {
      if (!profileMenu.hidden && !profileMenu.contains?.(event.target) && event.target !== profileBtn) {
        profileMenu.hidden = true;
        profileBtn.setAttribute("aria-expanded", "false");
      }
    });
  }

  const handleLogout = () => {
    if (typeof window !== "undefined") {
      window.location.assign("login.html");
    }
  };
  byId("logout-btn")?.addEventListener("click", handleLogout);
  byId("menu-logout-btn")?.addEventListener("click", handleLogout);

  if (typeof window !== "undefined") {
    window.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        closeDrawer();
        if (profileMenu && !profileMenu.hidden) {
          profileMenu.hidden = true;
          profileBtn?.setAttribute("aria-expanded", "false");
        }
      }
    });
  }

  if (typeof IntersectionObserver !== "undefined" && navItems.length) {
    const sections = navItems
      .map(link => byId(link.dataset.nav))
      .filter(Boolean);
    if (sections.length) {
      const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const match = navItems.find(link => link.dataset.nav === entry.target.id);
            if (match) setActiveNav(match.dataset.nav, match.dataset.title);
          }
        }
      }, {rootMargin: "-25% 0px -65% 0px", threshold: 0});
      sections.forEach(section => observer.observe(section));
    }
  }
}

initShell();

async function openSample() {
  try {
    const response = await fetch("data/requests.csv");
    if (!response.ok) throw new Error("Could not open the sample CSV.");
    const text = await response.text();
    if (!loadVersion) showFile(text, "NYC Open Data · August request sample");
  } catch (error) {
    if (!loadVersion) byId("status").textContent = error.message;
  }
}

render();
openSample();
