import crypto from "node:crypto";
import SmsQueueItem from "../models/SmsQueueItem.js";

const isConfiguredValue = (val) => {
  const s = String(val || "").trim();
  return Boolean(s) && !s.startsWith("replace_with_");
};

export const getAndroidSmsGatewayConfig = () => {
  const gatewayUrl = (process.env.ANDROID_SMS_GATEWAY_URL || "").trim().replace(/\/+$/, "");
  const gatewayToken = (process.env.ANDROID_SMS_GATEWAY_TOKEN || "").trim();
  const configured = isConfiguredValue(gatewayUrl) && isConfiguredValue(gatewayToken);
  return { gatewayUrl, gatewayToken, configured };
};

export const verifyGatewayAuthHeader = (authHeader = "") => {
  const { gatewayToken } = getAndroidSmsGatewayConfig();
  if (!isConfiguredValue(gatewayToken)) return false;

  const provided = String(authHeader || "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!provided) return false;

  const a = Buffer.from(gatewayToken);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

/**
 * Normalizes an Indian mobile number to E.164 (+91XXXXXXXXXX).
 * Returns "" if invalid.
 */
export const formatIndianMobileForGateway = (rawPhone) => {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (
    digits.length === 12 &&
    digits.startsWith("91") &&
    /^[6-9]\d{9}$/.test(digits.slice(2))
  ) {
    return `+${digits}`;
  }
  if (
    digits.length === 11 &&
    digits.startsWith("0") &&
    /^[6-9]\d{9}$/.test(digits.slice(1))
  ) {
    return `+91${digits.slice(1)}`;
  }
  return "";
};

export const buildEmergencySmsMessage = ({
  patientName,
  emergencyType,
  requestCode,
  mapsUrl,
  manualAddress,
  capturedAt,
}) => {
  const timeIst = new Date(capturedAt || Date.now()).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
  const locationPart = mapsUrl || manualAddress || "Location unavailable";
  return [
    "EMERGENCY SOS - SwiftMed",
    `Patient: ${patientName || "Patient"}`,
    `Type: ${emergencyType || "Medical Emergency"}`,
    `Ref ID: ${requestCode || "N/A"}`,
    `Location: ${locationPart}`,
    `Time: ${timeIst}`,
  ].join("\n");
};

/**
 * Queues emergency SMS items in MongoDB (duplicate-safe per requestCode + recipient)
 * and attempts immediate authenticated push to the dedicated Android SMS gateway
 * if configured. Never fakes delivery — only reports pending / sending / accepted / failed / delivered.
 */
export const dispatchEmergencySmsViaAndroidGateway = async ({
  emergencyId,
  phones = [],
  requestCode,
  patientName,
  emergencyType,
  mapsUrl,
  manualAddress,
  capturedAt,
  mockTransport = null, // Optional test hook (never used in production)
}) => {
  const recipients = [
    ...new Set(phones.map(formatIndianMobileForGateway).filter(Boolean)),
  ];

  if (recipients.length === 0) {
    return {
      status: "no_recipients",
      configured: getAndroidSmsGatewayConfig().configured,
      queued: [],
      accepted: [],
      failed: [],
      message: "No valid Indian emergency contact phone numbers available.",
    };
  }

  const message = buildEmergencySmsMessage({
    patientName,
    emergencyType,
    requestCode,
    mapsUrl,
    manualAddress,
    capturedAt,
  });

  // Persist idempotently in SmsQueueItem (unique index on requestCode + recipient)
  const queueItems = [];
  for (const recipient of recipients) {
    try {
      const existing = await SmsQueueItem.findOne({ requestCode, recipient });
      if (existing) {
        queueItems.push(existing);
        continue;
      }
      const created = await SmsQueueItem.create({
        emergencyId,
        requestCode,
        recipient,
        message,
        status: "pending",
      });
      queueItems.push(created);
    } catch (err) {
      if (err?.code === 11000) {
        const dup = await SmsQueueItem.findOne({ requestCode, recipient });
        if (dup) queueItems.push(dup);
      }
    }
  }

  const cfg = getAndroidSmsGatewayConfig();
  if (!cfg.configured && !mockTransport) {
    return {
      status: "not_configured",
      configured: false,
      queued: queueItems.map((i) => i.recipient),
      accepted: [],
      failed: [],
      message:
        "Android SMS gateway is not configured yet. SMS alerts are queued as pending (set ANDROID_SMS_GATEWAY_URL and ANDROID_SMS_GATEWAY_TOKEN in backend/.env).",
    };
  }

  const accepted = [];
  const failed = [];
  const pending = [];

  for (const item of queueItems) {
    // Do NOT retry an SMS already confirmed as submitted/accepted/delivered
    if (item.status === "accepted" || item.status === "delivered") {
      accepted.push(item.recipient);
      continue;
    }

    item.status = "sending";
    item.attempts += 1;
    await item.save();

    try {
      let result;
      if (mockTransport) {
        result = await mockTransport({
          queueId: item._id.toString(),
          requestCode,
          to: item.recipient,
          message: item.message,
        });
      } else {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(`${cfg.gatewayUrl}/send`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.gatewayToken}`,
            "X-Idempotency-Key": `${requestCode}:${item.recipient}`,
          },
          body: JSON.stringify({
            queueId: item._id.toString(),
            requestCode,
            to: item.recipient,
            message: item.message,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body?.message || `Gateway returned HTTP ${res.status}`);
        }
        result = {
          ok: true,
          status: body?.status === "delivered" ? "delivered" : "accepted",
          providerMessageId: body?.messageId || body?.id || null,
        };
      }

      if (result?.ok) {
        item.status = result.status === "delivered" ? "delivered" : "accepted";
        item.providerMessageId = result.providerMessageId || undefined;
        item.submittedAt = new Date();
        if (item.status === "delivered") item.deliveredAt = new Date();
        item.lastError = undefined;
        await item.save();
        accepted.push(item.recipient);
      } else {
        item.status = "failed";
        item.lastError = result?.error || "Gateway rejected SMS.";
        await item.save();
        failed.push({ recipient: item.recipient, error: item.lastError });
      }
    } catch (err) {
      // Gateway offline / unreachable -> leave safely in "pending" for later retry
      const isNetworkOrTimeout =
        err?.name === "AbortError" ||
        err?.name === "TypeError" ||
        /fetch|econn|enotfound|timeout|offline/i.test(String(err?.message || ""));

      item.status = isNetworkOrTimeout ? "pending" : "failed";
      item.lastError =
        err?.name === "AbortError"
          ? "Android SMS gateway timed out (kept pending)."
          : String(err?.message || "Gateway error");
      await item.save();

      if (isNetworkOrTimeout) {
        pending.push(item.recipient);
      } else {
        failed.push({ recipient: item.recipient, error: item.lastError });
      }
    }
  }

  let status = "pending";
  if (accepted.length === queueItems.length) {
    status = "accepted";
  } else if (accepted.length > 0) {
    status = "partial";
  } else if (failed.length > 0 && pending.length === 0) {
    status = "failed";
  }

  return {
    status,
    configured: cfg.configured || Boolean(mockTransport),
    queued: pending,
    accepted,
    failed,
    message:
      status === "accepted"
        ? `Android gateway accepted SMS for ${accepted.length} contact(s). Final carrier delivery awaits delivery report.`
        : status === "partial"
        ? `Android gateway accepted ${accepted.length} SMS; ${pending.length} pending, ${failed.length} failed.`
        : status === "pending"
        ? `Android SMS gateway offline — ${pending.length} SMS queued as pending for safe retry.`
        : `Android SMS gateway failed for ${failed.length} contact(s).`,
  };
};
