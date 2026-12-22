/**
 * Course display helpers shared by search results and the watchlist.
 */

/** NTUST's sentinel Restrict1 value for "no enrollment cap". */
const NO_CAP = 9999;

/** NTUST weekday codes in display order. */
export const DAY_CODES = ["M", "T", "W", "R", "F", "S", "U"];

/** Official NTUST periods in order: code, start, end. A–D are evening classes. */
const PERIODS = [
  ["0", "07:10", "08:00"],
  ["1", "08:10", "09:00"],
  ["2", "09:10", "10:00"],
  ["3", "10:20", "11:10"],
  ["4", "11:20", "12:10"],
  ["5", "12:20", "13:10"],
  ["6", "13:20", "14:10"],
  ["7", "14:20", "15:10"],
  ["8", "15:30", "16:20"],
  ["9", "16:30", "17:20"],
  ["10", "17:30", "18:20"],
  ["A", "18:25", "19:15"],
  ["B", "19:20", "20:10"],
  ["C", "20:15", "21:05"],
  ["D", "21:10", "22:00"],
];
/** Period codes with start times, for the time picker. */
export const PERIOD_LIST = PERIODS.slice(1).map(([code, start]) => ({ code, start }));
/** Parts of the day for quick picking. */
export const DAY_PARTS = {
  morning: ["1", "2", "3", "4"],
  afternoon: ["5", "6", "7", "8", "9", "10"],
  evening: ["A", "B", "C", "D"],
};
const PERIOD_INDEX = new Map(PERIODS.map(([code], i) => [code, i]));

/**
 * Enrollment numbers derived from an NTUST course record.
 *
 * @param {{ Restrict1?: string | number, ChooseStudent?: number | null }} course
 */
export function enrollment(course) {
  const limit = Number.parseInt(String(course.Restrict1 ?? ""), 10);
  const enrolled = Number(course.ChooseStudent);
  // NTUST uses 9999 to mean "no enrollment cap" — such a course is never full.
  const unlimited = Number.isFinite(limit) && limit >= NO_CAP;
  const known = !unlimited && Number.isFinite(limit) && limit > 0 && Number.isFinite(enrolled);
  const full = known && enrolled >= limit;
  return {
    unlimited,
    known,
    limit: known ? limit : null,
    enrolled: Number.isFinite(enrolled) ? enrolled : null,
    full,
    remaining: known ? Math.max(0, limit - enrolled) : null,
    pct: known ? Math.min(100, Math.round((enrolled / limit) * 100)) : 0,
  };
}

/** @param {{ Restrict1?: string | number, ChooseStudent?: number | null }} course */
export const isFull = (course) => enrollment(course).full;

/**
 * Groups NTUST schedule codes into readable day/time ranges.
 * "W9,R3,R4" → [{ day: "W", start: "16:10", end: "17:00" }, { day: "R", start: "10:20", end: "12:10" }]
 *
 * @param {string | undefined} node
 * @returns {Array<{ day: string, start: string, end: string, periods: string }>}
 */
export function scheduleBlocks(node) {
  if (!node) return [];
  /** @type {Map<string, Set<number>>} day → period indexes */
  const byDay = new Map();
  for (const raw of node.split(",")) {
    const code = raw.trim();
    if (code.length < 2) continue;
    const day = code[0];
    const period = code.slice(1);
    const index = PERIOD_INDEX.get(period);
    if (index == null) continue;
    if (!byDay.has(day)) byDay.set(day, new Set());
    byDay.get(day).add(index);
  }

  const blocks = [];
  const order = [...byDay.keys()].sort((a, b) => DAY_CODES.indexOf(a) - DAY_CODES.indexOf(b));
  for (const day of order) {
    const slots = [...byDay.get(day)].sort((a, b) => a - b);
    let run = [slots[0]];
    const flush = () => {
      blocks.push({
        day,
        start: PERIODS[run[0]][1],
        end: PERIODS[run[run.length - 1]][2],
        periods: run.map((i) => PERIODS[i][0]).join(","),
      });
    };
    for (let i = 1; i < slots.length; i++) {
      if (slots[i] - run[run.length - 1] === 1) run.push(slots[i]);
      else {
        flush();
        run = [slots[i]];
      }
    }
    flush();
  }
  return blocks;
}

/**
 * Whether a course fits the picked time slots ("M1", "TA", …).
 *
 * @param {string | undefined} node
 * @param {Set<string>} slots
 * @param {boolean} within - true: every class must be inside the picked slots; false: any overlap counts.
 */
export function matchesSlots(node, slots, within) {
  if (slots.size === 0) return true;
  const codes = (node ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (codes.length === 0) return false;
  return within ? codes.every((c) => slots.has(c)) : codes.some((c) => slots.has(c));
}

/**
 * Human-readable schedule, localised via i18n day names.
 *
 * @param {string | undefined} node
 * @param {(key: string) => string} t
 * @returns {string}
 */
export function formatSchedule(node, t) {
  const blocks = scheduleBlocks(node);
  if (!blocks.length) return t("course.noSchedule");
  return blocks.map((b) => `${t(`days.${b.day}`)} ${b.start}–${b.end}`).join(" · ");
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Alert countdown for a watched course. Alerts are live only while switched
 * on AND before their expiry; legacy trackers without an expiry count as ended.
 *
 * @param {{ notifyEnabled?: boolean, alertsExpireAt?: number | null }} c
 * @param {number} [now]
 */
export function alertStatus(c, now = Date.now()) {
  const exp = typeof c.alertsExpireAt === "number" ? c.alertsExpireAt : null;
  const on = Boolean(c.notifyEnabled) && exp != null && exp > now;
  return {
    on,
    daysLeft: on ? Math.max(1, Math.ceil((exp - now) / DAY_MS)) : 0,
    ended: !on && exp != null && exp <= now,
    endedAt: exp,
  };
}

/** NTUST's public course query (details) and course selection (register) sites. */
export const NTUST_QUERY_URL = "https://querycourse.ntust.edu.tw/";
export const NTUST_REGISTER_URL = "https://courseselection.ntust.edu.tw/";

/**
 * Formats a poll interval for display ("30 sec", "5 min").
 *
 * @param {number} ms
 * @param {(k: string, o?: any) => string} t
 */
export function formatInterval(ms, t) {
  return ms < 60_000 ? t("alerts.seconds", { count: ms / 1000 }) : t("alerts.minutes", { count: ms / 60_000 });
}
