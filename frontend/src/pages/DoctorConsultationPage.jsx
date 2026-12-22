import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import DoctorLayout from "../layouts/DoctorLayout";
import PrescriptionDocument from "../components/PrescriptionDocument";
import {
  createDoctorPrescriptionApi,
  getDoctorAppointmentByIdApi,
  saveDoctorConsultationApi,
  updateDoctorAppointmentPatientDetailsApi,
  updateDoctorPrescriptionApi,
} from "../services/api";
import { calculateAgeFromDob, formatIstDate } from "../utils/prescriptionUtils";

let nextMedKey = 1;
const createEmptyMed = () => ({
  _key: `med-${nextMedKey++}`,
  name: "",
  dosage: "",
  frequency: "",
  timing: "After Food",
  durationDays: 5,
  quantity: "",
  instructions: "",
});

const mapExistingMed = (m) => ({
  _key: `med-${nextMedKey++}`,
  name: m?.name || "",
  dosage: m?.dosage || "",
  frequency: m?.frequency || "",
  timing: m?.timing || "After Food",
  durationDays: m?.durationDays ?? 5,
  quantity: m?.quantity || "",
  instructions: m?.instructions || "",
});

const toDateInputValue = (dateVal) => {
  if (!dateVal) return "";
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
};

export default function DoctorConsultationPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const isViewMode = searchParams.get("mode") === "view";
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Consultation form state
  const [bp, setBp] = useState("");
  const [temp, setTemp] = useState("");
  const [pulse, setPulse] = useState("");
  const [spo2, setSpo2] = useState("");
  const [chiefComplaints, setChiefComplaints] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [observations, setObservations] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [savingConsult, setSavingConsult] = useState(false);

  // Prescription form state (dynamic array of medicines with stable keys)
  const [medications, setMedications] = useState(() => [createEmptyMed()]);
  const [testsAdvised, setTestsAdvised] = useState("");
  const [remarks, setRemarks] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpTime, setFollowUpTime] = useState("");
  const [savingRx, setSavingRx] = useState(false);
  const [isEditingRx, setIsEditingRx] = useState(false);

  // Editable patient details state (saved per appointment in patientSnapshot)
  const [isEditingPatient, setIsEditingPatient] = useState(false);
  const [savingPatient, setSavingPatient] = useState(false);
  const [patientForm, setPatientForm] = useState({
    fullName: "",
    age: "",
    gender: "",
    bloodGroup: "",
    dob: "",
    phone: "",
    patientCode: "",
    allergies: "",
    chronicConditions: "",
  });

  const loadAppointment = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await getDoctorAppointmentByIdApi(id);
      const payload = res.data;
      setData(payload);

      if (payload?.consultation) {
        setBp(payload.consultation.vitals?.bp || "");
        setTemp(payload.consultation.vitals?.temp || "");
        setPulse(payload.consultation.vitals?.pulse || "");
        setSpo2(payload.consultation.vitals?.spo2 || "");
        setChiefComplaints(payload.consultation.chiefComplaints || "");
        setSymptoms(payload.consultation.symptoms || "");
        setObservations(payload.consultation.observations || "");
        setDiagnosis(payload.consultation.diagnosis || "");
      } else if (payload?.appointment?.reason) {
        setChiefComplaints(payload.appointment.reason);
      }
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Could not load appointment details."
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadAppointment();
  }, [loadAppointment]);

  const handleSaveConsultation = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setSavingConsult(true);
    try {
      await saveDoctorConsultationApi(id, {
        vitals: { bp, temp, pulse, spo2 },
        chiefComplaints,
        symptoms,
        observations,
        diagnosis,
      });
      setSuccessMsg("Consultation details saved.");
      await loadAppointment();
    } catch (err) {
      setError(
        err?.response?.data?.message || "Failed to save consultation."
      );
    } finally {
      setSavingConsult(false);
    }
  };

  const updateMed = (key, field, value) => {
    setMedications((prev) =>
      prev.map((m) => (m._key === key ? { ...m, [field]: value } : m))
    );
  };

  const addMedicine = () => {
    setMedications((prev) => [...prev, createEmptyMed()]);
  };

  const removeMed = (key) => {
    setMedications((prev) =>
      prev.length <= 1 ? prev : prev.filter((m) => m._key !== key)
    );
  };

  const handleStartEditRx = (rx) => {
    if (!rx) return;
    setError("");
    setSuccessMsg("");
    const mapped =
      Array.isArray(rx.medications) && rx.medications.length > 0
        ? rx.medications.map(mapExistingMed)
        : [createEmptyMed()];
    setMedications(mapped);
    setTestsAdvised(
      Array.isArray(rx.testsAdvised) ? rx.testsAdvised.join(", ") : ""
    );
    setRemarks(rx.remarks || "");
    setFollowUpDate(toDateInputValue(rx.followUpDate));
    setFollowUpTime(rx.followUpTime || "");
    setIsEditingRx(true);
  };

  const handleCancelEditRx = () => {
    setIsEditingRx(false);
    setError("");
  };

  const validateAndBuildPayload = () => {
    if (!Array.isArray(medications) || medications.length === 0) {
      return { error: "Please add at least one medicine." };
    }

    const cleanedMeds = [];
    for (let i = 0; i < medications.length; i += 1) {
      const m = medications[i];
      const num = i + 1;
      const name = String(m.name || "").trim();
      const dosage = String(m.dosage || "").trim();
      const frequency = String(m.frequency || "").trim();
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

      cleanedMeds.push({
        name,
        dosage,
        frequency,
        timing: String(m.timing || "").trim() || undefined,
        durationDays: Math.floor(durationDays),
        quantity: String(m.quantity || "").trim() || undefined,
        instructions: String(m.instructions || "").trim() || undefined,
      });
    }

    const tests = testsAdvised
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    return {
      payload: {
        medications: cleanedMeds,
        testsAdvised: tests,
        remarks: remarks.trim() || undefined,
        followUpDate: followUpDate || undefined,
        followUpTime: followUpTime || undefined,
      },
    };
  };

  const handleSavePrescription = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    const { payload, error: validationError } = validateAndBuildPayload();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSavingRx(true);
    try {
      if (isEditingRx && data?.prescription) {
        await updateDoctorPrescriptionApi(id, payload);
        setIsEditingRx(false);
        setSuccessMsg(
          `Prescription ${data.prescription.prescriptionNumber} updated with ${payload.medications.length} medicine(s).`
        );
      } else {
        await createDoctorPrescriptionApi(id, payload);
        setSuccessMsg(
          `Digital prescription generated with ${payload.medications.length} medicine(s) and appointment completed.`
        );
      }
      await loadAppointment();
    } catch (err) {
      setError(
        err?.response?.data?.message || "Failed to save prescription."
      );
    } finally {
      setSavingRx(false);
    }
  };

  const appointment = data?.appointment;
  const patient = appointment?.patientId;
  const snap = appointment?.patientSnapshot;
  const doctor = data?.doctor;
  const consultation = data?.consultation;
  const existingRx = data?.prescription;
  const bill = data?.bill;
  const payment = data?.payment;
  const isDemoPayment =
    payment?.gatewayProvider === "DEMO" || payment?.paymentMode === "DEMO";
  const isPaid =
    appointment?.paymentStatus === "Successful" || bill?.status === "Paid";
  const paymentAmount =
    bill?.totalAmount ?? payment?.amount ?? appointment?.consultationFee ?? 0;
  const showRxForm = !isViewMode && (!existingRx || isEditingRx);

  const displayName = snap?.fullName || patient?.userId?.name || "";
  const displayGender = snap?.gender || patient?.gender || "";
  const displayBloodGroup = snap?.bloodGroup || patient?.bloodGroup || "";
  const displayDob = snap?.dob || patient?.dob || null;
  const displayPhone = snap?.phone || patient?.userId?.phone || "";
  const displayPatientCode =
    snap?.patientCode ||
    (patient?._id ? `PAT-${String(patient._id).slice(-6).toUpperCase()}` : "");
  const displayAllergies =
    Array.isArray(snap?.allergies) && snap.updatedAt
      ? snap.allergies
      : patient?.medicalHistory?.allergies || [];
  const displayChronic =
    Array.isArray(snap?.chronicConditions) && snap.updatedAt
      ? snap.chronicConditions
      : patient?.medicalHistory?.chronicConditions || [];

  const computedAge = calculateAgeFromDob(
    displayDob,
    existingRx?.issuedAt || new Date()
  );
  const displayAgeLabel =
    snap?.age !== undefined && snap?.age !== null
      ? `${snap.age} yrs`
      : computedAge || "";

  const handleOpenEditPatient = () => {
    setError("");
    setSuccessMsg("");
    setPatientForm({
      fullName: displayName,
      age:
        snap?.age !== undefined && snap?.age !== null
          ? String(snap.age)
          : computedAge
          ? String(computedAge).replace(/\D/g, "")
          : "",
      gender: displayGender,
      bloodGroup: displayBloodGroup,
      dob: toDateInputValue(displayDob),
      phone: displayPhone,
      patientCode: displayPatientCode,
      allergies: displayAllergies.join(", "),
      chronicConditions: displayChronic.join(", "),
    });
    setIsEditingPatient(true);
  };

  const handleSavePatientDetails = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    const cleanName = patientForm.fullName.trim();
    if (!cleanName) {
      setError("Patient full name is required.");
      return;
    }
    if (patientForm.age !== "") {
      const n = Number(patientForm.age);
      if (!Number.isFinite(n) || n < 0 || n > 150) {
        setError("Age must be a valid number between 0 and 150.");
        return;
      }
    }
    if (
      patientForm.phone.trim() &&
      !/^[0-9+\-\s]{7,20}$/.test(patientForm.phone.trim())
    ) {
      setError("Please enter a valid phone number.");
      return;
    }

    setSavingPatient(true);
    try {
      await updateDoctorAppointmentPatientDetailsApi(id, {
        fullName: cleanName,
        age: patientForm.age === "" ? undefined : Number(patientForm.age),
        gender: patientForm.gender,
        bloodGroup: patientForm.bloodGroup,
        dob: patientForm.dob || undefined,
        phone: patientForm.phone.trim(),
        patientCode: patientForm.patientCode.trim(),
        allergies: patientForm.allergies,
        chronicConditions: patientForm.chronicConditions,
      });
      setIsEditingPatient(false);
      setSuccessMsg("Patient details saved to this appointment.");
      await loadAppointment();
    } catch (err) {
      setError(
        err?.response?.data?.message || "Failed to save patient details."
      );
    } finally {
      setSavingPatient(false);
    }
  };

  return (
    <DoctorLayout
      title={isViewMode ? "Appointment Details" : "Consultation & Prescription"}
    >
      <div className="mb-4 no-print">
        <Link
          to="/doctor/dashboard"
          className="inline-flex items-center gap-1.5 font-label text-label-lg text-primary hover:underline"
        >
          <span className="material-symbols-outlined text-lg" aria-hidden="true">
            arrow_back
          </span>
          Back to Doctor Dashboard
        </Link>
      </div>

      {loading ? (
        <p className="text-body-md text-on-surface-variant">
          Loading patient consultation...
        </p>
      ) : error && !appointment ? (
        <div className="rounded-lg bg-emergency-container text-on-emergency-container p-6 text-body-md">
          {error}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start no-print">
            {/* Left Pane: Patient Snapshot (Editable per appointment) */}
            <aside className="lg:col-span-4 bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-md">
                  {appointment?.bookingCode}
                </span>
                {!isViewMode && !isEditingPatient && (
                  <button
                    type="button"
                    onClick={handleOpenEditPatient}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-md border border-primary text-primary font-label text-label-sm hover:bg-primary-container"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Edit Patient Details
                  </button>
                )}
              </div>

              {isEditingPatient ? (
                <form
                  onSubmit={handleSavePatientDetails}
                  className="flex flex-col gap-3"
                >
                  <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                    Full Name *
                    <input
                      type="text"
                      required
                      value={patientForm.fullName}
                      onChange={(e) =>
                        setPatientForm({ ...patientForm, fullName: e.target.value })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                      Age
                      <input
                        type="number"
                        min="0"
                        max="150"
                        value={patientForm.age}
                        onChange={(e) =>
                          setPatientForm({ ...patientForm, age: e.target.value })
                        }
                        className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                      Gender
                      <select
                        value={patientForm.gender}
                        onChange={(e) =>
                          setPatientForm({ ...patientForm, gender: e.target.value })
                        }
                        className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                      >
                        <option value="">Select</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                      Blood Group
                      <select
                        value={patientForm.bloodGroup}
                        onChange={(e) =>
                          setPatientForm({
                            ...patientForm,
                            bloodGroup: e.target.value,
                          })
                        }
                        className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                      >
                        <option value="">Select</option>
                        {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(
                          (bg) => (
                            <option key={bg} value={bg}>
                              {bg}
                            </option>
                          )
                        )}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                      Date of Birth
                      <input
                        type="date"
                        value={patientForm.dob}
                        onChange={(e) =>
                          setPatientForm({ ...patientForm, dob: e.target.value })
                        }
                        className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                    Phone Number
                    <input
                      type="text"
                      value={patientForm.phone}
                      onChange={(e) =>
                        setPatientForm({ ...patientForm, phone: e.target.value })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface font-mono"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                    Patient ID
                    <input
                      type="text"
                      placeholder="e.g. PAT-123456"
                      value={patientForm.patientCode}
                      onChange={(e) =>
                        setPatientForm({
                          ...patientForm,
                          patientCode: e.target.value,
                        })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface font-mono"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                    Allergies (comma-separated)
                    <input
                      type="text"
                      placeholder="e.g. Penicillin, Dust"
                      value={patientForm.allergies}
                      onChange={(e) =>
                        setPatientForm({
                          ...patientForm,
                          allergies: e.target.value,
                        })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-label-sm text-on-surface-variant">
                    Chronic Conditions (comma-separated)
                    <input
                      type="text"
                      placeholder="e.g. Diabetes, Hypertension"
                      value={patientForm.chronicConditions}
                      onChange={(e) =>
                        setPatientForm({
                          ...patientForm,
                          chronicConditions: e.target.value,
                        })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                    />
                  </label>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingPatient}
                      className="flex-1 py-2 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover disabled:opacity-60"
                    >
                      {savingPatient ? "Saving..." : "Save Changes"}
                    </button>
                    <button
                      type="button"
                      disabled={savingPatient}
                      onClick={() => setIsEditingPatient(false)}
                      className="px-4 py-2 rounded-md border border-outline-variant font-label text-label-md hover:bg-surface-container-low"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div>
                    <h2 className="font-headline text-title-lg text-on-surface mt-1">
                      {displayName || "Patient Account Removed"}
                    </h2>
                    {!patient && !snap?.fullName && (
                      <p className="text-label-sm text-emergency mt-1">
                        The patient profile linked to this appointment is no
                        longer in the database. Use &ldquo;Edit Patient
                        Details&rdquo; to enter details manually.
                      </p>
                    )}
                    {snap?.updatedAt && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-accent-container text-on-accent-container text-[11px] font-label">
                        Manually updated by doctor
                      </span>
                    )}
                    <p className="font-body text-body-md text-on-surface-variant mt-1">
                      {displayAgeLabel || "Age N/A"} &bull;{" "}
                      {displayGender || "N/A"} &bull; Blood Group:{" "}
                      {displayBloodGroup || "N/A"}
                    </p>
                    <p className="text-label-md text-on-surface-variant">
                      DOB: {displayDob ? formatIstDate(displayDob) : "Not available"}
                    </p>
                    <p className="font-mono text-mono-md text-on-surface-variant">
                      Phone: {displayPhone || "Not available"}
                    </p>
                    <p className="font-mono text-label-sm text-outline">
                      Patient ID: {displayPatientCode || "Not available"}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-outline-variant space-y-2 text-body-md text-on-surface-variant">
                    <p>
                      <strong>Allergies:</strong>{" "}
                      {displayAllergies.join(", ") || "None"}
                    </p>
                    <p>
                      <strong>Chronic Conditions:</strong>{" "}
                      {displayChronic.join(", ") || "None"}
                    </p>
                    <p>
                      <strong>Visit Reason:</strong>{" "}
                      {appointment?.reason || "General consultation"}
                    </p>
                    {patient?.guardian?.name && (
                      <p>
                        <strong>Guardian:</strong> {patient.guardian.name} (
                        {patient.guardian.phone})
                      </p>
                    )}
                  </div>
                </>
              )}
            </aside>

            {/* Right Pane: Consultation & Prescription Forms */}
            <div className="lg:col-span-8 flex flex-col gap-6">
              {error && (
                <div
                  role="alert"
                  className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md"
                >
                  {error}
                </div>
              )}
              {successMsg && (
                <div
                  role="status"
                  className="rounded-md bg-accent-container text-on-accent-container px-4 py-3 text-body-md"
                >
                  {successMsg}
                </div>
              )}

              {/* Payment Status Summary (View Mode / Completed) */}
              {(isViewMode || appointment?.status === "Completed") && (
                <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="font-headline text-title-lg text-on-surface">
                      Payment Status
                    </h3>
                    <p className="font-body text-body-md text-on-surface-variant mt-1">
                      Amount:{" "}
                      <strong className="text-on-surface tabular-nums">
                        &#8377;{Number(paymentAmount).toLocaleString("en-IN")}
                      </strong>
                      {isDemoPayment ? " (Demo Payment)" : ""}
                      {bill?.billNumber ? ` · Bill: ${bill.billNumber}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
                      {appointment?.status || "Completed"}
                    </span>
                    <span
                      className={`px-3 py-1 rounded-full font-label text-label-sm ${
                        isPaid
                          ? "bg-accent-container text-on-accent-container"
                          : "bg-warning/15 text-warning"
                      }`}
                    >
                      {isPaid
                        ? "Paid"
                        : appointment?.paymentStatus || bill?.status || "Pending"}
                    </span>
                  </div>
                </section>
              )}

              {/* Consultation Details (Read-only in View Mode, Editable otherwise) */}
              {isViewMode ? (
                <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-4">
                  <h3 className="font-headline text-title-lg text-on-surface">
                    Consultation Details
                  </h3>
                  {consultation ? (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
                          <p className="font-label text-label-sm text-on-surface-variant">
                            BP
                          </p>
                          <p className="font-mono text-body-md text-on-surface mt-0.5">
                            {consultation.vitals?.bp || "N/A"}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
                          <p className="font-label text-label-sm text-on-surface-variant">
                            Temp
                          </p>
                          <p className="font-mono text-body-md text-on-surface mt-0.5">
                            {consultation.vitals?.temp || "N/A"}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
                          <p className="font-label text-label-sm text-on-surface-variant">
                            Pulse
                          </p>
                          <p className="font-mono text-body-md text-on-surface mt-0.5">
                            {consultation.vitals?.pulse || "N/A"}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
                          <p className="font-label text-label-sm text-on-surface-variant">
                            SpO2
                          </p>
                          <p className="font-mono text-body-md text-on-surface mt-0.5">
                            {consultation.vitals?.spo2 || "N/A"}
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-body-md text-on-surface-variant">
                        <div>
                          <p className="font-label text-label-md text-on-surface">
                            Chief Complaints
                          </p>
                          <p className="mt-0.5">
                            {consultation.chiefComplaints || "Not recorded"}
                          </p>
                        </div>
                        <div>
                          <p className="font-label text-label-md text-on-surface">
                            Diagnosis
                          </p>
                          <p className="mt-0.5">
                            {consultation.diagnosis || "Not recorded"}
                          </p>
                        </div>
                        <div>
                          <p className="font-label text-label-md text-on-surface">
                            Symptoms
                          </p>
                          <p className="mt-0.5">
                            {consultation.symptoms || "Not recorded"}
                          </p>
                        </div>
                        <div>
                          <p className="font-label text-label-md text-on-surface">
                            Clinical Observations
                          </p>
                          <p className="mt-0.5">
                            {consultation.observations || "Not recorded"}
                          </p>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-body-md text-on-surface-variant">
                      No consultation notes recorded for this appointment.
                    </p>
                  )}
                </section>
              ) : (
                <form
                  onSubmit={handleSaveConsultation}
                  className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-4"
                >
                <h3 className="font-headline text-title-lg text-on-surface">
                  1. Clinical Consultation &amp; Vitals
                </h3>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">BP</span>
                    <input
                      type="text"
                      value={bp}
                      onChange={(e) => setBp(e.target.value)}
                      placeholder="120/80"
                      className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">Temp</span>
                    <input
                      type="text"
                      value={temp}
                      onChange={(e) => setTemp(e.target.value)}
                      placeholder="98.6 F"
                      className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">Pulse</span>
                    <input
                      type="text"
                      value={pulse}
                      onChange={(e) => setPulse(e.target.value)}
                      placeholder="74 bpm"
                      className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">SpO2</span>
                    <input
                      type="text"
                      value={spo2}
                      onChange={(e) => setSpo2(e.target.value)}
                      placeholder="98%"
                      className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-lg">
                    Chief Complaints *
                  </span>
                  <input
                    type="text"
                    required
                    value={chiefComplaints}
                    onChange={(e) => setChiefComplaints(e.target.value)}
                    className="px-4 py-2.5 rounded-md border border-outline-variant text-body-md"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-lg">Symptoms</span>
                  <textarea
                    rows={2}
                    value={symptoms}
                    onChange={(e) => setSymptoms(e.target.value)}
                    placeholder="e.g. Fever for 2 days, headache, mild cough"
                    className="px-4 py-2.5 rounded-md border border-outline-variant text-body-md"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-lg">
                    Clinical Observations
                  </span>
                  <textarea
                    rows={2}
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    className="px-4 py-2.5 rounded-md border border-outline-variant text-body-md"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-lg">Diagnosis *</span>
                  <input
                    type="text"
                    required
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    className="px-4 py-2.5 rounded-md border border-outline-variant text-body-md"
                  />
                </label>

                <button
                  type="submit"
                  disabled={savingConsult}
                  className="self-start px-6 py-2.5 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg disabled:opacity-60"
                >
                  {savingConsult ? "Saving..." : "Save Consultation"}
                </button>
              </form>
              )}

              {/* Prescription Create / Edit Form */}
              {showRxForm && (
                <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-headline text-title-lg text-on-surface">
                      {isEditingRx
                        ? `2. Edit Prescription (${existingRx?.prescriptionNumber})`
                        : "2. Digital Prescription (Rx)"}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
                      {medications.length} medicine
                      {medications.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <form
                    onSubmit={handleSavePrescription}
                    className="flex flex-col gap-4"
                  >
                    <div className="space-y-3">
                      {medications.map((med, idx) => (
                        <div
                          key={med._key}
                          className="p-4 rounded-lg bg-surface-container-low border border-outline-variant space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-outline-variant/70">
                            <span className="font-label text-label-lg text-primary">
                              Medicine {idx + 1}
                            </span>
                            {medications.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeMed(med._key)}
                                aria-label={`Remove Medicine ${idx + 1}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emergency text-emergency hover:bg-emergency-container text-label-sm font-label"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <input
                              type="text"
                              required
                              placeholder="Medicine Name *"
                              aria-label={`Medicine ${idx + 1} Name`}
                              value={med.name}
                              onChange={(e) =>
                                updateMed(med._key, "name", e.target.value)
                              }
                              className="sm:col-span-2 px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                            />
                            <input
                              type="text"
                              required
                              placeholder="Dosage (e.g. 500mg) *"
                              aria-label={`Medicine ${idx + 1} Dosage`}
                              value={med.dosage}
                              onChange={(e) =>
                                updateMed(med._key, "dosage", e.target.value)
                              }
                              className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                            />
                            <input
                              type="text"
                              required
                              placeholder="Frequency (1-0-1) *"
                              aria-label={`Medicine ${idx + 1} Frequency`}
                              value={med.frequency}
                              onChange={(e) =>
                                updateMed(med._key, "frequency", e.target.value)
                              }
                              className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                            />
                            <input
                              type="number"
                              min={1}
                              required
                              placeholder="Duration (Days) *"
                              aria-label={`Medicine ${idx + 1} Duration Days`}
                              value={med.durationDays}
                              onChange={(e) =>
                                updateMed(
                                  med._key,
                                  "durationDays",
                                  e.target.value
                                )
                              }
                              className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                            />
                            <input
                              type="text"
                              placeholder="Quantity / Measure (e.g. 10 tablets)"
                              aria-label={`Medicine ${idx + 1} Quantity`}
                              value={med.quantity}
                              onChange={(e) =>
                                updateMed(med._key, "quantity", e.target.value)
                              }
                              className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                            />
                            <select
                              aria-label={`Medicine ${idx + 1} Timing`}
                              value={med.timing}
                              onChange={(e) =>
                                updateMed(med._key, "timing", e.target.value)
                              }
                              className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                            >
                              <option>After Food</option>
                              <option>Before Food</option>
                              <option>With Food</option>
                              <option>At Bedtime</option>
                              <option>As Needed (SOS)</option>
                            </select>
                            <input
                              type="text"
                              placeholder="Instructions"
                              aria-label={`Medicine ${idx + 1} Instructions`}
                              value={med.instructions}
                              onChange={(e) =>
                                updateMed(
                                  med._key,
                                  "instructions",
                                  e.target.value
                                )
                              }
                              className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                            />
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={addMedicine}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-md border border-dashed border-primary text-primary bg-primary-container/40 hover:bg-primary-container font-label text-label-md"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>Add Another Medicine</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-outline-variant">
                      <label className="flex flex-col gap-1 sm:col-span-2">
                        <span className="font-label text-label-md">
                          Investigations Suggested (comma-separated)
                        </span>
                        <input
                          type="text"
                          value={testsAdvised}
                          onChange={(e) => setTestsAdvised(e.target.value)}
                          placeholder="CBC, Blood Sugar, Lipid Profile"
                          className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                        />
                      </label>
                      <label className="flex flex-col gap-1 sm:col-span-2">
                        <span className="font-label text-label-md">
                          Doctor&apos;s Remarks
                        </span>
                        <textarea
                          rows={2}
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          placeholder="Rest, hydration, dietary advice..."
                          className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-label-md">
                          Follow-up Date
                        </span>
                        <input
                          type="date"
                          value={followUpDate}
                          onChange={(e) => setFollowUpDate(e.target.value)}
                          className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-label-md">
                          Follow-up Time (IST)
                        </span>
                        <input
                          type="time"
                          value={followUpTime}
                          onChange={(e) => setFollowUpTime(e.target.value)}
                          className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="submit"
                        disabled={savingRx || !data?.consultation}
                        className="px-6 py-2.5 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg disabled:opacity-60"
                      >
                        {savingRx
                          ? "Saving..."
                          : isEditingRx
                          ? "Save Prescription Changes"
                          : "Generate Prescription"}
                      </button>
                      {isEditingRx && (
                        <button
                          type="button"
                          onClick={handleCancelEditRx}
                          className="px-4 py-2.5 rounded-md border border-outline-variant text-on-surface font-label text-label-lg"
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>
                    {!data?.consultation && (
                      <p className="text-label-md text-warning">
                        Save consultation details first before generating a
                        prescription.
                      </p>
                    )}
                  </form>
                </section>
              )}
            </div>
          </div>

          {/* Issued Professional A4 Digital Prescription Preview */}
          {existingRx ? (
            <section className="space-y-3">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-headline text-title-lg text-on-surface">
                  Issued Digital Prescription ({existingRx.medications?.length || 0}{" "}
                  medicine{existingRx.medications?.length === 1 ? "" : "s"})
                </h3>
                {!isViewMode && !isEditingRx && (
                  <button
                    type="button"
                    onClick={() => handleStartEditRx(existingRx)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-primary text-primary hover:bg-primary-container font-label text-label-md"
                  >
                    <Pencil className="w-4 h-4" aria-hidden="true" />
                    <span>Edit Prescription</span>
                  </button>
                )}
              </div>
              <PrescriptionDocument
                prescription={existingRx}
                consultation={consultation}
                patient={patient}
                doctor={doctor}
                appointment={appointment}
              />
            </section>
          ) : (
            isViewMode && (
              <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm">
                <h3 className="font-headline text-title-lg text-on-surface">
                  Prescription
                </h3>
                <p className="font-body text-body-md text-on-surface-variant mt-1">
                  No prescription recorded for this appointment.
                </p>
              </section>
            )
          )}
        </div>
      )}
    </DoctorLayout>
  );
}
