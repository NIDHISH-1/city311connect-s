const hour = 3600000;
const usNumbers = new Intl.NumberFormat("en-US");
const utcDates = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const utcShortDay = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", timeZone: "UTC",
});
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function clock(year, month, day, hours, minutes, seconds) {
  const value = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
  if (value.getUTCFullYear() !== year || value.getUTCMonth() !== month - 1 ||
      value.getUTCDate() !== day || hours > 23 || minutes > 59 || seconds > 59) {
    return null;
  }
  return value.getTime();
}

function timestamp(text) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?Z?)?$/.exec(text);
  if (iso) return clock(...iso.slice(1).map(part => Number(part || 0)));

  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?)?$/i.exec(text);
  if (!parts) return null;
  const [, month, day, year, h, m, s, period] = parts;
  let hours = Number(h || 0);
  if (period) {
    if (hours < 1 || hours > 12) return null;
    hours = hours % 12 + (period.toUpperCase() === "PM" ? 12 : 0);
  }
  return clock(Number(year), Number(month), Number(day), hours, Number(m || 0), Number(s || 0));
}

export function asOf(rows) {
  let latest = null;
  for (const row of rows) {
    if (Number.isFinite(row.createdStamp) && (latest === null || row.createdStamp > latest)) {
      latest = row.createdStamp;
    }
    if (Number.isFinite(row.closedStamp) && (latest === null || row.closedStamp > latest)) {
      latest = row.closedStamp;
    }
  }
  return latest;
}

export function prepare(rows) {
  const prepared = rows.map(row => {
    const start = timestamp(row.created);
    const end = timestamp(row.closed);
    const closedStatus = row.status.trim().toLowerCase() === "closed";
    const hasClosedText = Boolean(row.closed.trim());
    const badTimes = start !== null && end !== null && end < start;
    const elapsed = start === null || end === null || badTimes ? null : (end - start) / hour;
    const unresolved = !closedStatus || end === null;
    const statusMismatch = (!closedStatus && hasClosedText) || (closedStatus && !hasClosedText);
    return {
      ...row,
      borough: row.borough.toUpperCase(),
      createdStamp: start,
      closedStamp: end,
      day: start === null ? "" : new Date(start).toISOString().slice(0, 10),
      elapsed,
      unresolved,
      ...(badTimes ? {badTimes: true} : {}),
      ...(statusMismatch ? {statusMismatch: true} : {}),
    };
  });
  const latest = asOf(prepared);
  return prepared.map(row => ({
    ...row,
    ageHours: row.unresolved && latest !== null && row.createdStamp !== null && latest >= row.createdStamp
      ? (latest - row.createdStamp) / hour
      : null,
  }));
}

export function distinct(rows, field) {
  return [...new Set(rows.map(row => row[field]).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
}

function countBy(rows, field) {
  const counts = new Map();
  for (const row of rows) {
    const value = row[field];
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()];
}

export function daily(rows) {
  return countBy(rows, "day").sort(([left], [right]) => left.localeCompare(right));
}

export function byBorough(rows) {
  return countBy(rows, "borough").sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return sorted[base] + rest * (next - sorted[base]);
}

export function elapsedStats(rows) {
  const times = rows.map(row => row.elapsed).filter(Number.isFinite).sort((a, b) => a - b);
  if (!times.length) return null;
  return {
    median: quantile(times, 0.5),
    p90: quantile(times, 0.9),
    n: times.length,
  };
}

const qualityPredicates = {
  blankClosed: row => !row.closed,
  unreadableCreated: row => row.createdStamp === null,
  unreadableClosed: row => Boolean((row.closed || "").trim()) && row.closedStamp === null,
  badTimes: row => Boolean(row.badTimes),
  noBorough: row => !row.borough || row.borough.toUpperCase() === "UNSPECIFIED",
  statusMismatch: row => Boolean(row.statusMismatch),
};

export function qualityMatches(row, issue) {
  const predicate = qualityPredicates[issue];
  return predicate ? predicate(row) : false;
}

export function qualityNotes(rows) {
  const days = daily(rows);
  const flatDays = days.length > 1 && days.every(([, count]) => count === days[0][1]);
  return {
    blankClosed: rows.filter(qualityPredicates.blankClosed).length,
    badTimes: rows.filter(qualityPredicates.badTimes).length,
    noBorough: rows.filter(qualityPredicates.noBorough).length,
    statusMismatch: rows.filter(qualityPredicates.statusMismatch).length,
    unreadableCreated: rows.filter(qualityPredicates.unreadableCreated).length,
    unreadableClosed: rows.filter(qualityPredicates.unreadableClosed).length,
    flatDays,
  };
}

export function reviewGroups(rows, groupBy = "agency") {
  const byProblem = groupBy === "agency-problem" || groupBy === "problem";
  const buckets = new Map();
  for (const row of rows) {
    const agency = (row.agency || "").trim();
    if (!agency) continue;
    const problem = (row.problem || "").trim();
    const key = byProblem ? agency + "\0" + problem : agency;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {agency, ...(byProblem ? {problem} : {}), total: 0, unresolved: 0, ages: []};
      buckets.set(key, bucket);
    }
    bucket.total++;
    if (row.unresolved) {
      bucket.unresolved++;
      if (Number.isFinite(row.ageHours)) bucket.ages.push(row.ageHours);
    }
  }

  const groups = [];
  let smallGroups = 0;
  for (const bucket of buckets.values()) {
    if (bucket.total < 20) {
      smallGroups++;
      continue;
    }
    bucket.ages.sort((a, b) => a - b);
    const oldestHours = bucket.ages.length ? bucket.ages[bucket.ages.length - 1] : null;
    const medianAgeHours = bucket.ages.length ? quantile(bucket.ages, 0.5) : null;
    groups.push({
      agency: bucket.agency,
      ...(byProblem ? {problem: bucket.problem} : {}),
      total: bucket.total,
      unresolved: bucket.unresolved,
      share: bucket.unresolved / bucket.total,
      oldestHours,
      medianAgeHours,
    });
  }

  groups.sort((a, b) =>
    b.share - a.share ||
    (b.oldestHours ?? -1) - (a.oldestHours ?? -1) ||
    b.unresolved - a.unresolved ||
    a.agency.localeCompare(b.agency) ||
    (a.problem || "").localeCompare(b.problem || ""),
  );
  return {groups, smallGroups};
}

export function boroughCompare(rows, {agency = null} = {}) {
  const selectedAgency = agency ? String(agency).trim().toUpperCase() : null;
  const filtered = selectedAgency
    ? rows.filter(row => (row.agency || "").trim().toUpperCase() === selectedAgency)
    : rows;

  const buckets = new Map();
  for (const row of filtered) {
    const borough = (row.borough || "").trim().toUpperCase() || "UNSPECIFIED";
    let bucket = buckets.get(borough);
    if (!bucket) {
      bucket = {borough, rows: [], unresolved: 0, nypd: 0};
      buckets.set(borough, bucket);
    }
    bucket.rows.push(row);
    if (row.unresolved) bucket.unresolved++;
    if ((row.agency || "").trim().toUpperCase() === "NYPD") bucket.nypd++;
  }

  const entries = [];
  for (const bucket of buckets.values()) {
    const total = bucket.rows.length;
    const stats = elapsedStats(bucket.rows);
    entries.push({
      borough: bucket.borough,
      total,
      unresolved: bucket.unresolved,
      shareUnresolved: bucket.unresolved / total,
      closedN: stats ? stats.n : 0,
      medianCloseHours: stats ? stats.median : null,
      p90CloseHours: stats ? stats.p90 : null,
      nypdShare: selectedAgency ? null : bucket.nypd / total,
      smallSample: total < 20,
    });
  }

  entries.sort((a, b) => {
    if (a.smallSample !== b.smallSample) return a.smallSample ? 1 : -1;
    if (!a.smallSample) {
      return b.shareUnresolved - a.shareUnresolved ||
        b.unresolved - a.unresolved ||
        b.total - a.total ||
        a.borough.localeCompare(b.borough);
    }
    return b.total - a.total || a.borough.localeCompare(b.borough);
  });
  return entries;
}

function formatTimeOfDay(stamp) {
  const date = new Date(stamp);
  const hours24 = date.getUTCHours();
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  return hours12 + ":" + minutes + " " + period;
}

export function sampleFacts(rows) {
  const byDay = new Map();
  for (const row of rows) {
    if (!row.day || !Number.isFinite(row.createdStamp)) continue;
    let entry = byDay.get(row.day);
    if (!entry) {
      entry = {day: row.day, count: 0, minStamp: row.createdStamp, maxStamp: row.createdStamp};
      byDay.set(row.day, entry);
    }
    entry.count++;
    if (row.createdStamp < entry.minStamp) entry.minStamp = row.createdStamp;
    if (row.createdStamp > entry.maxStamp) entry.maxStamp = row.createdStamp;
  }
  const days = [...byDay.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map(entry => {
      const startTime = formatTimeOfDay(entry.minStamp);
      const endTime = formatTimeOfDay(entry.maxStamp);
      return {
        day: entry.day,
        count: entry.count,
        startTime,
        endTime,
        window: startTime + "–" + endTime,
      };
    });
  return {
    dayCount: days.length,
    total: rows.length,
    days,
    asOf: asOf(rows),
    quality: qualityNotes(rows),
  };
}

export function focusRows(rows, filters = {}, focus = null) {
  const borough = filters?.borough || "";
  const problem = filters?.problem || "";
  return rows.filter(row => {
    if (borough && row.borough !== borough) return false;
    if (problem && row.problem !== problem) return false;
    if (focus) {
      if (focus.kind === "quality") {
        return qualityMatches(row, focus.issue);
      }
      if (focus.kind === "change") {
        if (row.day !== focus.day) return false;
        if (row.problem !== focus.problem) return false;
        if (!Number.isFinite(row.createdStamp)) return false;
        return timeOfDayMs(row.createdStamp) <= focus.windowEnd;
      }
      if (!row.unresolved) return false;
      if (row.agency !== focus.agency) return false;
      if (focus.problem !== null && focus.problem !== undefined && row.problem !== focus.problem) {
        return false;
      }
    }
    return true;
  });
}

function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  if (/[",\r\n]/.test(text)) text = '"' + text.replace(/"/g, '""') + '"';
  return text;
}

export function toCsv(rows, fileAsOf = null) {
  const header = [
    "Unique Key", "Created Date", "Closed Date", "Agency",
    "Problem", "Borough", "Status", "Age (days)",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    let age = "";
    if (row.unresolved) {
      let hours = row.ageHours;
      if (!Number.isFinite(hours) && Number.isFinite(fileAsOf) && Number.isFinite(row.createdStamp) &&
          fileAsOf >= row.createdStamp) {
        hours = (fileAsOf - row.createdStamp) / hour;
      }
      if (Number.isFinite(hours)) age = (hours / 24).toFixed(1);
    }
    const cells = [
      row.id ?? "",
      row.created ?? "",
      row.closed ?? "",
      row.agency ?? "",
      row.problem ?? "",
      row.borough ?? "",
      row.status ?? "",
      age,
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  return lines.join("\r\n");
}

export function handoffText(group, context = {}) {
  if (group?.kind === "change") {
    const dayDate = new Date(Date.parse(group.day + "T00:00:00Z"));
    const dayLabel = utcShortDay.format(dayDate) + " (" + weekdays[dayDate.getUTCDay()] + ")";
    const boroughClause = context?.borough ? " in " + context.borough : "";
    return group.problem + ": " + usNumbers.format(group.count) +
      (group.count === 1 ? " request" : " requests") + " on " + dayLabel + boroughClause +
      " vs an average of " + usNumbers.format(Math.round(group.baseline)) +
      " on other sampled days in the same " + group.windowLabel +
      " window. Worth checking; this sample cannot show why.";
  }
  const labelParts = [group.agency];
  if (group.problem) labelParts.push(group.problem);
  if (context?.borough) labelParts.push(context.borough);
  const share = Number.isFinite(group.share)
    ? group.share
    : group.total ? group.unresolved / group.total : 0;
  const pct = (share * 100).toFixed(1) + "%";
  const latest = Number.isFinite(context?.asOf) ? context.asOf : null;
  const asOfClause = latest !== null
    ? " as of " + utcDates.format(latest) + " (latest date in file)"
    : "";
  const dayCount = Number.isFinite(context?.dayCount)
    ? context.dayCount
    : Array.isArray(context?.rows) ? daily(context.rows).length : 0;
  return labelParts.join(" · ") + ": " +
    usNumbers.format(group.unresolved) + " of " + usNumbers.format(group.total) +
    " requests (" + pct + ") unresolved" + asOfClause +
    ". Based on the first requests of " + usNumbers.format(dayCount) +
    (dayCount === 1 ? " sampled day" : " sampled days") +
    "; not adjusted for population or full-day volume. Source: NYC Open Data 311.";
}

function timeOfDayMs(stamp) {
  const d = new Date(stamp);
  return stamp - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function dayWeekday(day) {
  const d = new Date(Date.parse(day + "T00:00:00Z"));
  return weekdays[d.getUTCDay()];
}

export function commonWindow(rows) {
  const maxByDay = new Map();
  for (const row of rows) {
    if (!row.day || !Number.isFinite(row.createdStamp)) continue;
    const tod = timeOfDayMs(row.createdStamp);
    const prev = maxByDay.get(row.day);
    if (prev === undefined || tod > prev) maxByDay.set(row.day, tod);
  }
  if (maxByDay.size < 2) return null;
  const endMs = Math.min(...maxByDay.values());
  const startLabel = formatTimeOfDay(0);
  const endLabel = formatTimeOfDay(endMs);
  return {
    startMs: 0,
    endMs,
    startLabel,
    endLabel,
    label: startLabel + "–" + endLabel,
  };
}

export function dayWindowCounts(rows, win = commonWindow(rows), filters = {}) {
  if (!win) return [];
  const borough = filters?.borough || "";
  const problem = filters?.problem || "";
  const counts = new Map();
  for (const row of rows) {
    if (!row.day || !Number.isFinite(row.createdStamp)) continue;
    if (!counts.has(row.day)) counts.set(row.day, 0);
    if (borough && row.borough !== borough) continue;
    if (problem && row.problem !== problem) continue;
    if (timeOfDayMs(row.createdStamp) <= win.endMs) {
      counts.set(row.day, counts.get(row.day) + 1);
    }
  }
  return [...counts.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map(day => ({day, weekday: dayWeekday(day), count: counts.get(day)}));
}

export function changeCandidates(rows, {
  minCount = 50,
  ratio = 2,
  top = 5,
  window = undefined,
  filters = {},
} = {}) {
  const win = window !== undefined ? window : commonWindow(rows);
  if (!win) return [];
  const boroughFilter = filters?.borough || "";
  const problemFilter = filters?.problem || "";
  const daySet = new Set();
  const byDayProblem = new Map();
  const problemTotals = new Map();

  for (const row of rows) {
    if (!row.day || !Number.isFinite(row.createdStamp)) continue;
    daySet.add(row.day);
    if (timeOfDayMs(row.createdStamp) > win.endMs) continue;
    if (boroughFilter && row.borough !== boroughFilter) continue;
    if (problemFilter && row.problem !== problemFilter) continue;
    const problem = (row.problem || "").trim();
    if (!problem) continue;
    const key = row.day + "\0" + problem;
    byDayProblem.set(key, (byDayProblem.get(key) || 0) + 1);
    problemTotals.set(problem, (problemTotals.get(problem) || 0) + 1);
  }

  const dayCount = daySet.size;
  if (dayCount < 3) return [];

  const candidates = [];
  for (const [key, count] of byDayProblem.entries()) {
    if (count < minCount) continue;
    const sep = key.indexOf("\0");
    const day = key.slice(0, sep);
    const problem = key.slice(sep + 1);
    const total = problemTotals.get(problem) || 0;
    const baseline = (total - count) / (dayCount - 1);
    if (count >= ratio * Math.max(baseline, 1)) {
      candidates.push({
        day,
        weekday: dayWeekday(day),
        problem,
        count,
        baseline,
        ratio: baseline > 0 ? count / baseline : null,
        lead: count < 100,
        windowEnd: win.endMs,
        windowLabel: win.label,
      });
    }
  }

  candidates.sort((a, b) =>
    (b.count - b.baseline) - (a.count - a.baseline) ||
    b.count - a.count ||
    a.day.localeCompare(b.day) ||
    a.problem.localeCompare(b.problem),
  );
  return candidates.slice(0, top);
}

export function shiftBriefing(rows, context = {}) {
  const borough = context?.borough || "";
  const problem = context?.problem || "";
  const scoped = focusRows(rows, {borough, problem}, null);
  const latest = Number.isFinite(context?.asOf) ? context.asOf : asOf(rows);
  if (!rows.length && latest === null) {
    return "Shift briefing — no dated requests loaded.";
  }

  const win = context?.window !== undefined ? context.window : commonWindow(rows);
  const scopeParts = [];
  if (borough) scopeParts.push(borough);
  if (problem) scopeParts.push(problem);
  const scopeLabel = scopeParts.length ? " (" + scopeParts.join(" · ") + ")" : "";
  const header = "Shift briefing" + scopeLabel +
    (latest !== null ? " — Latest date in file: " + utcDates.format(latest) : "");

  const rankedGroups = reviewGroups(scoped, "agency").groups;
  const desks = rankedGroups.filter(d => d.unresolved > 0).slice(0, 3);
  const deskLine = desks.length
    ? "Top desks to review (min 20 requests): " + desks.map(d =>
        d.agency + " " + usNumbers.format(d.unresolved) + " of " + usNumbers.format(d.total) +
        " (" + (d.share * 100).toFixed(1) + "%)",
      ).join("; ")
    : rankedGroups.length
      ? "Top desks to review (min 20 requests): none, no unresolved requests among desks with at least 20 requests in this view."
      : "Top desks to review (min 20 requests): none with at least 20 requests.";

  const sampledDays = daily(rows).map(([day]) => day);
  const topChange = changeCandidates(rows, {top: 1, window: win, filters: {borough, problem}})[0];
  const lines = [header, deskLine];
  if (topChange) {
    const dayDate = new Date(Date.parse(topChange.day + "T00:00:00Z"));
    const dayLabel = utcShortDay.format(dayDate) + " (" + topChange.weekday + ")";
    const otherWeekdays = sampledDays.filter(day => day !== topChange.day).map(dayWeekday);
    const otherClause = " One day vs " + otherWeekdays.length + " other sampled " +
      (otherWeekdays.length === 1 ? "day" : "days") +
      " (" + otherWeekdays.join(", ") + "); cause unknown.";
    const leadTag = topChange.lead ? " (lead, not a finding)" : "";
    lines.push(
      "Change worth checking: " + topChange.problem + " on " + dayLabel + " — " +
      usNumbers.format(topChange.count) + " vs " + usNumbers.format(Math.round(topChange.baseline)) +
      " avg on other days in " + topChange.windowLabel + "." + otherClause + leadTag,
    );
  }

  const dayCount = Number.isFinite(context?.dayCount) ? context.dayCount : sampledDays.length;
  const winLabel = context?.windowLabel ?? win?.label ?? null;
  const windowPart = winLabel ? ", " + winLabel + " window" : "";
  lines.push(
    "Limits: Based on " + usNumbers.format(dayCount) +
    (dayCount === 1 ? " sampled day" : " sampled days") + windowPart +
    "; early-morning sample only, not adjusted for population or full-day volume.",
  );
  return lines.join("\n");
}
