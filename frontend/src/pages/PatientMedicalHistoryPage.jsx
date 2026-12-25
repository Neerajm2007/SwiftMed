import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Calendar,
  Download,
  FileText,
  Pill,
  Stethoscope,
  Upload,
} from "lucide-react";
import PatientLayout from "../layouts/PatientLayout";
import {
  downloadAuthorizedMedicalRecordApi,
  getMyMedicalHistoryApi,
} from "../services/api";
import { formatIstDate } from "../utils/prescriptionUtils";

export default function PatientMedicalHistoryPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("timeline");

  useEffect(() => {
    getMyMedicalHistoryApi()
      .then((res) => setData(res.data || null))
      .catch((err) =>
        setError(
          err?.response?.data?.message || "Could not load your medical history."
        )
      )
      .finally(() => setLoading(false));
  }, []);

  const handleDownload = async (rec) => {
    try {
      await downloadAuthorizedMedicalRecordApi(rec._id, rec.originalName);
    } catch {
      setError("Could not download this medical report.");
    }
  };

  const p = data?.patient;
  const mh = p?.medicalHistory || {};

  return (
    <PatientLayout title="My Medical History">
      <div className="flex flex-col gap-6">
        {error && (
          <div className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-body-md text-on-surface-variant">
            Loading your medical history...
          </p>
        ) : (
          <>
            {/* Summary Health Profile */}
            <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-headline text-title-lg text-on-surface">
                    {p?.name || "Patient"}
                  </h2>
                  <p className="font-mono text-label-sm text-primary">
                    {p?.patientCode}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/patient/records"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary text-on-primary text-label-md"
                  >
                    <Upload className="w-4 h-4" />
                    Upload Report
                  </Link>
                  <Link
                    to="/patient/prescriptions"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-primary text-primary text-label-md hover:bg-primary-container"
                  >
                    <Pill className="w-4 h-4" />
                    View Prescriptions
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-outline-variant text-label-md">
                <div>
                  <p className="text-on-surface-variant">Allergies</p>
                  <p className="font-label text-on-surface mt-0.5">
                    {(mh.allergies || []).join(", ") || "None recorded"}
                  </p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Existing Conditions</p>
                  <p className="font-label text-on-surface mt-0.5">
                    {(mh.chronicConditions || []).join(", ") || "None recorded"}
                  </p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Current Medications</p>
                  <p className="font-label text-on-surface mt-0.5">
                    {(mh.medications || []).join(", ") || "None recorded"}
                  </p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Previous Surgeries</p>
                  <p className="font-label text-on-surface mt-0.5">
                    {(mh.surgeries || []).join(", ") || "None recorded"}
                  </p>
                </div>
              </div>
            </section>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2">
              {[
                { id: "timeline", label: "Timeline" },
                { id: "diagnoses", label: "Diagnoses" },
                { id: "prescriptions", label: "Prescriptions" },
                { id: "reports", label: "Reports" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-4 py-1.5 rounded-full font-label text-label-md ${
                    activeTab === t.id
                      ? "bg-primary text-on-primary"
                      : "bg-surface text-on-surface-variant border border-outline-variant hover:border-primary"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-3">
              {activeTab === "timeline" &&
                ((data?.timeline || []).length === 0 ? (
                  <p className="text-body-md text-on-surface-variant">
                    No medical history recorded yet.
                  </p>
                ) : (
                  data.timeline.map((item) => (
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
                      <span className="text-label-sm text-on-surface-variant shrink-0">
                        {formatIstDate(item.date)}
                      </span>
                    </div>
                  ))
                ))}

              {activeTab === "diagnoses" &&
                ((data?.consultations || []).length === 0 ? (
                  <p className="text-body-md text-on-surface-variant">
                    No doctor diagnoses recorded yet.
                  </p>
                ) : (
                  data.consultations.map((c) => (
                    <div
                      key={c._id}
                      className="p-4 rounded-lg bg-surface-container-low border border-outline-variant space-y-1"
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
                        {c.observations || c.chiefComplaints}
                      </p>
                    </div>
                  ))
                ))}

              {activeTab === "prescriptions" &&
                ((data?.prescriptions || []).length === 0 ? (
                  <p className="text-body-md text-on-surface-variant">
                    No prescriptions available yet.
                  </p>
                ) : (
                  data.prescriptions.map((rx) => (
                    <div
                      key={rx._id}
                      className="p-4 rounded-lg bg-surface-container-low border border-outline-variant space-y-1"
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
                      <p className="text-body-md text-on-surface">
                        {(rx.medications || [])
                          .map((m) => `${m.name} (${m.dosage}, ${m.frequency})`)
                          .join(", ")}
                      </p>
                      {rx.followUpDate && (
                        <p className="text-label-sm text-primary">
                          Follow-up: {formatIstDate(rx.followUpDate)}
                          {rx.followUpTime ? ` at ${rx.followUpTime}` : ""}
                        </p>
                      )}
                    </div>
                  ))
                ))}

              {activeTab === "reports" &&
                ((data?.medicalRecords || []).length === 0 ? (
                  <p className="text-body-md text-on-surface-variant">
                    No medical reports uploaded yet.
                  </p>
                ) : (
                  data.medicalRecords.map((rec) => (
                    <div
                      key={rec._id}
                      className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-label text-label-lg text-on-surface">
                          {rec.title}
                        </p>
                        <p className="text-label-sm text-on-surface-variant">
                          {rec.recordType} &middot; {rec.originalName} &middot;{" "}
                          {formatIstDate(rec.uploadedAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownload(rec)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary text-on-primary text-label-md"
                      >
                        <Download className="w-4 h-4" />
                        Download
                      </button>
                    </div>
                  ))
                ))}
            </section>
          </>
        )}
      </div>
    </PatientLayout>
  );
}
