import assert from "node:assert/strict";
import test from "node:test";
import {
  SUPPORTED_APP_LANGS,
  SendOtpReqSchema,
  buildWorkspaceAiDigest,
  serializeDigestForLlmPrompt,
} from "../dist/index.js";

test("SUPPORTED_APP_LANGS covers first 3 core languages plus top 5 global languages (8 total)", () => {
  assert.deepEqual(SUPPORTED_APP_LANGS, [
    "en",
    "zh-CN",
    "zh-TW",
    "es",
    "fr",
    "ja",
    "th",
    "vi",
  ]);
  for (const lang of SUPPORTED_APP_LANGS) {
    const parsed = SendOtpReqSchema.parse({
      email: "Global.Owner@BoomTeam.io",
      lang,
    });
    assert.equal(parsed.email, "global.owner@boomteam.io");
    assert.equal(parsed.lang, lang);
  }
  assert.throws(() =>
    SendOtpReqSchema.parse({ email: "owner@boomteam.io", lang: "xx-invalid" })
  );
});

test("serializeDigestForLlmPrompt produces language-specific instructions for all 8 global languages", () => {
  const digest = buildWorkspaceAiDigest({
    orgName: "BOOM TEAM Global",
    horizon: "daily",
    anchorDateIso: "2026-12-18",
    members: [
      {
        id: "u1",
        employeeCode: "EMP-001",
        email: "alex@boomteam.io",
        displayName: "Alex Rivera",
        role: "employee",
        teamId: "default",
        joinedAt: 1700000000,
        isSuperAdmin: false,
      },
    ],
    intervals: [],
    livePeers: [],
    projects: [],
    tasks: [],
    manualRequests: [],
    appRules: [],
  });

  const expectedTokens = {
    en: "English",
    "zh-CN": "Simplified Chinese",
    "zh-TW": "Traditional Chinese",
    es: "Spanish",
    fr: "French",
    ja: "Japanese",
    th: "Thai",
    vi: "Vietnamese",
  };

  for (const lang of SUPPORTED_APP_LANGS) {
    const { systemPrompt, contextBlock } = serializeDigestForLlmPrompt(digest, lang);
    assert.ok(
      systemPrompt.includes(expectedTokens[lang]),
      `Expected systemPrompt for ${lang} to mention ${expectedTokens[lang]}`
    );
    assert.ok(contextBlock.includes("BOOM TEAM Global"));
  }
});
