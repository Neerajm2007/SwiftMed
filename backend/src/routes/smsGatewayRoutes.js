import { Router } from "express";
import {
  getPendingSmsItems,
  getSmsGatewayStatus,
  reportSmsDeliveryStatus,
} from "../controllers/smsGatewayController.js";
import {
  authenticateJWT,
  authorizeRoles,
} from "../middleware/authMiddleware.js";

const router = Router();

// Gateway-device authenticated endpoints (dedicated Android phone)
router.get("/pending", getPendingSmsItems);
router.post("/report", reportSmsDeliveryStatus);

// Admin status view (never exposes secrets)
router.get(
  "/status",
  authenticateJWT,
  authorizeRoles("super_admin", "department_admin"),
  getSmsGatewayStatus
);

export default router;
