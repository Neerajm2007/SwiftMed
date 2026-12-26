import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import DoctorLayout from "../layouts/DoctorLayout";
import {
  getDoctorAppointmentsApi,
  getDoctorProfileApi,
  updateDoctorAppointmentStatusApi,
} from "../services/api";

const formatPaymentBadge = (status) => {
  switch (status) {
    case "Successful":
      return {
        label: "PAID",
        cls: "bg-accent-container text-on-accent-container",
      };
    case "Payment Due":
      return {
        label: "PAYMENT DUE",
        cls: "bg-warning-container text-on-warning-container",
      };
    case "Failed":
      return {
        label: "FAILED",
        cls: "bg-emergency-container text-on-emergency-container",
      };
    case "Refunded":
      return {
        label: "REFUNDED",
        cls: "bg-secondary-container text-on-secondary-container",
      };
    default:
      return {
        label: "PENDING",
        cls: "bg-surface-container-high text-on-surface-variant",
      };
  }
};

export default function DoctorDashboardPage() {
  const [doctor, setDoctor] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [activeTab, setActiveTab] = useState("upcoming");

  // Mark as Completed modal state
  const [completingAppt, setCompletingAppt] = useState(null);
  const [feeInput, setFeeInput] = useState("");
  const [extraCharges, setExtraCharges] = useState("0");
  const [extraLabel, setExtraLabel] = useState("");
  const [submittingComplete, setSubmittingComplete] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [profRes, apptRes] = await Promise.all([
        getDoctorProfileApi(),
        getDoctorAppointmentsApi(),
      ]);
      setDoctor(profRes.data || null);
      setAppointments(apptRes.data || []);
    } catch {
      setErrorMessage("Failed to load doctor dashboard data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleStatusChange = async (id, status) => {
    setStatusMessage("");
    setErrorMessage("");
    if (status === "Completed") {
      const target = appointments.find((a) => a._id === id);
      if (target) {
        openCompleteModal(target);
      }
      return;
    }
    try {
      await updateDoctorAppointmentStatusApi(id, { status });
      setStatusMessage(`Appointment marked as ${status}.`);
      await loadData();
    } catch (err) {
      setErrorMessage(
        err?.response?.data?.message || "Could not update appointment status."
      );
    }
  };

  const openCompleteModal = (appt) => {
    setStatusMessage("");
    setErrorMessage("");
    setCompletingAppt(appt);
    setFeeInput(String(appt.consultationFee ?? doctor?.consultationFee ?? 0));
    setExtraCharges("0");
    setExtraLabel("");
  };

  const submitCompleteConsultation = async (e) => {
    e.preventDefault();
    if (!completingAppt || submittingComplete) return;
    const fee = Number(feeInput);
    const extra = Number(extraCharges || 0);
    if (!Number.isFinite(fee) || fee < 0) {
      setErrorMessage("Please enter a valid non-negative consultation fee.");
      return;
    }
    if (!Number.isFinite(extra) || extra < 0) {
      setErrorMessage("Additional charges must be a valid non-negative amount.");
      return;
    }

    setSubmittingComplete(true);
    setStatusMessage("");
    setErrorMessage("");
    try {
      const res = await updateDoctorAppointmentStatusApi(completingAppt._id, {
        status: "Completed",
        consultationFee: fee,
        additionalCharges: extra,
        additionalChargesLabel: extraLabel.trim() || undefined,
      });
      const billAmount = res?.bill?.totalAmount ?? fee + extra;
      setStatusMessage(
        `Appointment ${completingAppt.bookingCode} marked as Completed. Payment request of ₹${billAmount} sent to the patient.`
      );
      setCompletingAppt(null);
      await loadData();
    } catch (err) {
      setErrorMessage(
        err?.response?.data?.message || "Could not complete appointment."
      );
    } finally {
      setSubmittingComplete(false);
    }
  };

  const upcomingAppointments = appointments.filter(
    (a) => a.status === "Scheduled" || a.status === "In Progress"
  );
  const completedAppointments = appointments.filter(
    (a) => a.status === "Completed"
  );
  const otherAppointments = appointments.filter(
    (a) => a.status === "Cancelled" || a.status === "No-Show"
  );

  const scheduledCount = upcomingAppointments.filter(
    (a) => a.status === "Scheduled"
  ).length;
  const inProgressCount = upcomingAppointments.filter(
    (a) => a.status === "In Progress"
  ).length;
  const completedCount = completedAppointments.length;
  const completedUniquePatientsCount = new Set(
    completedAppointments
      .map((a) => String(a.patientId?._id || a.patientId || ""))
      .filter(Boolean)
  ).size;

  // Distinct patients assigned to this doctor (matches /doctor/patients rule: Scheduled, In Progress, or Completed)
  const totalAssignedCount = new Set(
    appointments
      .filter(
        (a) =>
          a.status === "Scheduled" ||
          a.status === "In Progress" ||
          a.status === "Completed"
      )
      .map((a) => String(a.patientId?._id || a.patientId || ""))
      .filter(Boolean)
  ).size;

  const displayedAppointments =
    activeTab === "completed"
      ? completedAppointments
      : activeTab === "other"
      ? otherAppointments
      : upcomingAppointments;

  return (
    <DoctorLayout title="Doctor Dashboard">
      <div className="flex flex-col gap-6">
        {/* Doctor Profile Summary */}
        {doctor && (
          <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center font-headline text-headline-sm shrink-0">
                {(doctor.userId?.name || "D").charAt(0).toUpperCase()}
              </div>
              <div>
                <h2 className="font-headline text-headline-sm text-on-surface">
                  {doctor.userId?.name}
                </h2>
                <p className="font-label text-label-lg text-primary">
                  {doctor.specialization} &middot;{" "}
                  {(doctor.qualifications || []).join(", ")}
                </p>
                <p className="font-body text-body-md text-on-surface-variant">
                  {doctor.departmentId?.name} &middot; {doctor.hospitalId?.name}{" "}
                  &bull; Fee: &#8377;{doctor.consultationFee}
                </p>
              </div>
            </div>
            <span className="self-start md:self-center px-3 py-1 rounded-full bg-accent-container text-on-accent-container font-label text-label-md">
              Verified &amp; Active
            </span>
          </section>
        )}

        {statusMessage && (
          <div className="rounded-md bg-accent-container text-on-accent-container px-4 py-3 text-body-md">
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md">
            {errorMessage}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-surface rounded-lg border border-outline-variant p-5 shadow-sm">
            <p className="font-label text-label-md text-on-surface-variant">
              Total Assigned
            </p>
            <p className="font-headline text-headline-md text-on-surface tabular-nums mt-1">
              {totalAssignedCount}
            </p>
          </div>
          <div className="bg-surface rounded-lg border border-outline-variant p-5 shadow-sm">
            <p className="font-label text-label-md text-on-surface-variant">
              Scheduled
            </p>
            <p className="font-headline text-headline-md text-primary tabular-nums mt-1">
              {scheduledCount}
            </p>
          </div>
          <div className="bg-surface rounded-lg border border-outline-variant p-5 shadow-sm">
            <p className="font-label text-label-md text-on-surface-variant">
              In Progress
            </p>
            <p className="font-headline text-headline-md text-on-secondary-container tabular-nums mt-1">
              {inProgressCount}
            </p>
          </div>
          <div className="bg-surface rounded-lg border border-outline-variant p-5 shadow-sm">
            <p className="font-label text-label-md text-on-surface-variant">
              Completed Visits
            </p>
            <p className="font-headline text-headline-md text-on-accent-container tabular-nums mt-1">
              {completedCount}
            </p>
            <p className="font-body text-label-sm text-on-surface-variant mt-1">
              Across {completedUniquePatientsCount} unique{" "}
              {completedUniquePatientsCount === 1 ? "patient" : "patients"}
            </p>
          </div>
        </div>

        {/* Appointment Management Section */}
        <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-headline text-title-lg text-on-surface">
              Appointment Management
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("upcoming")}
                className={`px-4 py-1.5 rounded-full font-label text-label-md transition-colors ${
                  activeTab === "upcoming"
                    ? "bg-primary text-on-primary"
                    : "bg-surface-container-low text-on-surface-variant border border-outline-variant hover:border-primary"
                }`}
              >
                Upcoming ({upcomingAppointments.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("completed")}
                className={`px-4 py-1.5 rounded-full font-label text-label-md transition-colors ${
                  activeTab === "completed"
                    ? "bg-accent text-on-accent"
                    : "bg-surface-container-low text-on-surface-variant border border-outline-variant hover:border-primary"
                }`}
              >
                Completed ({completedAppointments.length})
              </button>
              {otherAppointments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab("other")}
                  className={`px-4 py-1.5 rounded-full font-label text-label-md transition-colors ${
                    activeTab === "other"
                      ? "bg-secondary text-on-secondary"
                      : "bg-surface-container-low text-on-surface-variant border border-outline-variant hover:border-primary"
                  }`}
                >
                  Cancelled / No-Show ({otherAppointments.length})
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <p className="text-body-md text-on-surface-variant">
              Loading assigned appointments...
            </p>
          ) : displayedAppointments.length === 0 ? (
            <p className="text-body-md text-on-surface-variant py-4">
              {activeTab === "completed"
                ? "No completed appointments yet."
                : activeTab === "other"
                ? "No cancelled or no-show appointments."
                : "No upcoming appointments assigned to you."}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {displayedAppointments.map((appt) => {
                const payBadge = formatPaymentBadge(appt.paymentStatus);
                return (
                  <div
                    key={appt._id}
                    className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-label text-label-lg text-on-surface">
                          {appt.patientId?.userId?.name || "Patient"}
                        </p>
                        <span className="font-mono text-label-md text-primary">
                          {appt.bookingCode}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
                          {appt.status}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${payBadge.cls}`}
                        >
                          Pay: {payBadge.label}
                        </span>
                      </div>
                      <p className="font-body text-body-md text-on-surface-variant mt-0.5">
                        {new Date(appt.appointmentDate).toLocaleDateString()} at{" "}
                        {appt.timeSlot}
                        {appt.patientId?.bloodGroup
                          ? ` · Blood Group: ${appt.patientId.bloodGroup}`
                          : ""}
                        {appt.consultationFee !== undefined
                          ? ` · Fee: ₹${appt.consultationFee}`
                          : ""}
                        {appt.reason ? ` · Reason: ${appt.reason}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(appt.status === "Scheduled" ||
                        appt.status === "In Progress") && (
                        <button
                          type="button"
                          onClick={() => openCompleteModal(appt)}
                          className="px-4 py-2 rounded-md bg-accent text-on-accent hover:opacity-90 font-label text-label-md"
                        >
                          Mark as Completed
                        </button>
                      )}
                      {appt.status !== "Completed" && (
                        <select
                          aria-label={`Update status for ${appt.bookingCode}`}
                          value={appt.status}
                          onChange={(e) =>
                            handleStatusChange(appt._id, e.target.value)
                          }
                          className="px-3 py-2 rounded-md border border-outline-variant bg-surface font-body text-label-md"
                        >
                          <option value="Scheduled">Scheduled</option>
                          <option value="In Progress">In Progress</option>
                          <option value="Completed">Completed</option>
                          <option value="No-Show">No-Show</option>
                          <option value="Cancelled">Cancelled</option>
                        </select>
                      )}
                      {appt.status === "Completed" ? (
                        <Link
                          to={`/doctor/appointments/${appt._id}?mode=view`}
                          className="px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md"
                        >
                          View Details
                        </Link>
                      ) : (
                        <Link
                          to={`/doctor/appointments/${appt._id}`}
                          className="px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md"
                        >
                          Consult &amp; Prescribe
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Confirm Consultation Completion & Fee Modal */}
      {completingAppt && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="complete-modal-title"
        >
          <form
            onSubmit={submitCompleteConsultation}
            className="bg-surface rounded-xl border border-outline-variant shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div>
              <h3
                id="complete-modal-title"
                className="font-headline text-title-lg text-on-surface"
              >
                Complete Consultation &amp; Request Payment
              </h3>
              <p className="font-body text-body-md text-on-surface-variant mt-1">
                Patient:{" "}
                <strong>{completingAppt.patientId?.userId?.name}</strong> (
                <span className="font-mono">{completingAppt.bookingCode}</span>)
              </p>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-on-surface">
                Consultation Fee (&#8377;) *
              </span>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={feeInput}
                onChange={(e) => setFeeInput(e.target.value)}
                className="px-3.5 py-2.5 rounded-md border border-outline-variant bg-surface font-mono text-mono-md focus:border-primary focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-on-surface">
                  Additional Charges (&#8377;)
                </span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={extraCharges}
                  onChange={(e) => setExtraCharges(e.target.value)}
                  className="px-3.5 py-2.5 rounded-md border border-outline-variant bg-surface font-mono text-mono-md focus:border-primary focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-on-surface">
                  Charge Label (Optional)
                </span>
                <input
                  type="text"
                  value={extraLabel}
                  onChange={(e) => setExtraLabel(e.target.value)}
                  placeholder="e.g., ECG / Dressing"
                  className="px-3.5 py-2.5 rounded-md border border-outline-variant bg-surface font-body text-body-md focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            <div className="rounded-lg bg-primary-container/50 border border-primary/20 p-3 flex items-center justify-between">
              <span className="font-label text-label-md text-on-surface">
                Total Payable by Patient
              </span>
              <span className="font-headline text-title-lg text-primary tabular-nums">
                &#8377;
                {(Number(feeInput) || 0) + (Number(extraCharges) || 0)}
              </span>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={submittingComplete}
                onClick={() => setCompletingAppt(null)}
                className="px-4 py-2 rounded-md border border-outline-variant text-on-surface font-label text-label-md hover:bg-surface-container-low"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingComplete}
                className="px-5 py-2 rounded-md bg-accent text-on-accent font-label text-label-md hover:opacity-90 disabled:opacity-60"
              >
                {submittingComplete
                  ? "Completing..."
                  : "Confirm & Trigger Payment"}
              </button>
            </div>
          </form>
        </div>
      )}
    </DoctorLayout>
  );
}
