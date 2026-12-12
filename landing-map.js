export const BOROUGH_META = {
  MANHATTAN: {
    label: "Manhattan",
    shortLabel: "MN",
    pathId: "#path-manhattan",
    center: {x: 265, y: 212},
  },
  BRONX: {
    label: "Bronx",
    shortLabel: "BX",
    pathId: "#path-bronx",
    center: {x: 400, y: 102},
  },
  QUEENS: {
    label: "Queens",
    shortLabel: "QN",
    pathId: "#path-queens",
    center: {x: 448, y: 260},
  },
  BROOKLYN: {
    label: "Brooklyn",
    shortLabel: "BK",
    pathId: "#path-brooklyn",
    center: {x: 322, y: 372},
  },
  "STATEN ISLAND": {
    label: "Staten Island",
    shortLabel: "SI",
    pathId: "#path-staten-island",
    center: {x: 126, y: 464},
  },
};

export const BOROUGH_ORDER = ["BRONX", "MANHATTAN", "QUEENS", "BROOKLYN", "STATEN ISLAND"];

const usNumbers = new Intl.NumberFormat("en-US");

export function pillarHeightPx(
  value,
  maxValue,
  {minHeight = 24, maxHeight = 148} = {},
) {
  const safeMin = Number.isFinite(minHeight) ? Math.max(0, minHeight) : 24;
  const safeMax = Number.isFinite(maxHeight) ? Math.max(safeMin, maxHeight) : 148;
  const numericValue = Number(value);
  const numericMax = Number(maxValue);

  if (!Number.isFinite(numericValue) || numericValue <= 0 || !Number.isFinite(numericMax) || numericMax <= 0) {
    return safeMin;
  }

  const ratio = Math.min(1, Math.sqrt(numericValue / numericMax));
  return Number((safeMin + ratio * (safeMax - safeMin)).toFixed(1));
}

export function buildBoroughPillars(boroughStats, metric = "unresolved", opts = {}) {
  if (!Array.isArray(boroughStats) || boroughStats.length === 0) {
    return [];
  }

  const byBorough = new Map();
  for (const entry of boroughStats) {
    if (!entry || typeof entry !== "object") continue;
    const key = String(entry.borough || "").trim().toUpperCase();
    if (!key || key === "UNSPECIFIED" || !BOROUGH_META[key]) continue;
    const total = Number.isFinite(Number(entry.total)) ? Math.max(0, Number(entry.total)) : 0;
    const unresolved = Number.isFinite(Number(entry.unresolved)) ? Math.max(0, Number(entry.unresolved)) : 0;
    const shareUnresolved = total > 0
      ? (Number.isFinite(Number(entry.shareUnresolved)) ? Number(entry.shareUnresolved) : unresolved / total)
      : 0;
    byBorough.set(key, {
      borough: key,
      total,
      unresolved,
      shareUnresolved,
    });
  }

  if (byBorough.size === 0) return [];

  const metricKey = metric === "total" ? "total" : "unresolved";
  const ordered = BOROUGH_ORDER.filter(name => byBorough.has(name)).map(name => byBorough.get(name));
  const maxValue = Math.max(0, ...ordered.map(entry => entry[metricKey]));

  return ordered.map(entry => {
    const meta = BOROUGH_META[entry.borough];
    const value = entry[metricKey];
    const pctText = (entry.shareUnresolved * 100).toFixed(1) + "%";
    return {
      borough: entry.borough,
      label: meta.label,
      shortLabel: meta.shortLabel,
      pathId: meta.pathId,
      total: entry.total,
      unresolved: entry.unresolved,
      shareUnresolved: entry.shareUnresolved,
      pctText,
      value,
      metric: metricKey,
      heightPx: pillarHeightPx(value, maxValue, opts),
      x: meta.center.x,
      y: meta.center.y,
      xPct: Number(((meta.center.x / 640) * 100).toFixed(2)),
      yPct: Number(((meta.center.y / 560) * 100).toFixed(2)),
    };
  });
}

export function formatPillarSummary(pillars, metric = "unresolved") {
  if (!Array.isArray(pillars) || pillars.length === 0) {
    return "3D stylized map of New York City boroughs.";
  }
  const modeText = metric === "total" ? "total requests" : "unresolved requests";
  const parts = pillars.map(
    p => `${p.label}: ${usNumbers.format(p.unresolved)} unresolved of ${usNumbers.format(p.total)} (${p.pctText})`,
  );
  return `Floating 3D satellite map of New York City showing ${modeText} by borough. ${parts.join("; ")}.`;
}
