import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {validateMediaSelection} from "./lib/report-rules.js";
import {SEVERITY_LEVELS} from "./lib/triage.js";
import {activeLlmProvider, generateCivicTriage} from "./services/llm-triage.js";
import {createSqliteAdapter} from "./services/sqlite-adapter.js";
import {createReportsStore} from "./store/reports-store.js";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

const MAX_BODY_BYTES = 28 * 1024 * 1024;

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", chunk => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request payload exceeds limit."), {statusCode: 413}));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Invalid JSON request body."), {statusCode: 400}));
      }
    });
    req.on("error", reject);
  });
}

function safeStaticPath(rootDir, pathname) {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const normalized = path.posix.normalize("/" + rel).slice(1);
  if (
    !normalized ||
    normalized.startsWith(".git") ||
    normalized.startsWith("uploads") ||
    normalized.startsWith(".env") ||
    normalized.endsWith(".db") ||
    normalized.endsWith(".db-wal") ||
    normalized.endsWith(".db-shm")
  ) {
    return null;
  }
  const resolved = path.resolve(rootDir, normalized);
  if (!resolved.startsWith(path.resolve(rootDir))) return null;
  return resolved;
}

export function createApp({
  rootDir = path.dirname(fileURLToPath(import.meta.url)),
  dbPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "data", "city311.db"),
  uploadsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "uploads"),
  env = process.env,
} = {}) {
  const adapter = createSqliteAdapter({dbPath, uploadsDir});
  const store = createReportsStore(adapter);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      const pathname = decodeURIComponent(url.pathname);
      const method = (req.method || "GET").toUpperCase();

      if (method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, {
          ok: true,
          backend: "node-sqlite",
          llmProvider: activeLlmProvider(env),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/uploads") {
        const body = await readJsonBody(req);
        const rawReportId = String(body?.reportId || "").trim();
        if (!/^[a-zA-Z0-9_-]{4,40}$/.test(rawReportId)) {
          sendJson(res, 400, {error: "Invalid reportId for upload."});
          return;
        }
        const incomingMedia = Array.isArray(body?.media) ? body.media : [];
        const imgFiles = [];
        const vidFiles = [];
        const decodedMedia = [];

        for (const item of incomingMedia) {
          const kind = item?.kind === "video" ? "video" : "image";
          const buffer = Buffer.from(String(item?.dataBase64 || ""), "base64");
          const fakeFile = {
            name: String(item?.name || "attachment"),
            type: String(item?.mime || ""),
            size: buffer.length,
          };
          if (kind === "video") vidFiles.push(fakeFile);
          else imgFiles.push(fakeFile);
          decodedMedia.push({
            kind,
            mime: fakeFile.type,
            size: buffer.length,
            name: fakeFile.name,
            buffer,
          });
        }

        const photoCheck = validateMediaSelection(imgFiles, "image", 0);
        const videoCheck = validateMediaSelection(vidFiles, "video", 0);
        const mediaErrors = [...photoCheck.errors, ...videoCheck.errors];
        if (mediaErrors.length) {
          sendJson(res, 400, {error: mediaErrors.join(" ")});
          return;
        }

        const reportDir = path.resolve(uploadsDir, rawReportId);
        if (!reportDir.startsWith(path.resolve(uploadsDir) + path.sep)) {
          sendJson(res, 400, {error: "Invalid upload path."});
          return;
        }
        fs.mkdirSync(reportDir, {recursive: true});

        const MIME_EXT = {
          "image/jpeg": ".jpg",
          "image/png": ".png",
          "image/webp": ".webp",
          "video/mp4": ".mp4",
          "video/webm": ".webm",
        };

        const saved = [];
        let idx = 0;
        for (const item of decodedMedia) {
          idx += 1;
          const ext = MIME_EXT[item.mime.toLowerCase()] || ".bin";
          const fileName = `med_${Date.now()}_${idx}${ext}`;
          const target = path.resolve(reportDir, fileName);
          fs.writeFileSync(target, item.buffer);
          saved.push({
            reportId: rawReportId,
            kind: item.kind,
            mime: item.mime,
            size: item.size,
            name: item.name,
            url: `api/uploads/${rawReportId}/${fileName}`,
          });
        }
        sendJson(res, 201, {media: saved});
        return;
      }

      if (method === "POST" && pathname === "/api/triage/analyze") {
        const body = await readJsonBody(req);
        const report = body?.report;
        if (!report || !report.category || !report.description) {
          sendJson(res, 400, {error: "Report category and description are required for briefing."});
          return;
        }
        const incomingMedia = Array.isArray(body?.media) ? body.media : [];
        const resolvedMedia = incomingMedia.map(item => {
          const rawUrl = String(item?.url || "").replace(/^\/+/, "");
          const match = rawUrl.match(/^api\/uploads\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_.-]+)$/);
          return {
            kind: item?.kind === "video" ? "video" : "image",
            mime: String(item?.mime || ""),
            name: String(item?.name || "attachment"),
            storagePath: match ? `${match[1]}/${match[2]}` : null,
          };
        });
        try {
          const triage = await generateCivicTriage(report, resolvedMedia, env, {
            uploadsDir,
            throwOnProviderError: true,
          });
          sendJson(res, 200, {
            triage,
            geminiAvailable: activeLlmProvider(env) === "gemini",
          });
        } catch (err) {
          sendJson(res, err?.statusCode || 502, {
            error: err?.message || "Could not generate Gemini report briefing.",
          });
        }
        return;
      }

      if (method === "POST" && pathname === "/api/auth/register") {
        const body = await readJsonBody(req);
        try {
          const user = await store.registerResident(body);
          sendJson(res, 201, {user});
        } catch (err) {
          const status = /already registered/i.test(err.message) ? 409 : 400;
          sendJson(res, status, {error: err.message, fields: err.fields || null});
        }
        return;
      }

      if (method === "POST" && pathname === "/api/auth/login") {
        const body = await readJsonBody(req);
        try {
          const user = await store.loginResident(body);
          sendJson(res, 200, {user});
        } catch (err) {
          sendJson(res, 401, {error: err.message});
        }
        return;
      }

      if (method === "GET" && pathname === "/api/reports") {
        const residentId = url.searchParams.get("residentId");
        const reports = residentId
          ? await store.listReportsByResident(residentId)
          : await store.listAllReports();
        sendJson(res, 200, {reports});
        return;
      }

      if (method === "POST" && pathname === "/api/reports") {
        const body = await readJsonBody(req);
        const draft = body?.draft || body || {};
        const incomingMedia = Array.isArray(body?.media) ? body.media : [];

        const imgFiles = [];
        const vidFiles = [];
        const decodedMedia = [];

        for (const item of incomingMedia) {
          const kind = item?.kind === "video" ? "video" : "image";
          const buffer = Buffer.from(String(item?.dataBase64 || ""), "base64");
          const fakeFile = {
            name: String(item?.name || "attachment"),
            type: String(item?.mime || ""),
            size: buffer.length,
          };
          if (kind === "video") vidFiles.push(fakeFile);
          else imgFiles.push(fakeFile);
          decodedMedia.push({
            kind,
            mime: fakeFile.type,
            size: buffer.length,
            name: fakeFile.name,
            buffer,
          });
        }

        const photoCheck = validateMediaSelection(imgFiles, "image", 0);
        const videoCheck = validateMediaSelection(vidFiles, "video", 0);
        const mediaErrors = [...photoCheck.errors, ...videoCheck.errors];
        if (mediaErrors.length) {
          sendJson(res, 400, {error: mediaErrors.join(" ")});
          return;
        }

        try {
          const created = await store.createReport(draft, decodedMedia);
          const triage = await generateCivicTriage(created, decodedMedia, env, {
            uploadsDir,
            throwOnProviderError: false,
          });
          if (triage) {
            created.triage = triage;
            await adapter.putReport(created);
          }
          sendJson(res, 201, {report: created});
        } catch (err) {
          sendJson(res, 400, {error: err.message, fields: err.fields || null});
        }
        return;
      }

      const triageMatch = pathname.match(/^\/api\/reports\/([^/]+)\/triage$/);
      if (method === "POST" && triageMatch) {
        const reportId = triageMatch[1];
        const report = await store.getReport(reportId);
        if (!report) {
          sendJson(res, 404, {error: "Report not found."});
          return;
        }
        const media = await store.getMedia(reportId);
        try {
          const triage = await generateCivicTriage(report, media, env, {
            uploadsDir,
            throwOnProviderError: true,
          });
          report.triage = triage;
          report.updatedAt = new Date().toISOString();
          await adapter.putReport(report);
          sendJson(res, 200, {
            report,
            triage,
            geminiAvailable: activeLlmProvider(env) === "gemini",
          });
        } catch (err) {
          sendJson(res, err?.statusCode || 502, {
            error: err?.message || "Could not generate Gemini report briefing.",
          });
        }
        return;
      }

      const statusMatch = pathname.match(/^\/api\/reports\/([^/]+)\/status$/);
      if ((method === "PATCH" || method === "POST") && statusMatch) {
        const reportId = statusMatch[1];
        const body = await readJsonBody(req);
        const report = await store.getReport(reportId);
        if (!report) {
          sendJson(res, 404, {error: "Report not found."});
          return;
        }

        const actorRole = body?.actorRole === "resident" ? "resident" : "authority";
        const newStatus = body?.status || report.status;
        const assignedAgency = body?.assignedAgency !== undefined ? (body.assignedAgency || null) : report.assignedAgency;
        const priority = body?.priority !== undefined
          ? (SEVERITY_LEVELS.includes(body.priority) ? body.priority : null)
          : report.priority;
        const note = String(body?.note || "").trim();

        try {
          let updated;
          if (newStatus !== report.status) {
            updated = await store.updateStatus(reportId, newStatus, {
              actorRole,
              assignedAgency,
              note: note || `Updated status to ${newStatus}`,
            });
            updated.priority = priority;
            await adapter.putReport(updated);
          } else {
            report.assignedAgency = assignedAgency;
            report.priority = priority;
            await adapter.putReport(report);
            updated = await store.appendTimeline(reportId, {
              actorRole,
              oldStatus: report.status,
              newStatus: report.status,
              assignedAgency,
              note: note || `Updated assignment (${assignedAgency || "Unassigned"}, priority ${priority || "Unset"})`,
            });
          }
          sendJson(res, 200, {report: updated});
        } catch (err) {
          sendJson(res, 400, {error: err.message});
        }
        return;
      }

      const reportDetailMatch = pathname.match(/^\/api\/reports\/([^/]+)$/);
      if (method === "GET" && reportDetailMatch) {
        const report = await store.getReport(reportDetailMatch[1]);
        if (!report) {
          sendJson(res, 404, {error: "Report not found."});
          return;
        }
        sendJson(res, 200, {report});
        return;
      }

      const mediaListMatch = pathname.match(/^\/api\/media\/([^/]+)$/);
      if (method === "GET" && mediaListMatch) {
        const media = await store.getMedia(mediaListMatch[1]);
        sendJson(res, 200, {media});
        return;
      }

      const uploadMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/([^/]+)$/);
      if (method === "GET" && uploadMatch) {
        const reportDir = path.basename(uploadMatch[1]);
        const fileName = path.basename(uploadMatch[2]);
        const target = path.resolve(uploadsDir, reportDir, fileName);
        if (!target.startsWith(path.resolve(uploadsDir)) || !fs.existsSync(target)) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(target).toLowerCase();
        res.writeHead(200, {"Content-Type": MIME_TYPES[ext] || "application/octet-stream"});
        fs.createReadStream(target).pipe(res);
        return;
      }

      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, {error: "Method not allowed."});
        return;
      }

      const filePath = safeStaticPath(rootDir, pathname);
      if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404, {"Content-Type": "text/plain; charset=utf-8"});
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const headers = {"Content-Type": MIME_TYPES[ext] || "application/octet-stream"};
      if (ext === ".html" || ext === ".js" || ext === ".mjs" || ext === ".css") {
        headers["Cache-Control"] = "no-cache, must-revalidate";
      }
      res.writeHead(200, headers);
      if (method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    } catch (error) {
      sendJson(res, error?.statusCode || 500, {error: error?.message || "Server error."});
    }
  });

  return {
    server,
    adapter,
    store,
    close() {
      adapter.db.close();
      return new Promise(resolve => server.close(resolve));
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  try {
    const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".env");
    if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(envPath);
    }
  } catch {
    // Ignore unreadable .env files.
  }
  const host = process.env.HOST || "0.0.0.0";
  const port = Number(process.env.PORT || 3000);
  const {server} = createApp();
  server.listen(port, host, () => {
    console.log(`City311 Connect server listening on http://${host}:${port} (LLM mode: ${activeLlmProvider()})`);
  });
}
