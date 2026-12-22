/**
 * Focused helpers for SwiftMed Emergency SOS:
 * 1. Live GPS Location capture (never returns fake or stale coordinates as live).
 * 2. Native phone dialer (tel:) and Web Share API / Clipboard location sharing.
 * 3. Indian mobile number validation and Contact Picker API support.
 */

export const isMobileDevice = () =>
  typeof navigator !== "undefined" &&
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");

export const isContactPickerSupported = () =>
  typeof navigator !== "undefined" &&
  "contacts" in navigator &&
  typeof navigator.contacts?.select === "function";

export const normalizeIndianPhoneClient = (rawPhone) => {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  let tenDigit = "";
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    tenDigit = digits;
  } else if (
    digits.length === 12 &&
    digits.startsWith("91") &&
    /^[6-9]\d{9}$/.test(digits.slice(2))
  ) {
    tenDigit = digits.slice(2);
  } else if (
    digits.length === 11 &&
    digits.startsWith("0") &&
    /^[6-9]\d{9}$/.test(digits.slice(1))
  ) {
    tenDigit = digits.slice(1);
  }
  return tenDigit ? `+91${tenDigit}` : null;
};

export const sortPrimaryFirst = (contacts = []) =>
  [...contacts].sort(
    (a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary))
  );

export const buildMapsUrl = (lat, lng) => {
  if (
    lat === null ||
    lat === undefined ||
    lng === null ||
    lng === undefined ||
    !Number.isFinite(Number(lat)) ||
    !Number.isFinite(Number(lng))
  ) {
    return "";
  }
  return `https://maps.google.com/?q=${Number(lat)},${Number(lng)}`;
};

export const formatTimeIST = (value) => {
  try {
    return new Date(value || Date.now()).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return new Date().toLocaleString();
  }
};

export const buildTelHref = (phone) => {
  const clean =
    normalizeIndianPhoneClient(phone) ||
    String(phone || "").replace(/[^\d+]/g, "");
  return clean ? `tel:${clean}` : "";
};

export const formatLocationShareText = ({
  patientName,
  patientPhone,
  requestCode,
  emergencyType,
  lat,
  lng,
  mapsUrl,
  capturedAt,
}) => {
  if (!mapsUrl) return "";
  const lines = [
    "🚨 EMERGENCY SOS ALERT — SwiftMed",
    patientName
      ? `Patient: ${patientName}`
      : "Patient: SwiftMed User",
  ];
  if (patientPhone) {
    lines.push(`Patient Contact: ${patientPhone}`);
  }
  if (requestCode) {
    lines.push(`Emergency Request ID: ${requestCode}`);
  }
  if (emergencyType) {
    lines.push(`Emergency Type: ${emergencyType}`);
  }
  if (lat !== null && lat !== undefined && lng !== null && lng !== undefined) {
    lines.push(`Exact GPS Coordinates: ${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`);
  }
  lines.push(`Captured Location (Google Maps — snapshot, not continuous live tracking): ${mapsUrl}`);
  if (capturedAt) {
    lines.push(`GPS Captured (IST): ${formatTimeIST(capturedAt)}`);
  }
  lines.push("Please contact me immediately and arrange help.");
  return lines.join("\n");
};

export const isIosDevice = (userAgent) => {
  const ua =
    userAgent !== undefined
      ? String(userAgent || "")
      : typeof navigator !== "undefined"
      ? navigator.userAgent || ""
      : "";
  return /iPhone|iPad|iPod/i.test(ua);
};

/**
 * Builds a free native sms: URI with a validated Indian mobile number
 * and complete URL-encoded emergency alert message.
 * Handles iOS (&body=) vs Android/other (?body=) URI separator differences.
 * Returns "" if the phone number is invalid or message is empty.
 */
export const buildSmsUrl = (phone, message, { userAgent } = {}) => {
  const normalized = normalizeIndianPhoneClient(phone);
  const trimmedMsg = String(message || "").trim();
  if (!normalized || !trimmedMsg) return "";
  const separator = isIosDevice(userAgent) ? "&" : "?";
  return `sms:${normalized}${separator}body=${encodeURIComponent(trimmedMsg)}`;
};

/**
 * Builds a free wa.me deep link with a validated Indian mobile number
 * and complete URL-encoded emergency message.
 * Returns "" if the phone number is invalid or message is empty.
 */
export const buildWhatsAppUrl = (phone, message) => {
  const normalized = normalizeIndianPhoneClient(phone);
  const trimmedMsg = String(message || "").trim();
  if (!normalized || !trimmedMsg) return "";
  const digits = normalized.replace(/\D/g, ""); // 91XXXXXXXXXX
  return `https://wa.me/${digits}?text=${encodeURIComponent(trimmedMsg)}`;
};

/**
 * Reserves a tab synchronously inside the user's SOS click gesture so
 * Android, iPhone, and desktop browsers do not block WhatsApp after async GPS/API calls.
 */
export const reserveWhatsAppWindow = () => {
  if (typeof window === "undefined") return null;
  try {
    const win = window.open("", "_blank");
    if (win && win.document) {
      win.document.title = "Preparing SwiftMed WhatsApp SOS Alert...";
      win.document.body.innerHTML =
        '<div style="font-family:system-ui,sans-serif;padding:32px;text-align:center;color:#0f172a;">' +
        '<h2 style="color:#b91c1c;margin-bottom:8px;">SwiftMed Emergency SOS</h2>' +
        '<p>Capturing fresh GPS location and preparing your WhatsApp alert…</p>' +
        '<p style="font-size:13px;color:#475569;">Please wait a moment. Do not close this tab.</p>' +
        '</div>';
    }
    return win;
  } catch {
    return null;
  }
};

export const closeReservedWindow = (win) => {
  try {
    if (win && !win.closed) {
      win.close();
    }
  } catch {
    // Ignore cross-origin close errors
  }
};

/**
 * Navigates a previously reserved window (or falls back to window.open) to the
 * official https://wa.me/ URL. Never opens an empty or invalid URL.
 */
export const openWhatsAppChat = (phone, message, reservedWindow = null) => {
  const url = buildWhatsAppUrl(phone, message);
  if (!url) {
    closeReservedWindow(reservedWindow);
    return { url: "", opened: false };
  }
  if (typeof window === "undefined") return { url, opened: false };

  try {
    if (reservedWindow && !reservedWindow.closed) {
      reservedWindow.opener = null;
      reservedWindow.location.href = url;
      return { url, opened: true };
    }
    const win = window.open(url, "_blank", "noopener,noreferrer");
    return { url, opened: Boolean(win) };
  } catch {
    return { url, opened: false };
  }
};

const contactsStorageKey = (userId) =>
  `swiftmed_emergency_contacts_${userId || "guest"}`;

export const saveCachedContacts = (userId, contacts) => {
  if (!userId || !Array.isArray(contacts)) return;
  try {
    localStorage.setItem(contactsStorageKey(userId), JSON.stringify(contacts));
  } catch {
    // Ignore storage errors
  }
};

export const getCachedContacts = (userId) => {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(contactsStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? sortPrimaryFirst(parsed) : [];
  } catch {
    return [];
  }
};

const requestGeo = (options) =>
  new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const err = new Error(
        "GPS geolocation is not supported by this browser. Please enter your address manually."
      );
      err.errorCode = "UNSUPPORTED";
      reject(err);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy:
            pos.coords.accuracy !== null && pos.coords.accuracy !== undefined
              ? pos.coords.accuracy
              : null,
          capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
        }),
      (err) => {
        if (err.code === 1) {
          const wrapped = new Error(
            "Location permission was denied. Please allow location access in your browser/device settings and try again."
          );
          wrapped.errorCode = "PERMISSION_DENIED";
          reject(wrapped);
        } else if (err.code === 3) {
          const wrapped = new Error(
            "GPS request timed out. Move to an open area or ensure device Location Services are enabled, then retry."
          );
          wrapped.errorCode = "TIMEOUT";
          reject(wrapped);
        } else {
          const wrapped = new Error(
            "Live GPS location is currently unavailable. Please make sure Location Services / GPS is turned ON."
          );
          wrapped.errorCode = "UNAVAILABLE";
          reject(wrapped);
        }
      },
      options
    );
  });

/**
 * Strictly captures LIVE GPS location only.
 * Never returns a fake, hardcoded, or stale cached location as live GPS.
 */
export const captureLiveGps = async () => {
  try {
    return await requestGeo({
      enableHighAccuracy: false,
      timeout: 4000,
      maximumAge: 0,
    });
  } catch (err) {
    if (err?.errorCode === "PERMISSION_DENIED" || err?.errorCode === "UNSUPPORTED") {
      throw err;
    }
    return requestGeo({
      enableHighAccuracy: true,
      timeout: 4000,
      maximumAge: 0,
    });
  }
};

/**
 * Opens the browser Contact Picker API (supported on Chrome for Android over HTTPS).
 */
export const pickPhoneContact = async () => {
  if (!isContactPickerSupported()) {
    throw new Error(
      "Phone contact picker is not supported in this browser (available in Chrome on Android over HTTPS). Please enter the contact manually."
    );
  }
  const results = await navigator.contacts.select(["name", "tel"], {
    multiple: false,
  });
  if (!results || results.length === 0) return null;
  const entry = results[0];
  const name = Array.isArray(entry.name) ? entry.name[0] || "" : "";
  const rawTel = Array.isArray(entry.tel) ? entry.tel[0] || "" : "";
  return { name: String(name).trim(), rawPhone: String(rawTel).trim() };
};
