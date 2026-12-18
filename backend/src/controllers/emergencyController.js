import mongoose from "mongoose";
import Ambulance from "../models/Ambulance.js";
import DepartmentAdmin from "../models/DepartmentAdmin.js";
import EmergencyRequest from "../models/EmergencyRequest.js";
import Notification from "../models/Notification.js";
import Patient from "../models/Patient.js";
import User from "../models/User.js";
import {
  normalizeIndianPhone,
  sendEmergencySmsToContacts,
} from "../services/smsService.js";
import { logAuditEvent } from "../utils/auditLogger.js";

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
 * Authenticated Patient submits an emergency request with GPS + saved contacts.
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

    // Prevent duplicate submissions from repeated clicks within 30 seconds
    const thirtySecondsAgo = new Date(Date.now() - 30 * 1000);
    const recentDuplicate = await EmergencyRequest.findOne({
      patientId: patientDoc._id,
      createdAt: { $gte: thirtySecondsAgo },
    })
      .sort({ createdAt: -1 })
      .lean();

    if (recentDuplicate) {
      return res.status(200).json({
        success: true,
        deduplicated: true,
        message:
          "Your emergency alert was just submitted. Duplicate notifications were prevented.",
        data: recentDuplicate,
      });
    }

    const resolvedName = String(patientName || userDoc.name || "").trim();
    const resolvedPhone = String(patientPhone || userDoc.phone || "").trim();
    const resolvedBloodGroup = bloodGroup || patientDoc.bloodGroup;

    // Collect all saved emergency contacts + guardian contact (deduplicated by phone)
    const contactsToNotify = [];
    const seenPhones = new Set();

    const addContact = (name, relationship, phone) => {
      const normalized = normalizeIndianPhone(phone) || String(phone || "").trim();
      if (!normalized || seenPhones.has(normalized)) return;
      seenPhones.add(normalized);
      contactsToNotify.push({
        name: String(name || "Emergency Contact").trim(),
        relationship: String(relationship || "Contact").trim(),
        phone: normalized,
      });
    };

    for (const c of patientDoc.emergencyContacts || []) {
      addContact(c.name, c.relationship, c.phone);
    }
    if (patientDoc.guardian?.phone) {
      addContact(
        patientDoc.guardian.name || "Guardian",
        patientDoc.guardian.relationship || "Guardian",
        patientDoc.guardian.phone
      );
    }
    if (guardianPhone) {
      addContact(guardianName || "Guardian", "Guardian", guardianPhone);
    }

    if (contactsToNotify.length === 0) {
      return res.status(400).json({
        success: false,
        message:
          "Please save at least one emergency contact number before sending an emergency alert.",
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
    const mapsUrl = hasGps
      ? `https://www.google.com/maps?q=${latNum},${lngNum}`
      : undefined;

    const requestCode = `EMG-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .substring(2, 6)
      .toUpperCase()}`;

    const primaryContact = contactsToNotify[0];

    const emergency = await EmergencyRequest.create({
      requestCode,
      patientId: patientDoc._id,
      patientSnapshot: {
        name: resolvedName,
        phone: resolvedPhone,
        bloodGroup: resolvedBloodGroup,
      },
      guardianContact: {
        name: primaryContact.name,
        phone: primaryContact.phone,
      },
      hospitalId: hospitalId || undefined,
      departmentId: departmentId || undefined,
      emergencyType,
      description:
        description || "The patient needs immediate medical assistance.",
      location: {
        ...(hasGps ? { lat: latNum, lng: lngNum, mapsUrl, isGps: true } : { isGps: false }),
        ...(loc.manualAddress ? { manualAddress: String(loc.manualAddress).trim() } : {}),
      },
      status: "Emergency Requested",
    });

    // Notify relevant admins (in-app) and transition status to Admin Notified
    const adminUserIds = new Set();
    const superAdmins = await User.find({
      role: "super_admin",
      isActive: true,
    })
      .select("_id")
      .lean();
    superAdmins.forEach((sa) => adminUserIds.add(sa._id.toString()));

    if (departmentId) {
      const deptAdmin = await DepartmentAdmin.findOne({
        departmentId,
        isActive: true,
      })
        .select("userId")
        .lean();
      if (deptAdmin) adminUserIds.add(deptAdmin.userId.toString());
    }

    if (adminUserIds.size > 0) {
      await Notification.insertMany(
        Array.from(adminUserIds).map((uid) => ({
          userId: uid,
          title: `Emergency Alert: ${emergencyType}`,
          message: `Request ${requestCode} for ${resolvedName} (${resolvedPhone}).${
            mapsUrl ? ` Location: ${mapsUrl}` : ""
          }`,
          type: "emergency_alert",
          channels: ["in_app"],
          metadata: {
            requestCode,
            emergencyId: emergency._id.toString(),
            mapsUrl: mapsUrl || "",
          },
        }))
      );
      emergency.adminNotified = true;
      emergency.adminNotifiedAt = new Date();
      emergency.status = "Admin Notified";
    }

    // Send real SMS alerts to all saved emergency contacts
    const smsDeliveries = await sendEmergencySmsToContacts(contactsToNotify, {
      patientName: resolvedName,
      patientPhone: resolvedPhone,
      mapsUrl,
      manualAddress: loc.manualAddress,
      timestamp: emergency.createdAt || new Date(),
    });

    emergency.smsDeliveries = smsDeliveries;
    if (smsDeliveries.some((d) => d.status === "SENT")) {
      emergency.status = "Emergency Contacts Notified";
    }
    await emergency.save();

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
        contactsCount: contactsToNotify.length,
        smsSentCount: smsDeliveries.filter((d) => d.status === "SENT").length,
      },
    });

    return res.status(201).json({
      success: true,
      message:
        "Emergency request submitted. Please also call 112 directly if life-threatening.",
      data: emergency,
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
