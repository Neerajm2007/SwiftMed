import { Router } from "express";
import {
  createPrescription,
  getDoctorAppointmentById,
  getDoctorAppointments,
  getDoctorPatientHistory,
  getDoctorPatients,
  getDoctorProfile,
  saveConsultation,
  updateAppointmentPatientDetails,
  updateAppointmentStatus,
  updateDoctorAvailability,
  updatePrescription,
} from "../controllers/doctorController.js";
import {
  authenticateJWT,
  authorizeRoles,
} from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticateJWT, authorizeRoles("doctor"));

router.get("/profile", getDoctorProfile);
router.patch("/availability", updateDoctorAvailability);
router.get("/patients", getDoctorPatients);
router.get("/patients/:patientId/history", getDoctorPatientHistory);
router.get("/appointments", getDoctorAppointments);
router.get("/appointments/:id", getDoctorAppointmentById);
router.patch("/appointments/:id/patient-details", updateAppointmentPatientDetails);
router.patch("/appointments/:id/status", updateAppointmentStatus);
router.post("/appointments/:id/consultation", saveConsultation);
router.post("/appointments/:id/prescription", createPrescription);
router.patch("/appointments/:id/prescription", updatePrescription);

export default router;
