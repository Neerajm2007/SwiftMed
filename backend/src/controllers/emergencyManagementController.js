import mongoose from "mongoose";
import Ambulance from "../models/Ambulance.js";
import AmbulanceAssignment from "../models/AmbulanceAssignment.js";
import Driver from "../models/Driver.js";
import EmergencyRequest from "../models/EmergencyRequest.js";
import Hospital from "../models/Hospital.js";
import Notification from "../models/Notification.js";
import { logAuditEvent } from "../utils/auditLogger.js";
import {
  dispatchEmergencySmsViaAndroidGateway,
  getAndroidSmsGatewayConfig,
} from "../services/smsService.js";
import { sendEmailViaBrevo } from "../services/emailService.js";

export const TRACKED_STATUSES = [
  "Pending",
  "Assigned",
  "Accepted",
  "Ambulance On the Way",
  "Arrived",
  "Completed",
  "Cancelled",
];

const PENDING_LIKE_STATUSES = [
  "Pending",
  "Emergency Requested",
  "Requested",
  "Admin Notified",
  "Emergency Contacts Notified",
];

const ACTIVE_EMERGENCY_STATUSES = [
  ...PENDING_LIKE_STATUSES,
  "Assigned",
  "Accepted",
  "Ambulance Assigned",
  "Ambulance On the Way",
  "On the Way",
  "Arrived",
  "Patient Picked Up",
];

const HISTORY_STATUSES = ["Completed", "Cancelled"];

const isValidId = (id) => mongoose.isValidObjectId(id);

/**
 * Notify driver using the existing supported channels (SMS Gateway, Brevo Email, or in-app Notification).
 * Never fakes delivery — reports the exact truthful outcome.
 */
const notifyDriverForAssignment = async ({ emergency, ambulance, driver }) => {
  const recipientPhone = driver?.phone || ambulance?.driverPhone || "";
  const recipientEmail = driver?.email || "";
  const attemptedAt = new Date();

  const smsConfig = getAndroidSmsGatewayConfig();
  if (recipientPhone && smsConfig.configured) {
    try {
      const smsRes = await dispatchEmergencySmsViaAndroidGateway({
        emergencyId: emergency._id,
        phones: [recipientPhone],
        requestCode: `${emergency.requestCode}-DRV-${Date.now().toString(36).slice(-4)}`,
        patientName: emergency.patientSnapshot?.name || "Patient",
        emergencyType: `${emergency.emergencyType} (DISPATCH ${ambulance.vehicleNumber})`,
        mapsUrl: emergency.location?.mapsUrl,
        manualAddress: emergency.location?.manualAddress,
        capturedAt: emergency.location?.capturedAt || emergency.createdAt,
      });

      const statusMap = {
        delivered: "sent",
        accepted: "queued",
        pending: "queued",
        sending: "queued",
        partial: "queued",
        failed: "failed",
        no_recipients: "no_recipient",
        not_configured: "not_configured",
      };

      return {
        channel: "sms_gateway",
        status: statusMap[smsRes.status] || "failed",
        recipient: recipientPhone,
        attemptedAt,
        message:
          smsRes.message ||
          `SMS gateway status: ${smsRes.status}. Delivery is only confirmed after gateway report.`,
      };
    } catch (err) {
      return {
        channel: "sms_gateway",
        status: "failed",
        recipient: recipientPhone,
        attemptedAt,
        message: `Driver SMS gateway dispatch failed: ${err.message}`,
      };
    }
  }

  // Fallback to Brevo email if driver has an email address and SMTP is configured
  if (
    recipientEmail &&
    process.env.EMAIL_USER &&
    process.env.EMAIL_PASS &&
    typeof sendEmailViaBrevo === "function"
  ) {
    try {
      const subject = `SwiftMed Dispatch Alert: ${emergency.requestCode} — ${ambulance.vehicleNumber}`;
      const locLine =
        emergency.location?.mapsUrl ||
        emergency.location?.manualAddress ||
        "Location unavailable";
      const html = `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:20px;border:1px solid #e2e8f0;border-radius:8px;">
          <h2 style="color:#b91c1c;margin:0 0 12px;">Ambulance Dispatch Assignment</h2>
          <p><strong>Request ID:</strong> ${emergency.requestCode}</p>
          <p><strong>Ambulance:</strong> ${ambulance.vehicleNumber} (${ambulance.type})</p>
          <p><strong>Patient:</strong> ${emergency.patientSnapshot?.name || "Patient"} (${emergency.patientSnapshot?.phone || "N/A"})</p>
          <p><strong>Emergency Type:</strong> ${emergency.emergencyType}</p>
          <p><strong>Description:</strong> ${emergency.description || "Immediate assistance requested"}</p>
          <p><strong>Location:</strong> ${locLine}</p>
          <p style="margin-top:16px;color:#475569;font-size:13px;">Please confirm acceptance or rejection with the Super Admin dispatch desk immediately.</p>
        </div>
      `;
      const emailRes = await sendEmailViaBrevo({
        to: recipientEmail,
        subject,
        html,
      });
      return {
        channel: "email",
        status: emailRes?.sent ? "sent" : "failed",
        recipient: recipientEmail,
        attemptedAt,
        message: emailRes?.sent
          ? `Dispatch email sent to ${recipientEmail} via Brevo SMTP.`
          : emailRes?.message || "Email notification failed.",
      };
    } catch (err) {
      return {
        channel: "email",
        status: "failed",
        recipient: recipientEmail,
        attemptedAt,
        message: `Driver email notification failed: ${err.message}`,
      };
    }
  }

  // Fallback to in-app notification only if driver is linked to a User account
  if (driver?.userId) {
    try {
      await Notification.create({
        userId: driver.userId,
        title: `Dispatch Assignment: ${emergency.requestCode}`,
        message: `Ambulance ${ambulance.vehicleNumber} assigned to ${emergency.patientSnapshot?.name || "Patient"} (${emergency.emergencyType}).`,
        type: "emergency",
        link: "/super-admin/emergency-management",
      });
      return {
        channel: "in_app",
        status: "sent",
        recipient: String(driver.userId),
        attemptedAt,
        message: "In-app notification recorded for linked driver user account.",
      };
    } catch (err) {
      return {
        channel: "in_app",
        status: "failed",
        recipient: String(driver.userId),
        attemptedAt,
        message: `In-app notification failed: ${err.message}`,
      };
    }
  }

  if (!recipientPhone && !recipientEmail) {
    return {
      channel: "none",
      status: "no_recipient",
      recipient: "",
      attemptedAt,
      message: "No driver phone number or email address is registered.",
    };
  }

  return {
    channel: "sms_gateway",
    status: "not_configured",
    recipient: recipientPhone || recipientEmail,
    attemptedAt,
    message:
      "Driver notification was NOT delivered: ANDROID_SMS_GATEWAY_URL/TOKEN is not configured and no driver email/SMTP is available. Contact driver manually.",
  };
};

// ===================== SUMMARY =====================

export const getEmergencyManagementSummary = async (_req, res, next) => {
  try {
    const [
      totalRequests,
      pendingRequests,
      activeAssignments,
      completedRequests,
      cancelledRequests,
      totalAmbulances,
      availableAmbulances,
      assignedAmbulances,
      totalDrivers,
      availableDrivers,
    ] = await Promise.all([
      EmergencyRequest.countDocuments(),
      EmergencyRequest.countDocuments({ status: { $in: PENDING_LIKE_STATUSES } }),
      AmbulanceAssignment.countDocuments({ isActive: true }),
      EmergencyRequest.countDocuments({ status: "Completed" }),
      EmergencyRequest.countDocuments({ status: "Cancelled" }),
      Ambulance.countDocuments({ isActive: { $ne: false } }),
      Ambulance.countDocuments({
        isActive: { $ne: false },
        availabilityStatus: "Available",
      }),
      Ambulance.countDocuments({
        isActive: { $ne: false },
        availabilityStatus: { $in: ["Assigned", "On the Way", "Dispatched", "Busy"] },
      }),
      Driver.countDocuments({ isActive: true }),
      Driver.countDocuments({ isActive: true, availabilityStatus: "Available" }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        totalRequests,
        pendingRequests,
        activeAssignments,
        completedRequests,
        cancelledRequests,
        totalAmbulances,
        availableAmbulances,
        assignedAmbulances,
        totalDrivers,
        availableDrivers,
        smsGatewayConfigured: getAndroidSmsGatewayConfig().configured,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// ===================== AMBULANCES =====================

export const listAmbulances = async (req, res, next) => {
  try {
    const { status, search, includeInactive } = req.query;
    const filter = {};
    if (includeInactive !== "true") {
      filter.isActive = { $ne: false };
    }
    if (status && status !== "all") {
      filter.availabilityStatus = status;
    }
    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim(), "i");
      filter.$or = [
        { vehicleNumber: rx },
        { ambulanceId: rx },
        { driverName: rx },
        { driverPhone: rx },
      ];
    }

    const ambulances = await Ambulance.find(filter)
      .populate("hospitalId", "name address")
      .populate("driverId", "driverCode name phone availabilityStatus isActive")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: ambulances });
  } catch (error) {
    return next(error);
  }
};

export const createAmbulanceRecord = async (req, res, next) => {
  try {
    const {
      ambulanceId,
      hospitalId,
      vehicleNumber,
      type = "Basic",
      driverId,
      driverName,
      driverPhone,
      availabilityStatus = "Available",
      currentLocation,
      notes,
    } = req.body || {};

    if (!vehicleNumber || !String(vehicleNumber).trim()) {
      return res.status(400).json({
        success: false,
        message: "Vehicle registration number is required.",
      });
    }

    let resolvedHospitalId = hospitalId;
    if (!resolvedHospitalId) {
      const firstHospital = await Hospital.findOne({ isActive: true })
        .select("_id")
        .lean();
      if (!firstHospital) {
        return res.status(400).json({
          success: false,
          message: "Please specify a valid hospitalId.",
        });
      }
      resolvedHospitalId = firstHospital._id;
    } else if (!isValidId(resolvedHospitalId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospitalId.",
      });
    }

    let resolvedDriver = null;
    if (driverId && isValidId(driverId)) {
      resolvedDriver = await Driver.findById(driverId).lean();
    }

    const finalDriverName = String(driverName || resolvedDriver?.name || "").trim();
    const finalDriverPhone = String(driverPhone || resolvedDriver?.phone || "").trim();
    if (!finalDriverName || !finalDriverPhone) {
      return res.status(400).json({
        success: false,
        message: "Driver name and contact number are required.",
      });
    }

    const ambulance = await Ambulance.create({
      ...(ambulanceId ? { ambulanceId: String(ambulanceId).trim().toUpperCase() } : {}),
      hospitalId: resolvedHospitalId,
      vehicleNumber: String(vehicleNumber).trim().toUpperCase(),
      type,
      driverId: resolvedDriver?._id || null,
      driverName: finalDriverName,
      driverPhone: finalDriverPhone,
      availabilityStatus,
      isActive: availabilityStatus !== "Inactive",
      ...(currentLocation ? { currentLocation: { ...currentLocation, updatedAt: new Date() } } : {}),
      ...(notes ? { notes: String(notes).trim() } : {}),
    });

    if (resolvedDriver) {
      await Driver.findByIdAndUpdate(resolvedDriver._id, {
        assignedAmbulanceId: ambulance._id,
      });
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "AMBULANCE_CREATED",
      resourceType: "Ambulance",
      resourceId: ambulance._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        ambulanceId: ambulance.ambulanceId,
        vehicleNumber: ambulance.vehicleNumber,
        type: ambulance.type,
      },
    });

    const populated = await Ambulance.findById(ambulance._id)
      .populate("hospitalId", "name")
      .populate("driverId", "driverCode name phone availabilityStatus isActive")
      .lean();

    return res.status(201).json({
      success: true,
      message: "Ambulance registered successfully.",
      data: populated,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An ambulance with this vehicle number or ID already exists.",
      });
    }
    return next(error);
  }
};

export const updateAmbulanceRecord = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid ambulance ID." });
    }

    const ambulance = await Ambulance.findById(req.params.id);
    if (!ambulance) {
      return res.status(404).json({ success: false, message: "Ambulance not found." });
    }

    const {
      vehicleNumber,
      type,
      driverId,
      driverName,
      driverPhone,
      availabilityStatus,
      currentLocation,
      hospitalId,
      isActive,
      notes,
    } = req.body || {};

    if (vehicleNumber !== undefined) {
      ambulance.vehicleNumber = String(vehicleNumber).trim().toUpperCase();
    }
    if (type !== undefined) ambulance.type = type;
    if (hospitalId !== undefined && isValidId(hospitalId)) {
      ambulance.hospitalId = hospitalId;
    }
    if (driverId !== undefined) {
      if (driverId === null || driverId === "") {
        ambulance.driverId = null;
      } else if (isValidId(driverId)) {
        const drv = await Driver.findById(driverId);
        if (drv) {
          ambulance.driverId = drv._id;
          if (driverName === undefined) ambulance.driverName = drv.name;
          if (driverPhone === undefined) ambulance.driverPhone = drv.phone;
          drv.assignedAmbulanceId = ambulance._id;
          await drv.save();
        }
      }
    }
    if (driverName !== undefined) ambulance.driverName = String(driverName).trim();
    if (driverPhone !== undefined) ambulance.driverPhone = String(driverPhone).trim();
    if (availabilityStatus !== undefined) {
      ambulance.availabilityStatus = availabilityStatus;
      if (availabilityStatus === "Inactive") ambulance.isActive = false;
      else if (isActive === undefined) ambulance.isActive = true;
    }
    if (isActive !== undefined) {
      ambulance.isActive = Boolean(isActive);
      if (!ambulance.isActive && ambulance.availabilityStatus !== "Inactive") {
        ambulance.availabilityStatus = "Inactive";
      } else if (ambulance.isActive && ambulance.availabilityStatus === "Inactive") {
        ambulance.availabilityStatus = "Available";
      }
    }
    if (currentLocation !== undefined) {
      ambulance.currentLocation = {
        ...ambulance.currentLocation,
        ...currentLocation,
        updatedAt: new Date(),
      };
    }
    if (notes !== undefined) ambulance.notes = String(notes).trim();

    await ambulance.save();

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "AMBULANCE_UPDATED",
      resourceType: "Ambulance",
      resourceId: ambulance._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        vehicleNumber: ambulance.vehicleNumber,
        availabilityStatus: ambulance.availabilityStatus,
        isActive: ambulance.isActive,
      },
    });

    const populated = await Ambulance.findById(ambulance._id)
      .populate("hospitalId", "name")
      .populate("driverId", "driverCode name phone availabilityStatus isActive")
      .lean();

    return res.status(200).json({
      success: true,
      message: "Ambulance updated successfully.",
      data: populated,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Another ambulance already uses this vehicle number.",
      });
    }
    return next(error);
  }
};

export const deleteOrDeactivateAmbulance = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid ambulance ID." });
    }

    const ambulance = await Ambulance.findById(req.params.id);
    if (!ambulance) {
      return res.status(404).json({ success: false, message: "Ambulance not found." });
    }

    const activeAssignment = await AmbulanceAssignment.findOne({
      ambulanceId: ambulance._id,
      isActive: true,
    }).lean();

    if (activeAssignment) {
      return res.status(409).json({
        success: false,
        message:
          "Cannot deactivate/delete an ambulance with an active emergency assignment. Reassign or complete it first.",
      });
    }

    const hardDelete = req.query.hard === "true";
    const hasHistory = await AmbulanceAssignment.exists({
      ambulanceId: ambulance._id,
    });

    if (hardDelete && !hasHistory) {
      await Driver.updateMany(
        { assignedAmbulanceId: ambulance._id },
        { $set: { assignedAmbulanceId: null } }
      );
      await Ambulance.findByIdAndDelete(ambulance._id);
      await logAuditEvent({
        actorId: req.user.userId,
        actorRole: req.user.role,
        action: "AMBULANCE_DELETED",
        resourceType: "Ambulance",
        resourceId: ambulance._id.toString(),
        outcome: "Success",
        ipAddress: req.ip,
        details: { vehicleNumber: ambulance.vehicleNumber },
      });
      return res.status(200).json({
        success: true,
        message: "Ambulance deleted successfully.",
      });
    }

    ambulance.isActive = false;
    ambulance.availabilityStatus = "Inactive";
    await ambulance.save();

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "AMBULANCE_DEACTIVATED",
      resourceType: "Ambulance",
      resourceId: ambulance._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: { vehicleNumber: ambulance.vehicleNumber },
    });

    return res.status(200).json({
      success: true,
      message: "Ambulance deactivated (preserved for assignment history).",
      data: ambulance,
    });
  } catch (error) {
    return next(error);
  }
};

// ===================== DRIVERS =====================

export const listDrivers = async (req, res, next) => {
  try {
    const { status, search, includeInactive } = req.query;
    const filter = {};
    if (includeInactive !== "true") {
      filter.isActive = true;
    }
    if (status && status !== "all") {
      filter.availabilityStatus = status;
    }
    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim(), "i");
      filter.$or = [{ name: rx }, { phone: rx }, { driverCode: rx }, { email: rx }];
    }

    const drivers = await Driver.find(filter)
      .populate("assignedAmbulanceId", "ambulanceId vehicleNumber type availabilityStatus")
      .populate("hospitalId", "name")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: drivers });
  } catch (error) {
    return next(error);
  }
};

export const createDriverRecord = async (req, res, next) => {
  try {
    const {
      name,
      phone,
      email,
      licenseNumber,
      hospitalId,
      assignedAmbulanceId,
      availabilityStatus = "Available",
      notes,
    } = req.body || {};

    if (!name || !String(name).trim() || !phone || !String(phone).trim()) {
      return res.status(400).json({
        success: false,
        message: "Driver name and contact number are required.",
      });
    }

    const driver = await Driver.create({
      name: String(name).trim(),
      phone: String(phone).trim(),
      ...(email && String(email).trim() ? { email: String(email).trim().toLowerCase() } : {}),
      ...(licenseNumber ? { licenseNumber: String(licenseNumber).trim().toUpperCase() } : {}),
      ...(hospitalId && isValidId(hospitalId) ? { hospitalId } : {}),
      ...(assignedAmbulanceId && isValidId(assignedAmbulanceId)
        ? { assignedAmbulanceId }
        : {}),
      availabilityStatus,
      isActive: availabilityStatus !== "Inactive",
      ...(notes ? { notes: String(notes).trim() } : {}),
    });

    if (driver.assignedAmbulanceId) {
      await Ambulance.findByIdAndUpdate(driver.assignedAmbulanceId, {
        driverId: driver._id,
        driverName: driver.name,
        driverPhone: driver.phone,
      });
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "DRIVER_CREATED",
      resourceType: "Driver",
      resourceId: driver._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: { driverCode: driver.driverCode, name: driver.name },
    });

    const populated = await Driver.findById(driver._id)
      .populate("assignedAmbulanceId", "ambulanceId vehicleNumber type availabilityStatus")
      .populate("hospitalId", "name")
      .lean();

    return res.status(201).json({
      success: true,
      message: "Driver registered successfully.",
      data: populated,
    });
  } catch (error) {
    return next(error);
  }
};

export const updateDriverRecord = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid driver ID." });
    }
    const driver = await Driver.findById(req.params.id);
    if (!driver) {
      return res.status(404).json({ success: false, message: "Driver not found." });
    }

    const { name, phone, email, licenseNumber, hospitalId, availabilityStatus, notes } =
      req.body || {};

    if (name !== undefined) driver.name = String(name).trim();
    if (phone !== undefined) driver.phone = String(phone).trim();
    if (email !== undefined) {
      driver.email = String(email).trim() ? String(email).trim().toLowerCase() : undefined;
    }
    if (licenseNumber !== undefined) {
      driver.licenseNumber = String(licenseNumber).trim().toUpperCase();
    }
    if (hospitalId !== undefined) {
      driver.hospitalId = isValidId(hospitalId) ? hospitalId : null;
    }
    if (availabilityStatus !== undefined) {
      driver.availabilityStatus = availabilityStatus;
      driver.isActive = availabilityStatus !== "Inactive";
    }
    if (notes !== undefined) driver.notes = String(notes).trim();

    await driver.save();

    if (driver.assignedAmbulanceId) {
      await Ambulance.findByIdAndUpdate(driver.assignedAmbulanceId, {
        driverName: driver.name,
        driverPhone: driver.phone,
      });
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "DRIVER_UPDATED",
      resourceType: "Driver",
      resourceId: driver._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: { driverCode: driver.driverCode, availabilityStatus: driver.availabilityStatus },
    });

    const populated = await Driver.findById(driver._id)
      .populate("assignedAmbulanceId", "ambulanceId vehicleNumber type availabilityStatus")
      .populate("hospitalId", "name")
      .lean();

    return res.status(200).json({
      success: true,
      message: "Driver updated successfully.",
      data: populated,
    });
  } catch (error) {
    return next(error);
  }
};

export const toggleDriverStatus = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid driver ID." });
    }
    const { isActive } = req.body || {};
    const driver = await Driver.findById(req.params.id);
    if (!driver) {
      return res.status(404).json({ success: false, message: "Driver not found." });
    }

    driver.isActive = Boolean(isActive);
    driver.availabilityStatus = driver.isActive ? "Available" : "Inactive";
    await driver.save();

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: driver.isActive ? "DRIVER_ACTIVATED" : "DRIVER_DEACTIVATED",
      resourceType: "Driver",
      resourceId: driver._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: `Driver ${driver.isActive ? "activated" : "deactivated"}.`,
      data: driver,
    });
  } catch (error) {
    return next(error);
  }
};

export const assignDriverToAmbulance = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid driver ID." });
    }
    const { ambulanceId } = req.body || {};
    const driver = await Driver.findById(req.params.id);
    if (!driver) {
      return res.status(404).json({ success: false, message: "Driver not found." });
    }

    if (!ambulanceId) {
      if (driver.assignedAmbulanceId) {
        await Ambulance.findByIdAndUpdate(driver.assignedAmbulanceId, {
          driverId: null,
        });
      }
      driver.assignedAmbulanceId = null;
      await driver.save();
      return res.status(200).json({
        success: true,
        message: "Driver unassigned from ambulance.",
        data: driver,
      });
    }

    if (!isValidId(ambulanceId)) {
      return res.status(400).json({ success: false, message: "Invalid ambulance ID." });
    }

    const ambulance = await Ambulance.findById(ambulanceId);
    if (!ambulance) {
      return res.status(404).json({ success: false, message: "Ambulance not found." });
    }

    // Clear previous driver link on that ambulance
    if (ambulance.driverId && String(ambulance.driverId) !== String(driver._id)) {
      await Driver.findByIdAndUpdate(ambulance.driverId, {
        assignedAmbulanceId: null,
      });
    }
    // Clear previous ambulance link on this driver
    if (
      driver.assignedAmbulanceId &&
      String(driver.assignedAmbulanceId) !== String(ambulance._id)
    ) {
      await Ambulance.findByIdAndUpdate(driver.assignedAmbulanceId, {
        driverId: null,
      });
    }

    driver.assignedAmbulanceId = ambulance._id;
    ambulance.driverId = driver._id;
    ambulance.driverName = driver.name;
    ambulance.driverPhone = driver.phone;

    await Promise.all([driver.save(), ambulance.save()]);

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "DRIVER_ASSIGNED_TO_AMBULANCE",
      resourceType: "Driver",
      resourceId: driver._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        ambulanceId: ambulance.ambulanceId,
        vehicleNumber: ambulance.vehicleNumber,
      },
    });

    const populated = await Driver.findById(driver._id)
      .populate("assignedAmbulanceId", "ambulanceId vehicleNumber type availabilityStatus")
      .populate("hospitalId", "name")
      .lean();

    return res.status(200).json({
      success: true,
      message: `Driver assigned to ${ambulance.vehicleNumber}.`,
      data: populated,
    });
  } catch (error) {
    return next(error);
  }
};

// ===================== EMERGENCIES =====================

export const listSuperAdminEmergencies = async (req, res, next) => {
  try {
    const { status, scope, search } = req.query;
    const filter = {};

    if (scope === "history") {
      filter.status = { $in: HISTORY_STATUSES };
    } else if (scope === "active") {
      filter.status = { $in: ACTIVE_EMERGENCY_STATUSES };
    }

    if (status && status !== "all") {
      if (status === "Pending") {
        filter.status = { $in: PENDING_LIKE_STATUSES };
      } else {
        filter.status = status;
      }
    }

    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim(), "i");
      filter.$or = [
        { requestCode: rx },
        { "patientSnapshot.name": rx },
        { "patientSnapshot.phone": rx },
        { emergencyType: rx },
        { description: rx },
        { "location.manualAddress": rx },
      ];
    }

    const emergencies = await EmergencyRequest.find(filter)
      .populate("hospitalId", "name address contact")
      .populate("ambulanceId", "ambulanceId vehicleNumber type driverName driverPhone availabilityStatus")
      .populate("driverId", "driverCode name phone availabilityStatus")
      .populate("activeAssignmentId")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: emergencies });
  } catch (error) {
    return next(error);
  }
};

export const getSuperAdminEmergencyDetail = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid emergency ID." });
    }

    const emergency = await EmergencyRequest.findById(req.params.id)
      .populate("hospitalId", "name address contact")
      .populate("ambulanceId", "ambulanceId vehicleNumber type driverName driverPhone availabilityStatus")
      .populate("driverId", "driverCode name phone email availabilityStatus")
      .lean();

    if (!emergency) {
      return res.status(404).json({ success: false, message: "Emergency request not found." });
    }

    const assignments = await AmbulanceAssignment.find({
      emergencyRequestId: emergency._id,
    })
      .populate("ambulanceId", "ambulanceId vehicleNumber type driverName driverPhone")
      .populate("driverId", "driverCode name phone")
      .populate("assignedBy", "name email")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: { emergency, assignments },
    });
  } catch (error) {
    return next(error);
  }
};

export const updateSuperAdminEmergencyStatus = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid emergency ID." });
    }
    const { status } = req.body || {};
    if (!TRACKED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${TRACKED_STATUSES.join(", ")}`,
      });
    }

    const emergency = await EmergencyRequest.findById(req.params.id);
    if (!emergency) {
      return res.status(404).json({ success: false, message: "Emergency request not found." });
    }

    const previousStatus = emergency.status;
    emergency.status = status;

    if (HISTORY_STATUSES.includes(status)) {
      // Release any active assignment, ambulance, and driver
      const activeAssignments = await AmbulanceAssignment.find({
        emergencyRequestId: emergency._id,
        isActive: true,
      });

      for (const asg of activeAssignments) {
        asg.isActive = false;
        asg.status = status;
        await asg.save();
        await Ambulance.findByIdAndUpdate(asg.ambulanceId, {
          availabilityStatus: "Available",
        });
        if (asg.driverId) {
          await Driver.findByIdAndUpdate(asg.driverId, {
            availabilityStatus: "Available",
          });
        }
      }
      if (emergency.ambulanceId) {
        await Ambulance.findByIdAndUpdate(emergency.ambulanceId, {
          availabilityStatus: "Available",
        });
      }
      emergency.activeAssignmentId = null;
      if (emergency.liveTracking?.status === "active") {
        emergency.liveTracking.status = "stopped";
        emergency.liveTracking.stoppedAt = new Date();
      }
    } else if (status === "Ambulance On the Way" || status === "Arrived") {
      if (emergency.ambulanceId) {
        await Ambulance.findByIdAndUpdate(emergency.ambulanceId, {
          availabilityStatus: status === "Arrived" ? "Busy" : "On the Way",
        });
      }
      if (emergency.activeAssignmentId) {
        await AmbulanceAssignment.findByIdAndUpdate(emergency.activeAssignmentId, {
          status,
        });
      }
    } else if (status === "Accepted") {
      if (emergency.activeAssignmentId) {
        await AmbulanceAssignment.findByIdAndUpdate(emergency.activeAssignmentId, {
          status: "Accepted",
          driverResponse: "Accepted",
          driverResponseAt: new Date(),
        });
      }
    }

    await emergency.save();

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "EMERGENCY_STATUS_UPDATED",
      resourceType: "EmergencyRequest",
      resourceId: emergency._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: { requestCode: emergency.requestCode, from: previousStatus, to: status },
    });

    const populated = await EmergencyRequest.findById(emergency._id)
      .populate("ambulanceId", "ambulanceId vehicleNumber type driverName driverPhone availabilityStatus")
      .populate("driverId", "driverCode name phone availabilityStatus")
      .lean();

    return res.status(200).json({
      success: true,
      message: `Emergency status updated to ${status}.`,
      data: populated,
    });
  } catch (error) {
    return next(error);
  }
};

// ===================== ASSIGNMENTS =====================

export const listAssignments = async (req, res, next) => {
  try {
    const { activeOnly } = req.query;
    const filter = {};
    if (activeOnly === "true") filter.isActive = true;

    const assignments = await AmbulanceAssignment.find(filter)
      .populate({
        path: "emergencyRequestId",
        select:
          "requestCode patientSnapshot emergencyType description location status createdAt",
      })
      .populate("ambulanceId", "ambulanceId vehicleNumber type driverName driverPhone availabilityStatus")
      .populate("driverId", "driverCode name phone email availabilityStatus")
      .populate("assignedBy", "name email")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: assignments });
  } catch (error) {
    return next(error);
  }
};

export const createAssignment = async (req, res, next) => {
  try {
    const { emergencyRequestId, ambulanceId, driverId, notes } = req.body || {};

    if (!isValidId(emergencyRequestId) || !isValidId(ambulanceId)) {
      return res.status(400).json({
        success: false,
        message: "Valid emergencyRequestId and ambulanceId are required.",
      });
    }

    const [emergency, ambulance] = await Promise.all([
      EmergencyRequest.findById(emergencyRequestId),
      Ambulance.findById(ambulanceId),
    ]);

    if (!emergency) {
      return res.status(404).json({ success: false, message: "Emergency request not found." });
    }
    if (HISTORY_STATUSES.includes(emergency.status)) {
      return res.status(409).json({
        success: false,
        message: `Cannot assign an ambulance to a ${emergency.status} emergency request.`,
      });
    }
    if (!ambulance || !ambulance.isActive) {
      return res.status(404).json({
        success: false,
        message: "Selected ambulance is not found or inactive.",
      });
    }

    // Prevent one ambulance from having multiple active emergency requests
    const existingActiveForAmbulance = await AmbulanceAssignment.findOne({
      ambulanceId: ambulance._id,
      isActive: true,
    }).lean();

    if (
      existingActiveForAmbulance &&
      String(existingActiveForAmbulance.emergencyRequestId) !== String(emergency._id)
    ) {
      return res.status(409).json({
        success: false,
        message: `Ambulance ${ambulance.vehicleNumber} is already assigned to another active emergency request.`,
      });
    }

    if (
      ambulance.availabilityStatus !== "Available" &&
      String(emergency.ambulanceId || "") !== String(ambulance._id)
    ) {
      return res.status(409).json({
        success: false,
        message: `Ambulance ${ambulance.vehicleNumber} is currently ${ambulance.availabilityStatus}. Select an Available ambulance.`,
      });
    }

    // If emergency already had a different active assignment, close it as Reassigned
    if (emergency.activeAssignmentId) {
      const prev = await AmbulanceAssignment.findById(emergency.activeAssignmentId);
      if (prev && prev.isActive) {
        prev.isActive = false;
        prev.status = "Reassigned";
        await prev.save();
        if (String(prev.ambulanceId) !== String(ambulance._id)) {
          await Ambulance.findByIdAndUpdate(prev.ambulanceId, {
            availabilityStatus: "Available",
          });
        }
        if (prev.driverId) {
          await Driver.findByIdAndUpdate(prev.driverId, {
            availabilityStatus: "Available",
          });
        }
      }
    }

    let driver = null;
    if (driverId && isValidId(driverId)) {
      driver = await Driver.findById(driverId);
    } else if (ambulance.driverId) {
      driver = await Driver.findById(ambulance.driverId);
    }

    const driverNotification = await notifyDriverForAssignment({
      emergency,
      ambulance,
      driver,
    });

    const assignment = await AmbulanceAssignment.create({
      emergencyRequestId: emergency._id,
      ambulanceId: ambulance._id,
      driverId: driver?._id || null,
      assignedBy: req.user.userId,
      status: "Assigned",
      driverResponse: "Pending",
      driverNotification,
      isActive: true,
      ...(notes ? { notes: String(notes).trim() } : {}),
    });

    ambulance.availabilityStatus = "Assigned";
    await ambulance.save();

    if (driver) {
      driver.availabilityStatus = "Assigned";
      await driver.save();
    }

    emergency.ambulanceId = ambulance._id;
    emergency.driverId = driver?._id || null;
    emergency.activeAssignmentId = assignment._id;
    emergency.status = "Assigned";
    await emergency.save();

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "AMBULANCE_ASSIGNED",
      resourceType: "AmbulanceAssignment",
      resourceId: assignment._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        requestCode: emergency.requestCode,
        ambulanceId: ambulance.ambulanceId,
        vehicleNumber: ambulance.vehicleNumber,
        notificationStatus: driverNotification.status,
      },
    });

    const populated = await AmbulanceAssignment.findById(assignment._id)
      .populate("emergencyRequestId", "requestCode patientSnapshot emergencyType status location")
      .populate("ambulanceId", "ambulanceId vehicleNumber type driverName driverPhone availabilityStatus")
      .populate("driverId", "driverCode name phone availabilityStatus")
      .lean();

    return res.status(201).json({
      success: true,
      message: `Ambulance ${ambulance.vehicleNumber} assigned. Driver notification: ${driverNotification.status}.`,
      data: populated,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This ambulance is already assigned to another active emergency request.",
      });
    }
    return next(error);
  }
};

export const recordDriverResponse = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid assignment ID." });
    }
    const { response, rejectionReason } = req.body || {};
    if (!["Accepted", "Rejected"].includes(response)) {
      return res.status(400).json({
        success: false,
        message: 'Response must be "Accepted" or "Rejected".',
      });
    }

    const assignment = await AmbulanceAssignment.findById(req.params.id);
    if (!assignment) {
      return res.status(404).json({ success: false, message: "Assignment not found." });
    }
    if (!assignment.isActive) {
      return res.status(409).json({
        success: false,
        message: "This assignment is no longer active.",
      });
    }

    const [emergency, ambulance] = await Promise.all([
      EmergencyRequest.findById(assignment.emergencyRequestId),
      Ambulance.findById(assignment.ambulanceId),
    ]);

    assignment.driverResponse = response;
    assignment.driverResponseAt = new Date();

    if (response === "Accepted") {
      assignment.status = "Accepted";
      await assignment.save();
      if (emergency) {
        emergency.status = "Accepted";
        await emergency.save();
      }
      if (ambulance) {
        ambulance.availabilityStatus = "On the Way";
        await ambulance.save();
      }
      if (assignment.driverId) {
        await Driver.findByIdAndUpdate(assignment.driverId, {
          availabilityStatus: "On Duty",
        });
      }
    } else {
      // Driver rejected -> release ambulance & driver, revert emergency to Pending for reassignment
      assignment.status = "Rejected";
      assignment.isActive = false;
      assignment.rejectionReason = String(rejectionReason || "Driver unavailable").trim();
      await assignment.save();

      if (ambulance) {
        ambulance.availabilityStatus = "Available";
        await ambulance.save();
      }
      if (assignment.driverId) {
        await Driver.findByIdAndUpdate(assignment.driverId, {
          availabilityStatus: "Available",
        });
      }
      if (emergency) {
        emergency.status = "Pending";
        emergency.ambulanceId = undefined;
        emergency.driverId = null;
        emergency.activeAssignmentId = null;
        await emergency.save();
      }
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action:
        response === "Accepted"
          ? "ASSIGNMENT_DRIVER_ACCEPTED"
          : "ASSIGNMENT_DRIVER_REJECTED",
      resourceType: "AmbulanceAssignment",
      resourceId: assignment._id.toString(),
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        requestCode: emergency?.requestCode,
        response,
        ...(rejectionReason ? { rejectionReason } : {}),
      },
    });

    const populated = await AmbulanceAssignment.findById(assignment._id)
      .populate("emergencyRequestId", "requestCode status")
      .populate("ambulanceId", "ambulanceId vehicleNumber availabilityStatus")
      .populate("driverId", "driverCode name availabilityStatus")
      .lean();

    return res.status(200).json({
      success: true,
      message:
        response === "Accepted"
          ? "Driver accepted assignment. Emergency updated to Accepted."
          : "Driver rejected assignment. Ambulance released and emergency returned to Pending.",
      data: populated,
    });
  } catch (error) {
    return next(error);
  }
};

export const reassignAssignment = async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid assignment ID." });
    }
    const { ambulanceId, driverId, notes } = req.body || {};
    const current = await AmbulanceAssignment.findById(req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Assignment not found." });
    }

    req.body = {
      emergencyRequestId: current.emergencyRequestId.toString(),
      ambulanceId,
      driverId,
      notes: notes || "Reassigned by Super Admin",
    };
    return createAssignment(req, res, next);
  } catch (error) {
    return next(error);
  }
};
