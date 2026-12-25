import crypto from "node:crypto";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import Bill from "../models/Bill.js";
import Patient from "../models/Patient.js";
import Payment from "../models/Payment.js";
import User from "../models/User.js";
import {
  createCashfreeOrder,
  createCashfreeRefund,
  getCashfreeConfig,
  getCashfreeOrder,
  getCashfreeOrderPayments,
  verifyCashfreeWebhookSignature,
} from "../services/cashfreeService.js";
import { dispatchNotification } from "../services/notificationService.js";
import { logAuditEvent } from "../utils/auditLogger.js";

const PAYABLE_BILL_STATUSES = ["Unpaid", "Payment Due"];
const ALLOWED_PAYMENT_METHODS = [
  "UPI",
  "Google Pay",
  "PhonePe",
  "Paytm",
  "Debit Card",
  "Credit Card",
  "Net Banking",
];

const normalizePaymentMethod = (method, fallback = "UPI") => {
  const match = ALLOWED_PAYMENT_METHODS.find(
    (m) => m.toLowerCase() === String(method || "").trim().toLowerCase()
  );
  return match || fallback;
};

const makeUniqueSuffix = () =>
  `${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

const mapCashfreePaymentMethod = (cfPayments = [], fallback = "UPI") => {
  const paid = Array.isArray(cfPayments)
    ? cfPayments.find((p) => p.payment_status === "SUCCESS") || cfPayments[0]
    : null;
  if (!paid?.payment_method) return fallback;
  if (paid.payment_method.upi) return fallback.includes("Pay") || fallback === "PhonePe" ? fallback : "UPI";
  if (paid.payment_method.card) {
    const type = String(paid.payment_method.card.card_type || "").toLowerCase();
    return type.includes("debit") ? "Debit Card" : "Credit Card";
  }
  if (paid.payment_method.netbanking) return "Net Banking";
  if (paid.payment_method.app) {
    const prov = String(paid.payment_method.app.provider || "").toLowerCase();
    if (prov.includes("gpay") || prov.includes("google")) return "Google Pay";
    if (prov.includes("phonepe")) return "PhonePe";
    if (prov.includes("paytm")) return "Paytm";
  }
  return fallback;
};

const getUpiConfig = () => {
  const upiId = (process.env.UPI_ID || "").trim();
  const accountName = (process.env.UPI_ACCOUNT_NAME || "").trim();
  const qrImageUrl = (process.env.UPI_QR_IMAGE_URL || "").trim();
  return {
    configured: Boolean(upiId),
    upiId,
    accountName,
    qrImageUrl,
  };
};

/**
 * GET /api/v1/payments/config
 * Tells the frontend whether Cashfree Payments and UPI – Scan & Pay are configured (never exposes secrets).
 */
export const getPaymentConfig = async (_req, res) => {
  const { configured, env } = getCashfreeConfig();
  const upi = getUpiConfig();
  return res.status(200).json({
    success: true,
    data: {
      gatewayProvider: "CASHFREE",
      cashfreeConfigured: configured,
      env,
      mode: configured ? "CASHFREE" : "DEMO",
      supportedMethods: ALLOWED_PAYMENT_METHODS,
      upi,
    },
  });
};

/**
 * GET /api/v1/payments/my
 * Returns bills and payment history for the authenticated patient with doctor & appointment details.
 */
export const getMyBillingAndPayments = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const [bills, payments] = await Promise.all([
      Bill.find({ patientId: patient._id })
        .populate(
          "appointmentId",
          "bookingCode appointmentDate timeSlot status paymentStatus completedAt"
        )
        .populate({
          path: "doctorId",
          select: "specialization qualifications userId",
          populate: { path: "userId", select: "name" },
        })
        .populate("hospitalId", "name address contact")
        .sort({ createdAt: -1 })
        .lean(),
      Payment.find({ patientId: patient._id })
        .populate({
          path: "billId",
          select:
            "billNumber totalAmount lineItems status hospitalId doctorId appointmentId",
          populate: [
            { path: "hospitalId", select: "name address contact" },
            {
              path: "doctorId",
              select: "specialization userId",
              populate: { path: "userId", select: "name" },
            },
            {
              path: "appointmentId",
              select: "bookingCode appointmentDate timeSlot status",
            },
          ],
        })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: { bills, payments },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/v1/payments/create-order
 * Creates a Cashfree PG order server-side after enforcing the post-consultation completion rule.
 */
export const createPaymentOrder = async (req, res, next) => {
  try {
    const { billId, paymentMethod } = req.body;
    if (!billId) {
      return res.status(400).json({
        success: false,
        message: "billId is required.",
      });
    }

    const safeMethod = normalizePaymentMethod(paymentMethod, "UPI");
    const [patient, user] = await Promise.all([
      Patient.findOne({ userId: req.user.userId }).lean(),
      User.findById(req.user.userId).select("name email phone").lean(),
    ]);
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const bill = await Bill.findOne({
      _id: billId,
      patientId: patient._id,
    }).populate("appointmentId", "status bookingCode");
    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found.",
      });
    }

    if (!PAYABLE_BILL_STATUSES.includes(bill.status)) {
      return res.status(400).json({
        success: false,
        message: `Bill is already ${bill.status}.`,
      });
    }

    if (bill.appointmentId && bill.appointmentId.status !== "Completed") {
      return res.status(400).json({
        success: false,
        message:
          "Payment is only available after the doctor marks your consultation as Completed.",
      });
    }

    const cfConfig = getCashfreeConfig();
    if (!cfConfig.configured) {
      return res.status(503).json({
        success: false,
        message:
          "Cashfree payment credentials are not configured on the server. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY in backend/.env.",
      });
    }

    const orderId = `SWIFTMED-${makeUniqueSuffix()}`;
    const cleanPhone = String(user?.phone || "9999999999")
      .replace(/\D/g, "")
      .slice(-10)
      .padStart(10, "9");

    const frontendBase = (
      process.env.FRONTEND_URL ||
      process.env.CLIENT_URL?.split(",")[0]?.trim() ||
      `${req.protocol}://${req.get("host")}`
    ).replace(/\/+$/, "");

    const order = await createCashfreeOrder({
      orderId,
      orderAmount: bill.totalAmount,
      orderCurrency: "INR",
      orderNote: `SwiftMed consultation bill ${bill.billNumber}`,
      returnUrl: `${frontendBase}/patient/billing?order_id=${encodeURIComponent(orderId)}`,
      notifyUrl: `${frontendBase}/api/v1/payments/webhook`,
      customer: {
        id: patient._id.toString(),
        name: user?.name || "SwiftMed Patient",
        email: user?.email || "patient@swiftmed.local",
        phone: cleanPhone,
      },
    });

    const payment = await Payment.create({
      billId: bill._id,
      patientId: patient._id,
      gatewayProvider: "CASHFREE",
      gatewayOrderId: order.order_id,
      amount: bill.totalAmount,
      currency: order.order_currency || "INR",
      paymentMode: "CASHFREE",
      paymentMethod: safeMethod,
      status: "Pending",
    });

    return res.status(201).json({
      success: true,
      data: {
        orderId: order.order_id,
        cfOrderId: order.cf_order_id,
        paymentSessionId: order.payment_session_id,
        amount: order.order_amount,
        currency: order.order_currency || "INR",
        env: cfConfig.env,
        paymentId: payment._id,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/v1/payments/verify
 * Verifies payment status DIRECTLY with Cashfree PG server API before marking Bill & Appointment PAID.
 */
export const verifyPayment = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { orderId, paymentMethod } = req.body;
    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "orderId is required.",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const paymentRecord = await Payment.findOne({
      gatewayOrderId: orderId,
      patientId: patient._id,
    }).lean();
    if (!paymentRecord) {
      return res.status(404).json({
        success: false,
        message: "Payment order record not found.",
      });
    }

    if (paymentRecord.status === "Successful") {
      const existingBill = await Bill.findById(paymentRecord.billId)
        .populate("appointmentId", "bookingCode appointmentDate timeSlot status")
        .populate({
          path: "doctorId",
          select: "specialization userId",
          populate: { path: "userId", select: "name" },
        })
        .populate("hospitalId", "name address contact")
        .lean();
      return res.status(200).json({
        success: true,
        message: "Payment already verified.",
        data: { payment: paymentRecord, bill: existingBill },
      });
    }

    // Server-to-server verification against Cashfree API
    const [cfOrder, cfPayments] = await Promise.all([
      getCashfreeOrder(orderId),
      getCashfreeOrderPayments(orderId).catch(() => []),
    ]);

    if (cfOrder.order_status !== "PAID") {
      const failedStatus =
        cfOrder.order_status === "EXPIRED" ||
        cfOrder.order_status === "TERMINATED"
          ? "Failed"
          : "Pending";
      await Payment.findByIdAndUpdate(paymentRecord._id, {
        $set: {
          status: failedStatus,
          failureReason: `Order status reported by gateway: ${cfOrder.order_status}`,
        },
      });
      return res.status(400).json({
        success: false,
        message: `Payment is not completed (status: ${cfOrder.order_status}). Your bill remains Payment Due.`,
      });
    }

    if (
      String(cfOrder.order_currency || "").toUpperCase() !==
      String(paymentRecord.currency || "INR").toUpperCase()
    ) {
      return res.status(400).json({
        success: false,
        message: "Verified payment currency does not match consultation bill (INR required).",
      });
    }

    if (
      Math.abs(Number(cfOrder.order_amount) - Number(paymentRecord.amount)) >
      0.01
    ) {
      return res.status(400).json({
        success: false,
        message: "Verified payment amount does not match consultation bill.",
      });
    }

    const cfSuccessPayment = Array.isArray(cfPayments)
      ? cfPayments.find((p) => p.payment_status === "SUCCESS")
      : null;
    const verifiedMethod = mapCashfreePaymentMethod(
      cfPayments,
      normalizePaymentMethod(paymentMethod, paymentRecord.paymentMethod || "UPI")
    );
    const suffix = makeUniqueSuffix();

    let updatedPayment;
    let updatedBill;

    await session.withTransaction(async () => {
      const payment = await Payment.findById(paymentRecord._id).session(session);
      if (!payment || payment.status === "Successful") {
        updatedPayment = payment;
        return;
      }

      const existingBill = await Bill.findById(payment.billId).session(session);
      if (!existingBill || existingBill.status === "Cancelled") {
        const err = new Error("Cannot verify payment for a cancelled bill.");
        err.statusCode = 400;
        throw err;
      }

      payment.gatewayPaymentId = cfSuccessPayment?.cf_payment_id
        ? String(cfSuccessPayment.cf_payment_id)
        : `CF-${suffix}`;
      payment.transactionId = payment.transactionId || `TXN-${suffix}`;
      payment.receiptNumber = payment.receiptNumber || `RCPT-${suffix}`;
      payment.paymentMethod = verifiedMethod;
      payment.status = "Successful";
      payment.paidAt = new Date();
      await payment.save({ session });

      updatedBill = await Bill.findByIdAndUpdate(
        payment.billId,
        { status: "Paid" },
        { new: true, session }
      )
        .populate("appointmentId", "bookingCode appointmentDate timeSlot status")
        .populate({
          path: "doctorId",
          select: "specialization userId",
          populate: { path: "userId", select: "name" },
        })
        .populate("hospitalId", "name address contact");

      if (updatedBill?.appointmentId?._id) {
        await Appointment.findByIdAndUpdate(
          updatedBill.appointmentId._id,
          { paymentStatus: "Successful" },
          { session }
        );
      }

      updatedPayment = payment;
    });

    await dispatchNotification({
      userId: req.user.userId,
      title: "Payment Confirmed",
      message: `Payment of ₹${updatedPayment.amount} via ${updatedPayment.paymentMethod} verified. Receipt: ${updatedPayment.receiptNumber}`,
      type: "payment_confirmation",
      channels: ["in_app", "email"],
      metadata: {
        paymentId: updatedPayment._id.toString(),
        transactionId: updatedPayment.transactionId,
        receiptNumber: updatedPayment.receiptNumber,
      },
    });

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "PAYMENT_VERIFIED",
      resourceType: "Payment",
      resourceId: updatedPayment._id,
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        gatewayProvider: "CASHFREE",
        orderId,
        receiptNumber: updatedPayment.receiptNumber,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Payment verified and confirmed.",
      data: {
        payment: updatedPayment,
        bill: updatedBill,
      },
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * POST /api/v1/payments/record-failure
 * Marks a pending order as Failed when checkout fails or is cancelled.
 */
export const recordPaymentFailure = async (req, res, next) => {
  try {
    const { orderId, reason } = req.body;
    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "orderId is required.",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const payment = await Payment.findOneAndUpdate(
      { gatewayOrderId: orderId, patientId: patient._id, status: "Pending" },
      {
        $set: {
          status: "Failed",
          failureReason: reason
            ? String(reason).trim()
            : "Payment failed or cancelled during checkout.",
        },
      },
      { new: true }
    );

    if (payment) {
      const bill = await Bill.findById(payment.billId).lean();
      if (bill?.appointmentId) {
        await Appointment.findByIdAndUpdate(bill.appointmentId, {
          paymentStatus: "Failed",
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: "Payment failure recorded. Bill remains Payment Due.",
      data: payment,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/v1/payments/webhook
 * Validates Cashfree x-webhook-signature header and updates Payment/Bill/Appointment idempotently.
 */
export const handlePaymentWebhook = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { configured } = getCashfreeConfig();
    if (!configured) {
      return res.status(503).json({
        success: false,
        message: "Cashfree webhook secret is not configured.",
      });
    }

    const signature = req.headers["x-webhook-signature"];
    const timestamp = req.headers["x-webhook-timestamp"];
    const rawBody = req.rawBody
      ? req.rawBody.toString("utf8")
      : JSON.stringify(req.body);

    if (!verifyCashfreeWebhookSignature({ rawBody, timestamp, signature })) {
      return res.status(400).json({
        success: false,
        message: "Invalid Cashfree webhook signature.",
      });
    }

    const eventType = req.body?.type;
    const orderId = req.body?.data?.order?.order_id;
    const cfPayment = req.body?.data?.payment;
    const refund = req.body?.data?.refund;

    const orderAmount = req.body?.data?.order?.order_amount;
    const orderCurrency = req.body?.data?.order?.order_currency;

    if (eventType === "PAYMENT_SUCCESS_WEBHOOK" && orderId) {
      let webhookMismatch = "";
      await session.withTransaction(async () => {
        const payment = await Payment.findOne({
          gatewayOrderId: orderId,
        }).session(session);
        if (!payment || payment.status === "Successful") return;

        // Verify currency and amount strictly before marking PAID
        const expectedCurrency = String(payment.currency || "INR").toUpperCase();
        if (
          orderCurrency &&
          String(orderCurrency).toUpperCase() !== expectedCurrency
        ) {
          webhookMismatch = `Webhook currency mismatch: expected ${expectedCurrency}, got ${orderCurrency}`;
          return;
        }
        if (
          orderAmount !== undefined &&
          orderAmount !== null &&
          Math.abs(Number(orderAmount) - Number(payment.amount)) > 0.01
        ) {
          webhookMismatch = `Webhook amount mismatch: expected ${payment.amount}, got ${orderAmount}`;
          return;
        }

        const existingBill = await Bill.findById(payment.billId).session(session);
        if (!existingBill || existingBill.status === "Cancelled") {
          webhookMismatch = "Cannot verify webhook payment for a cancelled bill.";
          return;
        }

        const suffix = makeUniqueSuffix();
        payment.gatewayPaymentId = cfPayment?.cf_payment_id
          ? String(cfPayment.cf_payment_id)
          : payment.gatewayPaymentId;
        payment.transactionId = payment.transactionId || `TXN-${suffix}`;
        payment.receiptNumber = payment.receiptNumber || `RCPT-${suffix}`;
        payment.status = "Successful";
        payment.paidAt = payment.paidAt || new Date();
        await payment.save({ session });

        const bill = await Bill.findByIdAndUpdate(
          payment.billId,
          { status: "Paid" },
          { new: true, session }
        );
        if (bill?.appointmentId) {
          await Appointment.findByIdAndUpdate(
            bill.appointmentId,
            { paymentStatus: "Successful" },
            { session }
          );
        }
      });

      if (webhookMismatch) {
        return res.status(400).json({
          success: false,
          message: webhookMismatch,
        });
      }
    } else if (
      (eventType === "PAYMENT_FAILED_WEBHOOK" ||
        eventType === "PAYMENT_USER_DROPPED_WEBHOOK" ||
        eventType === "PAYMENT_EXPIRED_WEBHOOK") &&
      orderId
    ) {
      const payment = await Payment.findOneAndUpdate(
        { gatewayOrderId: orderId, status: "Pending" },
        {
          $set: {
            status: "Failed",
            failureReason:
              cfPayment?.payment_message ||
              (eventType === "PAYMENT_EXPIRED_WEBHOOK"
                ? "Payment session expired."
                : eventType === "PAYMENT_USER_DROPPED_WEBHOOK"
                ? "Payment cancelled by user."
                : "Payment failed at gateway."),
          },
        },
        { new: true }
      );
      if (payment) {
        const bill = await Bill.findById(payment.billId).lean();
        if (bill?.appointmentId) {
          await Appointment.findByIdAndUpdate(bill.appointmentId, {
            paymentStatus: "Failed",
          });
        }
      }
    } else if (
      eventType === "PAYMENT_PENDING_WEBHOOK" &&
      orderId
    ) {
      // Explicitly keep status Pending — never mark Paid or generate receipt
      await Payment.findOneAndUpdate(
        { gatewayOrderId: orderId, status: "Pending" },
        {
          $set: {
            failureReason:
              cfPayment?.payment_message || "Payment is still processing at gateway.",
          },
        }
      );
    } else if (
      eventType === "REFUND_STATUS_WEBHOOK" &&
      orderId &&
      refund?.refund_status === "SUCCESS"
    ) {
      await session.withTransaction(async () => {
        const payment = await Payment.findOne({
          gatewayOrderId: orderId,
        }).session(session);
        if (!payment || payment.status === "Refunded") return;

        payment.status = "Refunded";
        payment.refundId = refund.cf_refund_id || refund.refund_id;
        await payment.save({ session });

        const bill = await Bill.findByIdAndUpdate(
          payment.billId,
          { status: "Refunded" },
          { new: true, session }
        );
        if (bill?.appointmentId) {
          await Appointment.findByIdAndUpdate(
            bill.appointmentId,
            { paymentStatus: "Refunded" },
            { session }
          );
        }
      });
    }

    return res.status(200).json({ success: true, received: true });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * POST /api/v1/payments/:id/refund
 * Initiates a Cashfree refund outside any DB transaction, then updates Payment, Bill, and Appointment.
 */
export const refundPayment = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found.",
      });
    }

    if (req.user.role === "patient") {
      const patient = await Patient.findOne({ userId: req.user.userId }).lean();
      if (!patient || String(patient._id) !== String(payment.patientId)) {
        return res.status(403).json({
          success: false,
          message: "Forbidden. You can only refund your own payments.",
        });
      }
    }

    if (payment.status !== "Successful" || payment.gatewayProvider !== "CASHFREE") {
      return res.status(400).json({
        success: false,
        message: "Only verified Cashfree payments can be refunded via gateway.",
      });
    }

    const refundId = `REF-${makeUniqueSuffix()}`;
    const refund = await createCashfreeRefund({
      orderId: payment.gatewayOrderId,
      refundAmount: payment.amount,
      refundId,
    });

    await session.withTransaction(async () => {
      payment.status = "Refunded";
      payment.refundId = refund.cf_refund_id || refund.refund_id || refundId;
      await payment.save({ session });

      const bill = await Bill.findByIdAndUpdate(
        payment.billId,
        { status: "Refunded" },
        { new: true, session }
      );
      if (bill?.appointmentId) {
        await Appointment.findByIdAndUpdate(
          bill.appointmentId,
          { paymentStatus: "Refunded" },
          { session }
        );
      }
    });

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "PAYMENT_REFUNDED",
      resourceType: "Payment",
      resourceId: payment._id,
      outcome: "Success",
      ipAddress: req.ip,
      details: { refundId: payment.refundId },
    });

    return res.status(200).json({
      success: true,
      message: "Payment refunded successfully.",
      data: payment,
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * POST /api/v1/payments/demo
 * Local sandbox/demo fallback used ONLY when Cashfree credentials are not yet set in backend/.env.
 */
export const processDemoPayment = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { billId, outcome, paymentMethod, failureReason } = req.body;
    const normalizedOutcome = String(outcome || "").trim().toUpperCase();
    const safeMethod = normalizePaymentMethod(paymentMethod, "UPI");

    if (!billId || !["SUCCESS", "FAILED"].includes(normalizedOutcome)) {
      return res.status(400).json({
        success: false,
        message: "billId and valid outcome ('SUCCESS' or 'FAILED') are required.",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const bill = await Bill.findOne({ _id: billId, patientId: patient._id })
      .populate("appointmentId", "bookingCode appointmentDate timeSlot status")
      .populate({
        path: "doctorId",
        select: "specialization userId",
        populate: { path: "userId", select: "name" },
      })
      .populate("hospitalId", "name address contact")
      .lean();
    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found.",
      });
    }

    if (bill.status === "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "Cannot pay a cancelled bill.",
      });
    }

    if (!PAYABLE_BILL_STATUSES.includes(bill.status)) {
      return res.status(409).json({
        success: false,
        message: `Bill is already ${bill.status}. Duplicate payment prevented.`,
      });
    }

    if (bill.appointmentId && bill.appointmentId.status !== "Completed") {
      return res.status(400).json({
        success: false,
        message:
          "Payment is only available after the doctor marks your consultation as Completed.",
      });
    }

    const verifiedAmount = bill.totalAmount;
    const uniqueSuffix = makeUniqueSuffix();
    const transactionId = `TXN-${uniqueSuffix}`;
    const demoOrderId = `DEMO-ORD-${uniqueSuffix}`;

    if (normalizedOutcome === "FAILED") {
      const failedPayment = await Payment.create({
        billId: bill._id,
        patientId: patient._id,
        gatewayProvider: "DEMO",
        gatewayOrderId: demoOrderId,
        transactionId,
        amount: verifiedAmount,
        currency: "INR",
        paymentMode: "DEMO",
        paymentMethod: safeMethod,
        failureReason: failureReason || "Payment declined during checkout.",
        status: "Failed",
      });

      if (bill.appointmentId?._id) {
        await Appointment.findByIdAndUpdate(bill.appointmentId._id, {
          paymentStatus: "Failed",
        });
      }

      return res.status(200).json({
        success: true,
        message:
          "Payment attempt failed. Your bill remains Payment Due — you can retry anytime.",
        data: {
          outcome: "FAILED",
          payment: failedPayment,
          bill,
        },
      });
    }

    let createdPayment;
    let updatedBill;
    const receiptNumber = `RCPT-${uniqueSuffix}`;

    await session.withTransaction(async () => {
      updatedBill = await Bill.findOneAndUpdate(
        {
          _id: bill._id,
          patientId: patient._id,
          status: { $in: PAYABLE_BILL_STATUSES },
        },
        { $set: { status: "Paid" } },
        { new: true, session }
      )
        .populate("appointmentId", "bookingCode appointmentDate timeSlot status")
        .populate({
          path: "doctorId",
          select: "specialization userId",
          populate: { path: "userId", select: "name" },
        })
        .populate("hospitalId", "name address contact");

      if (!updatedBill) {
        const err = new Error(
          "Bill is already Paid or cannot be paid. Duplicate payment prevented."
        );
        err.statusCode = 409;
        throw err;
      }

      const [paymentDoc] = await Payment.create(
        [
          {
            billId: updatedBill._id,
            patientId: patient._id,
            gatewayProvider: "DEMO",
            gatewayOrderId: demoOrderId,
            gatewayPaymentId: transactionId,
            transactionId,
            amount: verifiedAmount,
            currency: "INR",
            paymentMode: "DEMO",
            paymentMethod: safeMethod,
            status: "Successful",
            receiptNumber,
            paidAt: new Date(),
          },
        ],
        { session }
      );
      createdPayment = paymentDoc;

      if (updatedBill.appointmentId?._id) {
        await Appointment.findByIdAndUpdate(
          updatedBill.appointmentId._id,
          { paymentStatus: "Successful" },
          { session }
        );
      }
    });

    await dispatchNotification({
      userId: req.user.userId,
      title: "Demo Payment Confirmed",
      message: `Demo payment of ₹${verifiedAmount} via ${safeMethod} for ${bill.billNumber} succeeded. Receipt: ${receiptNumber}`,
      type: "payment_confirmation",
      channels: ["in_app"],
      metadata: {
        paymentId: createdPayment._id.toString(),
        transactionId,
        receiptNumber,
        paymentMethod: safeMethod,
      },
    });

    return res.status(200).json({
      success: true,
      message: `Demo payment successful via ${safeMethod}!`,
      data: {
        outcome: "SUCCESS",
        payment: createdPayment,
        bill: updatedBill,
      },
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * POST /api/v1/payments/upi-manual/submit
 * Records a patient's manual UPI transaction reference with status "Pending Verification".
 * NEVER auto-approves or generates a Paid receipt before admin verification.
 */
export const submitManualUpiPayment = async (req, res, next) => {
  try {
    const { billId, transactionRef } = req.body;
    const cleanedRef = String(transactionRef || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "");

    if (!billId || !cleanedRef) {
      return res.status(400).json({
        success: false,
        message: "billId and UPI transaction reference number are required.",
      });
    }

    if (!/^[A-Z0-9-]{6,40}$/.test(cleanedRef)) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid transaction reference format. Enter 6–40 alphanumeric characters (UTR / Ref No.).",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const bill = await Bill.findOne({ _id: billId, patientId: patient._id })
      .populate("appointmentId", "bookingCode appointmentDate status")
      .populate("hospitalId", "name")
      .lean();
    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found.",
      });
    }

    if (bill.status === "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "Cannot submit payment for a cancelled bill.",
      });
    }

    if (!PAYABLE_BILL_STATUSES.includes(bill.status)) {
      return res.status(409).json({
        success: false,
        message: `Bill is already ${bill.status}. Duplicate payment prevented.`,
      });
    }

    if (bill.appointmentId && bill.appointmentId.status !== "Completed") {
      return res.status(400).json({
        success: false,
        message:
          "Payment is only available after the doctor marks your consultation as Completed.",
      });
    }

    // Prevent duplicate transaction references globally
    const existingRef = await Payment.findOne({
      upiTransactionRef: cleanedRef,
    }).lean();
    if (existingRef) {
      return res.status(409).json({
        success: false,
        message:
          "This UPI transaction reference number has already been submitted.",
      });
    }

    // Prevent duplicate pending verification submissions for the same bill
    const existingPending = await Payment.findOne({
      billId: bill._id,
      status: "Pending Verification",
    }).lean();
    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: `A UPI payment submission (Ref: ${existingPending.upiTransactionRef}) is already pending verification for this bill.`,
      });
    }

    const upi = getUpiConfig();
    const suffix = makeUniqueSuffix();
    const submission = await Payment.create({
      billId: bill._id,
      patientId: patient._id,
      gatewayProvider: "UPI_MANUAL",
      gatewayOrderId: `UPI-${suffix}`,
      amount: bill.totalAmount,
      currency: "INR",
      paymentMode: "UPI_MANUAL",
      paymentMethod: "UPI – Scan & Pay",
      upiTransactionRef: cleanedRef,
      upiIdUsed: upi.upiId || undefined,
      submittedAt: new Date(),
      status: "Pending Verification",
    });

    // Notify Super Admins about the pending UPI submission
    const admins = await User.find({ role: "super_admin", isActive: true })
      .select("_id")
      .lean();
    await Promise.all(
      admins.map((admin) =>
        dispatchNotification({
          userId: admin._id,
          title: "UPI Payment Verification Pending",
          message: `Patient submitted UPI Ref ${cleanedRef} for ₹${bill.totalAmount} (Bill: ${bill.billNumber}). Please verify against merchant records.`,
          type: "upi_verification_pending",
          channels: ["in_app"],
          metadata: {
            paymentId: submission._id.toString(),
            billId: bill._id.toString(),
            upiTransactionRef: cleanedRef,
          },
        }).catch(() => {})
      )
    );

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "UPI_PAYMENT_SUBMITTED",
      resourceType: "Payment",
      resourceId: submission._id,
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        billNumber: bill.billNumber,
        upiTransactionRef: cleanedRef,
        amount: bill.totalAmount,
      },
    });

    return res.status(201).json({
      success: true,
      message:
        "Payment reference submitted! Status is PENDING VERIFICATION. Your Paid receipt will be generated once an administrator verifies the transaction.",
      data: submission,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "This UPI transaction reference number has already been submitted.",
      });
    }
    return next(error);
  }
};

/**
 * GET /api/v1/payments/admin/upi-submissions
 * Lists manual UPI payment submissions for authorized administrators.
 */
export const getAdminUpiSubmissions = async (req, res, next) => {
  try {
    const statusFilter = String(req.query.status || "all").trim();
    const query = { gatewayProvider: "UPI_MANUAL" };
    if (
      statusFilter &&
      statusFilter !== "all" &&
      ["Pending Verification", "Successful", "Rejected"].includes(statusFilter)
    ) {
      query.status = statusFilter;
    }

    const submissions = await Payment.find(query)
      .populate({
        path: "patientId",
        select: "userId",
        populate: { path: "userId", select: "name email phone" },
      })
      .populate({
        path: "billId",
        select: "billNumber totalAmount status hospitalId doctorId appointmentId",
        populate: [
          { path: "hospitalId", select: "name" },
          {
            path: "doctorId",
            select: "specialization userId",
            populate: { path: "userId", select: "name" },
          },
          {
            path: "appointmentId",
            select: "bookingCode appointmentDate timeSlot status",
          },
        ],
      })
      .populate("verifiedBy", "name email role")
      .sort({ submittedAt: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: submissions,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/payments/admin/upi-submissions/:id/verify
 * Allows authorized admins to APPROVE or REJECT a pending manual UPI submission.
 */
export const verifyAdminUpiSubmission = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const action = String(req.body?.action || "").trim().toUpperCase();
    const note = String(req.body?.note || "").trim();

    if (!["APPROVE", "REJECT"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Action must be 'APPROVE' or 'REJECT'.",
      });
    }

    const existing = await Payment.findById(req.params.id).lean();
    if (!existing || existing.gatewayProvider !== "UPI_MANUAL") {
      return res.status(404).json({
        success: false,
        message: "UPI payment submission not found.",
      });
    }

    if (existing.status !== "Pending Verification") {
      return res.status(409).json({
        success: false,
        message: `Submission is already ${existing.status}.`,
      });
    }

    if (action === "REJECT") {
      const rejected = await Payment.findOneAndUpdate(
        { _id: existing._id, status: "Pending Verification" },
        {
          $set: {
            status: "Rejected",
            verifiedBy: req.user.userId,
            verifiedAt: new Date(),
            verificationNote:
              note || "Transaction reference could not be verified.",
          },
        },
        { new: true }
      );

      const patient = await Patient.findById(existing.patientId).lean();
      if (patient?.userId) {
        await dispatchNotification({
          userId: patient.userId,
          title: "UPI Payment Verification Rejected",
          message: `Your UPI submission (Ref: ${existing.upiTransactionRef}) for ₹${existing.amount} was rejected.${
            note ? ` Note: ${note}` : ""
          } Your bill remains Payment Due — please retry.`,
          type: "upi_verification_rejected",
          channels: ["in_app"],
          metadata: { paymentId: existing._id.toString() },
        });
      }

      await logAuditEvent({
        actorId: req.user.userId,
        actorRole: req.user.role,
        action: "UPI_PAYMENT_REJECTED",
        resourceType: "Payment",
        resourceId: existing._id,
        outcome: "Denied",
        ipAddress: req.ip,
        details: { upiTransactionRef: existing.upiTransactionRef, note },
      });

      return res.status(200).json({
        success: true,
        message: "UPI submission rejected. Bill remains Payment Due.",
        data: rejected,
      });
    }

    // APPROVE path — atomic transaction
    let approvedPayment;
    let updatedBill;
    const suffix = makeUniqueSuffix();
    const transactionId = `TXN-${suffix}`;
    const receiptNumber = `RCPT-${suffix}`;

    await session.withTransaction(async () => {
      updatedBill = await Bill.findOneAndUpdate(
        {
          _id: existing.billId,
          status: { $in: PAYABLE_BILL_STATUSES },
        },
        { $set: { status: "Paid" } },
        { new: true, session }
      )
        .populate("appointmentId", "bookingCode appointmentDate timeSlot status")
        .populate({
          path: "doctorId",
          select: "specialization userId",
          populate: { path: "userId", select: "name" },
        })
        .populate("hospitalId", "name address contact");

      if (!updatedBill) {
        const err = new Error(
          "Bill is already Paid or cannot be marked Paid. Duplicate payment prevented."
        );
        err.statusCode = 409;
        throw err;
      }

      approvedPayment = await Payment.findOneAndUpdate(
        { _id: existing._id, status: "Pending Verification" },
        {
          $set: {
            status: "Successful",
            transactionId,
            receiptNumber,
            gatewayPaymentId: existing.upiTransactionRef,
            verifiedBy: req.user.userId,
            verifiedAt: new Date(),
            verificationNote: note || "Verified against merchant UPI records.",
            paidAt: new Date(),
          },
        },
        { new: true, session }
      );

      if (!approvedPayment) {
        const err = new Error("Submission was already processed.");
        err.statusCode = 409;
        throw err;
      }

      if (updatedBill.appointmentId?._id) {
        await Appointment.findByIdAndUpdate(
          updatedBill.appointmentId._id,
          { paymentStatus: "Successful" },
          { session }
        );
      }
    });

    const patient = await Patient.findById(existing.patientId).lean();
    if (patient?.userId) {
      await dispatchNotification({
        userId: patient.userId,
        title: "UPI Payment Verified & Receipt Ready",
        message: `Your UPI payment (Ref: ${existing.upiTransactionRef}) of ₹${existing.amount} has been verified! Receipt: ${receiptNumber}`,
        type: "payment_confirmation",
        channels: ["in_app"],
        metadata: {
          paymentId: approvedPayment._id.toString(),
          transactionId,
          receiptNumber,
        },
      });
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "UPI_PAYMENT_APPROVED",
      resourceType: "Payment",
      resourceId: approvedPayment._id,
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        upiTransactionRef: existing.upiTransactionRef,
        transactionId,
        receiptNumber,
        note,
      },
    });

    return res.status(200).json({
      success: true,
      message: `UPI payment approved! Receipt ${receiptNumber} generated.`,
      data: { payment: approvedPayment, bill: updatedBill },
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};
