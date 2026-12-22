"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createNotifier } = require("../src/notifier");
const { silentLogger } = require("./helpers");

const HOOK = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_ABC-123";
const SELECTION = "https://courseselection.ntust.edu.tw/";
const course = { CourseNo: "CS3003301", CourseName: "DM", Restrict1: "80", ChooseStudent: 79, Semester: "1151" };

function setup() {
  const embeds = [];
  const mails = [];
  const notifier = createNotifier({
    smtp: { host: "h", port: 587, secure: false, user: "u", pass: "p", from: "f" },
    createTransport: () => ({ sendMail: async (m) => mails.push(m) }),
    fetchImpl: async (_url, init) => {
      embeds.push(JSON.parse(init.body).embeds[0]);
      return { ok: true };
    },
    logger: silentLogger,
  });
  return { notifier, embeds, mails };
}

test("quick-add alerts carry a copyable code and the selection link", async () => {
  const { notifier, embeds, mails } = setup();
  await notifier.sendDiscord(course, { discordWebhook: HOOK }, { quickAdd: true });
  await notifier.sendEmail(course, "a@example.com", { quickAdd: true });
  assert.equal(embeds[0].url, SELECTION);
  assert.ok(embeds[0].description.startsWith("```\nCS3003301\n```"));
  assert.ok(mails[0].html.includes(`href="${SELECTION}"`));
  assert.ok(mails[0].html.includes("user-select:all"));
  assert.ok(mails[0].text.includes(SELECTION));
});

test("regular alerts have no quick-add content", async () => {
  const { notifier, embeds, mails } = setup();
  await notifier.sendDiscord(course, { discordWebhook: HOOK });
  await notifier.sendEmail(course, "a@example.com");
  assert.equal("description" in embeds[0], false);
  assert.ok(!JSON.stringify([embeds, mails]).includes(SELECTION));
  assert.ok(!mails[0].html.includes("user-select:all"));
});
