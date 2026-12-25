import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import PatientLayout from "../layouts/PatientLayout";
import { useAuth } from "../context/AuthContext";
import {
  createAppointmentApi,
  getDoctorsApi,
  getDoctorSlotsApi,
} from "../services/api";

const todayIso = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const normalizeSpecialization = (raw) => {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.toLowerCase() === "cardiologist" || s.toLowerCase() === "cardiology") {
    return "Cardiology";
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export default function BookAppointmentPage() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const [doctors, setDoctors] = useState([]);
  const [selectedSpecialization, setSelectedSpecialization] = useState("");
  const [selectedDoctorId, setSelectedDoctorId] = useState(
    searchParams.get("doctorId") || ""
  );
  const [date, setDate] = useState(todayIso());
  const [slots, setSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [reason, setReason] = useState("");
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState(null);

  useEffect(() => {
    getDoctorsApi()
      .then((res) => {
        const list = res.data || [];
        setDoctors(list);
        const paramDocId = searchParams.get("doctorId");
        if (paramDocId) {
          const matched = list.find((d) => d._id === paramDocId);
          if (matched) {
            setSelectedSpecialization(
              normalizeSpecialization(matched.specialization)
            );
            setSelectedDoctorId(matched._id);
            return;
          }
        }
        const uniqueSpecs = Array.from(
          new Set(
            list
              .map((d) => normalizeSpecialization(d.specialization))
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b));
        if (uniqueSpecs.length > 0) {
          const firstSpec = uniqueSpecs[0];
          setSelectedSpecialization(firstSpec);
          const firstDoc = list.find(
            (d) => normalizeSpecialization(d.specialization) === firstSpec
          );
          if (firstDoc) setSelectedDoctorId(firstDoc._id);
        }
      })
      .catch(() => setError("Failed to load available doctors."))
      .finally(() => setLoadingDoctors(false));
  }, [searchParams]);

  const specializations = useMemo(
    () =>
      Array.from(
        new Set(
          doctors
            .map((d) => normalizeSpecialization(d.specialization))
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b)),
    [doctors]
  );

  const filteredDoctors = useMemo(
    () =>
      selectedSpecialization
        ? doctors.filter(
            (d) =>
              normalizeSpecialization(d.specialization) ===
              selectedSpecialization
          )
        : doctors,
    [doctors, selectedSpecialization]
  );

  useEffect(() => {
    if (!selectedDoctorId || !date) return;
    setLoadingSlots(true);
    setSelectedSlot("");
    getDoctorSlotsApi(selectedDoctorId, date)
      .then((res) => setSlots(res.data?.slots || []))
      .catch(() => setSlots([]))
      .finally(() => setLoadingSlots(false));
  }, [selectedDoctorId, date]);

  const selectedDoctor = doctors.find((d) => d._id === selectedDoctorId);

  const handleBook = async (e) => {
    e.preventDefault();
    setError("");
    if (!selectedDoctorId || !date || !selectedSlot) {
      setError("Please select a doctor, date, and available time slot.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createAppointmentApi({
        doctorId: selectedDoctorId,
        appointmentDate: date,
        timeSlot: selectedSlot,
        reason,
      });
      setConfirmation(res.data?.appointment || null);
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        (err?.code === "ECONNABORTED"
          ? "Request timed out. Please refresh your dashboard to check if the appointment was saved before retrying."
          : err?.message === "Network Error"
          ? "Network error while contacting the server. Please check your connection and try again."
          : "Could not complete appointment booking.");
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PatientLayout title="Book Appointment">
      {confirmation ? (
        <div className="max-w-xl mx-auto bg-surface rounded-xl border border-outline-variant p-8 shadow-sm flex flex-col gap-4 text-center">
          <div className="w-14 h-14 mx-auto rounded-full bg-accent-container text-on-accent-container flex items-center justify-center">
            <span className="material-symbols-outlined text-3xl">check_circle</span>
          </div>
          <h2 className="font-headline text-headline-sm text-on-surface">
            Appointment Confirmed
          </h2>
          <p className="font-mono text-mono-md text-primary">
            Booking Code: {confirmation.bookingCode}
          </p>
          <p className="font-body text-body-md text-on-surface-variant">
            {confirmation.doctorId?.userId?.name} ({confirmation.departmentId?.name})
            at {confirmation.hospitalId?.name} on{" "}
            {new Date(confirmation.appointmentDate).toLocaleDateString()} at{" "}
            {confirmation.timeSlot}.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link
              to="/patient/dashboard"
              className="px-5 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg"
            >
              Go to Dashboard
            </Link>
            <button
              type="button"
              onClick={() => {
                setConfirmation(null);
                setSelectedSlot("");
                setReason("");
              }}
              className="px-5 py-2.5 rounded-md border border-outline-variant text-on-surface font-label text-label-lg"
            >
              Book Another
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleBook}
            className="lg:col-span-8 bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-5"
          >
            {error && (
              <div
                role="alert"
                className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-on-surface">
                  1. Select Specialization *
                </span>
                <select
                  value={selectedSpecialization}
                  onChange={(e) => {
                    const nextSpec = e.target.value;
                    setSelectedSpecialization(nextSpec);
                    const matching = nextSpec
                      ? doctors.filter(
                          (d) =>
                            normalizeSpecialization(d.specialization) ===
                            nextSpec
                        )
                      : doctors;
                    setSelectedDoctorId(matching[0]?._id || "");
                  }}
                  disabled={loadingDoctors}
                  className="px-4 py-3 rounded-md border border-outline-variant font-body text-body-md focus:border-primary focus:outline-none"
                >
                  <option value="">All Specializations</option>
                  {specializations.map((spec) => (
                    <option key={spec} value={spec}>
                      {spec}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-on-surface">
                  Appointment Date *
                </span>
                <input
                  type="date"
                  min={todayIso()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="px-4 py-3 rounded-md border border-outline-variant font-body text-body-md focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-label text-label-lg text-on-surface">
                2. Select Doctor ({filteredDoctors.length} available) *
              </span>
              {loadingDoctors ? (
                <p className="text-body-md text-on-surface-variant">
                  Loading doctors...
                </p>
              ) : filteredDoctors.length === 0 ? (
                <p className="text-body-md text-on-surface-variant">
                  No verified doctors found for this specialization.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {filteredDoctors.map((doc) => {
                    const isSelected = doc._id === selectedDoctorId;
                    return (
                      <button
                        key={doc._id}
                        type="button"
                        onClick={() => setSelectedDoctorId(doc._id)}
                        className={`p-3.5 rounded-lg border text-left transition-colors ${
                          isSelected
                            ? "border-primary bg-primary-container/60"
                            : "border-outline-variant bg-surface-container-low hover:border-primary"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-headline text-label-lg text-on-surface">
                            {doc.userId?.name}
                          </p>
                          <span className="font-mono text-label-sm text-primary">
                            &#8377;{doc.consultationFee}
                          </span>
                        </div>
                        <p className="font-label text-label-sm text-primary">
                          {doc.specialization}
                        </p>
                        <p className="text-label-sm text-on-surface-variant mt-0.5">
                          {doc.hospitalId?.name}
                          {doc.hospitalId?.address?.city
                            ? `, ${doc.hospitalId.address.city}`
                            : ""}{" "}
                          &middot; {doc.experienceYears ?? 0} yrs
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-label text-label-lg text-on-surface">
                Available Time Slots *
              </span>
              {loadingSlots ? (
                <p className="text-body-md text-on-surface-variant">
                  Checking available slots...
                </p>
              ) : slots.length === 0 ? (
                <p className="text-body-md text-on-surface-variant">
                  No slots available for this date.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {slots.map((slot) => {
                    const isSelected = selectedSlot === slot.time;
                    return (
                      <button
                        key={slot.time}
                        type="button"
                        disabled={!slot.available}
                        onClick={() => setSelectedSlot(slot.time)}
                        className={`p-3 rounded-md font-mono text-mono-md tabular-nums transition-colors ${
                          !slot.available
                            ? "bg-surface-container-low text-outline border border-outline-variant line-through cursor-not-allowed"
                            : isSelected
                            ? "bg-primary-container text-on-primary-container border-2 border-primary"
                            : "bg-surface-container-low border border-outline-variant hover:border-primary"
                        }`}
                      >
                        {slot.time}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-on-surface">
                Reason for Visit (Optional)
              </span>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Briefly describe symptoms or consultation reason"
                className="px-4 py-3 rounded-md border border-outline-variant font-body text-body-md focus:border-primary focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={submitting || !selectedSlot}
              className="w-full py-3.5 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg disabled:opacity-60"
            >
              {submitting
                ? "Confirming..."
                : "Confirm Appointment (Pay After Consultation)"}
            </button>
          </form>

          <aside className="lg:col-span-4 bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-3">
            <h2 className="font-headline text-title-lg text-on-surface">
              Booking Summary
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Patient: {user?.name}
            </p>
            {selectedDoctor && (
              <>
                <p className="font-body text-body-md text-on-surface-variant">
                  Doctor: {selectedDoctor.userId?.name}
                </p>
                <p className="font-body text-body-md text-on-surface-variant">
                  Hospital: {selectedDoctor.hospitalId?.name}
                </p>
                <p className="font-body text-body-md text-on-surface-variant">
                  Department: {selectedDoctor.departmentId?.name}
                </p>
                <p className="font-mono text-mono-md text-on-primary-container">
                  Consultation Fee: &#8377;{selectedDoctor.consultationFee}
                </p>
              </>
            )}
            <div className="mt-2 rounded-lg bg-accent-container/60 border border-accent/30 p-3">
              <p className="font-label text-label-md text-on-accent-container">
                No Upfront Payment Required
              </p>
              <p className="font-body text-label-sm text-on-surface-variant mt-1">
                Your appointment is confirmed immediately with payment status{" "}
                <strong>PENDING</strong>. You will pay only after your doctor
                completes the consultation.
              </p>
            </div>
          </aside>
        </div>
      )}
    </PatientLayout>
  );
}
