import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PublicHeader from "../components/PublicHeader";
import PublicFooter from "../components/PublicFooter";
import { useAuth } from "../context/AuthContext";
import {
  addEmergencyContactApi,
  createEmergencyApi,
  deleteEmergencyContactApi,
  getEmergencyContactsApi,
  getHospitalsApi,
  getMyEmergenciesApi,
  trackEmergencyApi,
  updateEmergencyContactApi,
} from "../services/api";

const ACTIVE_STEPS = [
  "Emergency Requested",
  "Admin Notified",
  "Emergency Contacts Notified",
];

const COMING_SOON_STEPS = [
  "Ambulance Assigned",
  "Ambulance On the Way",
  "Patient Picked Up",
  "Emergency Completed",
];

const getCurrentPositionAsync = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("GPS is not supported in this browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        if (err.code === 1) {
          reject(
            new Error(
              "Location permission denied. Please allow location access or enter your address manually."
            )
          );
        } else if (err.code === 3) {
          reject(new Error("GPS request timed out. Please retry or enter address manually."));
        } else {
          reject(new Error("Current GPS location is unavailable. Please enter address manually."));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });

export default function EmergencyPage() {
  const { user, profile, isAuthenticated } = useAuth();
  const isPatient = isAuthenticated && user?.role === "patient";

  const [hospitals, setHospitals] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [contactForm, setContactForm] = useState({
    name: "",
    relationship: "",
    phone: "",
  });
  const [editingContactId, setEditingContactId] = useState("");
  const [contactBusy, setContactBusy] = useState(false);

  const [hospitalId, setHospitalId] = useState("");
  const [emergencyType, setEmergencyType] = useState("Cardiac / Chest Pain");
  const [description, setDescription] = useState("");
  const [lat, setLat] = useState(null);
  const [lng, setLng] = useState(null);
  const [manualAddress, setManualAddress] = useState("");
  const [gpsStatus, setGpsStatus] = useState({ type: "", text: "" });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [createdRequest, setCreatedRequest] = useState(null);
  const [trackCode, setTrackCode] = useState("");
  const [tracked, setTracked] = useState(null);
  const [myEmergencies, setMyEmergencies] = useState([]);

  const loadPatientEmergencyData = useCallback(async () => {
    if (!isPatient) return;
    try {
      const [cRes, eRes] = await Promise.all([
        getEmergencyContactsApi(),
        getMyEmergenciesApi(),
      ]);
      setContacts(cRes.data || []);
      setMyEmergencies(eRes.data || []);
    } catch {}
  }, [isPatient]);

  useEffect(() => {
    getHospitalsApi()
      .then((res) => setHospitals(res.data || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadPatientEmergencyData();
  }, [loadPatientEmergencyData]);

  const handleSaveContact = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setContactBusy(true);
    try {
      const res = editingContactId
        ? await updateEmergencyContactApi(editingContactId, contactForm)
        : await addEmergencyContactApi(contactForm);
      setContacts(res.data || []);
      setContactForm({ name: "", relationship: "", phone: "" });
      setEditingContactId("");
      setSuccessMsg(
        editingContactId ? "Emergency contact updated." : "Emergency contact saved."
      );
    } catch (err) {
      setError(err?.response?.data?.message || "Could not save emergency contact.");
    } finally {
      setContactBusy(false);
    }
  };

  const handleDeleteContact = async (id) => {
    setError("");
    try {
      const res = await deleteEmergencyContactApi(id);
      setContacts(res.data || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Could not delete emergency contact.");
    }
  };

  const handleDetectGps = async () => {
    setGpsStatus({ type: "loading", text: "Requesting device GPS location..." });
    try {
      const coords = await getCurrentPositionAsync();
      setLat(coords.lat);
      setLng(coords.lng);
      setGpsStatus({
        type: "ok",
        text: `GPS captured: ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`,
      });
      return coords;
    } catch (err) {
      setGpsStatus({ type: "error", text: err.message });
      return null;
    }
  };

  const handleTriggerEmergency = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSuccessMsg("");

    if (contacts.length === 0) {
      setError("Please add at least one emergency contact before sending an alert.");
      return;
    }

    setSubmitting(true);
    try {
      let currentLat = lat;
      let currentLng = lng;

      // Automatically capture real device GPS on emergency click if not already captured
      if (currentLat === null || currentLng === null) {
        const captured = await handleDetectGps();
        if (captured) {
          currentLat = captured.lat;
          currentLng = captured.lng;
        }
      }

      if (
        (currentLat === null || currentLng === null) &&
        !manualAddress.trim()
      ) {
        setError(
          "Location access failed or was denied. Please allow GPS location or enter your current address manually."
        );
        setSubmitting(false);
        return;
      }

      const res = await createEmergencyApi({
        patientName: user?.name,
        patientPhone: user?.phone,
        bloodGroup: profile?.bloodGroup,
        hospitalId: hospitalId || undefined,
        emergencyType,
        description,
        location: {
          lat: currentLat,
          lng: currentLng,
          manualAddress: manualAddress.trim(),
          isGps: currentLat !== null && currentLng !== null,
        },
      });

      setCreatedRequest(res.data);
      setTracked(res.data);
      setTrackCode(res.data.requestCode);
      setSuccessMsg(
        res.deduplicated
          ? "Duplicate alert prevented — showing your active emergency request."
          : `Emergency alert ${res.data.requestCode} submitted.`
      );
      await loadPatientEmergencyData();
    } catch (err) {
      setError(
        err?.response?.data?.message || "Failed to submit emergency request."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrack = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const res = await trackEmergencyApi(trackCode);
      setTracked(res.data);
    } catch (err) {
      setTracked(null);
      setError(err?.response?.data?.message || "Emergency request not found.");
    }
  };

  const isStepDone = (step, status) => {
    if (step === "Emergency Requested") {
      return [
        "Emergency Requested",
        "Requested",
        "Admin Notified",
        "Emergency Contacts Notified",
      ].includes(status);
    }
    if (step === "Admin Notified") {
      return ["Admin Notified", "Emergency Contacts Notified"].includes(status);
    }
    if (step === "Emergency Contacts Notified") {
      return status === "Emergency Contacts Notified";
    }
    return false;
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-secondary text-on-surface">
      <PublicHeader />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {/* Mandatory 112 Banner & Disclaimer */}
        <section className="rounded-xl bg-emergency text-on-emergency p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h1 className="font-headline text-headline-sm">
              Medical Emergency Assistance
            </h1>
            <p className="font-body text-body-md text-on-emergency/95">
              <strong>Important Notice:</strong> Submitting an emergency alert
              through SwiftMed notifies admins and your saved emergency contacts
              with your GPS location, but does not guarantee immediate ambulance
              dispatch and must NOT delay contacting emergency services directly.
            </p>
          </div>
          <a
            href="tel:112"
            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg bg-surface text-emergency font-headline text-title-md shadow-md hover:bg-surface-secondary shrink-0"
          >
            <span className="material-symbols-outlined">call</span>
            <span>Call 112 Now</span>
          </a>
        </section>

        {error && (
          <div role="alert" className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="rounded-md bg-accent-container text-on-accent-container px-4 py-3 text-body-md">
            {successMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Contacts + Emergency Trigger */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            {!isPatient ? (
              <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
                <h2 className="font-headline text-title-lg text-on-surface">
                  Patient Sign-In Required for Emergency Alerts
                </h2>
                <p className="text-body-md text-on-surface-variant">
                  To protect your privacy and automatically notify your saved
                  emergency contacts with your live GPS Google Maps location,
                  please sign in with your Patient account. For life-threatening
                  emergencies, call <strong>112</strong> immediately above.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link
                    to="/login"
                    className="px-5 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg"
                  >
                    Patient Login
                  </Link>
                  <Link
                    to="/register"
                    className="px-5 py-2.5 rounded-md border border-outline-variant text-on-surface font-label text-label-lg"
                  >
                    Register Patient
                  </Link>
                </div>
              </section>
            ) : (
              <>
                {/* Saved Emergency Contacts */}
                <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-headline text-title-lg text-on-surface">
                      1. Saved Emergency Contacts ({contacts.length})
                    </h2>
                    <Link
                      to="/patient/profile"
                      className="text-label-md text-primary hover:underline"
                    >
                      Manage in Profile
                    </Link>
                  </div>

                  {contacts.length === 0 ? (
                    <p className="text-body-md text-emergency">
                      No emergency contacts saved yet. Add at least one Indian
                      mobile number below.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {contacts.map((c) => (
                        <div
                          key={c._id}
                          className="p-3 rounded-lg bg-surface-container-low border border-outline-variant flex items-start justify-between gap-2"
                        >
                          <div>
                            <p className="font-label text-label-md text-on-surface">
                              {c.name} ({c.relationship})
                            </p>
                            <p className="font-mono text-label-md text-primary">
                              {c.phone}
                            </p>
                          </div>
                          {!c.isGuardian && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingContactId(c._id);
                                  setContactForm({
                                    name: c.name,
                                    relationship: c.relationship,
                                    phone: c.phone,
                                  });
                                }}
                                className="text-label-sm text-primary hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteContact(c._id)}
                                className="text-label-sm text-emergency hover:underline"
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleSaveContact}
                    className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-outline-variant"
                  >
                    <input
                      required
                      placeholder="Name *"
                      value={contactForm.name}
                      onChange={(e) =>
                        setContactForm({ ...contactForm, name: e.target.value })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                    <input
                      required
                      placeholder="Relationship *"
                      value={contactForm.relationship}
                      onChange={(e) =>
                        setContactForm({
                          ...contactForm,
                          relationship: e.target.value,
                        })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                    <input
                      required
                      placeholder="10-digit Mobile *"
                      value={contactForm.phone}
                      onChange={(e) =>
                        setContactForm({ ...contactForm, phone: e.target.value })
                      }
                      className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                    <button
                      type="submit"
                      disabled={contactBusy}
                      className="px-3 py-2 rounded-md bg-primary text-on-primary font-label text-label-md disabled:opacity-60"
                    >
                      {contactBusy
                        ? "Saving..."
                        : editingContactId
                        ? "Update"
                        : "+ Add"}
                    </button>
                  </form>
                </section>

                {/* Trigger Emergency Alert */}
                <form
                  onSubmit={handleTriggerEmergency}
                  className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm flex flex-col gap-4"
                >
                  <h2 className="font-headline text-title-lg text-on-surface">
                    2. Send Emergency Alert with Live GPS
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-md bg-surface-container-low p-3.5 rounded-lg border border-outline-variant">
                    <p>
                      <strong>Patient:</strong> {user?.name}
                    </p>
                    <p>
                      <strong>Phone:</strong> {user?.phone}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={emergencyType}
                      onChange={(e) => setEmergencyType(e.target.value)}
                      className="px-3.5 py-2.5 rounded-md border border-outline-variant text-body-md"
                    >
                      <option>Cardiac / Chest Pain</option>
                      <option>Breathing Difficulty</option>
                      <option>Accident / Trauma</option>
                      <option>Pregnancy / Maternity</option>
                      <option>High Fever / Seizure</option>
                      <option>Other Medical Emergency</option>
                    </select>
                    <select
                      value={hospitalId}
                      onChange={(e) => setHospitalId(e.target.value)}
                      className="px-3.5 py-2.5 rounded-md border border-outline-variant text-body-md"
                    >
                      <option value="">Nearest Hospital (Optional)</option>
                      {hospitals.map((h) => (
                        <option key={h._id} value={h._id}>
                          {h.name}
                          {h.address?.city ? ` — ${h.address.city}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <textarea
                    rows={2}
                    placeholder="Brief emergency note (optional)..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="px-3.5 py-2.5 rounded-md border border-outline-variant text-body-md"
                  />

                  <div className="p-4 rounded-lg bg-surface-container-low border border-outline-variant space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-label text-label-lg text-on-surface">
                        Current GPS Location *
                      </span>
                      <button
                        type="button"
                        onClick={handleDetectGps}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-primary-container text-on-primary-container font-label text-label-md"
                      >
                        <span className="material-symbols-outlined text-base">
                          my_location
                        </span>
                        Get Current GPS
                      </button>
                    </div>
                    {gpsStatus.text && (
                      <p
                        className={`font-mono text-label-md ${
                          gpsStatus.type === "error"
                            ? "text-emergency"
                            : "text-primary"
                        }`}
                      >
                        {gpsStatus.text}
                      </p>
                    )}
                    {lat !== null && lng !== null && (
                      <a
                        href={`https://www.google.com/maps?q=${lat},${lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-label-md text-primary underline"
                      >
                        Preview Google Maps Location
                      </a>
                    )}
                    <input
                      type="text"
                      placeholder="Manual address / landmark (used if GPS permission is denied)"
                      value={manualAddress}
                      onChange={(e) => setManualAddress(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-md border border-outline-variant bg-surface text-body-md"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-4 rounded-md bg-emergency text-on-emergency font-headline text-title-md hover:opacity-90 disabled:opacity-60 shadow-sm"
                  >
                    {submitting
                      ? "Capturing GPS & Sending Notifications..."
                      : "Send Emergency Alert Now"}
                  </button>
                </form>
              </>
            )}
          </div>

          {/* Right Column: Notification Delivery & Simplified Tracking */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
              <h2 className="font-headline text-title-lg text-on-surface">
                Emergency Status &amp; Tracking
              </h2>
              {isPatient && (
                <form onSubmit={handleTrack} className="flex gap-2">
                  <input
                    required
                    placeholder="Enter Request ID (e.g. EMG-...)"
                    value={trackCode}
                    onChange={(e) => setTrackCode(e.target.value)}
                    className="flex-1 px-3.5 py-2 rounded-md border border-outline-variant font-mono text-body-md"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-md bg-primary text-on-primary font-label text-label-md"
                  >
                    Track
                  </button>
                </form>
              )}

              {tracked && (
                <div className="pt-2 space-y-4">
                  <div className="flex justify-between items-center gap-2">
                    <span className="font-mono text-mono-md text-primary">
                      {tracked.requestCode}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-emergency-container text-on-emergency-container font-label text-label-sm">
                      {tracked.status}
                    </span>
                  </div>

                  {tracked.location?.mapsUrl && (
                    <a
                      href={tracked.location.mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block p-3 rounded-lg bg-primary-container/50 border border-primary/30 text-label-md text-primary hover:underline break-all"
                    >
                      Google Maps Link: {tracked.location.mapsUrl}
                    </a>
                  )}

                  {/* Active Working Timeline */}
                  <div className="space-y-2">
                    <p className="font-label text-label-md text-on-surface">
                      Active Notification Progress
                    </p>
                    <ol className="space-y-1.5 text-body-md">
                      {ACTIVE_STEPS.map((step) => {
                        const done = isStepDone(step, tracked.status);
                        return (
                          <li
                            key={step}
                            className={`flex items-center gap-2 ${
                              done
                                ? "text-on-accent-container font-semibold"
                                : "text-outline"
                            }`}
                          >
                            <span className="material-symbols-outlined text-base">
                              {done ? "check_circle" : "radio_button_unchecked"}
                            </span>
                            <span>{step}</span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>

                  {/* Per-Contact SMS Delivery Status */}
                  {tracked.smsDeliveries?.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-outline-variant">
                      <p className="font-label text-label-md text-on-surface">
                        SMS Delivery Status
                      </p>
                      {tracked.smsDeliveries.map((d, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-md bg-surface-container-low border border-outline-variant text-label-md flex flex-col gap-0.5"
                        >
                          <div className="flex justify-between items-center gap-2">
                            <span className="font-medium text-on-surface">
                              {d.name} ({d.phone})
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-label ${
                                d.status === "SENT"
                                  ? "bg-accent-container text-on-accent-container"
                                  : "bg-emergency-container text-on-emergency-container"
                              }`}
                            >
                              {d.status}
                            </span>
                          </div>
                          {d.error && (
                            <span className="text-[11px] text-on-surface-variant">
                              {d.error}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Disabled Future Ambulance Stages */}
                  <div className="space-y-1.5 pt-2 border-t border-outline-variant opacity-60">
                    <p className="font-label text-label-sm text-on-surface-variant">
                      Ambulance Dispatch (Coming Soon)
                    </p>
                    <ol className="space-y-1 text-label-md text-outline">
                      {COMING_SOON_STEPS.map((step) => (
                        <li key={step} className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <span className="material-symbols-outlined text-base">
                              schedule
                            </span>
                            {step}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-surface-container-low text-[10px]">
                            Coming Soon
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}
            </section>

            {isPatient && myEmergencies.length > 0 && (
              <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-3">
                <h3 className="font-headline text-title-md">
                  My Recent Emergency Requests
                </h3>
                {myEmergencies.slice(0, 5).map((emg) => (
                  <button
                    key={emg._id}
                    type="button"
                    onClick={() => {
                      setTrackCode(emg.requestCode);
                      setTracked(emg);
                    }}
                    className="w-full text-left p-3 rounded-md bg-surface-container-low border border-outline-variant flex justify-between items-center hover:border-primary"
                  >
                    <span className="font-mono text-mono-md text-primary">
                      {emg.requestCode}
                    </span>
                    <span className="text-label-md">{emg.status}</span>
                  </button>
                ))}
              </section>
            )}
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
