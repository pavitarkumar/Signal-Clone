"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type Auth,
  type ConfirmationResult,
} from "firebase/auth";

export const IS_FIREBASE_OTP_ENABLED =
  process.env.NEXT_PUBLIC_OTP_PROVIDER === "firebase";

const FIREBASE_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

let activeRecaptcha: RecaptchaVerifier | null = null;
let activeConfirmation: ConfirmationResult | null = null;

function getFirebaseAuth(): Auth {
  if (
    !FIREBASE_CONFIG.apiKey ||
    !FIREBASE_CONFIG.authDomain ||
    !FIREBASE_CONFIG.projectId ||
    !FIREBASE_CONFIG.appId
  ) {
    throw new Error("Firebase web config is incomplete in environment variables.");
  }
  const app: FirebaseApp = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  return getAuth(app);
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
  clearRecaptcha();
}

export function hasActiveFirebaseConfirmation(): boolean {
  return activeConfirmation !== null;
}

export function isPhoneLikeInput(raw: string): boolean {
  const compact = raw.trim().replace(/[\s\-()]/g, "");
  return /^\+?\d{7,15}$/.test(compact);
}

export function normalizeIndianPhoneClient(raw: string): string | null {
  const compact = raw.trim().replace(/[\s\-()]/g, "");
  if (/^\+91\d{10}$/.test(compact)) return compact;
  if (/^91\d{10}$/.test(compact)) return `+${compact}`;
  if (/^0\d{10}$/.test(compact)) return `+91${compact.slice(1)}`;
  if (/^\d{10}$/.test(compact)) return `+91${compact}`;
  return null;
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
      return "This domain is not authorized in Firebase Console Auth settings.";
    case "auth/invalid-verification-code":
      return "Incorrect verification code. Please check the 6-digit SMS code.";
    case "auth/code-expired":
      return "This verification code has expired. Tap Resend Code.";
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
  const auth = getFirebaseAuth();
  const verifier = new RecaptchaVerifier(auth, containerId, {
    size: "invisible",
    "expired-callback": () => {
      clearRecaptcha();
    },
  });
  activeRecaptcha = verifier;

  try {
    await verifier.render();
    activeConfirmation = await signInWithPhoneNumber(auth, phoneE164, verifier);
  } catch (err) {
    clearRecaptcha();
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function confirmFirebasePhoneOtp(code: string): Promise<string> {
  if (!activeConfirmation) {
    throw new Error(
      "Verification session expired (or page refreshed). Tap Resend Code or go back."
    );
  }
  try {
    const credential = await activeConfirmation.confirm(code);
    const idToken = await credential.user.getIdToken(true);
    activeConfirmation = null;
    clearRecaptcha();
    return idToken;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}
