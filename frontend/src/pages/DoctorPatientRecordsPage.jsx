import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  Download,
  FileText,
  Pill,
  Search,
  Stethoscope,
  User,
} from "lucide-react";
import DoctorLayout from "../layouts/DoctorLayout";
import {
  downloadAuthorizedMedicalRecordApi,
  getDoctorPatientHistoryApi,
  getDoctorPatientsApi,
} from "../services/api";
import { calculateAgeFromDob, formatIstDate } from "../utils/prescriptionUtils";

const TABS = [
  { id: "timeline", label: "Timeline" },
  { id: "appointments", label: "Appointments" },
  { id: "consultations", label: "Diagnoses & Notes" },
  { id: "prescriptions", label: "Prescriptions" },
  { id: "reports", label: "Medical Reports" },
];

export default function DoctorPatientRecordsPage() {
  const [patients, setPatients] = useState([]);
  const [search, setSearch] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState("");

  const [selectedId, setSelectedId] = useState("");
  const [history, setHistory] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [activeTab, setActiveTab] = useState("timeline");

  const loadPatients = useCallback(async (query = "") => {
    setLoadingList(true);
    setListError("");
    try {
      const res = await getDoctorPatientsApi(query);
      setPatients(res.data || []);
    } catch (err) {
      setListError(
        err?.response?.data?.message || "Could not load authorized patients."
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => loadPatients(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search, loadPatients]);

  const handleOpenPatient = async (patientId) => {
    setSelectedId(patientId);
    setActiveTab("timeline");
    setHistory(null);
    setHistoryError("");
    setLoadingHistory(true);
    try {
      const res = await getDoctorPatientHistoryApi(patientId);
      setHistory(res.data || null);
    } catch (err) {
      setHistoryError(
        err?.response?.data?.message ||
          "Could not load this patient's medical history."
      );
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleDownload = async (rec) => {
    try {
      await downloadAuthorizedMedicalRecordApi(rec._id, rec.originalName);
    } catch {
      setHistoryError("Could not download this medical report.");
    }
  };

  const p = history?.patient;
  const ageLabel =
    p?.age !== null && p?.age !== undefined
      ? `${p.age} yrs`
      : calculateAgeFromDob(p?.dob) || "Age N/A";

  return (
    <DoctorLayout title="Patient Records & Medical History">
      <div className="flex flex-col gap-6">
        {!selectedId ? (
          <>
            <section className="bg-surface rounded-xl border border-outline-variant p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-headline text-title-lg text-on-surface">
                  Authorized Patients
                </h2>
                <p className="font-body text-body-md text-on-surface-variant">
                  Only patients assigned to your care are shown here. Every
                  record view is audit-logged.
                </p>
              </div>
              <div className="relative w-full sm:w-80">
                <Search
                  className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by patient name or ID..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-md border border-outline-variant bg-surface font-body text-body-md focus:border-primary focus:outline-none"
                />
              </div>
            </section>

            {listError && (
              <div className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md">
                {listError}
              </div>
            )}

            {loadingList ? (
              <p className="text-body-md text-on-surface-variant">
                Loading authorized patient records...
              </p>
            ) : patients.length === 0 ? (
              <div className="bg-surface rounded-xl border border-outline-variant p-8 text-center text-body-md text-on-surface-variant">
                No matching authorized patients found.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {patients.map((pt) => (
                  <button
                    key={pt._id}
                    type="button"
                    onClick={() => handleOpenPatient(pt._id)}
                    className="text-left bg-surface rounded-xl border border-outline-variant p-5 shadow-sm hover:border-primary transition-colors flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-headline text-title-md text-on-surface">
                          {pt.name}
                        </p>
                        <p className="font-mono text-label-sm text-primary">
                          {pt.patientCode}
                        </p>
                      </div>
                      {pt.bloodGroup && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emergency-container text-on-emergency-container font-label text-label-sm">
                          {pt.bloodGroup}
                        </span>
                      )}
                    </div>
                    <p className="font-body text-label-md text-on-surface-variant">
                      {pt.gender || "Gender N/A"} &middot;{" "}
                      {pt.dob ? calculateAgeFromDob(pt.dob) : "Age N/A"}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1 text-label-sm">
                      <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container">
                        {pt.appointmentCount} visit
                        {pt.appointmentCount === 1 ? "" : "s"}
                      </span>
                      {pt.allergiesCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container">
                          {pt.allergiesCount} allerg
                          {pt.allergiesCount === 1 ? "y" : "ies"}
                        </span>
                      )}
                      {pt.chronicCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant">
                          {pt.chronicCount} condition
                          {pt.chronicCount === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-6">
            <button
              type="button"
              onClick={() => {
                setSelectedId("");
                setHistory(null);
              }}
              className="self-start inline-flex items-center gap-1.5 font-label text-label-lg text-primary hover:underline"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Back to Patient Records
            </button>

            {historyError && (
              <div className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md">
                {historyError}
              </div>
            )}

            {loadingHistory ? (
              <p className="text-body-md text-on-surface-variant">
                Loading patient medical history...
              </p>
            ) : (
              p && (
                <>
                  {/* Patient Profile Card */}
                  <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center">
                          <User className="w-7 h-7" aria-hidden="true" />
                        </div>
                        <div>
                          <h2 className="font-headline text-headline-sm text-on-surface">
                            {p.name}
                          </h2>
                          <p className="font-mono text-label-md text-primary">
                            {p.patientCode}
                          </p>
                          <p className="font-body text-body-md text-on-surface-variant">
                            {ageLabel} &middot; {p.gender || "N/A"} &middot;
                            Blood Group: {p.bloodGroup || "N/A"}
                            {p.phone ? ` · ${p.phone}` : ""}
                          </p>
                        </div>
                      </div>
                      {history?.appointments?.[0]?._id && (
                        <Link
                          to={`/doctor/appointments/${history.appointments[0]._id}`}
                          className="px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md"
                        >
                          Open Latest Appointment
                        </Link>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-outline-variant text-label-md">
                      <div>
                        <p className="text-on-surface-variant">Allergies</p>
                        <p className="font-label text-on-surface mt-0.5">
                          {p.medicalHistory.allergies.join(", ") || "None"}
                        </p>
                      </div>
                      <div>
                        <p className="text-on-surface-variant">
                          Chronic Conditions
                        </p>
                        <p className="font-label text-on-surface mt-0.5">
                          {p.medicalHistory.chronicConditions.join(", ") ||
                            "None"}
                        </p>
                      </div>
                      <div>
                        <p className="text-on-surface-variant">
                          Previous Surgeries
                        </p>
                        <p className="font-label text-on-surface mt-0.5">
                          {p.medicalHistory.surgeries.join(", ") || "None"}
                        </p>
                      </div>
                      <div>
                        <p className="text-on-surface-variant">
                          Current Medications
                        </p>
                        <p className="font-label text-on-surface mt-0.5">
                          {p.medicalHistory.medications.join(", ") || "None"}
                        </p>
                      </div>
                    </div>
                    {p.medicalHistory.familyHistory && (
                      <p className="text-label-md text-on-surface-variant">
                        <strong>Family History:</strong>{" "}
                        {p.medicalHistory.familyHistory}
                      </p>
                    )}
                  </section>

                  {/* Tabs */}
                  <div className="flex flex-wrap gap-2">
                    {TABS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id)}
                        className={`px-4 py-1.5 rounded-full font-label text-label-md transition-colors ${
                          activeTab === t.id
                            ? "bg-primary text-on-primary"
                            : "bg-surface text-on-surface-variant border border-outline-variant hover:border-primary"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* Tab Panels */}
                  <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm">
                    {activeTab === "timeline" && (
                      <div className="space-y-4">
                        {(history.timeline || []).length === 0 ? (
                          <p className="text-body-md text-on-surface-variant">
                            No medical events recorded yet.
                          </p>
                        ) : (
                          history.timeline.map((item) => (
                            <div
                              key={item.id}
                              className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                            >
                              <div className="flex items-start gap-3">
                                <span className="mt-0.5 text-primary">
                                  {item.type === "appointment" && (
                                    <Calendar className="w-4 h-4" />
                                  )}
                                  {item.type === "consultation" && (
                                    <Stethoscope className="w-4 h-4" />
                                  )}
                                  {item.type === "prescription" && (
                                    <Pill className="w-4 h-4" />
                                  )}
                                  {item.type === "report" && (
                                    <FileText className="w-4 h-4" />
                                  )}
                                </span>
                                <div>
                                  <p className="font-label text-label-lg text-on-surface">
                                    {item.title}
                                  </p>
                                  <p className="text-label-sm text-on-surface-variant">
                                    {item.subtitle}
                                  </p>
                                  {item.details && (
                                    <p className="text-body-md text-on-surface mt-1">
                                      {item.details}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-label-sm text-on-surface-variant">
                                  {formatIstDate(item.date)}
                                </span>
                                {item.type === "report" && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDownload({
                                        _id: item.recordId,
                                        originalName: item.originalName,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-primary text-primary text-label-sm hover:bg-primary-container"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    Download
                                  </button>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {activeTab === "appointments" && (
                      <div className="space-y-3">
                        {(history.appointments || []).length === 0 ? (
                          <p className="text-body-md text-on-surface-variant">
                            No appointments found.
                          </p>
                        ) : (
                          history.appointments.map((a) => (
                            <div
                              key={a._id}
                              className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-3"
                            >
                              <div>
                                <p className="font-label text-label-lg text-on-surface">
                                  {a.doctorId?.userId?.name || "Doctor"}{" "}
                                  <span className="font-mono text-label-sm text-primary">
                                    {a.bookingCode}
                                  </span>
                                </p>
                                <p className="text-label-sm text-on-surface-variant">
                                  {a.departmentId?.name} &middot;{" "}
                                  {a.hospitalId?.name} &middot;{" "}
                                  {formatIstDate(a.appointmentDate)} at{" "}
                                  {a.timeSlot}
                                </p>
                              </div>
                              <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
                                {a.status}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {activeTab === "consultations" && (
                      <div className="space-y-3">
                        {(history.consultations || []).length === 0 ? (
                          <p className="text-body-md text-on-surface-variant">
                            No consultation records recorded yet.
                          </p>
                        ) : (
                          history.consultations.map((c) => (
                            <div
                              key={c._id}
                              className="p-4 rounded-lg bg-surface-container-low border border-outline-variant space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-label text-label-lg text-on-surface">
                                  {c.diagnosis}
                                </p>
                                <span className="text-label-sm text-on-surface-variant">
                                  {formatIstDate(c.consultedAt)} &middot;{" "}
                                  {c.doctorId?.userId?.name || "Doctor"}
                                </span>
                              </div>
                              <p className="text-body-md text-on-surface-variant">
                                <strong>Complaints:</strong>{" "}
                                {c.chiefComplaints}
                              </p>
                              {c.symptoms && (
                                <p className="text-body-md text-on-surface-variant">
                                  <strong>Symptoms:</strong> {c.symptoms}
                                </p>
                              )}
                              {c.observations && (
                                <p className="text-body-md text-on-surface-variant">
                                  <strong>Observations:</strong>{" "}
                                  {c.observations}
                                </p>
                              )}
                              {c.revisionHistory?.length > 0 && (
                                <p className="text-label-sm text-primary">
                                  Revision history preserved:{" "}
                                  {c.revisionHistory.length} prior version
                                  {c.revisionHistory.length === 1 ? "" : "s"}
                                </p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {activeTab === "prescriptions" && (
                      <div className="space-y-3">
                        {(history.prescriptions || []).length === 0 ? (
                          <p className="text-body-md text-on-surface-variant">
                            No prescriptions issued yet.
                          </p>
                        ) : (
                          history.prescriptions.map((rx) => (
                            <div
                              key={rx._id}
                              className="p-4 rounded-lg bg-surface-container-low border border-outline-variant space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-mono text-label-lg text-primary">
                                  {rx.prescriptionNumber}
                                </p>
                                <span className="text-label-sm text-on-surface-variant">
                                  {formatIstDate(rx.issuedAt)} &middot;{" "}
                                  {rx.doctorId?.userId?.name || "Doctor"}
                                </span>
                              </div>
                              <ul className="list-disc list-inside text-body-md text-on-surface space-y-0.5">
                                {(rx.medications || []).map((m, idx) => (
                                  <li key={idx}>
                                    <strong>{m.name}</strong> — {m.dosage},{" "}
                                    {m.frequency}, {m.durationDays} days
                                    {m.instructions ? ` (${m.instructions})` : ""}
                                  </li>
                                ))}
                              </ul>
                              {rx.followUpDate && (
                                <p className="text-label-sm text-primary">
                                  Follow-up: {formatIstDate(rx.followUpDate)}
                                  {rx.followUpTime ? ` at ${rx.followUpTime}` : ""}
                                </p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {activeTab === "reports" && (
                      <div className="space-y-3">
                        {(history.medicalRecords || []).length === 0 ? (
                          <p className="text-body-md text-on-surface-variant">
                            No medical reports uploaded by this patient yet.
                          </p>
                        ) : (
                          history.medicalRecords.map((rec) => (
                            <div
                              key={rec._id}
                              className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-3"
                            >
                              <div>
                                <p className="font-label text-label-lg text-on-surface">
                                  {rec.title}
                                </p>
                                <p className="text-label-sm text-on-surface-variant">
                                  {rec.recordType} &middot; {rec.originalName}{" "}
                                  &middot; {formatIstDate(rec.uploadedAt)}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDownload(rec)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary text-on-primary text-label-md hover:bg-primary-hover"
                              >
                                <Download className="w-4 h-4" />
                                Download Report
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </section>
                </>
              )
            )}
          </div>
        )}
      </div>
    </DoctorLayout>
  );
}
