import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import Bill from "../models/Bill.js";
import Doctor from "../models/Doctor.js";
import Patient from "../models/Patient.js";
import User from "../models/User.js";
import { sendAppointmentConfirmationEmail } from "../services/emailService.js";
import { dispatchNotification } from "../services/notificationService.js";
import { logAuditEvent } from "../utils/auditLogger.js";

const generateCode = (prefix) =>
  `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .substring(2, 6)
    .toUpperCase()}`;

/**
 * POST /api/v1/appointments
 * Books a doctor appointment for the authenticated patient WITHOUT upfront payment.
 * Payment bill is generated only AFTER the doctor marks the consultation as Completed.
 */
export const createAppointment = async (req, res, next) => {
  try {
    const { doctorId, appointmentDate, timeSlot, reason } = req.body;

    if (!doctorId || !appointmentDate || !timeSlot) {
      return res.status(400).json({
        success: false,
        message: "doctorId, appointmentDate, and timeSlot are required.",
      });
    }

    if (!mongoose.isValidObjectId(doctorId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctorId.",
      });
    }

    const normalizedDate = new Date(`${appointmentDate}T00:00:00.000Z`);
    if (Number.isNaN(normalizedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointmentDate. Use YYYY-MM-DD format.",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId });
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const doctor = await Doctor.findOne({
      _id: doctorId,
      isActive: true,
      isVerified: true,
      isDeleted: false,
    });
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Selected doctor is not available.",
      });
    }

    const createdAppointment = await Appointment.create({
      bookingCode: generateCode("APT"),
      patientId: patient._id,
      doctorId: doctor._id,
      hospitalId: doctor.hospitalId,
      departmentId: doctor.departmentId,
      appointmentDate: normalizedDate,
      timeSlot: String(timeSlot).trim(),
      reason: reason ? String(reason).trim() : "",
      status: "Scheduled",
      paymentStatus: "Pending",
      consultationFee: doctor.consultationFee,
    });

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "APPOINTMENT_BOOKED",
      resourceType: "Appointment",
      resourceId: createdAppointment._id,
      departmentId: doctor.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: { bookingCode: createdAppointment.bookingCode, upfrontPayment: false },
    });

    await Promise.all([
      dispatchNotification({
        userId: req.user.userId,
        title: "Appointment Confirmed",
        message: `Booking ${createdAppointment.bookingCode} scheduled on ${appointmentDate} at ${timeSlot}. Payment will be requested only after your consultation is completed.`,
        type: "appointment_confirmation",
        channels: ["in_app", "email", "sms"],
        metadata: { appointmentId: createdAppointment._id.toString() },
      }),
      dispatchNotification({
        userId: doctor.userId,
        title: "New Patient Appointment",
        message: `New appointment ${createdAppointment.bookingCode} booked for ${appointmentDate} at ${timeSlot}.`,
        type: "doctor_appointment",
        channels: ["in_app", "email"],
        metadata: { appointmentId: createdAppointment._id.toString() },
      }),
    ]);

    const populated = await Appointment.findById(createdAppointment._id)
      .populate({
        path: "doctorId",
        select: "specialization consultationFee userId",
        populate: { path: "userId", select: "name" },
      })
      .populate("hospitalId", "name address")
      .populate("departmentId", "name code")
      .lean();

    // Send confirmation email asynchronously AFTER the appointment is saved in MongoDB
    // so slow/blocked SMTP (e.g. Render free tier port 587) never delays or fails the booking response.
    User.findById(req.user.userId)
      .select("name email")
      .lean()
      .then((patientUser) => {
        if (!patientUser?.email) return null;
        return sendAppointmentConfirmationEmail({
          to: patientUser.email,
          patientName: patientUser.name,
          appointmentId: populated.bookingCode,
          doctorName: populated.doctorId?.userId?.name,
          departmentName: populated.departmentId?.name,
          hospitalName: populated.hospitalId?.name,
          appointmentDate: populated.appointmentDate,
          timeSlot: populated.timeSlot,
          bookingStatus: populated.status,
        });
      })
      .then((emailResult) => {
        if (emailResult?.status === "failed") {
          console.error(
            `[SwiftMed Email] Confirmation email failed for ${populated.bookingCode}: ${emailResult.error || emailResult.message}`
          );
        }
      })
      .catch((emailErr) => {
        console.error(
          `[SwiftMed Email] Failed to trigger appointment confirmation for ${populated.bookingCode}: ${emailErr.message}`
        );
      });

    return res.status(201).json({
      success: true,
      message:
        "Appointment booked successfully. No upfront payment required — pay after your consultation is completed.",
      data: {
        appointment: populated,
        bill: null,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "This time slot is already booked. Please choose another available slot.",
      });
    }
    return next(error);
  }
};

/**
 * GET /api/v1/appointments/my
 * Lists appointments for the authenticated patient.
 */
export const getMyAppointments = async (req, res, next) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const appointments = await Appointment.find({ patientId: patient._id })
      .populate({
        path: "doctorId",
        select: "specialization consultationFee qualifications userId",
        populate: { path: "userId", select: "name" },
      })
      .populate("hospitalId", "name address contact")
      .populate("departmentId", "name code")
      .sort({ appointmentDate: -1, createdAt: -1 })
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
 * PATCH /api/v1/appointments/:id/cancel
 * Cancels a Scheduled appointment owned by the authenticated patient.
 */
export const cancelMyAppointment = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointment ID.",
      });
    }
    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const appointment = await Appointment.findOne({
      _id: req.params.id,
      patientId: patient._id,
    });

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (appointment.status !== "Scheduled") {
      return res.status(400).json({
        success: false,
        message: `Cannot cancel an appointment with status '${appointment.status}'.`,
      });
    }

    appointment.status = "Cancelled";
    appointment.cancellationReason =
      req.body?.reason || "Cancelled by patient";
    appointment.cancelledBy = req.user.userId;
    await appointment.save();

    await Bill.updateMany(
      { appointmentId: appointment._id, status: { $in: ["Unpaid", "Payment Due"] } },
      { $set: { status: "Cancelled" } }
    );

    await logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: "APPOINTMENT_CANCELLED",
      resourceType: "Appointment",
      resourceId: appointment._id,
      departmentId: appointment.departmentId,
      outcome: "Success",
      ipAddress: req.ip,
      details: { bookingCode: appointment.bookingCode },
    });

    return res.status(200).json({
      success: true,
      message: "Appointment cancelled successfully.",
      data: appointment,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/v1/appointments/:id/reschedule
 * Reschedules a Scheduled appointment owned by the authenticated patient.
 */
export const rescheduleMyAppointment = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointment ID.",
      });
    }
    const { appointmentDate, timeSlot } = req.body;
    if (!appointmentDate || !timeSlot) {
      return res.status(400).json({
        success: false,
        message: "appointmentDate and timeSlot are required.",
      });
    }

    const normalizedDate = new Date(`${appointmentDate}T00:00:00.000Z`);
    if (Number.isNaN(normalizedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointmentDate. Use YYYY-MM-DD format.",
      });
    }

    const patient = await Patient.findOne({ userId: req.user.userId }).lean();
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient profile not found.",
      });
    }

    const appointment = await Appointment.findOne({
      _id: req.params.id,
      patientId: patient._id,
    });

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (appointment.status !== "Scheduled") {
      return res.status(400).json({
        success: false,
        message: `Cannot reschedule an appointment with status '${appointment.status}'.`,
      });
    }

    appointment.appointmentDate = normalizedDate;
    appointment.timeSlot = String(timeSlot).trim();
    await appointment.save();

    await dispatchNotification({
      userId: req.user.userId,
      title: "Appointment Rescheduled",
      message: `Booking ${appointment.bookingCode} moved to ${appointmentDate} at ${appointment.timeSlot}.`,
      type: "appointment_rescheduled",
      channels: ["in_app", "email"],
      metadata: { appointmentId: appointment._id.toString() },
    });

    return res.status(200).json({
      success: true,
      message: "Appointment rescheduled successfully.",
      data: appointment,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "The selected new time slot is already booked.",
      });
    }
    return next(error);
  }
};
