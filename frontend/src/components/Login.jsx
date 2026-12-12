import React, { useState, useEffect, useRef } from "react";
import {
  signInWithPopup,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPhoneNumber,
  RecaptchaVerifier,
  signInAnonymously,
} from "firebase/auth";
import { auth } from "../firebaseConfig";
import {
  LogIn,
  Mail,
  Phone,
  ArrowLeft,
  UserX,
  Eye,
  EyeOff,
} from "lucide-react";
import ResetPasswordModal from "./ResetPasswordModal";
import { emailAuthFeedback, googleAuthFeedback, guestAuthFeedback, phoneAuthFeedback } from "../utils/authFeedback.js";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const authRequest = useRef(false);
  const emailInput = useRef(null);
  const passwordInput = useRef(null);
  const resetPasswordButton = useRef(null);
  const phoneVerifier = useRef(null);
  const loading = Boolean(pendingAction);

  const [authMode, setAuthMode] = useState("default");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [otp, setOtp] = useState("");
  const [confirmationResult, setConfirmationResult] = useState(null);

  useEffect(() => () => {
    phoneVerifier.current?.clear();
    phoneVerifier.current = null;
  }, []);

  async function runAuth(action, request, explainError) {
    if (authRequest.current) return;
    authRequest.current = true;
    setPendingAction(action);
    setFeedback(null);
    try {
      await request();
    } catch (error) {
      console.info({ event: "firebase_auth_error", action, code: error?.code || "unknown" });
      setFeedback(explainError(error));
    } finally {
      authRequest.current = false;
      setPendingAction(null);
    }
  }

  const handleGoogleSignIn = () => runAuth(
    "google", () => signInWithPopup(auth, new GoogleAuthProvider()), googleAuthFeedback,
  );

  const handleEmailAuth = (event) => {
    event.preventDefault();
    const request = isSignUp ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
    return runAuth(isSignUp ? "email_sign_up" : "email_sign_in", () => request(auth, email.trim(), password),
      (error) => emailAuthFeedback(error, isSignUp));
  };

  const handleGuestSignIn = () => runAuth("guest", () => signInAnonymously(auth), guestAuthFeedback);

  const handlePhoneAuth = (event) => {
    event.preventDefault();
    return runAuth("phone", async () => {
      phoneVerifier.current ??= new RecaptchaVerifier(auth, "recaptcha-container", { size: "invisible" });
      setConfirmationResult(await signInWithPhoneNumber(auth, phoneNumber.trim(), phoneVerifier.current));
      setOtp("");
      setAuthMode("otp");
    }, (error) => {
      phoneVerifier.current?.clear();
      phoneVerifier.current = null;
      return phoneAuthFeedback(error);
    });
  };

  const handleOtpVerify = (event) => {
    event.preventDefault();
    if (confirmationResult) return runAuth("otp", () => confirmationResult.confirm(otp), phoneAuthFeedback);
  };

  const switchEmailMode = (signUp) => {
    if (authRequest.current) return;
    setIsSignUp(signUp);
    setPassword("");
    setShowPassword(false);
    setFeedback(null);
    (email.trim() ? passwordInput : emailInput).current?.focus();
  };

  const resetToDefault = () => {
    setAuthMode("default");
    setPhoneNumber("");
    setOtp("");
    setFeedback(null);
    setConfirmationResult(null);
  };

  return (
    <div className="min-h-[100dvh] flex items-start sm:items-center justify-center py-6 px-4 sm:p-6 md:p-8 overflow-y-auto">
      <div className="w-full max-w-md my-auto">
        <div className="glass rounded-2xl p-5 sm:p-8 animate-fade-in">
          {/* Header */}
          <div className="text-center mb-6 sm:mb-8">
            <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-darkZinc mb-3 sm:mb-4">
              <LogIn className="w-7 h-7 sm:w-8 sm:h-8 text-primaryWhite" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold mb-2">
              {isSignUp ? "Create an Account" : "Welcome Back"}
            </h1>
            <p className="text-sm sm:text-base text-mutedGrey">
              {isSignUp
                ? "Join Echo and start your journey"
                : "Where your thoughts echo through intelligence"}
            </p>
          </div>

          {feedback && (
            <div className={`mb-4 p-3 rounded-lg border text-sm ${feedback.tone === "hint"
              ? "bg-teal-500/10 border-teal-500/50 text-teal-300"
              : "bg-red-500/10 border-red-500/50 text-red-400"}`}>
              <p role={feedback.tone === "hint" ? "status" : "alert"}>{feedback.message}</p>
              {feedback.action && (
                <button
                  type="button"
                  onClick={() => switchEmailMode(feedback.action === "sign-up")}
                  className="mt-2 font-medium underline underline-offset-2 hover:text-white"
                >
                  {feedback.action === "sign-up" ? "Create an account" : "Go to sign in"}
                </button>
              )}
            </div>
          )}

          {/* Default Mode - Google, Phone, Email */}
          {authMode === "default" && (
            <>
              {/* Google Sign-In */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 sm:gap-3 px-4 sm:px-6 py-2.5 sm:py-3 bg-primaryWhite text-richBlack rounded-xl text-sm sm:text-base font-medium hover:bg-opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed mb-4"
              >
                <svg className="w-4 h-4 sm:w-5 sm:h-5" viewBox="0 0 24 24">
                  <path
                    fill="currentColor"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="currentColor"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                {pendingAction === "google" ? "Signing in..." : "Continue with Google"}
              </button>

              {/* Phone Sign-In - Requires Blaze Plan */}
              {/* Uncomment when Firebase Blaze plan is enabled */}
              {/* <button
                onClick={() => setAuthMode("phone")}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 px-6 py-3 bg-primaryWhite text-richBlack rounded-xl font-medium hover:bg-opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed mb-6"
              >
                <Phone className="w-5 h-5" />
                Continue with Phone
              </button> */}

              {/* Divider */}
              <div className="relative mb-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-subtleGrey"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-4 bg-darkZinc text-mutedGrey">or</span>
                </div>
              </div>

              {/* Email/Password Form */}
              <form
                onSubmit={handleEmailAuth}
                className="space-y-3 sm:space-y-4"
              >
                <div>
                  <label htmlFor="echo-auth-email" className="block text-xs sm:text-sm text-mutedGrey mb-1.5 sm:mb-2">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 sm:w-5 sm:h-5 text-mutedGrey" />
                    <input
                      id="echo-auth-email"
                      ref={emailInput}
                      name="email"
                      type="email"
                      autoComplete={isSignUp ? "email" : "username"}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setFeedback(null);
                      }}
                      placeholder="your@email.com"
                      required
                      disabled={loading}
                      className="w-full pl-10 sm:pl-11 pr-4 py-2.5 sm:py-3 text-sm sm:text-base bg-darkZinc border border-subtleGrey rounded-xl text-primaryWhite placeholder-mutedGrey focus:outline-none focus:ring-2 focus:ring-primaryWhite/20 transition-all disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="echo-auth-password" className="block text-xs sm:text-sm text-mutedGrey mb-1.5 sm:mb-2">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="echo-auth-password"
                      ref={passwordInput}
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={isSignUp ? "new-password" : "current-password"}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setFeedback(null);
                      }}
                      placeholder="••••••••"
                      minLength={isSignUp ? 6 : undefined}
                      required
                      disabled={loading}
                      className="w-full px-4 pr-10 sm:pr-11 py-2.5 sm:py-3 text-sm sm:text-base bg-darkZinc border border-subtleGrey rounded-xl text-primaryWhite placeholder-mutedGrey focus:outline-none focus:ring-2 focus:ring-primaryWhite/20 transition-all disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      disabled={loading}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-mutedGrey hover:text-primaryWhite transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4 sm:w-5 sm:h-5" />
                      ) : (
                        <Eye className="w-4 h-4 sm:w-5 sm:h-5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Forgot Password Link - Only show on Sign In */}
                {!isSignUp && (
                  <div className="text-right">
                    <button
                      type="button"
                      ref={resetPasswordButton}
                      onClick={() => setShowResetModal(true)}
                      disabled={loading}
                      className="text-sm text-teal-400 hover:text-teal-300 transition-colors"
                    >
                      Forgot Password?
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full px-4 sm:px-6 py-2.5 sm:py-3 text-sm sm:text-base bg-darkZinc border border-subtleGrey rounded-xl text-primaryWhite font-medium hover:bg-subtleGrey transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {pendingAction === "email_sign_up" || pendingAction === "email_sign_in"
                    ? (isSignUp ? "Creating account..." : "Signing in...")
                    : isSignUp
                    ? "Create Account"
                    : "Sign In"}
                </button>
              </form>

              {/* Toggle Sign Up/Sign In */}
              <button
                type="button"
                onClick={() => switchEmailMode(!isSignUp)}
                disabled={loading}
                className="w-full mt-3 sm:mt-4 text-center text-xs sm:text-sm text-mutedGrey hover:text-primaryWhite transition-colors"
              >
                {isSignUp
                  ? "Already have an account? Log in"
                  : "Don't have an account? Sign up"}
              </button>

              {/* Divider */}
              <div className="relative my-4 sm:my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-subtleGrey"></div>
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-2 bg-darkZinc text-mutedGrey">or</span>
                </div>
              </div>

              {/* Guest Mode Button */}
              <button
                type="button"
                onClick={handleGuestSignIn}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-3 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm bg-transparent border border-white/20 text-white/70 rounded-xl font-medium hover:bg-white/10 hover:text-white hover:border-white/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <UserX className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                {pendingAction === "guest" ? "Starting guest session..." : "Continue as Guest"}
              </button>
            </>
          )}

          {/* Phone Mode - Enter Phone Number */}
          {authMode === "phone" && (
            <>
              <button
                onClick={resetToDefault}
                disabled={loading}
                className="flex items-center gap-2 text-sm text-mutedGrey hover:text-primaryWhite transition-colors mb-6"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>

              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-gradient-to-br from-teal-600 to-teal-700 mb-4 shadow-lg shadow-teal-500/30">
                  <Phone className="w-8 h-8 text-white" />
                </div>
                <h2 className="text-2xl font-bold mb-2">Phone Login</h2>
                <p className="text-mutedGrey text-sm">
                  We'll send you a verification code
                </p>
              </div>

              <form onSubmit={handlePhoneAuth} className="space-y-4">
                <div>
                  <label className="block text-sm text-mutedGrey mb-2">
                    Phone Number
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-mutedGrey" />
                    <input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+1 234 567 8900"
                      required
                      disabled={loading}
                      className="w-full pl-11 pr-4 py-3 bg-darkZinc border border-subtleGrey rounded-xl text-primaryWhite placeholder-mutedGrey focus:outline-none focus:ring-2 focus:ring-teal-500/20 transition-all disabled:opacity-50"
                    />
                  </div>
                  <p className="text-xs text-mutedGrey mt-2">
                    Include country code (e.g., +1 for US)
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full px-6 py-3 bg-gradient-to-r from-teal-500 to-teal-600 text-white rounded-xl font-medium hover:from-teal-600 hover:to-teal-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-teal-500/20"
                >
                  {loading ? "Sending Code..." : "Send Code"}
                </button>
              </form>
            </>
          )}

          {/* OTP Mode - Verify Code */}
          {authMode === "otp" && (
            <>
              <button
                onClick={resetToDefault}
                disabled={loading}
                className="flex items-center gap-2 text-sm text-mutedGrey hover:text-primaryWhite transition-colors mb-6"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>

              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-gradient-to-br from-teal-600 to-teal-700 mb-4 shadow-lg shadow-teal-500/30">
                  <Phone className="w-8 h-8 text-white" />
                </div>
                <h2 className="text-2xl font-bold mb-2">Enter Code</h2>
                <p className="text-mutedGrey text-sm">
                  Enter the 6-digit code sent to
                  <br />
                  <span className="text-teal-400">{phoneNumber}</span>
                </p>
              </div>

              <form onSubmit={handleOtpVerify} className="space-y-4">
                <div>
                  <label className="block text-sm text-mutedGrey mb-2">
                    Verification Code
                  </label>
                  <input
                    type="text"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="123456"
                    required
                    maxLength={6}
                    disabled={loading}
                    className="w-full px-4 py-3 bg-darkZinc border border-subtleGrey rounded-xl text-primaryWhite placeholder-mutedGrey text-center text-2xl tracking-widest focus:outline-none focus:ring-2 focus:ring-teal-500/20 transition-all disabled:opacity-50"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || otp.length !== 6}
                  className="w-full px-6 py-3 bg-gradient-to-r from-teal-500 to-teal-600 text-white rounded-xl font-medium hover:from-teal-600 hover:to-teal-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-teal-500/20"
                >
                  {loading ? "Verifying..." : "Verify & Login"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setAuthMode("phone");
                  }}
                  disabled={loading}
                  className="w-full text-center text-sm text-teal-400 hover:text-teal-300 transition-colors"
                >
                  Didn't receive code? Resend
                </button>
              </form>
            </>
          )}

          {/* Hidden ReCAPTCHA container */}
          <div id="recaptcha-container"></div>
        </div>

        {/* Footer */}
        <p className="text-center text-mutedGrey text-xs sm:text-sm mt-4 sm:mt-6 px-4">
          By signing in, you agree to our Terms and Privacy Policy
        </p>
      </div>

      {/* Reset Password Modal */}
      {showResetModal && (
        <ResetPasswordModal
          initialEmail={email}
          onClose={() => {
            setShowResetModal(false);
            resetPasswordButton.current?.focus();
          }}
        />
      )}
    </div>
  );
}
