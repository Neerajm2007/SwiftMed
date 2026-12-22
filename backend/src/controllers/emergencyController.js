import crypto from "node:crypto";
import mongoose from "mongoose";
import Ambulance from "../models/Ambulance.js";
import DepartmentAdmin from "../models/DepartmentAdmin.js";
import EmergencyRequest from "../models/EmergencyRequest.js";
import Hospital from "../models/Hospital.js";
import Notification from "../models/Notification.js";
import Patient from "../models/Patient.js";
import User from "../models/User.js";
import { logAuditEvent } from "../utils/auditLogger.js";
import { normalizeIndianPhone } from "../utils/phone.js";
import { sendEmergencyEmailAlerts } from "../services/emailService.js";

const LIVE_TRACKING_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const LIVE_HISTORY_MAX_POINTS = 50;

const hashTrackingToken = (rawToken) =>
  crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");

const verifyTrackingToken = (rawToken, storedHash) => {
  if (!rawToken || !storedHash) return false;
  const computed = Buffer.from(hashTrackingToken(rawToken), "hex");
  const expected = Buffer.from(String(storedHash), "hex");
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
};

const EMERGENCY_STATUSES = [
  "Emergency Requested",
  "Requested",
  "Admin Notified",
  "Emergency Contacts Notified",
  "Ambulance Assigned",
  "On the Way",
  "Patient Picked Up",
  "Completed",
  "Cancelled",
];

/**
 * POST /api/v1/emergencies
 * Authenticated Patient submits an SOS request with live GPS (or manual address)
 * and primary saved emergency contact. Notifies hospital/admin in-app.
 */
export const createEmergencyRequest = async (req, res, next) => {
  try {
    const {
      patientName,
      patientPhone,
      bloodGroup,
      guardianName,
      guardianPhone,
      hospitalId,
      departmentId,
      emergencyType = "Medical Emergency",
      description,
      location,
    } = req.body;

    const [userDoc, patientDoc] = await Promise.all([
      User.findById(req.user.userId).lean(),
      Patient.findOne({ userId: req.user.userId }).lean(),
    ]);

    if (!patientDoc || !userDoc) {
      return res.status(404).json({
        success: false,
        message: "Authenticated patient profile not found.",
      });
    }

    // Prevent duplicate SOS records from accidental repeated clicks within 30 seconds
    const thirtySecondsAgo = new Date(Date.now() - 30 * 1000);
    const recentDuplicate = await EmergencyRequest.findOne({
      patientId: patientDoc._id,
      createdAt: { $gte: thirtySecondsAgo },
    })
      .sort({ createdAt: -1 })
      .populate("hospitalId", "name")
      .lean();

    if (recentDuplicate) {
      return res.status(200).json({
        success: true,
        deduplicated: true,
        message:
          "Your emergency request was just recorded. Showing the active request.",
        data: recentDuplicate,
      });
    }

    const resolvedName = String(patientName || userDoc.name || "").trim();
    const resolvedPhone = String(patientPhone || userDoc.phone || "").trim();
    const resolvedBloodGroup = bloodGroup || patientDoc.bloodGroup;

    // Resolve primary saved emergency contact (falls back to guardian profile or request payload)
    const sortedSaved = [...(patientDoc.emergencyContacts || [])].sort(
      (a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary))
    );

    let primaryContact = null;
    if (sortedSaved.length > 0) {
      primaryContact = {
        name: String(sortedSaved[0].name || "Emergency Contact").trim(),
        phone:
          normalizeIndianPhone(sortedSaved[0].phone) ||
          String(sortedSaved[0].phone || "").trim(),
      };
    } else if (patientDoc.guardian?.phone) {
      primaryContact = {
        name: String(patientDoc.guardian.name || "Guardian").trim(),
        phone:
          normalizeIndianPhone(patientDoc.guardian.phone) ||
          String(patientDoc.guardian.phone || "").trim(),
      };
    } else if (guardianPhone) {
      primaryContact = {
        name: String(guardianName || "Emergency Contact").trim(),
        phone: normalizeIndianPhone(guardianPhone) || String(guardianPhone).trim(),
      };
    }

    if (!primaryContact?.phone) {
      return res.status(400).json({
        success: false,
        message:
          "Please save at least one emergency contact number before activating SOS.",
      });
    }

    const loc = location || {};
    const hasGps =
      loc.lat !== null &&
      loc.lat !== undefined &&
      loc.lng !== null &&
      loc.lng !== undefined &&
      Number.isFinite(Number(loc.lat)) &&
      Number.isFinite(Number(loc.lng));

    const latNum = hasGps ? Number(loc.lat) : undefined;
    const lngNum = hasGps ? Number(loc.lng) : undefined;
    if (
      hasGps &&
      (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid GPS coordinates. Latitude must be between -90 and 90, and longitude between -180 and 180.",
      });
    }
    const parsedCapturedAt =
      loc.capturedAt && !Number.isNaN(Date.parse(loc.capturedAt))
        ? new Date(loc.capturedAt)
        : hasGps
        ? new Date()
        : undefined;
    const accuracyNum =
      loc.accuracy !== null &&
      loc.accuracy !== undefined &&
      Number.isFinite(Number(loc.accuracy)) &&
      Number(loc.accuracy) >= 0
        ? Number(loc.accuracy)
        : undefined;
    const mapsUrl = hasGps
      ? `https://www.google.com/maps?q=${latNum},${lngNum}`
      : undefined;

    const requestCode = `EMG-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .substring(2, 6)
      .toUpperCase()}`;

    // Generate unguessable expiring tracking token only when GPS is captured
    const rawTrackingToken = hasGps
      ? crypto.randomBytes(32).toString("hex")
      : "";
    const trackingExpiresAt = hasGps
      ? new Date(Date.now() + LIVE_TRACKING_TTL_MS)
      : undefined;
    const clientBaseUrl = (process.env.CLIENT_URL || "http://localhost:5000")
      .trim()
      .replace(/\/+$/, "");
    const liveTrackingUrl = rawTrackingToken
      ? `${clientBaseUrl}/emergency/track/${requestCode}?token=${rawTrackingToken}`
      : "";

    const emergency = await EmergencyRequest.create({
      requestCode,
      patientId: patientDoc._id,
      patientSnapshot: {
        name: resolvedName,
        phone: resolvedPhone,
        bloodGroup: resolvedBloodGroup,
      },
      guardianContact: primaryContact,
      hospitalId: hospitalId || undefined,
      departmentId: departmentId || undefined,
      emergencyType,
      description:
        description || "The patient needs immediate medical assistance.",
      location: {
        ...(hasGps
          ? {
              lat: latNum,
              lng: lngNum,
              mapsUrl,
              isGps: true,
              ...(parsedCapturedAt ? { capturedAt: parsedCapturedAt } : {}),
              ...(accuracyNum !== undefined ? { accuracy: accuracyNum } : {}),
            }
          : { isGps: false }),
        ...(loc.manualAddress ? { manualAddress: String(loc.manualAddress).trim() } : {}),
      },
      liveTracking: hasGps
        ? {
            status: "active",
            tokenHash: hashTrackingToken(rawTrackingToken),
            expiresAt: trackingExpiresAt,
            startedAt: new Date(),
            lastUpdatedAt: parsedCapturedAt || new Date(),
            updateCount: 1,
            history: [
              {
                lat: latNum,
                lng: lngNum,
                ...(accuracyNum !== undefined ? { accuracy: accuracyNum } : {}),
                recordedAt: parsedCapturedAt || new Date(),
              },
            ],
          }
        : {
            status: "unavailable",
            updateCount: 0,
            history: [],
          },
      status: "Emergency Requested",
    });

    // Notify active Super Admins and relevant Hospital/Department Admins in-app & collect emails
    const adminUserIds = new Set();
    const adminEmails = new Set();
    let hospitalDoc = null;
    try {
      const superAdmins = await User.find({
        role: "super_admin",
        isActive: true,
      })
        .select("_id email")
        .lean();
      superAdmins.forEach((sa) => {
        adminUserIds.add(sa._id.toString());
        if (sa.email) adminEmails.add(sa.email);
      });

      if (hospitalId) {
        hospitalDoc = await Hospital.findById(hospitalId)
          .select("name contact")
          .lean();
        if (hospitalDoc?.contact?.email) {
          adminEmails.add(hospitalDoc.contact.email);
        }
        const hospitalAdmins = await DepartmentAdmin.find({
          hospitalId,
          isActive: true,
        })
          .populate("userId", "email")
          .select("userId")
          .lean();
        hospitalAdmins.forEach((da) => {
          const uid = da.userId?._id || da.userId;
          if (uid) adminUserIds.add(uid.toString());
          if (da.userId?.email) adminEmails.add(da.userId.email);
        });
      }

      if (departmentId) {
        const deptAdmin = await DepartmentAdmin.findOne({
          departmentId,
          isActive: true,
        })
          .populate("userId", "email")
          .select("userId")
          .lean();
        if (deptAdmin) {
          const uid = deptAdmin.userId?._id || deptAdmin.userId;
          if (uid) adminUserIds.add(uid.toString());
          if (deptAdmin.userId?.email) adminEmails.add(deptAdmin.userId.email);
        }
      }

      if (adminUserIds.size > 0) {
        await Notification.insertMany(
          Array.from(adminUserIds).map((uid) => ({
            userId: uid,
            title: `Emergency Alert: ${emergencyType}${
              hospitalDoc ? ` — ${hospitalDoc.name}` : ""
            }`,
            message: `Request ${requestCode} for ${resolvedName} (${resolvedPhone}).${
              mapsUrl
                ? ` Live Location: ${mapsUrl}`
                : loc.manualAddress
                ? ` Address: ${String(loc.manualAddress).trim()}`
                : ""
            }`,
            type: "emergency_alert",
            channels: ["in_app"],
            metadata: {
              requestCode,
              emergencyId: emergency._id.toString(),
              mapsUrl: mapsUrl || "",
              liveTrackingUrl: liveTrackingUrl || "",
            },
          }))
        );
        emergency.adminNotified = true;
        emergency.adminNotifiedAt = new Date();
        emergency.status = "Admin Notified";
        await emergency.save();
      }
    } catch {
      // Keep the SOS request saved even if in-app admin notification fails
    }

    // Dispatch Brevo HTML Emergency Emails independently to:
    // 1. Hospital / Admin emergency emails
    // 2. Patient's registered emergency contact email(s) (fallback to patient email if none saved)
    try {
      const contactEmails = (patientDoc.emergencyContacts || [])
        .map((c) => c.email)
        .filter(Boolean);

      const emailResult = await sendEmergencyEmailAlerts({
        recipients: contactEmails,
        adminRecipients: Array.from(adminEmails),
        fallbackEmail: userDoc.email || "",
        requestCode,
        patientName: resolvedName,
        patientPhone: resolvedPhone,
        bloodGroup: resolvedBloodGroup,
        emergencyType,
        description:
          description || "The patient needs immediate medical assistance.",
        mapsUrl,
        liveTrackingUrl,
        lat: latNum,
        lng: lngNum,
        capturedAt: parsedCapturedAt,
        manualAddress: loc.manualAddress
          ? String(loc.manualAddress).trim()
          : "",
        hospitalName: hospitalDoc?.name || "",
      });

      emergency.emailAlert = {
        status: emailResult.status,
        usedFallback: Boolean(emailResult.usedFallback),
        sentTo: emailResult.sent || [],
        sentAt: emailResult.sent?.length ? new Date() : undefined,
        message: emailResult.message,
      };
      await emergency.save();
    } catch (emailErr) {
      console.error(
        `[SwiftMed Email] Emergency email failed for ${requestCode}: ${emailErr.message}`
      );
      emergency.emailAlert = {
        status: "failed",
        usedFallback: false,
        sentTo: [],
        message: "Emergency email could not be delivered.",
      };
      await emergency.save().catch(() => {});
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "EMERGENCY_REQUEST_CREATED",
      resourceType: "EmergencyRequest",
      resourceId: emergency._id,
      departmentId: departmentId || null,
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        requestCode,
        emergencyType,
        hasGps,
        adminNotified: emergency.adminNotified,
        emailStatus: emergency.emailAlert?.status,
        liveTrackingStatus: emergency.liveTracking?.status,
      },
    });

    const populated = await EmergencyRequest.findById(emergency._id)
      .populate("hospitalId", "name")
      .lean();

    return res.status(201).json({
      success: true,
      message:
        "SOS request recorded. Emergency emails and live tracking session processed.",
      data: populated || emergency,
      liveTrackingUrl: liveTrackingUrl || null,
      liveTrackingToken: rawTrackingToken || null,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/emergencies/track/:code
 * Authenticated patient (own request) or authorized admin tracking by requestCode.
 */
export const trackEmergencyByCode = async (req, res, next) => {
  try {
    const emergency = await EmergencyRequest.findOne({
      requestCode: String(req.params.code).trim().toUpperCase(),
    })
      .populate("hospitalId", "name contact")
      .populate("departmentId", "name")
      .populate("ambulanceId", "vehicleNumber driverName driverPhone type")
      .lean();

    if (!emergency) {
      return res.status(404).json({
        success: false,
        message: "Emergency request not found.",
      });
    }

    if (req.user.role === "patient") {
      const patient = await Patient.findOne({ userId: req.user.userId })
        .select("_id")
        .lean();
      if (!patient || String(emergency.patientId) !== String(patient._id)) {
        return res.status(403).json({
          success: false,
          message: "Forbidden. You can only access your own emergency requests.",
        });
      }
    } else if (req.user.role === "department_admin") {
      if (
        emergency.departmentId &&
        String(emergency.departmentId._id || emergency.departmentId) !==
          String(req.user.departmentId)
      ) {
        return res.status(403).json({
          success: false,
          message: "Forbidden. Outside your assigned department.",
        });
      }
    } else if (req.user.role !== "super_admin") {
      return res.status(403).json({
        success: false,
        message: "Forbidden.",
      });
    }

    return res.status(200).json({ success: true, data: emergency });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/emergencies/my
 */
export const getMyEmergencies = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const list = await EmergencyRequest.find({ patientId: patient._id })
      .populate("hospitalId", "name")
      .populate("ambulanceId", "vehicleNumber driverName driverPhone type")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: list });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/emergencies
 * Dept Admin sees department-scoped or unassigned hospital emergencies; Super Admin sees all.
 */
export const getAdminEmergencies = async (req, res, next) => {
  try {
    const filter =
      req.user.role === "department_admin"
        ? {
            $or: [
              { departmentId: req.user.departmentId },
              { hospitalId: req.user.hospitalId, departmentId: null },
            ],
          }
        : {};

    const list = await EmergencyRequest.find(filter)
      .populate("hospitalId", "name")
      .populate("departmentId", "name")
      .populate("ambulanceId", "vehicleNumber driverName driverPhone type")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: list });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/emergencies/:id/assign-ambulance
 */
export const assignAmbulance = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { ambulanceId } = req.body;
    if (!ambulanceId) {
      return res.status(400).json({
        success: false,
        message: "ambulanceId is required.",
      });
    }

    let updatedEmergency;

    await session.withTransaction(async () => {
      const emergency = await EmergencyRequest.findById(req.params.id).session(
        session
      );
      if (!emergency) {
        const err = new Error("Emergency request not found.");
        err.statusCode = 404;
        throw err;
      }

      const ambulance = await Ambulance.findOneAndUpdate(
        { _id: ambulanceId, availabilityStatus: "Available" },
        { availabilityStatus: "Dispatched" },
        { new: true, session }
      );
      if (!ambulance) {
        const err = new Error("Ambulance is not available for dispatch.");
        err.statusCode = 409;
        throw err;
      }

      emergency.ambulanceId = ambulance._id;
      emergency.status = "Ambulance Assigned";
      await emergency.save({ session });
      updatedEmergency = emergency;
    });

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "AMBULANCE_ASSIGNED",
      resourceType: "EmergencyRequest",
      resourceId: updatedEmergency._id,
      departmentId: updatedEmergency.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: { requestCode: updatedEmergency.requestCode },
    });

    return res.status(200).json({
      success: true,
      message: "Ambulance assigned successfully.",
      data: updatedEmergency,
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * PATCH /api/v1/emergencies/:id/status
 */
export const updateEmergencyStatus = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { status } = req.body;
    if (!EMERGENCY_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${EMERGENCY_STATUSES.join(", ")}`,
      });
    }

    let updatedEmergency;

    await session.withTransaction(async () => {
      const emergency = await EmergencyRequest.findById(req.params.id).session(
        session
      );
      if (!emergency) {
        const err = new Error("Emergency request not found.");
        err.statusCode = 404;
        throw err;
      }

      emergency.status = status;
      await emergency.save({ session });

      if (
        (status === "Completed" || status === "Cancelled") &&
        emergency.ambulanceId
      ) {
        await Ambulance.findByIdAndUpdate(
          emergency.ambulanceId,
          { availabilityStatus: "Available" },
          { session }
        );
      }

      updatedEmergency = emergency;
    });

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "EMERGENCY_STATUS_UPDATED",
      resourceType: "EmergencyRequest",
      resourceId: updatedEmergency._id,
      departmentId: updatedEmergency.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: { status },
    });

    return res.status(200).json({
      success: true,
      message: `Emergency status updated to ${status}.`,
      data: updatedEmergency,
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * Ambulance Fleet Management
 */
export const getAmbulances = async (req, res, next) => {
  try {
    const filter =
      req.user.role === "department_admin"
        ? { hospitalId: req.user.hospitalId }
        : {};
    const list = await Ambulance.find(filter)
      .populate("hospitalId", "name")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, data: list });
  } catch (error) {
    return next(error);
  }
};

export const createAmbulance = async (req, res, next) => {
  try {
    const hospitalId =
      req.user.role === "department_admin"
        ? req.user.hospitalId
        : req.body.hospitalId;
    const { vehicleNumber, driverName, driverPhone, type } = req.body;

    if (!hospitalId || !vehicleNumber || !driverName || !driverPhone) {
      return res.status(400).json({
        success: false,
        message: "hospitalId, vehicleNumber, driverName, and driverPhone are required.",
      });
    }

    const ambulance = await Ambulance.create({
      hospitalId,
      vehicleNumber,
      driverName,
      driverPhone,
      type: type || "Basic",
    });

    return res.status(201).json({
      success: true,
      message: "Ambulance added to fleet.",
      data: ambulance,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An ambulance with this vehicle number already exists.",
      });
    }
    return next(error);
  }
};

/**
 * PATCH /api/v1/emergencies/:id/location
 * Owning patient pushes live GPS updates while the SOS tracking session is active.
 */
export const updateLiveLocation = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request ID.",
      });
    }
    const { lat, lng, accuracy } = req.body || {};
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (
      !Number.isFinite(latNum) ||
      latNum < -90 ||
      latNum > 90 ||
      !Number.isFinite(lngNum) ||
      lngNum < -180 ||
      lngNum > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid GPS latitude (-90 to 90) and longitude (-180 to 180) are required.",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId })
      .select("_id")
      .lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const emergency = await EmergencyRequest.findById(req.params.id);
    if (!emergency) {
      return res.status(404).json({
        success: false,
        message: "Emergency request not found.",
      });
    }
    if (String(emergency.patientId) !== String(patient._id)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden. You can only update your own emergency location.",
      });
    }
    if (
      emergency.status === "Completed" ||
      emergency.status === "Cancelled" ||
      emergency.liveTracking?.status === "stopped"
    ) {
      return res.status(409).json({
        success: false,
        message: "Live tracking session has already stopped.",
      });
    }
    if (
      emergency.liveTracking?.expiresAt &&
      new Date(emergency.liveTracking.expiresAt) < new Date()
    ) {
      emergency.liveTracking.status = "stopped";
      await emergency.save();
      return res.status(410).json({
        success: false,
        message: "Live tracking session has expired.",
      });
    }

    const now = new Date();
    const mapsUrl = `https://www.google.com/maps?q=${latNum},${lngNum}`;
    const accuracyNum =
      accuracy !== null && accuracy !== undefined && Number.isFinite(Number(accuracy)) && Number(accuracy) >= 0
        ? Number(accuracy)
        : undefined;

    emergency.location.lat = latNum;
    emergency.location.lng = lngNum;
    emergency.location.mapsUrl = mapsUrl;
    emergency.location.isGps = true;
    emergency.location.capturedAt = now;
    if (accuracyNum !== undefined) emergency.location.accuracy = accuracyNum;

    if (!emergency.liveTracking) {
      emergency.liveTracking = { status: "active", updateCount: 0, history: [] };
    }
    emergency.liveTracking.status = "active";
    if (!emergency.liveTracking.startedAt) emergency.liveTracking.startedAt = now;
    emergency.liveTracking.lastUpdatedAt = now;
    emergency.liveTracking.updateCount = (emergency.liveTracking.updateCount || 0) + 1;
    emergency.liveTracking.history.push({
      lat: latNum,
      lng: lngNum,
      ...(accuracyNum !== undefined ? { accuracy: accuracyNum } : {}),
      recordedAt: now,
    });
    if (emergency.liveTracking.history.length > LIVE_HISTORY_MAX_POINTS) {
      emergency.liveTracking.history = emergency.liveTracking.history.slice(
        -LIVE_HISTORY_MAX_POINTS
      );
    }

    await emergency.save();

    return res.status(200).json({
      success: true,
      data: {
        requestCode: emergency.requestCode,
        location: emergency.location,
        liveTracking: {
          status: emergency.liveTracking.status,
          lastUpdatedAt: emergency.liveTracking.lastUpdatedAt,
          expiresAt: emergency.liveTracking.expiresAt,
          updateCount: emergency.liveTracking.updateCount,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/emergencies/:id/stop-tracking
 * Owning patient or authorized admin stops the active live tracking session.
 */
export const stopLiveTracking = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request ID.",
      });
    }
    const emergency = await EmergencyRequest.findById(req.params.id);
    if (!emergency) {
      return res.status(404).json({
        success: false,
        message: "Emergency request not found.",
      });
    }

    let authorized = false;
    if (req.user.role === "super_admin") {
      authorized = true;
    } else if (req.user.role === "patient") {
      const patient = await Patient.findOne({ userId: req.user.userId })
        .select("_id")
        .lean();
      if (patient && String(emergency.patientId) === String(patient._id)) {
        authorized = true;
      }
    } else if (req.user.role === "department_admin") {
      const sameDept =
        Boolean(emergency.departmentId) &&
        String(emergency.departmentId) === String(req.user.departmentId);
      const sameHospitalUnscoped =
        !emergency.departmentId &&
        Boolean(emergency.hospitalId) &&
        String(emergency.hospitalId) === String(req.user.hospitalId);
      if (sameDept || sameHospitalUnscoped) {
        authorized = true;
      }
    }

    if (!authorized) {
      return res.status(403).json({
        success: false,
        message: "Forbidden. You are not authorized to stop this tracking session.",
      });
    }

    const now = new Date();
    if (!emergency.liveTracking) {
      emergency.liveTracking = { status: "stopped", stoppedAt: now, history: [] };
    } else {
      emergency.liveTracking.status = "stopped";
      emergency.liveTracking.stoppedAt = now;
    }
    await emergency.save();

    return res.status(200).json({
      success: true,
      message: "Live location tracking stopped.",
      data: {
        requestCode: emergency.requestCode,
        liveTracking: {
          status: emergency.liveTracking.status,
          stoppedAt: emergency.liveTracking.stoppedAt,
          lastUpdatedAt: emergency.liveTracking.lastUpdatedAt,
          updateCount: emergency.liveTracking.updateCount,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/emergencies/live/:code?token=...
 * Accessible by:
 * 1. Authenticated owning patient, authorized hospital/department admin, or super_admin (full responder view)
 * 2. Emergency contact possessing a valid, unexpired tracking token (privacy-minimized view: no phone/email/medical history)
 */
export const getLiveTrackingSession = async (req, res, next) => {
  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    const rawToken = String(req.query.token || "").trim();

    const emergency = await EmergencyRequest.findOne({ requestCode: code })
      .select("+liveTracking.tokenHash")
      .populate("hospitalId", "name")
      .lean();

    if (!emergency) {
      return res.status(404).json({
        success: false,
        message: "Emergency tracking session not found.",
      });
    }

    let isFullResponder = false;
    let isTokenAuthorized = false;

    if (req.user) {
      if (req.user.role === "super_admin") {
        isFullResponder = true;
      } else if (req.user.role === "patient") {
        const patient = await Patient.findOne({ userId: req.user.userId })
          .select("_id")
          .lean();
        if (patient && String(emergency.patientId) === String(patient._id)) {
          isFullResponder = true;
        }
      } else if (req.user.role === "department_admin") {
        const sameDept =
          Boolean(emergency.departmentId) &&
          String(emergency.departmentId) === String(req.user.departmentId);
        const sameHospitalUnscoped =
          !emergency.departmentId &&
          Boolean(emergency.hospitalId) &&
          String(emergency.hospitalId._id || emergency.hospitalId) ===
            String(req.user.hospitalId);
        if (sameDept || sameHospitalUnscoped) {
          isFullResponder = true;
        }
      }
    }

    const isExpired =
      Boolean(emergency.liveTracking?.expiresAt) &&
      new Date(emergency.liveTracking.expiresAt) < new Date();

    if (!isFullResponder && rawToken) {
      if (verifyTrackingToken(rawToken, emergency.liveTracking?.tokenHash)) {
        if (isExpired) {
          return res.status(410).json({
            success: false,
            message: "This emergency live tracking link has expired.",
          });
        }
        isTokenAuthorized = true;
      }
    }

    if (!isFullResponder && !isTokenAuthorized) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized or invalid tracking link.",
      });
    }

    const effectiveStatus = isExpired
      ? "stopped"
      : emergency.liveTracking?.status ||
        (emergency.location?.isGps ? "active" : "unavailable");

    const firstName =
      String(emergency.patientSnapshot?.name || "Patient")
        .trim()
        .split(/\s+/)[0] || "Patient";

    return res.status(200).json({
      success: true,
      data: {
        _id: emergency._id,
        requestCode: emergency.requestCode,
        emergencyType: emergency.emergencyType,
        status: emergency.status,
        hospitalName: emergency.hospitalId?.name || "",
        patientLabel: isFullResponder ? emergency.patientSnapshot?.name : firstName,
        ...(isFullResponder
          ? {
              patientPhone: emergency.patientSnapshot?.phone || "",
              bloodGroup: emergency.patientSnapshot?.bloodGroup || "",
              canStopTracking: true,
            }
          : { canStopTracking: false }),
        location: emergency.location,
        liveTracking: {
          status: effectiveStatus,
          startedAt: emergency.liveTracking?.startedAt || null,
          stoppedAt: emergency.liveTracking?.stoppedAt || null,
          lastUpdatedAt:
            emergency.liveTracking?.lastUpdatedAt ||
            emergency.location?.capturedAt ||
            null,
          expiresAt: emergency.liveTracking?.expiresAt || null,
          updateCount: emergency.liveTracking?.updateCount || 0,
          history: emergency.liveTracking?.history || [],
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};
