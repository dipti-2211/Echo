import assert from "node:assert/strict";
import test from "node:test";
import { emailAuthFeedback, googleAuthFeedback, guestAuthFeedback, resetPasswordFeedback } from "../src/utils/authFeedback.js";

test("failed email sign-in offers the same sign-up hint for all credential errors", () => {
  const expected = emailAuthFeedback({ code: "auth/invalid-credential" }, false);
  assert.equal(expected.tone, "hint");
  assert.equal(expected.action, "sign-up");
  assert.match(expected.message, /New to Echo\?/);
  for (const code of ["auth/user-not-found", "auth/wrong-password", "auth/invalid-login-credentials"]) {
    assert.deepEqual(emailAuthFeedback({ code }, false), expected);
  }
  assert.deepEqual(emailAuthFeedback({ code: "auth/internal-error", message: "INVALID_LOGIN_CREDENTIALS" }, false), expected);
});

test("sign-up offers sign-in for an existing address and explains password validation", () => {
  const existing = emailAuthFeedback({ code: "auth/email-already-in-use" }, true);
  assert.equal(existing.action, "sign-in");
  assert.equal(existing.tone, "hint");
  assert.equal(emailAuthFeedback({ code: "auth/weak-password" }, true).tone, "error");
  assert.match(emailAuthFeedback({ code: "auth/password-does-not-meet-requirements" }, true).message, /stronger password/);
});

test("Google sign-in explains a blocked, closed, or conflicting popup flow", () => {
  assert.match(googleAuthFeedback({ code: "auth/popup-blocked" }).message, /Allow pop-ups/);
  assert.equal(googleAuthFeedback({ code: "auth/popup-closed-by-user" }).tone, "hint");
  assert.match(googleAuthFeedback({ code: "auth/account-exists-with-different-credential" }).message, /originally used/);
  assert.equal(googleAuthFeedback({ code: "auth/unauthorized-domain" }).tone, "error");
});

test("network and unknown failures show readable copy without Firebase error details", () => {
  const message = "internal provider details";
  assert.match(emailAuthFeedback({ code: "auth/network-request-failed", message }, false).message, /connection/);
  for (const feedback of [
    emailAuthFeedback({ code: "auth/internal-error", message }, true),
    googleAuthFeedback({ code: "auth/internal-error", message }),
    guestAuthFeedback({ code: "auth/internal-error", message }),
    resetPasswordFeedback({ code: "auth/internal-error", message }),
  ]) {
    assert.equal(feedback.tone, "error");
    assert.ok(!feedback.message.includes(message));
  }
});

test("password reset uses the same confirmation for a missing account and an accepted request", () => {
  const confirmation = resetPasswordFeedback();
  assert.equal(confirmation.tone, "success");
  assert.match(confirmation.message, /If an Echo account/);
  assert.deepEqual(resetPasswordFeedback({ code: "auth/user-not-found" }), confirmation);
  assert.equal(resetPasswordFeedback({ code: "auth/too-many-requests" }).tone, "error");
});
