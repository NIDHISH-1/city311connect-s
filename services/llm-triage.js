import fs from "node:fs";
import path from "node:path";
import {GoogleGenAI, Type} from "@google/genai";
import {REPORT_CATEGORIES} from "../lib/report-rules.js";
import {normalizeTriageResult, ruleBasedTriage, SEVERITY_LEVELS} from "../lib/triage.js";

const GEMINI_MODEL = "gemini-4-hydrogen";
const SUPPORTED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS_PER_REQUEST = 3;

const SYSTEM_INSTRUCTION = [
  "You are a senior NYC 311 civic operations analyst preparing a clear, factual briefing for city authorities reviewing a resident-submitted service request.",
  "Your job is to explain three things clearly to the authority officer:",
  "1. What is shown in the uploaded photo(s) (or state clearly if no photos were uploaded or if an image is unclear/unrelated).",
  "2. What the civic problem is, including its practical impact on public safety, mobility, sanitation, or city infrastructure.",
  "3. What priority level (Low, Medium, High, or Urgent) is recommended and WHY that priority level applies.",
  "Ground every statement strictly in the provided resident description, location metadata, and attached photos. Never fabricate addresses, injuries, or hazards that are not present.",
  "Keep each field concise, direct, and operational (1 to 3 sentences per field).",
].join(" ");

const TRIAGE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: "Concise 1-2 sentence executive overview of the report for city authorities.",
    },
    photoAnalysis: {
      type: Type.STRING,
      description:
        "Clear explanation of what is visible in the uploaded photo(s) and how they relate to the resident report. If no photos are attached, state that no photos were uploaded.",
    },
    problemExplanation: {
      type: Type.STRING,
      description:
        "Clear explanation of what the civic problem is, its impact on residents or infrastructure, and what needs attention.",
    },
    priorityRationale: {
      type: Type.STRING,
      description:
        "Clear explanation of why the recommended priority level applies and the suggested dispatch urgency for authorities.",
    },
    suggestedCategory: {
      type: Type.STRING,
      description: "Best matching category from the allowed NYC 311 categories list.",
    },
    suggestedSeverity: {
      type: Type.STRING,
      description: "Recommended priority level: Low, Medium, High, or Urgent.",
    },
    reasons: {
      type: Type.ARRAY,
      items: {type: Type.STRING},
      description: "Up to 4 short factual signals supporting the assessment.",
    },
  },
  required: [
    "summary",
    "photoAnalysis",
    "problemExplanation",
    "priorityRationale",
    "suggestedCategory",
    "suggestedSeverity",
    "reasons",
  ],
};

export function activeLlmProvider(env = process.env) {
  if (env.GEMINI_API_KEY) return "gemini";
  if (env.OPENAI_API_KEY) return "openai";
  return "rule-based";
}

function createGeminiClient(apiKey) {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function loadMediaParts(mediaItems, uploadsDir) {
  const imageParts = [];
  const imageNames = [];
  const videoNames = [];
  const list = Array.isArray(mediaItems) ? mediaItems : [];
  const resolvedUploadsDir = uploadsDir ? path.resolve(uploadsDir) : null;

  for (const item of list) {
    if (!item) continue;
    const name = String(item.name || "attachment");
    if (item.kind === "video") {
      videoNames.push(name);
      continue;
    }
    if (imageParts.length >= MAX_PHOTOS_PER_REQUEST) continue;
    const mime = String(item.mime || "").toLowerCase();
    if (!SUPPORTED_IMAGE_MIMES.has(mime)) continue;

    let buffer = null;
    if (Buffer.isBuffer(item.buffer)) {
      buffer = item.buffer;
    } else if (item.storagePath && resolvedUploadsDir) {
      const candidate = path.resolve(resolvedUploadsDir, item.storagePath);
      if (candidate.startsWith(resolvedUploadsDir + path.sep) && fs.existsSync(candidate)) {
        try {
          buffer = fs.readFileSync(candidate);
        } catch {
          buffer = null;
        }
      }
    }

    if (!buffer || buffer.length === 0 || buffer.length > MAX_INLINE_IMAGE_BYTES) continue;
    imageParts.push({
      inlineData: {
        mimeType: mime,
        data: buffer.toString("base64"),
      },
    });
    imageNames.push(name);
  }

  return {imageParts, imageNames, videoNames};
}

function buildPrompt(report, {imageNames = [], videoNames = [], totalMediaCount = 0} = {}) {
  const categories = REPORT_CATEGORIES.map(c => c.label).join(", ");
  const severities = SEVERITY_LEVELS.join(", ");
  const photoLine = imageNames.length
    ? `${imageNames.length} uploaded photo(s) attached inline (${imageNames.join(", ")}). Inspect each photo carefully and explain what it shows.`
    : "No photos were uploaded with this report.";
  const videoLine = videoNames.length
    ? `${videoNames.length} short video file(s) attached (${videoNames.join(", ")}).`
    : "No videos attached.";

  return [
    "Analyze this resident-submitted NYC 311 civic report for an authority operations coordinator.",
    `Allowed categories for suggestedCategory: ${categories}`,
    `Allowed values for suggestedSeverity: ${severities}`,
    "",
    `Report ID: ${report.id || "Pending"}`,
    `Resident-selected category: ${report.category || "Other"}`,
    `Borough: ${report.borough || "Unknown"}`,
    `Street / landmark: ${report.addressLabel || "None provided"}`,
    `Coordinates: ${Number.isFinite(report.latitude) && Number.isFinite(report.longitude) ? `${report.latitude}, ${report.longitude}` : "Unavailable"}`,
    `Total attachments: ${totalMediaCount}`,
    `Photos: ${photoLine}`,
    `Videos: ${videoLine}`,
    `Resident description: ${report.description || ""}`,
  ].join("\n");
}

function extractJsonObject(text) {
  const cleaned = String(text || "").trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function mapGeminiError(error) {
  const rawMessage = String(error?.message || "Gemini analysis failed.");
  const status = Number(error?.status || error?.statusCode || 0);

  if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(rawMessage)) {
    return Object.assign(
      new Error("Gemini analysis service authentication failed."),
      {statusCode: 403},
    );
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(rawMessage)) {
    return Object.assign(
      new Error("Gemini analysis is temporarily rate-limited. Please retry in a moment."),
      {statusCode: 429},
    );
  }
  if (status === 404 || /NOT_FOUND/i.test(rawMessage)) {
    return Object.assign(
      new Error("Gemini analysis model is temporarily unavailable."),
      {statusCode: 502},
    );
  }
  return Object.assign(
    new Error(`Gemini analysis failed: ${rawMessage}`),
    {statusCode: status >= 400 && status < 600 ? status : 502},
  );
}

function isRetryableGeminiError(error) {
  const status = Number(error?.status || error?.statusCode || 0);
  const msg = String(error?.message || "");
  return status === 429 || status === 500 || status === 503 || /ECONNRESET|ETIMEDOUT|fetch failed|UNAVAILABLE/i.test(msg);
}

async function sleep(ms) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function runGeminiAnalysis(report, mediaInfo, env) {
  const ai = createGeminiClient(env.GEMINI_API_KEY);
  const textPart = {text: buildPrompt(report, mediaInfo)};
  const parts = [...mediaInfo.imageParts, textPart];

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: {parts},
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: TRIAGE_RESPONSE_SCHEMA,
        },
      });
      const parsed = extractJsonObject(response.text);
      if (!parsed) {
        throw Object.assign(new Error("Gemini returned an unreadable response format."), {statusCode: 502});
      }
      return normalizeTriageResult(
        parsed,
        report,
        "llm-gemini",
        "Gemini AI briefing — requires human authority verification.",
        {analyzedPhotoCount: mediaInfo.imageParts.length},
      );
    } catch (error) {
      lastError = error;
      if (attempt < 2 && isRetryableGeminiError(error)) {
        await sleep(400 * (2 ** attempt));
        continue;
      }
      throw mapGeminiError(error);
    }
  }
  throw mapGeminiError(lastError);
}

export async function generateCivicTriage(
  report,
  mediaOrCount = 0,
  env = process.env,
  {uploadsDir = null, throwOnProviderError = false} = {},
) {
  const mediaItems = Array.isArray(mediaOrCount) ? mediaOrCount : [];
  const totalMediaCount = Array.isArray(mediaOrCount) ? mediaOrCount.length : Number(mediaOrCount || 0);
  const provider = activeLlmProvider(env);

  if (provider === "rule-based") {
    return ruleBasedTriage(report, totalMediaCount);
  }

  const mediaInfo = {
    ...loadMediaParts(mediaItems, uploadsDir),
    totalMediaCount,
  };

  if (provider === "gemini") {
    try {
      return await runGeminiAnalysis(report, mediaInfo, env);
    } catch (error) {
      if (throwOnProviderError) throw error;
      return null;
    }
  }

  if (provider === "openai") {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: {type: "json_object"},
          messages: [
            {role: "system", content: SYSTEM_INSTRUCTION},
            {role: "user", content: buildPrompt(report, mediaInfo)},
          ],
        }),
      });
      if (!res.ok) throw Object.assign(new Error(`OpenAI HTTP ${res.status}`), {statusCode: 502});
      const payload = await res.json();
      const text = payload?.choices?.[0]?.message?.content || "";
      const parsed = extractJsonObject(text);
      if (parsed) {
        return normalizeTriageResult(
          parsed,
          report,
          "llm-openai",
          "AI-assisted briefing — requires human authority verification.",
        );
      }
    } catch (error) {
      if (throwOnProviderError) throw error;
      return null;
    }
  }

  return ruleBasedTriage(report, totalMediaCount);
}
