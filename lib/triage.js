import {categoryToAgency, isValidCategory, REPORT_CATEGORIES} from "./report-rules.js";

export const SEVERITY_LEVELS = ["Low", "Medium", "High", "Urgent"];

const KEYWORD_CATEGORY_RULES = [
  {category: "Heat or hot water", pattern: /\b(heat|hot water|boiler|radiator|freezing|cold apartment)\b/i},
  {category: "Water or sewer", pattern: /\b(water|sewer|hydrant|leak|flood|flooding|drain|pipe|main break)\b/i},
  {category: "Street or pothole", pattern: /\b(pothole|street|sidewalk|curb|crosswalk|traffic light|signal|streetlight|asphalt)\b/i},
  {category: "Tree or park", pattern: /\b(tree|branch|limb|park|stump|playground)\b/i},
  {category: "Missed trash pickup", pattern: /\b(trash|garbage|sanitation|pickup|collection|dumping|litter|rodent|rat)\b/i},
  {category: "Illegal parking", pattern: /\b(parked|parking|blocked driveway|hydrant blocked|double parked)\b/i},
  {category: "Noise", pattern: /\b(noise|loud|music|party|siren|construction noise|banging)\b/i},
  {category: "Building or construction", pattern: /\b(building|scaffold|facade|collapse|elevator|permit|construction)\b/i},
];

const URGENT_PATTERN = /\b(collapsed|collapse|gas leak|sparks|downed wire|live wire|flooding|water main|no heat|elderly|infant|sinkhole|blocked emergency)\b/i;
const HIGH_PATTERN = /\b(danger|hazard|unsafe|broken|leak|blocked|fallen|dark|outage|overflow|severe)\b/i;

export function inferCategoryFromText(text, fallbackCategory = "Other") {
  const input = String(text || "");
  for (const rule of KEYWORD_CATEGORY_RULES) {
    if (rule.pattern.test(input)) return rule.category;
  }
  return isValidCategory(fallbackCategory) ? fallbackCategory : "Other";
}

export function ruleBasedTriage(report, mediaCount = 0) {
  const description = String(report?.description || "").trim();
  const rawCategory = report?.category || "Other";
  const suggestedCategory = rawCategory === "Other"
    ? inferCategoryFromText(`${description} ${report?.addressLabel || ""}`, "Other")
    : rawCategory;
  const suggestedAgency = categoryToAgency(suggestedCategory);

  let suggestedSeverity = "Medium";
  const reasons = [];
  if (URGENT_PATTERN.test(description)) {
    suggestedSeverity = "Urgent";
    reasons.push("urgent hazard keyword in description");
  } else if (HIGH_PATTERN.test(description)) {
    suggestedSeverity = "High";
    reasons.push("safety/disruption keyword in description");
  } else if (suggestedCategory === "Noise" || suggestedCategory === "Illegal parking" || suggestedCategory === "Other") {
    suggestedSeverity = "Low";
    reasons.push("standard non-structural category");
  } else {
    reasons.push("standard infrastructure/housing category");
  }

  if (mediaCount > 0) reasons.push(`${mediaCount} attachment${mediaCount === 1 ? "" : "s"} provided`);

  const snippet = description.length > 115 ? description.slice(0, 112).trimEnd() + "..." : description;
  const place = report?.addressLabel
    ? `${report.borough} (${report.addressLabel})`
    : report?.borough || "NYC";

  return {
    suggestedCategory,
    suggestedAgency,
    suggestedSeverity,
    summary: `${suggestedSeverity} priority ${suggestedCategory.toLowerCase()} report in ${place}: "${snippet}"`,
    reasons,
    source: "rule-based",
    generatedAt: new Date().toISOString(),
    disclaimer: "Deterministic rule-based triage suggestion (no LLM API key configured) — requires human authority review.",
  };
}

export function normalizeTriageResult(raw, report, source = "rule-based", disclaimer = "", meta = {}) {
  const base = ruleBasedTriage(report);
  const category = REPORT_CATEGORIES.some(c => c.label === raw?.suggestedCategory)
    ? raw.suggestedCategory
    : base.suggestedCategory;
  const severity = SEVERITY_LEVELS.includes(raw?.suggestedSeverity)
    ? raw.suggestedSeverity
    : base.suggestedSeverity;
  const agency = categoryToAgency(category);
  const summary = typeof raw?.summary === "string" && raw.summary.trim()
    ? raw.summary.trim().slice(0, 320)
    : base.summary;
  const photoAnalysis = typeof raw?.photoAnalysis === "string" && raw.photoAnalysis.trim()
    ? raw.photoAnalysis.trim().slice(0, 700)
    : "";
  const problemExplanation = typeof raw?.problemExplanation === "string" && raw.problemExplanation.trim()
    ? raw.problemExplanation.trim().slice(0, 700)
    : "";
  const priorityRationale = typeof raw?.priorityRationale === "string" && raw.priorityRationale.trim()
    ? raw.priorityRationale.trim().slice(0, 500)
    : "";
  const analyzedPhotoCount = Number.isFinite(Number(meta?.analyzedPhotoCount))
    ? Math.max(0, Math.floor(Number(meta.analyzedPhotoCount)))
    : 0;

  return {
    suggestedCategory: category,
    suggestedAgency: agency,
    suggestedSeverity: severity,
    summary,
    photoAnalysis,
    problemExplanation,
    priorityRationale,
    analyzedPhotoCount,
    reasons: Array.isArray(raw?.reasons) && raw.reasons.length ? raw.reasons.slice(0, 4).map(String) : base.reasons,
    source,
    generatedAt: new Date().toISOString(),
    disclaimer: disclaimer || base.disclaimer,
  };
}
