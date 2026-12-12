import {
  canTransitionStatus,
  categoryToAgency,
  nearestBorough,
  nextReportId,
  validateReportDraft,
  validateResidentRegistration,
} from "../lib/report-rules.js";
import {ruleBasedTriage, SEVERITY_LEVELS} from "../lib/triage.js";

const DB_NAME = "city311";
const DB_VERSION = 1;
const STORE_USERS = "users";
const STORE_REPORTS = "reports";
const STORE_MEDIA = "media";

export const RESIDENT_SESSION_KEY = "city311_resident_session";
const PBKDF2_ITERATIONS = 150000;

function bytesToHex(bytes) {
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function getCrypto() {
  const c = globalThis.crypto;
  if (!c?.subtle || !c?.getRandomValues) {
    throw new Error("WebCrypto PBKDF2 is unavailable in this environment.");
  }
  return c;
}

export async function hashPassword(password, saltHex = null) {
  const cryptoApi = getCrypto();
  const saltBytes = saltHex ? hexToBytes(saltHex) : cryptoApi.getRandomValues(new Uint8Array(16));
  const usedSaltHex = saltHex || bytesToHex(saltBytes);
  const keyMaterial = await cryptoApi.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(password)),
    {name: "PBKDF2"},
    false,
    ["deriveBits"],
  );
  const derived = await cryptoApi.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256,
  );
  return {
    salt: usedSaltHex,
    passwordHash: bytesToHex(new Uint8Array(derived)),
  };
}

export function createMemoryAdapter() {
  const users = new Map();
  const reports = new Map();
  const media = new Map();
  return {
    async getUserByEmail(emailLower) {
      for (const user of users.values()) {
        if (user.emailLower === emailLower) return {...user};
      }
      return null;
    },
    async putUser(user) {
      for (const existing of users.values()) {
        if (existing.emailLower === user.emailLower && existing.id !== user.id) {
          throw new Error("An account with this email already exists.");
        }
      }
      users.set(user.id, {...user});
      return {...user};
    },
    async getReport(id) {
      const rec = reports.get(id);
      return rec ? structuredClone(rec) : null;
    },
    async putReport(report) {
      reports.set(report.id, structuredClone(report));
      return structuredClone(report);
    },
    async getAllReports() {
      return [...reports.values()].map(rec => structuredClone(rec));
    },
    async putMedia(item) {
      media.set(item.id, {...item});
      return {...item};
    },
    async getMediaByReport(reportId) {
      const items = [];
      for (const item of media.values()) {
        if (item.reportId === reportId) items.push({...item});
      }
      return items;
    },
  };
}

function openCity311Db() {
  return new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) {
      reject(new Error("IndexedDB is not supported in this browser."));
      return;
    }
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_USERS)) {
        const usersStore = db.createObjectStore(STORE_USERS, {keyPath: "id"});
        usersStore.createIndex("emailLower", "emailLower", {unique: true});
      }
      if (!db.objectStoreNames.contains(STORE_REPORTS)) {
        const reportsStore = db.createObjectStore(STORE_REPORTS, {keyPath: "id"});
        reportsStore.createIndex("residentId", "residentId", {unique: false});
        reportsStore.createIndex("createdAt", "createdAt", {unique: false});
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        const mediaStore = db.createObjectStore(STORE_MEDIA, {keyPath: "id"});
        mediaStore.createIndex("reportId", "reportId", {unique: false});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Could not open browser database."));
  });
}

function txRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB request failed."));
  });
}

export function createIndexedDbAdapter() {
  let dbPromise = null;
  const getDb = () => {
    if (!dbPromise) dbPromise = openCity311Db();
    return dbPromise;
  };
  return {
    async getUserByEmail(emailLower) {
      const db = await getDb();
      const tx = db.transaction(STORE_USERS, "readonly");
      const idx = tx.objectStore(STORE_USERS).index("emailLower");
      return (await txRequest(idx.get(emailLower))) || null;
    },
    async putUser(user) {
      const db = await getDb();
      const tx = db.transaction(STORE_USERS, "readwrite");
      await txRequest(tx.objectStore(STORE_USERS).put(user));
      return user;
    },
    async getReport(id) {
      const db = await getDb();
      const tx = db.transaction(STORE_REPORTS, "readonly");
      return (await txRequest(tx.objectStore(STORE_REPORTS).get(id))) || null;
    },
    async putReport(report) {
      const db = await getDb();
      const tx = db.transaction(STORE_REPORTS, "readwrite");
      await txRequest(tx.objectStore(STORE_REPORTS).put(report));
      return report;
    },
    async getAllReports() {
      const db = await getDb();
      const tx = db.transaction(STORE_REPORTS, "readonly");
      return (await txRequest(tx.objectStore(STORE_REPORTS).getAll())) || [];
    },
    async putMedia(item) {
      const db = await getDb();
      const tx = db.transaction(STORE_MEDIA, "readwrite");
      await txRequest(tx.objectStore(STORE_MEDIA).put(item));
      return item;
    },
    async getMediaByReport(reportId) {
      const db = await getDb();
      const tx = db.transaction(STORE_MEDIA, "readonly");
      const idx = tx.objectStore(STORE_MEDIA).index("reportId");
      return (await txRequest(idx.getAll(reportId))) || [];
    },
  };
}

function sortNewest(reports) {
  return [...reports].sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt)) ||
    String(b.id).localeCompare(String(a.id)),
  );
}

function randomId(prefix) {
  const bytes = getCrypto().getRandomValues(new Uint8Array(8));
  return `${prefix}-${bytesToHex(bytes)}`;
}

export function createReportsStore(adapter = createIndexedDbAdapter()) {
  async function registerResident({name, email, password, confirmPassword}) {
    const check = validateResidentRegistration({name, email, password, confirmPassword});
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0];
      const err = new Error(firstError);
      err.fields = check.errors;
      throw err;
    }
    const cleanEmail = String(email).trim();
    const emailLower = cleanEmail.toLowerCase();
    const existing = await adapter.getUserByEmail(emailLower);
    if (existing) {
      const err = new Error("An account with this email is already registered.");
      err.fields = {email: err.message};
      throw err;
    }
    const {salt, passwordHash} = await hashPassword(password);
    const user = {
      id: randomId("res"),
      name: String(name).trim(),
      email: cleanEmail,
      emailLower,
      passwordHash,
      salt,
      createdAt: new Date().toISOString(),
    };
    await adapter.putUser(user);
    return {userId: user.id, name: user.name, email: user.email, createdAt: user.createdAt};
  }

  async function loginResident({email, password}) {
    const cleanEmail = String(email ?? "").trim().toLowerCase();
    if (!cleanEmail || !password) {
      throw new Error("Enter your email and password.");
    }
    const user = await adapter.getUserByEmail(cleanEmail);
    if (!user) {
      throw new Error("Invalid email or password.");
    }
    const {passwordHash} = await hashPassword(password, user.salt);
    if (passwordHash !== user.passwordHash) {
      throw new Error("Invalid email or password.");
    }
    return {userId: user.id, name: user.name, email: user.email};
  }

  async function createReport(draft, mediaItems = [], now = new Date()) {
    const lat = Number(draft.latitude);
    const lng = Number(draft.longitude);
    const borough = String(draft.borough || nearestBorough(lat, lng)).trim().toUpperCase();
    const validation = validateReportDraft({
      category: draft.category,
      description: draft.description,
      latitude: lat,
      longitude: lng,
      borough,
    });
    if (!validation.valid) {
      const first = Object.values(validation.errors)[0];
      const err = new Error(first);
      err.fields = validation.errors;
      throw err;
    }

    const existing = await adapter.getAllReports();
    const id = nextReportId(existing, now);
    const createdAt = (now instanceof Date ? now : new Date(now)).toISOString();
    const report = {
      id,
      residentId: draft.residentId,
      residentName: String(draft.residentName || "").trim(),
      category: draft.category,
      suggestedAgency: categoryToAgency(draft.category),
      description: String(draft.description).trim(),
      borough,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
      addressLabel: String(draft.addressLabel || "").trim(),
      status: "Submitted",
      assignedAgency: null,
      priority: null,
      triage: null,
      createdAt,
      updatedAt: createdAt,
      timeline: [
        {
          at: createdAt,
          actorRole: "resident",
          oldStatus: null,
          newStatus: "Submitted",
          assignedAgency: null,
          note: "Report submitted",
        },
      ],
    };
    await adapter.putReport(report);

    for (const item of mediaItems || []) {
      await adapter.putMedia({
        id: randomId("med"),
        reportId: id,
        kind: item.kind,
        mime: item.mime || item.blob?.type || "",
        size: Number(item.size ?? item.blob?.size ?? 0),
        name: String(item.name || "attachment"),
        blob: item.blob,
        buffer: item.buffer,
      });
    }
    return report;
  }

  async function getReport(reportId) {
    return adapter.getReport(reportId);
  }

  async function listReportsByResident(residentId) {
    const all = await adapter.getAllReports();
    return sortNewest(all.filter(report => report.residentId === residentId));
  }

  async function listAllReports() {
    return sortNewest(await adapter.getAllReports());
  }

  async function getMedia(reportId) {
    return adapter.getMediaByReport(reportId);
  }

  async function appendTimeline(reportId, entry) {
    const report = await adapter.getReport(reportId);
    if (!report) throw new Error(`Report not found: ${reportId}`);
    const at = entry.at || new Date().toISOString();
    const nextEntry = {
      at,
      actorRole: entry.actorRole || "resident",
      oldStatus: entry.oldStatus ?? report.status,
      newStatus: entry.newStatus ?? report.status,
      assignedAgency: entry.assignedAgency !== undefined ? entry.assignedAgency : report.assignedAgency,
      note: String(entry.note || "").trim(),
    };
    report.timeline = [...(report.timeline || []), nextEntry];
    report.updatedAt = at;
    return adapter.putReport(report);
  }

  async function updateStatus(reportId, newStatus, {
    actorRole = "resident",
    assignedAgency = undefined,
    note = "",
    at = new Date().toISOString(),
  } = {}) {
    const report = await adapter.getReport(reportId);
    if (!report) throw new Error(`Report not found: ${reportId}`);
    if (!canTransitionStatus(report.status, newStatus, actorRole)) {
      throw new Error(`Invalid status transition from ${report.status} to ${newStatus} for ${actorRole}.`);
    }
    const oldStatus = report.status;
    report.status = newStatus;
    if (assignedAgency !== undefined) report.assignedAgency = assignedAgency;
    report.updatedAt = at;
    report.timeline = [
      ...(report.timeline || []),
      {
        at,
        actorRole,
        oldStatus,
        newStatus,
        assignedAgency: report.assignedAgency,
        note: String(note || `Status updated to ${newStatus}`).trim(),
      },
    ];
    return adapter.putReport(report);
  }

  async function runReportTriage(reportId) {
    const report = await adapter.getReport(reportId);
    if (!report) throw new Error(`Report not found: ${reportId}`);
    const media = await adapter.getMediaByReport(reportId);
    report.triage = ruleBasedTriage(report, media.length);
    report.updatedAt = new Date().toISOString();
    return adapter.putReport(report);
  }

  async function updateAuthorityReport(reportId, {
    status = undefined,
    assignedAgency = undefined,
    priority = undefined,
    note = "",
    at = new Date().toISOString(),
  } = {}) {
    const report = await adapter.getReport(reportId);
    if (!report) throw new Error(`Report not found: ${reportId}`);
    const nextStatus = status || report.status;
    const nextAgency = assignedAgency !== undefined ? (assignedAgency || null) : report.assignedAgency;
    const nextPriority = priority !== undefined
      ? (SEVERITY_LEVELS.includes(priority) ? priority : null)
      : report.priority;

    if (nextStatus !== report.status) {
      const updated = await updateStatus(reportId, nextStatus, {
        actorRole: "authority",
        assignedAgency: nextAgency,
        note: note || `Updated status to ${nextStatus}`,
        at,
      });
      updated.priority = nextPriority;
      return adapter.putReport(updated);
    }

    report.assignedAgency = nextAgency;
    report.priority = nextPriority;
    await adapter.putReport(report);
    return appendTimeline(reportId, {
      at,
      actorRole: "authority",
      oldStatus: report.status,
      newStatus: report.status,
      assignedAgency: nextAgency,
      note: note || `Updated assignment (${nextAgency || "Unassigned"}, priority ${nextPriority || "Unset"})`,
    });
  }

  return {
    registerResident,
    loginResident,
    createReport,
    getReport,
    listReportsByResident,
    listAllReports,
    getMedia,
    appendTimeline,
    updateStatus,
    runReportTriage,
    updateAuthorityReport,
  };
}

async function blobToBase64(blob) {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: {"Content-Type": "application/json", ...(options.headers || {})},
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status}).`);
    if (data.fields) err.fields = data.fields;
    throw err;
  }
  return data;
}

function createHttpStore() {
  return {
    async registerResident(payload) {
      const data = await apiFetch("api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return data.user;
    },
    async loginResident(payload) {
      const data = await apiFetch("api/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return data.user;
    },
    async createReport(draft, mediaItems = []) {
      const media = [];
      for (const item of mediaItems || []) {
        const dataBase64 = item.blob ? await blobToBase64(item.blob) : "";
        media.push({
          kind: item.kind,
          mime: item.mime || item.blob?.type || "",
          size: Number(item.size ?? item.blob?.size ?? 0),
          name: item.name || "attachment",
          dataBase64,
        });
      }
      const data = await apiFetch("api/reports", {
        method: "POST",
        body: JSON.stringify({draft, media}),
      });
      return data.report;
    },
    async getReport(reportId) {
      const data = await apiFetch(`api/reports/${encodeURIComponent(reportId)}`);
      return data.report;
    },
    async listReportsByResident(residentId) {
      const data = await apiFetch(`api/reports?residentId=${encodeURIComponent(residentId)}`);
      return data.reports || [];
    },
    async listAllReports() {
      const data = await apiFetch("api/reports");
      return data.reports || [];
    },
    async getMedia(reportId) {
      const data = await apiFetch(`api/media/${encodeURIComponent(reportId)}`);
      return (data.media || []).map(item => ({
        ...item,
        url: item.url ? item.url.replace(/^\//, "") : "",
      }));
    },
    async appendTimeline(reportId, entry) {
      const data = await apiFetch(`api/reports/${encodeURIComponent(reportId)}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          actorRole: entry.actorRole || "authority",
          note: entry.note,
          assignedAgency: entry.assignedAgency,
        }),
      });
      return data.report;
    },
    async updateStatus(reportId, newStatus, opts = {}) {
      const data = await apiFetch(`api/reports/${encodeURIComponent(reportId)}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: newStatus,
          actorRole: opts.actorRole || "resident",
          assignedAgency: opts.assignedAgency,
          priority: opts.priority,
          note: opts.note,
        }),
      });
      return data.report;
    },
    async runReportTriage(reportId) {
      const data = await apiFetch(`api/reports/${encodeURIComponent(reportId)}/triage`, {
        method: "POST",
      });
      return data.report;
    },
    async updateAuthorityReport(reportId, patch) {
      const data = await apiFetch(`api/reports/${encodeURIComponent(reportId)}/status`, {
        method: "PATCH",
        body: JSON.stringify({...patch, actorRole: "authority"}),
      });
      return data.report;
    },
  };
}

let resolvedModePromise = null;
export async function getBackendStatus() {
  if (!resolvedModePromise) {
    resolvedModePromise = (async () => {
      if (typeof fetch !== "function" || typeof location === "undefined" || !String(location.protocol).startsWith("http")) {
        return {mode: "indexeddb", llmProvider: "rule-based"};
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 900);
        const res = await fetch("api/health", {signal: controller.signal, cache: "no-store"});
        clearTimeout(timer);
        if (res.ok) {
          const health = await res.json();
          if (health?.backend === "node-sqlite") {
            return {mode: "node-sqlite", llmProvider: health.llmProvider || "rule-based"};
          }
        }
      } catch {
        // Static hosting (GitHub Pages or python -m http.server) -> fallback gracefully to IndexedDB.
      }
      return {mode: "indexeddb", llmProvider: "rule-based"};
    })();
  }
  return resolvedModePromise;
}

let defaultIndexedStore = null;
const defaultHttpStore = createHttpStore();
async function getActiveStore() {
  const status = await getBackendStatus();
  if (status.mode === "node-sqlite") return defaultHttpStore;
  if (!defaultIndexedStore) defaultIndexedStore = createReportsStore();
  return defaultIndexedStore;
}

export const registerResident = async (...args) => (await getActiveStore()).registerResident(...args);
export const loginResident = async (...args) => (await getActiveStore()).loginResident(...args);
export const createReport = async (...args) => (await getActiveStore()).createReport(...args);
export const getReport = async (...args) => (await getActiveStore()).getReport(...args);
export const listReportsByResident = async (...args) => (await getActiveStore()).listReportsByResident(...args);
export const listAllReports = async (...args) => (await getActiveStore()).listAllReports(...args);
export const getMedia = async (...args) => (await getActiveStore()).getMedia(...args);
export const appendTimeline = async (...args) => (await getActiveStore()).appendTimeline(...args);
export const updateStatus = async (...args) => (await getActiveStore()).updateStatus(...args);
export const runReportTriage = async (...args) => (await getActiveStore()).runReportTriage(...args);
export const updateAuthorityReport = async (...args) => (await getActiveStore()).updateAuthorityReport(...args);

export function getResidentSession() {
  try {
    const raw = globalThis.sessionStorage?.getItem(RESIDENT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.userId && parsed.email) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function setResidentSession(session) {
  try {
    globalThis.sessionStorage?.setItem(RESIDENT_SESSION_KEY, JSON.stringify({
      userId: session.userId,
      name: session.name,
      email: session.email,
    }));
  } catch {
    // Ignore storage errors cleanly.
  }
}

export function clearResidentSession() {
  try {
    globalThis.sessionStorage?.removeItem(RESIDENT_SESSION_KEY);
  } catch {
    // Ignore storage errors cleanly.
  }
}
