import nodemailer from "nodemailer";

const isConfiguredValue = (val) => {
  const s = String(val || "").trim();
  return (
    Boolean(s) &&
    !s.startsWith("replace_with_") &&
    !s.includes("example.com")
  );
};

export const getEmailConfig = () => {
  const host = (process.env.EMAIL_HOST || "").trim();
  const port = Number(process.env.EMAIL_PORT || 587);
  const user = (process.env.EMAIL_USER || "").trim();
  const pass = (process.env.EMAIL_PASS || "").trim();
  const brevoApiKey = (process.env.BREVO_API_KEY || "").trim();
  const from = (process.env.EMAIL_FROM || user).trim();
  const smtpConfigured =
    isConfiguredValue(host) &&
    isConfiguredValue(user) &&
    isConfiguredValue(pass) &&
    Number.isFinite(port);
  const brevoApiConfigured =
    isConfiguredValue(brevoApiKey) && isConfiguredValue(from);
  const configured = smtpConfigured || brevoApiConfigured;

  return {
    host,
    port,
    user,
    pass,
    from,
    brevoApiKey,
    smtpConfigured,
    brevoApiConfigured,
    configured,
  };
};

const sendViaBrevoHttpsApi = async ({
  apiKey,
  fromEmail,
  fromName = "SwiftMed Healthcare",
  to,
  subject,
  text,
  html,
}) => {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: fromName, email: fromEmail },
      to: [{ email: to }],
      subject,
      ...(text ? { textContent: text } : {}),
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    let detail = "";
    try {
      const errBody = await res.json();
      detail = errBody?.message || errBody?.code || "";
    } catch {}
    throw new Error(`Brevo API HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }
  return res.json().catch(() => ({}));
};

let cachedTransporter = null;
let cachedKey = "";

const getTransporter = () => {
  const cfg = getEmailConfig();
  if (!cfg.configured) return null;

  const key = `${cfg.host}|${cfg.port}|${cfg.user}`;
  if (cachedTransporter && cachedKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 8000,
  });
  cachedKey = key;
  return cachedTransporter;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeValidEmail = (value) => {
  const email = String(value || "").trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : "";
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Resolves deduplicated valid email recipients:
 * 1. Uses all valid saved emergency-contact emails.
 * 2. If none are valid/present, falls back to the patient's registered email.
 */
export const resolveEmergencyEmailRecipients = ({
  recipients = [],
  fallbackEmail = "",
} = {}) => {
  const contactEmails = [
    ...new Set(recipients.map(normalizeValidEmail).filter(Boolean)),
  ];
  if (contactEmails.length > 0) {
    return { recipients: contactEmails, usedFallback: false };
  }

  const safeFallback = normalizeValidEmail(fallbackEmail);
  if (safeFallback) {
    return { recipients: [safeFallback], usedFallback: true };
  }

  return { recipients: [], usedFallback: false };
};

/**
 * Sends a professional HTML SOS Emergency Email Alert via Brevo SMTP to:
 * 1. Hospital / Admin emergency emails (adminRecipients)
 * 2. Patient's saved emergency-contact emails (with fallback to patient email if none saved)
 * Never fakes delivery status — truthfully reports sent / partial / failed / not_configured.
 */
export const sendEmergencyEmailAlerts = async ({
  recipients = [],
  adminRecipients = [],
  fallbackEmail = "",
  requestCode,
  patientName,
  patientPhone,
  bloodGroup,
  emergencyType,
  description,
  mapsUrl,
  liveTrackingUrl,
  lat,
  lng,
  capturedAt,
  manualAddress,
  hospitalName,
}) => {
  const { recipients: contactRecipients, usedFallback } =
    resolveEmergencyEmailRecipients({ recipients, fallbackEmail });
  const cleanAdminRecipients = [
    ...new Set(adminRecipients.map(normalizeValidEmail).filter(Boolean)),
  ];
  const cleanRecipients = [
    ...new Set([...cleanAdminRecipients, ...contactRecipients]),
  ];

  if (cleanRecipients.length === 0) {
    return {
      status: "no_recipients",
      configured: getEmailConfig().configured,
      usedFallback: false,
      sent: [],
      failed: [],
      message: "No valid emergency contact, admin, or patient email address available.",
    };
  }

  const cfg = getEmailConfig();
  const transporter = cfg.smtpConfigured ? getTransporter() : null;
  if (!cfg.brevoApiConfigured && !transporter) {
    return {
      status: "not_configured",
      configured: false,
      usedFallback,
      sent: [],
      failed: [],
      message:
        "Brevo email is not configured on the server yet. Set BREVO_API_KEY (recommended for Render) or EMAIL_HOST/EMAIL_PORT/EMAIL_USER/EMAIL_PASS.",
    };
  }

  const timeIst = new Date(capturedAt || Date.now()).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });

  const hasCoords =
    lat !== undefined && lat !== null && lng !== undefined && lng !== null &&
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const safeMapsUrl =
    mapsUrl ||
    (hasCoords
      ? `https://www.google.com/maps?q=${Number(lat)},${Number(lng)}`
      : "");

  const subject = `EMERGENCY SOS ALERT (${requestCode}) — ${patientName}`;
  const textLines = [
    "EMERGENCY SOS ALERT — SwiftMed",
    "",
    `Patient: ${patientName}${patientPhone ? ` (${patientPhone})` : ""}`,
    bloodGroup ? `Blood Group: ${bloodGroup}` : null,
    `Emergency Request ID: ${requestCode}`,
    `Emergency Type: ${emergencyType}`,
    hospitalName ? `Hospital: ${hospitalName}` : null,
    description ? `Details: ${description}` : null,
    safeMapsUrl ? `Google Maps Location: ${safeMapsUrl}` : null,
    liveTrackingUrl ? `Live Location Tracking: ${liveTrackingUrl}` : null,
    hasCoords
      ? `Exact GPS Coordinates: ${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`
      : null,
    manualAddress ? `Manual Address: ${manualAddress}` : null,
    `Time (IST): ${timeIst}`,
    "",
    "Please contact the patient immediately and coordinate emergency assistance.",
  ].filter(Boolean);

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:620px;margin:0 auto;background:#ffffff;border:2px solid #b91c1c;border-radius:12px;overflow:hidden;">
      <div style="background:#b91c1c;color:#ffffff;padding:20px 24px;">
        <p style="margin:0;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;opacity:0.9;">SwiftMed Emergency Response</p>
        <h2 style="margin:6px 0 0;font-size:22px;line-height:1.25;">Emergency SOS Alert — SwiftMed</h2>
        <p style="margin:6px 0 0;font-size:13px;">Request ID: <strong style="font-family:monospace;">${escapeHtml(requestCode)}</strong></p>
      </div>
      <div style="padding:24px;color:#0f172a;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 16px;"><strong>${escapeHtml(patientName)}</strong> has triggered an emergency SOS alert and may require immediate medical assistance.</p>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
          <tr style="background:#f8fafc;"><td style="padding:9px 12px;color:#475569;width:165px;border-bottom:1px solid #e2e8f0;">Patient Name</td><td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;"><strong>${escapeHtml(patientName)}</strong></td></tr>
          <tr><td style="padding:9px 12px;color:#475569;border-bottom:1px solid #e2e8f0;">Patient Contact</td><td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;"><strong>${escapeHtml(patientPhone || "N/A")}</strong></td></tr>
          ${bloodGroup ? `<tr style="background:#f8fafc;"><td style="padding:9px 12px;color:#475569;border-bottom:1px solid #e2e8f0;">Blood Group</td><td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;"><strong>${escapeHtml(bloodGroup)}</strong></td></tr>` : ""}
          <tr><td style="padding:9px 12px;color:#475569;border-bottom:1px solid #e2e8f0;">Emergency Type</td><td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;"><strong style="color:#b91c1c;">${escapeHtml(emergencyType)}</strong></td></tr>
          ${hospitalName ? `<tr style="background:#f8fafc;"><td style="padding:9px 12px;color:#475569;border-bottom:1px solid #e2e8f0;">Hospital</td><td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(hospitalName)}</td></tr>` : ""}
          ${description ? `<tr><td style="padding:9px 12px;color:#475569;border-bottom:1px solid #e2e8f0;">Details</td><td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(description)}</td></tr>` : ""}
          ${hasCoords ? `<tr style="background:#f8fafc;"><td style="padding:9px 12px;color:#475569;border-bottom:1px solid #e2e8f0;">GPS Coordinates</td><td style="padding:9px 12px;font-family:monospace;border-bottom:1px solid #e2e8f0;">${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}</td></tr>` : ""}
          ${manualAddress ? `<tr><td style="padding:9px 12px;color:#475569;border-bottom:1px solid #e2e8f0;">Manual Address</td><td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(manualAddress)}</td></tr>` : ""}
          <tr><td style="padding:9px 12px;color:#475569;">Date &amp; Time (IST)</td><td style="padding:9px 12px;"><strong>${escapeHtml(timeIst)}</strong></td></tr>
        </table>
        <div style="margin:20px 0;">
          ${
            safeMapsUrl
              ? `<a href="${escapeHtml(safeMapsUrl)}" style="display:inline-block;background:#0284c7;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold;margin:0 10px 10px 0;">Open Google Maps Location</a>`
              : ""
          }
          ${
            liveTrackingUrl
              ? `<a href="${escapeHtml(liveTrackingUrl)}" style="display:inline-block;background:#b91c1c;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold;margin:0 0 10px 0;">Open Live Tracking Map</a>`
              : ""
          }
        </div>
        ${
          liveTrackingUrl
            ? `<p style="font-size:12px;color:#475569;margin:8px 0 0;">Live tracking is secured with an expiring emergency token and stops automatically when the emergency session ends.</p>`
            : safeMapsUrl
            ? `<p style="font-size:12px;color:#64748b;margin:8px 0 0;">Note: This link shows the GPS coordinates captured when SOS was triggered.</p>`
            : ""
        }
        <p style="margin-top:18px;padding-top:14px;border-top:1px solid #e2e8f0;font-size:13px;color:#b91c1c;"><strong>Please contact the patient immediately and coordinate emergency assistance.</strong></p>
      </div>
    </div>
  `;

  const sent = [];
  const failed = [];

  await Promise.all(
    cleanRecipients.map(async (to) => {
      try {
        if (cfg.brevoApiConfigured) {
          await sendViaBrevoHttpsApi({
            apiKey: cfg.brevoApiKey,
            fromEmail: cfg.from,
            fromName: "SwiftMed Emergency SOS",
            to,
            subject,
            text: textLines.join("\n"),
            html,
          });
        } else {
          await transporter.sendMail({
            from: { name: "SwiftMed Emergency SOS", address: cfg.from },
            to,
            subject,
            text: textLines.join("\n"),
            html,
          });
        }
        sent.push(to);
      } catch (err) {
        console.error(
          `[SwiftMed Email] SOS email failed for ${requestCode} -> ${to}: ${err.message}`
        );
        failed.push({ email: to, error: err.message });
      }
    })
  );

  return {
    status:
      sent.length > 0 && failed.length === 0
        ? "sent"
        : sent.length > 0
        ? "partial"
        : "failed",
    configured: true,
    usedFallback,
    sent,
    failed,
    message:
      sent.length > 0
        ? usedFallback
          ? `Emergency email sent to ${sent.join(", ")} (patient email used as contact fallback).`
          : `Emergency email sent to ${sent.join(", ")}.`
        : "Emergency email could not be delivered.",
  };
};

/**
 * Sends an automatic Appointment Confirmation Email to the patient's registered
 * email address via the existing Brevo SMTP configuration.
 * Never throws — returns a structured status object so booking never fails if email fails.
 */
export const sendAppointmentConfirmationEmail = async ({
  to,
  patientName,
  appointmentId,
  doctorName,
  departmentName,
  hospitalName,
  appointmentDate,
  timeSlot,
  bookingStatus = "Scheduled",
}) => {
  const recipient = normalizeValidEmail(to);
  if (!recipient) {
    return {
      status: "no_recipient",
      configured: getEmailConfig().configured,
      message: "Patient registered email address is missing or invalid.",
    };
  }

  const cfg = getEmailConfig();
  const transporter = cfg.smtpConfigured ? getTransporter() : null;
  if (!cfg.brevoApiConfigured && !transporter) {
    return {
      status: "not_configured",
      configured: false,
      message: "Email is not configured on the server.",
    };
  }

  const formattedDate = appointmentDate
    ? new Date(appointmentDate).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
      })
    : "N/A";

  const subject = `Appointment Confirmed (${appointmentId}) — SwiftMed`;
  const textLines = [
    "APPOINTMENT CONFIRMATION — SwiftMed",
    "",
    `Hello ${patientName || "Patient"},`,
    "Your doctor appointment has been successfully booked.",
    "",
    `Appointment ID: ${appointmentId}`,
    `Doctor: ${doctorName || "Assigned Doctor"}`,
    `Department: ${departmentName || "N/A"}`,
    `Hospital: ${hospitalName || "N/A"}`,
    `Appointment Date: ${formattedDate}`,
    `Appointment Time: ${timeSlot || "N/A"}`,
    `Booking Status: ${bookingStatus}`,
    "",
    "No upfront payment is required. Payment will be requested only after your consultation is completed.",
    "",
    "Thank you for choosing SwiftMed Healthcare.",
  ];

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">
      <div style="background:#0284c7;color:#ffffff;padding:16px 20px;">
        <h2 style="margin:0;font-size:20px;">Appointment Confirmed — SwiftMed</h2>
        <p style="margin:4px 0 0;font-size:13px;">Appointment ID: <strong>${appointmentId}</strong></p>
      </div>
      <div style="padding:20px;color:#0f172a;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 12px;">Hello <strong>${patientName || "Patient"}</strong>,</p>
        <p style="margin:0 0 16px;">Your doctor appointment has been successfully booked. Here are your details:</p>
        <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
          <tr><td style="padding:6px 0;color:#475569;width:160px;">Appointment ID</td><td style="padding:6px 0;font-family:monospace;"><strong>${appointmentId}</strong></td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Patient Name</td><td style="padding:6px 0;"><strong>${patientName || "Patient"}</strong></td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Doctor</td><td style="padding:6px 0;"><strong>${doctorName || "Assigned Doctor"}</strong></td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Department</td><td style="padding:6px 0;">${departmentName || "N/A"}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Hospital</td><td style="padding:6px 0;">${hospitalName || "N/A"}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Appointment Date</td><td style="padding:6px 0;"><strong>${formattedDate}</strong></td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Appointment Time</td><td style="padding:6px 0;"><strong>${timeSlot || "N/A"}</strong></td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Booking Status</td><td style="padding:6px 0;"><strong style="color:#166534;">${bookingStatus}</strong></td></tr>
        </table>
        <p style="margin:12px 0 0;font-size:13px;color:#475569;">No upfront payment is required. Payment will be requested only after your consultation is completed.</p>
      </div>
    </div>
  `;

  try {
    let messageId = null;
    if (cfg.brevoApiConfigured) {
      const apiRes = await sendViaBrevoHttpsApi({
        apiKey: cfg.brevoApiKey,
        fromEmail: cfg.from,
        fromName: "SwiftMed Healthcare",
        to: recipient,
        subject,
        text: textLines.join("\n"),
        html,
      });
      messageId = apiRes?.messageId || null;
    } else {
      const info = await transporter.sendMail({
        from: { name: "SwiftMed Healthcare", address: cfg.from },
        to: recipient,
        subject,
        text: textLines.join("\n"),
        html,
      });
      messageId = info.messageId || null;
    }
    return {
      status: "sent",
      configured: true,
      messageId,
      to: recipient,
      message: `Appointment confirmation email accepted for ${recipient}.`,
    };
  } catch (err) {
    console.error(
      `[SwiftMed Email] Appointment confirmation email failed for ${appointmentId}: ${err.message}`
    );
    return {
      status: "failed",
      configured: true,
      to: recipient,
      error: err.message,
      message: "Appointment confirmation email could not be delivered.",
    };
  }
};

/**
 * Generic Brevo SMTP email sender (reused by Super Admin ambulance driver dispatch notifications).
 * Never fakes delivery — reports truthful sent/failed/not_configured status.
 */
export const sendEmailViaBrevo = async ({ to, subject, html }) => {
  const cfg = getEmailConfig();
  if (!cfg.configured) {
    return {
      sent: false,
      status: "not_configured",
      message: "Brevo SMTP email is not configured.",
    };
  }
  const recipient = normalizeValidEmail(to);
  if (!recipient) {
    return {
      sent: false,
      status: "no_recipient",
      message: "Valid recipient email address is required.",
    };
  }
  const transporter = cfg.smtpConfigured ? getTransporter() : null;
  if (!cfg.brevoApiConfigured && !transporter) {
    return {
      sent: false,
      status: "not_configured",
      message: "Email transporter could not be initialized.",
    };
  }
  try {
    let messageId = null;
    if (cfg.brevoApiConfigured) {
      const apiRes = await sendViaBrevoHttpsApi({
        apiKey: cfg.brevoApiKey,
        fromEmail: cfg.from,
        fromName: "SwiftMed Dispatch",
        to: recipient,
        subject,
        html,
      });
      messageId = apiRes?.messageId || null;
    } else {
      const info = await transporter.sendMail({
        from: `"SwiftMed Dispatch" <${cfg.from}>`,
        to: recipient,
        subject,
        html,
      });
      messageId = info.messageId || null;
    }
    return {
      sent: true,
      status: "sent",
      messageId,
      message: `Email accepted for ${recipient}.`,
    };
  } catch (err) {
    return {
      sent: false,
      status: "failed",
      message: `Email failed: ${err.message}`,
    };
  }
};
