/**
 * Course search model: NTUST's catalogue tabs and which filters each one has.
 * Values are the API's own keys; server/src/validate.js is the authority.
 */

/** Filters per category. `department` and `dimension` sit next to the search box. */
export const CATEGORIES = {
  all: ["level", "campus", "option", "ntustOnly"],
  department: ["department", "level", "campus", "option"],
  general: ["dimension", "option", "ntustOnly"],
  pe: [],
  chinese: [],
  foreign: [],
  education: [],
  ntu: [],
};
export const CATEGORY_KEYS = /** @type {(keyof typeof CATEGORIES)[]} */ (Object.keys(CATEGORIES));

/** Too big to list whole: these need a keyword, which NTUST then searches. */
export const NEEDS_KEYWORD = new Set(["all", "ntu"]);

export const OPTIONS = {
  level: ["undergraduate", "graduate"],
  campus: ["main", "hwahsia", "hsinchu"],
  option: ["english", "emi", "pbl", "distance", "innovative", "mentor", "intensive"],
  dimension: ["A", "B", "C", "D", "E", "F"],
};
export const KEYWORD_MAX = 60;

export const EMPTY_FILTERS = { keyword: "", department: "", dimension: "", level: "", campus: "", option: "", ntustOnly: false };

/**
 * @typedef {typeof EMPTY_FILTERS & { semester: string, category: keyof typeof CATEGORIES }} Query
 */

/**
 * The query to send. Drops filters the category doesn't show, so a hidden one
 * can never silently change the results, and the keyword where the whole
 * category is loaded and filtered on the page instead.
 *
 * @param {Query} q
 * @returns {Query}
 */
export function cleanQuery(q) {
  const out = { ...EMPTY_FILTERS, semester: q.semester, category: q.category };
  for (const key of CATEGORIES[q.category]) out[key] = q[key];
  if (NEEDS_KEYWORD.has(q.category)) out.keyword = q.keyword.trim();
  return out;
}

/**
 * Error code for a query the server would refuse, or null if it can run.
 *
 * @param {Query} q - Cleaned query.
 */
export function queryError(q) {
  if (NEEDS_KEYWORD.has(q.category) && q.keyword.length < 2) return "empty_query";
  if (q.category === "department" && !q.department) return "department_required";
  return null;
}

/**
 * Instant on-page match against code, title and instructor.
 *
 * @param {Record<string, any>} c
 * @param {string} keyword
 */
export function matchesKeyword(c, keyword) {
  const k = keyword.trim().toLowerCase();
  return !k || [c.CourseNo, c.CourseName, c.CourseTeacher].some((v) => String(v ?? "").toLowerCase().includes(k));
}

/**
 * Language to request course data in, matching the interface.
 *
 * @param {{ language?: string }} i18n
 * @returns {"zh" | "en"}
 */
export const dataLang = (i18n) => (i18n.language?.startsWith("zh") ? "zh" : "en");

/**
 * "1152" → "2027 Spring · 1152" or "115 學年度第 2 學期".
 *
 * @param {{ Semester: string, EngSemester?: string }} s
 * @param {(key: string, opts?: any) => string} t
 * @param {"zh" | "en"} lang
 */
export function semesterLabel(s, t, lang) {
  if (lang === "en") return s.EngSemester ? `${s.EngSemester} · ${s.Semester}` : s.Semester;
  const [, year, term] = /^(\d{3})([12H])$/.exec(s.Semester) ?? [];
  return year ? t(`search.term.${term}`, { year }) : s.Semester;
}

/** @param {Query} q */
export const queryKey = (q) => JSON.stringify([q.semester, q.category, ...Object.keys(EMPTY_FILTERS).map((k) => q[k])]);

/**
 * Recent searches come from localStorage, so rebuild each one field by field.
 * Also converts older entries, which had separate or differently named fields.
 *
 * @param {unknown} raw
 * @returns {Query[]}
 */
export function readRecent(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r) => r && typeof r === "object" && typeof r.semester === "string")
    .map((r) => {
      const q = { ...EMPTY_FILTERS, semester: r.semester.slice(0, 4), category: Object.hasOwn(CATEGORIES, r.category) ? r.category : "all" };
      const text = [r.keyword, r.q, r.courseNo, r.courseName, r.teacher].find((v) => typeof v === "string" && v);
      if (text) q.keyword = text.slice(0, KEYWORD_MAX);
      for (const [key, allowed] of Object.entries(OPTIONS)) if (allowed.includes(r[key])) q[key] = r[key];
      if (typeof r.department === "string" && /^[A-Z]{2}$/.test(r.department)) q.department = r.department;
      q.ntustOnly = r.ntustOnly === true;
      return cleanQuery(q);
    })
    .filter((q) => !queryError(q))
    .slice(0, 6);
}
