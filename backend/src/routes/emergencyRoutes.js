import { Router } from "express";
import jwt from "jsonwebtoken";
import EmergencyRequest from "../models/EmergencyRequest.js";
import {
  assignAmbulance,
  createEmergencyRequest,
  getAdminEmergencies,
  getLiveTrackingSession,
  getMyEmergencies,
  stopLiveTracking,
  trackEmergencyByCode,
  updateEmergencyStatus,
  updateLiveLocation,
} from "../controllers/emergencyController.js";
import {
  authenticateJWT,
  authorizeRoles,
  verifyDepartmentScope,
} from "../middleware/authMiddleware.js";

const router = Router();

// Simple in-memory per-IP rate limiter for live tracking endpoints (with bounded pruning)
const createSimpleLimiter = (maxRequests, windowMs) => {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || "unknown";
    const now = Date.now();
    if (hits.size > 500) {
      for (const [ip, rec] of hits.entries()) {
        if (now > rec.resetAt) hits.delete(ip);
      }
    }
    const entry = hits.get(key) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + windowMs;
    }
    entry.count += 1;
    hits.set(key, entry);
    if (entry.count > maxRequests) {
      return res.status(429).json({
        success: false,
        message: "Too many tracking requests. Please slow down.",
      });
    }
    return next();
  };
};

// Optional JWT parser for /live/:code (allows either JWT auth or expiring ?token=)
const optionalAuthenticateJWT = (req, _res, next) => {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) {
    try {
      req.user = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    } catch {
      req.user = null;
    }
  }
  return next();
};

const liveReadLimiter = createSimpleLimiter(60, 60 * 1000);
const liveWriteLimiter = createSimpleLimiter(30, 60 * 1000);

const resolveEmergencyDepartment = async (req) => {
  const emg = await EmergencyRequest.findById(req.params.id)
    .select("departmentId hospitalId")
    .lean();
  if (!emg) return null;
  if (!emg.departmentId && String(emg.hospitalId) === String(req.user.hospitalId)) {
    return req.user.departmentId;
  }
  return emg.departmentId || null;
};

router.post("/", authenticateJWT, authorizeRoles("patient"), createEmergencyRequest);
router.get("/live/:code", liveReadLimiter, optionalAuthenticateJWT, getLiveTrackingSession);
router.get("/track/:code", authenticateJWT, trackEmergencyByCode);
router.patch("/:id/location", liveWriteLimiter, authenticateJWT, authorizeRoles("patient"), updateLiveLocation);
router.patch("/:id/stop-tracking", authenticateJWT, authorizeRoles("patient", "department_admin", "super_admin"), stopLiveTracking);

router.get(
  "/my",
  authenticateJWT,
  authorizeRoles("patient"),
  getMyEmergencies
);

router.get(
  "/",
  authenticateJWT,
  authorizeRoles("department_admin", "super_admin"),
  getAdminEmergencies
);

router.patch(
  "/:id/assign-ambulance",
  authenticateJWT,
  authorizeRoles("department_admin", "super_admin"),
  verifyDepartmentScope(resolveEmergencyDepartment),
  assignAmbulance
);

router.patch(
  "/:id/status",
  authenticateJWT,
  authorizeRoles("department_admin", "super_admin"),
  verifyDepartmentScope(resolveEmergencyDepartment),
  updateEmergencyStatus
);

export default router;
