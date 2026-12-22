/**
 * Prescription formatting, automatic age calculation, IST timestamp formatting,
 * and direct binary A4 PDF generation, download & Web Share utilities.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

const IST_TIMEZONE = "Asia/Kolkata";

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Calculates patient age accurately from date of birth relative to a reference date
 * (such as the prescription's issuedAt timestamp). Returns null if DOB is missing/invalid.
 */
export const calculateAgeFromDob = (dob, referenceDate = new Date()) => {
  if (!dob) return null;
  const birth = new Date(dob);
  const ref = new Date(referenceDate || Date.now());
  if (Number.isNaN(birth.getTime()) || Number.isNaN(ref.getTime())) return null;
  if (birth > ref) return null;

  let years = ref.getFullYear() - birth.getFullYear();
  let months = ref.getMonth() - birth.getMonth();
  let days = ref.getDate() - birth.getDate();

  if (days < 0) {
    months -= 1;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  if (years < 0) return null;
  if (years === 0) {
    if (months === 0) {
      const diffDays = Math.max(
        0,
        Math.floor((ref.getTime() - birth.getTime()) / (1000 * 60 * 60 * 24))
      );
      return `${diffDays} day${diffDays === 1 ? "" : "s"}`;
    }
    return `${months} month${months === 1 ? "" : "s"}`;
  }
  return `${years} yr${years === 1 ? "" : "s"}`;
};

export const formatIstDate = (value) => {
  if (!value) return "Not available";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Not available";
  return d.toLocaleDateString("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export const formatIstTime = (value) => {
  if (!value) return "Not available";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Not available";
  return `${d.toLocaleTimeString("en-IN", {
    timeZone: IST_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })} IST`;
};

export const formatFollowUpTime = (timeStr) => {
  if (!timeStr || !String(timeStr).trim()) return "";
  const raw = String(timeStr).trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return raw;
  let hours = Number(match[1]);
  const minutes = match[2];
  if (hours < 0 || hours > 23) return raw;
  const suffix = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${String(hours).padStart(2, "0")}:${minutes} ${suffix} IST`;
};

export const formatHospitalAddress = (address) => {
  if (!address || typeof address !== "object") return "";
  return [
    address.street,
    address.city,
    address.district,
    address.state,
    address.pincode,
  ]
    .filter((p) => p && String(p).trim())
    .join(", ");
};

export const buildNormalizedPrescriptionData = ({
  prescription,
  consultation,
  patient,
  doctor,
  appointment,
}) => {
  const rx = prescription || {};
  const consult = consultation || (rx.consultationId && typeof rx.consultationId === "object" ? rx.consultationId : null);
  const pat = patient || (rx.patientId && typeof rx.patientId === "object" ? rx.patientId : null);
  const doc = doctor || (rx.doctorId && typeof rx.doctorId === "object" ? rx.doctorId : null);
  const appt = appointment || (rx.appointmentId && typeof rx.appointmentId === "object" ? rx.appointmentId : null);
  const hospital = doc?.hospitalId || appt?.hospitalId || null;
  const department = doc?.departmentId || appt?.departmentId || null;

  const issuedAt = rx.issuedAt || rx.createdAt || null;
  const snap = appt?.patientSnapshot && typeof appt.patientSnapshot === "object"
    ? appt.patientSnapshot
    : null;

  const dob = snap?.dob || pat?.dob || null;
  const computedAge = calculateAgeFromDob(dob, issuedAt || new Date());
  const snapshotAge =
    snap?.age !== undefined && snap?.age !== null && String(snap.age).trim() !== ""
      ? `${snap.age} yr${Number(snap.age) === 1 ? "" : "s"}`
      : null;

  const patientIdStr =
    (snap?.patientCode && String(snap.patientCode).trim()) ||
    (pat?._id ? `PAT-${String(pat._id).slice(-6).toUpperCase()}` : "Not available");

  return {
    prescriptionNumber: rx.prescriptionNumber || "Not available",
    bookingCode: appt?.bookingCode || "Not available",
    issuedAt,
    issueDate: formatIstDate(issuedAt),
    issueTime: formatIstTime(issuedAt),
    hospitalName: hospital?.name || "Not available",
    hospitalAddress: formatHospitalAddress(hospital?.address) || "Address not available",
    hospitalPhone: hospital?.contact?.phone || "",
    hospitalEmail: hospital?.contact?.email || "",
    departmentName: department?.name || "",
    doctorName: doc?.userId?.name || "Not available",
    doctorQualifications:
      Array.isArray(doc?.qualifications) && doc.qualifications.length > 0
        ? doc.qualifications.join(", ")
        : "",
    doctorSpecialization: doc?.specialization || "Not available",
    doctorRegNumber: doc?.registrationNumber || "Not available",
    patientName:
      (snap?.fullName && String(snap.fullName).trim()) ||
      pat?.userId?.name ||
      "Not available",
    patientAge: snapshotAge || computedAge || "Not available",
    patientGender:
      (snap?.gender && String(snap.gender).trim()) ||
      pat?.gender ||
      "Not available",
    patientDob: dob ? formatIstDate(dob) : "Not available",
    patientBloodGroup:
      (snap?.bloodGroup && String(snap.bloodGroup).trim()) ||
      pat?.bloodGroup ||
      "Not available",
    patientId: patientIdStr,
    patientPhone:
      (snap?.phone && String(snap.phone).trim()) ||
      pat?.userId?.phone ||
      "Not available",
    vitals: consult?.vitals || {},
    chiefComplaints: consult?.chiefComplaints || "",
    symptoms: consult?.symptoms || "",
    observations: consult?.observations || "",
    diagnosis: consult?.diagnosis || "",
    testsAdvised: Array.isArray(rx.testsAdvised) ? rx.testsAdvised.filter(Boolean) : [],
    medications: Array.isArray(rx.medications) ? rx.medications : [],
    remarks: rx.remarks || "",
    followUpDate: rx.followUpDate ? formatIstDate(rx.followUpDate) : "",
    followUpTime: formatFollowUpTime(rx.followUpTime),
  };
};

const sanitizeFilenamePart = (val, fallback) => {
  const cleaned = String(val || "")
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
};

export const getPrescriptionFilename = (d) => {
  const patientPart = sanitizeFilenamePart(d?.patientName, "Patient");
  const rxPart = sanitizeFilenamePart(d?.prescriptionNumber, "RX");
  return `SwiftMed_Prescription_${patientPart}_${rxPart}.pdf`;
};

/**
 * Generates a real, selectable-text A4 binary PDF using jsPDF + jspdf-autotable.
 * Works inside any browser or embedded webview without window.print() or print preview.
 */
export const buildPrescriptionPdfDoc = (d) => {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 14;

  const ensureSpace = (needed = 16) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage();
      y = 14;
    }
  };

  // --- 1. Header: SwiftMed Logo + Hospital + Doctor ---
  doc.setFillColor(25, 118, 210); // #1976D2
  doc.roundedRect(margin, y, 12, 12, 2, 2, "F");
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(1.2);
  doc.line(margin + 6, y + 2.8, margin + 6, y + 9.2);
  doc.line(margin + 2.8, y + 6, margin + 9.2, y + 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(0, 49, 95); // #00315F
  doc.text("SwiftMed", margin + 15, y + 6);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(25, 118, 210);
  doc.text("SMART HEALTHCARE & DIGITAL PRESCRIPTION", margin + 15, y + 10.5);

  // Doctor block (right-aligned)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(0, 49, 95);
  doc.text(d.doctorName || "Not available", pageWidth - margin, y + 4.5, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(65, 78, 102);
  let dy = y + 8.5;
  if (d.doctorQualifications) {
    doc.text(d.doctorQualifications, pageWidth - margin, dy, { align: "right" });
    dy += 4;
  }
  doc.setFont("helvetica", "bold");
  doc.setTextColor(25, 118, 210);
  doc.text(d.doctorSpecialization || "Not available", pageWidth - margin, dy, { align: "right" });
  dy += 4;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(65, 78, 102);
  doc.text(`Reg. No: ${d.doctorRegNumber || "Not available"}`, pageWidth - margin, dy, {
    align: "right",
  });

  // Hospital block (left)
  let hy = y + 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(23, 43, 77);
  const hospTitle = `${d.hospitalName || "Not available"}${
    d.departmentName ? ` • ${d.departmentName}` : ""
  }`;
  doc.text(hospTitle, margin, hy);
  hy += 4;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(65, 78, 102);
  const addrLines = doc.splitTextToSize(d.hospitalAddress || "Address not available", 105);
  doc.text(addrLines, margin, hy);
  hy += addrLines.length * 3.8;
  const contactLine = [
    d.hospitalPhone ? `Tel: ${d.hospitalPhone}` : "",
    d.hospitalEmail || "",
  ]
    .filter(Boolean)
    .join(" | ");
  if (contactLine) {
    doc.text(contactLine, margin, hy);
    hy += 4;
  }

  y = Math.max(hy, dy) + 3;
  doc.setDrawColor(25, 118, 210);
  doc.setLineWidth(0.9);
  doc.line(margin, y, pageWidth - margin, y);
  y += 4;

  // --- 2. Metadata Bar ---
  doc.setFillColor(240, 247, 255);
  doc.setDrawColor(208, 226, 247);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentWidth, 9, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(0, 49, 95);
  doc.text(`Rx ID: ${d.prescriptionNumber}`, margin + 3, y + 5.8);
  doc.text(`Appt: ${d.bookingCode}`, margin + 62, y + 5.8);
  doc.text(`Date: ${d.issueDate}  |  ${d.issueTime}`, pageWidth - margin - 3, y + 5.8, {
    align: "right",
  });
  y += 13;

  // --- 3. Patient Information Grid ---
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(208, 226, 247);
  doc.roundedRect(margin, y, contentWidth, 24, 1.5, 1.5, "FD");

  const drawField = (label, value, x, fy) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(95, 108, 128);
    doc.text(label.toUpperCase(), x, fy);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(23, 43, 77);
    doc.text(String(value || "Not available"), x, fy + 4.3);
  };

  drawField("Patient Name", d.patientName, margin + 4, y + 5.5);
  drawField("Age / Gender", `${d.patientAge} / ${d.patientGender}`, margin + 68, y + 5.5);
  drawField("Date of Birth", d.patientDob, margin + 126, y + 5.5);

  drawField("Blood Group", d.patientBloodGroup, margin + 4, y + 16);
  drawField("Patient ID", d.patientId, margin + 68, y + 16);
  drawField("Contact Number", d.patientPhone, margin + 126, y + 16);
  y += 29;

  // --- 4. Vitals & Clinical Details ---
  const vitalsParts = [
    d.vitals?.bp ? `BP: ${d.vitals.bp}` : "",
    d.vitals?.temp ? `Temp: ${d.vitals.temp}` : "",
    d.vitals?.pulse ? `Pulse: ${d.vitals.pulse}` : "",
    d.vitals?.spo2 ? `SpO2: ${d.vitals.spo2}` : "",
  ].filter(Boolean);

  const sectionLine = (label, text) => {
    if (!text) return;
    ensureSpace(12);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(0, 49, 95);
    doc.text(`${label}:`, margin, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(23, 43, 77);
    const wrapped = doc.splitTextToSize(String(text), contentWidth - 36);
    doc.text(wrapped, margin + 36, y);
    y += Math.max(wrapped.length * 4.3, 5.5) + 1.5;
  };

  if (vitalsParts.length > 0) sectionLine("Vitals", vitalsParts.join("   |   "));
  sectionLine("Chief Complaints", d.chiefComplaints);
  sectionLine("Symptoms", d.symptoms);
  sectionLine("Observations", d.observations);
  sectionLine("Diagnosis", d.diagnosis);
  if (Array.isArray(d.testsAdvised) && d.testsAdvised.length > 0) {
    sectionLine("Investigations", d.testsAdvised.join(", "));
  }
  y += 2;

  // --- 5. Rx Medications Table ---
  ensureSpace(24);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(25, 118, 210);
  doc.text("Rx — Prescribed Medications", margin, y);
  y += 3;

  const medRows = (d.medications || []).map((m, idx) => [
    String(idx + 1),
    m.name || "-",
    m.dosage || "-",
    [m.frequency, m.timing].filter(Boolean).join(" • ") || "-",
    m.durationDays ? `${m.durationDays} day(s)` : "-",
    m.quantity || "-",
    m.instructions || "-",
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["#", "Medicine", "Dosage", "Frequency", "Duration", "Qty", "Instructions"]],
    body:
      medRows.length > 0
        ? medRows
        : [["-", "No medications recorded", "-", "-", "-", "-", "-"]],
    styles: {
      fontSize: 8.5,
      cellPadding: 2.6,
      textColor: [23, 43, 77],
      lineColor: [208, 226, 247],
      lineWidth: 0.25,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [25, 118, 210],
      textColor: [255, 255, 255],
      fontStyle: "bold",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 8, halign: "center" },
      1: { cellWidth: 36, fontStyle: "bold" },
      2: { cellWidth: 22 },
      3: { cellWidth: 28 },
      4: { cellWidth: 20 },
      5: { cellWidth: 16 },
      6: { cellWidth: "auto" },
    },
  });

  y = (doc.lastAutoTable?.finalY || y) + 8;

  // --- 6. Remarks & Follow-up ---
  if (d.remarks) sectionLine("Doctor Remarks", d.remarks);
  if (d.followUpDate) {
    sectionLine(
      "Follow-up",
      `${d.followUpDate}${d.followUpTime ? ` at ${d.followUpTime}` : ""}`
    );
  }

  // --- 7. Doctor Signature Section ---
  ensureSpace(32);
  y = Math.max(y + 10, pageHeight - 46);
  const sigX = pageWidth - margin - 58;
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.4);
  doc.line(sigX, y, pageWidth - margin, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(0, 49, 95);
  doc.text(d.doctorName || "Authorized Doctor", pageWidth - margin, y + 4.5, {
    align: "right",
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(65, 78, 102);
  doc.text(
    `${d.doctorSpecialization || ""} | Reg: ${d.doctorRegNumber || "N/A"}`,
    pageWidth - margin,
    y + 8.5,
    { align: "right" }
  );
  doc.text("Authorized Digital Signature", pageWidth - margin, y + 12.5, {
    align: "right",
  });

  // --- 8. Footer on every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 134, 154);
    doc.text(
      `Computer-generated prescription by SwiftMed • Rx ID: ${d.prescriptionNumber} • Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: "center" }
    );
  }

  return doc;
};

/**
 * Directly downloads the prescription as a real .pdf file without opening window.print().
 */
export const downloadPrescriptionPdf = (normalizedData) => {
  if (!normalizedData) throw new Error("Prescription data is missing.");
  const doc = buildPrescriptionPdfDoc(normalizedData);
  const filename = getPrescriptionFilename(normalizedData);
  doc.save(filename);
  return { filename };
};

/**
 * Shares the generated PDF via Web Share API (file sharing) when supported.
 * Falls back to automatically downloading the PDF so the user can share it manually.
 */
export const sharePrescriptionPdf = async (normalizedData) => {
  if (!normalizedData) throw new Error("Prescription data is missing.");
  const doc = buildPrescriptionPdfDoc(normalizedData);
  const filename = getPrescriptionFilename(normalizedData);
  const blob = doc.output("blob");
  const file = new File([blob], filename, { type: "application/pdf" });

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: `SwiftMed Prescription (${normalizedData.prescriptionNumber})`,
        text: `Digital prescription for ${normalizedData.patientName} (${normalizedData.prescriptionNumber}).`,
        files: [file],
      });
      return {
        shared: true,
        filename,
        message: "Prescription PDF shared successfully.",
      };
    } catch (err) {
      if (err?.name === "AbortError") {
        return { shared: false, cancelled: true, filename, message: "Share cancelled." };
      }
    }
  }

  // Fallback when Web Share file sharing is unavailable
  doc.save(filename);
  return {
    shared: false,
    fallbackDownloaded: true,
    filename,
    message: `File sharing is not supported in this browser. Downloaded "${filename}" so you can share it manually.`,
  };
};

/**
 * Kept for backward compatibility — now performs a direct binary PDF download
 * instead of window.print() so embedded browsers never hit "print preview not supported".
 */
export const exportPrescriptionPdf = (normalizedData) => {
  if (!normalizedData || typeof window === "undefined") return;
  downloadPrescriptionPdf(normalizedData);
};

// Legacy HTML helper kept unused for reference; direct PDF generation is above.
const _unusedLegacyHtmlExport = (normalizedData) => {
  if (!normalizedData || typeof window === "undefined") return;

  const d = normalizedData;
  const hasVitals = Boolean(
    d.vitals?.bp || d.vitals?.temp || d.vitals?.pulse || d.vitals?.spo2
  );

  const medRowsHtml =
    d.medications.length > 0
      ? d.medications
          .map(
            (m, i) => `
        <tr>
          <td style="text-align:center;color:#475569;font-weight:600;">${i + 1}</td>
          <td>
            <div style="font-weight:600;color:#0f172a;">${escapeHtml(m.name)}</div>
          </td>
          <td>
            <div>${escapeHtml(m.dosage)}</div>
            <div style="font-size:11px;color:#475569;">${escapeHtml(m.frequency)}${
              m.timing ? ` &bull; ${escapeHtml(m.timing)}` : ""
            }</div>
          </td>
          <td>${m.durationDays ? `${escapeHtml(m.durationDays)} day${Number(m.durationDays) === 1 ? "" : "s"}` : "—"}</td>
          <td>${escapeHtml(m.quantity || "—")}</td>
          <td>${escapeHtml(m.instructions || (m.timing ? m.timing : "As directed"))}</td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:14px;">No medications recorded.</td></tr>`;

  const vitalsHtml = hasVitals
    ? `<div class="vitals">
        ${d.vitals.bp ? `<span><strong>BP:</strong> ${escapeHtml(d.vitals.bp)}</span>` : ""}
        ${d.vitals.temp ? `<span><strong>Temp:</strong> ${escapeHtml(d.vitals.temp)}</span>` : ""}
        ${d.vitals.pulse ? `<span><strong>Pulse:</strong> ${escapeHtml(d.vitals.pulse)}</span>` : ""}
        ${d.vitals.spo2 ? `<span><strong>SpO2:</strong> ${escapeHtml(d.vitals.spo2)}</span>` : ""}
      </div>`
    : "";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SwiftMed_Prescription_${escapeHtml(d.prescriptionNumber)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Inter", "Segoe UI", Arial, sans-serif;
      color: #172b4d;
      margin: 0;
      padding: 0;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: 186mm;
      margin: 0 auto;
      padding: 6px 2px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 12px;
      border-bottom: 3px solid #1976d2;
    }
    .brand-row { display: flex; align-items: center; gap: 10px; }
    .logo-box {
      width: 40px; height: 40px; border-radius: 8px;
      background: #1976d2; color: #fff;
      display: flex; align-items: center; justify-content: center;
      font-weight: 700; font-size: 22px; line-height: 1;
    }
    .brand-name { font-size: 20px; font-weight: 700; color: #00315f; margin: 0; }
    .brand-sub { font-size: 11px; color: #1976d2; font-weight: 600; letter-spacing: 0.4px; margin: 2px 0 0; }
    .hospital-info { margin-top: 6px; font-size: 11.5px; color: #414e66; line-height: 1.45; }
    .hospital-name { font-size: 13px; font-weight: 700; color: #172b4d; }
    .doctor-box { text-align: right; font-size: 11.5px; color: #414e66; line-height: 1.45; }
    .doctor-name { font-size: 15px; font-weight: 700; color: #00315f; margin: 0; }
    .doctor-spec { font-weight: 600; color: #1976d2; }
    .meta-bar {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;
      background: #f0f7ff; border: 1px solid #d0e2f7; border-radius: 6px;
      padding: 8px 12px; margin-top: 12px; font-size: 11px;
    }
    .meta-label { color: #52627a; text-transform: uppercase; font-size: 9.5px; font-weight: 600; letter-spacing: 0.4px; }
    .meta-val { color: #0f172a; font-weight: 700; font-size: 11.5px; margin-top: 2px; font-family: "Courier New", monospace; }
    .patient-box {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 16px;
      border: 1px solid #dde5f0; border-radius: 6px;
      padding: 10px 12px; margin-top: 10px; font-size: 11.5px;
      break-inside: avoid;
    }
    .patient-item .k { color: #64748b; font-size: 10px; text-transform: uppercase; font-weight: 600; }
    .patient-item .v { color: #0f172a; font-weight: 600; margin-top: 1px; }
    .vitals {
      display: flex; flex-wrap: wrap; gap: 16px;
      margin-top: 10px; padding: 7px 12px;
      border-left: 3px solid #14b8a6; background: #f8fafc;
      font-size: 11.5px; break-inside: avoid;
    }
    .clinical-grid {
      display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px;
      margin-top: 14px; font-size: 11.5px;
      break-inside: avoid;
    }
    .section-title {
      font-size: 10.5px; font-weight: 700; color: #1976d2;
      text-transform: uppercase; letter-spacing: 0.5px;
      border-bottom: 1px solid #dde5f0; padding-bottom: 3px; margin: 0 0 4px;
    }
    .section-body { color: #1e293b; line-height: 1.45; margin: 0; white-space: pre-wrap; }
    .rx-section { margin-top: 16px; }
    .rx-heading { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; break-after: avoid; }
    .rx-symbol { font-size: 28px; font-weight: 700; color: #1976d2; font-family: Georgia, serif; line-height: 1; }
    .rx-label { font-size: 12px; font-weight: 700; color: #00315f; text-transform: uppercase; letter-spacing: 0.5px; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    thead { display: table-header-group; }
    th {
      background: #ebf1ff; color: #00315f; font-size: 10.5px; font-weight: 700;
      text-align: left; padding: 7px 8px; border: 1px solid #c9d8eb;
      text-transform: uppercase; letter-spacing: 0.3px;
    }
    td { padding: 7px 8px; border: 1px solid #dde5f0; vertical-align: top; }
    tr { break-inside: avoid; }
    .extras {
      display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px;
      margin-top: 16px; font-size: 11.5px; break-inside: avoid;
    }
    .followup-box {
      border: 1px solid #d0e2f7; background: #f8fbff; border-radius: 6px; padding: 10px 12px;
    }
    .sig-row {
      display: flex; justify-content: space-between; align-items: flex-end;
      margin-top: 34px; padding-top: 8px; break-inside: avoid;
    }
    .sig-line {
      width: 220px; border-top: 1px solid #414e66; padding-top: 5px;
      text-align: right; font-size: 11px; color: #334155;
    }
    .footer {
      margin-top: 20px; padding-top: 8px; border-top: 1px solid #dde5f0;
      display: flex; justify-content: space-between; gap: 12px;
      font-size: 9.5px; color: #64748b; break-inside: avoid;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand-row">
          <div class="logo-box">+</div>
          <div>
            <p class="brand-name">SwiftMed</p>
            <p class="brand-sub">SMART HEALTHCARE &amp; DIGITAL PRESCRIPTION</p>
          </div>
        </div>
        <div class="hospital-info">
          <div class="hospital-name">${escapeHtml(d.hospitalName)}${
            d.departmentName ? ` &bull; ${escapeHtml(d.departmentName)}` : ""
          }</div>
          <div>${escapeHtml(d.hospitalAddress)}</div>
          <div>${[d.hospitalPhone ? `Tel: ${escapeHtml(d.hospitalPhone)}` : "", d.hospitalEmail ? escapeHtml(d.hospitalEmail) : ""].filter(Boolean).join(" | ")}</div>
        </div>
      </div>
      <div class="doctor-box">
        <p class="doctor-name">${escapeHtml(d.doctorName)}</p>
        ${d.doctorQualifications ? `<div>${escapeHtml(d.doctorQualifications)}</div>` : ""}
        <div class="doctor-spec">${escapeHtml(d.doctorSpecialization)}</div>
        <div>Reg. No: <strong>${escapeHtml(d.doctorRegNumber)}</strong></div>
      </div>
    </div>

    <div class="meta-bar">
      <div>
        <div class="meta-label">Prescription ID</div>
        <div class="meta-val">${escapeHtml(d.prescriptionNumber)}</div>
      </div>
      <div>
        <div class="meta-label">Issue Date</div>
        <div class="meta-val">${escapeHtml(d.issueDate)}</div>
      </div>
      <div>
        <div class="meta-label">Issue Time (IST)</div>
        <div class="meta-val">${escapeHtml(d.issueTime)}</div>
      </div>
      <div>
        <div class="meta-label">Appointment Ref</div>
        <div class="meta-val">${escapeHtml(d.bookingCode)}</div>
      </div>
    </div>

    <div class="patient-box">
      <div class="patient-item"><div class="k">Patient Name</div><div class="v">${escapeHtml(d.patientName)}</div></div>
      <div class="patient-item"><div class="k">Age / Gender</div><div class="v">${escapeHtml(d.patientAge)} / ${escapeHtml(d.patientGender)}</div></div>
      <div class="patient-item"><div class="k">Date of Birth</div><div class="v">${escapeHtml(d.patientDob)}</div></div>
      <div class="patient-item"><div class="k">Blood Group</div><div class="v">${escapeHtml(d.patientBloodGroup)}</div></div>
      <div class="patient-item"><div class="k">Patient ID</div><div class="v">${escapeHtml(d.patientId)}</div></div>
      <div class="patient-item"><div class="k">Contact Number</div><div class="v">${escapeHtml(d.patientPhone)}</div></div>
    </div>

    ${vitalsHtml}

    <div class="clinical-grid">
      <div>
        <p class="section-title">Chief Complaints</p>
        <p class="section-body">${escapeHtml(d.chiefComplaints || "Not recorded")}</p>
      </div>
      <div>
        <p class="section-title">Symptoms</p>
        <p class="section-body">${escapeHtml(d.symptoms || "Not recorded")}</p>
      </div>
      <div>
        <p class="section-title">Clinical Observations</p>
        <p class="section-body">${escapeHtml(d.observations || "Not recorded")}</p>
      </div>
      <div>
        <p class="section-title">Investigations Suggested</p>
        <p class="section-body">${escapeHtml(d.testsAdvised.length > 0 ? d.testsAdvised.join(", ") : "None advised")}</p>
      </div>
      <div style="grid-column: 1 / -1;">
        <p class="section-title">Diagnosis</p>
        <p class="section-body" style="font-weight:600;color:#0f172a;">${escapeHtml(d.diagnosis || "Not recorded")}</p>
      </div>
    </div>

    <div class="rx-section">
      <div class="rx-heading">
        <span class="rx-symbol">R<sub>x</sub></span>
        <span class="rx-label">Prescribed Medications</span>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:34px;text-align:center;">#</th>
            <th style="width:28%;">Medicine Name</th>
            <th style="width:20%;">Dosage</th>
            <th style="width:12%;">Duration</th>
            <th style="width:15%;">Quantity / Measure</th>
            <th>Instructions</th>
          </tr>
        </thead>
        <tbody>${medRowsHtml}</tbody>
      </table>
    </div>

    <div class="extras">
      <div>
        <p class="section-title">Doctor&apos;s Remarks</p>
        <p class="section-body">${escapeHtml(d.remarks || "No additional remarks.")}</p>
      </div>
      <div class="followup-box">
        <p class="section-title" style="border-bottom-color:#c9d8eb;">Follow-Up Schedule</p>
        <p class="section-body">
          <strong>Date:</strong> ${escapeHtml(d.followUpDate || "Not specified")}<br/>
          <strong>Time:</strong> ${escapeHtml(d.followUpTime || "Not specified")}
        </p>
      </div>
    </div>

    <div class="sig-row">
      <div style="font-size:10px;color:#64748b;">
        Prescription ID: <strong style="color:#0f172a;">${escapeHtml(d.prescriptionNumber)}</strong>
      </div>
      <div class="sig-line">
        <div style="font-weight:700;color:#00315f;font-size:12px;">${escapeHtml(d.doctorName)}</div>
        <div>${escapeHtml(d.doctorSpecialization)}</div>
        <div>Reg. No: ${escapeHtml(d.doctorRegNumber)}</div>
        <div style="font-size:9.5px;color:#64748b;margin-top:2px;">Authorized Doctor Signature</div>
      </div>
    </div>

    <div class="footer">
      <span>Computer-generated digital prescription issued via SwiftMed &bull; Valid without physical stamp where permitted.</span>
      <span>Issued: ${escapeHtml(d.issueDate)}, ${escapeHtml(d.issueTime)}</span>
    </div>
  </div>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      cleanup();
    }
  };

  // Fallback trigger in case onload already fired before assignment
  setTimeout(() => {
    if (!iframe.parentNode) return;
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      cleanup();
    }
  }, 400);
};
