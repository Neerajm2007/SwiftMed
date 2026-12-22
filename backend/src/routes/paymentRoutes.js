import { Router } from "express";
import {
  createPaymentOrder,
  getAdminUpiSubmissions,
  getMyBillingAndPayments,
  getPaymentConfig,
  handlePaymentWebhook,
  processDemoPayment,
  recordPaymentFailure,
  refundPayment,
  submitManualUpiPayment,
  verifyAdminUpiSubmission,
  verifyPayment,
} from "../controllers/paymentController.js";
import {
  authenticateJWT,
  authorizeRoles,
} from "../middleware/authMiddleware.js";

const router = Router();

// Cashfree webhook uses x-webhook-signature HMAC-SHA256 verification
router.post("/webhook", handlePaymentWebhook);

// Payment config status (never exposes secrets)
router.get("/config", authenticateJWT, getPaymentConfig);

// Patient payment routes
router.get(
  "/my",
  authenticateJWT,
  authorizeRoles("patient"),
  getMyBillingAndPayments
);
router.post(
  "/demo",
  authenticateJWT,
  authorizeRoles("patient"),
  processDemoPayment
);
router.post(
  "/create-order",
  authenticateJWT,
  authorizeRoles("patient"),
  createPaymentOrder
);
router.post(
  "/verify",
  authenticateJWT,
  authorizeRoles("patient"),
  verifyPayment
);
router.post(
  "/record-failure",
  authenticateJWT,
  authorizeRoles("patient"),
  recordPaymentFailure
);
router.post(
  "/upi-manual/submit",
  authenticateJWT,
  authorizeRoles("patient"),
  submitManualUpiPayment
);
router.get(
  "/admin/upi-submissions",
  authenticateJWT,
  authorizeRoles("super_admin", "department_admin"),
  getAdminUpiSubmissions
);
router.patch(
  "/admin/upi-submissions/:id/verify",
  authenticateJWT,
  authorizeRoles("super_admin", "department_admin"),
  verifyAdminUpiSubmission
);
router.post(
  "/:id/refund",
  authenticateJWT,
  authorizeRoles("patient", "department_admin", "super_admin"),
  refundPayment
);

export default router;
