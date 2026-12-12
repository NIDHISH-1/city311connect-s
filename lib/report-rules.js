export const REPORT_CATEGORIES = [
  {label: "Street or pothole", agency: "DOT"},
  {label: "Noise", agency: "NYPD"},
  {label: "Illegal parking", agency: "NYPD"},
  {label: "Heat or hot water", agency: "HPD"},
  {label: "Missed trash pickup", agency: "DSNY"},
  {label: "Tree or park", agency: "DPR"},
  {label: "Water or sewer", agency: "DEP"},
  {label: "Building or construction", agency: "DOB"},
  {label: "Other", agency: null},
];

export const NYC_BOUNDS = {
  minLat: 40.49,
  maxLat: 40.92,
  minLng: -74.27,
  maxLng: -73.68,
};

export const BOROUGH_CENTERS = [
  {borough: "MANHATTAN", lat: 40.7831, lng: -73.9712},
  {borough: "BROOKLYN", lat: 40.6782, lng: -73.9442},
  {borough: "QUEENS", lat: 40.7282, lng: -73.7949},
  {borough: "BRONX", lat: 40.8448, lng: -73.8648},
  {borough: "STATEN ISLAND", lat: 40.5795, lng: -74.1502},
];

export const REPORT_STATUSES = [
  "Submitted",
  "In Review",
  "Assigned",
  "In Progress",
  "Resolved",
  "Closed",
];

export const PHOTO_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const VIDEO_MIMES = new Set(["video/mp4", "video/webm"]);
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEOS = 1;
export const MAX_VIDEO_BYTES = 15 * 1024 * 1024;

const CATEGORY_MAP = new Map(REPORT_CATEGORIES.map(item => [item.label, item.agency]));

export function categoryToAgency(category) {
  return CATEGORY_MAP.has(category) ? CATEGORY_MAP.get(category) : null;
}

export function isValidCategory(category) {
  return CATEGORY_MAP.has(category);
}

export function isInsideNycBounds(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= NYC_BOUNDS.minLat &&
    lat <= NYC_BOUNDS.maxLat &&
    lng >= NYC_BOUNDS.minLng &&
    lng <= NYC_BOUNDS.maxLng
  );
}

export function clampToNycBounds(lat, lng) {
  return {
    lat: Math.min(NYC_BOUNDS.maxLat, Math.max(NYC_BOUNDS.minLat, lat)),
    lng: Math.min(NYC_BOUNDS.maxLng, Math.max(NYC_BOUNDS.minLng, lng)),
  };
}

export function nearestBorough(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "MANHATTAN";
  let best = BOROUGH_CENTERS[0];
  let bestDist = Infinity;
  for (const center of BOROUGH_CENTERS) {
    const dLat = lat - center.lat;
    const dLng = (lng - center.lng) * Math.cos((lat * Math.PI) / 180);
    const dist = dLat * dLat + dLng * dLng;
    if (dist < bestDist) {
      bestDist = dist;
      best = center;
    }
  }
  return best.borough;
}

export function validateName(name) {
  const trimmed = String(name ?? "").trim();
  if (trimmed.length < 2) return "Name must be at least 2 characters.";
  if (trimmed.length > 60) return "Name must be 60 characters or fewer.";
  return null;
}

export function validateEmail(email) {
  const trimmed = String(email ?? "").trim();
  if (!trimmed) return "Enter an email address.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validatePassword(password) {
  const value = String(password ?? "");
  if (value.length < 8) return "Password must be at least 8 characters.";
  return null;
}

export function validateResidentRegistration({name, email, password, confirmPassword}) {
  const errors = {};
  const nameErr = validateName(name);
  if (nameErr) errors.name = nameErr;
  const emailErr = validateEmail(email);
  if (emailErr) errors.email = emailErr;
  const pwErr = validatePassword(password);
  if (pwErr) errors.password = pwErr;
  if (String(password ?? "") !== String(confirmPassword ?? "")) {
    errors.confirmPassword = "Passwords do not match.";
  }
  return {valid: Object.keys(errors).length === 0, errors};
}

export function validateDescription(description) {
  const trimmed = String(description ?? "").trim();
  if (trimmed.length < 10) return "Description must be at least 10 characters.";
  if (trimmed.length > 1000) return "Description must be 1,000 characters or fewer.";
  return null;
}

export function validatePhotoFile(file) {
  if (!file) return "No file provided.";
  const mime = String(file.type || "").toLowerCase();
  if (!PHOTO_MIMES.has(mime)) {
    return `"${file.name || "File"}" is not a supported image (use JPEG, PNG, or WebP).`;
  }
  if (!Number.isFinite(file.size) || file.size > MAX_PHOTO_BYTES) {
    return `"${file.name || "Photo"}" exceeds the 5 MB photo limit.`;
  }
  return null;
}

export function validateVideoFile(file) {
  if (!file) return "No file provided.";
  const mime = String(file.type || "").toLowerCase();
  if (!VIDEO_MIMES.has(mime)) {
    return `"${file.name || "File"}" is not a supported video (use MP4 or WebM).`;
  }
  if (!Number.isFinite(file.size) || file.size > MAX_VIDEO_BYTES) {
    return `"${file.name || "Video"}" exceeds the 15 MB video limit.`;
  }
  return null;
}

export function validateMediaSelection(incomingFiles, kind, existingCount = 0) {
  const accepted = [];
  const errors = [];
  const limit = kind === "video" ? MAX_VIDEOS : MAX_PHOTOS;
  let slotsLeft = Math.max(0, limit - existingCount);

  for (const file of incomingFiles || []) {
    if (slotsLeft <= 0) {
      errors.push(
        kind === "video"
          ? "Only 1 video may be attached per report."
          : "Up to 3 photos may be attached per report.",
      );
      break;
    }
    const err = kind === "video" ? validateVideoFile(file) : validatePhotoFile(file);
    if (err) {
      errors.push(err);
      continue;
    }
    accepted.push(file);
    slotsLeft--;
  }
  return {accepted, errors};
}

export function reportDateKey(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

export function formatReportId(dateInput, sequence) {
  const dayKey = reportDateKey(dateInput);
  const seq = String(Math.max(1, Math.trunc(sequence))).padStart(4, "0");
  return `C311-${dayKey}-${seq}`;
}

export function nextReportId(existingReports, dateInput = new Date()) {
  const prefix = `C311-${reportDateKey(dateInput)}-`;
  let maxSeq = 0;
  for (const report of existingReports || []) {
    const id = String(report?.id || "");
    if (!id.startsWith(prefix)) continue;
    const tail = Number.parseInt(id.slice(prefix.length), 10);
    if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
  }
  return formatReportId(dateInput, maxSeq + 1);
}

export function canTransitionStatus(oldStatus, newStatus, actorRole = "resident") {
  if (!REPORT_STATUSES.includes(oldStatus) || !REPORT_STATUSES.includes(newStatus)) {
    return false;
  }
  if (oldStatus === newStatus) return false;
  if (actorRole === "resident") {
    return oldStatus === "Submitted" && newStatus === "In Review";
  }
  if (actorRole === "authority") {
    return true;
  }
  return false;
}

export function validateReportDraft({
  category,
  description,
  latitude,
  longitude,
  borough,
}) {
  const errors = {};
  if (!isValidCategory(category)) {
    errors.category = "Select a valid issue category.";
  }
  const descErr = validateDescription(description);
  if (descErr) errors.description = descErr;
  if (!isInsideNycBounds(latitude, longitude)) {
    errors.location = "Location must be inside New York City bounds (lat 40.49–40.92, lng -74.27 to -73.68).";
  }
  if (borough !== undefined && borough !== null && !String(borough).trim()) {
    errors.borough = "Select an approximate borough.";
  }
  return {valid: Object.keys(errors).length === 0, errors};
}
