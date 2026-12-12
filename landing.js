import {readRequests} from "./csv.js";
import {asOf, boroughCompare, elapsedStats, prepare, reviewGroups} from "./counts.js";
import {buildBoroughPillars, formatPillarSummary} from "./landing-map.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const numbers = new Intl.NumberFormat("en-US");
const asOfFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const shortAsOfFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", timeZone: "UTC",
});
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = window.matchMedia("(pointer: fine)").matches;

// Stylized NYC borough marker positions (illustrative layout; sample extract has no lat/lng)
const MARKERS = [
  {id: "m1",  x: 295, y: 118, borough: "MANHATTAN",     agency: "NYPD",  category: "Noise - Residential",      status: "cyan",  statusText: "General request · Closed"},
  {id: "m2",  x: 274, y: 185, borough: "MANHATTAN",     agency: "TLC",   category: "For Hire Vehicle Complaint", status: "amber", statusText: "Attention needed · Unresolved"},
  {id: "m3",  x: 254, y: 245, borough: "MANHATTAN",     agency: "HPD",   category: "Heat/Hot Water",           status: "amber", statusText: "Attention needed · Unresolved"},
  {id: "m4",  x: 234, y: 304, borough: "MANHATTAN",     agency: "DOT",   category: "Traffic Signal Condition", status: "green", statusText: "Resolved · Closed"},

  {id: "m5",  x: 352, y: 84,  borough: "BRONX",         agency: "NYPD",  category: "Noise - Street/Sidewalk",  status: "green", statusText: "Resolved · Closed"},
  {id: "m6",  x: 418, y: 76,  borough: "BRONX",         agency: "DSNY",  category: "Collection / Sanitation",  status: "cyan",  statusText: "General request · Closed"},
  {id: "m7",  x: 436, y: 128, borough: "BRONX",         agency: "HPD",   category: "Plumbing / Leaks",         status: "amber", statusText: "Attention needed · Unresolved"},

  {id: "m8",  x: 358, y: 214, borough: "QUEENS",        agency: "DPR",   category: "Overgrown Tree/Branches",  status: "amber", statusText: "Attention needed · Unresolved"},
  {id: "m9",  x: 425, y: 206, borough: "QUEENS",        agency: "NYPD",  category: "Illegal Parking",          status: "cyan",  statusText: "General request · Closed"},
  {id: "m10", x: 498, y: 232, borough: "QUEENS",        agency: "DOB",   category: "Building/Use",             status: "amber", statusText: "Attention needed · Unresolved"},
  {id: "m11", x: 452, y: 296, borough: "QUEENS",        agency: "DEP",   category: "Water System",             status: "green", statusText: "Resolved · Closed"},
  {id: "m12", x: 526, y: 286, borough: "QUEENS",        agency: "DOT",   category: "Street Light Condition",   status: "cyan",  statusText: "General request · Closed"},

  {id: "m13", x: 282, y: 342, borough: "BROOKLYN",      agency: "NYPD",  category: "Blocked Driveway",         status: "cyan",  statusText: "General request · Closed"},
  {id: "m14", x: 338, y: 348, borough: "BROOKLYN",      agency: "DPR",   category: "Damaged Tree",             status: "amber", statusText: "Attention needed · Unresolved"},
  {id: "m15", x: 362, y: 404, borough: "BROOKLYN",      agency: "NYPD",  category: "Noise - Commercial",       status: "green", statusText: "Resolved · Closed"},
  {id: "m16", x: 296, y: 424, borough: "BROOKLYN",      agency: "DEP",   category: "Sewer",                    status: "cyan",  statusText: "General request · Closed"},

  {id: "m17", x: 114, y: 434, borough: "STATEN ISLAND", agency: "DPR",   category: "Overgrown Tree/Branches",  status: "amber", statusText: "Attention needed · Unresolved"},
  {id: "m18", x: 152, y: 456, borough: "STATEN ISLAND", agency: "DSNY",  category: "Missed Collection",        status: "green", statusText: "Resolved · Closed"},
  {id: "m19", x: 108, y: 492, borough: "STATEN ISLAND", agency: "NYPD",  category: "Illegal Parking",          status: "cyan",  statusText: "General request · Closed"},
];

const CONNECTIONS = [
  ["m4", "m13", 18],
  ["m2", "m8", -16],
  ["m1", "m5", -12],
  ["m8", "m10", -14],
  ["m13", "m14", 10],
  ["m14", "m11", -12],
  ["m16", "m18", 24],
  ["m3", "m4", -8],
  ["m5", "m7", 10],
  ["m10", "m12", 12],
];

const PULSE_SIGNALS = [
  "Signal check · TLC 76.9% unresolved in sample",
  "Signal check · DPR 33.8% unresolved in sample",
  "Signal check · Aug 30 early-morning noise spike (5.8x)",
  "Signal check · Queens & Brooklyn top sample volume",
];

let latestBoroughStats = null;
let heroVisible = true;
let map3dController = null;
const particleLoops = [];

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function isHeroAnimActive() {
  return !reducedMotion && heroVisible && !document.hidden;
}

function syncAnimationStates() {
  const running = isHeroAnimActive();
  const stage = document.getElementById("hero-stage");
  if (stage) stage.classList.toggle("is-paused", !running);
  for (const loop of particleLoops) {
    loop.sync(running);
  }
  if (map3dController) {
    map3dController.sync(running);
  }
}

function initNav() {
  const nav = document.getElementById("site-nav");
  if (!nav) return;
  const toggle = document.getElementById("nav-toggle");
  const links = document.getElementById("nav-links");

  const onScroll = () => {
    nav.classList.toggle("is-scrolled", window.scrollY > 24);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, {passive: true});

  if (toggle && links) {
    const closeMenu = () => {
      links.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
    };
    toggle.addEventListener("click", () => {
      const open = links.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    for (const anchor of links.querySelectorAll("a")) {
      anchor.addEventListener("click", closeMenu);
    }
    window.addEventListener("keydown", event => {
      if (event.key === "Escape") closeMenu();
    });
  }
}

function curvedPath(a, b, bend) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const cx = mx - (dy / len) * bend;
  const cy = my + (dx / len) * bend;
  return `M ${a.x} ${a.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`;
}

function buildSignalVisuals({connLayer, particleLayer, markerLayer, interactiveMarkers = true, onHover, onLeave}) {
  if (!connLayer || !particleLayer || !markerLayer) return;
  const markerMap = new Map(MARKERS.map(m => [m.id, m]));
  const pathEntries = [];

  CONNECTIONS.forEach(([fromId, toId, bend], idx) => {
    const from = markerMap.get(fromId);
    const to = markerMap.get(toId);
    if (!from || !to) return;
    const path = svgEl("path", {
      class: "conn-line",
      d: curvedPath(from, to, bend),
    });
    path.style.animationDelay = `${0.4 + idx * 0.14}s`;
    connLayer.appendChild(path);

    if (!reducedMotion) {
      const dot = svgEl("circle", {
        class: "conn-particle",
        r: idx % 2 === 0 ? "2.4" : "1.9",
        cx: from.x,
        cy: from.y,
        opacity: "0.9",
      });
      particleLayer.appendChild(dot);
      pathEntries.push({
        path,
        dot,
        speed: 0.18 + (idx % 4) * 0.055,
        offset: (idx * 0.23) % 1,
      });
    }
  });

  MARKERS.forEach((marker, idx) => {
    const attrs = {
      class: `marker-group marker-${marker.status}`,
    };
    if (interactiveMarkers) {
      attrs.tabindex = "0";
      attrs.role = "button";
      attrs["aria-label"] = `${marker.category} in ${marker.borough} (${marker.agency}), ${marker.statusText}`;
    }
    const group = svgEl("g", attrs);
    group.style.animationDelay = `${0.35 + idx * 0.07}s`;

    const hit = svgEl("circle", {class: "marker-hit", cx: marker.x, cy: marker.y, r: 15});
    const halo = svgEl("circle", {
      class: "marker-halo",
      cx: marker.x,
      cy: marker.y,
      r: marker.status === "amber" ? 9.5 : 8,
    });
    halo.style.animationDelay = `${(idx % 5) * 0.45}s`;

    group.appendChild(hit);
    group.appendChild(halo);

    if (marker.status === "amber" || idx % 3 === 0) {
      const ripple = svgEl("circle", {
        class: "marker-ripple",
        cx: marker.x,
        cy: marker.y,
        r: marker.status === "amber" ? 6 : 5,
      });
      ripple.style.animationDelay = `${(idx % 6) * 0.55}s`;
      group.appendChild(ripple);
    }

    const core = svgEl("circle", {
      class: "marker-core",
      cx: marker.x,
      cy: marker.y,
      r: marker.status === "amber" ? 5.2 : 4.2,
    });
    group.appendChild(core);

    if (interactiveMarkers && onHover && onLeave) {
      group.addEventListener("mouseenter", () => onHover(marker, group));
      group.addEventListener("focus", () => onHover(marker, group));
      group.addEventListener("mouseleave", onLeave);
      group.addEventListener("blur", onLeave);
      group.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onHover(marker, group);
        }
      });
    }

    markerLayer.appendChild(group);
  });

  if (!reducedMotion && pathEntries.length) {
    const lengths = pathEntries.map(entry => {
      try {
        return entry.path.getTotalLength();
      } catch {
        return 100;
      }
    });
    let rafId = null;
    let startTime = null;
    let pausedAt = 0;

    const tick = now => {
      if (!isHeroAnimActive()) {
        rafId = null;
        return;
      }
      if (startTime === null) startTime = now - pausedAt;
      const elapsedSec = (now - startTime) / 1000;
      pausedAt = now - startTime;
      for (let i = 0; i < pathEntries.length; i++) {
        const entry = pathEntries[i];
        const t = (entry.offset + elapsedSec * entry.speed) % 1;
        const pt = entry.path.getPointAtLength(t * lengths[i]);
        entry.dot.setAttribute("cx", pt.x.toFixed(1));
        entry.dot.setAttribute("cy", pt.y.toFixed(1));
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const sync = running => {
      if (running && rafId === null) {
        startTime = null;
        rafId = window.requestAnimationFrame(tick);
      } else if (!running && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
    particleLoops.push({sync});
    if (isHeroAnimActive()) {
      rafId = window.requestAnimationFrame(tick);
    }
  }
}

export function initCityMap() {
  const connLayer = document.getElementById("map-connections");
  const particleLayer = document.getElementById("map-particles");
  const markerLayer = document.getElementById("map-markers");
  const tooltip = document.getElementById("map-tooltip");
  const tipStatus = document.getElementById("tooltip-status");
  const tipTitle = document.getElementById("tooltip-title");
  const tipMeta = document.getElementById("tooltip-meta");
  const viewport = document.getElementById("map-viewport");
  const activityEl = document.getElementById("activity-pulse");
  const boroughShapes = new Map(
    [...document.querySelectorAll(".borough-shape")].map(el => [el.dataset.borough, el]),
  );

  let activeMarker = null;
  const showTooltip = (marker, group) => {
    if (!tooltip || !viewport) return;
    if (activeMarker) activeMarker.classList.remove("is-selected");
    activeMarker = group;
    group.classList.add("is-selected");

    for (const [name, shape] of boroughShapes.entries()) {
      shape.classList.toggle("is-active", name === marker.borough);
    }

    tipStatus.textContent = marker.statusText;
    tipStatus.className = "tooltip-status status-" + marker.status;
    tipTitle.textContent = marker.category;
    tipMeta.textContent = `${marker.borough} · ${marker.agency} (simulated position)`;

    const leftPct = Math.max(20, Math.min(80, (marker.x / 640) * 100));
    const topPct = Math.max(8, Math.min(88, (marker.y / 560) * 100));
    const flipBelow = marker.y < 145;
    tooltip.style.left = leftPct + "%";
    tooltip.style.top = topPct + "%";
    tooltip.style.transform = flipBelow
      ? "translate(-50%, 16px)"
      : "translate(-50%, calc(-100% - 14px))";
    tooltip.hidden = false;
  };

  const hideTooltip = () => {
    if (!tooltip) return;
    tooltip.hidden = true;
    if (activeMarker) {
      activeMarker.classList.remove("is-selected");
      activeMarker = null;
    }
    for (const shape of boroughShapes.values()) {
      shape.classList.remove("is-active");
    }
  };

  buildSignalVisuals({
    connLayer,
    particleLayer,
    markerLayer,
    interactiveMarkers: true,
    onHover: showTooltip,
    onLeave: hideTooltip,
  });

  if (viewport) {
    viewport.addEventListener("mouseleave", hideTooltip);
  }

  if (activityEl) {
    let signalIndex = 0;
    window.setInterval(() => {
      if (!isHeroAnimActive()) return;
      signalIndex = (signalIndex + 1) % PULSE_SIGNALS.length;
      activityEl.textContent = PULSE_SIGNALS[signalIndex];
    }, 4200);
  }
}

function init3DMap() {
  const frame = document.getElementById("map-frame");
  const wrap = document.getElementById("map3d-wrap");
  const scene = document.getElementById("map3d-scene");
  const pillarsLayer = document.getElementById("map3d-pillars");
  const tooltip = document.getElementById("map3d-tooltip");
  const tipStatus = document.getElementById("tooltip3d-status");
  const tipTitle = document.getElementById("tooltip3d-title");
  const tipMeta = document.getElementById("tooltip3d-meta");
  const tipSubmeta = document.getElementById("tooltip3d-submeta");
  const srTbody = document.getElementById("map-sr-tbody");
  const modeLabel = document.getElementById("map-mode-label");

  const btnUnresolved = document.getElementById("metric-unresolved");
  const btnTotal = document.getElementById("metric-total");
  const btnSatellite = document.getElementById("view-satellite");

  if (!frame || !wrap || !scene || !pillarsLayer) return null;

  const supports3D = typeof CSS !== "undefined" && CSS.supports?.("transform-style", "preserve-3d");
  if (!supports3D) {
    frame.classList.add("is-3d-fallback");
    return null;
  }

  buildSignalVisuals({
    connLayer: document.getElementById("map3d-connections"),
    particleLayer: document.getElementById("map3d-particles"),
    markerLayer: document.getElementById("map3d-markers"),
    interactiveMarkers: false,
  });

  const liftLayers = new Map(
    [...scene.querySelectorAll(".borough-lift")].map(el => [el.dataset.borough, el]),
  );
  const hitGroups = new Map(
    [...scene.querySelectorAll(".borough-hit")].map(el => [el.dataset.borough, el]),
  );

  let currentMetric = "unresolved";
  let currentPillars = [];
  let activeBorough = null;
  let openedBy = null;
  const pillarNodes = new Map();

  const renderSrTable = pillars => {
    if (!srTbody) return;
    while (srTbody.firstChild) srTbody.removeChild(srTbody.firstChild);
    for (const p of pillars) {
      const tr = document.createElement("tr");
      for (const value of [p.label, numbers.format(p.total), numbers.format(p.unresolved), p.pctText]) {
        const td = document.createElement("td");
        td.textContent = value;
        tr.appendChild(td);
      }
      srTbody.appendChild(tr);
    }
  };

  const clearSelection = () => {
    activeBorough = null;
    openedBy = null;
    for (const el of liftLayers.values()) el.classList.remove("is-active");
    for (const spot of pillarNodes.values()) spot.classList.remove("is-active");
    if (tooltip) tooltip.hidden = true;
  };

  const activateBorough = (borough, mode = openedBy) => {
    const entry = currentPillars.find(p => p.borough === borough);
    if (!entry) return;
    activeBorough = borough;
    openedBy = mode;

    for (const [key, el] of liftLayers.entries()) {
      el.classList.toggle("is-active", key === borough);
    }
    for (const [key, spot] of pillarNodes.entries()) {
      spot.classList.toggle("is-active", key === borough);
    }

    if (tooltip) {
      tipStatus.textContent = currentMetric === "total" ? "REQUEST VOLUME" : "UNRESOLVED SHARE";
      tipStatus.className = "tooltip-status " + (currentMetric === "total" ? "status-cyan" : "status-amber");
      tipTitle.textContent = entry.label;
      tipMeta.textContent = `${numbers.format(entry.total)} requests · ${numbers.format(entry.unresolved)} unresolved`;
      tipSubmeta.textContent = `${entry.pctText} unresolved (borough total)`;

      const leftPct = Math.max(28, Math.min(72, entry.xPct));
      const topPct = Math.max(20, Math.min(72, entry.yPct - 8));
      tooltip.style.left = leftPct + "%";
      tooltip.style.top = topPct + "%";
      tooltip.style.transform = "translate(-50%, -100%)";
      tooltip.hidden = false;
    }
  };

  let pointerDownInScene = false;
  wrap.addEventListener("pointerdown", () => {
    pointerDownInScene = true;
  });

  const handleTap = borough => {
    pointerDownInScene = false;
    if (activeBorough === borough && openedBy === "tap") {
      clearSelection();
    } else {
      activateBorough(borough, "tap");
    }
  };

  for (const [borough, hit] of hitGroups.entries()) {
    hit.addEventListener("mouseenter", () => {
      if (finePointer && openedBy !== "tap") activateBorough(borough, "hover");
    });
    hit.addEventListener("focus", () => {
      if (!pointerDownInScene) activateBorough(borough, "focus");
    });
    hit.addEventListener("mouseleave", () => {
      if (finePointer && openedBy === "hover") clearSelection();
    });
    hit.addEventListener("blur", () => {
      if (openedBy === "focus") clearSelection();
    });
    hit.addEventListener("click", event => {
      event.stopPropagation();
      handleTap(borough);
    });
    hit.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        handleTap(borough);
      } else if (event.key === "Escape") {
        clearSelection();
      }
    });
  }

  wrap.addEventListener("click", event => {
    pointerDownInScene = false;
    if (!event.target.closest(".borough-hit") && !event.target.closest(".pillar-body")) {
      clearSelection();
    }
  });

  const renderPillars = boroughStats => {
    if (boroughStats) latestBoroughStats = boroughStats;
    if (!latestBoroughStats) return;

    const pillars = buildBoroughPillars(latestBoroughStats, currentMetric, {
      minHeight: 24,
      maxHeight: 148,
    });
    if (!pillars.length) {
      frame.classList.add("is-3d-fallback");
      return;
    }
    frame.classList.remove("is-3d-fallback");
    wrap.dataset.metric = currentMetric;
    currentPillars = pillars;

    scene.setAttribute("aria-label", formatPillarSummary(pillars, currentMetric));
    renderSrTable(pillars);

    for (const p of pillars) {
      const hit = hitGroups.get(p.borough);
      if (hit) {
        hit.setAttribute(
          "aria-label",
          `${p.label}: ${numbers.format(p.total)} requests, ${numbers.format(p.unresolved)} unresolved, ${p.pctText} unresolved`,
        );
      }

      let spot = pillarNodes.get(p.borough);
      if (!spot) {
        spot = document.createElement("div");
        spot.className = "pillar-spot";
        spot.dataset.borough = p.borough;
        spot.style.left = `${p.xPct}%`;
        spot.style.top = `${p.yPct}%`;

        const billboard = document.createElement("div");
        billboard.className = "pillar-billboard";

        const body = document.createElement("div");
        body.className = "pillar-body";

        const ring = document.createElement("span");
        ring.className = "pillar-base-ring";

        const bar = document.createElement("span");
        bar.className = "pillar-bar";

        const cap = document.createElement("span");
        cap.className = "pillar-cap";

        const code = document.createElement("span");
        code.className = "pillar-cap-code";
        code.textContent = p.shortLabel;

        const valEl = document.createElement("span");
        valEl.className = "pillar-cap-val";

        cap.append(code, valEl);
        body.append(ring, bar, cap);
        billboard.appendChild(body);
        spot.appendChild(billboard);

        body.addEventListener("mouseenter", () => {
          if (finePointer && openedBy !== "tap") activateBorough(p.borough, "hover");
        });
        body.addEventListener("mouseleave", () => {
          if (finePointer && openedBy === "hover") clearSelection();
        });
        body.addEventListener("click", event => {
          event.stopPropagation();
          handleTap(p.borough);
        });

        pillarsLayer.appendChild(spot);
        pillarNodes.set(p.borough, spot);
      }

      const scale = Math.max(0.12, p.heightPx / 148).toFixed(3);
      const body = spot.querySelector(".pillar-body");
      const valEl = spot.querySelector(".pillar-cap-val");
      body.style.setProperty("--h-scale", scale);
      body.style.setProperty("--pillar-h", `${p.heightPx}px`);
      valEl.textContent = numbers.format(p.value);
    }

    if (activeBorough) activateBorough(activeBorough);
  };

  if (btnUnresolved && btnTotal) {
    const setMetric = metric => {
      currentMetric = metric;
      btnUnresolved.classList.toggle("is-active", metric === "unresolved");
      btnUnresolved.setAttribute("aria-pressed", String(metric === "unresolved"));
      btnTotal.classList.toggle("is-active", metric === "total");
      btnTotal.setAttribute("aria-pressed", String(metric === "total"));
      renderPillars();
    };
    btnUnresolved.addEventListener("click", () => setMetric("unresolved"));
    btnTotal.addEventListener("click", () => setMetric("total"));
  }

  if (btnSatellite) {
    btnSatellite.addEventListener("click", () => {
      const isSat = frame.classList.toggle("is-satellite");
      btnSatellite.classList.toggle("is-active", isSat);
      btnSatellite.setAttribute("aria-pressed", String(isSat));
      if (modeLabel) {
        modeLabel.textContent = isSat ? "NYC DIGITAL TWIN · 3D SATELLITE" : "NYC DIGITAL TWIN · 3D TACTICAL";
      }
    });
  }

  // Pointer tilt (+/- 8 deg via rAF, ease back on leave) or touch auto-drift
  let curTiltX = 0;
  let curTiltZ = 0;
  let targetTiltX = 0;
  let targetTiltZ = 0;
  let tiltRafId = null;

  const applyTilt = (tx, tz) => {
    scene.style.setProperty("--tilt-x", `${tx.toFixed(2)}deg`);
    scene.style.setProperty("--tilt-z", `${tz.toFixed(2)}deg`);
  };

  const stepPointerLerp = () => {
    if (reducedMotion || !isHeroAnimActive()) {
      tiltRafId = null;
      return;
    }
    curTiltX += (targetTiltX - curTiltX) * 0.16;
    curTiltZ += (targetTiltZ - curTiltZ) * 0.16;
    applyTilt(curTiltX, curTiltZ);

    if (Math.abs(targetTiltX - curTiltX) > 0.03 || Math.abs(targetTiltZ - curTiltZ) > 0.03) {
      tiltRafId = window.requestAnimationFrame(stepPointerLerp);
    } else {
      curTiltX = targetTiltX;
      curTiltZ = targetTiltZ;
      applyTilt(curTiltX, curTiltZ);
      tiltRafId = null;
    }
  };

  const stepTouchDrift = now => {
    if (reducedMotion || finePointer || !isHeroAnimActive()) {
      tiltRafId = null;
      return;
    }
    const sec = now / 1000;
    applyTilt(Math.sin(sec * 0.65) * 2.8, Math.cos(sec * 0.45) * 3.5);
    tiltRafId = window.requestAnimationFrame(stepTouchDrift);
  };

  if (!reducedMotion) {
    if (finePointer) {
      wrap.addEventListener("pointermove", event => {
        if (!isHeroAnimActive()) return;
        const rect = wrap.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
        const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
        targetTiltX = Math.max(-8, Math.min(8, -ny * 8));
        targetTiltZ = Math.max(-8, Math.min(8, nx * 8));
        if (tiltRafId === null) {
          tiltRafId = window.requestAnimationFrame(stepPointerLerp);
        }
      });

      wrap.addEventListener("pointerleave", () => {
        targetTiltX = 0;
        targetTiltZ = 0;
        if (!reducedMotion && isHeroAnimActive() && tiltRafId === null) {
          tiltRafId = window.requestAnimationFrame(stepPointerLerp);
        }
      });
    } else if (isHeroAnimActive()) {
      tiltRafId = window.requestAnimationFrame(stepTouchDrift);
    }
  }

  const sync = running => {
    if (reducedMotion) return;
    if (!finePointer) {
      if (running && tiltRafId === null) {
        tiltRafId = window.requestAnimationFrame(stepTouchDrift);
      } else if (!running && tiltRafId !== null) {
        window.cancelAnimationFrame(tiltRafId);
        tiltRafId = null;
      }
    } else if (!running && tiltRafId !== null) {
      window.cancelAnimationFrame(tiltRafId);
      tiltRafId = null;
    }
  };

  return {renderPillars, sync};
}

function initParallax() {
  if (reducedMotion || !finePointer) return;
  const stage = document.getElementById("hero-stage");
  const hero = document.getElementById("hero");
  if (!stage || !hero) return;

  let rafPending = false;
  let lastNx = 0;
  let lastNy = 0;

  hero.addEventListener("pointermove", event => {
    if (!isHeroAnimActive()) return;
    const rect = hero.getBoundingClientRect();
    lastNx = (event.clientX - rect.left) / rect.width - 0.5;
    lastNy = (event.clientY - rect.top) / rect.height - 0.5;
    if (!rafPending) {
      rafPending = true;
      window.requestAnimationFrame(() => {
        rafPending = false;
        stage.style.setProperty("--px", (lastNx * 14).toFixed(2) + "px");
        stage.style.setProperty("--py", (lastNy * 10).toFixed(2) + "px");
      });
    }
  });

  hero.addEventListener("pointerleave", () => {
    stage.style.setProperty("--px", "0px");
    stage.style.setProperty("--py", "0px");
  });
}

function initVisibilityPause() {
  const hero = document.getElementById("hero");
  if (hero && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        heroVisible = entry.isIntersecting;
      }
      syncAnimationStates();
    }, {threshold: 0.05});
    observer.observe(hero);
  }

  document.addEventListener("visibilitychange", syncAnimationStates);
  syncAnimationStates();
}

function initScrollReveals() {
  const els = [...document.querySelectorAll(".reveal-on-scroll")];
  if (!els.length) return;
  if (reducedMotion || !("IntersectionObserver" in window)) {
    els.forEach(el => el.classList.add("is-visible"));
    return;
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }
  }, {threshold: 0.04, rootMargin: "0px 0px 140px 0px"});
  els.forEach(el => observer.observe(el));
}

export async function hydrateSampleStats() {
  const frame = document.getElementById("map-frame");
  try {
    const res = await fetch("data/requests.csv");
    if (!res.ok) {
      if (frame && document.getElementById("map3d-wrap")) frame.classList.add("is-3d-fallback");
      return;
    }
    const text = await res.text();
    const rows = prepare(readRequests(text));
    if (!rows.length) {
      if (frame && document.getElementById("map3d-wrap")) frame.classList.add("is-3d-fallback");
      return;
    }

    const total = rows.length;
    const openCount = rows.filter(r => r.unresolved).length;
    const resolvedCount = total - openCount;
    const latest = asOf(rows);
    const stats = elapsedStats(rows);
    const review = reviewGroups(rows, "agency");
    const totalAgencies = review.groups.length + review.smallGroups;
    const topPriority = review.groups[0];

    const byTotal = [...review.groups].sort((a, b) => b.total - a.total);
    const first = byTotal[0];
    const second = byTotal[1];

    const set = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };

    set("stat-total", numbers.format(total));
    set("stat-open", numbers.format(openCount));
    set(
      "stat-open-note",
      `${((openCount / total) * 100).toFixed(1)}% unresolved` +
      (latest !== null ? ` · Sample as of ${shortAsOfFormatter.format(latest)}` : ""),
    );
    set("stat-resolved", numbers.format(resolvedCount));
    if (stats) {
      set(
        "stat-resolved-note",
        `${((resolvedCount / total) * 100).toFixed(1)}% closed · ${stats.median.toFixed(1)} h median`,
      );
    }
    set("stat-agencies", `${numbers.format(totalAgencies)} agencies`);
    if (first && second && topPriority) {
      set(
        "stat-agencies-note",
        `${first.agency} ${numbers.format(first.total)} · ${second.agency} ${numbers.format(second.total)} · Top priority ${topPriority.agency}`,
      );
    }
    if (latest !== null) {
      set("about-asof", asOfFormatter.format(latest));
    }

    if (map3dController) {
      map3dController.renderPillars(boroughCompare(rows));
    }
  } catch {
    if (frame && document.getElementById("map3d-wrap")) {
      frame.classList.add("is-3d-fallback");
    }
  }
}

if (document.getElementById("hero")) {
  initNav();
  map3dController = init3DMap();
  initCityMap();
  initParallax();
  initVisibilityPause();
  initScrollReveals();
  hydrateSampleStats();
}
