import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import Appointment from "../models/Appointment.js";
import Consultation from "../models/Consultation.js";
import Doctor from "../models/Doctor.js";
import MedicalRecord from "../models/MedicalRecord.js";
import Patient from "../models/Patient.js";
import Prescription from "../models/Prescription.js";
import User from "../models/User.js";
import { normalizeIndianPhone } from "../utils/phone.js";
import { logAuditEvent } from "../utils/auditLogger.js";

const PRIVATE_RECORDS_DIR = path.resolve(
  process.cwd(),
  "private_uploads",
  "medical_records"
);

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * GET /api/v1/prescriptions/my
 */
export const getMyPrescriptions = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const prescriptions = await Prescription.find({ patientId: patient._id })
      .populate({
        path: "doctorId",
        select: "specialization qualifications registrationNumber userId hospitalId departmentId",
        populate: [
          { path: "userId", select: "name email phone" },
          { path: "hospitalId", select: "name address contact" },
          { path: "departmentId", select: "name code" },
        ],
      })
      .populate({
        path: "patientId",
        select: "dob gender bloodGroup address userId",
        populate: { path: "userId", select: "name email phone" },
      })
      .populate(
        "consultationId",
        "vitals chiefComplaints symptoms observations diagnosis consultedAt"
      )
      .populate("appointmentId", "bookingCode appointmentDate timeSlot hospitalId")
      .sort({ issuedAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: prescriptions });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/v1/medical-records
 * Stores patient medical record in private server storage (never public static URLs).
 */
export const uploadMedicalRecord = async (req, res, next) => {
  try {
    const { title, recordType, originalName, mimeType, fileBase64, appointmentId } =
      req.body;

    if (!title || !recordType || !originalName || !mimeType || !fileBase64) {
      return res.status(400).json({
        success: false,
        message:
          "title, recordType, originalName, mimeType, and fileBase64 are required.",
      });
    }

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({
        success: false,
        message: "Unsupported file type. Allowed: PDF, PNG, JPEG, WEBP.",
      });
    }

    const base64Data = String(fileBase64).replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");
    if (!buffer.length || buffer.length > MAX_FILE_BYTES) {
      return res.status(400).json({
        success: false,
        message: "File must be between 1 byte and 5 MB.",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    await fs.mkdir(PRIVATE_RECORDS_DIR, { recursive: true });
    const storageKey = `${crypto.randomUUID()}-${path
      .basename(originalName)
      .replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const fullPath = path.join(PRIVATE_RECORDS_DIR, storageKey);
    await fs.writeFile(fullPath, buffer);

    const record = await MedicalRecord.create({
      patientId: patient._id,
      appointmentId: appointmentId || undefined,
      title: String(title).trim(),
      recordType: String(recordType).trim(),
      storageKey,
      originalName: path.basename(originalName),
      mimeType,
      fileSize: buffer.length,
      uploadedBy: req.user.userId,
    });

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "MEDICAL_RECORD_UPLOADED",
      resourceType: "MedicalRecord",
      resourceId: record._id,
      outcome: "Success",
      ipAddress: req.ip,
      details: { recordType, fileSize: buffer.length },
    });

    return res.status(201).json({
      success: true,
      message: "Medical record uploaded securely.",
      data: record,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/medical-records/my
 */
export const getMyMedicalRecords = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const records = await MedicalRecord.find({ patientId: patient._id })
      .sort({ uploadedAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: records });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/medical-records/:id/download
 * Authenticated & authorized download: owning Patient, treating Doctor, or Super Admin.
 */
export const downloadMedicalRecord = async (req, res, next) => {
  try {
    const record = await MedicalRecord.findById(req.params.id).lean();
    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Medical record not found.",
      });
    }

    let authorized = false;

    if (req.user.role === "super_admin") {
      authorized = true;
    } else if (req.user.role === "patient") {
      const patient = await Patient.findOne({ userId: req.user.userId }).lean();
      if (patient && String(patient._id) === String(record.patientId)) {
        authorized = true;
      }
    } else if (req.user.role === "doctor") {
      const doctor = await Doctor.findOne({ userId: req.user.userId }).lean();
      if (doctor) {
        const hasRelationship = await Appointment.exists({
          doctorId: doctor._id,
          patientId: record.patientId,
        });
        if (hasRelationship) authorized = true;
      }
    }

    if (!authorized) {
      await logAuditEvent({
        actorId: req.user.userId,
        actorRole: req.user.role,
        action: "MEDICAL_RECORD_ACCESS_DENIED",
        resourceType: "MedicalRecord",
        resourceId: record._id,
        outcome: "Denied",
        ipAddress: req.ip,
      });

      return res.status(403).json({
        success: false,
        message: "Forbidden. You are not authorized to access this medical record.",
      });
    }

    const fullPath = path.join(
      PRIVATE_RECORDS_DIR,
      path.basename(record.storageKey)
    );
    const fileBuffer = await fs.readFile(fullPath);

    res.setHeader("Content-Type", record.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${record.originalName}"`
    );
    return res.send(fileBuffer);
  } catch (error) {
    if (error.code === "ENOENT") {
      return res.status(404).json({
        success: false,
        message: "Stored medical file not found.",
      });
    }
    return next(error);
  }
};

/**
 * GET /api/v1/patients/profile
 */
export const getPatientProfile = async (req, res, next) => {
  try {
    const [user, patient] = await Promise.all([
      User.findById(req.user.userId).lean(),
      Patient.findOne({ userId: req.user.userId }).lean(),
    ]);
    if (!user || !patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }
    return res.status(200).json({ success: true, data: { user, patient } });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/patients/profile
 */
export const updatePatientProfile = async (req, res, next) => {
  try {
    const {
      name,
      phone,
      dob,
      gender,
      bloodGroup,
      address,
      guardian,
      medicalHistory,
    } = req.body;

    if (name || phone) {
      await User.findByIdAndUpdate(
        req.user.userId,
        {
          ...(name ? { name: String(name).trim() } : {}),
          ...(phone ? { phone: String(phone).trim() } : {}),
        },
        { runValidators: true }
      );
    }

    const patient = await Patient.findOneAndUpdate(
      { userId: req.user.userId },
      {
        ...(dob !== undefined ? { dob: dob || null } : {}),
        ...(gender ? { gender } : {}),
        ...(bloodGroup ? { bloodGroup } : {}),
        ...(address ? { address } : {}),
        ...(guardian ? { guardian } : {}),
        ...(medicalHistory ? { medicalHistory } : {}),
      },
      { new: true, runValidators: true }
    );

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Patient profile updated.",
      data: patient,
    });
  } catch (error) {
    return next(error);
  }
};

const mergeGuardianIntoContacts = (patient) => {
  const list = (patient.emergencyContacts || []).map((c) => ({
    _id: c._id,
    name: c.name,
    relationship: c.relationship,
    phone: c.phone,
    isPrimary: Boolean(c.isPrimary),
    isGuardian: false,
  }));

  if (patient.guardian?.phone) {
    const gPhone = normalizeIndianPhone(patient.guardian.phone) || patient.guardian.phone;
    const alreadyPresent = list.some(
      (c) => (normalizeIndianPhone(c.phone) || c.phone) === gPhone
    );
    if (!alreadyPresent) {
      list.push({
        _id: "guardian-profile",
        name: patient.guardian.name || "Guardian",
        relationship: patient.guardian.relationship || "Guardian",
        phone: gPhone,
        isPrimary: false,
        isGuardian: true,
      });
    }
  }

  // Ensure exactly one effective primary contact and sort primary first
  const hasExplicitPrimary = list.some((c) => c.isPrimary);
  if (!hasExplicitPrimary && list.length > 0) {
    const firstGuardianIdx = list.findIndex((c) => c.isGuardian);
    const defaultIdx = list.length === 1 || firstGuardianIdx === -1 ? 0 : firstGuardianIdx;
    list[defaultIdx].isPrimary = true;
  }

  list.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  return list;
};

/**
 * GET /api/v1/patients/emergency-contacts
 */
export const getEmergencyContacts = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: mergeGuardianIntoContacts(patient),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/v1/patients/emergency-contacts
 */
export const addEmergencyContact = async (req, res, next) => {
  try {
    const { name, relationship, phone, email, isPrimary } = req.body;
    if (!name || !String(name).trim() || !relationship || !String(relationship).trim() || !phone) {
      return res.status(400).json({
        success: false,
        message: "Contact name, relationship, and Indian mobile number are required.",
      });
    }

    const cleanedEmail = email ? String(email).trim().toLowerCase() : "";
    if (cleanedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address or leave it blank.",
      });
    }

    const normalizedPhone = normalizeIndianPhone(phone);
    if (!normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit Indian mobile number (starting with 6-9).",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId });
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const duplicate = (patient.emergencyContacts || []).some(
      (c) => normalizeIndianPhone(c.phone) === normalizedPhone
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "This mobile number is already saved in your emergency contacts.",
      });
    }

    const shouldBePrimary =
      Boolean(isPrimary) || patient.emergencyContacts.length === 0;

    patient.emergencyContacts.push({
      name: String(name).trim(),
      relationship: String(relationship).trim(),
      phone: normalizedPhone,
      ...(cleanedEmail ? { email: cleanedEmail } : {}),
      isPrimary: shouldBePrimary,
    });
    await patient.save();

    return res.status(201).json({
      success: true,
      message: shouldBePrimary
        ? "Emergency contact added and set as primary."
        : "Emergency contact added.",
      data: mergeGuardianIntoContacts(patient.toObject()),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/patients/emergency-contacts/:contactId
 */
export const updateEmergencyContact = async (req, res, next) => {
  try {
    const { name, relationship, phone, email, isPrimary } = req.body;
    const patient = await Patient.findOne({ userId: req.user.userId });
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const contact = patient.emergencyContacts.id(req.params.contactId);
    if (!contact) {
      return res.status(404).json({
        success: false,
        message: "Emergency contact not found.",
      });
    }

    if (phone !== undefined) {
      const normalizedPhone = normalizeIndianPhone(phone);
      if (!normalizedPhone) {
        return res.status(400).json({
          success: false,
          message: "Please enter a valid 10-digit Indian mobile number (starting with 6-9).",
        });
      }
      const duplicate = patient.emergencyContacts.some(
        (c) =>
          String(c._id) !== String(contact._id) &&
          normalizeIndianPhone(c.phone) === normalizedPhone
      );
      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: "This mobile number is already saved in another emergency contact.",
        });
      }
      contact.phone = normalizedPhone;
    }
    if (name !== undefined) {
      const trimmedName = String(name).trim();
      if (!trimmedName) {
        return res.status(400).json({
          success: false,
          message: "Contact name cannot be empty.",
        });
      }
      contact.name = trimmedName;
    }
    if (relationship !== undefined) {
      const trimmedRel = String(relationship).trim();
      if (!trimmedRel) {
        return res.status(400).json({
          success: false,
          message: "Relationship cannot be empty.",
        });
      }
      contact.relationship = trimmedRel;
    }
    if (email !== undefined) {
      const cleanedEmail = String(email || "").trim().toLowerCase();
      if (cleanedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
        return res.status(400).json({
          success: false,
          message: "Please enter a valid email address or leave it blank.",
        });
      }
      contact.email = cleanedEmail || undefined;
    }
    if (typeof isPrimary === "boolean") {
      contact.isPrimary = isPrimary;
    }

    await patient.save();
    return res.status(200).json({
      success: true,
      message: isPrimary === true
        ? "Contact marked as primary."
        : isPrimary === false
        ? "Primary status removed from contact."
        : "Emergency contact updated.",
      data: mergeGuardianIntoContacts(patient.toObject()),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * DELETE /api/v1/patients/emergency-contacts/:contactId
 */
export const deleteEmergencyContact = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId });
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const contact = patient.emergencyContacts.id(req.params.contactId);
    if (!contact) {
      return res.status(404).json({
        success: false,
        message: "Emergency contact not found.",
      });
    }

    const wasPrimary = Boolean(contact.isPrimary);
    contact.deleteOne();
    if (
      wasPrimary &&
      patient.emergencyContacts.length > 0 &&
      !patient.emergencyContacts.some((c) => c.isPrimary)
    ) {
      patient.emergencyContacts[0].isPrimary = true;
    }
    await patient.save();

    return res.status(200).json({
      success: true,
      message: "Emergency contact deleted.",
      data: mergeGuardianIntoContacts(patient.toObject()),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/patients/medical-history
 * Authenticated patient views ONLY their own complete medical history & timeline.
 */
export const getMyMedicalHistory = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId })
      .populate("userId", "name email phone")
      .lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const [appointments, consultations, prescriptions, medicalRecords] =
      await Promise.all([
        Appointment.find({ patientId: patient._id })
          .populate({
            path: "doctorId",
            select: "specialization userId",
            populate: { path: "userId", select: "name" },
          })
          .populate("hospitalId", "name")
          .populate("departmentId", "name")
          .sort({ appointmentDate: -1 })
          .lean(),
        Consultation.find({ patientId: patient._id })
          .populate({
            path: "doctorId",
            select: "specialization registrationNumber userId",
            populate: { path: "userId", select: "name" },
          })
          .sort({ consultedAt: -1 })
          .lean(),
        Prescription.find({ patientId: patient._id })
          .populate({
            path: "doctorId",
            select: "specialization registrationNumber userId",
            populate: { path: "userId", select: "name" },
          })
          .sort({ issuedAt: -1 })
          .lean(),
        MedicalRecord.find({ patientId: patient._id })
          .sort({ uploadedAt: -1 })
          .lean(),
      ]);

    const timeline = [];
    for (const a of appointments) {
      timeline.push({
        id: `appt-${a._id}`,
        type: "appointment",
        date: a.appointmentDate || a.createdAt,
        title: `Appointment — ${a.doctorId?.userId?.name || "Doctor"}`,
        subtitle: [a.departmentId?.name, a.hospitalId?.name, a.status]
          .filter(Boolean)
          .join(" · "),
        details: a.reason || "",
        status: a.status,
      });
    }
    for (const c of consultations) {
      timeline.push({
        id: `consult-${c._id}`,
        type: "consultation",
        date: c.consultedAt || c.createdAt,
        title: `Diagnosis: ${c.diagnosis}`,
        subtitle: `By ${c.doctorId?.userId?.name || "Doctor"}`,
        details: [
          c.chiefComplaints ? `Complaints: ${c.chiefComplaints}` : "",
          c.observations ? `Observations: ${c.observations}` : "",
        ]
          .filter(Boolean)
          .join(" | "),
        vitals: c.vitals,
      });
    }
    for (const p of prescriptions) {
      timeline.push({
        id: `rx-${p._id}`,
        type: "prescription",
        date: p.issuedAt || p.createdAt,
        title: `Prescription ${p.prescriptionNumber}`,
        subtitle: `${(p.medications || []).length} medicine(s) · By ${
          p.doctorId?.userId?.name || "Doctor"
        }`,
        details: (p.medications || [])
          .map((m) => `${m.name} (${m.dosage}, ${m.frequency})`)
          .join(", "),
        followUpDate: p.followUpDate || null,
      });
    }
    for (const r of medicalRecords) {
      timeline.push({
        id: `rec-${r._id}`,
        type: "report",
        date: r.uploadedAt || r.createdAt,
        title: r.title,
        subtitle: `${r.recordType} · ${r.originalName}`,
        recordId: r._id,
        originalName: r.originalName,
      });
    }
    timeline.sort((a, b) => new Date(b.date) - new Date(a.date));

    return res.status(200).json({
      success: true,
      data: {
        patient: {
          _id: patient._id,
          patientCode: `PAT-${String(patient._id).slice(-6).toUpperCase()}`,
          name: patient.userId?.name || "Patient",
          phone: patient.userId?.phone || "",
          email: patient.userId?.email || "",
          dob: patient.dob || null,
          gender: patient.gender || "",
          bloodGroup: patient.bloodGroup || "",
          medicalHistory: {
            allergies: patient.medicalHistory?.allergies || [],
            chronicConditions: patient.medicalHistory?.chronicConditions || [],
            surgeries: patient.medicalHistory?.surgeries || [],
            medications: patient.medicalHistory?.medications || [],
            familyHistory: patient.medicalHistory?.familyHistory || "",
          },
        },
        appointments,
        consultations,
        prescriptions,
        medicalRecords,
        timeline,
      },
    });
  } catch (error) {
    return next(error);
  }
};
