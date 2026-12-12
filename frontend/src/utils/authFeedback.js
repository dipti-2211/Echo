const credentialErrors = new Set([
  "auth/user-not-found",
  "auth/wrong-password",
  "auth/invalid-credential",
  "auth/invalid-login-credentials",
]);

const signInHint = {
  tone: "hint",
  message: "New to Echo? Create an account to get started. If you already have an account, check your email and password or use Google if you joined that way.",
  action: "sign-up",
};

const signUpHint = {
  tone: "hint",
  message: "Already have an Echo account? Try signing in with your email and password or continue with Google.",
  action: "sign-in",
};

function errorFeedback(message) {
  return { tone: "error", message };
}

function requestFeedback(error, fallback) {
  if (error?.code === "auth/network-request-failed") {
    return errorFeedback("Echo couldn’t connect. Check your connection and try again.");
  }
  if (error?.code === "auth/too-many-requests") {
    return errorFeedback("There have been too many attempts. Wait a moment and try again.");
  }
  return errorFeedback(fallback);
}

export function emailAuthFeedback(error, isSignUp) {
  const code = error?.code;
  const legacyInvalidLogin = code === "auth/internal-error" && /\bINVALID_LOGIN_CREDENTIALS\b/.test(error?.message || "");
  if (credentialErrors.has(code) || legacyInvalidLogin) return isSignUp ? signUpHint : signInHint;

  switch (code) {
    case "auth/email-already-in-use":
      return signUpHint;
    case "auth/invalid-email":
      return errorFeedback("Enter a valid email address.");
    case "auth/missing-password":
      return errorFeedback("Enter your password.");
    case "auth/weak-password":
      return errorFeedback("Choose a stronger password with at least six characters.");
    case "auth/password-does-not-meet-requirements":
      return errorFeedback("Choose a stronger password using a mix of letters, numbers, and symbols.");
    case "auth/operation-not-allowed":
      return errorFeedback("Email sign-in is currently unavailable. Try Continue with Google.");
    default:
      return requestFeedback(error, isSignUp
        ? "Echo couldn’t create your account. Please try again."
        : "Echo couldn’t sign you in. Please try again.");
  }
}

export function googleAuthFeedback(error) {
  switch (error?.code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return { tone: "hint", message: "The Google sign-in window closed. Choose Continue with Google to try again." };
    case "auth/popup-blocked":
      return { tone: "hint", message: "Your browser blocked the Google sign-in window. Allow pop-ups for Echo and try again." };
    case "auth/account-exists-with-different-credential":
      return { tone: "hint", message: "Use the sign-in method you originally used for Echo." };
    case "auth/unauthorized-domain":
    case "auth/operation-not-allowed":
    case "auth/app-not-authorized":
      return errorFeedback("Google sign-in is currently unavailable on this site. Try again later.");
    default:
      return requestFeedback(error, "Echo couldn’t finish Google sign-in. Please try again.");
  }
}

export function guestAuthFeedback(error) {
  return requestFeedback(error, "Echo couldn’t start a guest session. Try again or choose another sign-in option.");
}

export function phoneAuthFeedback(error) {
  switch (error?.code) {
    case "auth/invalid-phone-number":
      return errorFeedback("Enter a valid phone number with its country code.");
    case "auth/operation-not-allowed":
      return errorFeedback("Phone sign-in is currently unavailable. Try another sign-in option.");
    case "auth/invalid-verification-code":
      return errorFeedback("Check the six-digit code and try again.");
    case "auth/code-expired":
      return errorFeedback("The verification code expired. Request a new code.");
    default:
      return requestFeedback(error, "Echo couldn’t verify your phone number. Please try again.");
  }
}

export function resetPasswordFeedback(error) {
  if (!error || error.code === "auth/user-not-found") {
    return { tone: "success", message: "If an Echo account uses this email, you’ll receive a reset link. Check your inbox and spam folder." };
  }
  if (error.code === "auth/invalid-email") return errorFeedback("Enter a valid email address.");
  return requestFeedback(error, "Echo couldn’t request a reset link. Please try again.");
}
