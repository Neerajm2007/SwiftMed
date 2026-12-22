import { useState } from "react";
import { Download, Share2 } from "lucide-react";
import {
  buildNormalizedPrescriptionData,
  downloadPrescriptionPdf,
  sharePrescriptionPdf,
} from "../utils/prescriptionUtils";

/**
 * Professional Hospital / Clinic Grade A4 Digital Prescription Document.
 * Automatically populated from saved database records — never uses hardcoded clinical details.
 */
export default function PrescriptionDocument({
  prescription,
  consultation,
  patient,
  doctor,
  appointment,
  showActions = true,
}) {
  const [actionMsg, setActionMsg] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyAction, setBusyAction] = useState("");

  const d = buildNormalizedPrescriptionData({
    prescription,
    consultation,
    patient,
    doctor,
    appointment,
  });

  const handleDownloadPdf = () => {
    setActionMsg("");
    setActionError("");
    setBusyAction("download");
    try {
      const { filename } = downloadPrescriptionPdf(d);
      setActionMsg(`Downloaded "${filename}".`);
    } catch (err) {
      setActionError(err?.message || "Could not generate prescription PDF.");
    } finally {
      setBusyAction("");
    }
  };

  const handleSharePdf = async () => {
    setActionMsg("");
    setActionError("");
    setBusyAction("share");
    try {
      const res = await sharePrescriptionPdf(d);
      if (res?.message && !res.cancelled) {
        setActionMsg(res.message);
      }
    } catch (err) {
      setActionError(err?.message || "Could not share prescription PDF.");
    } finally {
      setBusyAction("");
    }
  };

  const hasVitals = Boolean(
    d.vitals?.bp || d.vitals?.temp || d.vitals?.pulse || d.vitals?.spo2
  );

  return (
    <article className="rx-print-sheet bg-white text-[#172B4D] rounded-lg border border-[#D0E2F7] shadow-sm overflow-hidden">
      {/* Top Action Bar (hidden when printing) */}
      {showActions && (
        <div className="no-print px-5 py-3 bg-[#F0F7FF] border-b border-[#D0E2F7] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-label-md text-[#00315F] font-semibold">
              {d.prescriptionNumber}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={handleSharePdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-[#1976D2] bg-white text-[#1976D2] hover:bg-[#EBF1FF] font-label text-label-md disabled:opacity-60"
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
                <span>{busyAction === "share" ? "Preparing..." : "Share Prescription"}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#1976D2] text-white hover:bg-[#005FAF] font-label text-label-md disabled:opacity-60"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{busyAction === "download" ? "Generating..." : "Download PDF"}</span>
              </button>
            </div>
          </div>
          {actionMsg && (
            <p className="text-label-sm text-[#166534] font-medium">{actionMsg}</p>
          )}
          {actionError && (
            <p className="text-label-sm text-[#b91c1c] font-medium">{actionError}</p>
          )}
        </div>
      )}

      {/* A4 Prescription Sheet Body */}
      <div className="p-6 sm:p-8 space-y-5">
        {/* 1. Header: SwiftMed + Hospital + Doctor */}
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b-[3px] border-[#1976D2]">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-[#1976D2] text-white flex items-center justify-center shrink-0">
                <svg
                  viewBox="0 0 24 24"
                  className="w-6 h-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                </svg>
              </div>
              <div>
                <h2 className="font-headline text-xl font-bold text-[#00315F] leading-tight">
                  SwiftMed
                </h2>
                <p className="text-[11px] font-semibold tracking-wider uppercase text-[#1976D2]">
                  Smart Healthcare &amp; Digital Prescription
                </p>
              </div>
            </div>
            <div className="text-[12.5px] text-[#414E66] leading-snug space-y-0.5">
              <p className="font-semibold text-[#172B4D]">
                {d.hospitalName}
                {d.departmentName ? ` • ${d.departmentName}` : ""}
              </p>
              <p>{d.hospitalAddress}</p>
              {(d.hospitalPhone || d.hospitalEmail) && (
                <p>
                  {[
                    d.hospitalPhone ? `Tel: ${d.hospitalPhone}` : "",
                    d.hospitalEmail || "",
                  ]
                    .filter(Boolean)
                    .join(" | ")}
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right text-[12.5px] text-[#414E66] leading-snug space-y-0.5">
            <p className="font-headline text-base font-bold text-[#00315F]">
              {d.doctorName}
            </p>
            {d.doctorQualifications && <p>{d.doctorQualifications}</p>}
            <p className="font-semibold text-[#1976D2]">
              {d.doctorSpecialization}
            </p>
            <p>
              Reg. No: <strong className="text-[#172B4D]">{d.doctorRegNumber}</strong>
            </p>
          </div>
        </header>

        {/* 2. Prescription Metadata Bar */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-2.5 rounded-md bg-[#F0F7FF] border border-[#D0E2F7]">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#52627A]">
              Prescription ID
            </p>
            <p className="font-mono text-[12px] font-bold text-[#00315F]">
              {d.prescriptionNumber}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#52627A]">
              Issue Date
            </p>
            <p className="font-mono text-[12px] font-semibold text-[#172B4D]">
              {d.issueDate}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#52627A]">
              Issue Time (IST)
            </p>
            <p className="font-mono text-[12px] font-semibold text-[#172B4D]">
              {d.issueTime}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#52627A]">
              Appointment Ref
            </p>
            <p className="font-mono text-[12px] font-semibold text-[#172B4D]">
              {d.bookingCode}
            </p>
          </div>
        </section>

        {/* 3. Patient Information Grid */}
        <section className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3 px-4 py-3 rounded-md border border-[#DDE5F0] break-inside-avoid">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Patient Full Name
            </p>
            <p className="text-[13px] font-semibold text-[#0F172A]">
              {d.patientName}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Age / Gender
            </p>
            <p className="text-[13px] font-semibold text-[#0F172A]">
              {d.patientAge} / {d.patientGender}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Date of Birth
            </p>
            <p className="text-[13px] font-semibold text-[#0F172A]">
              {d.patientDob}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Blood Group
            </p>
            <p className="text-[13px] font-semibold text-[#0F172A]">
              {d.patientBloodGroup}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Patient ID
            </p>
            <p className="font-mono text-[12.5px] font-semibold text-[#0F172A]">
              {d.patientId}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Contact Number
            </p>
            <p className="font-mono text-[12.5px] font-semibold text-[#0F172A]">
              {d.patientPhone}
            </p>
          </div>
        </section>

        {/* Vitals Strip (when recorded) */}
        {hasVitals && (
          <section className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-2 bg-[#F8FAFC] border-l-[3px] border-[#14B8A6] text-[12.5px] break-inside-avoid">
            {d.vitals.bp && (
              <span>
                <strong className="text-[#414E66]">BP:</strong> {d.vitals.bp}
              </span>
            )}
            {d.vitals.temp && (
              <span>
                <strong className="text-[#414E66]">Temp:</strong> {d.vitals.temp}
              </span>
            )}
            {d.vitals.pulse && (
              <span>
                <strong className="text-[#414E66]">Pulse:</strong> {d.vitals.pulse}
              </span>
            )}
            {d.vitals.spo2 && (
              <span>
                <strong className="text-[#414E66]">SpO2:</strong> {d.vitals.spo2}
              </span>
            )}
          </section>
        )}

        {/* 4. Consultation Details */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-[12.5px] break-inside-avoid">
          <div>
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1976D2] border-b border-[#DDE5F0] pb-1 mb-1">
              Chief Complaints
            </h3>
            <p className="text-[#1E293B] whitespace-pre-wrap">
              {d.chiefComplaints || "Not recorded"}
            </p>
          </div>
          <div>
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1976D2] border-b border-[#DDE5F0] pb-1 mb-1">
              Symptoms
            </h3>
            <p className="text-[#1E293B] whitespace-pre-wrap">
              {d.symptoms || "Not recorded"}
            </p>
          </div>
          <div>
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1976D2] border-b border-[#DDE5F0] pb-1 mb-1">
              Clinical Observations
            </h3>
            <p className="text-[#1E293B] whitespace-pre-wrap">
              {d.observations || "Not recorded"}
            </p>
          </div>
          <div>
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1976D2] border-b border-[#DDE5F0] pb-1 mb-1">
              Investigations Suggested
            </h3>
            <p className="text-[#1E293B]">
              {d.testsAdvised.length > 0
                ? d.testsAdvised.join(", ")
                : "None advised"}
            </p>
          </div>
          <div className="sm:col-span-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1976D2] border-b border-[#DDE5F0] pb-1 mb-1">
              Diagnosis
            </h3>
            <p className="text-[#0F172A] font-semibold whitespace-pre-wrap">
              {d.diagnosis || "Not recorded"}
            </p>
          </div>
        </section>

        {/* 5. Rx Medication Table */}
        <section className="space-y-2">
          <div className="flex items-baseline gap-2">
            <span
              className="text-3xl font-bold text-[#1976D2] leading-none"
              style={{ fontFamily: "Georgia, serif" }}
              aria-hidden="true"
            >
              R<sub>x</sub>
            </span>
            <h3 className="text-[12px] font-bold uppercase tracking-wider text-[#00315F]">
              Prescribed Medications
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[12.5px]">
              <thead className="print:table-header-group">
                <tr className="bg-[#EBF1FF] text-[#00315F] text-[11px] uppercase tracking-wide">
                  <th className="border border-[#C9D8EB] px-2.5 py-2 text-center w-9">
                    #
                  </th>
                  <th className="border border-[#C9D8EB] px-3 py-2 text-left">
                    Medicine Name
                  </th>
                  <th className="border border-[#C9D8EB] px-3 py-2 text-left">
                    Dosage
                  </th>
                  <th className="border border-[#C9D8EB] px-3 py-2 text-left w-24">
                    Duration
                  </th>
                  <th className="border border-[#C9D8EB] px-3 py-2 text-left w-32">
                    Quantity / Measure
                  </th>
                  <th className="border border-[#C9D8EB] px-3 py-2 text-left">
                    Instructions
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.medications.length > 0 ? (
                  d.medications.map((med, idx) => (
                    <tr key={idx} className="align-top break-inside-avoid">
                      <td className="border border-[#DDE5F0] px-2.5 py-2.5 text-center font-semibold text-[#475569]">
                        {idx + 1}
                      </td>
                      <td className="border border-[#DDE5F0] px-3 py-2.5 font-semibold text-[#0F172A]">
                        {med.name}
                      </td>
                      <td className="border border-[#DDE5F0] px-3 py-2.5">
                        <div>{med.dosage}</div>
                        <div className="text-[11px] text-[#475569]">
                          {med.frequency}
                          {med.timing ? ` • ${med.timing}` : ""}
                        </div>
                      </td>
                      <td className="border border-[#DDE5F0] px-3 py-2.5 whitespace-nowrap">
                        {med.durationDays
                          ? `${med.durationDays} day${Number(med.durationDays) === 1 ? "" : "s"}`
                          : "—"}
                      </td>
                      <td className="border border-[#DDE5F0] px-3 py-2.5">
                        {med.quantity || "—"}
                      </td>
                      <td className="border border-[#DDE5F0] px-3 py-2.5 text-[#334155]">
                        {med.instructions || med.timing || "As directed"}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={6}
                      className="border border-[#DDE5F0] px-3 py-4 text-center text-[#64748B]"
                    >
                      No medications recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 6. Remarks & Follow-up */}
        <section className="grid grid-cols-1 sm:grid-cols-12 gap-4 text-[12.5px] break-inside-avoid">
          <div className="sm:col-span-7">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1976D2] border-b border-[#DDE5F0] pb-1 mb-1">
              Doctor&apos;s Remarks
            </h3>
            <p className="text-[#1E293B] whitespace-pre-wrap">
              {d.remarks || "No additional remarks."}
            </p>
          </div>
          <div className="sm:col-span-5 p-3 rounded-md bg-[#F8FBFF] border border-[#D0E2F7]">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1976D2] border-b border-[#C9D8EB] pb-1 mb-1.5">
              Follow-Up Schedule
            </h3>
            <p className="text-[#1E293B]">
              <strong>Date:</strong> {d.followUpDate || "Not specified"}
            </p>
            <p className="text-[#1E293B]">
              <strong>Time:</strong> {d.followUpTime || "Not specified"}
            </p>
          </div>
        </section>

        {/* 7. Signature & Computer-Generated Footer */}
        <footer className="pt-8 space-y-4 break-inside-avoid">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="text-[11px] text-[#64748B]">
              Prescription ID:{" "}
              <strong className="font-mono text-[#0F172A]">
                {d.prescriptionNumber}
              </strong>
            </div>
            <div className="w-60 sm:text-right border-t border-[#414E66] pt-1.5 text-[11.5px] text-[#334155]">
              <p className="font-bold text-[#00315F]">{d.doctorName}</p>
              <p>{d.doctorSpecialization}</p>
              <p>Reg. No: {d.doctorRegNumber}</p>
              <p className="text-[10px] text-[#64748B] mt-0.5">
                Authorized Doctor Signature
              </p>
            </div>
          </div>

          <div className="border-t border-[#DDE5F0] pt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[10.5px] text-[#64748B]">
            <span>
              Computer-generated digital prescription issued via SwiftMed •
              Valid without physical stamp where permitted.
            </span>
            <span>
              Issued: {d.issueDate}, {d.issueTime}
            </span>
          </div>
        </footer>
      </div>
    </article>
  );
}
