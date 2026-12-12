import {initializeApp, getApps, getApp} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js";
import {
  categoryToAgency,
  nearestBorough,
  reportDateKey,
  validateReportDraft,
} from "../lib/report-rules.js";
import {SEVERITY_LEVELS} from "../lib/triage.js";

export const BOOTSTRAP_AUTHORITY_EMAIL = "kushwahnidhish@gmail.com";

export const OperationType = Object.freeze({
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
});

let firebaseInitPromise = null;
let cachedServices = null;
let connectionTested = false;

async function loadFirebaseConfig() {
  const res = await fetch("/firebase-applet-config.json", {cache: "no-cache"});
  if (!res.ok) {
    throw new Error(`Could not load Firebase configuration (${res.status}).`);
  }
  const cfg = await res.json();
  if (!cfg || !cfg.projectId || !cfg.firestoreDatabaseId) {
    throw new Error("Incomplete Firebase configuration in firebase-applet-config.json.");
  }
  return cfg;
}

export async function getFirebaseServices() {
  if (cachedServices) return cachedServices;
  if (!firebaseInitPromise) {
    firebaseInitPromise = (async () => {
      const cfg = await loadFirebaseConfig();
      const app = getApps().length ? getApp() : initializeApp(cfg);
      // CRITICAL: Pass firestoreDatabaseId explicitly — never rely on '(default)'.
      const db = getFirestore(app, cfg.firestoreDatabaseId);
      const auth = getAuth(app);
      const googleProvider = new GoogleAuthProvider();
      googleProvider.setCustomParameters({prompt: "select_account"});
      cachedServices = {app, db, auth, googleProvider, config: cfg};

      if (!connectionTested && typeof window !== "undefined") {
        connectionTested = true;
        testConnection(db);
      }
      return cachedServices;
    })();
  }
  return firebaseInitPromise;
}

async function testConnection(db) {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

export function handleFirestoreError(error, operationType, path) {
  const currentUser = cachedServices?.auth?.currentUser || null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function waitForAuthReady() {
  const {auth} = await getFirebaseServices();
  return new Promise(resolve => {
    const unsubscribe = onAuthStateChanged(auth, user => {
      unsubscribe();
      resolve(user || null);
    });
  });
}

export async function subscribeAuthState(callback) {
  const {auth} = await getFirebaseServices();
  return onAuthStateChanged(auth, user => callback(user || null));
}

function clampString(value, maxLen) {
  return String(value ?? "").trim().slice(0, maxLen);
}

function makeSafeId(prefix) {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

function makeReportId(now = new Date()) {
  const day = reportDateKey(now);
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const tail = [...bytes].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `C311-${day}-${tail}`;
}

export async function checkIsAuthority(user) {
  if (!user || !user.emailVerified) return false;
  const email = String(user.email || "").trim().toLowerCase();
  if (email === BOOTSTRAP_AUTHORITY_EMAIL) return true;
  const {db} = await getFirebaseServices();
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, "admins", user.uid));
    return snap.exists();
  } catch (error) {
    // Permission denied means user is not an admin allowlist member; only escalate unexpected errors.
    if (error?.code === "permission-denied") return false;
    handleFirestoreError(error, OperationType.GET, path);
    return false;
  }
}

export async function syncUserProfile(user, isAuthorityUser) {
  if (!user || !user.uid || !user.emailVerified) return null;
  const {db} = await getFirebaseServices();
  const uid = user.uid;
  const displayName = clampString(user.displayName || user.email?.split("@")[0] || "City311 User", 80) || "City311 User";
  const email = clampString(user.email || "", 160);
  const role = isAuthorityUser ? "authority" : "resident";

  const userRef = doc(db, "users", uid);
  const privateRef = doc(db, "users", uid, "private", "info");

  let existingProfile = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) existingProfile = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  if (!existingProfile) {
    try {
      const batch = writeBatch(db);
      batch.set(userRef, {
        uid,
        displayName,
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(privateRef, {
        uid,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
    return {uid, displayName, email, role};
  }

  // Skip no-op writes for quota efficiency
  const needsNameUpdate = existingProfile.displayName !== displayName;
  const needsRoleUpdate = isAuthorityUser && existingProfile.role !== "authority";
  if (needsNameUpdate || needsRoleUpdate) {
    const patch = {displayName, updatedAt: serverTimestamp()};
    if (needsRoleUpdate) patch.role = "authority";
    try {
      await updateDoc(userRef, patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
  }

  return {
    uid,
    displayName,
    email,
    role: isAuthorityUser ? "authority" : existingProfile.role || "resident",
  };
}

export async function signInWithGoogleForRole(targetRole = "resident") {
  const {auth, googleProvider} = await getFirebaseServices();
  const credential = await signInWithPopup(auth, googleProvider);
  const user = credential.user;
  if (!user || !user.emailVerified) {
    await signOut(auth);
    throw new Error("A verified Google email address is required to sign in.");
  }

  const isAuth = await checkIsAuthority(user);
  if (targetRole === "authority" && !isAuth) {
    await signOut(auth);
    throw new Error(
      `Account ${user.email} is not authorized for the Authority Portal. Sign in with an authorized Authority account or switch to the Resident tab.`,
    );
  }

  const profile = await syncUserProfile(user, isAuth);
  return {
    userId: user.uid,
    name: profile?.displayName || user.displayName || user.email,
    email: user.email,
    role: isAuth ? "authority" : "resident",
    isAuthority: isAuth,
  };
}

export async function signOutFirebase() {
  const {auth} = await getFirebaseServices();
  await signOut(auth);
}

function toIsoTimestamp(value) {
  if (!value) return new Date().toISOString();
  if (typeof value === "string") return value;
  if (typeof value.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return new Date().toISOString();
}

function hydrateReportDoc(data, timeline = []) {
  const hasTriage = Boolean(
    data.triageSummary ||
      data.triagePhotoAnalysis ||
      data.triageProblemExplanation ||
      data.triagePriorityRationale ||
      data.triageSource,
  );
  return {
    id: data.id,
    residentId: data.residentId,
    residentName: data.residentName,
    category: data.category,
    suggestedAgency: data.suggestedAgency || null,
    description: data.description,
    borough: data.borough,
    latitude: Number(data.latitude),
    longitude: Number(data.longitude),
    addressLabel: data.addressLabel || "",
    status: data.status || "Submitted",
    assignedAgency: data.assignedAgency || null,
    priority: data.priority || null,
    mediaCount: Number(data.mediaCount || 0),
    triage: hasTriage
      ? {
          summary: data.triageSummary || "",
          photoAnalysis: data.triagePhotoAnalysis || "",
          problemExplanation: data.triageProblemExplanation || "",
          priorityRationale: data.triagePriorityRationale || "",
          suggestedSeverity: data.triageSeverity || "Medium",
          suggestedCategory: data.triageSuggestedCategory || data.category,
          suggestedAgency: data.triageSuggestedAgency || data.suggestedAgency || null,
          source: data.triageSource || "rule-based",
          analyzedPhotoCount: Number(data.triageAnalyzedPhotoCount || 0),
          disclaimer: data.triageDisclaimer || "",
          reasons: [],
        }
      : null,
    createdAt: toIsoTimestamp(data.createdAt),
    updatedAt: toIsoTimestamp(data.updatedAt),
    timeline,
  };
}

function sortNewest(items) {
  return [...items].sort(
    (a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt)) ||
      String(b.id).localeCompare(String(a.id)),
  );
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

async function uploadMediaFilesToServer(reportId, mediaItems) {
  if (!mediaItems || !mediaItems.length) return [];
  const payload = [];
  for (const item of mediaItems) {
    if (!item?.blob) continue;
    payload.push({
      kind: item.kind === "video" ? "video" : "image",
      mime: item.mime || item.blob.type || "",
      size: Number(item.size ?? item.blob.size ?? 0),
      name: clampString(item.name || "attachment", 180) || "attachment",
      dataBase64: await blobToBase64(item.blob),
    });
  }
  if (!payload.length) return [];

  const res = await fetch("api/uploads", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({reportId, media: payload}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Media upload failed (${res.status}).`);
  }
  return Array.isArray(data.media) ? data.media : [];
}

export async function createFirebaseReport(draft, mediaItems = []) {
  const {auth, db} = await getFirebaseServices();
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error("Sign in with Google to submit a civic report.");
  }

  const lat = Number(draft.latitude);
  const lng = Number(draft.longitude);
  const borough = clampString(draft.borough || nearestBorough(lat, lng), 32).toUpperCase();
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

  const reportId = makeReportId();
  const uploadedMedia = await uploadMediaFilesToServer(reportId, mediaItems);
  const residentName = clampString(draft.residentName || user.displayName || user.email || "Resident", 80) || "Resident";
  const suggestedAgency = clampString(categoryToAgency(draft.category) || "", 24);
  const description = clampString(draft.description, 1000);
  const addressLabel = clampString(draft.addressLabel || "", 140);

  const reportDoc = {
    id: reportId,
    residentId: user.uid,
    residentName,
    category: draft.category,
    suggestedAgency,
    description,
    borough,
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
    addressLabel,
    status: "Submitted",
    assignedAgency: "",
    priority: "",
    mediaCount: Math.min(4, uploadedMedia.length),
    triageSummary: "",
    triagePhotoAnalysis: "",
    triageProblemExplanation: "",
    triagePriorityRationale: "",
    triageSeverity: "",
    triageSuggestedCategory: "",
    triageSuggestedAgency: "",
    triageSource: "",
    triageAnalyzedPhotoCount: 0,
    triageDisclaimer: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const timelineEventId = makeSafeId("evt");
  const timelineDoc = {
    reportId,
    actorId: user.uid,
    actorRole: "resident",
    oldStatus: "",
    newStatus: "Submitted",
    assignedAgency: "",
    note: "Report submitted",
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "reports", reportId), reportDoc);
    batch.set(doc(db, "reports", reportId, "timeline", timelineEventId), timelineDoc);
    for (const item of uploadedMedia) {
      const mediaDocId = makeSafeId("med");
      const cleanUrl = String(item.url || "").replace(/^\/+/, "");
      batch.set(doc(db, "reports", reportId, "media", mediaDocId), {
        reportId,
        ownerId: user.uid,
        kind: item.kind === "video" ? "video" : "image",
        mime: item.mime,
        size: Math.max(1, Math.min(15728640, Number(item.size || 1))),
        name: clampString(item.name || "attachment", 180) || "attachment",
        url: clampString(cleanUrl, 300),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }

  const nowIso = new Date().toISOString();
  return hydrateReportDoc(
    {...reportDoc, createdAt: nowIso, updatedAt: nowIso},
    [{...timelineDoc, at: nowIso}],
  );
}

export async function listFirebaseReportsByResident(uid) {
  const {auth, db} = await getFirebaseServices();
  const effectiveUid = uid || auth.currentUser?.uid;
  if (!effectiveUid) return [];
  const path = "reports";
  try {
    const q = query(
      collection(db, path),
      where("residentId", "==", effectiveUid),
      limit(50),
    );
    const snap = await getDocs(q);
    return sortNewest(snap.docs.map(d => hydrateReportDoc(d.data())));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function listAllFirebaseReports() {
  const {auth, db} = await getFirebaseServices();
  if (!auth.currentUser) return [];
  const path = "reports";
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return sortNewest(snap.docs.map(d => hydrateReportDoc(d.data())));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function getFirebaseReport(reportId) {
  const {db} = await getFirebaseServices();
  const reportPath = `reports/${reportId}`;
  let reportSnap;
  try {
    reportSnap = await getDoc(doc(db, "reports", reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, reportPath);
  }
  if (!reportSnap || !reportSnap.exists()) return null;

  const timelinePath = `reports/${reportId}/timeline`;
  let timeline = [];
  try {
    const tSnap = await getDocs(query(collection(db, "reports", reportId, "timeline"), limit(50)));
    timeline = tSnap.docs
      .map(d => {
        const entry = d.data();
        return {
          at: toIsoTimestamp(entry.createdAt),
          actorRole: entry.actorRole,
          oldStatus: entry.oldStatus || null,
          newStatus: entry.newStatus,
          assignedAgency: entry.assignedAgency || null,
          note: entry.note,
        };
      })
      .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, timelinePath);
  }

  return hydrateReportDoc(reportSnap.data(), timeline);
}

export async function getFirebaseReportMedia(reportId) {
  const {db} = await getFirebaseServices();
  const path = `reports/${reportId}/media`;
  try {
    const snap = await getDocs(query(collection(db, "reports", reportId, "media"), limit(10)));
    return snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        reportId: data.reportId,
        kind: data.kind,
        mime: data.mime,
        size: data.size,
        name: data.name,
        url: String(data.url || "").replace(/^\/+/, ""),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function updateFirebaseAuthorityReport(reportId, {
  status = undefined,
  assignedAgency = undefined,
  priority = undefined,
  note = "",
} = {}) {
  const {auth, db} = await getFirebaseServices();
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error("Sign in as an authorized Authority operator to save updates.");
  }

  const current = await getFirebaseReport(reportId);
  if (!current) throw new Error(`Report not found: ${reportId}`);

  const nextStatus = status || current.status;
  const nextAgency = assignedAgency !== undefined ? clampString(assignedAgency || "", 24) : clampString(current.assignedAgency || "", 24);
  const nextPriority = priority !== undefined
    ? (SEVERITY_LEVELS.includes(priority) ? priority : "")
    : (current.priority || "");
  const cleanNote = clampString(
    note || (nextStatus !== current.status
      ? `Updated status to ${nextStatus}`
      : `Updated assignment (${nextAgency || "Unassigned"}, priority ${nextPriority || "Unset"})`),
    400,
  );

  const eventId = makeSafeId("evt");
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "reports", reportId), {
      status: nextStatus,
      assignedAgency: nextAgency,
      priority: nextPriority,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "reports", reportId, "timeline", eventId), {
      reportId,
      actorId: user.uid,
      actorRole: "authority",
      oldStatus: current.status || "Submitted",
      newStatus: nextStatus,
      assignedAgency: nextAgency,
      note: cleanNote,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }

  return getFirebaseReport(reportId);
}

export async function runFirebaseReportTriage(reportId) {
  const {auth, db} = await getFirebaseServices();
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    throw new Error("Sign in as an authorized Authority operator to run Gemini briefing.");
  }

  const report = await getFirebaseReport(reportId);
  if (!report) throw new Error(`Report not found: ${reportId}`);
  const media = await getFirebaseReportMedia(reportId);

  const res = await fetch("api/triage/analyze", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({report, media}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Could not generate Gemini report briefing (${res.status}).`);
  }

  const t = data.triage || {};
  const triageSource = t.source === "llm-gemini" ? "llm-gemini" : "rule-based";
  const triageSeverity = SEVERITY_LEVELS.includes(t.suggestedSeverity) ? t.suggestedSeverity : "Medium";

  try {
    await updateDoc(doc(db, "reports", reportId), {
      triageSummary: clampString(t.summary || "", 600),
      triagePhotoAnalysis: clampString(t.photoAnalysis || "", 800),
      triageProblemExplanation: clampString(t.problemExplanation || "", 800),
      triagePriorityRationale: clampString(t.priorityRationale || "", 800),
      triageSeverity,
      triageSuggestedCategory: clampString(t.suggestedCategory || report.category || "", 80),
      triageSuggestedAgency: clampString(t.suggestedAgency || "", 24),
      triageSource,
      triageAnalyzedPhotoCount: Math.max(0, Math.min(3, Number(t.analyzedPhotoCount || 0))),
      triageDisclaimer: clampString(t.disclaimer || "", 240),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }

  return getFirebaseReport(reportId);
}
