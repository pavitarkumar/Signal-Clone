"use client";

import type { FirebaseApp } from "firebase/app";
import type { Auth, ConfirmationResult, RecaptchaVerifier } from "firebase/auth";
import {
  FB_VERIFICATION_ID_KEY,
  FB_VERIFICATION_PHONE_KEY,
  FB_VERIFIED_PHONE_KEY,
  FB_VERIFIED_TOKEN_KEY,
  clearStoredFirebaseVerificationState,
  hasActiveFirebaseConfirmation as hasStoredFirebaseConfirmation,
  readFirebaseSessionItem,
  writeFirebaseSessionItem,
} from "@/lib/firebaseCore";

export {
  IS_FIREBASE_OTP_ENABLED,
  isPhoneLikeInput,
  normalizeIndianPhoneClient,
} from "@/lib/firebaseCore";

const FIREBASE_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

let activeRecaptcha: RecaptchaVerifier | null = null;
let activeConfirmation: ConfirmationResult | null = null;
let firebaseSdkInitialized = false;

async function loadFirebaseModules() {
  const [appMod, authMod] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
  ]);
  return { appMod, authMod };
}

async function getFirebaseAuth() {
  if (
    !FIREBASE_CONFIG.apiKey ||
    !FIREBASE_CONFIG.authDomain ||
    !FIREBASE_CONFIG.projectId ||
    !FIREBASE_CONFIG.appId
  ) {
    throw new Error("Firebase web config is incomplete in environment variables.");
  }
  const { appMod, authMod } = await loadFirebaseModules();
  const app: FirebaseApp = appMod.getApps().length
    ? appMod.getApp()
    : appMod.initializeApp(FIREBASE_CONFIG);
  firebaseSdkInitialized = true;
  return { auth: authMod.getAuth(app) as Auth, authMod, appMod };
}

export function clearRecaptcha(): void {
  if (activeRecaptcha) {
    try {
      activeRecaptcha.clear();
    } catch {
      // ignore if already unmounted
    }
    activeRecaptcha = null;
  }
}

export function clearFirebaseOtpSession(): void {
  activeConfirmation = null;
  clearStoredFirebaseVerificationState();
  clearRecaptcha();
  if (typeof window !== "undefined" && firebaseSdkInitialized) {
    void loadFirebaseModules()
      .then(({ appMod, authMod }) => {
        if (appMod.getApps().length > 0) {
          return authMod.signOut(authMod.getAuth(appMod.getApp()));
        }
        return undefined;
      })
      .catch(() => {
        // ignore Firebase signOut errors
      });
  }
}

export function markFirebaseSessionConsumed(): void {
  activeConfirmation = null;
  clearStoredFirebaseVerificationState();
  clearRecaptcha();
}

export function hasActiveFirebaseConfirmation(expectedPhone?: string): boolean {
  if (activeConfirmation !== null) return true;
  return hasStoredFirebaseConfirmation(expectedPhone);
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "auth/invalid-phone-number":
      return "Enter a valid Indian mobile number (+91 followed by 10 digits).";
    case "auth/too-many-requests":
      return "Too many OTP attempts. Please wait a minute and try again.";
    case "auth/quota-exceeded":
      return "SMS quota reached for this demo project. Try a username or demo button.";
    case "auth/captcha-check-failed":
      return "reCAPTCHA verification failed. Please try again.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Console Auth settings (add localhost and 127.0.0.1).";
    case "auth/invalid-app-credential":
      return "Firebase rejected app verification (auth/invalid-app-credential). In Firebase Console -> Authentication -> Sign-in method enable Phone, add localhost/127.0.0.1 under Authorized domains, use Blaze or Phone numbers for testing, and disable ad-blockers.";
    case "auth/billing-not-enabled":
      return "Firebase live SMS requires Blaze billing in Firebase Console, or add a test number under Authentication -> Sign-in method -> Phone -> Phone numbers for testing.";
    case "auth/invalid-verification-code":
      return "Incorrect verification code. Please check the 6-digit SMS code.";
    case "auth/code-expired":
    case "auth/session-expired":
      return "Verification code expired. Tap Resend Code to get a new SMS.";
    case "auth/network-request-failed":
      return "Network error contacting Firebase. Check your connection and try again.";
    default:
      return err instanceof Error ? err.message : "Phone verification failed. Try again.";
  }
}

export async function sendFirebasePhoneOtp(
  phoneE164: string,
  containerId = "recaptcha-container"
): Promise<void> {
  if (typeof window === "undefined") return;
  const container = document.getElementById(containerId);
  if (!container) {
    throw new Error("reCAPTCHA container is not ready. Please try again.");
  }

  clearRecaptcha();
  activeConfirmation = null;
  clearStoredFirebaseVerificationState();
  container.replaceChildren();
  const mountNode = document.createElement("div");
  container.appendChild(mountNode);

  const { auth, authMod } = await getFirebaseAuth();
  const verifier = new authMod.RecaptchaVerifier(auth, mountNode, {
    size: "invisible",
    "expired-callback": () => {
      clearRecaptcha();
    },
  });
  activeRecaptcha = verifier;

  try {
    const confirmation = await authMod.signInWithPhoneNumber(auth, phoneE164, verifier);
    activeConfirmation = confirmation;
    writeFirebaseSessionItem(FB_VERIFICATION_ID_KEY, confirmation.verificationId);
    writeFirebaseSessionItem(FB_VERIFICATION_PHONE_KEY, phoneE164);
    clearRecaptcha();
    container.replaceChildren();
  } catch (err) {
    clearRecaptcha();
    container.replaceChildren();
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function confirmFirebasePhoneOtp(
  code: string,
  expectedPhone?: string
): Promise<string> {
  const { auth, authMod } = await getFirebaseAuth();

  // If OTP was already verified by Firebase (e.g. backend wake-up failed earlier), reuse token
  const cachedToken = readFirebaseSessionItem(FB_VERIFIED_TOKEN_KEY);
  const cachedPhone = readFirebaseSessionItem(FB_VERIFIED_PHONE_KEY);
  if (cachedToken && (!expectedPhone || cachedPhone === expectedPhone)) {
    if (auth.currentUser && (!expectedPhone || auth.currentUser.phoneNumber === expectedPhone)) {
      const freshToken = await auth.currentUser.getIdToken(true);
      writeFirebaseSessionItem(FB_VERIFIED_TOKEN_KEY, freshToken);
      return freshToken;
    }
    return cachedToken;
  }

  const savedId = readFirebaseSessionItem(FB_VERIFICATION_ID_KEY);
  const savedPhone = readFirebaseSessionItem(FB_VERIFICATION_PHONE_KEY);
  const canUseSavedId = Boolean(
    savedId && (!expectedPhone || !savedPhone || savedPhone === expectedPhone)
  );

  if (!activeConfirmation && !canUseSavedId) {
    throw new Error(
      "Verification session expired. Tap Resend Code to receive a new SMS."
    );
  }

  try {
    const credential = activeConfirmation
      ? await activeConfirmation.confirm(code)
      : await authMod.signInWithCredential(
          auth,
          authMod.PhoneAuthProvider.credential(savedId, code)
        );
    const idToken = await credential.user.getIdToken(true);
    writeFirebaseSessionItem(FB_VERIFIED_TOKEN_KEY, idToken);
    if (expectedPhone || credential.user.phoneNumber) {
      writeFirebaseSessionItem(
        FB_VERIFIED_PHONE_KEY,
        expectedPhone || credential.user.phoneNumber || ""
      );
    }
    clearRecaptcha();
    return idToken;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}
