import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { firestoreDb, isFirebaseConfigured } from "../config/firebase";

const assertConfigured = () => {
  if (!isFirebaseConfigured || !firestoreDb) {
    throw new Error(
      "Firebase is not configured yet. Set VITE_FIREBASE_* variables in frontend/.env."
    );
  }
};

/**
 * Verifies Cloud Firestore connectivity without modifying existing SwiftMed MongoDB data.
 */
export const testFirestoreConnection = async () => {
  assertConfigured();
  const q = query(collection(firestoreDb, "swiftmed_health"), limit(1));
  await getDocs(q);
  return { ok: true, service: "firestore" };
};

export const saveFirestoreDocument = async (collectionName, docId, payload) => {
  assertConfigured();
  const ref = doc(firestoreDb, collectionName, docId);
  await setDoc(
    ref,
    {
      ...payload,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return { id: docId, saved: true };
};

export const getFirestoreDocument = async (collectionName, docId) => {
  assertConfigured();
  const ref = doc(firestoreDb, collectionName, docId);
  const snap = await getDoc(ref);
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
};
