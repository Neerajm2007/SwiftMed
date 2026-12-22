import { useEffect, useState } from "react";
import { Download, Eye, Printer, X } from "lucide-react";
import PatientLayout from "../layouts/PatientLayout";
import PrescriptionDocument from "../components/PrescriptionDocument";
import { getMyPrescriptionsApi } from "../services/api";
import {
  buildNormalizedPrescriptionData,
  exportPrescriptionPdf,
  formatIstDate,
  formatIstTime,
} from "../utils/prescriptionUtils";

export default function PatientPrescriptionsPage() {
  const [prescriptions, setPrescriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRx, setSelectedRx] = useState(null);

  useEffect(() => {
    getMyPrescriptionsApi()
      .then((res) => setPrescriptions(res.data || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <PatientLayout title="Digital Prescriptions">
      <div className="space-y-4">
        {loading ? (
          <p className="text-body-md text-on-surface-variant">
            Loading prescriptions...
          </p>
        ) : prescriptions.length === 0 ? (
          <div className="bg-surface rounded-xl border border-outline-variant p-8 text-center text-body-md text-on-surface-variant">
            No digital prescriptions issued yet.
          </div>
        ) : selectedRx ? (
          <div className="space-y-3">
            <div className="no-print flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSelectedRx(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-outline-variant bg-surface text-on-surface hover:bg-surface-container-low font-label text-label-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span>Back to All Prescriptions</span>
              </button>
            </div>
            <PrescriptionDocument prescription={selectedRx} />
          </div>
        ) : (
          prescriptions.map((rx) => {
            const d = buildNormalizedPrescriptionData({ prescription: rx });
            return (
              <article
                key={rx._id}
                className="bg-surface rounded-xl border border-outline-variant p-5 shadow-sm flex flex-col gap-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-outline-variant">
                  <div className="space-y-1">
                    <span className="font-mono text-mono-md font-semibold text-primary">
                      {d.prescriptionNumber}
                    </span>
                    <h2 className="font-headline text-title-lg text-on-surface">
                      {d.doctorName}{" "}
                      <span className="text-body-md font-normal text-on-surface-variant">
                        ({d.doctorSpecialization})
                      </span>
                    </h2>
                    <p className="text-body-md text-on-surface-variant">
                      {d.hospitalName}
                      {d.departmentName ? ` • ${d.departmentName}` : ""} &bull;
                      Issued: {formatIstDate(rx.issuedAt)},{" "}
                      {formatIstTime(rx.issuedAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRx(rx)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary-container text-on-primary-container hover:opacity-90 font-label text-label-md"
                    >
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportPrescriptionPdf(d)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-primary text-primary hover:bg-primary-container font-label text-label-md"
                    >
                      <Printer className="w-4 h-4" aria-hidden="true" />
                      <span>Print</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportPrescriptionPdf(d)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                      <span>Download PDF</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-6 gap-y-1 text-label-md text-on-surface-variant">
                  <span>
                    <strong>Patient:</strong> {d.patientName} ({d.patientAge},{" "}
                    {d.patientGender})
                  </span>
                  <span>
                    <strong>Diagnosis:</strong> {d.diagnosis || "Not recorded"}
                  </span>
                  <span>
                    <strong>Medicines:</strong> {d.medications.length}
                  </span>
                  {d.followUpDate && (
                    <span>
                      <strong>Follow-up:</strong> {d.followUpDate}
                      {d.followUpTime ? ` • ${d.followUpTime}` : ""}
                    </span>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </PatientLayout>
  );
}
