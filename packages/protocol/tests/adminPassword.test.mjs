import test from "node:test";
import assert from "node:assert/strict";
import {
  hashAgentLockPassword,
  OrgConfigPutSchema,
  TrackingPolicySchema,
  normalizeTrackingPolicy,
} from "../dist/index.js";

test("admin password hash stays compatible with the Windows agent verifier", async () => {
  assert.equal(
    await hashAgentLockPassword("  secret phrase  "),
    "4cd8fdf78493fc240d8cee5425abbf5efdbeb4166186f61b2ebcc698c39dd79a"
  );
});

test("admin password fields survive policy validation and enforce the API length boundary", () => {
  const policy = TrackingPolicySchema.parse({
    agentLockPasswordHash: "a".repeat(64),
    hasAgentLockPassword: true,
  });
  assert.equal(normalizeTrackingPolicy(policy).hasAgentLockPassword, true);

  assert.equal(OrgConfigPutSchema.safeParse({ agentLockPassword: "x".repeat(256) }).success, true);
  assert.equal(OrgConfigPutSchema.safeParse({ agentLockPassword: "x".repeat(257) }).success, false);
});
