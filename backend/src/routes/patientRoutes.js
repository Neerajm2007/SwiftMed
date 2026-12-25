import { Router } from "express";
import {
  addEmergencyContact,
  deleteEmergencyContact,
  getEmergencyContacts,
  getMyMedicalHistory,
  getPatientProfile,
  updateEmergencyContact,
  updatePatientProfile,
} from "../controllers/clinicalController.js";
import {
  authenticateJWT,
  authorizeRoles,
} from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticateJWT, authorizeRoles("patient"));

router.get("/profile", getPatientProfile);
router.patch("/profile", updatePatientProfile);
router.get("/medical-history", getMyMedicalHistory);
router.get("/emergency-contacts", getEmergencyContacts);
router.post("/emergency-contacts", addEmergencyContact);
router.patch("/emergency-contacts/:contactId", updateEmergencyContact);
router.delete("/emergency-contacts/:contactId", deleteEmergencyContact);

export default router;
