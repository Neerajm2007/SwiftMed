import { Router } from "express";
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  registerFcmToken,
  removeFcmToken,
} from "../controllers/notificationController.js";
import { authenticateJWT } from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticateJWT);

router.get("/my", getMyNotifications);
router.patch("/read-all", markAllNotificationsRead);
router.patch("/:id/read", markNotificationRead);
router.post("/fcm-token", registerFcmToken);
router.delete("/fcm-token", removeFcmToken);

export default router;
