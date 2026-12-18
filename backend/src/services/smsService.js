/**
 * Real SMS Delivery Service for India (Twilio & MSG91).
 * Never pretends an SMS was sent if provider credentials are missing or delivery fails.
 */

const isConfigured = (val) =>
  Boolean(val) && !String(val).startsWith("replace_with_");

export const normalizeIndianPhone = (rawPhone) => {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  let tenDigit = "";
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    tenDigit = digits;
  } else if (digits.length === 12 && digits.startsWith("91") && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    tenDigit = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0") && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    tenDigit = digits.slice(1);
  }
  if (!tenDigit) return null;
  return `+91${tenDigit}`;
};

export const buildEmergencySmsBody = ({
  patientName,
  patientPhone,
  mapsUrl,
  manualAddress,
  timestamp,
}) => {
  const locationLine = mapsUrl
    ? `Current Location: ${mapsUrl}`
    : `Location: ${manualAddress || "Unavailable"}`;

  return [
    "EMERGENCY ALERT - SwiftMed",
    "",
    `Patient: ${patientName}`,
    `Phone: ${patientPhone}`,
    "Emergency: The patient needs immediate assistance.",
    "",
    locationLine,
    "",
    `Time: ${new Date(timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`,
    "",
    "Please contact the patient immediately.",
  ].join("\n");
};

const sendViaTwilio = async (toE164, body) => {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const params = new URLSearchParams({ To: toE164, From: from, Body: body });

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.message || `Twilio error (${res.status})`);
  }
  return { provider: "TWILIO", messageId: data.sid };
};

const sendViaMsg91 = async (toE164, body) => {
  const authKey = process.env.MSG91_AUTH_KEY;
  const senderId = process.env.MSG91_SENDER_ID || "SWFTMD";
  const mobile = toE164.replace(/^\+/, ""); // 91XXXXXXXXXX

  const res = await fetch("https://api.msg91.com/api/v2/sendsms", {
    method: "POST",
    headers: {
      authkey: authKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: senderId,
      route: "4",
      country: "91",
      sms: [{ message: body, to: [mobile] }],
    }),
  });
  const data = await res.json();
  if (!res.ok || data?.type === "error") {
    throw new Error(data?.message || `MSG91 error (${res.status})`);
  }
  return { provider: "MSG91", messageId: data?.message || "msg91-queued" };
};

export const sendEmergencySmsToContacts = async (contacts, smsParams) => {
  const body = buildEmergencySmsBody(smsParams);
  const hasTwilio =
    isConfigured(process.env.TWILIO_ACCOUNT_SID) &&
    isConfigured(process.env.TWILIO_AUTH_TOKEN) &&
    isConfigured(process.env.TWILIO_FROM_NUMBER);
  const hasMsg91 = isConfigured(process.env.MSG91_AUTH_KEY);

  const results = [];
  for (const contact of contacts) {
    const normalized = normalizeIndianPhone(contact.phone);
    if (!normalized) {
      results.push({
        name: contact.name,
        relationship: contact.relationship || "Emergency Contact",
        phone: contact.phone,
        status: "FAILED",
        provider: "NONE",
        error: "Invalid Indian mobile number format.",
        attemptedAt: new Date(),
      });
      continue;
    }

    if (!hasTwilio && !hasMsg91) {
      results.push({
        name: contact.name,
        relationship: contact.relationship || "Emergency Contact",
        phone: normalized,
        status: "NOT_CONFIGURED",
        provider: "NONE",
        error:
          "SMS provider credentials (Twilio or MSG91) are not configured on the server.",
        attemptedAt: new Date(),
      });
      continue;
    }

    try {
      const sent = hasTwilio
        ? await sendViaTwilio(normalized, body)
        : await sendViaMsg91(normalized, body);

      results.push({
        name: contact.name,
        relationship: contact.relationship || "Emergency Contact",
        phone: normalized,
        status: "SENT",
        provider: sent.provider,
        messageId: sent.messageId,
        attemptedAt: new Date(),
      });
    } catch (err) {
      results.push({
        name: contact.name,
        relationship: contact.relationship || "Emergency Contact",
        phone: normalized,
        status: "FAILED",
        provider: hasTwilio ? "TWILIO" : "MSG91",
        error: err.message,
        attemptedAt: new Date(),
      });
    }
  }

  return results;
};
