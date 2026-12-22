import Notification from "../models/Notification.js";
import User from "../models/User.js";

/**
 * GET /api/v1/notifications/my
 */
export const getMyNotifications = async (req, res, next) => {
  try {
    const notifications = await Notification.find({ userId: req.user.userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const unreadCount = notifications.filter((n) => !n.isRead).length;

    return res.status(200).json({
      success: true,
      data: { notifications, unreadCount },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/notifications/:id/read
 */
export const markNotificationRead = async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.userId },
      { isRead: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found.",
      });
    }

    return res.status(200).json({ success: true, data: notification });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/notifications/read-all
 */
export const markAllNotificationsRead = async (req, res, next) => {
  try {
    await Notification.updateMany(
      { userId: req.user.userId, isRead: false },
      { isRead: true }
    );

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read.",
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/v1/notifications/fcm-token
 * Securely registers an opted-in user's Firebase Cloud Messaging device token.
 */
export const registerFcmToken = async (req, res, next) => {
  try {
    const token = String(req.body?.token || "").trim();
    if (!token || token.length < 20) {
      return res.status(400).json({
        success: false,
        message: "A valid FCM device token is required.",
      });
    }

    await User.findByIdAndUpdate(req.user.userId, {
      $addToSet: { fcmTokens: token },
    });

    return res.status(200).json({
      success: true,
      message: "Push notification device token registered.",
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * DELETE /api/v1/notifications/fcm-token
 * Removes an FCM device token when a user opts out or logs out.
 */
export const removeFcmToken = async (req, res, next) => {
  try {
    const token = String(req.body?.token || "").trim();
    if (!token) {
      return res.status(400).json({
        success: false,
        message: "FCM device token is required.",
      });
    }

    await User.findByIdAndUpdate(req.user.userId, {
      $pull: { fcmTokens: token },
    });

    return res.status(200).json({
      success: true,
      message: "Push notification device token removed.",
    });
  } catch (error) {
    return next(error);
  }
};
