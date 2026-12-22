import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const isValidPublicValue = (val) => {
  const s = String(val || "").trim();
  return Boolean(s) && !s.startsWith("replace_with_");
};

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || "").trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "").trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || "").trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "").trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "").trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || "").trim(),
};

export const isFirebaseConfigured =
  isValidPublicValue(firebaseConfig.apiKey) &&
  isValidPublicValue(firebaseConfig.authDomain) &&
  isValidPublicValue(firebaseConfig.projectId) &&
  isValidPublicValue(firebaseConfig.appId);

export const firebaseApp = isFirebaseConfigured
  ? getApps().length > 0
    ? getApp()
    : initializeApp(firebaseConfig)
  : null;

export const firebaseAuth = firebaseApp ? getAuth(firebaseApp) : null;
export const firestoreDb = firebaseApp ? getFirestore(firebaseApp) : null;

// Safe status helper — never returns API keys or credentials
export const getFirebaseConfigStatus = () => ({
  configured: isFirebaseConfigured,
  projectId: isFirebaseConfigured ? firebaseConfig.projectId : null,
  services: {
    auth: Boolean(firebaseAuth),
    firestore: Boolean(firestoreDb),
    // Firebase Storage intentionally skipped by default for Spark (free) plan compatibility
    storage: false,
  },
});
