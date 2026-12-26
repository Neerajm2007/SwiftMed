import axios from "axios";

const TOKEN_KEY = "swiftmed_token";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api/v1",
  timeout: 25000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Use sessionStorage so multiple browser tabs (Patient, Doctor, Dept Admin, Super Admin)
// maintain independent sessions and never overwrite or log out each other.
export const getStoredToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setStoredToken = (token) => sessionStorage.setItem(TOKEN_KEY, token);
export const clearStoredToken = () => sessionStorage.removeItem(TOKEN_KEY);

// Health
export const checkBackendHealth = async () => {
  const { data } = await api.get("/health");
  return data;
};

// Authentication
export const registerPatientApi = async (payload) => {
  const { data } = await api.post("/auth/register/patient", payload);
  return data;
};

export const registerDoctorApi = async (payload) => {
  const { data } = await api.post("/auth/register/doctor", payload);
  return data;
};

export const loginUserApi = async (payload) => {
  const { data } = await api.post("/auth/login", payload);
  return data;
};

export const getCurrentUserApi = async () => {
  const { data } = await api.get("/auth/me");
  return data;
};

// Public Discovery
export const getHospitalsApi = async (params = {}) => {
  const { data } = await api.get("/hospitals", { params });
  return data;
};

export const getDepartmentsApi = async () => {
  const { data } = await api.get("/departments");
  return data;
};

export const getSpecializationsApi = async () => {
  const { data } = await api.get("/specializations");
  return data;
};

export const getDoctorsApi = async (params = {}) => {
  const { data } = await api.get("/doctors", { params });
  return data;
};

export const getDoctorSlotsApi = async (doctorId, date) => {
  const { data } = await api.get(`/doctors/${doctorId}/slots`, {
    params: { date },
  });
  return data;
};

// Patient Appointments
export const createAppointmentApi = async (payload) => {
  const { data } = await api.post("/appointments", payload);
  return data;
};

export const getMyAppointmentsApi = async () => {
  const { data } = await api.get("/appointments/my");
  return data;
};

export const cancelAppointmentApi = async (appointmentId, reason) => {
  const { data } = await api.patch(`/appointments/${appointmentId}/cancel`, {
    reason,
  });
  return data;
};

export const rescheduleAppointmentApi = async (appointmentId, payload) => {
  const { data } = await api.patch(
    `/appointments/${appointmentId}/reschedule`,
    payload
  );
  return data;
};

// Patient Prescriptions, Medical Records & Profile
export const getMyPrescriptionsApi = async () => {
  const { data } = await api.get("/prescriptions/my");
  return data;
};

export const getMyMedicalRecordsApi = async () => {
  const { data } = await api.get("/medical-records/my");
  return data;
};

export const uploadMedicalRecordApi = async (payload) => {
  const { data } = await api.post("/medical-records", payload);
  return data;
};

export const downloadMedicalRecordApi = async (recordId) => {
  const response = await api.get(`/medical-records/${recordId}/download`, {
    responseType: "blob",
  });
  return response;
};

export const getPatientProfileApi = async () => {
  const { data } = await api.get("/patients/profile");
  return data;
};

export const updatePatientProfileApi = async (payload) => {
  const { data } = await api.patch("/patients/profile", payload);
  return data;
};

export const getEmergencyContactsApi = async () => {
  const { data } = await api.get("/patients/emergency-contacts");
  return data;
};

export const addEmergencyContactApi = async (payload) => {
  const { data } = await api.post("/patients/emergency-contacts", payload);
  return data;
};

export const updateEmergencyContactApi = async (contactId, payload) => {
  const { data } = await api.patch(
    `/patients/emergency-contacts/${contactId}`,
    payload
  );
  return data;
};

export const deleteEmergencyContactApi = async (contactId) => {
  const { data } = await api.delete(`/patients/emergency-contacts/${contactId}`);
  return data;
};

// Doctor Portal
export const getDoctorProfileApi = async () => {
  const { data } = await api.get("/doctor/profile");
  return data;
};

export const updateDoctorAvailabilityApi = async (payload) => {
  const { data } = await api.patch("/doctor/availability", payload);
  return data;
};

export const getDoctorAppointmentsApi = async () => {
  const { data } = await api.get("/doctor/appointments");
  return data;
};

export const getDoctorPatientsApi = async (search = "") => {
  const { data } = await api.get("/doctor/patients", {
    params: search ? { search } : {},
  });
  return data;
};

export const getDoctorPatientHistoryApi = async (patientId) => {
  const { data } = await api.get(`/doctor/patients/${patientId}/history`);
  return data;
};

export const getMyMedicalHistoryApi = async () => {
  const { data } = await api.get("/patients/medical-history");
  return data;
};

export const downloadAuthorizedMedicalRecordApi = async (
  recordId,
  originalName = "medical-report"
) => {
  const res = await api.get(`/medical-records/${recordId}/download`, {
    responseType: "blob",
  });
  const blobUrl = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = originalName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
};

export const getDoctorAppointmentByIdApi = async (appointmentId) => {
  const { data } = await api.get(`/doctor/appointments/${appointmentId}`);
  return data;
};

export const updateDoctorAppointmentStatusApi = async (appointmentId, payload) => {
  const { data } = await api.patch(
    `/doctor/appointments/${appointmentId}/status`,
    payload
  );
  return data;
};

export const updateDoctorAppointmentPatientDetailsApi = async (
  appointmentId,
  payload
) => {
  const { data } = await api.patch(
    `/doctor/appointments/${appointmentId}/patient-details`,
    payload
  );
  return data;
};

export const saveDoctorConsultationApi = async (appointmentId, payload) => {
  const { data } = await api.post(
    `/doctor/appointments/${appointmentId}/consultation`,
    payload
  );
  return data;
};

export const createDoctorPrescriptionApi = async (appointmentId, payload) => {
  const { data } = await api.post(
    `/doctor/appointments/${appointmentId}/prescription`,
    payload
  );
  return data;
};

export const updateDoctorPrescriptionApi = async (appointmentId, payload) => {
  const { data } = await api.patch(
    `/doctor/appointments/${appointmentId}/prescription`,
    payload
  );
  return data;
};

// Department Admin Portal
export const getDeptDashboardApi = async () => {
  const { data } = await api.get("/department-admin/dashboard");
  return data;
};

export const getDeptDoctorsApi = async () => {
  const { data } = await api.get("/department-admin/doctors");
  return data;
};

export const addDeptDoctorApi = async (payload) => {
  const { data } = await api.post("/department-admin/doctors", payload);
  return data;
};

export const updateDeptDoctorApi = async (doctorId, payload) => {
  const { data } = await api.patch(`/department-admin/doctors/${doctorId}`, payload);
  return data;
};

export const toggleDeptDoctorStatusApi = async (doctorId, isActive) => {
  const { data } = await api.patch(
    `/department-admin/doctors/${doctorId}/status`,
    { isActive }
  );
  return data;
};

export const deleteDeptDoctorApi = async (doctorId) => {
  const { data } = await api.delete(`/department-admin/doctors/${doctorId}`);
  return data;
};

export const getDeptAppointmentsApi = async () => {
  const { data } = await api.get("/department-admin/appointments");
  return data;
};

export const updateDeptAppointmentStatusApi = async (appointmentId, payload) => {
  const { data } = await api.patch(
    `/department-admin/appointments/${appointmentId}/status`,
    payload
  );
  return data;
};

// Super Admin Portal
export const getSuperDashboardApi = async () => {
  const { data } = await api.get("/super-admin/dashboard");
  return data;
};

export const getSuperHospitalsApi = async () => {
  const { data } = await api.get("/super-admin/hospitals");
  return data;
};

export const createSuperHospitalApi = async (payload) => {
  const { data } = await api.post("/super-admin/hospitals", payload);
  return data;
};

export const getSuperDepartmentsApi = async () => {
  const { data } = await api.get("/super-admin/departments");
  return data;
};

export const createSuperDepartmentApi = async (payload) => {
  const { data } = await api.post("/super-admin/departments", payload);
  return data;
};

export const getSuperDeptAdminsApi = async () => {
  const { data } = await api.get("/super-admin/department-admins");
  return data;
};

export const createSuperDeptAdminApi = async (payload) => {
  const { data } = await api.post("/super-admin/department-admins", payload);
  return data;
};

export const toggleSuperDeptAdminStatusApi = async (id, isActive) => {
  const { data } = await api.patch(
    `/super-admin/department-admins/${id}/status`,
    { isActive }
  );
  return data;
};

export const getSuperDoctorsApi = async () => {
  const { data } = await api.get("/super-admin/doctors");
  return data;
};

export const createSuperDoctorApi = async (payload) => {
  const { data } = await api.post("/super-admin/doctors", payload);
  return data;
};

export const toggleSuperDoctorStatusApi = async (id, isActive) => {
  const { data } = await api.patch(`/super-admin/doctors/${id}/status`, {
    isActive,
  });
  return data;
};

export const getSuperAuditLogsApi = async () => {
  const { data } = await api.get("/super-admin/audit-logs");
  return data;
};

// Super Admin Emergency & Ambulance Management (super_admin only)
export const getSaEmergencySummaryApi = async () => {
  const { data } = await api.get("/super-admin/emergency-management/summary");
  return data;
};

export const getSaAmbulancesApi = async (params = {}) => {
  const { data } = await api.get("/super-admin/emergency-management/ambulances", {
    params,
  });
  return data;
};

export const createSaAmbulanceApi = async (payload) => {
  const { data } = await api.post(
    "/super-admin/emergency-management/ambulances",
    payload
  );
  return data;
};

export const updateSaAmbulanceApi = async (id, payload) => {
  const { data } = await api.patch(
    `/super-admin/emergency-management/ambulances/${id}`,
    payload
  );
  return data;
};

export const deleteSaAmbulanceApi = async (id, hard = false) => {
  const { data } = await api.delete(
    `/super-admin/emergency-management/ambulances/${id}`,
    { params: hard ? { hard: "true" } : {} }
  );
  return data;
};

export const getSaDriversApi = async (params = {}) => {
  const { data } = await api.get("/super-admin/emergency-management/drivers", {
    params,
  });
  return data;
};

export const createSaDriverApi = async (payload) => {
  const { data } = await api.post(
    "/super-admin/emergency-management/drivers",
    payload
  );
  return data;
};

export const updateSaDriverApi = async (id, payload) => {
  const { data } = await api.patch(
    `/super-admin/emergency-management/drivers/${id}`,
    payload
  );
  return data;
};

export const toggleSaDriverStatusApi = async (id, isActive) => {
  const { data } = await api.patch(
    `/super-admin/emergency-management/drivers/${id}/status`,
    { isActive }
  );
  return data;
};

export const assignSaDriverToAmbulanceApi = async (id, ambulanceId) => {
  const { data } = await api.patch(
    `/super-admin/emergency-management/drivers/${id}/assign-ambulance`,
    { ambulanceId }
  );
  return data;
};

export const getSaEmergenciesApi = async (params = {}) => {
  const { data } = await api.get("/super-admin/emergency-management/emergencies", {
    params,
  });
  return data;
};

export const getSaEmergencyDetailApi = async (id) => {
  const { data } = await api.get(
    `/super-admin/emergency-management/emergencies/${id}`
  );
  return data;
};

export const updateSaEmergencyStatusApi = async (id, status) => {
  const { data } = await api.patch(
    `/super-admin/emergency-management/emergencies/${id}/status`,
    { status }
  );
  return data;
};

export const getSaAssignmentsApi = async (params = {}) => {
  const { data } = await api.get("/super-admin/emergency-management/assignments", {
    params,
  });
  return data;
};

export const createSaAssignmentApi = async (payload) => {
  const { data } = await api.post(
    "/super-admin/emergency-management/assignments",
    payload
  );
  return data;
};

export const reassignSaAssignmentApi = async (id, payload) => {
  const { data } = await api.post(
    `/super-admin/emergency-management/assignments/${id}/reassign`,
    payload
  );
  return data;
};

export const recordSaDriverResponseApi = async (id, payload) => {
  const { data } = await api.patch(
    `/super-admin/emergency-management/assignments/${id}/driver-response`,
    payload
  );
  return data;
};

// Hospital & Room Management
export const getRoomAvailabilityApi = async (params = {}) => {
  const { data } = await api.get("/rooms/availability", { params });
  return data;
};

export const upsertRoomInventoryApi = async (payload) => {
  const { data } = await api.post("/rooms", payload);
  return data;
};

export const createRoomRequestApi = async (payload) => {
  const { data } = await api.post("/rooms/requests", payload);
  return data;
};

export const getMyRoomRequestsApi = async () => {
  const { data } = await api.get("/rooms/requests/my");
  return data;
};

export const getAdminRoomRequestsApi = async () => {
  const { data } = await api.get("/rooms/requests");
  return data;
};

export const reviewRoomRequestApi = async (requestId, payload) => {
  const { data } = await api.patch(`/rooms/requests/${requestId}/review`, payload);
  return data;
};

// Emergency & Ambulance
export const createEmergencyApi = async (payload) => {
  const { data } = await api.post("/emergencies", payload);
  return data;
};

export const trackEmergencyApi = async (code) => {
  const { data } = await api.get(`/emergencies/track/${encodeURIComponent(code)}`);
  return data;
};

export const updateEmergencyLocationApi = async (emergencyId, payload) => {
  const { data } = await api.patch(`/emergencies/${emergencyId}/location`, payload);
  return data;
};

export const stopEmergencyTrackingApi = async (emergencyId) => {
  const { data } = await api.patch(`/emergencies/${emergencyId}/stop-tracking`);
  return data;
};

export const getLiveTrackingApi = async (code, token = "") => {
  const qs = token ? `?token=${encodeURIComponent(token)}` : "";
  const { data } = await api.get(`/emergencies/live/${encodeURIComponent(code)}${qs}`);
  return data;
};

export const getMyEmergenciesApi = async () => {
  const { data } = await api.get("/emergencies/my");
  return data;
};

export const getAdminEmergenciesApi = async () => {
  const { data } = await api.get("/emergencies");
  return data;
};

export const assignAmbulanceApi = async (emergencyId, ambulanceId) => {
  const { data } = await api.patch(`/emergencies/${emergencyId}/assign-ambulance`, {
    ambulanceId,
  });
  return data;
};

export const updateEmergencyStatusApi = async (emergencyId, status) => {
  const { data } = await api.patch(`/emergencies/${emergencyId}/status`, {
    status,
  });
  return data;
};

export const getAmbulancesApi = async () => {
  const { data } = await api.get("/ambulances");
  return data;
};

export const createAmbulanceApi = async (payload) => {
  const { data } = await api.post("/ambulances", payload);
  return data;
};

// AI Healthcare Chatbot
export const sendChatbotMessageApi = async (payload) => {
  const { data } = await api.post("/chatbot/message", payload);
  return data;
};

export const getChatbotHistoryApi = async (sessionId) => {
  const { data } = await api.get(`/chatbot/history/${sessionId}`);
  return data;
};

// Billing & Post-Consultation Payments
export const getPaymentConfigApi = async () => {
  const { data } = await api.get("/payments/config");
  return data;
};

export const getMyBillingApi = async () => {
  const { data } = await api.get("/payments/my");
  return data;
};

export const processDemoPaymentApi = async (payload) => {
  const { data } = await api.post("/payments/demo", payload);
  return data;
};

export const createPaymentOrderApi = async (billId, paymentMethod) => {
  const { data } = await api.post("/payments/create-order", {
    billId,
    paymentMethod,
  });
  return data;
};

export const verifyPaymentApi = async (payload) => {
  const { data } = await api.post("/payments/verify", payload);
  return data;
};

export const recordPaymentFailureApi = async (payload) => {
  const { data } = await api.post("/payments/record-failure", payload);
  return data;
};

export const submitManualUpiPaymentApi = async (payload) => {
  const { data } = await api.post("/payments/upi-manual/submit", payload);
  return data;
};

export const getAdminUpiSubmissionsApi = async (status = "all") => {
  const { data } = await api.get("/payments/admin/upi-submissions", {
    params: { status },
  });
  return data;
};

export const verifyAdminUpiSubmissionApi = async (paymentId, payload) => {
  const { data } = await api.patch(
    `/payments/admin/upi-submissions/${paymentId}/verify`,
    payload
  );
  return data;
};

// Notifications
export const getMyNotificationsApi = async () => {
  const { data } = await api.get("/notifications/my");
  return data;
};

export const markNotificationReadApi = async (id) => {
  const { data } = await api.patch(`/notifications/${id}/read`);
  return data;
};

export const markAllNotificationsReadApi = async () => {
  const { data } = await api.patch("/notifications/read-all");
  return data;
};

export default api;
