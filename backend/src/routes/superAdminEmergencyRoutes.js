import { Router } from "express";
import {
  assignDriverToAmbulance,
  createAmbulanceRecord,
  createAssignment,
  createDriverRecord,
  deleteOrDeactivateAmbulance,
  getEmergencyManagementSummary,
  getSuperAdminEmergencyDetail,
  listAmbulances,
  listAssignments,
  listDrivers,
  listSuperAdminEmergencies,
  reassignAssignment,
  recordDriverResponse,
  toggleDriverStatus,
  updateAmbulanceRecord,
  updateDriverRecord,
  updateSuperAdminEmergencyStatus,
} from "../controllers/emergencyManagementController.js";

const router = Router();

// Summary KPIs
router.get("/summary", getEmergencyManagementSummary);

// Ambulances
router.get("/ambulances", listAmbulances);
router.post("/ambulances", createAmbulanceRecord);
router.patch("/ambulances/:id", updateAmbulanceRecord);
router.delete("/ambulances/:id", deleteOrDeactivateAmbulance);

// Drivers
router.get("/drivers", listDrivers);
router.post("/drivers", createDriverRecord);
router.patch("/drivers/:id", updateDriverRecord);
router.patch("/drivers/:id/status", toggleDriverStatus);
router.patch("/drivers/:id/assign-ambulance", assignDriverToAmbulance);

// Emergency Requests
router.get("/emergencies", listSuperAdminEmergencies);
router.get("/emergencies/:id", getSuperAdminEmergencyDetail);
router.patch("/emergencies/:id/status", updateSuperAdminEmergencyStatus);

// Assignments
router.get("/assignments", listAssignments);
router.post("/assignments", createAssignment);
router.post("/assignments/:id/reassign", reassignAssignment);
router.patch("/assignments/:id/driver-response", recordDriverResponse);

export default router;
