"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createNtustClient, isFull, projectCourse } = require("../src/ntust");
const { silentLogger } = require("./helpers");

const RAW = {
  Semester: "1151",
  CourseNo: "CS3003301",
  CourseName: "離散數學",
  CourseTeacher: "項天瑞",
  CreditPoint: "3",
  ChooseStudent: 63,
  Restrict1: "80",
  ClassRoomNo: "TR-309",
  Node: "W9,R3,R4",
  Contents: "限80人",
  NTU_People: 0,
  Secret: { nested: true },
};

/** Fake fetch that counts calls and can be told to fail. */
function fakeFetch(body = [RAW]) {
  const f = async (url, init) => {
    f.calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    await new Promise((r) => setTimeout(r, 5));
    if (f.fail) throw new Error("ECONNRESET");
    return { ok: true, status: 200, json: async () => body };
  };
  f.calls = [];
  f.fail = false;
  return f;
}

test("search projects fields and drops unknown ones", async () => {
  const fetchImpl = fakeFetch();
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const { results } = await c.search({ semester: "1151", courseNo: "CS3", courseName: "", teacher: "" });
  assert.equal(results.length, 1);
  assert.equal(results[0].CourseName, "離散數學");
  assert.equal(results[0].Secret, undefined);
  assert.equal(results[0].NTU_People, undefined);
});

test("concurrent identical searches share one upstream request and are cached", async () => {
  const fetchImpl = fakeFetch();
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const q = { semester: "1151", courseNo: "CS3", courseName: "", teacher: "" };
  await Promise.all([c.search(q), c.search(q), c.search(q)]);
  await c.search(q);
  assert.equal(fetchImpl.calls.length, 1);
});

test("search filters reach NTUST and never share a cache entry", async () => {
  const fetchImpl = fakeFetch();
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const q = { semester: "1151", courseNo: "CS", courseName: "", teacher: "", level: "", ntustOnly: false };
  await c.search(q);
  await c.search({ ...q, level: "graduate" });
  await c.search({ ...q, level: "undergraduate", ntustOnly: true });
  assert.deepEqual(
    fetchImpl.calls.map(({ body: b }) => [b.OnlyMaster, b.OnlyUnderGraduate, b.OnleyNTUST]),
    [[0, 0, 0], [1, 0, 0], [0, 1, 1]],
  );
});

test("search warms the per-course cache used by watch + poller", async () => {
  const fetchImpl = fakeFetch();
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  await c.search({ semester: "1151", courseNo: "CS3", courseName: "", teacher: "" });
  const r = await c.getCourse("1151", "CS3003301", { maxAgeMs: 60_000 });
  assert.equal(r.course.CourseNo, "CS3003301");
  assert.equal(fetchImpl.calls.length, 1);
});

test("getCourse returns stale data with error on failure", async () => {
  let t = 0;
  const fetchImpl = fakeFetch();
  const c = createNtustClient({ fetchImpl, now: () => t, logger: silentLogger });
  await c.getCourse("1151", "CS3003301", { maxAgeMs: 1000 });
  t = 5000;
  fetchImpl.fail = true;
  const r = await c.getCourse("1151", "CS3003301", { maxAgeMs: 1000 });
  assert.equal(r.error, "ECONNRESET");
  assert.equal(r.course.CourseNo, "CS3003301");
  assert.equal(c.cacheInfo("1151", "CS3003301").stats.consecutiveFailures, 1);
});

test("isFull", () => {
  assert.equal(isFull({ Restrict1: "80", ChooseStudent: 80 }), true);
  assert.equal(isFull({ Restrict1: "80", ChooseStudent: 79 }), false);
  assert.equal(isFull({ Restrict1: "", ChooseStudent: 999 }), false);
  assert.equal(isFull({ Restrict1: "0", ChooseStudent: 1 }), false);
  assert.equal(isFull({ Restrict1: "9999", ChooseStudent: 9999 }), false, "9999 = no cap");
});

test("rows for the same course (one per time/room block) are merged", async () => {
  const fetchImpl = fakeFetch([
    { ...RAW, CourseNo: "CS3004301", Node: "M1,M2", ClassRoomNo: "TR-410" },
    { ...RAW, CourseNo: "CS3004301", Node: "W3", ClassRoomNo: "TR-212" },
    { ...RAW, CourseNo: "CS3005301", Node: "F1", ClassRoomNo: "TR-101" },
  ]);
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const { results } = await c.search({ semester: "1151", courseNo: "CS300", courseName: "", teacher: "" });
  assert.equal(results.length, 2);
  assert.equal(results[0].Node, "M1,M2,W3");
  assert.equal(results[0].ClassRoomNo, "TR-410, TR-212");
  const one = await c.getCourse("1151", "CS3004301", { maxAgeMs: 60_000 });
  assert.equal(one.course.Node, "M1,M2,W3");
});

test("categories, options and campus map to NTUST's own parameters", async () => {
  const fetchImpl = fakeFetch();
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const sent = async (q) => {
    await c.search({ semester: "1151", ...q });
    return fetchImpl.calls.at(-1).body;
  };
  assert.equal((await sent({ category: "department", department: "CS" })).CourseNo, "CS");
  assert.equal((await sent({ category: "pe" })).CourseNo, "PE");
  assert.equal((await sent({ category: "education" })).CourseNo, "EP");
  assert.equal((await sent({ category: "ntu", courseName: "微積分" })).CourseNo, "3");
  assert.equal((await sent({ category: "foreign" })).ForeignLanguage, 1);
  assert.equal((await sent({ category: "chinese", option: "emi" })).CourseNotes, "LCC");
  const general = await sent({ category: "general", dimension: "B", option: "emi" });
  assert.deepEqual([general.OnlyGeneral, general.Dimension, general.CourseNotes], [1, "B", "EMI"]);
  const all = await sent({ courseNo: "CS", campus: "hwahsia", option: "intensive" });
  assert.deepEqual([all.CampusNotes, all.OnlyIntensive], ["Hwa_Hsia_Campus", 1]);
  assert.equal(fetchImpl.calls.length, 8, "each combination is cached separately");
});

test("departments are projected, cached, and served stale on failure", async () => {
  let t = 0;
  let fail = false;
  let calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    if (fail) throw new Error("down");
    const body = url.includes("Colleges")
      ? [{ CollegeNo: "2", CollegeName: "電資學院", CollegeEngName: "EECS" }, { CollegeNo: "../x" }]
      : [{ DeptNo: "CS", Department: "資訊工程系", EngDepartment: "CSIE", Extra: 1 }, { DeptNo: "bad!" }];
    return { ok: true, status: 200, json: async () => body };
  };
  const c = createNtustClient({ fetchImpl, now: () => t, logger: silentLogger });
  await assert.rejects(async () => {
    fail = true;
    await c.departments();
  });
  fail = false;
  calls = 0;
  const expected = [{ zh: "電資學院", en: "EECS", departments: [{ code: "CS", zh: "資訊工程系", en: "CSIE" }] }];
  assert.deepEqual(await c.departments(), expected);
  await c.departments();
  assert.equal(calls, 2, "one college list + one department list, then cached");
  t += 25 * 60 * 60 * 1000;
  fail = true;
  assert.deepEqual(await c.departments(), expected);
});

/** Fake NTUST that, like the real one, only matches names in the asked language. */
function bilingualFetch() {
  const names = { zh: "微積分", en: "Calculus" };
  const f = async (_url, init) => {
    const b = JSON.parse(init.body);
    f.langs.push(b.Language);
    const rows = names[b.Language].includes(b.CourseName) ? [{ ...RAW, CourseName: names[b.Language] }] : [];
    return { ok: true, status: 200, json: async () => rows };
  };
  f.langs = [];
  return f;
}

test("search uses the asked language and falls back only when text finds nothing", async () => {
  const fetchImpl = bilingualFetch();
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const q = { semester: "1151", category: "all", teacher: "" };
  const en = await c.search({ ...q, lang: "en", courseName: "Calculus" });
  assert.deepEqual([en.lang, en.results[0].CourseName, fetchImpl.langs.join()], ["en", "Calculus", "en"]);
  const zhText = await c.search({ ...q, lang: "en", courseName: "微積分" });
  assert.deepEqual([zhText.lang, zhText.results[0].CourseName], ["zh", "微積分"]);
  const none = await c.search({ ...q, lang: "en", courseName: "nothing" });
  assert.deepEqual([none.lang, none.results.length], ["en", 0]);
});

test("English results never replace the Chinese record the poller uses", async () => {
  const c = createNtustClient({ fetchImpl: bilingualFetch(), logger: silentLogger });
  await c.search({ semester: "1151", courseName: "Calculus", teacher: "", lang: "en" });
  assert.equal((await c.getCourse("1151", "CS3003301", { maxAgeMs: 60_000 })).course.CourseName, "微積分");
  assert.equal((await c.getCourse("1151", "CS3003301", { maxAgeMs: 60_000, lang: "en" })).course.CourseName, "Calculus");
});

test("one keyword finds courses by code, title or instructor", async () => {
  const calls = [];
  const db = [
    { ...RAW, CourseNo: "CS3003301", CourseName: "Algorithms", CourseTeacher: "Chen" },
    { ...RAW, CourseNo: "EE1001301", CourseName: "Chen Theory", CourseTeacher: "Lin" },
  ];
  const fetchImpl = async (_url, init) => {
    const b = JSON.parse(init.body);
    calls.push([b.CourseNo, b.CourseName, b.CourseTeacher]);
    const rows = db.filter((c) => c.CourseNo.includes(b.CourseNo) && c.CourseName.includes(b.CourseName) && c.CourseTeacher.includes(b.CourseTeacher));
    return { ok: true, status: 200, json: async () => rows };
  };
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const find = async (keyword) => (await c.search({ semester: "1151", category: "all", lang: "en", keyword })).results.map((r) => r.CourseNo).sort();
  assert.deepEqual(await find("cs 3003"), ["CS3003301"]);
  assert.deepEqual(calls, [["CS3003", "", ""]], "a code needs a single request");
  assert.deepEqual(await find("Chen"), ["CS3003301", "EE1001301"]);
  assert.deepEqual(await find("CS"), ["CS3003301"]);
});

test("keyword results put whole-word matches first and treat symbols literally", async () => {
  const db = [
    { ...RAW, CourseNo: "MA1", CourseName: "Maintenance", CourseTeacher: "Wu" },
    { ...RAW, CourseNo: "MB1", CourseName: "Physics", CourseTeacher: "Ai Lin" },
    { ...RAW, CourseNo: "MC1", CourseName: "AI應用", CourseTeacher: "Wu" },
    { ...RAW, CourseNo: "MD1", CourseName: "C++ (Advanced", CourseTeacher: "Wu" },
  ];
  const inc = (a, b) => a.toLowerCase().includes(b.toLowerCase());
  const fetchImpl = async (_url, init) => {
    const b = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => db.filter((c) => inc(c.CourseNo, b.CourseNo) && inc(c.CourseName, b.CourseName) && inc(c.CourseTeacher, b.CourseTeacher)) };
  };
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const find = async (keyword) => (await c.search({ semester: "1151", category: "all", keyword })).results.map((r) => r.CourseNo);
  assert.deepEqual(await find("AI"), ["MC1", "MB1", "MA1"]);
  assert.deepEqual(await find("C++ ("), ["MD1"]);
});

test("course details are cleaned, cached, and only link to real web addresses", async () => {
  const urls = [];
  let link = "https://example.edu/course";
  const fetchImpl = async (url) => {
    urls.push(url);
    const row = { CourseNo: "CS1010301", CourseTimes: "0", PracticalTimes: "3", AllYear: "Half Yr.", Restrict1: "9999", Restrict2: "55", CourseObject: "a\r\nb", CourseRefbook: "n/a", CourseContent: "MAU0182", CourseURL: link, Extra: "x" };
    return { ok: true, status: 200, json: async () => [row] };
  };
  const c = createNtustClient({ fetchImpl, logger: silentLogger });
  const d = await c.details("1152", "CS1010301", "en");
  assert.deepEqual([d.lectureHours, d.labHours, d.fullYear, d.limits.preregistration, d.limits.addDrop], [0, 3, false, 9999, 55]);
  assert.deepEqual([d.objectives, d.outline + d.references, d.website, d.teaching.lecture, "Extra" in d], ["a\nb", "", link, null, false]);
  await c.details("1152", "CS1010301", "en");
  assert.equal(urls.length, 1);
  for (link of ["javascript:alert(1)", " JaVaScRiPt:alert(1)", "data:text/html,x", "https://user:pw@example.edu", "not a link"]) {
    const fresh = createNtustClient({ fetchImpl, logger: silentLogger });
    assert.equal((await fresh.details("1152", "CS1010301", "en")).website, "", link);
  }
  assert.equal(await c.details("1152", "CS9999999", "en"), null);
});

test("a course capped only during add/drop uses that limit", () => {
  const limit = (Restrict1, Restrict2) => projectCourse({ Restrict1, Restrict2 }).Restrict1;
  assert.equal(limit("9999", "53"), "53");
  assert.equal(limit("50", "55"), "50");
  assert.equal(limit("9999", "9999"), "9999");
  assert.equal(limit("9999", "0"), "9999");
  assert.equal(limit("9999", undefined), "9999");
  assert.equal(isFull(projectCourse({ Restrict1: "9999", Restrict2: "53", ChooseStudent: 53 })), true);
});
