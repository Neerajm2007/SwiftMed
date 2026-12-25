import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import Bill from "../models/Bill.js";
import Consultation from "../models/Consultation.js";
import Doctor from "../models/Doctor.js";
import MedicalRecord from "../models/MedicalRecord.js";
import Prescription from "../models/Prescription.js";
import Patient from "../models/Patient.js";
import Payment from "../models/Payment.js";
import { dispatchNotification } from "../services/notificationService.js";
import { logAuditEvent } from "../utils/auditLogger.js";

const ALLOWED_APPT_STATUSES = [
  "Scheduled",
  "In Progress",
  "Completed",
  "Cancelled",
  "No-Show",
];

const getDoctorForUser = async (userId) =>
  Doctor.findOne({ userId, isDeleted: false })
    .populate("userId", "name email phone")
    .populate("hospitalId", "name address contact")
    .populate("departmentId", "name code");

/**
 * GET /api/v1/doctor/profile
 */
export const getDoctorProfile = async (req, res, next) => {
  try {
    const doctor = await getDoctorForUser(req.user.userId);
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: doctor,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/doctor/availability
 * Allows a doctor to update consultation fees, bio, languages, and availability schedule.
 */
export const updateDoctorAvailability = async (req, res, next) => {
  try {
    const {
      consultationFee,
      followUpFee,
      bio,
      languages,
      availability,
    } = req.body;

    const updates = {};
    if (consultationFee !== undefined) updates.consultationFee = Number(consultationFee);
    if (followUpFee !== undefined) updates.followUpFee = Number(followUpFee);
    if (bio !== undefined) updates.bio = String(bio).trim();
    if (Array.isArray(languages)) updates.languages = languages;
    if (availability && typeof availability === "object") {
      updates.availability = availability;
    }

    const doctor = await Doctor.findOneAndUpdate(
      { userId: req.user.userId, isDeleted: false },
      updates,
      { new: true, runValidators: true }
    )
      .populate("hospitalId", "name")
      .populate("departmentId", "name code");

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "DOCTOR_AVAILABILITY_UPDATED",
      resourceType: "Doctor",
      resourceId: doctor._id,
      departmentId: doctor.departmentId?._id || doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Doctor availability and fee settings updated.",
      data: doctor,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/doctor/appointments
 * Returns only appointments assigned to the logged-in doctor.
 */
export const getDoctorAppointments = async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    }).lean();

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const appointments = await Appointment.find({ doctorId: doctor._id })
      .populate({
        path: "patientId",
        select: "dob gender bloodGroup guardian medicalHistory userId",
        populate: { path: "userId", select: "name email phone" },
      })
      .populate("hospitalId", "name")
      .populate("departmentId", "name code")
      .sort({ appointmentDate: -1, timeSlot: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: appointments,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/doctor/appointments/:id
 * Returns appointment, patient details, consultation, and prescription if owned by doctor.
 */
export const getDoctorAppointmentById = async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    })
      .populate("userId", "name email phone")
      .populate("hospitalId", "name address contact")
      .populate("departmentId", "name code")
      .lean();

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const appointment = await Appointment.findById(req.params.id)
      .populate({
        path: "patientId",
        select: "dob gender bloodGroup address guardian medicalHistory userId",
        populate: { path: "userId", select: "name email phone" },
      })
      .populate("hospitalId", "name address contact")
      .populate("departmentId", "name code")
      .lean();

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (String(appointment.doctorId) !== String(doctor._id)) {
      await logAuditEvent({
        actorId: req.user.userId,
        actorRole: req.user.role,
        action: "DOCTOR_UNAUTHORIZED_PATIENT_ACCESS",
        resourceType: "Appointment",
        resourceId: appointment._id,
        departmentId: doctor.departmentId,
        outcome: "Denied",
        ipAddress: req.ip,
      });

      return res.status(403).json({
        success: false,
        message: "Forbidden. You can only access your own assigned patients.",
      });
    }

    const [consultation, prescription, bill] = await Promise.all([
      Consultation.findOne({ appointmentId: appointment._id }).lean(),
      Prescription.findOne({ appointmentId: appointment._id }).lean(),
      Bill.findOne({ appointmentId: appointment._id }).lean(),
    ]);

    const payment = bill
      ? await Payment.findOne({ billId: bill._id })
          .sort({ createdAt: -1 })
          .select("gatewayProvider paymentMode paymentMethod amount currency status gatewayOrderId paidAt createdAt")
          .lean()
      : await Payment.findOne({ appointmentId: appointment._id })
          .sort({ createdAt: -1 })
          .select("gatewayProvider paymentMode paymentMethod amount currency status gatewayOrderId paidAt createdAt")
          .lean();

    return res.status(200).json({
      success: true,
      data: {
        appointment,
        doctor,
        consultation,
        prescription,
        bill,
        payment,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/doctor/appointments/:id/patient-details
 * Saves doctor-entered or edited patient details onto the appointment's patientSnapshot.
 * Works for both active patients and orphaned appointments (deleted patient accounts)
 * without ever deleting, recreating, or silently overwriting Patient/User records.
 */
export const updateAppointmentPatientDetails = async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    }).lean();

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (String(appointment.doctorId) !== String(doctor._id)) {
      await logAuditEvent({
        actorId: req.user.userId,
        actorRole: req.user.role,
        action: "DOCTOR_UNAUTHORIZED_PATIENT_EDIT",
        resourceType: "Appointment",
        resourceId: appointment._id,
        departmentId: doctor.departmentId,
        outcome: "Denied",
        ipAddress: req.ip,
      });
      return res.status(403).json({
        success: false,
        message: "Forbidden. You can only edit patient details on your own appointments.",
      });
    }

    const {
      fullName,
      age,
      gender,
      bloodGroup,
      dob,
      phone,
      patientCode,
      allergies,
      chronicConditions,
    } = req.body || {};

    const cleanName = String(fullName || "").trim();
    if (!cleanName) {
      return res.status(400).json({
        success: false,
        message: "Patient full name is required.",
      });
    }

    let parsedAge;
    if (age !== undefined && age !== null && String(age).trim() !== "") {
      parsedAge = Number(age);
      if (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 150) {
        return res.status(400).json({
          success: false,
          message: "Age must be a valid number between 0 and 150.",
        });
      }
      parsedAge = Math.floor(parsedAge);
    }

    const allowedGenders = ["Male", "Female", "Other", ""];
    const cleanGender = String(gender || "").trim();
    if (!allowedGenders.includes(cleanGender)) {
      return res.status(400).json({
        success: false,
        message: "Invalid gender value.",
      });
    }

    const allowedBloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", ""];
    const cleanBlood = String(bloodGroup || "").trim();
    if (!allowedBloodGroups.includes(cleanBlood)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood group.",
      });
    }

    let parsedDob;
    if (dob !== undefined && dob !== null && String(dob).trim() !== "") {
      const d = new Date(dob);
      if (Number.isNaN(d.getTime())) {
        return res.status(400).json({
          success: false,
          message: "Invalid date of birth.",
        });
      }
      parsedDob = d;
    }

    const cleanPhone = String(phone || "").trim();
    if (cleanPhone && !/^[0-9+\-\s]{7,20}$/.test(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid phone number.",
      });
    }

    const toStringArray = (val) => {
      if (Array.isArray(val)) {
        return val.map((x) => String(x || "").trim()).filter(Boolean);
      }
      return String(val || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    };

    appointment.patientSnapshot = {
      fullName: cleanName,
      ...(parsedAge !== undefined ? { age: parsedAge } : {}),
      gender: cleanGender,
      bloodGroup: cleanBlood,
      ...(parsedDob ? { dob: parsedDob } : {}),
      phone: cleanPhone,
      patientCode: String(patientCode || "").trim(),
      allergies: toStringArray(allergies),
      chronicConditions: toStringArray(chronicConditions),
      updatedBy: req.user.userId,
      updatedAt: new Date(),
    };

    await appointment.save();

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "DOCTOR_PATIENT_DETAILS_UPDATED",
      resourceType: "Appointment",
      resourceId: appointment._id,
      departmentId: doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: { bookingCode: appointment.bookingCode },
    });

    return res.status(200).json({
      success: true,
      message: "Patient details saved to this appointment.",
      data: appointment.patientSnapshot,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/doctor/appointments/:id/status
 * When a doctor marks an appointment as "Completed", generates/updates the post-consultation
 * bill with status "Payment Due" and notifies the patient.
 */
export const updateAppointmentStatus = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const {
      status,
      cancellationReason,
      consultationFee,
      additionalCharges,
      additionalChargesLabel,
    } = req.body;
    if (!ALLOWED_APPT_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${ALLOWED_APPT_STATUSES.join(", ")}`,
      });
    }

    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    })
      .populate("userId", "name")
      .lean();

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (String(appointment.doctorId) !== String(doctor._id)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden. You can only update your own appointments.",
      });
    }

    let generatedBill = null;

    if (status === "Completed") {
      const confirmedFee =
        consultationFee !== undefined && consultationFee !== ""
          ? Number(consultationFee)
          : Number(appointment.consultationFee ?? doctor.consultationFee ?? 0);

      const extraCharge =
        additionalCharges !== undefined && additionalCharges !== ""
          ? Number(additionalCharges)
          : 0;

      if (!Number.isFinite(confirmedFee) || confirmedFee < 0) {
        return res.status(400).json({
          success: false,
          message: "Consultation fee must be a valid non-negative number.",
        });
      }

      if (!Number.isFinite(extraCharge) || extraCharge < 0) {
        return res.status(400).json({
          success: false,
          message: "Additional charges must be a valid non-negative number.",
        });
      }

      const lineItems = [
        {
          label: `Consultation Fee (${doctor.specialization})`,
          amount: confirmedFee,
        },
      ];
      if (extraCharge > 0) {
        lineItems.push({
          label:
            additionalChargesLabel && String(additionalChargesLabel).trim()
              ? String(additionalChargesLabel).trim()
              : "Additional Clinical Charges",
          amount: extraCharge,
        });
      }
      const totalAmount = lineItems.reduce((sum, item) => sum + item.amount, 0);

      await session.withTransaction(async () => {
        appointment.status = "Completed";
        appointment.completedAt = appointment.completedAt || new Date();
        appointment.consultationFee = confirmedFee;

        const existingPaidBill = await Bill.findOne({
          appointmentId: appointment._id,
          status: "Paid",
        }).session(session);

        if (existingPaidBill) {
          appointment.paymentStatus = "Successful";
          generatedBill = existingPaidBill;
        } else {
          appointment.paymentStatus = "Payment Due";
          const existingOpenBill = await Bill.findOne({
            appointmentId: appointment._id,
            status: { $in: ["Unpaid", "Payment Due"] },
          }).session(session);

          if (existingOpenBill) {
            existingOpenBill.lineItems = lineItems;
            existingOpenBill.totalAmount = totalAmount;
            existingOpenBill.status = "Payment Due";
            await existingOpenBill.save({ session });
            generatedBill = existingOpenBill;
          } else {
            const billNumber = `BILL-${Date.now().toString(36).toUpperCase()}-${Math.random()
              .toString(36)
              .substring(2, 6)
              .toUpperCase()}`;
            const [createdBill] = await Bill.create(
              [
                {
                  billNumber,
                  appointmentId: appointment._id,
                  patientId: appointment.patientId,
                  doctorId: doctor._id,
                  hospitalId: appointment.hospitalId,
                  lineItems,
                  totalAmount,
                  status: "Payment Due",
                },
              ],
              { session }
            );
            generatedBill = createdBill;
          }
        }

        await appointment.save({ session });
      });

      if (generatedBill && generatedBill.status === "Payment Due") {
        const patient = await Patient.findById(appointment.patientId).lean();
        if (patient?.userId) {
          const visitDate = new Date(
            appointment.appointmentDate
          ).toLocaleDateString("en-IN");
          await dispatchNotification({
            userId: patient.userId,
            title: "Payment Due: Consultation Completed",
            message: `Your consultation with ${
              doctor.userId?.name || "your doctor"
            } on ${visitDate} is complete. Please pay ₹${
              generatedBill.totalAmount
            } (Bill: ${generatedBill.billNumber}) from your Billing & Payments page.`,
            type: "payment_due",
            channels: ["in_app", "email"],
            metadata: {
              appointmentId: appointment._id.toString(),
              billId: generatedBill._id.toString(),
              billNumber: generatedBill.billNumber,
              amount: generatedBill.totalAmount,
            },
          });
        }
      }
    } else {
      appointment.status = status;
      if (status === "Cancelled") {
        appointment.cancellationReason =
          cancellationReason || "Cancelled by doctor";
        appointment.cancelledBy = req.user.userId;
        await Bill.updateMany(
          {
            appointmentId: appointment._id,
            status: { $in: ["Unpaid", "Payment Due"] },
          },
          { $set: { status: "Cancelled" } }
        );
      }
      await appointment.save();
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "DOCTOR_APPOINTMENT_STATUS_UPDATED",
      resourceType: "Appointment",
      resourceId: appointment._id,
      departmentId: doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        status,
        ...(generatedBill
          ? { billNumber: generatedBill.billNumber, totalAmount: generatedBill.totalAmount }
          : {}),
      },
    });

    return res.status(200).json({
      success: true,
      message:
        status === "Completed"
          ? "Appointment marked as Completed. Patient has been notified to complete payment."
          : "Appointment status updated.",
      data: appointment,
      bill: generatedBill,
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * POST /api/v1/doctor/appointments/:id/consultation
 * Creates or updates consultation details for an assigned appointment.
 */
export const saveConsultation = async (req, res, next) => {
  try {
    const { vitals, chiefComplaints, symptoms, observations, diagnosis } = req.body;

    if (!chiefComplaints || !diagnosis) {
      return res.status(400).json({
        success: false,
        message: "chiefComplaints and diagnosis are required.",
      });
    }

    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    }).lean();

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (String(appointment.doctorId) !== String(doctor._id)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden. You can only consult on your own appointments.",
      });
    }

    const existingConsult = await Consultation.findOne({
      appointmentId: appointment._id,
    });
    let consultation;
    if (existingConsult) {
      // Preserve previous consultation snapshot before updating (never silently overwrite)
      existingConsult.revisionHistory.push({
        editedAt: new Date(),
        editedBy: req.user.userId,
        previousVitals: existingConsult.vitals,
        previousChiefComplaints: existingConsult.chiefComplaints,
        previousSymptoms: existingConsult.symptoms,
        previousObservations: existingConsult.observations,
        previousDiagnosis: existingConsult.diagnosis,
      });
      existingConsult.vitals = vitals || {};
      existingConsult.chiefComplaints = String(chiefComplaints).trim();
      existingConsult.symptoms = symptoms ? String(symptoms).trim() : "";
      existingConsult.observations = observations ? String(observations).trim() : "";
      existingConsult.diagnosis = String(diagnosis).trim();
      existingConsult.consultedAt = new Date();
      consultation = await existingConsult.save();
    } else {
      consultation = await Consultation.create({
        appointmentId: appointment._id,
        patientId: appointment.patientId,
        doctorId: doctor._id,
        vitals: vitals || {},
        chiefComplaints: String(chiefComplaints).trim(),
        symptoms: symptoms ? String(symptoms).trim() : "",
        observations: observations ? String(observations).trim() : "",
        diagnosis: String(diagnosis).trim(),
        consultedAt: new Date(),
      });
    }

    if (appointment.status === "Scheduled") {
      appointment.status = "In Progress";
      await appointment.save();
    }

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "CONSULTATION_RECORDED",
      resourceType: "Consultation",
      resourceId: consultation._id,
      departmentId: doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: { appointmentId: appointment._id.toString() },
    });

    return res.status(201).json({
      success: true,
      message: "Consultation saved successfully.",
      data: consultation,
    });
  } catch (error) {
    return next(error);
  }
};

const normalizeAndValidateMedications = (rawMedications) => {
  if (!Array.isArray(rawMedications) || rawMedications.length === 0) {
    return { error: "At least one medication is required." };
  }

  const normalized = [];
  for (let i = 0; i < rawMedications.length; i += 1) {
    const m = rawMedications[i] || {};
    const num = i + 1;
    const name = String(m.name || "").trim();
    const dosage = String(m.dosage || "").trim();
    const frequency = String(m.frequency || "").trim();
    const timing = m.timing !== undefined ? String(m.timing || "").trim() : "";
    const quantity =
      m.quantity !== undefined ? String(m.quantity || "").trim() : "";
    const instructions =
      m.instructions !== undefined ? String(m.instructions || "").trim() : "";
    const durationDays = Number(m.durationDays);

    if (!name) {
      return { error: `Medicine ${num}: Medicine Name is required.` };
    }
    if (!dosage) {
      return { error: `Medicine ${num}: Dosage is required.` };
    }
    if (!frequency) {
      return { error: `Medicine ${num}: Frequency is required.` };
    }
    if (!Number.isFinite(durationDays) || durationDays < 1) {
      return { error: `Medicine ${num}: Duration must be at least 1 day.` };
    }

    normalized.push({
      name,
      dosage,
      frequency,
      timing: timing || undefined,
      durationDays: Math.floor(durationDays),
      quantity: quantity || undefined,
      instructions: instructions || undefined,
    });
  }

  return { medications: normalized };
};

/**
 * POST /api/v1/doctor/appointments/:id/prescription
 * Creates a digital prescription linked to the consultation and marks the appointment Completed.
 */
export const createPrescription = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { medications: rawMedications, testsAdvised, remarks, followUpDate, followUpTime } = req.body;

    const validated = normalizeAndValidateMedications(rawMedications);
    if (validated.error) {
      return res.status(400).json({
        success: false,
        message: validated.error,
      });
    }
    const medications = validated.medications;

    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    }).lean();

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (String(appointment.doctorId) !== String(doctor._id)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden. You can only prescribe for your own appointments.",
      });
    }

    const existingPrescription = await Prescription.findOne({
      appointmentId: appointment._id,
    }).lean();
    if (existingPrescription) {
      return res.status(409).json({
        success: false,
        message:
          "A prescription already exists for this appointment. Use Edit Prescription to update its medicines.",
      });
    }

    const consultation = await Consultation.findOne({
      appointmentId: appointment._id,
    });
    if (!consultation) {
      return res.status(400).json({
        success: false,
        message:
          "Please save consultation observations and diagnosis before generating a prescription.",
      });
    }

    const prescriptionNumber = `RX-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .substring(2, 6)
      .toUpperCase()}`;

    let createdPrescription;

    await session.withTransaction(async () => {
      const [rx] = await Prescription.create(
        [
          {
            prescriptionNumber,
            consultationId: consultation._id,
            appointmentId: appointment._id,
            patientId: appointment.patientId,
            doctorId: doctor._id,
            medications,
            testsAdvised: Array.isArray(testsAdvised)
              ? testsAdvised.map((t) => String(t).trim()).filter(Boolean)
              : [],
            remarks: remarks ? String(remarks).trim() : undefined,
            followUpDate: followUpDate || undefined,
            followUpTime: followUpTime ? String(followUpTime).trim() : undefined,
            issuedAt: new Date(),
          },
        ],
        { session }
      );

      appointment.status = "Completed";
      await appointment.save({ session });
      createdPrescription = rx;
    });

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "PRESCRIPTION_ISSUED",
      resourceType: "Prescription",
      resourceId: createdPrescription._id,
      departmentId: doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: { prescriptionNumber, medicationCount: medications.length },
    });

    const patientDoc = await Patient.findById(appointment.patientId)
      .select("userId")
      .lean();
    if (patientDoc?.userId) {
      await dispatchNotification({
        userId: patientDoc.userId,
        title: "Digital Prescription Ready",
        message: `Prescription ${prescriptionNumber} has been issued by your doctor.`,
        type: "prescription_available",
        channels: ["in_app", "email", "sms"],
        metadata: { prescriptionId: createdPrescription._id.toString() },
      });
    }

    return res.status(201).json({
      success: true,
      message: "Digital prescription generated successfully.",
      data: createdPrescription,
    });
  } catch (error) {
    return next(error);
  } finally {
    await session.endSession();
  }
};

/**
 * PATCH /api/v1/doctor/appointments/:id/prescription
 * Updates an existing digital prescription's medicines and details under the SAME prescription ID
 * while preserving the original immutable issuedAt timestamp.
 */
export const updatePrescription = async (req, res, next) => {
  try {
    const {
      medications: rawMedications,
      testsAdvised,
      remarks,
      followUpDate,
      followUpTime,
    } = req.body;

    const validated = normalizeAndValidateMedications(rawMedications);
    if (validated.error) {
      return res.status(400).json({
        success: false,
        message: validated.error,
      });
    }

    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    }).lean();

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const appointment = await Appointment.findById(req.params.id).lean();
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (String(appointment.doctorId) !== String(doctor._id)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden. You can only update your own prescriptions.",
      });
    }

    const prescription = await Prescription.findOne({
      appointmentId: appointment._id,
    });
    if (!prescription) {
      return res.status(404).json({
        success: false,
        message: "Prescription not found for this appointment.",
      });
    }

    prescription.medications = validated.medications;
    if (Array.isArray(testsAdvised)) {
      prescription.testsAdvised = testsAdvised
        .map((t) => String(t).trim())
        .filter(Boolean);
    }
    if (remarks !== undefined) {
      prescription.remarks = remarks ? String(remarks).trim() : "";
    }
    if (followUpDate !== undefined) {
      prescription.followUpDate = followUpDate || undefined;
    }
    if (followUpTime !== undefined) {
      prescription.followUpTime = followUpTime
        ? String(followUpTime).trim()
        : "";
    }
    await prescription.save();

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "PRESCRIPTION_UPDATED",
      resourceType: "Prescription",
      resourceId: prescription._id,
      departmentId: doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: {
        prescriptionNumber: prescription.prescriptionNumber,
        medicationCount: validated.medications.length,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Digital prescription updated successfully.",
      data: prescription,
    });
  } catch (error) {
    return next(error);
  }
};

const formatPatientCode = (id) =>
  id ? `PAT-${String(id).slice(-6).toUpperCase()}` : "";

const buildChronologicalTimeline = ({
  appointments = [],
  consultations = [],
  prescriptions = [],
  medicalRecords = [],
}) => {
  const items = [];
  for (const a of appointments) {
    items.push({
      id: `appt-${a._id}`,
      type: "appointment",
      date: a.appointmentDate || a.createdAt,
      title: `Appointment — ${a.doctorId?.userId?.name || "Doctor"}`,
      subtitle: [a.departmentId?.name, a.hospitalId?.name, a.status]
        .filter(Boolean)
        .join(" · "),
      details: a.reason || "",
      bookingCode: a.bookingCode,
      status: a.status,
      appointmentId: a._id,
    });
  }
  for (const c of consultations) {
    items.push({
      id: `consult-${c._id}`,
      type: "consultation",
      date: c.consultedAt || c.createdAt,
      title: `Diagnosis: ${c.diagnosis}`,
      subtitle: `By ${c.doctorId?.userId?.name || "Doctor"}${
        c.revisionHistory?.length
          ? ` (${c.revisionHistory.length} revision${
              c.revisionHistory.length === 1 ? "" : "s"
            })`
          : ""
      }`,
      details: [
        c.chiefComplaints ? `Complaints: ${c.chiefComplaints}` : "",
        c.symptoms ? `Symptoms: ${c.symptoms}` : "",
        c.observations ? `Observations: ${c.observations}` : "",
      ]
        .filter(Boolean)
        .join(" | "),
      vitals: c.vitals,
      appointmentId: c.appointmentId,
    });
  }
  for (const p of prescriptions) {
    items.push({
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
      prescriptionNumber: p.prescriptionNumber,
      appointmentId: p.appointmentId,
    });
  }
  for (const r of medicalRecords) {
    items.push({
      id: `rec-${r._id}`,
      type: "report",
      date: r.uploadedAt || r.createdAt,
      title: r.title,
      subtitle: `${r.recordType} · ${r.originalName}`,
      recordId: r._id,
      mimeType: r.mimeType,
      originalName: r.originalName,
    });
  }
  return items.sort((a, b) => new Date(b.date) - new Date(a.date));
};

/**
 * GET /api/v1/doctor/patients?search=...
 * Returns ONLY patients with a legitimate treatment relationship (at least one appointment)
 * with the authenticated doctor.
 */
export const getDoctorPatients = async (req, res, next) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    }).lean();
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const ACTIVE_CARE_STATUSES = ["Scheduled", "In Progress", "Completed"];
    const appointments = await Appointment.find({
      doctorId: doctor._id,
      status: { $in: ACTIVE_CARE_STATUSES },
    })
      .select("patientId patientSnapshot appointmentDate status")
      .sort({ appointmentDate: -1 })
      .lean();

    const patientIds = [
      ...new Set(
        appointments
          .map((a) => (a.patientId ? String(a.patientId) : null))
          .filter(Boolean)
      ),
    ];

    const patients = await Patient.find({ _id: { $in: patientIds } })
      .populate("userId", "name email phone")
      .lean();

    const patientMap = new Map(patients.map((p) => [String(p._id), p]));
    const apptStats = new Map();
    for (const a of appointments) {
      const pid = String(a.patientId || "");
      if (!pid) continue;
      const cur = apptStats.get(pid) || {
        count: 0,
        lastVisit: null,
        snapshot: null,
      };
      cur.count += 1;
      if (!cur.lastVisit || new Date(a.appointmentDate) > new Date(cur.lastVisit)) {
        cur.lastVisit = a.appointmentDate;
      }
      if (!cur.snapshot && a.patientSnapshot?.fullName) {
        cur.snapshot = a.patientSnapshot;
      }
      apptStats.set(pid, cur);
    }

    const query = String(req.query.search || "").trim().toLowerCase();
    const list = patientIds
      .map((pid) => {
        const p = patientMap.get(pid);
        const st = apptStats.get(pid) || { count: 0, lastVisit: null, snapshot: null };
        const name = p?.userId?.name || st.snapshot?.fullName || "Patient";
        const patientCode = st.snapshot?.patientCode || formatPatientCode(pid);
        return {
          _id: pid,
          patientCode,
          name,
          phone: p?.userId?.phone || st.snapshot?.phone || "",
          gender: p?.gender || st.snapshot?.gender || "",
          dob: p?.dob || st.snapshot?.dob || null,
          bloodGroup: p?.bloodGroup || st.snapshot?.bloodGroup || "",
          allergiesCount: (p?.medicalHistory?.allergies || st.snapshot?.allergies || []).length,
          chronicCount: (p?.medicalHistory?.chronicConditions || st.snapshot?.chronicConditions || []).length,
          appointmentCount: st.count,
          lastVisit: st.lastVisit,
        };
      })
      .filter((item) => {
        if (!query) return true;
        return (
          item.name.toLowerCase().includes(query) ||
          item.patientCode.toLowerCase().includes(query) ||
          item._id.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => new Date(b.lastVisit || 0) - new Date(a.lastVisit || 0));

    return res.status(200).json({
      success: true,
      data: list,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/v1/doctor/patients/:patientId/history
 * Returns full authorized medical history & chronological timeline for a patient
 * ONLY if the authenticated doctor has an appointment relationship with that patient.
 */
export const getDoctorPatientHistory = async (req, res, next) => {
  try {
    const { patientId } = req.params;
    if (!mongoose.isValidObjectId(patientId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid patient ID.",
      });
    }

    const doctor = await Doctor.findOne({
      userId: req.user.userId,
      isDeleted: false,
    }).lean();
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    // Strict treatment-relationship authorization check (excludes Cancelled / No-Show)
    const hasRelationship = await Appointment.exists({
      doctorId: doctor._id,
      patientId,
      status: { $in: ["Scheduled", "In Progress", "Completed"] },
    });
    if (!hasRelationship) {
      await logAuditEvent({
        actorId: req.user.userId,
        actorRole: req.user.role,
        action: "DOCTOR_ACCESS_DENIED_PATIENT_HISTORY",
        resourceType: "Patient",
        resourceId: patientId,
        departmentId: doctor.departmentId,
        outcome: "Denied",
        ipAddress: req.ip,
      });
      return res.status(403).json({
        success: false,
        message:
          "Forbidden. You can only view medical history for patients assigned to your care.",
      });
    }

    const [patient, appointments, consultations, prescriptions, medicalRecords] =
      await Promise.all([
        Patient.findById(patientId)
          .populate("userId", "name email phone")
          .lean(),
        Appointment.find({ patientId })
          .populate({
            path: "doctorId",
            select: "specialization userId",
            populate: { path: "userId", select: "name" },
          })
          .populate("hospitalId", "name")
          .populate("departmentId", "name")
          .sort({ appointmentDate: -1 })
          .lean(),
        Consultation.find({ patientId })
          .populate({
            path: "doctorId",
            select: "specialization registrationNumber userId",
            populate: { path: "userId", select: "name" },
          })
          .sort({ consultedAt: -1 })
          .lean(),
        Prescription.find({ patientId })
          .populate({
            path: "doctorId",
            select: "specialization registrationNumber userId",
            populate: { path: "userId", select: "name" },
          })
          .sort({ issuedAt: -1 })
          .lean(),
        MedicalRecord.find({ patientId }).sort({ uploadedAt: -1 }).lean(),
      ]);

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "DOCTOR_VIEW_PATIENT_HISTORY",
      resourceType: "Patient",
      resourceId: patientId,
      departmentId: doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
    });

    const latestSnap =
      appointments.find((a) => a.patientSnapshot?.fullName)?.patientSnapshot ||
      null;

    const profileSummary = {
      _id: patientId,
      patientCode: latestSnap?.patientCode || formatPatientCode(patientId),
      name: patient?.userId?.name || latestSnap?.fullName || "Patient",
      phone: patient?.userId?.phone || latestSnap?.phone || "",
      email: patient?.userId?.email || "",
      dob: patient?.dob || latestSnap?.dob || null,
      age: latestSnap?.age ?? null,
      gender: patient?.gender || latestSnap?.gender || "",
      bloodGroup: patient?.bloodGroup || latestSnap?.bloodGroup || "",
      medicalHistory: {
        allergies: patient?.medicalHistory?.allergies || latestSnap?.allergies || [],
        chronicConditions:
          patient?.medicalHistory?.chronicConditions ||
          latestSnap?.chronicConditions ||
          [],
        surgeries: patient?.medicalHistory?.surgeries || [],
        medications: patient?.medicalHistory?.medications || [],
        familyHistory: patient?.medicalHistory?.familyHistory || "",
      },
    };

    const timeline = buildChronologicalTimeline({
      appointments,
      consultations,
      prescriptions,
      medicalRecords,
    });

    return res.status(200).json({
      success: true,
      data: {
        patient: profileSummary,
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
