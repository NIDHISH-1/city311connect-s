import {
  getMedia,
  getReport,
  listAllReports,
  runReportTriage,
  updateAuthorityReport,
} from "./store/reports-store.js";

const pillTextEl = document.getElementById("intake-pill-text");
const refreshBtn = document.getElementById("intake-refresh");
const searchEl = document.getElementById("intake-search");
const statusFilterEl = document.getElementById("intake-status-filter");
const agencyFilterEl = document.getElementById("intake-agency-filter");
const rowsEl = document.getElementById("intake-rows");
const emptyEl = document.getElementById("intake-empty");

const mapBoxEl = document.getElementById("intake-map-box");
const mapEl = document.getElementById("intake-map");
const mapFallbackEl = document.getElementById("intake-map-fallback");

const detailEmptyEl = document.getElementById("intake-detail-empty");
const detailBodyEl = document.getElementById("intake-detail-body");
const detailIdEl = document.getElementById("intake-detail-id");
const detailCategoryEl = document.getElementById("intake-detail-category");
const detailMetaEl = document.getElementById("intake-detail-meta");
const detailStatusEl = document.getElementById("intake-detail-status");
const detailPriorityEl = document.getElementById("intake-detail-priority");
const detailResidentEl = document.getElementById("intake-detail-resident");
const detailBoroughEl = document.getElementById("intake-detail-borough");
const detailCoordsEl = document.getElementById("intake-detail-coords");
const detailAddressEl = document.getElementById("intake-detail-address");
const detailSuggestedEl = document.getElementById("intake-detail-suggested");
const detailAssignedEl = document.getElementById("intake-detail-assigned");
const detailDescEl = document.getElementById("intake-detail-desc");

const triageBtn = document.getElementById("intake-triage-btn");
const triageErrorEl = document.getElementById("intake-triage-error");
const triageEmptyEl = document.getElementById("intake-triage-empty");
const triageContentEl = document.getElementById("intake-triage-content");
const triageSourceEl = document.getElementById("intake-triage-source");
const triageSeverityEl = document.getElementById("intake-triage-severity");
const triageSummaryEl = document.getElementById("intake-triage-summary");
const triageSectionsEl = document.getElementById("intake-triage-sections");
const triagePhotoBlockEl = document.getElementById("intake-triage-photo-block");
const triagePhotoCountEl = document.getElementById("intake-triage-photo-count");
const triagePhotoTextEl = document.getElementById("intake-triage-photo-text");
const triageProblemBlockEl = document.getElementById("intake-triage-problem-block");
const triageProblemTextEl = document.getElementById("intake-triage-problem-text");
const triagePriorityBlockEl = document.getElementById("intake-triage-priority-block");
const triagePriorityTextEl = document.getElementById("intake-triage-priority-text");
const triageMetaEl = document.getElementById("intake-triage-meta");
const triageDisclaimerEl = document.getElementById("intake-triage-disclaimer");
const applyTriageBtn = document.getElementById("intake-apply-triage-btn");

const mediaGridEl = document.getElementById("intake-media-grid");
const mediaEmptyEl = document.getElementById("intake-media-empty");

const actionFormEl = document.getElementById("intake-action-form");
const assignAgencyEl = document.getElementById("intake-assign-agency");
const priorityEl = document.getElementById("intake-priority");
const updateStatusEl = document.getElementById("intake-update-status");
const noteEl = document.getElementById("intake-note");
const saveBtn = document.getElementById("intake-save-btn");
const formMsgEl = document.getElementById("intake-form-msg");
const timelineEl = document.getElementById("intake-timeline");

const lightboxEl = document.getElementById("intake-lightbox");
const lightboxBackdropEl = document.getElementById("intake-lightbox-backdrop");
const lightboxCloseEl = document.getElementById("intake-lightbox-close");
const lightboxCaptionEl = document.getElementById("intake-lightbox-caption");
const lightboxImgEl = document.getElementById("intake-lightbox-img");

let allReports = [];
let selectedReportId = null;
let selectedTriage = null;
let detailObjectUrls = [];
let leafletMap = null;
let markerLayer = null;
let mapFailed = false;
let tileLoaded = false;
let tileErrors = 0;

function clearElement(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function revokeDetailUrls() {
  for (const url of detailObjectUrls) {
    if (String(url).startsWith("blob:")) {
      URL.revokeObjectURL(url);
    }
  }
  detailObjectUrls = [];
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function reportDisplayAgency(report) {
  return report.assignedAgency || report.suggestedAgency || "Unassigned";
}

function setFormMessage(text, isError = false) {
  formMsgEl.textContent = text;
  formMsgEl.classList.toggle("is-error", isError);
}

function showMapFallback() {
  mapFailed = true;
  mapBoxEl.hidden = true;
  mapFallbackEl.hidden = false;
}

function ensureMap() {
  if (mapFailed) return null;
  if (window.__leafletFailed || typeof window.L === "undefined") {
    showMapFallback();
    return null;
  }
  if (!leafletMap) {
    try {
      leafletMap = window.L.map(mapEl, {
        center: [40.7128, -73.96],
        zoom: 11,
        minZoom: 10,
        maxZoom: 18,
        maxBounds: [
          [40.45, -74.32],
          [40.96, -73.62],
        ],
      });
      const tileLayer = window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 18,
      });
      tileLayer.on("tileload", () => {
        tileLoaded = true;
      });
      tileLayer.on("tileerror", () => {
        tileErrors += 1;
        if (!tileLoaded && tileErrors >= 4) {
          showMapFallback();
        }
      });
      tileLayer.addTo(leafletMap);
      markerLayer = window.L.layerGroup().addTo(leafletMap);
    } catch {
      showMapFallback();
      return null;
    }
  }
  return leafletMap;
}

function pinClassForReport(report) {
  const classes = ["intake-pin"];
  if (report.id === selectedReportId) classes.push("is-selected");
  if (report.status === "Resolved" || report.status === "Closed") {
    classes.push("is-resolved");
  } else {
    const prio = report.priority || report.triage?.suggestedSeverity;
    if (prio === "Urgent") classes.push("is-urgent");
    else if (prio === "High") classes.push("is-high");
  }
  return classes.join(" ");
}

function renderMapMarkers(reports) {
  const map = ensureMap();
  if (!map || !markerLayer) return;
  markerLayer.clearLayers();
  const coords = [];
  for (const report of reports) {
    if (!Number.isFinite(report.latitude) || !Number.isFinite(report.longitude)) continue;
    coords.push([report.latitude, report.longitude]);
    const icon = window.L.divIcon({
      className: "intake-pin-wrap",
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      html: `<span class="${pinClassForReport(report)}"></span>`,
    });
    const marker = window.L.marker([report.latitude, report.longitude], {
      icon,
      title: `${report.id} · ${report.category}`,
    });
    marker.on("click", () => {
      selectReport(report.id);
    });
    marker.addTo(markerLayer);
  }
  if (selectedReportId) {
    const chosen = reports.find(r => r.id === selectedReportId);
    if (chosen && Number.isFinite(chosen.latitude) && Number.isFinite(chosen.longitude)) {
      map.setView([chosen.latitude, chosen.longitude], Math.max(map.getZoom(), 13));
      return;
    }
  }
  if (coords.length > 0) {
    map.fitBounds(coords, {padding: [28, 28], maxZoom: 13});
  }
}

function updateAgencyFilterOptions(reports) {
  const previous = agencyFilterEl.value;
  const agencies = new Set();
  for (const r of reports) {
    if (r.assignedAgency) agencies.add(r.assignedAgency);
    if (r.suggestedAgency) agencies.add(r.suggestedAgency);
  }
  clearElement(agencyFilterEl);
  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = "All agencies";
  agencyFilterEl.appendChild(allOpt);
  for (const agency of [...agencies].sort()) {
    const opt = document.createElement("option");
    opt.value = agency;
    opt.textContent = agency;
    agencyFilterEl.appendChild(opt);
  }
  if ([...agencyFilterEl.options].some(opt => opt.value === previous)) {
    agencyFilterEl.value = previous;
  }
}

function getFilteredReports() {
  const query = searchEl.value.trim().toLowerCase();
  const status = statusFilterEl.value;
  const agency = agencyFilterEl.value;
  return allReports.filter(report => {
    if (status && report.status !== status) return false;
    if (agency && report.assignedAgency !== agency && report.suggestedAgency !== agency) {
      return false;
    }
    if (query) {
      const haystack = [
        report.id,
        report.residentName,
        report.category,
        report.description,
        report.borough,
        report.addressLabel,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

function renderQueueTable(reports) {
  clearElement(rowsEl);
  emptyEl.hidden = reports.length > 0;
  for (const report of reports) {
    const tr = document.createElement("tr");
    if (report.id === selectedReportId) tr.classList.add("is-selected");
    tr.addEventListener("click", () => selectReport(report.id));

    const idTd = document.createElement("td");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "intake-row-btn";
    btn.textContent = report.id;
    btn.setAttribute("aria-label", `Inspect resident report ${report.id}`);
    btn.addEventListener("click", event => {
      event.stopPropagation();
      selectReport(report.id);
    });
    idTd.appendChild(btn);

    const catTd = document.createElement("td");
    catTd.textContent = report.category;

    const agencyTd = document.createElement("td");
    agencyTd.textContent = report.assignedAgency
      ? `${report.assignedAgency} (assigned)`
      : report.suggestedAgency
        ? `${report.suggestedAgency} (suggested)`
        : "Unassigned";

    const boroughTd = document.createElement("td");
    boroughTd.textContent = report.borough || "—";

    const prioTd = document.createElement("td");
    const effectivePrio = report.priority || report.triage?.suggestedSeverity;
    if (effectivePrio) {
      const badge = document.createElement("span");
      badge.className = "intake-priority-pill";
      badge.dataset.priority = effectivePrio;
      badge.textContent = report.priority ? effectivePrio : `${effectivePrio} (suggested)`;
      prioTd.appendChild(badge);
    } else {
      prioTd.textContent = "—";
    }

    const statusTd = document.createElement("td");
    const statusPill = document.createElement("span");
    statusPill.className = "intake-status-pill";
    statusPill.dataset.status = report.status;
    statusPill.textContent = report.status;
    statusTd.appendChild(statusPill);

    const mediaTd = document.createElement("td");
    mediaTd.className = "num";
    mediaTd.textContent = String(report.mediaCount ?? 0);

    tr.append(idTd, catTd, agencyTd, boroughTd, prioTd, statusTd, mediaTd);
    rowsEl.appendChild(tr);
  }
}

function setTriageError(message = "") {
  if (!triageErrorEl) return;
  triageErrorEl.textContent = message;
  triageErrorEl.hidden = !message;
}

function renderTriage(triage) {
  selectedTriage = triage || null;
  setTriageError("");
  if (!triage) {
    triageEmptyEl.hidden = false;
    triageContentEl.hidden = true;
    if (applyTriageBtn) applyTriageBtn.hidden = true;
    return;
  }
  triageEmptyEl.hidden = true;
  triageContentEl.hidden = false;
  const isGemini = triage.source === "llm-gemini";
  triageSourceEl.textContent = isGemini
    ? "Gemini AI Briefing"
    : triage.source === "rule-based"
      ? "Automated Triage"
      : "AI Briefing";
  triageSourceEl.classList.toggle("is-gemini", isGemini);
  triageSeverityEl.dataset.priority = triage.suggestedSeverity || "Medium";
  triageSeverityEl.textContent = `Priority: ${triage.suggestedSeverity || "Medium"}`;
  triageSummaryEl.textContent = triage.summary || "";

  const hasPhotoAnalysis = Boolean(triage.photoAnalysis);
  const hasProblemExplanation = Boolean(triage.problemExplanation);
  const hasPriorityRationale = Boolean(triage.priorityRationale);
  const hasStructuredSections = hasPhotoAnalysis || hasProblemExplanation || hasPriorityRationale;

  if (triageSectionsEl) {
    triageSectionsEl.hidden = !hasStructuredSections;
  }
  if (triagePhotoBlockEl && triagePhotoTextEl) {
    triagePhotoBlockEl.hidden = !hasPhotoAnalysis;
    triagePhotoTextEl.textContent = triage.photoAnalysis || "";
    if (triagePhotoCountEl) {
      const photoCount = Number(triage.analyzedPhotoCount || 0);
      triagePhotoCountEl.hidden = photoCount <= 0;
      triagePhotoCountEl.textContent = `${photoCount} photo${photoCount === 1 ? "" : "s"} analyzed`;
    }
  }
  if (triageProblemBlockEl && triageProblemTextEl) {
    triageProblemBlockEl.hidden = !hasProblemExplanation;
    triageProblemTextEl.textContent = triage.problemExplanation || "";
  }
  if (triagePriorityBlockEl && triagePriorityTextEl) {
    triagePriorityBlockEl.hidden = !hasPriorityRationale;
    triagePriorityTextEl.textContent = triage.priorityRationale || "";
  }

  const reasonsText = Array.isArray(triage.reasons) && triage.reasons.length
    ? ` · Signals: ${triage.reasons.join(", ")}`
    : "";
  triageMetaEl.textContent = `Suggested category: ${triage.suggestedCategory || "—"} · Agency: ${triage.suggestedAgency || "—"}${reasonsText}`;

  const rawDisclaimer = triage.disclaimer || "";
  triageDisclaimerEl.textContent = isGemini
    ? "Gemini AI briefing — verify findings before dispatch."
    : !rawDisclaimer || /llm|rule-based/i.test(rawDisclaimer)
      ? "Automated triage suggestion — requires human authority verification."
      : rawDisclaimer;

  if (applyTriageBtn) {
    applyTriageBtn.hidden = !(triage.suggestedSeverity || triage.suggestedAgency);
  }
}

function openLightbox(src, caption) {
  lightboxImgEl.src = src;
  lightboxCaptionEl.textContent = caption || "Evidence photo";
  lightboxEl.hidden = false;
  lightboxCloseEl.focus();
}

function closeLightbox() {
  lightboxEl.hidden = true;
  lightboxImgEl.removeAttribute("src");
}

function renderMediaItems(items) {
  revokeDetailUrls();
  clearElement(mediaGridEl);
  if (!items || items.length === 0) {
    mediaEmptyEl.hidden = false;
    return;
  }
  mediaEmptyEl.hidden = true;
  for (const item of items) {
    const card = document.createElement("div");
    card.className = "intake-media-card";
    const src = item.url || (item.blob ? URL.createObjectURL(item.blob) : "");
    if (src.startsWith("blob:")) detailObjectUrls.push(src);

    if (item.kind === "video") {
      const video = document.createElement("video");
      video.className = "intake-media-video";
      video.controls = true;
      video.preload = "metadata";
      video.src = src;
      card.appendChild(video);
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "intake-media-thumb-btn";
      btn.setAttribute("aria-label", `Open uploaded photo ${item.name || "attachment"}`);
      const img = document.createElement("img");
      img.src = src;
      img.alt = item.name || "Uploaded resident evidence";
      btn.appendChild(img);
      btn.addEventListener("click", () => openLightbox(src, item.name));
      card.appendChild(btn);
    }

    const cap = document.createElement("div");
    cap.className = "intake-media-caption";
    cap.textContent = item.name || item.mime || "attachment";
    card.appendChild(cap);
    mediaGridEl.appendChild(card);
  }
}

function renderTimeline(entries) {
  clearElement(timelineEl);
  const items = [...(entries || [])].reverse();
  if (items.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No timeline events recorded.";
    timelineEl.appendChild(li);
    return;
  }
  for (const entry of items) {
    const li = document.createElement("li");
    const summary = document.createElement("span");
    const statusPart = entry.oldStatus && entry.oldStatus !== entry.newStatus
      ? `${entry.oldStatus} -> ${entry.newStatus}`
      : entry.newStatus || "Update";
    const agencyPart = entry.assignedAgency ? ` · Agency: ${entry.assignedAgency}` : "";
    summary.textContent = `${statusPart}${agencyPart}${entry.note ? ` — ${entry.note}` : ""}`;

    const meta = document.createElement("span");
    meta.className = "intake-timeline-meta";
    meta.textContent = `${entry.actorRole || "system"} · ${formatDate(entry.at)}`;

    li.append(summary, meta);
    timelineEl.appendChild(li);
  }
}

async function selectReport(reportId) {
  selectedReportId = reportId;
  setFormMessage("");
  const filtered = getFilteredReports();
  renderQueueTable(filtered);
  renderMapMarkers(filtered);

  try {
    const report = (await getReport(reportId)) || allReports.find(r => r.id === reportId);
    if (!report) return;

    detailEmptyEl.hidden = true;
    detailBodyEl.hidden = false;
    detailIdEl.textContent = report.id;
    detailCategoryEl.textContent = report.category;
    detailMetaEl.textContent = `Submitted ${formatDate(report.createdAt)} · Updated ${formatDate(report.updatedAt)}`;
    detailStatusEl.dataset.status = report.status;
    detailStatusEl.textContent = report.status;

    if (report.priority) {
      detailPriorityEl.hidden = false;
      detailPriorityEl.dataset.priority = report.priority;
      detailPriorityEl.textContent = `Priority: ${report.priority}`;
    } else {
      detailPriorityEl.hidden = true;
    }

    detailResidentEl.textContent = report.residentName || "Resident";
    detailBoroughEl.textContent = report.borough || "—";
    detailCoordsEl.textContent =
      Number.isFinite(report.latitude) && Number.isFinite(report.longitude)
        ? `${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)}`
        : "—";
    detailAddressEl.textContent = report.addressLabel || "None provided";
    detailSuggestedEl.textContent = report.suggestedAgency || "None (Other)";
    detailAssignedEl.textContent = report.assignedAgency || "Unassigned";
    detailDescEl.textContent = report.description || "";

    assignAgencyEl.value = report.assignedAgency || report.suggestedAgency || "";
    priorityEl.value = report.priority || report.triage?.suggestedSeverity || "";
    updateStatusEl.value = report.status || "Submitted";
    noteEl.value = "";

    renderTriage(report.triage);
    renderTimeline(report.timeline);

    const mediaItems = await getMedia(report.id);
    renderMediaItems(mediaItems);
  } catch (err) {
    setFormMessage(err.message || "Could not load report details.", true);
  }
}

function updateTopBadge() {
  const openCount = allReports.filter(
    r => r.status !== "Resolved" && r.status !== "Closed",
  ).length;
  if (pillTextEl) {
    pillTextEl.textContent = `Intake queue: ${openCount} open`;
  }
}

async function refreshQueue(preserveSelected = true) {
  try {
    allReports = await listAllReports();
    updateAgencyFilterOptions(allReports);
    updateTopBadge();
    const filtered = getFilteredReports();
    if (!preserveSelected || (selectedReportId && !allReports.some(r => r.id === selectedReportId))) {
      selectedReportId = filtered[0]?.id || null;
    } else if (!selectedReportId && filtered.length > 0) {
      selectedReportId = filtered[0].id;
    }
    renderQueueTable(filtered);
    renderMapMarkers(filtered);
    if (selectedReportId) {
      await selectReport(selectedReportId);
    } else {
      detailEmptyEl.hidden = false;
      detailBodyEl.hidden = true;
    }
  } catch (err) {
    setFormMessage(err.message || "Could not load resident intake queue.", true);
  }
}

function applyFilters() {
  const filtered = getFilteredReports();
  renderQueueTable(filtered);
  renderMapMarkers(filtered);
}

if (applyTriageBtn) {
  applyTriageBtn.addEventListener("click", () => {
    if (!selectedTriage) return;
    if (selectedTriage.suggestedAgency) {
      assignAgencyEl.value = selectedTriage.suggestedAgency;
    }
    if (selectedTriage.suggestedSeverity) {
      priorityEl.value = selectedTriage.suggestedSeverity;
    }
    setFormMessage("Applied AI-recommended agency and priority to action form.");
  });
}

triageBtn.addEventListener("click", async () => {
  if (!selectedReportId) return;
  triageBtn.disabled = true;
  triageBtn.textContent = "Analyzing report & photos…";
  setFormMessage("");
  setTriageError("");
  try {
    const updated = await runReportTriage(selectedReportId);
    allReports = allReports.map(r => (r.id === updated.id ? updated : r));
    renderTriage(updated.triage);
    if (!priorityEl.value && updated.triage?.suggestedSeverity) {
      priorityEl.value = updated.triage.suggestedSeverity;
    }
    if (!assignAgencyEl.value && updated.triage?.suggestedAgency) {
      assignAgencyEl.value = updated.triage.suggestedAgency;
    }
    renderQueueTable(getFilteredReports());
    if (updated.triage?.source === "llm-gemini") {
      setFormMessage("Gemini report & photo briefing updated.");
    } else {
      setFormMessage("Automated triage updated.");
    }
  } catch (err) {
    const msg = err.message || "Could not generate Gemini report briefing.";
    setTriageError(msg);
    setFormMessage(msg, true);
  } finally {
    triageBtn.disabled = false;
    triageBtn.textContent = "Analyze with Gemini";
  }
});

actionFormEl.addEventListener("submit", async event => {
  event.preventDefault();
  if (!selectedReportId) return;
  saveBtn.disabled = true;
  setFormMessage("");
  try {
    const updated = await updateAuthorityReport(selectedReportId, {
      status: updateStatusEl.value,
      assignedAgency: assignAgencyEl.value || null,
      priority: priorityEl.value || null,
      note: noteEl.value.trim(),
    });
    allReports = allReports.map(r => (r.id === updated.id ? updated : r));
    updateTopBadge();
    await selectReport(updated.id);
    setFormMessage("Authority update saved.");
  } catch (err) {
    setFormMessage(err.message || "Could not update report.", true);
  } finally {
    saveBtn.disabled = false;
  }
});

refreshBtn.addEventListener("click", () => refreshQueue(true));
searchEl.addEventListener("input", applyFilters);
statusFilterEl.addEventListener("change", applyFilters);
agencyFilterEl.addEventListener("change", applyFilters);

lightboxCloseEl.addEventListener("click", closeLightbox);
lightboxBackdropEl.addEventListener("click", closeLightbox);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !lightboxEl.hidden) {
    closeLightbox();
  }
});

async function initIntake() {
  ensureMap();
  await refreshQueue(false);
}

initIntake();
