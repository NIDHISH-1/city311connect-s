/* City311 Connect — Cinematic Intro, Live Data Intelligence, AI Story, Scroll Workflow & Skyline Canvas */
(() => {
  "use strict";

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let isReducedMotion = reducedMotionQuery.matches;
  const numFmt = new Intl.NumberFormat("en-US");

  /* Verified NYC Open Data 311 sample extract baseline (immediately replaced/confirmed by live fetch of /data/requests.csv) */
  const AGENCY_LABELS = {
    NYPD: "New York Police Dept",
    HPD: "Housing Preservation",
    DSNY: "Dept of Sanitation",
    DOT: "Dept of Transportation",
    DEP: "Environmental Protection",
    DPR: "Parks & Recreation",
    DOB: "Dept of Buildings",
    DOHMH: "Health & Mental Hygiene",
    DHS: "Homeless Services",
    TLC: "Taxi & Limousine Comm."
  };

  let dataset = {
    total: 8000,
    unresolved: 296,
    resolved: 7704,
    agencyCount: 14,
    liveIntakeCount: null,
    boroughs: [
      {name: "Brooklyn", requests: 2485, unresolved: 101},
      {name: "Queens", requests: 2129, unresolved: 115},
      {name: "Bronx", requests: 1651, unresolved: 24},
      {name: "Manhattan", requests: 1460, unresolved: 40},
      {name: "Staten Island", requests: 271, unresolved: 16}
    ],
    agencies: [
      {code: "NYPD", total: 4550, unresolved: 0},
      {code: "HPD", total: 935, unresolved: 31},
      {code: "DSNY", total: 608, unresolved: 17},
      {code: "DOT", total: 535, unresolved: 29},
      {code: "DEP", total: 449, unresolved: 19},
      {code: "DPR", total: 278, unresolved: 94},
      {code: "DOB", total: 228, unresolved: 26},
      {code: "DOHMH", total: 171, unresolved: 9},
      {code: "DHS", total: 147, unresolved: 17},
      {code: "TLC", total: 65, unresolved: 50}
    ]
  };

  let agencySortMode = "volume";
  let countersAnimated = false;

  /* ========================================================================
     1. OPTIONAL CINEMATIC INTRO (4.8s sequence, once per session, skippable)
     ======================================================================== */
  const INTRO_KEY = "city311_intro_seen_v1";
  const introEl = document.getElementById("cinematic-intro");
  const skipIntroBtn = document.getElementById("intro-skip-btn");
  const replayIntroBtn = document.getElementById("replay-intro-btn");
  let introTimers = [];

  function clearIntroTimers() {
    for (const id of introTimers) clearTimeout(id);
    introTimers = [];
  }

  function finishIntro(markSeen = true) {
    clearIntroTimers();
    if (markSeen) {
      try { sessionStorage.setItem(INTRO_KEY, "1"); } catch (_) { /* ignore storage restrictions */ }
    }
    if (introEl) {
      introEl.classList.add("is-dismissed");
      introEl.setAttribute("aria-hidden", "true");
      setTimeout(() => {
        if (introEl.classList.contains("is-dismissed")) {
          introEl.hidden = true;
        }
      }, 780);
    }
    document.body.classList.remove("intro-locked");
    document.body.classList.add("hero-revealed");
    if (typeof forceTopNow === "function" && !userScrolledOrNavigated) {
      forceTopNow();
    }
  }

  function playIntroSequence(forceReplay = false) {
    if (!introEl) {
      document.body.classList.add("hero-revealed");
      return;
    }

    let alreadySeen = false;
    try { alreadySeen = sessionStorage.getItem(INTRO_KEY) === "1"; } catch (_) { alreadySeen = false; }

    if (!forceReplay && (alreadySeen || isReducedMotion)) {
      introEl.hidden = true;
      introEl.classList.add("is-dismissed");
      introEl.setAttribute("aria-hidden", "true");
      document.body.classList.remove("intro-locked");
      document.body.classList.add("hero-revealed");
      return;
    }

    clearIntroTimers();
    if (forceReplay) {
      window.scrollTo({top: 0, behavior: isReducedMotion ? "auto" : "smooth"});
    }

    document.body.classList.remove("hero-revealed");
    document.body.classList.add("intro-locked");
    introEl.hidden = false;
    introEl.removeAttribute("aria-hidden");
    introEl.classList.remove("is-dismissed", "phase-scan", "phase-reveal", "phase-lights", "phase-logo", "phase-title");

    /* Force reflow before starting staged classes */
    void introEl.offsetWidth;

    if (isReducedMotion) {
      finishIntro(true);
      return;
    }

    introTimers.push(setTimeout(() => introEl.classList.add("phase-scan"), 80));
    introTimers.push(setTimeout(() => introEl.classList.add("phase-reveal"), 920));
    introTimers.push(setTimeout(() => introEl.classList.add("phase-lights"), 1380));
    introTimers.push(setTimeout(() => introEl.classList.add("phase-logo"), 2050));
    introTimers.push(setTimeout(() => introEl.classList.add("phase-title"), 2850));
    introTimers.push(setTimeout(() => finishIntro(true), 4850));
  }

  if (skipIntroBtn) {
    skipIntroBtn.addEventListener("click", () => finishIntro(true));
  }
  if (replayIntroBtn) {
    replayIntroBtn.addEventListener("click", () => playIntroSequence(true));
  }
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && introEl && !introEl.hidden && !introEl.classList.contains("is-dismissed")) {
      finishIntro(true);
    }
  });

  /* ========================================================================
     2. TOPBAR SCROLL STATE, IN-PAGE LINKS & SCROLL-TRIGGERED REVEALS
     ======================================================================== */
  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
  }

  let userScrolledOrNavigated = false;
  let bootScrollGuardActive = true;

  function forceTopNow() {
    window.scrollTo(0, 0);
    if (document.documentElement) document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
  }

  function releaseBootScrollGuard() {
    userScrolledOrNavigated = true;
    bootScrollGuardActive = false;
  }

  /* Disengage immediately on any genuine user scroll gesture */
  window.addEventListener("wheel", releaseBootScrollGuard, {passive: true, once: true});
  window.addEventListener("touchstart", releaseBootScrollGuard, {passive: true, once: true});
  window.addEventListener("pointerdown", releaseBootScrollGuard, {passive: true, once: true});
  window.addEventListener("keydown", e => {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Space", " ", "End", "Home"].includes(e.key)) {
      releaseBootScrollGuard();
    }
  }, {passive: true});

  /* Snap to top if the browser attempts late scroll restoration or focus-scroll during initial load */
  function guardInitialScrollTop() {
    if (bootScrollGuardActive && !userScrolledOrNavigated && window.scrollY > 0) {
      forceTopNow();
    }
  }

  forceTopNow();
  requestAnimationFrame(guardInitialScrollTop);
  window.addEventListener("scroll", guardInitialScrollTop, {passive: true});
  window.addEventListener("load", () => {
    guardInitialScrollTop();
    requestAnimationFrame(guardInitialScrollTop);
    setTimeout(() => {
      guardInitialScrollTop();
      bootScrollGuardActive = false;
    }, 1500);
  });
  window.addEventListener("pageshow", () => {
    if (!userScrolledOrNavigated) {
      forceTopNow();
      requestAnimationFrame(guardInitialScrollTop);
    }
  });
  /* Reset to top before unload so browsers never persist a scrolled offset for the next reload */
  window.addEventListener("beforeunload", forceTopNow);

  const topbar = document.querySelector(".topbar");
  function syncTopbarScroll() {
    if (!topbar) return;
    topbar.classList.toggle("is-scrolled", window.scrollY > 36);
  }
  window.addEventListener("scroll", syncTopbarScroll, {passive: true});
  syncTopbarScroll();

  /* Smooth in-page navigation for all #anchor links without leaving sticky hashes that jump on reload */
  document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener("click", e => {
      const targetId = link.getAttribute("href");
      if (!targetId || targetId.length < 2) return;
      const targetEl = document.querySelector(targetId);
      if (!targetEl) return;
      e.preventDefault();
      releaseBootScrollGuard();
      if (targetId === "#hero-map") {
        window.scrollTo({top: 0, left: 0, behavior: isReducedMotion ? "auto" : "smooth"});
      } else {
        targetEl.scrollIntoView({behavior: isReducedMotion ? "auto" : "smooth", block: "start"});
      }
      if (window.location.hash) {
        history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    });
  });

  function initScrollReveals() {
    const items = Array.from(document.querySelectorAll(".reveal-item"));
    if (!items.length) return;
    if (isReducedMotion || !("IntersectionObserver" in window)) {
      items.forEach(el => el.classList.add("is-revealed"));
      return;
    }
    const obs = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            obs.unobserve(entry.target);
          }
        }
      },
      {threshold: 0.12, rootMargin: "0px 0px -40px 0px"}
    );
    items.forEach(el => obs.observe(el));
  }

  /* Subtle 3D Card Tilt on desktop pointer devices */
  function initTiltCards() {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    const cards = Array.from(document.querySelectorAll(".tilt-card"));
    for (const card of cards) {
      card.addEventListener("pointermove", e => {
        if (isReducedMotion) return;
        const rect = card.getBoundingClientRect();
        const px = (e.clientX - rect.left) / rect.width - 0.5;
        const py = (e.clientY - rect.top) / rect.height - 0.5;
        card.style.transform = `perspective(900px) rotateX(${(-py * 5).toFixed(2)}deg) rotateY(${(px * 5).toFixed(2)}deg) translateY(-2px)`;
      });
      card.addEventListener("pointerleave", () => {
        card.style.transform = "";
      });
    }
  }

  /* ========================================================================
     3. CITY INTELLIGENCE — LIVE CSV + /api/reports DATA & ANIMATED COUNTERS
     ======================================================================== */
  async function parseCsvRowsAsync(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    let sliceStart = performance.now();
    const len = text.length;
    for (let i = 0; i < len; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell);
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
        cell = "";
        if ((rows.length & 255) === 0 && performance.now() - sliceStart > 10) {
          await new Promise(resolve => setTimeout(resolve, 0));
          sliceStart = performance.now();
        }
      } else {
        cell += ch;
      }
    }
    if (cell.length || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  function normalizeBoroughName(raw) {
    const clean = String(raw || "").trim().toUpperCase();
    if (clean === "MANHATTAN") return "Manhattan";
    if (clean === "BROOKLYN") return "Brooklyn";
    if (clean === "QUEENS") return "Queens";
    if (clean === "BRONX") return "Bronx";
    if (clean === "STATEN ISLAND") return "Staten Island";
    return null;
  }

  function animateCounter(el, target, suffix = "") {
    if (!el) return;
    if (isReducedMotion) {
      el.textContent = numFmt.format(target) + suffix;
      return;
    }
    const duration = 1050;
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = numFmt.format(Math.round(target * eased)) + suffix;
      if (t < 1) requestAnimationFrame(tick);
      else el.textContent = numFmt.format(target) + suffix;
    }
    requestAnimationFrame(tick);
  }

  function renderCityIntelligence(animate = false) {
    const elTotal = document.getElementById("kpi-total");
    const elUnres = document.getElementById("kpi-unresolved");
    const elRes = document.getElementById("kpi-resolved");
    const elIntake = document.getElementById("kpi-live-intake");
    const elUnresShare = document.getElementById("kpi-unresolved-share");
    const elResShare = document.getElementById("kpi-resolved-share");
    const elIntakeSub = document.getElementById("kpi-intake-sub");

    const unresPct = dataset.total ? ((dataset.unresolved / dataset.total) * 100).toFixed(1) : "0.0";
    const resPct = dataset.total ? ((dataset.resolved / dataset.total) * 100).toFixed(1) : "0.0";

    if (animate) {
      animateCounter(elTotal, dataset.total);
      animateCounter(elUnres, dataset.unresolved);
      animateCounter(elRes, dataset.resolved);
      if (dataset.liveIntakeCount !== null) {
        animateCounter(elIntake, dataset.liveIntakeCount);
      }
    } else {
      if (elTotal) elTotal.textContent = numFmt.format(dataset.total);
      if (elUnres) elUnres.textContent = numFmt.format(dataset.unresolved);
      if (elRes) elRes.textContent = numFmt.format(dataset.resolved);
      if (elIntake) {
        elIntake.textContent = dataset.liveIntakeCount === null ? "—" : numFmt.format(dataset.liveIntakeCount);
      }
    }

    if (elUnresShare) elUnresShare.textContent = `${unresPct}% open in sample extract`;
    if (elResShare) elResShare.textContent = `${resPct}% closed resolution rate`;
    if (elIntakeSub) {
      elIntakeSub.textContent =
        dataset.liveIntakeCount === null
          ? "Connects to Resident Portal database"
          : `${dataset.liveIntakeCount === 1 ? "1 report" : `${numFmt.format(dataset.liveIntakeCount)} reports`} stored in live intake DB`;
    }

    renderAgencyBreakdown();
    renderBoroughIntelligence();
    renderAuthorityPreview();
  }

  function renderAgencyBreakdown() {
    const listEl = document.getElementById("agency-activity-list");
    if (!listEl) return;

    const sorted = [...dataset.agencies]
      .sort((a, b) => (agencySortMode === "unresolved" ? b.unresolved - a.unresolved : b.total - a.total))
      .slice(0, 7);

    const maxVal = Math.max(
      ...sorted.map(a => (agencySortMode === "unresolved" ? a.unresolved : a.total)),
      1
    );

    listEl.textContent = "";
    for (const ag of sorted) {
      const val = agencySortMode === "unresolved" ? ag.unresolved : ag.total;
      const pctWidth = Math.max(4, Math.round((val / maxVal) * 100));

      const row = document.createElement("div");
      row.className = "agency-row";

      const top = document.createElement("div");
      top.className = "agency-row-top";

      const left = document.createElement("div");
      const codeSpan = document.createElement("span");
      codeSpan.className = "agency-code";
      codeSpan.textContent = ag.code;
      const nameSpan = document.createElement("span");
      nameSpan.className = "agency-name";
      nameSpan.textContent = AGENCY_LABELS[ag.code] || ag.code;
      left.append(codeSpan, nameSpan);

      const metrics = document.createElement("div");
      metrics.className = "agency-metrics";
      const totalStrong = document.createElement("strong");
      totalStrong.textContent = numFmt.format(ag.total);
      const sep = document.createTextNode(" total · ");
      const openSpan = document.createElement("span");
      openSpan.className = "open-tag";
      openSpan.textContent = `${numFmt.format(ag.unresolved)} open`;
      metrics.append(totalStrong, sep, openSpan);

      top.append(left, metrics);

      const track = document.createElement("div");
      track.className = "agency-bar-track";
      const fill = document.createElement("div");
      fill.className = agencySortMode === "unresolved" ? "agency-bar-fill is-unresolved" : "agency-bar-fill";
      fill.style.width = `${pctWidth}%`;
      track.appendChild(fill);

      row.append(top, track);
      listEl.appendChild(row);
    }
  }

  function renderBoroughIntelligence() {
    const listEl = document.getElementById("borough-intel-list");
    if (!listEl) return;
    listEl.textContent = "";

    for (const b of dataset.boroughs) {
      const pct = b.requests ? ((b.unresolved / b.requests) * 100).toFixed(1) : "0.0";
      const item = document.createElement("div");
      item.className = "borough-intel-item";

      const meta = document.createElement("div");
      meta.className = "borough-intel-meta";

      const nameEl = document.createElement("div");
      nameEl.className = "borough-intel-name";
      nameEl.textContent = b.name;

      const statsEl = document.createElement("div");
      statsEl.className = "borough-intel-stats";
      statsEl.append(
        document.createTextNode(`${numFmt.format(b.requests)} requests · `),
        (() => {
          const s = document.createElement("span");
          s.textContent = `${numFmt.format(b.unresolved)} open (${pct}%)`;
          return s;
        })()
      );

      meta.append(nameEl, statsEl);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "borough-jump-btn";
      btn.textContent = "Inspect 3D";
      btn.addEventListener("click", () => {
        if (window.City311Map && typeof window.City311Map.focusBorough === "function") {
          window.City311Map.focusBorough(b.name);
        }
      });

      item.append(meta, btn);
      listEl.appendChild(item);
    }
  }

  /* Populate Authority Portal Preview with the exact same live-loaded dataset */
  function renderAuthorityPreview() {
    const pTotal = document.getElementById("preview-kpi-total");
    const pUnres = document.getElementById("preview-kpi-unresolved");
    const pRate = document.getElementById("preview-kpi-rate");
    const pAgencies = document.getElementById("preview-kpi-agencies");
    const backlogEl = document.getElementById("preview-agency-backlog");
    const boroughsEl = document.getElementById("preview-borough-bars");

    const resPct = dataset.total ? ((dataset.resolved / dataset.total) * 100).toFixed(1) : "0.0";
    if (pTotal) pTotal.textContent = numFmt.format(dataset.total);
    if (pUnres) pUnres.textContent = numFmt.format(dataset.unresolved);
    if (pRate) pRate.textContent = `${resPct}%`;
    if (pAgencies) pAgencies.textContent = String(dataset.agencyCount);

    if (backlogEl) {
      const topUnres = [...dataset.agencies]
        .filter(a => a.unresolved > 0)
        .sort((a, b) => b.unresolved - a.unresolved)
        .slice(0, 5);
      const maxU = Math.max(...topUnres.map(a => a.unresolved), 1);
      backlogEl.textContent = "";
      for (const a of topUnres) {
        const row = document.createElement("div");
        row.className = "portal-mini-row";
        const name = document.createElement("span");
        name.className = "p-name";
        name.textContent = a.code;
        const track = document.createElement("div");
        track.className = "p-track";
        const fill = document.createElement("div");
        fill.className = "p-fill is-red";
        fill.style.width = `${Math.max(8, Math.round((a.unresolved / maxU) * 100))}%`;
        track.appendChild(fill);
        const val = document.createElement("span");
        val.className = "p-val";
        val.textContent = `${numFmt.format(a.unresolved)} open`;
        row.append(name, track, val);
        backlogEl.appendChild(row);
      }
    }

    if (boroughsEl) {
      const maxB = Math.max(...dataset.boroughs.map(b => b.requests), 1);
      boroughsEl.textContent = "";
      for (const b of dataset.boroughs) {
        const row = document.createElement("div");
        row.className = "portal-mini-row";
        const name = document.createElement("span");
        name.className = "p-name";
        name.textContent = b.name === "Staten Island" ? "Staten I." : b.name;
        const track = document.createElement("div");
        track.className = "p-track";
        const fill = document.createElement("div");
        fill.className = "p-fill";
        fill.style.width = `${Math.max(10, Math.round((b.requests / maxB) * 100))}%`;
        track.appendChild(fill);
        const val = document.createElement("span");
        val.className = "p-val";
        val.textContent = numFmt.format(b.requests);
        row.append(name, track, val);
        boroughsEl.appendChild(row);
      }
    }
  }

  async function loadLiveCityData() {
    /* 1. Fetch actual /data/requests.csv and verify exact counts */
    try {
      const res = await fetch("/data/requests.csv", {cache: "no-cache"});
      if (res.ok) {
        const text = await res.text();
        const rows = await parseCsvRowsAsync(text);
        if (rows.length > 1) {
          const header = rows[0].map(h => h.trim().toLowerCase());
          const idxAgency = header.indexOf("agency");
          const idxStatus = header.indexOf("status");
          const idxBorough = header.indexOf("borough");

          let total = 0;
          let resolved = 0;
          let unresolved = 0;
          const agencyMap = new Map();
          const boroughMap = new Map([
            ["Brooklyn", {name: "Brooklyn", requests: 0, unresolved: 0}],
            ["Queens", {name: "Queens", requests: 0, unresolved: 0}],
            ["Bronx", {name: "Bronx", requests: 0, unresolved: 0}],
            ["Manhattan", {name: "Manhattan", requests: 0, unresolved: 0}],
            ["Staten Island", {name: "Staten Island", requests: 0, unresolved: 0}]
          ]);

          for (let i = 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.length < 3) continue;
            total++;
            const status = String(r[idxStatus] || "").trim().toLowerCase();
            const isClosed = status === "closed";
            if (isClosed) resolved++;
            else unresolved++;

            const ag = String(r[idxAgency] || "").trim() || "OTHER";
            if (!agencyMap.has(ag)) agencyMap.set(ag, {code: ag, total: 0, unresolved: 0});
            const agEntry = agencyMap.get(ag);
            agEntry.total++;
            if (!isClosed) agEntry.unresolved++;

            const bName = normalizeBoroughName(r[idxBorough]);
            if (bName && boroughMap.has(bName)) {
              const bEntry = boroughMap.get(bName);
              bEntry.requests++;
              if (!isClosed) bEntry.unresolved++;
            }
          }

          if (total > 0) {
            dataset.total = total;
            dataset.resolved = resolved;
            dataset.unresolved = unresolved;
            dataset.agencyCount = agencyMap.size;
            dataset.agencies = Array.from(agencyMap.values());
            dataset.boroughs = Array.from(boroughMap.values()).sort((a, b) => b.requests - a.requests);

            if (window.City311Map && typeof window.City311Map.updateBoroughTotals === "function") {
              const mapUpdate = {};
              for (const b of dataset.boroughs) mapUpdate[b.name] = b;
              window.City311Map.updateBoroughTotals(mapUpdate);
            }
          }
        }
      }
    } catch (_) {
      /* keep verified bundled baseline */
    }

    /* 2. Fetch live Resident Intake submissions from SQLite backend */
    try {
      const res = await fetch("/api/reports", {cache: "no-cache"});
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.reports)) {
          dataset.liveIntakeCount = json.reports.length;
        }
      }
    } catch (_) {
      /* backend offline or static preview */
    }

    renderCityIntelligence(false);
  }

  const sortVolumeBtn = document.getElementById("agency-sort-volume");
  const sortUnresBtn = document.getElementById("agency-sort-unresolved");
  if (sortVolumeBtn && sortUnresBtn) {
    sortVolumeBtn.addEventListener("click", () => {
      agencySortMode = "volume";
      sortVolumeBtn.setAttribute("aria-pressed", "true");
      sortUnresBtn.setAttribute("aria-pressed", "false");
      renderAgencyBreakdown();
    });
    sortUnresBtn.addEventListener("click", () => {
      agencySortMode = "unresolved";
      sortVolumeBtn.setAttribute("aria-pressed", "false");
      sortUnresBtn.setAttribute("aria-pressed", "true");
      renderAgencyBreakdown();
    });
  }

  /* Trigger counter animation once City Intelligence scrolls into view */
  const intelSection = document.getElementById("city-intelligence");
  if (intelSection && "IntersectionObserver" in window) {
    const kpiObs = new IntersectionObserver(
      entries => {
        if (entries[0] && entries[0].isIntersecting && !countersAnimated) {
          countersAnimated = true;
          renderCityIntelligence(true);
          kpiObs.disconnect();
        }
      },
      {threshold: 0.2}
    );
    kpiObs.observe(intelSection);
  }

  /* ========================================================================
     4. AI INTELLIGENCE STORY — INTERACTIVE SIMULATED TRIAGE PIPELINE
     ======================================================================== */
  const AI_STAGES = [
    {
      step: "STAGE 01 · SIMULATED INTAKE",
      heading: "Resident submits a street-level report",
      copy: "A resident captures a photo and drops a location pin through the Resident Portal. Plain-language details and device coordinates arrive immediately without forcing citizens to guess municipal agency codes.",
      meta1Label: "Source Channel",
      meta1Val: "Resident Portal Web",
      meta2Label: "Captured Coordinates",
      meta2Val: "40.6894° N, 73.9818° W",
      artifactHeader: "INCOMING REPORT · SIM-311-9482",
      artifactRows: [
        {k: "Location", v: "Flatbush Ave & Fulton St, Brooklyn", tone: ""},
        {k: "Citizen Note", v: "“Streetlight pole leaning with exposed wiring”", tone: ""},
        {k: "Attachment", v: "night_street_pole.jpg (verified)", tone: "is-cyan"},
        {k: "Intake Status", v: "Queued for triage analysis", tone: "is-teal"}
      ]
    },
    {
      step: "STAGE 02 · SIMULATED EVIDENCE ANALYSIS",
      heading: "Visual & geospatial context extracted",
      copy: "The analysis layer inspects the submitted photo and street geometry, identifies electrical and pedestrian-corridor risk cues, and checks nearby open reports to prevent duplicate dispatches.",
      meta1Label: "Duplicate Cluster Check",
      meta1Val: "1 nearby open signal (42m)",
      meta2Label: "Hazard Signals",
      meta2Val: "Exposed conduit · High foot traffic",
      artifactHeader: "EVIDENCE SIGNALS · AUTOMATED SCAN",
      artifactRows: [
        {k: "Detected Asset", v: "Municipal Streetlight Luminaire", tone: "is-cyan"},
        {k: "Risk Indicator", v: "Exposed wiring near crosswalk", tone: "is-red"},
        {k: "Borough Corridor", v: "Downtown Brooklyn Transit Hub", tone: ""},
        {k: "Duplicate Match", v: "Linked to nearby lighting ticket", tone: "is-teal"}
      ]
    },
    {
      step: "STAGE 03 · SIMULATED AI SUMMARY",
      heading: "Structured dispatcher brief synthesized",
      copy: "Unstructured citizen prose and photo cues are distilled into a concise, standardized operational summary so municipal reviewers can assess severity in under ten seconds.",
      meta1Label: "Suggested Priority",
      meta1Val: "High · Public Safety",
      meta2Label: "Advisory Notice",
      meta2Val: "Requires human verification",
      artifactHeader: "ASSISTIVE BRIEF · DRAFT ONLY",
      artifactRows: [
        {k: "Category", v: "Street Light Condition — Damaged Pole", tone: "is-cyan"},
        {k: "Severity Tier", v: "Priority 1 — Public Safety Hazard", tone: "is-red"},
        {k: "Summary", v: "Leaning pole with exposed wires at busy intersection.", tone: ""},
        {k: "Confidence Basis", v: "Photo + transit corridor proximity", tone: "is-teal"}
      ]
    },
    {
      step: "STAGE 04 · SIMULATED DEPARTMENT ROUTING",
      heading: "Agency recommendation & SLA target",
      copy: "Based on asset type and historical NYC 311 agency responsibilities, City311 Connect recommends the primary responding department and flags any secondary public-safety coordination.",
      meta1Label: "Primary Recommendation",
      meta1Val: "DOT · Street Lighting",
      meta2Label: "Secondary Notice",
      meta2Val: "NYPD · Scene Perimeter",
      artifactHeader: "ROUTING SUGGESTION · PENDING APPROVAL",
      artifactRows: [
        {k: "Primary Agency", v: "DOT — Dept of Transportation", tone: "is-cyan"},
        {k: "Secondary Alert", v: "NYPD — Local Precinct Safety Check", tone: ""},
        {k: "Target Window", v: "Immediate safety response (< 2 hrs)", tone: "is-red"},
        {k: "Override Control", v: "Editable by Authority Operator", tone: "is-teal"}
      ]
    },
    {
      step: "STAGE 05 · HUMAN AUTHORITY REVIEW",
      heading: "Human operator verifies & dispatches",
      copy: "Nothing dispatches blindly. An authorized municipal reviewer inspects the evidence, confirms or edits the AI suggestion inside the Authority Portal, and logs the verified dispatch with a complete audit trail.",
      meta1Label: "Decision Authority",
      meta1Val: "Human Operator Confirmed",
      meta2Label: "Resident Update",
      meta2Val: "Status synced to Resident Portal",
      artifactHeader: "AUTHORITY CONFIRMATION · AUDIT LOGGED",
      artifactRows: [
        {k: "Reviewed By", v: "Operations Desk · Brooklyn Shift", tone: ""},
        {k: "Assigned Unit", v: "DOT Electrical Crew #14", tone: "is-cyan"},
        {k: "Workflow Status", v: "Confirmed & Dispatched", tone: "is-teal"},
        {k: "Transparency", v: "Tracking code updated for citizen", tone: "is-teal"}
      ]
    }
  ];

  let aiActiveIndex = 0;
  let aiPlaying = !isReducedMotion;
  let aiTimer = 0;
  let aiInView = false;

  const aiNodeBtns = Array.from(document.querySelectorAll(".ai-node-btn"));
  const aiLineActive = document.getElementById("ai-connector-active");
  const aiPlayToggle = document.getElementById("ai-play-toggle");
  const aiNextBtn = document.getElementById("ai-next-btn");
  const aiSection = document.getElementById("ai-story");

  function renderAiStage(index) {
    aiActiveIndex = ((index % AI_STAGES.length) + AI_STAGES.length) % AI_STAGES.length;
    const stage = AI_STAGES[aiActiveIndex];

    aiNodeBtns.forEach((btn, idx) => {
      btn.classList.toggle("is-active", idx === aiActiveIndex);
      btn.classList.toggle("is-passed", idx < aiActiveIndex);
      btn.setAttribute("aria-selected", String(idx === aiActiveIndex));
    });

    if (aiLineActive) {
      const progress = aiActiveIndex / (AI_STAGES.length - 1);
      const totalLen = 1000;
      aiLineActive.style.strokeDasharray = String(totalLen);
      aiLineActive.style.strokeDashoffset = String(Math.round(totalLen * (1 - progress)));
    }

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    setTxt("ai-stage-eyebrow", stage.step);
    setTxt("ai-stage-heading", stage.heading);
    setTxt("ai-stage-copy", stage.copy);
    setTxt("ai-meta-1-label", stage.meta1Label);
    setTxt("ai-meta-1-val", stage.meta1Val);
    setTxt("ai-meta-2-label", stage.meta2Label);
    setTxt("ai-meta-2-val", stage.meta2Val);
    setTxt("ai-artifact-head-text", stage.artifactHeader);

    const bodyEl = document.getElementById("ai-artifact-body");
    if (bodyEl) {
      bodyEl.textContent = "";
      for (const item of stage.artifactRows) {
        const row = document.createElement("div");
        row.className = "ai-kv-row";
        const k = document.createElement("span");
        k.className = "ai-kv-key";
        k.textContent = item.k;
        const v = document.createElement("span");
        v.className = "ai-kv-val" + (item.tone ? " " + item.tone : "");
        v.textContent = item.v;
        row.append(k, v);
        bodyEl.appendChild(row);
      }
    }
  }

  function syncAiTimer() {
    clearInterval(aiTimer);
    aiTimer = 0;
    if (aiPlayToggle) {
      aiPlayToggle.textContent = aiPlaying ? "Pause Walkthrough" : "Auto-Play";
      aiPlayToggle.setAttribute("aria-pressed", String(aiPlaying));
    }
    if (aiPlaying && aiInView && !isReducedMotion && !document.hidden) {
      aiTimer = setInterval(() => renderAiStage(aiActiveIndex + 1), 3600);
    }
  }

  aiNodeBtns.forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      aiPlaying = false;
      renderAiStage(idx);
      syncAiTimer();
    });
  });

  if (aiPlayToggle) {
    aiPlayToggle.addEventListener("click", () => {
      aiPlaying = !aiPlaying;
      syncAiTimer();
    });
  }
  if (aiNextBtn) {
    aiNextBtn.addEventListener("click", () => {
      aiPlaying = false;
      renderAiStage(aiActiveIndex + 1);
      syncAiTimer();
    });
  }

  if (aiSection && "IntersectionObserver" in window) {
    const aiObs = new IntersectionObserver(
      entries => {
        aiInView = Boolean(entries[0] && entries[0].isIntersecting);
        syncAiTimer();
      },
      {threshold: 0.22}
    );
    aiObs.observe(aiSection);
  }

  renderAiStage(0);

  /* ========================================================================
     5. HOW IT WORKS — SCROLL-DRIVEN 5-STAGE WORKFLOW
     ======================================================================== */
  const WF_META = [
    {code: "STEP 01 / 05", title: "Citizen Report Captured", tag: "PORTAL INTAKE"},
    {code: "STEP 02 / 05", title: "Precise Geospatial Lock", tag: "BOROUGH GRID"},
    {code: "STEP 03 / 05", title: "Assistive Triage Analysis", tag: "SIGNAL SCORING"},
    {code: "STEP 04 / 05", title: "Authority Dispatch Routing", tag: "AGENCY COMMAND"},
    {code: "STEP 05 / 05", title: "Verified Resolution Loop", tag: "CLOSED & AUDITED"}
  ];

  const wfSteps = Array.from(document.querySelectorAll(".workflow-step"));
  const wfLayers = Array.from(document.querySelectorAll(".wf-layer"));

  function activateWorkflowStep(index) {
    const meta = WF_META[index] || WF_META[0];
    wfSteps.forEach((step, idx) => step.classList.toggle("is-active", idx === index));
    wfLayers.forEach((layer, idx) => layer.classList.toggle("is-active", idx === index));

    const codeEl = document.getElementById("wf-stage-code");
    const titleEl = document.getElementById("wf-stage-title");
    const tagEl = document.getElementById("wf-stage-tag");
    if (codeEl) codeEl.textContent = meta.code;
    if (titleEl) titleEl.textContent = meta.title;
    if (tagEl) tagEl.textContent = meta.tag;
  }

  wfSteps.forEach((step, idx) => {
    step.addEventListener("click", () => activateWorkflowStep(idx));
  });

  if (wfSteps.length && "IntersectionObserver" in window) {
    const wfObs = new IntersectionObserver(
      entries => {
        let best = null;
        for (const entry of entries) {
          if (entry.isIntersecting && (!best || entry.intersectionRatio > best.intersectionRatio)) {
            best = entry;
          }
        }
        if (best) {
          const idx = wfSteps.indexOf(best.target);
          if (idx >= 0) activateWorkflowStep(idx);
        }
      },
      {threshold: [0.35, 0.65], rootMargin: "-20% 0px -30% 0px"}
    );
    wfSteps.forEach(step => wfObs.observe(step));
  }
  activateWorkflowStep(0);

  /* ========================================================================
     6. FINAL CITY REVEAL — ARCHITECTURAL NYC SKYLINE HORIZON CANVAS
     ======================================================================== */
  const skylineSection = document.getElementById("final-reveal");
  const skylineCanvas = document.getElementById("skyline-canvas");
  let skylineRaf = 0;
  let skylineInView = false;

  if (skylineSection && skylineCanvas) {
    const ctx = skylineCanvas.getContext("2d");
    const towers = [
      {x: 0.04, w: 0.028, h: 0.22}, {x: 0.075, w: 0.032, h: 0.31}, {x: 0.115, w: 0.025, h: 0.19},
      {x: 0.15, w: 0.036, h: 0.38}, {x: 0.195, w: 0.03, h: 0.27}, {x: 0.235, w: 0.042, h: 0.48, spire: true},
      {x: 0.285, w: 0.03, h: 0.32}, {x: 0.325, w: 0.026, h: 0.24}, {x: 0.36, w: 0.038, h: 0.41},
      {x: 0.408, w: 0.034, h: 0.56, crown: true}, {x: 0.452, w: 0.028, h: 0.34}, {x: 0.49, w: 0.038, h: 0.44},
      {x: 0.538, w: 0.03, h: 0.29}, {x: 0.578, w: 0.044, h: 0.62, spire: true}, {x: 0.632, w: 0.034, h: 0.37},
      {x: 0.676, w: 0.028, h: 0.26}, {x: 0.715, w: 0.04, h: 0.45, crown: true}, {x: 0.764, w: 0.032, h: 0.33},
      {x: 0.806, w: 0.036, h: 0.28}, {x: 0.85, w: 0.028, h: 0.22}, {x: 0.89, w: 0.034, h: 0.31},
      {x: 0.935, w: 0.03, h: 0.18}
    ];
    const sparks = Array.from({length: 28}, (_, i) => ({
      x: Math.random(),
      y: 0.4 + Math.random() * 0.55,
      speed: 0.0005 + Math.random() * 0.0009,
      r: 0.9 + Math.random() * 1.4,
      teal: i % 2 === 0
    }));

    function resizeSkyline() {
      const rect = skylineSection.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      skylineCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
      skylineCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawSkyline(now) {
      if (!ctx) return;
      const w = skylineSection.clientWidth;
      const h = skylineSection.clientHeight;
      const horizonY = h * 0.82;
      ctx.clearRect(0, 0, w, h);

      /* Subtle horizon atmospheric glow */
      const glow = ctx.createRadialGradient(w * 0.5, horizonY, 10, w * 0.5, horizonY, w * 0.55);
      glow.addColorStop(0, "rgba(34, 211, 238, 0.22)");
      glow.addColorStop(0.45, "rgba(15, 53, 84, 0.18)");
      glow.addColorStop(1, "rgba(4, 8, 18, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      /* Horizon baseline */
      ctx.strokeStyle = "rgba(34, 211, 238, 0.34)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(w, horizonY);
      ctx.stroke();

      /* Architectural wireframe towers */
      const pulse = Math.sin(now * 0.0014) * 0.5 + 0.5;
      for (let i = 0; i < towers.length; i++) {
        const t = towers[i];
        const bx = t.x * w;
        const bw = Math.max(10, t.w * w);
        const bh = t.h * h * 0.65;
        const by = horizonY - bh;

        const grad = ctx.createLinearGradient(0, by, 0, horizonY);
        grad.addColorStop(0, "rgba(22, 62, 98, 0.62)");
        grad.addColorStop(1, "rgba(6, 15, 32, 0.92)");
        ctx.fillStyle = grad;
        ctx.fillRect(bx, by, bw, bh);

        ctx.strokeStyle = i % 3 === 0 ? "rgba(34, 211, 238, 0.32)" : "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh);

        if (t.crown || t.spire) {
          ctx.fillStyle = `rgba(34, 211, 238, ${(0.38 + pulse * 0.25).toFixed(2)})`;
          ctx.fillRect(bx, by, bw, 2.5);
        }
        if (t.spire) {
          ctx.strokeStyle = "rgba(103, 232, 249, 0.55)";
          ctx.beginPath();
          ctx.moveTo(bx + bw * 0.5, by);
          ctx.lineTo(bx + bw * 0.5, by - bh * 0.22);
          ctx.stroke();
        }
      }

      /* Water shimmer reflections below horizon */
      ctx.fillStyle = "rgba(34, 211, 238, 0.05)";
      ctx.fillRect(0, horizonY + 1, w, h - horizonY);

      /* Rising ambient light filaments */
      for (const s of sparks) {
        if (!isReducedMotion) {
          s.y -= s.speed;
          if (s.y < 0.08) {
            s.y = 0.84;
            s.x = Math.random();
          }
        }
        ctx.beginPath();
        ctx.fillStyle = s.teal ? "rgba(45, 212, 191, 0.42)" : "rgba(34, 211, 238, 0.45)";
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (skylineInView && !isReducedMotion && !document.hidden) {
        skylineRaf = requestAnimationFrame(drawSkyline);
      } else {
        skylineRaf = 0;
      }
    }

    function startSkyline() {
      resizeSkyline();
      if (!skylineRaf) {
        skylineRaf = requestAnimationFrame(drawSkyline);
      }
    }

    if ("ResizeObserver" in window) {
      new ResizeObserver(() => {
        resizeSkyline();
        if (isReducedMotion) drawSkyline(0);
      }).observe(skylineSection);
    }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        entries => {
          skylineInView = Boolean(entries[0] && entries[0].isIntersecting);
          if (skylineInView) startSkyline();
          else if (skylineRaf) {
            cancelAnimationFrame(skylineRaf);
            skylineRaf = 0;
          }
        },
        {threshold: 0.05}
      ).observe(skylineSection);
    }
  }

  /* Pause timers when tab is hidden */
  document.addEventListener("visibilitychange", () => {
    syncAiTimer();
    if (document.hidden && skylineRaf) {
      cancelAnimationFrame(skylineRaf);
      skylineRaf = 0;
    }
  });

  if (typeof reducedMotionQuery.addEventListener === "function") {
    reducedMotionQuery.addEventListener("change", e => {
      isReducedMotion = e.matches;
      if (isReducedMotion) {
        aiPlaying = false;
        finishIntro(true);
      }
      syncAiTimer();
    });
  }

  /* Boot sequence */
  renderCityIntelligence(false);
  initScrollReveals();
  initTiltCards();
  playIntroSequence(false);

  /* Defer 728KB CSV fetch & parse until after the opening 3D map/column reveal so hero frames stay silky smooth */
  let liveDataScheduled = false;
  function triggerLiveDataOnce() {
    if (liveDataScheduled) return;
    liveDataScheduled = true;
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => loadLiveCityData(), {timeout: 1200});
    } else {
      loadLiveCityData();
    }
  }
  setTimeout(triggerLiveDataOnce, 1800);
  if (intelSection && "IntersectionObserver" in window) {
    const dataPrefetchObs = new IntersectionObserver(
      entries => {
        if (entries[0] && entries[0].isIntersecting) {
          dataPrefetchObs.disconnect();
          triggerLiveDataOnce();
        }
      },
      {rootMargin: "240px 0px"}
    );
    dataPrefetchObs.observe(intelSection);
  }
})();
