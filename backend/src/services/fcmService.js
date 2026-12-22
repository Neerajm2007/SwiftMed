import fs from "node:fs";
import admin from "firebase-admin";
import User from "../models/User.js";

let fcmInitialized = false;
let fcmConfigError = "";

const isConfiguredValue = (val) => {
  const s = String(val || "").trim();
  return Boolean(s) && !s.startsWith("replace_with_");
};

export const getFcmConfigStatus = () => {
  const serviceAccountPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "").trim();
  const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").trim();

  const hasFile =
    isConfiguredValue(serviceAccountPath) && fs.existsSync(serviceAccountPath);
  const hasInline =
    isConfiguredValue(projectId) &&
    isConfiguredValue(clientEmail) &&
    isConfiguredValue(privateKey);

  return {
    configured: hasFile || hasInline,
    mode: hasFile ? "service_account_file" : hasInline ? "env_credentials" : "unconfigured",
    initialized: fcmInitialized,
    error: fcmConfigError || null,
  };
};

const ensureFirebaseInitialized = () => {
  if (fcmInitialized && admin.apps.length > 0) return true;
  if (admin.apps.length > 0) {
    fcmInitialized = true;
    return true;
  }

  const serviceAccountPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "").trim();
  const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  const rawPrivateKey = (process.env.FIREBASE_PRIVATE_KEY || "").trim();

  try {
    if (isConfiguredValue(serviceAccountPath) && fs.existsSync(serviceAccountPath)) {
      const json = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));
      admin.initializeApp({ credential: admin.credential.cert(json) });
      fcmInitialized = true;
      fcmConfigError = "";
      return true;
    }

    if (
      isConfiguredValue(projectId) &&
      isConfiguredValue(clientEmail) &&
      isConfiguredValue(rawPrivateKey)
    ) {
      const privateKey = rawPrivateKey.replace(/\\n/g, "\n");
      admin.initializeApp({
        credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
      });
      fcmInitialized = true;
      fcmConfigError = "";
      return true;
    }

    return false;
  } catch (err) {
    fcmConfigError = err.message || "Firebase initialization failed.";
    return false;
  }
};

/**
 * Dispatches Firebase Cloud Messaging push notifications to opted-in users
 * (admins + registered emergency contacts with stored device tokens).
 * Deduplicates tokens, removes invalid/expired tokens automatically,
 * and never fakes success when FCM is unconfigured.
 */
export const sendEmergencyFcmAlerts = async ({
  userIds = [],
  requestCode,
  patientName,
  emergencyType,
  mapsUrl,
  mockSender = null, // Optional test hook (never used in production)
}) => {
  const uniqueUserIds = [...new Set(userIds.map(String).filter(Boolean))];
  if (uniqueUserIds.length === 0) {
    return {
      status: "no_tokens",
      configured: getFcmConfigStatus().configured,
      sentCount: 0,
      failedCount: 0,
      removedTokens: 0,
      message: "No opted-in recipients found for push notifications.",
    };
  }

  const users = await User.find({ _id: { $in: uniqueUserIds }, isActive: true })
    .select("_id fcmTokens")
    .lean();

  const tokenList = [
    ...new Set(
      users
        .flatMap((u) => (Array.isArray(u.fcmTokens) ? u.fcmTokens : []))
        .map((t) => String(t || "").trim())
        .filter(Boolean)
    ),
  ];

  if (tokenList.length === 0) {
    return {
      status: "no_tokens",
      configured: getFcmConfigStatus().configured,
      sentCount: 0,
      failedCount: 0,
      removedTokens: 0,
      message: "No registered Firebase device tokens found for recipients.",
    };
  }

  if (!mockSender && !ensureFirebaseInitialized()) {
    return {
      status: "not_configured",
      configured: false,
      sentCount: 0,
      failedCount: 0,
      removedTokens: 0,
      message:
        fcmConfigError ||
        "Firebase Admin SDK is not configured yet. Set FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY in backend/.env.",
    };
  }

  const payload = {
    notification: {
      title: `EMERGENCY SOS: ${emergencyType || "Medical Emergency"}`,
      body: `${patientName || "Patient"} needs help. Ref: ${requestCode}`,
    },
    data: {
      type: "emergency_sos",
      requestCode: String(requestCode || ""),
      mapsUrl: String(mapsUrl || ""),
      emergencyType: String(emergencyType || ""),
    },
    android: {
      priority: "high",
      notification: {
        channelId: "swiftmed_emergency",
        priority: "max",
      },
    },
    tokens: tokenList,
  };

  try {
    const response = mockSender
      ? await mockSender(payload)
      : await admin.messaging().sendEachForMulticast(payload);

    const invalidTokens = [];
    (response.responses || []).forEach((r, idx) => {
      if (!r.success) {
        const code = r.error?.code || "";
        if (
          code.includes("registration-token-not-registered") ||
          code.includes("invalid-argument") ||
          code.includes("invalid-registration-token")
        ) {
          invalidTokens.push(tokenList[idx]);
        }
      }
    });

    if (invalidTokens.length > 0) {
      await User.updateMany(
        { fcmTokens: { $in: invalidTokens } },
        { $pull: { fcmTokens: { $in: invalidTokens } } }
      );
    }

    const sentCount = Number(response.successCount || 0);
    const failedCount = Number(response.failureCount || 0);
    const status =
      sentCount > 0 && failedCount === 0
        ? "sent"
        : sentCount > 0
        ? "partial"
        : "failed";

    return {
      status,
      configured: true,
      sentCount,
      failedCount,
      removedTokens: invalidTokens.length,
      message:
        sentCount > 0
          ? `Firebase push accepted for ${sentCount} device(s)${
              failedCount > 0 ? `, ${failedCount} failed` : ""
            }.`
          : "Firebase push delivery failed for all registered devices.",
    };
  } catch (err) {
    return {
      status: "failed",
      configured: true,
      sentCount: 0,
      failedCount: tokenList.length,
      removedTokens: 0,
      message: `Firebase push error: ${err.message}`,
    };
  }
};
