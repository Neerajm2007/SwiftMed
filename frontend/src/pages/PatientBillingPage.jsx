import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Copy, Check, Download, ExternalLink, QrCode, Smartphone } from "lucide-react";
import PatientLayout from "../layouts/PatientLayout";
import { useAuth } from "../context/AuthContext";
import {
  createPaymentOrderApi,
  getMyBillingApi,
  getPaymentConfigApi,
  processDemoPaymentApi,
  recordPaymentFailureApi,
  submitManualUpiPaymentApi,
  verifyPaymentApi,
} from "../services/api";

const PAYMENT_METHODS = [
  {
    id: "UPI – Scan & Pay",
    label: "UPI – Scan & Pay",
    subtitle: "Pay via UPI ID or QR Code (Admin verified)",
    badge: "Recommended",
  },
  { id: "UPI", label: "UPI", subtitle: "Pay using any UPI app (BHIM, Cred, etc.)", badge: "Instant" },
  { id: "Google Pay", label: "Google Pay", subtitle: "Fast UPI payment via GPay", badge: "Popular" },
  { id: "PhonePe", label: "PhonePe", subtitle: "UPI & wallet checkout via PhonePe", badge: null },
  { id: "Paytm", label: "Paytm", subtitle: "Paytm UPI or Wallet", badge: null },
  { id: "Debit Card", label: "Debit Card", subtitle: "Visa, Mastercard, RuPay (never stored)", badge: null },
  { id: "Credit Card", label: "Credit Card", subtitle: "Visa, Mastercard, Amex (never stored)", badge: null },
  { id: "Net Banking", label: "Net Banking", subtitle: "All major Indian banks supported", badge: null },
];

const BANKS = ["State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank", "Canara Bank", "Karnataka Bank"];

const loadCashfreeSdk = () =>
  new Promise((resolve) => {
    if (window.Cashfree) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    script.onload = () => resolve(Boolean(window.Cashfree));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

const buildUpiUri = ({ upiId, accountName, amount, billNumber }) => {
  if (!upiId) return "";
  const params = new URLSearchParams({
    pa: upiId,
    pn: accountName || "SwiftMed Healthcare",
    am: Number(amount || 0).toFixed(2),
    cu: "INR",
    tn: `SwiftMed ${billNumber || "Consultation"}`,
  });
  return `upi://pay?${params.toString()}`;
};

const formatTxStatus = (status) => {
  switch (status) {
    case "Successful":
      return "PAID";
    case "Pending Verification":
      return "PENDING VERIFICATION";
    case "Rejected":
      return "REJECTED";
    case "Failed":
      return "FAILED";
    case "Cancelled":
      return "CANCELLED";
    case "Refunded":
      return "REFUNDED";
    default:
      return "PENDING";
  }
};

const formatBillStatus = (bill, payments = []) => {
  if (bill.status === "Paid") return "PAID";
  if (bill.status === "Cancelled") return "CANCELLED";
  if (bill.status === "Refunded") return "REFUNDED";
  const hasPendingUpi = payments.some(
    (p) =>
      (p.billId?._id === bill._id || p.billId === bill._id) &&
      p.status === "Pending Verification"
  );
  if (hasPendingUpi) return "PENDING VERIFICATION";
  if (bill.appointmentId && bill.appointmentId.status !== "Completed") return "PENDING";
  return "PAYMENT DUE";
};

const billStatusBadgeClass = (label) => {
  switch (label) {
    case "PAID":
      return "bg-accent-container text-on-accent-container";
    case "PAYMENT DUE":
    case "PENDING VERIFICATION":
      return "bg-warning-container text-on-warning-container";
    case "CANCELLED":
    case "FAILED":
    case "REJECTED":
      return "bg-emergency-container text-on-emergency-container";
    case "REFUNDED":
      return "bg-secondary-container text-on-secondary-container";
    default:
      return "bg-surface-container-high text-on-surface-variant";
  }
};

const getPaymentTxId = (pay) =>
  pay.transactionId ||
  pay.upiTransactionRef ||
  pay.gatewayPaymentId ||
  pay.gatewayOrderId ||
  "N/A";

const downloadReceiptPdf = (receipt, user) => {
  const bill = receipt.billId || {};
  const appt = bill.appointmentId || {};
  const doctorName = bill.doctorId?.userId?.name || "Attending Physician";
  const specialization = bill.doctorId?.specialization || "Consultation";
  const hospitalName = bill.hospitalId?.name || "SwiftMed Partner Hospital";
  const txId = getPaymentTxId(receipt);
  const receiptNo = receipt.receiptNumber || "N/A";
  const paidDate = receipt.paidAt || receipt.createdAt;
  const visitDate = appt.appointmentDate
    ? new Date(appt.appointmentDate).toLocaleDateString("en-IN")
    : "N/A";
  const lineItems =
    Array.isArray(bill.lineItems) && bill.lineItems.length > 0
      ? bill.lineItems
      : [{ label: `Consultation Fee (${specialization})`, amount: receipt.amount }];

  const rowsHtml = lineItems
    .map(
      (item) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;">${item.label}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">₹${Number(item.amount).toFixed(2)}</td>
      </tr>`
    )
    .join("");

  const win = window.open("", "_blank", "width=800,height=900");
  if (!win) {
    window.print();
    return;
  }

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Payment Receipt - ${receiptNo}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #fff; }
    .sheet { max-width: 720px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 12px; padding: 32px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0284c7; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { font-size: 24px; font-weight: 800; color: #0284c7; }
    .badge { display: inline-block; background: #dcfce7; color: #166534; font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 999px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; font-size: 14px; }
    .label { color: #64748b; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { background: #f1f5f9; text-align: left; padding: 10px 12px; font-size: 13px; color: #334155; }
    .total { font-size: 18px; font-weight: 700; background: #f8fafc; }
    .footer { margin-top: 28px; padding-top: 16px; border-top: 1px dashed #cbd5e1; font-size: 12px; color: #64748b; text-align: center; }
    @media print { body { padding: 0; } .sheet { border: none; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand">SwiftMed Healthcare</div>
        <div style="font-size:13px;color:#475569;margin-top:4px;">${hospitalName}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:18px;font-weight:700;">Payment Receipt</div>
        <div style="font-size:13px;font-family:monospace;color:#475569;">${receiptNo}</div>
        <div style="margin-top:6px;"><span class="badge">PAID</span></div>
      </div>
    </div>

    <div class="grid">
      <div>
        <div class="label">Patient Name</div>
        <div><strong>${user?.name || "Patient"}</strong></div>
      </div>
      <div>
        <div class="label">Doctor</div>
        <div><strong>${doctorName}</strong> (${specialization})</div>
      </div>
      <div>
        <div class="label">Appointment ID</div>
        <div style="font-family:monospace;">${appt.bookingCode || bill.billNumber || "N/A"}</div>
      </div>
      <div>
        <div class="label">Consultation Date</div>
        <div>${visitDate}</div>
      </div>
      <div>
        <div class="label">Transaction ID</div>
        <div style="font-family:monospace;">${txId}</div>
      </div>
      <div>
        <div class="label">Payment Method</div>
        <div><strong>${receipt.paymentMethod || receipt.paymentMode || "Online"}</strong> (${receipt.paymentMode || "CASHFREE"})</div>
      </div>
      <div>
        <div class="label">Bill Number</div>
        <div style="font-family:monospace;">${bill.billNumber || "N/A"}</div>
      </div>
      <div>
        <div class="label">Payment Date &amp; Time</div>
        <div>${paidDate ? new Date(paidDate).toLocaleString("en-IN") : "N/A"}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th style="text-align:right;">Amount (INR)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="total">
          <td style="padding:12px;">Total Paid</td>
          <td style="padding:12px;text-align:right;font-family:monospace;color:#0284c7;">₹${Number(receipt.amount).toFixed(2)}</td>
        </tr>
      </tbody>
    </table>

    <div class="footer">
      This is a computer-generated digital payment receipt from SwiftMed. No signature is required.
    </div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
  win.document.close();
};

export default function PatientBillingPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [bills, setBills] = useState([]);
  const [payments, setPayments] = useState([]);
  const [paymentConfig, setPaymentConfig] = useState({
    cashfreeConfigured: false,
    env: "sandbox",
    mode: "DEMO",
    upi: { configured: false, upiId: "", accountName: "", qrImageUrl: "" },
  });
  const [checkoutBill, setCheckoutBill] = useState(null);
  const [selectedMethod, setSelectedMethod] = useState("UPI – Scan & Pay");
  const [upiTab, setUpiTab] = useState("upi_id"); // "upi_id" | "qr_code"
  const [qrLoadError, setQrLoadError] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [upiRefInput, setUpiRefInput] = useState("");
  const [selectedBank, setSelectedBank] = useState(BANKS[0]);
  const [upiId, setUpiId] = useState("");
  const [processingAction, setProcessingAction] = useState("");
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const upiCfg = paymentConfig.upi || {
    configured: false,
    upiId: "",
    accountName: "",
    qrImageUrl: "",
  };

  const loadBilling = useCallback(async () => {
    setLoading(true);
    try {
      const [billRes, cfgRes] = await Promise.all([
        getMyBillingApi(),
        getPaymentConfigApi().catch(() => ({
          data: {
            cashfreeConfigured: false,
            env: "sandbox",
            mode: "DEMO",
            upi: { configured: false, upiId: "", accountName: "", qrImageUrl: "" },
          },
        })),
      ]);
      const loadedBills = billRes.data?.bills || [];
      const loadedPayments = billRes.data?.payments || [];
      setBills(loadedBills);
      setPayments(loadedPayments);
      if (cfgRes?.data) {
        setPaymentConfig(cfgRes.data);
      }

      const payId = searchParams.get("pay");
      if (payId) {
        const target = loadedBills.find(
          (b) =>
            b._id === payId &&
            formatBillStatus(b, loadedPayments) === "PAYMENT DUE"
        );
        if (target) {
          setCheckoutBill(target);
        }
      }
    } catch {
      setError("Failed to load billing & payment records.");
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  // Reset QR image error state whenever QR URL changes
  useEffect(() => {
    setQrLoadError(false);
  }, [upiCfg.qrImageUrl, checkoutBill]);

  // Verify order automatically if Cashfree redirects back with ?order_id=...
  useEffect(() => {
    const returnOrderId = searchParams.get("order_id");
    if (!returnOrderId) return;
    let active = true;
    (async () => {
      try {
        const verifyRes = await verifyPaymentApi({ orderId: returnOrderId });
        if (!active) return;
        setMsg(
          `Payment verified via Cashfree! Receipt: ${
            verifyRes.data?.payment?.receiptNumber || ""
          }`
        );
        setSelectedReceipt({
          ...verifyRes.data?.payment,
          billId: verifyRes.data?.bill,
        });
      } catch (err) {
        if (!active) return;
        setError(
          err?.response?.data?.message ||
            "Could not verify Cashfree payment. Bill remains Payment Due."
        );
      } finally {
        if (active) {
          setSearchParams({});
          loadBilling();
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [searchParams, setSearchParams, loadBilling]);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  const handleOpenCheckout = (bill) => {
    setMsg("");
    setError("");
    setSelectedMethod("UPI – Scan & Pay");
    setUpiTab("upi_id");
    setUpiRefInput("");
    setUpiId("");
    setCopiedUpi(false);
    setCheckoutBill(bill);
  };

  const handleCancelCheckout = () => {
    if (processingAction) return;
    setCheckoutBill(null);
    if (searchParams.get("pay")) {
      setSearchParams({});
    }
    setMsg("Payment cancelled. Your bill remains Payment Due.");
  };

  const handleCopyUpiId = async () => {
    if (!upiCfg.upiId) return;
    try {
      await navigator.clipboard.writeText(upiCfg.upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      setError("Could not copy UPI ID. Please copy it manually.");
    }
  };

  const handleDownloadQr = () => {
    const src = upiCfg.qrImageUrl;
    if (!src || !checkoutBill) return;
    const link = document.createElement("a");
    link.href = src;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.download = `swiftmed-upi-qr-${checkoutBill.billNumber || "bill"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleSubmitManualUpi = async (e) => {
    e.preventDefault();
    if (!checkoutBill || processingAction) return;
    const trimmedRef = upiRefInput.trim().toUpperCase();
    if (trimmedRef.length < 6) {
      setError("Please enter a valid UPI Transaction Reference / UTR number (minimum 6 characters).");
      return;
    }

    setProcessingAction("UPI_MANUAL");
    setError("");
    setMsg("");
    try {
      const res = await submitManualUpiPaymentApi({
        billId: checkoutBill._id,
        transactionRef: trimmedRef,
      });
      setCheckoutBill(null);
      setUpiRefInput("");
      if (searchParams.get("pay")) setSearchParams({});
      await loadBilling();
      setMsg(
        res.message ||
          "Payment reference submitted! Status is PENDING VERIFICATION until approved by an administrator."
      );
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Could not submit UPI transaction reference. Please check and try again."
      );
    } finally {
      setProcessingAction("");
    }
  };

  const handlePayWithCashfree = async () => {
    setProcessingAction("CASHFREE");
    setError("");
    setMsg("");

    try {
      const sdkReady = await loadCashfreeSdk();
      if (!sdkReady) {
        setError(
          "Could not load Cashfree Checkout SDK. Please check your internet connection."
        );
        setProcessingAction("");
        return;
      }

      const orderRes = await createPaymentOrderApi(
        checkoutBill._id,
        selectedMethod
      );
      const { orderId, paymentSessionId, env } = orderRes.data;

      const cashfree = window.Cashfree({
        mode: env === "production" ? "production" : "sandbox",
      });

      const result = await cashfree.checkout({
        paymentSessionId,
        redirectTarget: "_modal",
      });

      if (result?.error) {
        await recordPaymentFailureApi({
          orderId,
          reason: result.error.message || "Payment cancelled or failed.",
        }).catch(() => {});
        await loadBilling();
        setProcessingAction("");
        setError(
          result.error.message ||
            "Payment failed or was cancelled. Your bill remains Payment Due."
        );
        return;
      }

      const verifyRes = await verifyPaymentApi({
        orderId,
        paymentMethod: selectedMethod,
      });

      setCheckoutBill(null);
      if (searchParams.get("pay")) setSearchParams({});
      await loadBilling();
      setMsg(
        `Payment verified via Cashfree! Transaction ${
          verifyRes.data?.payment?.transactionId || ""
        } confirmed.`
      );
      setSelectedReceipt({
        ...verifyRes.data?.payment,
        billId: verifyRes.data?.bill || checkoutBill,
      });
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Unable to complete Cashfree payment. Your bill remains Payment Due."
      );
    } finally {
      setProcessingAction("");
    }
  };

  const handleSimulatedPayment = async (outcome) => {
    if (!checkoutBill || processingAction) return;
    setProcessingAction(outcome);
    setMsg("");
    setError("");

    try {
      const res = await processDemoPaymentApi({
        billId: checkoutBill._id,
        outcome,
        paymentMethod: selectedMethod,
      });
      const result = res.data;
      setCheckoutBill(null);
      if (searchParams.get("pay")) setSearchParams({});
      await loadBilling();

      if (result?.outcome === "SUCCESS") {
        setMsg(
          `Demo payment completed via ${selectedMethod}! Transaction ${
            result.payment?.transactionId || ""
          } recorded.`
        );
        setSelectedReceipt({
          ...result.payment,
          billId: result.bill || checkoutBill,
        });
      } else {
        setError(
          res.message ||
            "Payment attempt failed. Your bill remains Payment Due — you can retry anytime."
        );
      }
    } catch (err) {
      setCheckoutBill(null);
      setError(
        err?.response?.data?.message ||
          "Unable to process payment. Please try again."
      );
    } finally {
      setProcessingAction("");
    }
  };

  const dueBills = bills.filter(
    (b) => formatBillStatus(b, payments) === "PAYMENT DUE"
  );
  const upiPayUri = checkoutBill
    ? buildUpiUri({
        upiId: upiCfg.upiId,
        accountName: upiCfg.accountName,
        amount: checkoutBill.totalAmount,
        billNumber:
          checkoutBill.appointmentId?.bookingCode || checkoutBill.billNumber,
      })
    : "";
  const qrImageToDisplay =
    upiCfg.qrImageUrl && !qrLoadError ? upiCfg.qrImageUrl : "";

  return (
    <PatientLayout title="Billing & Payments">
      <div className="flex flex-col gap-6">
        {/* Gateway status banner */}
        <div className="rounded-lg bg-primary-container/60 border border-primary/20 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="font-label text-label-md text-primary">
            {paymentConfig.cashfreeConfigured
              ? `CASHFREE (${String(
                  paymentConfig.env || "sandbox"
                ).toUpperCase()}) & UPI – SCAN & PAY AVAILABLE`
              : "UPI – SCAN & PAY + CASHFREE READY"}
          </span>
          <span className="font-body text-label-md text-on-surface-variant">
            {paymentConfig.cashfreeConfigured
              ? "Pay via Cashfree Gateway or UPI – Scan & Pay (verified by admin)."
              : "Pay via UPI – Scan & Pay (manual admin verification). Configure CASHFREE_* keys anytime for instant gateway checkout."}
          </span>
        </div>

        {/* Prominent Payment Due Highlight */}
        {dueBills.length > 0 && (
          <div className="rounded-xl bg-warning-container/70 border border-warning/40 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-headline text-title-md text-on-warning-container">
                {dueBills.length} Consultation{" "}
                {dueBills.length === 1 ? "Payment" : "Payments"} Due
              </p>
              <p className="font-body text-body-md text-on-surface-variant mt-0.5">
                {dueBills[0].doctorId?.userId?.name || "Your doctor"} completed
                your consultation on{" "}
                {dueBills[0].appointmentId?.appointmentDate
                  ? new Date(
                      dueBills[0].appointmentId.appointmentDate
                    ).toLocaleDateString("en-IN")
                  : "recently"}
                . Amount due: <strong>&#8377;{dueBills[0].totalAmount}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleOpenCheckout(dueBills[0])}
              className="px-6 py-2.5 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg shadow-sm"
            >
              PAY NOW (&#8377;{dueBills[0].totalAmount})
            </button>
          </div>
        )}

        {msg && (
          <div className="rounded-md bg-accent-container text-on-accent-container px-4 py-3 text-body-md">
            {msg}
          </div>
        )}
        {error && (
          <div className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Consultation Bills */}
          <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
            <h2 className="font-headline text-title-lg">Consultation Bills</h2>
            {loading ? (
              <p className="text-body-md text-on-surface-variant">
                Loading bills...
              </p>
            ) : bills.length === 0 ? (
              <p className="text-body-md text-on-surface-variant">
                No post-consultation bills yet. Bills are generated only after
                your doctor marks your consultation as Completed.
              </p>
            ) : (
              bills.map((bill) => {
                const label = formatBillStatus(bill, payments);
                const canPay = label === "PAYMENT DUE";
                const matchingPaidPayment = payments.find(
                  (p) =>
                    (p.billId?._id === bill._id || p.billId === bill._id) &&
                    p.status === "Successful" &&
                    p.receiptNumber
                );
                return (
                  <div
                    key={bill._id}
                    className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-mono-md text-primary">
                          {bill.appointmentId?.bookingCode || bill.billNumber}
                        </p>
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${billStatusBadgeClass(
                            label
                          )}`}
                        >
                          {label}
                        </span>
                      </div>
                      <p className="font-label text-label-md text-on-surface mt-1">
                        {bill.doctorId?.userId?.name || "Doctor"}
                        {bill.doctorId?.specialization
                          ? ` · ${bill.doctorId.specialization}`
                          : ""}
                      </p>
                      <p className="font-body text-label-md text-on-surface-variant">
                        {bill.hospitalId?.name || "Hospital"} &bull;{" "}
                        {bill.appointmentId?.appointmentDate
                          ? new Date(
                              bill.appointmentId.appointmentDate
                            ).toLocaleDateString("en-IN")
                          : new Date(bill.createdAt).toLocaleDateString("en-IN")}{" "}
                        &bull; <strong>&#8377;{bill.totalAmount}</strong>
                      </p>
                    </div>

                    {canPay ? (
                      <button
                        type="button"
                        onClick={() => handleOpenCheckout(bill)}
                        className="px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md"
                      >
                        Pay Now (&#8377;{bill.totalAmount})
                      </button>
                    ) : matchingPaidPayment ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedReceipt({
                            ...matchingPaidPayment,
                            billId: bill,
                          })
                        }
                        className="px-3.5 py-1.5 rounded-md border border-primary text-primary font-label text-label-sm hover:bg-primary-container"
                      >
                        Download Receipt
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </section>

          {/* Payment History */}
          <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
            <h2 className="font-headline text-title-lg">Payment History</h2>
            {loading ? (
              <p className="text-body-md text-on-surface-variant">
                Loading transactions...
              </p>
            ) : payments.length === 0 ? (
              <p className="text-body-md text-on-surface-variant">
                No payment transactions yet.
              </p>
            ) : (
              payments.map((pay) => {
                const txStatus = formatTxStatus(pay.status);
                const txId = getPaymentTxId(pay);
                const txDate = pay.paidAt || pay.submittedAt || pay.createdAt;
                const billObj = pay.billId || {};
                return (
                  <div
                    key={pay._id}
                    className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-col gap-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-mono-md text-on-surface">
                          {txId}
                        </p>
                        <p className="text-label-md text-on-surface-variant">
                          {billObj.doctorId?.userId?.name
                            ? `${billObj.doctorId.userId.name} · `
                            : ""}
                          Apt:{" "}
                          {billObj.appointmentId?.bookingCode ||
                            billObj.billNumber ||
                            "N/A"}{" "}
                          &bull;{" "}
                          {billObj.hospitalId?.name ||
                            "SwiftMed Partner Hospital"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${billStatusBadgeClass(
                            txStatus
                          )}`}
                        >
                          {txStatus}
                        </span>
                        {pay.status === "Successful" && pay.receiptNumber && (
                          <button
                            type="button"
                            onClick={() => setSelectedReceipt(pay)}
                            className="px-3 py-1 rounded-md border border-outline-variant text-primary font-label text-label-sm hover:bg-primary-container"
                          >
                            Receipt PDF
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-label-md text-on-surface-variant">
                      <span>
                        Amount: <strong>&#8377;{pay.amount}</strong> &bull;
                        Method:{" "}
                        <strong className="text-on-surface">
                          {pay.paymentMethod || pay.paymentMode || "Online"}
                        </strong>
                      </span>
                      <span>
                        {txDate ? new Date(txDate).toLocaleString("en-IN") : ""}
                      </span>
                    </div>
                    {pay.verificationNote && (
                      <p className="text-label-sm text-on-surface-variant italic">
                        Admin Note: {pay.verificationNote}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </section>
        </div>
      </div>

      {/* Flipkart-Style Post-Consultation Checkout Modal */}
      {checkoutBill && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-title"
        >
          <div className="bg-surface rounded-2xl border border-outline-variant shadow-2xl w-full max-w-4xl overflow-hidden my-auto">
            {/* Checkout Top Bar */}
            <div className="bg-primary text-on-primary px-6 py-4 flex items-center justify-between">
              <div>
                <h3 id="checkout-title" className="font-headline text-title-lg">
                  SwiftMed Secure Checkout
                </h3>
                <p className="text-label-sm opacity-90">
                  {selectedMethod === "UPI – Scan & Pay"
                    ? "UPI – Scan & Pay · Admin Verified Before Receipt"
                    : paymentConfig.cashfreeConfigured
                    ? `Powered by Cashfree Payments (${paymentConfig.env}) · Server-Verified`
                    : "Cashfree Ready · Demo Fallback Active"}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(processingAction)}
                onClick={handleCancelCheckout}
                className="px-3 py-1 rounded-md bg-white/15 hover:bg-white/25 font-label text-label-md"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12">
              {/* Left: Payment Methods */}
              <div className="md:col-span-7 p-6 space-y-3 border-b md:border-b-0 md:border-r border-outline-variant">
                <h4 className="font-label text-label-lg text-on-surface-variant uppercase tracking-wide">
                  Select Payment Method
                </h4>
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {PAYMENT_METHODS.map((method) => {
                    const active = selectedMethod === method.id;
                    const isScanPay = method.id === "UPI – Scan & Pay";
                    return (
                      <div
                        key={method.id}
                        className={`p-3.5 rounded-xl border transition-all ${
                          active
                            ? "border-primary bg-primary-container/30 shadow-sm"
                            : "border-outline-variant bg-surface-container-low hover:border-primary/60"
                        }`}
                      >
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input
                            type="radio"
                            name="paymentMethod"
                            checked={active}
                            onChange={() => setSelectedMethod(method.id)}
                            className="mt-1 accent-primary"
                          />
                          <div className="flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-label text-label-lg text-on-surface">
                                {method.label}
                              </span>
                              {method.badge && (
                                <span className="px-2 py-0.5 rounded-full bg-accent-container text-on-accent-container text-[11px] font-semibold">
                                  {method.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-label-sm text-on-surface-variant">
                              {method.subtitle}
                            </p>
                          </div>
                        </label>

                        {/* Expanded UPI – Scan & Pay Panel */}
                        {active && isScanPay && (
                          <div className="mt-4 pt-3 border-t border-outline-variant space-y-4">
                            {/* Two Sub-Options */}
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setUpiTab("upi_id")}
                                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-label text-label-md transition-colors ${
                                  upiTab === "upi_id"
                                    ? "bg-primary text-on-primary border-primary"
                                    : "bg-surface text-on-surface border-outline-variant hover:border-primary"
                                }`}
                              >
                                <Smartphone className="w-4 h-4" />
                                Pay using UPI ID
                              </button>
                              <button
                                type="button"
                                onClick={() => setUpiTab("qr_code")}
                                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-label text-label-md transition-colors ${
                                  upiTab === "qr_code"
                                    ? "bg-primary text-on-primary border-primary"
                                    : "bg-surface text-on-surface border-outline-variant hover:border-primary"
                                }`}
                              >
                                <QrCode className="w-4 h-4" />
                                Pay using QR Code
                              </button>
                            </div>

                            {upiTab === "upi_id" ? (
                              !upiCfg.configured ? (
                                <div className="rounded-lg bg-warning-container/60 border border-warning/40 p-3 text-label-md text-on-warning-container">
                                  <strong>Hospital UPI ID not configured yet.</strong>{" "}
                                  Set <code>UPI_ID</code> and{" "}
                                  <code>UPI_ACCOUNT_NAME</code> in{" "}
                                  <code>backend/.env</code> and restart the server.
                                </div>
                              ) : (
                              <div className="rounded-lg bg-surface border border-outline-variant p-4 space-y-3">
                                <div>
                                  <p className="text-label-sm text-on-surface-variant">
                                    Hospital / Clinic Account Name
                                  </p>
                                  <p className="font-label text-label-lg text-on-surface">
                                    {upiCfg.accountName || "SwiftMed Healthcare"}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-container-low border border-outline-variant rounded-md px-3 py-2">
                                  <div>
                                    <p className="text-[11px] text-on-surface-variant uppercase">
                                      UPI ID
                                    </p>
                                    <p className="font-mono text-mono-md text-primary font-semibold break-all">
                                      {upiCfg.upiId || "Not set"}
                                    </p>
                                  </div>
                                  {upiCfg.upiId && (
                                    <button
                                      type="button"
                                      onClick={handleCopyUpiId}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-primary text-primary hover:bg-primary-container font-label text-label-sm"
                                    >
                                      {copiedUpi ? (
                                        <>
                                          <Check className="w-3.5 h-3.5" />
                                          Copied
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3.5 h-3.5" />
                                          Copy UPI ID
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-label-md text-on-surface-variant">
                                    Amount:{" "}
                                    <strong className="text-on-surface font-mono">
                                      &#8377;{checkoutBill.totalAmount}
                                    </strong>
                                  </span>
                                  {upiPayUri && (
                                    <a
                                      href={upiPayUri}
                                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      Open UPI App
                                    </a>
                                  )}
                                </div>
                              </div>
                              )
                            ) : (
                              <div className="rounded-lg bg-surface border border-outline-variant p-4 flex flex-col items-center text-center gap-3">
                                <p className="text-label-sm text-on-surface-variant">
                                  {upiCfg.accountName ? `${upiCfg.accountName} · ` : ""}
                                  Amount:{" "}
                                  <strong className="text-primary font-mono">
                                    &#8377;{checkoutBill.totalAmount}
                                  </strong>
                                </p>
                                {qrImageToDisplay ? (
                                  <>
                                    <img
                                      src={qrImageToDisplay}
                                      alt="Hospital UPI Payment QR Code"
                                      onError={() => setQrLoadError(true)}
                                      className="w-56 h-56 sm:w-64 sm:h-64 max-w-full rounded-xl border border-outline-variant bg-white p-3 object-contain shadow-sm"
                                    />
                                    <p className="text-label-sm text-on-surface-variant max-w-xs">
                                      Open Google Pay, PhonePe, Paytm or any UPI
                                      app and scan the QR code to pay{" "}
                                      <strong>&#8377;{checkoutBill.totalAmount}</strong>.
                                    </p>
                                    <button
                                      type="button"
                                      onClick={handleDownloadQr}
                                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-primary text-primary hover:bg-primary-container font-label text-label-sm"
                                    >
                                      <Download className="w-4 h-4" />
                                      Download QR Code
                                    </button>
                                  </>
                                ) : (
                                  <div className="w-full rounded-lg bg-warning-container/60 border border-warning/40 px-4 py-6 text-label-md text-on-warning-container">
                                    UPI QR code not available yet.
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Submit Transaction Reference Form */}
                            <form
                              onSubmit={handleSubmitManualUpi}
                              className="rounded-lg bg-surface border border-primary/30 p-3.5 space-y-2.5"
                            >
                              <p className="font-label text-label-md text-on-surface">
                                After paying, submit your UPI Transaction Reference (UTR)
                              </p>
                              <input
                                type="text"
                                required
                                value={upiRefInput}
                                onChange={(e) => setUpiRefInput(e.target.value)}
                                placeholder="e.g., 435612345678"
                                className="w-full px-3 py-2 rounded-md border border-outline-variant bg-surface-container-low font-mono text-body-md uppercase focus:border-primary focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={Boolean(processingAction)}
                                className="w-full py-2.5 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md disabled:opacity-60"
                              >
                                {processingAction === "UPI_MANUAL"
                                  ? "Submitting..."
                                  : "Submit Transaction Reference"}
                              </button>
                              <p className="text-[11px] text-on-surface-variant">
                                Payment status will be set to{" "}
                                <strong>PENDING VERIFICATION</strong>. A Paid
                                receipt is issued only after admin verification.
                              </p>
                            </form>
                          </div>
                        )}

                        {active && method.id === "UPI" && (
                          <input
                            type="text"
                            value={upiId}
                            onChange={(e) => setUpiId(e.target.value)}
                            placeholder="Enter UPI ID (optional, e.g., name@upi)"
                            className="mt-2.5 w-full px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md focus:border-primary focus:outline-none"
                          />
                        )}
                        {active && method.id === "Net Banking" && (
                          <select
                            value={selectedBank}
                            onChange={(e) => setSelectedBank(e.target.value)}
                            className="mt-2.5 w-full px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md focus:border-primary focus:outline-none"
                          >
                            {BANKS.map((bank) => (
                              <option key={bank} value={bank}>
                                {bank}
                              </option>
                            ))}
                          </select>
                        )}
                        {active &&
                          (method.id === "Debit Card" ||
                            method.id === "Credit Card") && (
                            <p className="mt-2 text-label-sm text-primary">
                              Card details, CVV &amp; OTP are handled securely
                              by Cashfree Payments and never stored by SwiftMed.
                            </p>
                          )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right: Flipkart-style Price Details */}
              <div className="md:col-span-5 p-6 bg-surface-container-low flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <h4 className="font-label text-label-lg text-on-surface-variant uppercase tracking-wide border-b border-outline-variant pb-2">
                    Price Details
                  </h4>

                  <div className="space-y-1 text-body-md">
                    <p className="font-headline text-title-md text-on-surface">
                      {checkoutBill.doctorId?.userId?.name || "Doctor"}
                    </p>
                    <p className="text-label-md text-primary">
                      {checkoutBill.doctorId?.specialization || "Consultation"}
                    </p>
                    <p className="text-label-sm text-on-surface-variant">
                      {checkoutBill.hospitalId?.name || "SwiftMed Hospital"}
                    </p>
                    <p className="text-label-sm text-on-surface-variant font-mono">
                      Apt ID:{" "}
                      {checkoutBill.appointmentId?.bookingCode ||
                        checkoutBill.billNumber}
                    </p>
                    <p className="text-label-sm text-on-surface-variant">
                      Date:{" "}
                      {checkoutBill.appointmentId?.appointmentDate
                        ? new Date(
                            checkoutBill.appointmentId.appointmentDate
                          ).toLocaleDateString("en-IN")
                        : "N/A"}
                    </p>
                  </div>

                  <div className="border-t border-outline-variant pt-3 space-y-2 text-body-md">
                    {(checkoutBill.lineItems || []).map((item, idx) => (
                      <div
                        key={`${item.label}-${idx}`}
                        className="flex justify-between gap-2"
                      >
                        <span className="text-on-surface-variant">
                          {item.label}
                        </span>
                        <span className="font-mono">&#8377;{item.amount}</span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-dashed border-outline-variant pt-3 flex justify-between items-center">
                    <span className="font-headline text-title-md text-on-surface">
                      Total Payable
                    </span>
                    <span className="font-headline text-headline-sm text-primary tabular-nums">
                      &#8377;{checkoutBill.totalAmount}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {selectedMethod === "UPI – Scan & Pay" ? (
                    <div className="rounded-lg bg-primary-container/50 border border-primary/20 p-3 text-label-sm text-on-surface">
                      Complete the payment using the <strong>UPI ID</strong> or{" "}
                      <strong>QR Code</strong> on the left, then submit your UTR
                      reference number for admin verification.
                    </div>
                  ) : paymentConfig.cashfreeConfigured ? (
                    <button
                      type="button"
                      disabled={Boolean(processingAction)}
                      onClick={handlePayWithCashfree}
                      className="w-full py-3 rounded-lg bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg disabled:opacity-60 shadow-sm"
                    >
                      {processingAction
                        ? "Opening Cashfree Checkout..."
                        : `PAY ₹${checkoutBill.totalAmount} via Cashfree`}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(processingAction)}
                        onClick={() => handleSimulatedPayment("SUCCESS")}
                        className="w-full py-3 rounded-lg bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg disabled:opacity-60 shadow-sm"
                      >
                        {processingAction === "SUCCESS"
                          ? "Processing..."
                          : `Demo Pay ₹${checkoutBill.totalAmount} (${selectedMethod})`}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(processingAction)}
                        onClick={() => handleSimulatedPayment("FAILED")}
                        className="w-full py-2 rounded-lg border border-emergency/50 text-emergency hover:bg-emergency-container/50 font-label text-label-md disabled:opacity-60"
                      >
                        {processingAction === "FAILED"
                          ? "Recording Failure..."
                          : "Simulate Failed Payment"}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(processingAction)}
                    onClick={handleCancelCheckout}
                    className="w-full py-2 rounded-lg border border-outline-variant text-on-surface-variant hover:bg-surface font-label text-label-md"
                  >
                    Cancel Payment
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Digital Payment Receipt Modal */}
      {selectedReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface rounded-2xl border border-outline-variant shadow-2xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-outline-variant pb-4">
              <div>
                <h3 className="font-headline text-title-lg text-primary">
                  SwiftMed Payment Receipt
                </h3>
                <p className="font-mono text-label-md text-on-surface-variant">
                  {selectedReceipt.receiptNumber}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-accent-container text-on-accent-container font-label text-label-sm">
                PAID
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-body-md">
              <div>
                <p className="text-label-sm text-on-surface-variant">Patient</p>
                <p className="font-label">{user?.name || "Patient"}</p>
              </div>
              <div>
                <p className="text-label-sm text-on-surface-variant">Doctor</p>
                <p className="font-label">
                  {selectedReceipt.billId?.doctorId?.userId?.name || "Doctor"}
                </p>
              </div>
              <div>
                <p className="text-label-sm text-on-surface-variant">
                  Transaction ID
                </p>
                <p className="font-mono text-label-md break-all">
                  {getPaymentTxId(selectedReceipt)}
                </p>
              </div>
              <div>
                <p className="text-label-sm text-on-surface-variant">
                  Payment Method
                </p>
                <p className="font-label">
                  {selectedReceipt.paymentMethod ||
                    selectedReceipt.paymentMode ||
                    "Online"}
                </p>
              </div>
              <div>
                <p className="text-label-sm text-on-surface-variant">
                  Amount Paid
                </p>
                <p className="font-headline text-title-md text-primary">
                  &#8377;{selectedReceipt.amount}
                </p>
              </div>
              <div>
                <p className="text-label-sm text-on-surface-variant">Date</p>
                <p className="text-label-md">
                  {selectedReceipt.paidAt
                    ? new Date(selectedReceipt.paidAt).toLocaleString("en-IN")
                    : "Just now"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-outline-variant">
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="px-4 py-2 rounded-md border border-outline-variant font-label text-label-md hover:bg-surface-container-low"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => downloadReceiptPdf(selectedReceipt, user)}
                className="px-5 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md"
              >
                Download Receipt (PDF)
              </button>
            </div>
          </div>
        </div>
      )}
    </PatientLayout>
  );
}
