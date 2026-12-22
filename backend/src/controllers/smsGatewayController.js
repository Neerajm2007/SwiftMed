import EmergencyRequest from "../models/EmergencyRequest.js";
import SmsQueueItem from "../models/SmsQueueItem.js";
import {
  getAndroidSmsGatewayConfig,
  verifyGatewayAuthHeader,
} from "../services/smsService.js";

const requireGatewayAuth = (req, res, next) => {
  if (!getAndroidSmsGatewayConfig().configured) {
    return res.status(503).json({
      success: false,
      message: "Android SMS gateway token is not configured on the server.",
    });
  }
  if (!verifyGatewayAuthHeader(req.headers.authorization)) {
    return res.status(401).json({
      success: false,
      message: "Invalid Android SMS gateway authentication token.",
    });
  }
  return next();
};

/**
 * GET /api/v1/sms-gateway/pending
 * Dedicated Android gateway app pulls queued pending SMS items securely.
 */
export const getPendingSmsItems = [
  requireGatewayAuth,
  async (_req, res, next) => {
    try {
      const items = await SmsQueueItem.find({ status: "pending" })
        .sort({ createdAt: 1 })
        .limit(20)
        .lean();

      return res.status(200).json({
        success: true,
        data: items.map((item) => ({
          queueId: item._id.toString(),
          requestCode: item.requestCode,
          to: item.recipient,
          message: item.message,
          attempts: item.attempts,
        })),
      });
    } catch (error) {
      return next(error);
    }
  },
];

/**
 * POST /api/v1/sms-gateway/report
 * Android gateway reports truthful per-SMS status: sending, accepted, failed, delivered.
 */
export const reportSmsDeliveryStatus = [
  requireGatewayAuth,
  async (req, res, next) => {
    try {
      const { queueId, status, providerMessageId, deviceId, error } = req.body;
      const allowed = ["sending", "accepted", "failed", "delivered"];
      if (!queueId || !allowed.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `queueId and valid status (${allowed.join(", ")}) are required.`,
        });
      }

      const item = await SmsQueueItem.findById(queueId);
      if (!item) {
        return res.status(404).json({
          success: false,
          message: "SMS queue item not found.",
        });
      }

      // Prevent downgrading an already-delivered SMS
      if (item.status === "delivered") {
        return res.status(200).json({
          success: true,
          message: "SMS already marked delivered.",
          data: item,
        });
      }

      item.status = status;
      if (providerMessageId) item.providerMessageId = String(providerMessageId).trim();
      if (deviceId) item.deviceId = String(deviceId).trim();
      if (error) item.lastError = String(error).trim();
      if (status === "accepted" && !item.submittedAt) item.submittedAt = new Date();
      if (status === "delivered") {
        item.submittedAt = item.submittedAt || new Date();
        item.deliveredAt = new Date();
      }
      await item.save();

      // Sync aggregate status onto EmergencyRequest.smsAlert
      const siblings = await SmsQueueItem.find({
        emergencyId: item.emergencyId,
      }).lean();
      if (siblings.length > 0) {
        const delivered = siblings.filter((s) => s.status === "delivered");
        const accepted = siblings.filter(
          (s) => s.status === "accepted" || s.status === "delivered"
        );
        const failed = siblings.filter((s) => s.status === "failed");

        let aggStatus = "pending";
        if (delivered.length === siblings.length) aggStatus = "delivered";
        else if (accepted.length === siblings.length) aggStatus = "accepted";
        else if (accepted.length > 0) aggStatus = "partial";
        else if (failed.length === siblings.length) aggStatus = "failed";

        await EmergencyRequest.findByIdAndUpdate(item.emergencyId, {
          $set: {
            "smsAlert.status": aggStatus,
            "smsAlert.acceptedTo": accepted.map((s) => s.recipient),
            "smsAlert.message": `SMS status: ${delivered.length} delivered, ${
              accepted.length - delivered.length
            } accepted, ${failed.length} failed.`,
          },
        });
      }

      return res.status(200).json({
        success: true,
        data: item,
      });
    } catch (error) {
      return next(error);
    }
  },
];

/**
 * GET /api/v1/sms-gateway/status
 * Admin-only view of gateway configuration and queue counts (never exposes token).
 */
export const getSmsGatewayStatus = async (_req, res, next) => {
  try {
    const cfg = getAndroidSmsGatewayConfig();
    const counts = await SmsQueueItem.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    const summary = {
      pending: 0,
      sending: 0,
      accepted: 0,
      failed: 0,
      delivered: 0,
    };
    counts.forEach((c) => {
      if (c._id in summary) summary[c._id] = c.count;
    });

    return res.status(200).json({
      success: true,
      data: {
        configured: cfg.configured,
        gatewayUrlSet: Boolean(cfg.gatewayUrl),
        queueCounts: summary,
      },
    });
  } catch (error) {
    return next(error);
  }
};
