import crypto from "node:crypto";

const isConfigured = (val) =>
  Boolean(val) && !String(val).trim().startsWith("replace_with_");

export const getCashfreeConfig = () => {
  const appId = (process.env.CASHFREE_APP_ID || "").trim();
  const secretKey = (process.env.CASHFREE_SECRET_KEY || "").trim();
  const env =
    String(process.env.CASHFREE_ENV || "sandbox").trim().toLowerCase() ===
    "production"
      ? "production"
      : "sandbox";
  const apiVersion = (process.env.CASHFREE_API_VERSION || "2025-01-01").trim();

  const configured = isConfigured(appId) && isConfigured(secretKey);
  const baseUrl =
    env === "production"
      ? "https://api.cashfree.com/pg"
      : "https://sandbox.cashfree.com/pg";

  return { appId, secretKey, env, apiVersion, configured, baseUrl };
};

const cashfreeRequest = async (path, { method = "GET", body } = {}) => {
  const { appId, secretKey, apiVersion, configured, baseUrl } =
    getCashfreeConfig();
  if (!configured) {
    const err = new Error(
      "Cashfree credentials are not configured on the server. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY in backend/.env."
    );
    err.statusCode = 503;
    throw err;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-client-id": appId,
      "x-client-secret": secretKey,
      "x-api-version": apiVersion,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data?.message || `Cashfree API request failed with status ${res.status}`
    );
    err.statusCode = res.status >= 400 && res.status < 500 ? res.status : 502;
    err.cashfreeError = data;
    throw err;
  }
  return data;
};

export const createCashfreeOrder = async ({
  orderId,
  orderAmount,
  orderCurrency = "INR",
  customer,
  orderNote,
  returnUrl,
  notifyUrl,
}) => {
  const payload = {
    order_id: orderId,
    order_amount: Number(Number(orderAmount).toFixed(2)),
    order_currency: orderCurrency,
    customer_details: {
      customer_id: customer.id,
      customer_name: customer.name || "SwiftMed Patient",
      customer_email: customer.email || "patient@swiftmed.local",
      customer_phone: customer.phone || "9999999999",
    },
    order_meta: {
      ...(returnUrl ? { return_url: returnUrl } : {}),
      ...(notifyUrl ? { notify_url: notifyUrl } : {}),
    },
    ...(orderNote ? { order_note: orderNote } : {}),
  };

  return cashfreeRequest("/orders", { method: "POST", body: payload });
};

export const getCashfreeOrder = async (orderId) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}`, { method: "GET" });

export const getCashfreeOrderPayments = async (orderId) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}/payments`, {
    method: "GET",
  });

export const createCashfreeRefund = async ({
  orderId,
  refundAmount,
  refundId,
  refundNote = "Consultation payment refund",
}) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: "POST",
    body: {
      refund_amount: Number(Number(refundAmount).toFixed(2)),
      refund_id: refundId,
      refund_note: refundNote,
    },
  });

/**
 * Verifies Cashfree Webhook HMAC-SHA256 Base64 signature:
 * expected = base64(HMAC_SHA256(secretKey, timestamp + rawBody))
 */
export const verifyCashfreeWebhookSignature = ({
  rawBody,
  timestamp,
  signature,
}) => {
  const { secretKey, configured } = getCashfreeConfig();
  if (!configured || !timestamp || !signature || !rawBody) {
    return false;
  }

  const bodyStr = Buffer.isBuffer(rawBody)
    ? rawBody.toString("utf8")
    : String(rawBody);
  const expected = crypto
    .createHmac("sha256", secretKey)
    .update(`${timestamp}${bodyStr}`)
    .digest("base64");

  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};
