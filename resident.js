import {
  clampToNycBounds,
  isInsideNycBounds,
  nearestBorough,
  NYC_BOUNDS,
  REPORT_CATEGORIES,
  validateDescription,
  validateMediaSelection,
  validateReportDraft,
} from "./lib/report-rules.js";
import {
  clearResidentSession,
  createReport,
  getMedia,
  getReport,
  getResidentSession,
  listReportsByResident,
} from "./store/reports-store.js";

const session = getResidentSession();
if (!session) {
  window.location.replace("login.html#resident");
}

const byId = id => document.getElementById(id);
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
});

let currentLat = 40.7128;
let currentLng = -74.006;
let currentBorough = nearestBorough(currentLat, currentLng);
let usingFallback = false;
let pickerMap = null;
let pickerMarker = null;
let detailMap = null;
let selectedReportId = null;
let lastSavedReportId = null;

// Track object URLs carefully so they are always revoked on removal/submit/re-render
let draftPhotos = []; // { file, url }
let draftVideo = null; // { file, url }
let listObjectUrls = [];
let detailObjectUrls = [];

function revokeListUrls() {
  for (const url of listObjectUrls) {
    if (String(url).startsWith("blob:")) URL.revokeObjectURL(url);
  }
  listObjectUrls = [];
}

function revokeDetailUrls() {
  for (const url of detailObjectUrls) {
    if (String(url).startsWith("blob:")) URL.revokeObjectURL(url);
  }
  detailObjectUrls = [];
}

function clearDraftMedia() {
  for (const item of draftPhotos) URL.revokeObjectURL(item.url);
  if (draftVideo) URL.revokeObjectURL(draftVideo.url);
  draftPhotos = [];
  draftVideo = null;
  if (byId("photo-input")) byId("photo-input").value = "";
  if (byId("video-input")) byId("video-input").value = "";
  renderDraftPreviews();
}

function statusClass(status) {
  return "status-pill status-" + String(status || "submitted").toLowerCase().replace(/\s+/g, "-");
}

function setFieldError(elId, inputEl, message) {
  const errEl = byId(elId);
  if (inputEl) inputEl.classList.toggle("is-invalid-input", Boolean(message));
  if (!errEl) return;
  errEl.textContent = message || "";
  errEl.hidden = !message;
}

function updateCoordinateUi() {
  currentBorough = nearestBorough(currentLat, currentLng);
  byId("coord-readout").textContent = `${currentLat.toFixed(5)}, ${currentLng.toFixed(5)}`;
  byId("approx-borough").textContent = `Approximate borough: ${currentBorough}`;
  if (usingFallback) {
    byId("fallback-lat").value = currentLat.toFixed(4);
    byId("fallback-lng").value = currentLng.toFixed(4);
    byId("fallback-borough").value = currentBorough;
  }
}

function activateLocationFallback(reason) {
  if (usingFallback) return;
  usingFallback = true;
  byId("map-container").hidden = true;
  byId("location-fallback").hidden = false;
  byId("fallback-lat").value = currentLat.toFixed(4);
  byId("fallback-lng").value = currentLng.toFixed(4);
  byId("fallback-borough").value = currentBorough;
  if (reason) byId("location-status").textContent = reason;
}

function initPickerMap() {
  if (window.__leafletFailed || typeof window.L === "undefined") {
    activateLocationFallback("Interactive map unavailable — using borough & coordinate fallback.");
    return;
  }

  try {
    const L = window.L;
    const bounds = L.latLngBounds(
      [NYC_BOUNDS.minLat, NYC_BOUNDS.minLng],
      [NYC_BOUNDS.maxLat, NYC_BOUNDS.maxLng],
    );
    pickerMap = L.map("picker-map", {
      center: [currentLat, currentLng],
      zoom: 11,
      minZoom: 10,
      maxBounds: bounds,
      maxBoundsViscosity: 1.0,
    });

    const tiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    });

    let tilesLoaded = 0;
    let tileErrors = 0;
    tiles.on("tileload", () => { tilesLoaded++; });
    tiles.on("tileerror", () => {
      tileErrors++;
      if (tilesLoaded === 0 && tileErrors >= 2) {
        activateLocationFallback("Map tiles failed to load — switched to borough & coordinate fallback.");
      }
    });
    tiles.addTo(pickerMap);

    const pinIcon = L.divIcon({
      className: "c311-pin",
      html: "<span class=\"c311-pin-dot\"></span>",
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });

    pickerMarker = L.marker([currentLat, currentLng], {
      icon: pinIcon,
      draggable: true,
    }).addTo(pickerMap);

    const setPin = (lat, lng) => {
      const clamped = clampToNycBounds(lat, lng);
      currentLat = clamped.lat;
      currentLng = clamped.lng;
      pickerMarker.setLatLng([currentLat, currentLng]);
      setFieldError("location-error", null, "");
      updateCoordinateUi();
    };

    pickerMap.on("click", event => {
      setPin(event.latlng.lat, event.latlng.lng);
      byId("location-status").textContent = "Pin placed inside NYC bounds.";
    });

    pickerMarker.on("dragend", () => {
      const pos = pickerMarker.getLatLng();
      setPin(pos.lat, pos.lng);
      byId("location-status").textContent = "Pin moved inside NYC bounds.";
    });

    window.__setPickerPin = setPin;
  } catch {
    activateLocationFallback("Could not initialize Leaflet map — using borough & coordinate fallback.");
  }
}

function initFallbackControls() {
  const boroughCenters = {
    "MANHATTAN": [40.7831, -73.9712],
    "BROOKLYN": [40.6782, -73.9442],
    "QUEENS": [40.7282, -73.7949],
    "BRONX": [40.8448, -73.8648],
    "STATEN ISLAND": [40.5795, -74.1502],
  };

  byId("fallback-borough").addEventListener("change", event => {
    const center = boroughCenters[event.target.value];
    if (center) {
      currentLat = center[0];
      currentLng = center[1];
      byId("fallback-lat").value = currentLat.toFixed(4);
      byId("fallback-lng").value = currentLng.toFixed(4);
      currentBorough = event.target.value;
      byId("coord-readout").textContent = `${currentLat.toFixed(5)}, ${currentLng.toFixed(5)}`;
      byId("approx-borough").textContent = `Approximate borough: ${currentBorough}`;
      setFieldError("location-error", null, "");
    }
  });

  const syncManualCoords = () => {
    const lat = Number.parseFloat(byId("fallback-lat").value);
    const lng = Number.parseFloat(byId("fallback-lng").value);
    currentLat = lat;
    currentLng = lng;
    if (!isInsideNycBounds(lat, lng)) {
      setFieldError(
        "location-error",
        byId("fallback-lat"),
        "Coordinates must be inside NYC bounds (lat 40.49–40.92, lng -74.27 to -73.68).",
      );
    } else {
      setFieldError("location-error", byId("fallback-lat"), "");
      updateCoordinateUi();
    }
  };
  byId("fallback-lat").addEventListener("input", syncManualCoords);
  byId("fallback-lng").addEventListener("input", syncManualCoords);
}

function initGeolocation() {
  const btn = byId("use-location-btn");
  const statusEl = byId("location-status");
  btn.addEventListener("click", () => {
    if (!navigator.geolocation) {
      statusEl.textContent = "Browser geolocation is not available; place the pin manually.";
      return;
    }
    statusEl.textContent = "Checking your location…";
    navigator.geolocation.getCurrentPosition(
      pos => {
        const {latitude, longitude} = pos.coords;
        if (!isInsideNycBounds(latitude, longitude)) {
          statusEl.textContent =
            "Your current location is outside NYC bounds (lat 40.49–40.92, lng -74.27 to -73.68). Please place the pin inside NYC.";
          return;
        }
        currentLat = latitude;
        currentLng = longitude;
        if (window.__setPickerPin && !usingFallback) {
          window.__setPickerPin(currentLat, currentLng);
          pickerMap?.setView([currentLat, currentLng], 14);
        } else {
          updateCoordinateUi();
        }
        statusEl.textContent = "Updated location from browser geolocation.";
        setFieldError("location-error", null, "");
      },
      () => {
        statusEl.textContent = "Could not access your location. Place the pin or choose coordinates manually.";
      },
      {enableHighAccuracy: false, timeout: 6000},
    );
  });
}

function renderDraftPreviews() {
  const wrap = byId("media-previews");
  wrap.replaceChildren();

  draftPhotos.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = "preview-item";
    const img = document.createElement("img");
    img.src = item.url;
    img.alt = `Photo preview ${index + 1}: ${item.file.name}`;
    const name = document.createElement("span");
    name.className = "preview-meta";
    name.textContent = item.file.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn-small";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${item.file.name}`);
    remove.addEventListener("click", () => {
      URL.revokeObjectURL(item.url);
      draftPhotos.splice(index, 1);
      byId("photo-input").value = "";
      renderDraftPreviews();
    });
    card.append(img, name, remove);
    wrap.append(card);
  });

  if (draftVideo) {
    const card = document.createElement("div");
    card.className = "preview-item";
    const vid = document.createElement("video");
    vid.src = draftVideo.url;
    vid.controls = true;
    vid.muted = true;
    const name = document.createElement("span");
    name.className = "preview-meta";
    name.textContent = draftVideo.file.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn-small";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${draftVideo.file.name}`);
    remove.addEventListener("click", () => {
      URL.revokeObjectURL(draftVideo.url);
      draftVideo = null;
      byId("video-input").value = "";
      renderDraftPreviews();
    });
    card.append(vid, name, remove);
    wrap.append(card);
  }
}

function initMediaInputs() {
  const errEl = byId("media-error");
  const showMediaErrors = messages => {
    errEl.textContent = messages.join(" ");
    errEl.hidden = !messages.length;
  };

  byId("photo-input").addEventListener("change", event => {
    const files = [...(event.target.files || [])];
    if (!files.length) return;
    const {accepted, errors} = validateMediaSelection(files, "image", draftPhotos.length);
    for (const file of accepted) {
      draftPhotos.push({file, url: URL.createObjectURL(file)});
    }
    event.target.value = "";
    showMediaErrors(errors);
    renderDraftPreviews();
  });

  byId("video-input").addEventListener("change", event => {
    const files = [...(event.target.files || [])];
    if (!files.length) return;
    const {accepted, errors} = validateMediaSelection(files, "video", draftVideo ? 1 : 0);
    if (accepted.length) {
      draftVideo = {file: accepted[0], url: URL.createObjectURL(accepted[0])};
    }
    event.target.value = "";
    showMediaErrors(errors);
    renderDraftPreviews();
  });
}

async function openReportDetail(reportId) {
  const report = await getReport(reportId);
  if (!report || report.residentId !== session.userId) return;
  selectedReportId = report.id;

  const panel = byId("report-detail");
  panel.hidden = false;
  byId("detail-id").textContent = report.id;
  byId("detail-category").textContent = report.category;
  const statusEl = byId("detail-status");
  statusEl.textContent = report.status;
  statusEl.className = statusClass(report.status);
  byId("detail-agency").textContent = report.assignedAgency
    ? `${report.assignedAgency} (assigned)`
    : (report.suggestedAgency ? `${report.suggestedAgency} (suggested)` : "Unassigned / Other");
  byId("detail-borough").textContent = report.priority
    ? `${report.borough} · Priority: ${report.priority}`
    : report.borough;
  byId("detail-coords").textContent = `${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)}`;
  byId("detail-address").textContent = report.addressLabel || "—";
  byId("detail-created").textContent = dateFormatter.format(new Date(report.createdAt));
  byId("detail-description").textContent = report.description;

  const mapBox = byId("detail-map-box");
  const fallbackNote = byId("detail-location-fallback");
  if (!usingFallback && typeof window.L !== "undefined") {
    mapBox.hidden = false;
    fallbackNote.hidden = true;
    const L = window.L;
    if (detailMap) {
      detailMap.remove();
      detailMap = null;
    }
    detailMap = L.map("detail-map", {
      center: [report.latitude, report.longitude],
      zoom: 14,
      zoomControl: true,
      dragging: false,
      scrollWheelZoom: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
    }).addTo(detailMap);
    const pinIcon = L.divIcon({
      className: "c311-pin",
      html: "<span class=\"c311-pin-dot\"></span>",
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });
    L.marker([report.latitude, report.longitude], {icon: pinIcon}).addTo(detailMap);
  } else {
    mapBox.hidden = true;
    fallbackNote.hidden = false;
    fallbackNote.textContent =
      `Coordinates: ${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)} · Approximate borough: ${report.borough}`;
  }

  revokeDetailUrls();
  const mediaItems = await getMedia(report.id);
  const mediaBlock = byId("detail-media-block");
  const mediaGrid = byId("detail-media");
  mediaGrid.replaceChildren();
  if (mediaItems.length) {
    mediaBlock.hidden = false;
    for (const item of mediaItems) {
      const url = item.url || URL.createObjectURL(item.blob);
      if (url.startsWith("blob:")) detailObjectUrls.push(url);
      if (item.kind === "image") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "detail-photo-btn";
        btn.setAttribute("aria-label", `View full size photo: ${item.name}`);
        const img = document.createElement("img");
        img.src = url;
        img.alt = item.name;
        btn.append(img);
        btn.addEventListener("click", () => {
          byId("lightbox-img").src = url;
          byId("lightbox-img").alt = item.name;
          byId("lightbox-caption").textContent = item.name;
          byId("media-lightbox").hidden = false;
          byId("lightbox-close").focus();
        });
        mediaGrid.append(btn);
      } else if (item.kind === "video") {
        const vid = document.createElement("video");
        vid.className = "detail-video";
        vid.src = url;
        vid.controls = true;
        vid.playsInline = true;
        mediaGrid.append(vid);
      }
    }
  } else {
    mediaBlock.hidden = true;
  }

  const timeline = byId("detail-timeline");
  timeline.replaceChildren();
  for (const entry of report.timeline || []) {
    const li = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = dateFormatter.format(new Date(entry.at));
    const text = document.createElement("span");
    text.textContent = `${entry.newStatus || report.status} — ${entry.note}`;
    li.append(time, text);
    timeline.append(li);
  }

  renderMyReports();
  panel.scrollIntoView?.({behavior: "smooth", block: "nearest"});
}

async function renderMyReports() {
  revokeListUrls();
  const filterStatus = byId("reports-status-filter").value;
  const allMine = await listReportsByResident(session.userId);
  const filtered = filterStatus
    ? allMine.filter(r => r.status === filterStatus)
    : allMine;

  const list = byId("reports-list");
  const emptyEl = byId("reports-empty");
  list.replaceChildren();

  if (!filtered.length) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;

  for (const report of filtered) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "report-item-btn" + (selectedReportId === report.id ? " is-active" : "");
    btn.setAttribute("aria-expanded", String(selectedReportId === report.id));

    const thumb = document.createElement("span");
    thumb.className = "report-thumb";
    thumb.textContent = report.suggestedAgency || "311";

    getMedia(report.id).then(items => {
      const photo = items.find(m => m.kind === "image");
      if (!photo) return;
      const url = photo.url || URL.createObjectURL(photo.blob);
      if (url.startsWith("blob:")) listObjectUrls.push(url);
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      thumb.textContent = "";
      thumb.append(img);
    }).catch(() => {});

    const summary = document.createElement("span");
    summary.className = "report-summary";
    const title = document.createElement("strong");
    title.textContent = `${report.id} · ${report.category}`;
    const meta = document.createElement("span");
    meta.textContent = `${report.borough} · ${dateFormatter.format(new Date(report.createdAt))}`;
    summary.append(title, meta);

    const pill = document.createElement("span");
    pill.className = statusClass(report.status);
    pill.textContent = report.status;

    btn.append(thumb, summary, pill);
    btn.addEventListener("click", () => openReportDetail(report.id));
    li.append(btn);
    list.append(li);
  }
}

function initReportForm() {
  const categorySelect = byId("report-category");
  for (const cat of REPORT_CATEGORIES) {
    const label = cat.agency ? `${cat.label} (${cat.agency})` : cat.label;
    categorySelect.add(new Option(label, cat.label));
  }

  const descInput = byId("report-description");
  const counterEl = byId("desc-counter");
  const updateCounter = () => {
    const len = descInput.value.trim().length;
    counterEl.textContent = `${descInput.value.length} / 1,000 characters (min 10)`;
    counterEl.classList.toggle("is-valid", len >= 10 && len <= 1000);
  };
  descInput.addEventListener("input", () => {
    updateCounter();
    if (!validateDescription(descInput.value)) setFieldError("desc-error", descInput, "");
  });
  categorySelect.addEventListener("change", () => {
    if (categorySelect.value) setFieldError("category-error", categorySelect, "");
  });

  const form = byId("report-form");
  const submitBtn = byId("report-submit");
  const submitLabel = byId("submit-btn-text");
  const submitError = byId("form-submit-error");

  form.addEventListener("submit", async event => {
    event.preventDefault();
    submitError.hidden = true;
    submitError.textContent = "";

    const draft = {
      category: categorySelect.value,
      description: descInput.value,
      latitude: currentLat,
      longitude: currentLng,
      borough: usingFallback ? byId("fallback-borough").value : currentBorough,
    };

    const validation = validateReportDraft(draft);
    setFieldError("category-error", categorySelect, validation.errors.category || "");
    setFieldError("desc-error", descInput, validation.errors.description || "");
    setFieldError(
      "location-error",
      usingFallback ? byId("fallback-lat") : null,
      validation.errors.location || validation.errors.borough || "",
    );

    if (!validation.valid) {
      if (validation.errors.category) categorySelect.focus();
      else if (validation.errors.description) descInput.focus();
      else if (usingFallback) byId("fallback-lat").focus();
      else byId("use-location-btn").focus();
      return;
    }

    submitBtn.disabled = true;
    submitLabel.textContent = "Saving report…";

    try {
      const mediaPayload = [
        ...draftPhotos.map(p => ({kind: "image", mime: p.file.type, size: p.file.size, name: p.file.name, blob: p.file})),
        ...(draftVideo ? [{kind: "video", mime: draftVideo.file.type, size: draftVideo.file.size, name: draftVideo.file.name, blob: draftVideo.file}] : []),
      ];

      const saved = await createReport({
        residentId: session.userId,
        residentName: session.name,
        category: draft.category,
        description: draft.description,
        latitude: draft.latitude,
        longitude: draft.longitude,
        borough: draft.borough,
        addressLabel: byId("report-address").value,
      }, mediaPayload);

      clearDraftMedia();
      form.reset();
      currentLat = 40.7128;
      currentLng = -74.006;
      pickerMarker?.setLatLng([currentLat, currentLng]);
      updateCoordinateUi();
      updateCounter();
      byId("media-error").hidden = true;
      lastSavedReportId = saved.id;

      byId("receipt-id").textContent = saved.id;
      byId("receipt-category").textContent = saved.category;
      byId("receipt-borough").textContent = saved.borough;
      byId("receipt-status").textContent = saved.status;
      byId("submit-receipt").hidden = false;

      await renderMyReports();
    } catch (error) {
      submitError.textContent = error?.message || "Could not submit report. Please try again.";
      submitError.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitLabel.textContent = "Submit report";
    }
  });

  byId("copy-receipt-btn").addEventListener("click", async () => {
    const idText = byId("receipt-id").textContent;
    if (!idText) return;
    try {
      await navigator.clipboard?.writeText(idText);
      byId("copy-receipt-btn").textContent = "Copied";
      setTimeout(() => { byId("copy-receipt-btn").textContent = "Copy ID"; }, 1800);
    } catch {
      byId("copy-receipt-btn").textContent = "Copied";
    }
  });

  byId("track-submitted-btn").addEventListener("click", () => {
    if (lastSavedReportId) {
      openReportDetail(lastSavedReportId);
      byId("my-reports-section").scrollIntoView?.({behavior: "smooth", block: "start"});
    }
  });
}

function initLightboxAndShell() {
  if (!session) return;
  byId("resident-user").textContent = `${session.name} (${session.email})`;

  byId("signout-btn").addEventListener("click", () => {
    clearResidentSession();
    window.location.assign("login.html#resident");
  });

  byId("reports-status-filter").addEventListener("change", renderMyReports);
  byId("detail-close-btn").addEventListener("click", () => {
    selectedReportId = null;
    byId("report-detail").hidden = true;
    revokeDetailUrls();
    renderMyReports();
  });

  const lightbox = byId("media-lightbox");
  const closeLightbox = () => {
    lightbox.hidden = true;
    byId("lightbox-img").removeAttribute("src");
  };
  byId("lightbox-close").addEventListener("click", closeLightbox);
  lightbox.addEventListener("click", event => {
    if (event.target === lightbox) closeLightbox();
  });
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && !lightbox.hidden) closeLightbox();
  });
}

if (session) {
  initLightboxAndShell();
  updateCoordinateUi();
  initPickerMap();
  initFallbackControls();
  initGeolocation();
  initMediaInputs();
  initReportForm();
  renderMyReports();
}
