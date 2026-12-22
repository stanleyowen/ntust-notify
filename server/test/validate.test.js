"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const v = require("../src/validate");

const HOOK = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_ABC-123";

test("discord webhook: accepts real webhooks", () => {
  assert.ok(v.isValidDiscordWebhook(HOOK));
  assert.ok(v.isValidDiscordWebhook(HOOK.replace("discord.com", "discordapp.com")));
  assert.ok(v.isValidDiscordWebhook(`${HOOK}?thread_id=123456789012345678`));
});

test("discord webhook: rejects SSRF and lookalike targets", () => {
  for (const bad of [
    "http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz",
    "https://discord.com.evil.io/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz",
    "https://evil.io/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz",
    "https://discord.com@169.254.169.254/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz",
    "https://user:pw@discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz",
    "https://discord.com:8443/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz",
    "https://discord.com/api/webhooks/../../users/@me",
    "https://discord.com/api/v9/users/@me",
    `${HOOK}?wait=true&redirect=http://x`,
    "",
    null,
    42,
    "x".repeat(400),
  ]) {
    assert.equal(v.isValidDiscordWebhook(bad), false, String(bad));
  }
});

test("parseCourseNo normalises and validates", () => {
  assert.equal(v.parseCourseNo(" cs3003301 "), "CS3003301");
  assert.equal(v.parseCourseNo("CS30/../x"), null);
  assert.equal(v.parseCourseNo("../../etc"), null);
  assert.equal(v.parseCourseNo({}), null);
});

test("parseSearch requires a semester and a meaningful query", () => {
  assert.equal(v.parseSearch({}).error, "invalid_semester");
  assert.equal(v.parseSearch({ semester: "1151" }).error, "empty_query");
  assert.equal(v.parseSearch({ semester: "1151", courseNo: "C" }).error, "empty_query");
  assert.equal(v.parseSearch({ semester: "1151", courseNo: "CS'--" }).error, "invalid_course_no");
  assert.deepEqual(v.parseSearch({ semester: "1151", courseNo: "cs 3" }).value, {
    lang: "zh",
    semester: "1151",
    category: "all",
    department: "",
    dimension: "",
    keyword: "",
    courseNo: "CS3",
    courseName: "",
    teacher: "",
    level: "",
    option: "",
    campus: "",
    ntustOnly: false,
  });
  const q = { semester: "1151", courseNo: "CS3" };
  assert.equal(v.parseSearch({ ...q, level: "graduate", ntustOnly: true }).value.level, "graduate");
  assert.equal(v.parseSearch({ ...q, level: "admin" }).error, "invalid_body");
  assert.equal(v.parseSearch({ ...q, level: ["graduate"] }).error, "invalid_body");
  assert.equal(v.parseSearch({ ...q, ntustOnly: "yes" }).error, "invalid_body");
  assert.equal(v.parseSearch({ semester: "1151", level: "graduate" }).error, "empty_query");
  // Legacy capitalised keys still work.
  assert.equal(v.parseSearch({ Semester: "114H", CourseName: "Java" }).value.courseName, "Java");
  // Non-string fields are dropped, not forwarded.
  assert.equal(v.parseSearch({ semester: "1151", courseName: { $ne: 1 } }).error, "empty_query");
});

test("parsePrefs enforces per-user interval options", () => {
  assert.equal(v.parsePrefs({ pollInterval: 1000 }, false).error, "invalid_interval");
  assert.equal(v.parsePrefs({ pollInterval: 1000 }, true).value.pollInterval, 1000);
  assert.equal(v.parsePrefs({ pollInterval: "60000" }, false).error, "invalid_interval");
});

test("parsePrefs validates discord fields", () => {
  assert.equal(v.parsePrefs({ discord: true }, false).error, "webhook_required");
  assert.equal(v.parsePrefs({ discord: true, discordWebhook: "https://evil.io/x" }, false).error, "invalid_webhook");
  assert.equal(
    v.parsePrefs({ discord: true, discordWebhook: HOOK, discordTagMe: true }, false).error,
    "discord_user_id_required",
  );
  assert.equal(v.parsePrefs({ discordUserId: "@everyone" }, false).error, "invalid_discord_user_id");
  assert.equal(v.parsePrefs({ email: "yes" }, false).error, "invalid_body");
  const ok = v.parsePrefs({ email: true, discord: true, discordWebhook: HOOK, pollInterval: 30000 }, false);
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.email, true);
});

test("normalizePrefs drops tampered stored values", () => {
  const p = v.normalizePrefs({
    email: "true",
    discord: true,
    discordWebhook: "http://169.254.169.254/",
    discordUserId: "@everyone",
    pollInterval: -5,
  });
  assert.equal(p.email, false);
  assert.equal(p.discordWebhook, "");
  assert.equal(p.discordUserId, "");
  assert.equal(p.pollInterval, 1000); // clamped; the poller then applies the per-user floor
  assert.equal(v.normalizePrefs({ pollInterval: "NaN" }).pollInterval, 60000);
});

test("parseSearch: categories are allow-listed and broad queries rejected", () => {
  const p = (b) => v.parseSearch({ semester: "1151", ...b });
  for (const category of ["general", "pe", "chinese", "foreign", "education"]) assert.equal(p({ category }).value.category, category);
  assert.equal(p({ category: "department" }).error, "department_required");
  assert.equal(p({ category: "department", department: "CS" }).value.department, "CS");
  for (const department of ["cs", "CS3", "C", ["CS"], { a: 1 }]) assert.equal(p({ category: "department", department }).error, "invalid_body");
  // Unfiltered NTU System searches take NTUST 20+ seconds.
  assert.equal(p({ category: "ntu" }).error, "ntu_query_required");
  assert.equal(p({ category: "ntu", teacher: "陳" }).error, "ntu_query_required");
  assert.equal(p({ category: "ntu", courseName: "微積分" }).value.courseName, "微積分");
  // Filters alone would return ~2000 courses.
  assert.equal(p({ campus: "main" }).error, "empty_query");
  assert.equal(p({ option: "emi" }).error, "empty_query");
  for (const bad of [{ category: "x" }, { category: "constructor" }, { campus: "Main_Campus" }, { option: "eng" }, { dimension: "Z" }, { category: ["pe"] }]) {
    assert.equal(p({ courseNo: "CS", ...bad }).error, "invalid_body");
  }
  assert.equal(p({ courseNo: "CS", lang: "en" }).value.lang, "en");
  assert.equal(p({ courseNo: "CS", lang: "fr" }).error, "invalid_body");
  assert.equal(p({ keyword: "陳" }).error, "empty_query");
  assert.equal(p({ keyword: { a: 1 } }).error, "empty_query");
  assert.equal(p({ keyword: " 微積分\u0000 " }).value.keyword, "微積分");
  assert.equal(p({ category: "ntu", keyword: "微積分" }).value.keyword, "微積分");
  // A course number can't escape its category.
  assert.equal(p({ category: "pe", courseNo: "CS" }).value.courseNo, "");
});
