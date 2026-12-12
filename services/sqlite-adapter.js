import fs from "node:fs";
import path from "node:path";
import {DatabaseSync} from "node:sqlite";

function safeFilename(name) {
  return String(name || "attachment")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+/, "")
    .slice(0, 80) || "file";
}

export function createSqliteAdapter({
  dbPath = path.resolve("data", "city311.db"),
  uploadsDir = path.resolve("uploads"),
} = {}) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), {recursive: true});
  }
  fs.mkdirSync(uploadsDir, {recursive: true});

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      email_lower TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      resident_id TEXT NOT NULL,
      resident_name TEXT NOT NULL,
      category TEXT NOT NULL,
      suggested_agency TEXT,
      description TEXT NOT NULL,
      borough TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      address_label TEXT NOT NULL,
      status TEXT NOT NULL,
      assigned_agency TEXT,
      priority TEXT,
      triage_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      timeline_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      name TEXT NOT NULL,
      storage_path TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reports_resident ON reports(resident_id);
    CREATE INDEX IF NOT EXISTS idx_media_report ON media(report_id);
  `);

  function rowToUser(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      emailLower: row.email_lower,
      passwordHash: row.password_hash,
      salt: row.salt,
      createdAt: row.created_at,
    };
  }

  function rowToReport(row) {
    if (!row) return null;
    return {
      id: row.id,
      residentId: row.resident_id,
      residentName: row.resident_name,
      category: row.category,
      suggestedAgency: row.suggested_agency,
      description: row.description,
      borough: row.borough,
      latitude: row.latitude,
      longitude: row.longitude,
      addressLabel: row.address_label,
      status: row.status,
      assignedAgency: row.assigned_agency,
      priority: row.priority,
      triage: row.triage_json ? JSON.parse(row.triage_json) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      timeline: row.timeline_json ? JSON.parse(row.timeline_json) : [],
      mediaCount: Number(row.media_count ?? 0),
    };
  }

  return {
    db,
    uploadsDir,

    async getUserByEmail(emailLower) {
      const stmt = db.prepare("SELECT * FROM users WHERE email_lower = ?");
      return rowToUser(stmt.get(emailLower));
    },

    async putUser(user) {
      const existing = db.prepare("SELECT id FROM users WHERE email_lower = ?").get(user.emailLower);
      if (existing && existing.id !== user.id) {
        throw new Error("An account with this email is already registered.");
      }
      const stmt = db.prepare(`
        INSERT INTO users (id, name, email, email_lower, password_hash, salt, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          email = excluded.email,
          email_lower = excluded.email_lower,
          password_hash = excluded.password_hash,
          salt = excluded.salt
      `);
      stmt.run(
        user.id,
        user.name,
        user.email,
        user.emailLower,
        user.passwordHash,
        user.salt,
        user.createdAt,
      );
      return {...user};
    },

    async getReport(id) {
      const stmt = db.prepare(`
        SELECT r.*, (SELECT COUNT(*) FROM media m WHERE m.report_id = r.id) AS media_count
        FROM reports r
        WHERE r.id = ?
      `);
      return rowToReport(stmt.get(id));
    },

    async putReport(report) {
      const stmt = db.prepare(`
        INSERT INTO reports (
          id, resident_id, resident_name, category, suggested_agency, description,
          borough, latitude, longitude, address_label, status, assigned_agency,
          priority, triage_json, created_at, updated_at, timeline_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          assigned_agency = excluded.assigned_agency,
          priority = excluded.priority,
          triage_json = excluded.triage_json,
          updated_at = excluded.updated_at,
          timeline_json = excluded.timeline_json
      `);
      stmt.run(
        report.id,
        report.residentId,
        report.residentName,
        report.category,
        report.suggestedAgency ?? null,
        report.description,
        report.borough,
        report.latitude,
        report.longitude,
        report.addressLabel ?? "",
        report.status,
        report.assignedAgency ?? null,
        report.priority ?? null,
        report.triage ? JSON.stringify(report.triage) : null,
        report.createdAt,
        report.updatedAt,
        JSON.stringify(report.timeline || []),
      );
      return structuredClone(report);
    },

    async getAllReports() {
      const rows = db.prepare(`
        SELECT r.*, (SELECT COUNT(*) FROM media m WHERE m.report_id = r.id) AS media_count
        FROM reports r
      `).all();
      return rows.map(rowToReport);
    },

    async putMedia(item) {
      const reportFolder = path.join(uploadsDir, item.reportId);
      fs.mkdirSync(reportFolder, {recursive: true});
      const storedName = `${item.id}-${safeFilename(item.name)}`;
      const fullPath = path.join(reportFolder, storedName);

      if (item.buffer) {
        fs.writeFileSync(fullPath, item.buffer);
      } else if (item.blob && typeof item.blob.arrayBuffer === "function") {
        const arr = Buffer.from(await item.blob.arrayBuffer());
        fs.writeFileSync(fullPath, arr);
      }

      const relPath = `${item.reportId}/${storedName}`;
      const stmt = db.prepare(`
        INSERT INTO media (id, report_id, kind, mime, size, name, storage_path)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(item.id, item.reportId, item.kind, item.mime, item.size, item.name, relPath);
      return {
        id: item.id,
        reportId: item.reportId,
        kind: item.kind,
        mime: item.mime,
        size: item.size,
        name: item.name,
        storagePath: relPath,
        url: `/api/uploads/${encodeURIComponent(item.reportId)}/${encodeURIComponent(storedName)}`,
      };
    },

    async getMediaByReport(reportId) {
      const rows = db.prepare("SELECT * FROM media WHERE report_id = ?").all(reportId);
      return rows.map(row => ({
        id: row.id,
        reportId: row.report_id,
        kind: row.kind,
        mime: row.mime,
        size: row.size,
        name: row.name,
        storagePath: row.storage_path,
        url: `/api/uploads/${row.storage_path.split("/").map(encodeURIComponent).join("/")}`,
      }));
    },
    close() {
      db.close();
    },
  };
}
