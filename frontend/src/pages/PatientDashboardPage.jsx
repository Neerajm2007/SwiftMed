import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PatientLayout from "../layouts/PatientLayout";
import { useAuth } from "../context/AuthContext";
import {
  cancelAppointmentApi,
  getDoctorsApi,
  getDoctorSlotsApi,
  getMyAppointmentsApi,
  getMyBillingApi,
  rescheduleAppointmentApi,
} from "../services/api";

const formatPayStatusLabel = (status) => {
  switch (status) {
    case "Successful":
      return "PAID";
    case "Payment Due":
      return "PAYMENT DUE";
    case "Failed":
      return "FAILED";
    case "Refunded":
      return "REFUNDED";
    default:
      return "PENDING";
  }
};

const payStatusBadgeCls = (label) => {
  switch (label) {
    case "PAID":
      return "bg-accent-container text-on-accent-container";
    case "PAYMENT DUE":
      return "bg-warning-container text-on-warning-container";
    case "PENDING VERIFICATION":
      return "bg-warning-container/70 text-on-warning-container";
    case "FAILED":
      return "bg-emergency-container text-on-emergency-container";
    case "REFUNDED":
      return "bg-secondary-container text-on-secondary-container";
    default:
      return "bg-surface-container-high text-on-surface-variant";
  }
};

export default function PatientDashboardPage() {
  const { user, profile } = useAuth();
  const [appointments, setAppointments] = useState([]);
  const [bills, setBills] = useState([]);
  const [payments, setPayments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState("");
  const [reschedAppt, setReschedAppt] = useState(null);
  const [reschedDate, setReschedDate] = useState("");
  const [reschedSlots, setReschedSlots] = useState([]);
  const [reschedSlot, setReschedSlot] = useState("");

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const [apptRes, docRes, billRes] = await Promise.all([
        getMyAppointmentsApi(),
        getDoctorsApi(),
        getMyBillingApi().catch(() => ({ data: { bills: [], payments: [] } })),
      ]);
      setAppointments(apptRes.data || []);
      setDoctors((docRes.data || []).slice(0, 4));
      setBills(billRes.data?.bills || []);
      setPayments(billRes.data?.payments || []);
    } catch {
      // Errors handled gracefully via empty state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const handleCancel = async (id) => {
    setActionMsg("");
    try {
      await cancelAppointmentApi(id, "Cancelled by patient from dashboard");
      setActionMsg("Appointment cancelled.");
      await loadDashboardData();
    } catch (err) {
      setActionMsg(
        err?.response?.data?.message || "Failed to cancel appointment."
      );
    }
  };

  const openReschedule = async (appt) => {
    const iso = new Date(appt.appointmentDate).toISOString().split("T")[0];
    setReschedAppt(appt);
    setReschedDate(iso);
    setReschedSlot("");
    try {
      const res = await getDoctorSlotsApi(appt.doctorId?._id, iso);
      setReschedSlots(res.data?.slots || []);
    } catch {
      setReschedSlots([]);
    }
  };

  const handleRescheduleDateChange = async (newDate) => {
    setReschedDate(newDate);
    setReschedSlot("");
    if (!reschedAppt?.doctorId?._id || !newDate) return;
    try {
      const res = await getDoctorSlotsApi(reschedAppt.doctorId._id, newDate);
      setReschedSlots(res.data?.slots || []);
    } catch {
      setReschedSlots([]);
    }
  };

  const submitReschedule = async (e) => {
    e.preventDefault();
    if (!reschedAppt || !reschedDate || !reschedSlot) return;
    setActionMsg("");
    try {
      await rescheduleAppointmentApi(reschedAppt._id, {
        appointmentDate: reschedDate,
        timeSlot: reschedSlot,
      });
      setActionMsg("Appointment rescheduled successfully.");
      setReschedAppt(null);
      await loadDashboardData();
    } catch (err) {
      setActionMsg(
        err?.response?.data?.message || "Failed to reschedule appointment."
      );
    }
  };

  const hasPendingVerification = (billId) =>
    payments.some(
      (p) =>
        String(p.billId?._id || p.billId || "") === String(billId) &&
        p.status === "Pending Verification"
    );

  const getAppointmentPayBadge = (appt) => {
    const linkedBill = bills.find(
      (b) =>
        String(b.appointmentId?._id || b.appointmentId || "") ===
        String(appt._id)
    );
    if (linkedBill) {
      if (linkedBill.status === "Paid") return "PAID";
      if (linkedBill.status === "Refunded") return "REFUNDED";
      if (linkedBill.status === "Cancelled") return "CANCELLED";
      if (hasPendingVerification(linkedBill._id)) return "PENDING VERIFICATION";
    }
    return formatPayStatusLabel(appt.paymentStatus);
  };

  const upcomingAppointments = appointments.filter(
    (a) => a.status === "Scheduled"
  );
  const dueBills = bills.filter(
    (b) =>
      (b.status === "Payment Due" || b.status === "Unpaid") &&
      (!b.appointmentId || b.appointmentId.status === "Completed") &&
      !hasPendingVerification(b._id)
  );

  return (
    <PatientLayout title="Patient Overview">
      <div className="flex flex-col gap-6">
        {/* Prominent Post-Consultation Payment Due Banner */}
        {dueBills.length > 0 && (
          <section className="rounded-xl bg-warning-container/80 border border-warning/40 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-warning text-on-warning font-label text-label-sm mb-1.5">
                PAYMENT DUE
              </span>
              <h3 className="font-headline text-title-lg text-on-surface">
                Consultation Completed — Payment Pending (&#8377;
                {dueBills[0].totalAmount})
              </h3>
              <p className="font-body text-body-md text-on-surface-variant mt-0.5">
                Doctor:{" "}
                <strong>
                  {dueBills[0].doctorId?.userId?.name || "Your Doctor"}
                </strong>{" "}
                &bull; Date:{" "}
                {dueBills[0].appointmentId?.appointmentDate
                  ? new Date(
                      dueBills[0].appointmentId.appointmentDate
                    ).toLocaleDateString("en-IN")
                  : new Date(dueBills[0].createdAt).toLocaleDateString("en-IN")}{" "}
                &bull; Bill:{" "}
                <span className="font-mono">{dueBills[0].billNumber}</span>
              </p>
            </div>
            <Link
              to={`/patient/billing?pay=${dueBills[0]._id}`}
              className="px-6 py-3 rounded-lg bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg text-center shrink-0 shadow-sm"
            >
              PAY NOW (&#8377;{dueBills[0].totalAmount})
            </Link>
          </section>
        )}

        {/* Welcome & Profile Summary */}
        <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-primary-container text-primary flex items-center justify-center font-headline text-headline-sm shrink-0">
              {(user?.name || "P").charAt(0).toUpperCase()}
            </div>
            <div>
              <h2 className="font-headline text-headline-sm text-on-surface">
                Namaskara, {user?.name}
              </h2>
              <p className="font-body text-body-md text-on-surface-variant">
                {user?.email} &bull; Phone: {user?.phone}
                {profile?.bloodGroup ? ` · Blood Group: ${profile.bloodGroup}` : ""}
                {profile?.address?.city ? ` · ${profile.address.city}` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/patient/book"
              className="px-5 py-2.5 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg"
            >
              Book Appointment
            </Link>
            <Link
              to="/doctors"
              className="px-4 py-2.5 rounded-md bg-surface text-primary border border-outline-variant hover:bg-primary-container font-label text-label-lg"
            >
              Find Doctors
            </Link>
          </div>
        </section>

        {actionMsg && (
          <div className="rounded-md bg-primary-container text-on-primary-container px-4 py-3 text-body-md">
            {actionMsg}
          </div>
        )}

        {/* Top Summary Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-surface rounded-lg border border-outline-variant p-6 shadow-sm flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-1 rounded-full bg-accent-container text-on-accent-container font-label text-label-md">
                Upcoming Visit
              </span>
              <span className="font-mono text-mono-md text-on-surface-variant">
                {upcomingAppointments[0]
                  ? `${new Date(upcomingAppointments[0].appointmentDate).toLocaleDateString()} · ${upcomingAppointments[0].timeSlot}`
                  : "None"}
              </span>
            </div>
            {upcomingAppointments[0] ? (
              <div>
                <h3 className="font-headline text-title-lg text-on-surface">
                  {upcomingAppointments[0].doctorId?.userId?.name || "Doctor"}
                </h3>
                <p className="font-body text-body-md text-on-surface-variant">
                  {upcomingAppointments[0].departmentId?.name} &middot;{" "}
                  {upcomingAppointments[0].hospitalId?.name}
                </p>
              </div>
            ) : (
              <p className="font-body text-body-md text-on-surface-variant">
                You have no scheduled appointments yet.
              </p>
            )}
            <Link
              to="/patient/book"
              className="font-label text-label-lg text-on-primary-container hover:underline"
            >
              Schedule New Appointment
            </Link>
          </div>

          <div className="bg-surface rounded-lg border border-outline-variant p-6 shadow-sm flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-md">
                Total Bookings
              </span>
              <span className="font-mono text-mono-md text-on-surface-variant">
                {appointments.length}
              </span>
            </div>
            <div>
              <h3 className="font-headline text-title-lg text-on-surface">
                {upcomingAppointments.length} Scheduled
              </h3>
              <p className="font-body text-body-md text-on-surface-variant">
                Manage or cancel upcoming visits directly below.
              </p>
            </div>
            <Link
              to="/hospitals"
              className="font-label text-label-lg text-on-primary-container hover:underline"
            >
              Browse Hospitals
            </Link>
          </div>

          <div className="bg-emergency-container rounded-lg border border-emergency/30 p-6 flex flex-col justify-between gap-4">
            <div>
              <h3 className="font-headline text-title-lg text-on-emergency-container">
                24/7 Emergency Assistance
              </h3>
              <p className="font-body text-body-md text-on-emergency-container mt-1">
                In an urgent medical emergency, call India&apos;s National
                Emergency Number directly.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Link
                to="/emergency"
                className="w-full py-2.5 px-4 rounded-md bg-emergency text-on-emergency font-label text-label-lg text-center hover:opacity-90"
              >
                Open Emergency SOS
              </Link>
              <a
                href="tel:112"
                className="w-full py-2 px-4 rounded-md bg-surface text-emergency border border-emergency/40 font-label text-label-md text-center hover:bg-emergency/10"
              >
                Call 112 (Fallback)
              </a>
            </div>
          </div>
        </div>

        {/* My Appointments & Available Doctors */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface rounded-lg border border-outline-variant p-6 shadow-sm flex flex-col gap-4">
            <h3 className="font-headline text-title-lg text-on-surface">
              My Appointments
            </h3>
            {loading ? (
              <p className="text-body-md text-on-surface-variant">
                Loading appointments...
              </p>
            ) : appointments.length === 0 ? (
              <p className="text-body-md text-on-surface-variant">
                No appointments booked yet.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {appointments.map((appt) => {
                  const payLabel = getAppointmentPayBadge(appt);
                  return (
                  <div
                    key={appt._id}
                    className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-label text-label-lg text-on-surface">
                          {appt.doctorId?.userId?.name || "Doctor"} &middot;{" "}
                          <span className="font-mono text-label-md text-primary">
                            {appt.bookingCode}
                          </span>
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded-full font-label text-[11px] ${payStatusBadgeCls(
                            payLabel
                          )}`}
                        >
                          {payLabel}
                        </span>
                      </div>
                      <p className="font-body text-body-md text-on-surface-variant">
                        {appt.departmentId?.name} &middot;{" "}
                        {appt.hospitalId?.name}
                      </p>
                      <p className="font-mono text-mono-md text-on-surface-variant">
                        {new Date(appt.appointmentDate).toLocaleDateString()} at{" "}
                        {appt.timeSlot} &bull; {appt.status}
                      </p>
                    </div>
                    {appt.status === "Scheduled" && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openReschedule(appt)}
                          className="px-3.5 py-2 rounded-md border border-primary text-primary hover:bg-primary-container font-label text-label-md"
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancel(appt._id)}
                          className="px-3.5 py-2 rounded-md border border-emergency text-emergency hover:bg-emergency-container font-label text-label-md"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </section>

          {reschedAppt && (
            <form
              onSubmit={submitReschedule}
              className="lg:col-span-2 bg-surface rounded-xl border border-primary p-6 shadow-sm space-y-4"
            >
              <div className="flex justify-between items-center">
                <h3 className="font-headline text-title-lg">
                  Reschedule {reschedAppt.bookingCode} ({reschedAppt.doctorId?.userId?.name})
                </h3>
                <button
                  type="button"
                  onClick={() => setReschedAppt(null)}
                  className="text-label-md text-on-surface-variant hover:underline"
                >
                  Close
                </button>
              </div>
              <div className="flex flex-wrap gap-4 items-end">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">New Date</span>
                  <input
                    type="date"
                    min={new Date().toISOString().split("T")[0]}
                    value={reschedDate}
                    onChange={(e) => handleRescheduleDateChange(e.target.value)}
                    className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  {reschedSlots.map((s) => (
                    <button
                      key={s.time}
                      type="button"
                      disabled={!s.available}
                      onClick={() => setReschedSlot(s.time)}
                      className={`px-3 py-2 rounded-md font-mono text-label-md ${
                        !s.available
                          ? "bg-surface-container-low text-outline line-through cursor-not-allowed"
                          : reschedSlot === s.time
                          ? "bg-primary text-on-primary"
                          : "border border-outline-variant"
                      }`}
                    >
                      {s.time}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={!reschedSlot}
                  className="px-5 py-2 rounded-md bg-primary text-on-primary font-label text-label-md disabled:opacity-50"
                >
                  Confirm Reschedule
                </button>
              </div>
            </form>
          )}

          <section className="bg-surface rounded-lg border border-outline-variant p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-title-lg text-on-surface">
                Available Doctors
              </h3>
              <Link
                to="/doctors"
                className="font-label text-label-md text-on-primary-container hover:underline"
              >
                Search All
              </Link>
            </div>
            {loading ? (
              <p className="text-body-md text-on-surface-variant">
                Loading doctors...
              </p>
            ) : doctors.length === 0 ? (
              <p className="text-body-md text-on-surface-variant">
                No verified active doctors available yet.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {doctors.map((doc) => (
                  <div
                    key={doc._id}
                    className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-label text-label-lg text-on-surface">
                        {doc.userId?.name || "Doctor"}
                      </p>
                      <p className="font-body text-body-md text-on-surface-variant">
                        {doc.specialization} &middot; {doc.hospitalId?.name}
                      </p>
                      <p className="font-mono text-mono-md text-on-surface">
                        Fee: &#8377;{doc.consultationFee}
                      </p>
                    </div>
                    <Link
                      to={`/patient/book?doctorId=${doc._id}`}
                      className="px-3.5 py-2 rounded-md bg-primary text-on-primary font-label text-label-md shrink-0"
                    >
                      Book
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Payment History Section */}
        <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-lg text-on-surface">
              Payment History
            </h3>
            <Link
              to="/patient/billing"
              className="font-label text-label-md text-primary hover:underline"
            >
              Open Billing &amp; Checkout
            </Link>
          </div>
          {loading ? (
            <p className="text-body-md text-on-surface-variant">
              Loading payment history...
            </p>
          ) : bills.length === 0 ? (
            <p className="text-body-md text-on-surface-variant">
              No consultation bills yet. Payment requests appear here after your
              doctor marks an appointment as Completed.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-body-md">
                <thead>
                  <tr className="border-b border-outline-variant text-label-md text-on-surface-variant">
                    <th className="py-2.5 pr-4">Appointment ID</th>
                    <th className="py-2.5 pr-4">Doctor</th>
                    <th className="py-2.5 pr-4">Date</th>
                    <th className="py-2.5 pr-4">Amount</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {bills.map((bill) => {
                    const isPaid = bill.status === "Paid";
                    const isCancelled = bill.status === "Cancelled";
                    const isRefunded = bill.status === "Refunded";
                    const isPendingVerif =
                      !isPaid && !isCancelled && !isRefunded && hasPendingVerification(bill._id);
                    const isCompleted =
                      !bill.appointmentId ||
                      bill.appointmentId.status === "Completed";
                    const badge = isPaid
                      ? "PAID"
                      : isCancelled
                      ? "CANCELLED"
                      : isRefunded
                      ? "REFUNDED"
                      : isPendingVerif
                      ? "PENDING VERIFICATION"
                      : isCompleted
                      ? "PAYMENT DUE"
                      : "PENDING";
                    const hasReceipt =
                      isPaid &&
                      payments.some(
                        (p) =>
                          (p.billId?._id === bill._id ||
                            p.billId === bill._id) &&
                          p.status === "Successful" &&
                          p.receiptNumber
                      );
                    return (
                      <tr
                        key={bill._id}
                        className="border-b border-outline-variant/60 last:border-b-0"
                      >
                        <td className="py-3 pr-4 font-mono text-label-md text-primary">
                          {bill.appointmentId?.bookingCode || bill.billNumber}
                        </td>
                        <td className="py-3 pr-4">
                          {bill.doctorId?.userId?.name || "Doctor"}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          {bill.appointmentId?.appointmentDate
                            ? new Date(
                                bill.appointmentId.appointmentDate
                              ).toLocaleDateString("en-IN")
                            : new Date(bill.createdAt).toLocaleDateString(
                                "en-IN"
                              )}
                        </td>
                        <td className="py-3 pr-4 font-mono font-semibold">
                          &#8377;{bill.totalAmount}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${payStatusBadgeCls(
                              badge
                            )}`}
                          >
                            {badge}
                          </span>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          {badge === "PAYMENT DUE" ? (
                            <Link
                              to={`/patient/billing?pay=${bill._id}`}
                              className="px-3.5 py-1.5 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm"
                            >
                              Pay Now
                            </Link>
                          ) : hasReceipt ? (
                            <Link
                              to="/patient/billing"
                              className="px-3 py-1.5 rounded-md border border-primary text-primary hover:bg-primary-container font-label text-label-sm"
                            >
                              Download Receipt
                            </Link>
                          ) : (
                            <span className="text-label-sm text-on-surface-variant">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </PatientLayout>
  );
}
