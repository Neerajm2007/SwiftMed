import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  ShieldAlert,
  Star,
  Trash2,
  UserPlus,
  Users,
  WifiOff,
} from "lucide-react";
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
  stopEmergencyTrackingApi,
  trackEmergencyApi,
  updateEmergencyContactApi,
  updateEmergencyLocationApi,
} from "../services/api";
import {
  buildMapsUrl,
  buildTelHref,
  buildWhatsAppUrl,
  captureLiveGps,
  formatLocationShareText,
  formatTimeIST,
  getCachedContacts,
  isContactPickerSupported,
  isMobileDevice,
  normalizeIndianPhoneClient,
  openWhatsAppChat,
  pickPhoneContact,
  saveCachedContacts,
  sortPrimaryFirst,
} from "../utils/emergencyHelpers";

const ACTIVE_STEPS = [
  "Emergency Requested",
  "Admin Notified",
  "Ambulance Assigned",
  "Driver Accepted",
  "Ambulance On the Way",
  "Arrived",
  "Completed",
];

const DEFAULT_EMERGENCY_NUMBER = "+919353983158";

const RELATIONSHIP_PRESETS = [
  "Mother",
  "Father",
  "Brother",
  "Sister",
  "Spouse",
  "Friend",
  "Guardian",
];

export default function EmergencyPage() {
  const { user, profile, isAuthenticated, loading: authLoading } = useAuth();
  const userId = user?._id || user?.id || "";
  const isPatient = isAuthenticated && user?.role === "patient";

  const [hospitals, setHospitals] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [contactForm, setContactForm] = useState({
    name: "",
    relationship: "",
    phone: "",
    email: "",
    isPrimary: false,
  });
  const [editingContactId, setEditingContactId] = useState("");
  const [contactBusy, setContactBusy] = useState(false);

  const [hospitalId, setHospitalId] = useState("");
  const [emergencyType, setEmergencyType] = useState("Medical Emergency");
  const [description, setDescription] = useState("");
  const [manualAddress, setManualAddress] = useState("");

  // Live GPS state — NEVER populated with fake or hardcoded coordinates
  const [gpsState, setGpsState] = useState({
    status: "idle", // "idle" | "capturing" | "captured" | "permission_denied" | "error"
    lat: null,
    lng: null,
    accuracy: null,
    capturedAt: null,
    error: "",
  });

  // Emergency Call confirmation state
  const [selectedCallContactId, setSelectedCallContactId] = useState("");
  const [confirmingCallTarget, setConfirmingCallTarget] = useState(null);
  const [callStatus, setCallStatus] = useState({
    state: "ready", // "ready" | "awaiting_confirm" | "dialer_opened"
    text: "",
  });

  const [submitting, setSubmitting] = useState(false);
  const [sosActive, setSosActive] = useState(false);
  const [activeAlert, setActiveAlert] = useState(null);
  const [liveTrackingUrl, setLiveTrackingUrl] = useState("");
  const [liveTrackingStatus, setLiveTrackingStatus] = useState("inactive"); // "inactive" | "active" | "stopped" | "unavailable"
  const [lastLiveUpdateAt, setLastLiveUpdateAt] = useState(null);
  const [stoppingTracking, setStoppingTracking] = useState(false);
  const watchIdRef = useRef(null);
  const lastSentRef = useRef(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareMsg, setShareMsg] = useState("");
  const [whatsappStatus, setWhatsappStatus] = useState({
    state: "idle", // "idle" | "opened" | "popup_blocked" | "no_gps" | "no_contact"
    url: "",
    contactName: "",
    contactPhone: "",
    text: "",
  });

  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [tracked, setTracked] = useState(null);
  const [trackCode, setTrackCode] = useState("");
  const [myEmergencies, setMyEmergencies] = useState([]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const orderedContacts = useMemo(() => sortPrimaryFirst(contacts), [contacts]);

  const activeCallContact = useMemo(() => {
    if (orderedContacts.length === 0) return null;
    return (
      orderedContacts.find((c) => c._id === selectedCallContactId) ||
      orderedContacts[0]
    );
  }, [orderedContacts, selectedCallContactId]);

  const liveMapsUrl = useMemo(
    () =>
      gpsState.status === "captured"
        ? buildMapsUrl(gpsState.lat, gpsState.lng)
        : "",
    [gpsState.status, gpsState.lat, gpsState.lng]
  );

  const primaryWhatsAppMessage = useMemo(() => {
    if (gpsState.status !== "captured" || !liveMapsUrl) return "";
    return formatLocationShareText({
      patientName: user?.name,
      patientPhone: user?.phone,
      requestCode: activeAlert?.requestCode || "",
      emergencyType,
      lat: gpsState.lat,
      lng: gpsState.lng,
      mapsUrl: liveMapsUrl,
      capturedAt: gpsState.capturedAt,
    });
  }, [
    gpsState.status,
    gpsState.lat,
    gpsState.lng,
    gpsState.capturedAt,
    liveMapsUrl,
    user?.name,
    user?.phone,
    activeAlert?.requestCode,
    emergencyType,
  ]);

  const activeWhatsAppUrl = useMemo(() => {
    if (!activeCallContact?.phone || !primaryWhatsAppMessage) return "";
    return buildWhatsAppUrl(activeCallContact.phone, primaryWhatsAppMessage);
  }, [activeCallContact?.phone, primaryWhatsAppMessage]);

  useEffect(() => {
    getHospitalsApi()
      .then((res) => setHospitals(res.data || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isPatient || !userId) return;
    const cached = getCachedContacts(userId);
    if (cached.length > 0) setContacts(cached);
  }, [isPatient, userId]);

  const loadPatientEmergencyData = useCallback(async () => {
    if (!isPatient) return;
    try {
      const [cRes, eRes] = await Promise.all([
        getEmergencyContactsApi(),
        getMyEmergenciesApi(),
      ]);
      const sorted = sortPrimaryFirst(cRes.data || []);
      setContacts(sorted);
      if (userId) saveCachedContacts(userId, sorted);
      setMyEmergencies(eRes.data || []);
    } catch {
      if (userId) {
        const cached = getCachedContacts(userId);
        if (cached.length > 0) setContacts(cached);
      }
    }
  }, [isPatient, userId]);

  useEffect(() => {
    loadPatientEmergencyData();
  }, [loadPatientEmergencyData]);

  const persistContacts = (list) => {
    const sorted = sortPrimaryFirst(list || []);
    setContacts(sorted);
    if (userId) saveCachedContacts(userId, sorted);
  };

  const handleSaveContact = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    const trimmedName = contactForm.name.trim();
    const trimmedRel = contactForm.relationship.trim();
    const normalizedPhone = normalizeIndianPhoneClient(contactForm.phone);

    if (!trimmedName || !trimmedRel) {
      setError("Please enter both contact name and relationship.");
      return;
    }
    if (!normalizedPhone) {
      setError(
        "Please enter a valid 10-digit Indian mobile number (starting with 6–9)."
      );
      return;
    }

    setContactBusy(true);
    try {
      const payload = {
        name: trimmedName,
        relationship: trimmedRel,
        phone: normalizedPhone,
        email: contactForm.email?.trim() || "",
        isPrimary: Boolean(contactForm.isPrimary),
      };
      const res = editingContactId
        ? await updateEmergencyContactApi(editingContactId, payload)
        : await addEmergencyContactApi(payload);
      persistContacts(res.data || []);
      setContactForm({ name: "", relationship: "", phone: "", email: "", isPrimary: false });
      setEditingContactId("");
      setSuccessMsg(
        res.message ||
          (editingContactId
            ? "Emergency contact updated."
            : "Emergency contact saved.")
      );
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Could not save emergency contact. Check your connection and try again."
      );
    } finally {
      setContactBusy(false);
    }
  };

  const handleTogglePrimary = async (id, nextIsPrimary) => {
    setError("");
    setSuccessMsg("");
    try {
      const res = await updateEmergencyContactApi(id, {
        isPrimary: Boolean(nextIsPrimary),
      });
      persistContacts(res.data || []);
      setSuccessMsg(
        nextIsPrimary
          ? "Contact marked as primary. Multiple contacts can be primary."
          : "Primary status removed from contact."
      );
    } catch (err) {
      setError(
        err?.response?.data?.message || "Could not update primary contact."
      );
    }
  };

  const handleDeleteContact = async (id) => {
    setError("");
    setSuccessMsg("");
    try {
      const res = await deleteEmergencyContactApi(id);
      persistContacts(res.data || []);
      if (selectedCallContactId === id) setSelectedCallContactId("");
      setSuccessMsg("Emergency contact removed.");
    } catch (err) {
      setError(err?.response?.data?.message || "Could not delete emergency contact.");
    }
  };

  const handlePickFromPhone = async () => {
    setError("");
    setSuccessMsg("");
    try {
      const picked = await pickPhoneContact();
      if (!picked) return;
      const normalized = normalizeIndianPhoneClient(picked.rawPhone);
      setContactForm((prev) => ({
        ...prev,
        name: picked.name || prev.name,
        phone: normalized || picked.rawPhone,
      }));
      if (!normalized && picked.rawPhone) {
        setError(
          "Selected contact number is not a valid 10-digit Indian mobile number. Please edit before saving."
        );
      } else {
        setSuccessMsg(
          `Selected "${picked.name || "contact"}" from phone. Choose relationship and tap Save.`
        );
      }
    } catch (err) {
      setError(err.message || "Could not access phone contacts.");
    }
  };

  const handleCaptureLiveGps = async () => {
    setGpsState({
      status: "capturing",
      lat: null,
      lng: null,
      accuracy: null,
      capturedAt: null,
      error: "",
    });
    try {
      const coords = await captureLiveGps();
      setGpsState({
        status: "captured",
        lat: coords.lat,
        lng: coords.lng,
        accuracy: coords.accuracy,
        capturedAt: coords.capturedAt,
        error: "",
      });
      return coords;
    } catch (err) {
      setGpsState({
        status:
          err?.errorCode === "PERMISSION_DENIED" ? "permission_denied" : "error",
        lat: null,
        lng: null,
        accuracy: null,
        capturedAt: null,
        error:
          err?.message ||
          "Could not capture live GPS location. Please enable Location Services.",
      });
      return null;
    }
  };

  /**
   * Simplified SOS activation:
   * 1. Captures strictly LIVE GPS location (shows clear error if denied/unavailable — never fakes coords).
   * 2. Records the emergency request ID & notifies hospital/admin in-app when online.
   * 3. Displays GPS Location Status + Emergency Call Status with native tel: confirmation.
   */
  const handleActivateSos = async () => {
    if (submitting) return;
    setError("");
    setSuccessMsg("");
    setShareMsg("");
    setCopiedLink(false);
    setConfirmingCallTarget(null);

    if (orderedContacts.length === 0) {
      setError(
        "Please add at least one emergency contact before activating SOS. For immediate life-threatening danger, call 112."
      );
      return;
    }

    const primaryContact = orderedContacts[0];
    const hasValidPrimaryPhone = Boolean(
      normalizeIndianPhoneClient(primaryContact?.phone)
    );

    setSubmitting(true);
    setSosActive(true);
    setWhatsappStatus({
      state: "idle",
      url: "",
      contactName: primaryContact.name,
      contactPhone: primaryContact.phone,
      text: "",
    });
    setCallStatus({
      state: "ready",
      text: `Ready to call ${activeCallContact?.name || primaryContact.name} (${
        activeCallContact?.phone || primaryContact.phone
      }). Confirm before opening dialer.`,
    });

    let liveCoords = null;

    try {
      // Capture fresh live GPS coordinates right on this tab
      liveCoords = await handleCaptureLiveGps();

      // SMS-ONLY SOS requirement: do NOT open WhatsApp, do NOT auto-call,
      // do NOT send emails, and do NOT send Firebase push/chat messages.
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setError(
          liveCoords
            ? "Offline: Fresh GPS captured, but SMS alert could not be sent without internet."
            : "Offline and GPS unavailable. Allow location permission and reconnect to send your SMS SOS alert."
        );
      } else if (!liveCoords && !manualAddress.trim()) {
        setError(
          "Fresh GPS location could not be captured. Allow location permission and retry to send your live location via SMS."
        );
      } else {
        const res = await createEmergencyApi({
          patientName: user?.name,
          patientPhone: user?.phone,
          bloodGroup: profile?.bloodGroup,
          hospitalId: hospitalId || undefined,
          emergencyType,
          description: description.trim() || "SOS activated by patient.",
          location: {
            lat: liveCoords ? liveCoords.lat : null,
            lng: liveCoords ? liveCoords.lng : null,
            accuracy: liveCoords?.accuracy ?? undefined,
            capturedAt: liveCoords?.capturedAt || undefined,
            manualAddress: manualAddress.trim(),
            isGps: Boolean(liveCoords),
          },
        });

        setActiveAlert(res.data);
        setTracked(res.data);
        setTrackCode(res.data.requestCode);
        setLiveTrackingUrl(
          res.liveTrackingUrl ||
            (res.data?.requestCode
              ? `${window.location.origin}/emergency/track/${res.data.requestCode}`
              : "")
        );
        const initialTrackStatus =
          res.data?.liveTracking?.status ||
          (liveCoords ? "active" : "unavailable");
        setLiveTrackingStatus(initialTrackStatus);
        if (res.data?.liveTracking?.lastUpdatedAt) {
          setLastLiveUpdateAt(res.data.liveTracking.lastUpdatedAt);
        }
        const emailStatus = res.data?.emailAlert?.status;
        const emailLabel =
          emailStatus === "sent"
            ? `Email sent (${res.data.emailAlert.sentTo?.length || 1})`
            : emailStatus === "partial"
            ? `Email partial (${res.data.emailAlert.sentTo?.length || 0} sent)`
            : emailStatus === "not_configured"
            ? "Email SMTP not configured"
            : emailStatus === "failed"
            ? "Email failed"
            : "No email recipients";
        const dialPhone =
          activeCallContact?.phone ||
          res.data?.guardianContact?.phone ||
          DEFAULT_EMERGENCY_NUMBER;
        setSuccessMsg(
          res.deduplicated
            ? `Active SOS request ${res.data.requestCode} shown below (duplicate prevented).`
            : `SOS Request ${res.data.requestCode} recorded. ${emailLabel}.`
        );

        await loadPatientEmergencyData();

        // Directly open the device phone dialer for the emergency contact
        const telHref = buildTelHref(dialPhone);
        if (telHref) {
          setCallStatus({
            state: "dialer_opened",
            text: `Opening phone dialer for ${
              activeCallContact?.name || "Emergency Contact"
            } (${dialPhone})...`,
          });
          window.location.href = telHref;
        }
      }
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Could not send SOS SMS alert. Please check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestCallConfirm = (contact) => {
    if (!contact?.phone) return;
    setConfirmingCallTarget(contact);
    setCallStatus({
      state: "awaiting_confirm",
      text: `Confirm calling ${contact.name} (${contact.phone}) before opening your phone dialer.`,
    });
  };

  const handleConfirmCallClicked = (contact) => {
    setConfirmingCallTarget(null);
    setCallStatus({
      state: "dialer_opened",
      text: isMobileDevice()
        ? `Opening native phone dialer for ${contact.name} (${contact.phone})...`
        : `Requested phone dialer for ${contact.name} (${contact.phone}). On desktop without a calling app, dial ${contact.phone} on your phone.`,
    });
  };

  const handleCancelCallConfirm = () => {
    setConfirmingCallTarget(null);
    setCallStatus({
      state: "ready",
      text: "Call cancelled. You can confirm a call anytime below.",
    });
  };

  const handleCopyAlertMessage = async () => {
    if (!primaryWhatsAppMessage) {
      setError("Capture your live GPS location first before copying.");
      return;
    }
    setShareMsg("");
    try {
      await navigator.clipboard.writeText(primaryWhatsAppMessage);
      setCopiedLink(true);
      setShareMsg(
        `Emergency SOS message copied. Paste it in WhatsApp or SMS to ${
          activeCallContact
            ? `${activeCallContact.name} (${activeCallContact.phone})`
            : "your emergency contact"
        }.`
      );
      setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      setError("Could not copy automatically. Please copy the Google Maps link manually.");
    }
  };

  const handleCopyMapsLink = async () => {
    if (!liveMapsUrl) return;
    try {
      await navigator.clipboard.writeText(liveMapsUrl);
      setCopiedLink(true);
      setShareMsg("Google Maps link copied to clipboard.");
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setError("Could not copy automatically. Please copy the link manually.");
    }
  };

  // Periodically send real GPS updates while SOS live tracking is active
  useEffect(() => {
    if (
      liveTrackingStatus !== "active" ||
      !activeAlert?._id ||
      typeof navigator === "undefined" ||
      !navigator.geolocation
    ) {
      if (watchIdRef.current !== null && navigator?.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return undefined;
    }

    const emergencyId = activeAlert._id;
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const now = Date.now();
        if (now - lastSentRef.current < 10000) return;
        lastSentRef.current = now;
        const { latitude, longitude, accuracy } = pos.coords;
        setGpsState((prev) => ({
          ...prev,
          status: "captured",
          lat: latitude,
          lng: longitude,
          accuracy,
          capturedAt: new Date(pos.timestamp || now).toISOString(),
        }));
        try {
          const upd = await updateEmergencyLocationApi(emergencyId, {
            lat: latitude,
            lng: longitude,
            accuracy,
          });
          setLastLiveUpdateAt(
            upd?.data?.liveTracking?.lastUpdatedAt || new Date().toISOString()
          );
        } catch (err) {
          if (err?.response?.status === 409 || err?.response?.status === 410) {
            setLiveTrackingStatus("stopped");
          }
        }
      },
      () => {
        setLiveTrackingStatus("unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => {
      if (watchIdRef.current !== null && navigator?.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [liveTrackingStatus, activeAlert?._id]);

  const handleStopLiveTracking = async () => {
    if (!activeAlert?._id || stoppingTracking) return;
    setStoppingTracking(true);
    try {
      await stopEmergencyTrackingApi(activeAlert._id);
      setLiveTrackingStatus("stopped");
      setSuccessMsg("Live emergency location tracking stopped.");
    } catch (err) {
      setError(
        err?.response?.data?.message || "Could not stop live location tracking."
      );
    } finally {
      setStoppingTracking(false);
    }
  };

  const handleResetSos = () => {
    if (watchIdRef.current !== null && navigator?.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setSosActive(false);
    setActiveAlert(null);
    setLiveTrackingUrl("");
    setLiveTrackingStatus("inactive");
    setLastLiveUpdateAt(null);
    setConfirmingCallTarget(null);
    setShareMsg("");
    setError("");
    setSuccessMsg("");
    setCallStatus({ state: "ready", text: "" });
    setWhatsappStatus({
      state: "idle",
      url: "",
      contactName: "",
      contactPhone: "",
      text: "",
    });
  };

  const handleTrack = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const res = await trackEmergencyApi(trackCode);
      setTracked(res.data);
      setActiveAlert(res.data);
    } catch (err) {
      setTracked(null);
      setError(err?.response?.data?.message || "Emergency request not found.");
    }
  };

  const isStepDone = (step, status) => {
    if (!status || status === "Cancelled") {
      return false;
    }
    const rank = {
      Pending: 1,
      "Emergency Requested": 1,
      Requested: 1,
      "Admin Notified": 2,
      "Emergency Contacts Notified": 2,
      Assigned: 3,
      "Ambulance Assigned": 3,
      Accepted: 4,
      "Ambulance On the Way": 5,
      "On the Way": 5,
      Arrived: 6,
      "Patient Picked Up": 6,
      Completed: 7,
    };
    const stepRank = {
      "Emergency Requested": 1,
      "Admin Notified": 2,
      "Ambulance Assigned": 3,
      "Driver Accepted": 4,
      "Ambulance On the Way": 5,
      Arrived: 6,
      Completed: 7,
    };
    const current = rank[status] || 0;
    const target = stepRank[step] || 99;
    return current >= target;
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-secondary text-on-surface">
      <PublicHeader />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {isOffline && (
          <div
            role="status"
            className="rounded-lg bg-warning-container text-on-warning-container border border-warning/40 px-4 py-3 flex items-center gap-2 text-body-md"
          >
            <WifiOff className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              <strong>Offline mode:</strong> Live GPS (when enabled) and native
              phone calling still work without internet.
            </span>
          </div>
        )}

        {/* Header Banner */}
        <section className="rounded-xl bg-surface border border-emergency/30 p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h1 className="font-headline text-headline-sm text-emergency flex items-center gap-2">
              <ShieldAlert className="w-6 h-6 shrink-0" aria-hidden="true" />
              <span>Emergency SOS — Live GPS &amp; Phone Call</span>
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              Capture and share your <strong>live GPS location</strong> via Google
              Maps, notify hospital admins, and place a{" "}
              <strong>confirmed phone call</strong> to your saved emergency contact
              using your device&apos;s native dialer.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              handleRequestCallConfirm({
                _id: "emergency-112",
                name: "National Emergency Services",
                relationship: "Emergency Helpline",
                phone: "112",
              })
            }
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-emergency-container text-emergency border border-emergency/40 font-label text-label-lg hover:bg-emergency hover:text-on-emergency transition-colors shrink-0"
          >
            <Phone className="w-5 h-5" aria-hidden="true" />
            <span>Call 112 (Fallback)</span>
          </button>
        </section>

        {/* Global Call Confirmation Box */}
        {confirmingCallTarget && (
          <section
            role="dialog"
            aria-modal="false"
            aria-label="Confirm Emergency Phone Call"
            className="rounded-xl bg-surface border-2 border-emergency p-5 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <p className="font-headline text-title-md text-emergency flex items-center gap-2">
                <Phone className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Confirm Emergency Call</span>
              </p>
              <p className="text-body-md text-on-surface">
                Open your device&apos;s phone dialer to call{" "}
                <strong>{confirmingCallTarget.name}</strong> (
                {confirmingCallTarget.relationship}) at{" "}
                <strong className="font-mono">{confirmingCallTarget.phone}</strong>?
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <a
                href={buildTelHref(confirmingCallTarget.phone)}
                onClick={() => handleConfirmCallClicked(confirmingCallTarget)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-emergency text-on-emergency font-label text-label-md hover:opacity-90"
              >
                <Phone className="w-4 h-4" aria-hidden="true" />
                <span>Confirm &amp; Open Dialer</span>
              </a>
              <button
                type="button"
                onClick={handleCancelCallConfirm}
                className="px-4 py-2.5 rounded-md border border-outline-variant text-on-surface font-label text-label-md hover:bg-surface-container-low"
              >
                Cancel
              </button>
            </div>
          </section>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md flex items-start gap-2"
          >
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}
        {successMsg && (
          <div
            role="status"
            className="rounded-md bg-accent-container text-on-accent-container px-4 py-3 text-body-md flex items-start gap-2"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="min-w-0 break-words">{successMsg}</span>
          </div>
        )}

        {authLoading ? (
          <section className="bg-surface rounded-xl border border-outline-variant p-8 shadow-sm text-center">
            <p className="font-body text-body-md text-on-surface-variant">
              Verifying your SwiftMed session...
            </p>
          </section>
        ) : !isPatient ? (
          <section className="bg-surface rounded-xl border border-outline-variant p-8 shadow-sm text-center space-y-4">
            <h2 className="font-headline text-title-lg text-on-surface">
              Patient Sign-In Required for Personal SOS
            </h2>
            <p className="text-body-md text-on-surface-variant max-w-xl mx-auto">
              Sign in with your Patient account to manage emergency contacts,
              capture live GPS location, notify hospital admins, and confirm calls
              to your family. For immediate danger, tap{" "}
              <strong>Call 112 (Fallback)</strong> above.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to="/login"
                className="px-6 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg"
              >
                Patient Login
              </Link>
              <Link
                to="/register"
                className="px-6 py-2.5 rounded-md border border-outline-variant text-on-surface font-label text-label-lg"
              >
                Register Patient
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Red SOS Hero */}
            <section className="rounded-2xl bg-gradient-to-br from-emergency to-red-700 text-on-emergency p-6 sm:p-8 shadow-md flex flex-col lg:flex-row items-center justify-between gap-6">
              <div className="flex flex-col sm:flex-row items-center gap-6 text-center sm:text-left">
                <button
                  type="button"
                  onClick={handleActivateSos}
                  disabled={submitting}
                  aria-label="Activate SOS Emergency"
                  className="w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-surface text-emergency border-8 border-red-200 shadow-xl flex flex-col items-center justify-center gap-1 font-headline hover:scale-105 active:scale-95 transition-transform disabled:opacity-80 disabled:hover:scale-100 shrink-0"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-9 h-9 animate-spin" aria-hidden="true" />
                      <span className="text-label-md font-semibold">Capturing</span>
                    </>
                  ) : (
                    <>
                      <span className="text-4xl font-bold tracking-wider">SOS</span>
                      <span className="text-label-sm uppercase tracking-wide">
                        Activate Alert
                      </span>
                    </>
                  )}
                </button>

                <div className="space-y-2 max-w-md">
                  <h2 className="font-headline text-headline-sm">
                    Emergency Assistance
                  </h2>
                  {activeCallContact ? (
                    <p className="text-body-md text-on-emergency/95">
                      Emergency Contact:{" "}
                      <strong>
                        {activeCallContact.name} ({activeCallContact.relationship})
                      </strong>{" "}
                      &mdash;{" "}
                      <span className="font-mono">{activeCallContact.phone}</span>
                    </p>
                  ) : (
                    <p className="text-body-md text-yellow-100">
                      Add an emergency contact below before activating SOS.
                    </p>
                  )}
                  <div className="flex flex-wrap justify-center sm:justify-start gap-2 pt-1">
                    {activeCallContact && (
                      <a
                        href={buildTelHref(activeCallContact.phone)}
                        onClick={() => handleConfirmCallClicked(activeCallContact)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-surface text-emergency font-label text-label-md shadow-sm hover:bg-red-50"
                      >
                        <Phone className="w-4 h-4" aria-hidden="true" />
                        <span>Call {activeCallContact.name}</span>
                      </a>
                    )}
                    {sosActive && (
                      <button
                        type="button"
                        onClick={handleResetSos}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-white/20 hover:bg-white/30 text-on-emergency text-label-md"
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 w-full lg:w-64 shrink-0">
                <div className="bg-white/10 rounded-lg p-3 space-y-2">
                  <label className="block text-label-sm text-on-emergency/90">
                    Emergency Type
                    <select
                      value={emergencyType}
                      onChange={(e) => setEmergencyType(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-md bg-surface text-on-surface text-body-md"
                    >
                      <option>Medical Emergency</option>
                      <option>Cardiac / Chest Pain</option>
                      <option>Breathing Difficulty</option>
                      <option>Accident / Trauma</option>
                      <option>Pregnancy / Maternity</option>
                      <option>High Fever / Seizure</option>
                      <option>Personal Safety / Need Help</option>
                    </select>
                  </label>
                  <label className="block text-label-sm text-on-emergency/90">
                    Hospital (Optional)
                    <select
                      value={hospitalId}
                      onChange={(e) => setHospitalId(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-md bg-surface text-on-surface text-body-md"
                    >
                      <option value="">Any Nearby Hospital</option>
                      {hospitals.map((h) => (
                        <option key={h._id} value={h._id}>
                          {h.name}
                          {h.address?.city ? ` — ${h.address.city}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </section>

            {/* Simplified SOS Status Panel — ONLY GPS Location Status & Emergency Call Status */}
            {(sosActive || gpsState.status !== "idle") && (
              <section className="bg-surface rounded-xl border-2 border-emergency/40 p-6 shadow-sm space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline-variant">
                  <h2 className="font-headline text-title-lg text-emergency flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5" aria-hidden="true" />
                    <span>SOS Status</span>
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-label-sm">
                    {activeAlert?.requestCode && (
                      <span className="px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container font-mono">
                        ID: {activeAlert.requestCode}
                      </span>
                    )}
                    {activeAlert && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-label ${
                          activeAlert.adminNotified
                            ? "bg-accent-container text-on-accent-container"
                            : "bg-warning-container text-on-warning-container"
                        }`}
                      >
                        <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {activeAlert.adminNotified
                          ? "Hospital / Admin Notified"
                          : "Admin Notification Pending"}
                      </span>
                    )}
                    {activeAlert?.emailAlert?.status && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-label ${
                          activeAlert.emailAlert.status === "sent"
                            ? "bg-accent-container text-on-accent-container"
                            : activeAlert.emailAlert.status === "failed"
                            ? "bg-emergency-container text-on-emergency-container"
                            : "bg-warning-container text-on-warning-container"
                        }`}
                        title={activeAlert.emailAlert.message || ""}
                      >
                        {activeAlert.emailAlert.status === "sent"
                          ? `Auto Email Sent (${activeAlert.emailAlert.sentTo?.length || 1})`
                          : activeAlert.emailAlert.status === "partial"
                          ? `Auto Email Partial (${activeAlert.emailAlert.sentTo?.length || 0} sent)`
                          : activeAlert.emailAlert.status === "not_configured"
                          ? "Auto Email: SMTP Not Set"
                          : activeAlert.emailAlert.status === "failed"
                          ? "Auto Email Failed"
                          : "Auto Email: No Contact Email"}
                      </span>
                    )}
                    {activeAlert?._id && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-label ${
                          liveTrackingStatus === "active"
                            ? "bg-accent-container text-on-accent-container"
                            : liveTrackingStatus === "stopped"
                            ? "bg-surface-container-high text-on-surface-variant"
                            : "bg-warning-container text-on-warning-container"
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        Live Tracking:{" "}
                        {liveTrackingStatus === "active"
                          ? "Active"
                          : liveTrackingStatus === "stopped"
                          ? "Stopped"
                          : "Location unavailable"}
                      </span>
                    )}
                    {liveTrackingUrl && activeAlert?._id && (
                      <a
                        href={liveTrackingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary text-on-primary font-label hover:opacity-90"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        Open Live Map
                      </a>
                    )}
                    {liveTrackingStatus === "active" && activeAlert?._id && (
                      <button
                        type="button"
                        disabled={stoppingTracking}
                        onClick={handleStopLiveTracking}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emergency text-on-emergency font-label hover:opacity-90 disabled:opacity-60"
                      >
                        {stoppingTracking ? "Stopping..." : "Stop Tracking"}
                      </button>
                    )}
                    {lastLiveUpdateAt && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-low text-on-surface-variant font-label">
                        Last update: {formatTimeIST(lastLiveUpdateAt)}
                      </span>
                    )}
                    {activeAlert?.fcmAlert?.status && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-label ${
                          activeAlert.fcmAlert.status === "sent"
                            ? "bg-accent-container text-on-accent-container"
                            : activeAlert.fcmAlert.status === "failed"
                            ? "bg-emergency-container text-on-emergency-container"
                            : "bg-warning-container text-on-warning-container"
                        }`}
                        title={activeAlert.fcmAlert.message || ""}
                      >
                        {activeAlert.fcmAlert.status === "sent"
                          ? `Push Sent (${activeAlert.fcmAlert.sentCount || 0})`
                          : activeAlert.fcmAlert.status === "partial"
                          ? `Push Partial (${activeAlert.fcmAlert.sentCount || 0})`
                          : activeAlert.fcmAlert.status === "not_configured"
                          ? "Firebase Push: Pending Setup"
                          : activeAlert.fcmAlert.status === "failed"
                          ? "Firebase Push Failed"
                          : "Push: No Registered Devices"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Card 1: GPS Location Status */}
                  <div className="p-5 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-headline text-title-md text-on-surface">
                        <MapPin className="w-5 h-5 text-primary" aria-hidden="true" />
                        <span>GPS Location Status</span>
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-label-sm font-label ${
                          gpsState.status === "captured"
                            ? "bg-accent-container text-on-accent-container"
                            : gpsState.status === "capturing"
                            ? "bg-primary-container text-on-primary-container"
                            : "bg-emergency-container text-on-emergency-container"
                        }`}
                      >
                        {gpsState.status === "captured"
                          ? "Live GPS Captured"
                          : gpsState.status === "capturing"
                          ? "Capturing..."
                          : gpsState.status === "permission_denied"
                          ? "Permission Denied"
                          : "GPS Unavailable"}
                      </span>
                    </div>

                    {gpsState.status === "captured" ? (
                      <>
                        <div className="grid grid-cols-2 gap-2 font-mono text-label-md bg-surface p-3 rounded-lg border border-outline-variant">
                          <div>
                            <span className="block text-[11px] font-sans text-on-surface-variant">
                              Latitude
                            </span>
                            <strong>{gpsState.lat.toFixed(6)}</strong>
                          </div>
                          <div>
                            <span className="block text-[11px] font-sans text-on-surface-variant">
                              Longitude
                            </span>
                            <strong>{gpsState.lng.toFixed(6)}</strong>
                          </div>
                        </div>
                        <p className="text-label-sm text-on-surface-variant">
                          Captured: {formatTimeIST(gpsState.capturedAt)}
                          {gpsState.accuracy !== null
                            ? ` • Accuracy: ±${Math.round(gpsState.accuracy)}m`
                            : ""}
                        </p>
                        <a
                          href={liveMapsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-label-md text-primary font-label hover:underline break-all"
                        >
                          <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{liveMapsUrl}</span>
                        </a>
                        <div className="flex flex-wrap gap-2 pt-1">
                          {activeWhatsAppUrl ? (
                            <a
                              href={activeWhatsAppUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                setWhatsappStatus({
                                  state: "opened",
                                  url: activeWhatsAppUrl,
                                  contactName: activeCallContact?.name || "",
                                  contactPhone: activeCallContact?.phone || "",
                                  text: `WhatsApp opened for ${
                                    activeCallContact?.name || "your contact"
                                  } (${
                                    activeCallContact?.phone || ""
                                  }) with your captured location pre-filled. Please press Send in WhatsApp.`,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-accent text-on-accent font-label text-label-md hover:opacity-90"
                            >
                              <MessageCircle className="w-4 h-4" aria-hidden="true" />
                              <span>
                                Send via WhatsApp
                                {activeCallContact ? ` (${activeCallContact.name})` : ""}
                              </span>
                            </a>
                          ) : null}
                          <button
                            type="button"
                            onClick={handleCopyAlertMessage}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-primary text-primary font-label text-label-md hover:bg-primary-container"
                          >
                            <Copy className="w-4 h-4" aria-hidden="true" />
                            <span>{copiedLink ? "Copied!" : "Copy Emergency Message"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyMapsLink}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-outline-variant text-on-surface font-label text-label-md"
                          >
                            <Copy className="w-4 h-4" aria-hidden="true" />
                            <span>Copy Location Link</span>
                          </button>
                        </div>

                        {whatsappStatus.state !== "idle" && (
                          <div
                            className={`rounded-lg p-3 border text-label-sm space-y-2 ${
                              whatsappStatus.state === "opened"
                                ? "bg-accent-container/60 border-accent/30 text-on-accent-container"
                                : "bg-warning-container/60 border-warning/40 text-on-warning-container"
                            }`}
                          >
                            <p>{whatsappStatus.text}</p>
                            {whatsappStatus.state === "popup_blocked" &&
                              whatsappStatus.url && (
                                <a
                                  href={whatsappStatus.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-accent text-on-accent font-label text-label-sm hover:opacity-90"
                                >
                                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                                  <span>Open WhatsApp to Send</span>
                                </a>
                              )}
                          </div>
                        )}

                        {shareMsg && (
                          <p className="text-label-sm text-on-accent-container">
                            {shareMsg}
                          </p>
                        )}
                      </>
                    ) : gpsState.status === "capturing" ? (
                      <p className="text-body-md text-on-surface-variant flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Requesting live GPS coordinates from your device...</span>
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-body-md text-emergency">
                          {gpsState.error ||
                            "Live GPS location has not been captured yet."}
                        </p>
                        {manualAddress.trim() && (
                          <p className="text-label-md text-on-surface-variant">
                            Manual address (not live GPS):{" "}
                            <strong>{manualAddress.trim()}</strong>
                          </p>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleCaptureLiveGps}
                      disabled={gpsState.status === "capturing"}
                      className="self-start text-label-md text-primary underline mt-auto disabled:opacity-60"
                    >
                      Retry Live GPS
                    </button>
                  </div>

                  {/* Card 2: Emergency Call Status */}
                  <div className="p-5 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-headline text-title-md text-on-surface">
                        <Phone className="w-5 h-5 text-emergency" aria-hidden="true" />
                        <span>Emergency Call Status</span>
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-label-sm font-label ${
                          callStatus.state === "dialer_opened"
                            ? "bg-primary-container text-on-primary-container"
                            : callStatus.state === "awaiting_confirm"
                            ? "bg-warning-container text-on-warning-container"
                            : activeCallContact
                            ? "bg-accent-container text-on-accent-container"
                            : "bg-emergency-container text-on-emergency-container"
                        }`}
                      >
                        {callStatus.state === "dialer_opened"
                          ? "Dialer Opened"
                          : callStatus.state === "awaiting_confirm"
                          ? "Awaiting Confirmation"
                          : activeCallContact
                          ? "Ready to Call"
                          : "No Contact"}
                      </span>
                    </div>

                    {activeCallContact ? (
                      <>
                        <div className="bg-surface p-3 rounded-lg border border-outline-variant space-y-0.5">
                          <p className="font-label text-label-lg text-on-surface">
                            {activeCallContact.name}{" "}
                            <span className="text-label-sm text-primary">
                              ({activeCallContact.relationship})
                            </span>
                            {activeCallContact.isPrimary && (
                              <span className="ml-2 px-2 py-0.5 rounded-full bg-emergency text-on-emergency text-[10px]">
                                Primary
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-title-md text-emergency">
                            {activeCallContact.phone}
                          </p>
                        </div>

                        {orderedContacts.length > 1 && (
                          <label className="text-label-sm text-on-surface-variant">
                            Switch contact to call:
                            <select
                              value={activeCallContact._id}
                              onChange={(e) => {
                                setSelectedCallContactId(e.target.value);
                                setConfirmingCallTarget(null);
                                setCallStatus({ state: "ready", text: "" });
                              }}
                              className="mt-1 w-full px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md text-on-surface"
                            >
                              {orderedContacts.map((c) => (
                                <option key={c._id} value={c._id}>
                                  {c.name} ({c.relationship}) — {c.phone}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}

                        {callStatus.text && (
                          <p className="text-label-sm text-on-surface-variant">
                            {callStatus.text}
                          </p>
                        )}

                        <a
                          href={buildTelHref(activeCallContact.phone)}
                          onClick={() => handleConfirmCallClicked(activeCallContact)}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-emergency text-on-emergency font-label text-label-md hover:opacity-90 mt-auto"
                        >
                          <Phone className="w-4 h-4" aria-hidden="true" />
                          <span>Call {activeCallContact.name}</span>
                        </a>
                      </>
                    ) : (
                      <p className="text-body-md text-emergency">
                        No emergency contact configured yet. Add one below to enable
                        one-tap calling.
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        handleRequestCallConfirm({
                          _id: "emergency-112",
                          name: "National Emergency Services",
                          relationship: "Emergency Helpline",
                          phone: "112",
                        })
                      }
                      className="text-label-sm text-emergency underline text-left"
                    >
                      Emergency Fallback: Call 112
                    </button>
                  </div>
                </div>
              </section>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Emergency Contacts + Optional Manual Note */}
              <div className="lg:col-span-7 flex flex-col gap-6">
                <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-headline text-title-lg text-on-surface flex items-center gap-2">
                        <Users className="w-5 h-5 text-primary" aria-hidden="true" />
                        <span>Emergency Contacts ({orderedContacts.length})</span>
                      </h2>
                      <p className="text-body-md text-on-surface-variant">
                        Your <strong>Primary</strong> contact is selected by default
                        for emergency calls and location sharing.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isContactPickerSupported() && (
                        <button
                          type="button"
                          onClick={handlePickFromPhone}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary-container text-on-primary-container font-label text-label-md"
                        >
                          <UserPlus className="w-4 h-4" aria-hidden="true" />
                          <span>Pick from Phone</span>
                        </button>
                      )}
                      <Link
                        to="/patient/profile"
                        className="text-label-md text-primary hover:underline"
                      >
                        Manage in Profile
                      </Link>
                    </div>
                  </div>

                  {orderedContacts.length === 0 ? (
                    <p className="text-body-md text-emergency">
                      No emergency contacts saved yet. Add Mother, Father, Brother,
                      Friend, or another trusted Indian mobile number below.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {orderedContacts.map((c) => (
                        <div
                          key={c._id}
                          className={`p-3.5 rounded-lg border flex flex-col gap-2 ${
                            c.isPrimary
                              ? "bg-emergency-container/40 border-emergency/50"
                              : "bg-surface-container-low border-outline-variant"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-label text-label-lg text-on-surface flex flex-wrap items-center gap-1.5">
                                <span>{c.name}</span>
                                <span className="text-label-sm text-primary">
                                  ({c.relationship})
                                </span>
                              </p>
                              <p className="font-mono text-label-md text-on-surface-variant">
                                {c.phone}
                              </p>
                            </div>
                            {c.isPrimary && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emergency text-on-emergency text-[11px] font-label shrink-0">
                                <Star className="w-3 h-3" aria-hidden="true" />
                                Primary
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-outline-variant/60">
                            <button
                              type="button"
                              onClick={() => handleRequestCallConfirm(c)}
                              className="inline-flex items-center gap-1 text-label-sm text-emergency font-label hover:underline"
                            >
                              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                              Call
                            </button>
                            {!c.isGuardian ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleTogglePrimary(c._id, !c.isPrimary)
                                  }
                                  className="text-label-sm text-primary font-label hover:underline"
                                >
                                  {c.isPrimary ? "Unset Primary" : "Set Primary"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingContactId(c._id);
                                    setContactForm({
                                      name: c.name,
                                      relationship: c.relationship,
                                      phone: c.phone,
                                      email: c.email || "",
                                      isPrimary: Boolean(c.isPrimary),
                                    });
                                  }}
                                  className="text-label-sm text-on-surface-variant hover:text-primary hover:underline"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteContact(c._id)}
                                  aria-label={`Delete ${c.name}`}
                                  className="inline-flex items-center gap-0.5 text-label-sm text-emergency hover:underline ml-auto"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  Delete
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-primary ml-auto">
                                From Guardian Profile
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleSaveContact}
                    className="space-y-3 pt-3 border-t border-outline-variant"
                  >
                    <p className="font-label text-label-md text-on-surface">
                      {editingContactId ? "Edit Emergency Contact" : "Add Emergency Contact"}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        required
                        placeholder="Name (e.g. Sunita) *"
                        value={contactForm.name}
                        onChange={(e) =>
                          setContactForm({ ...contactForm, name: e.target.value })
                        }
                        className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                      />
                      <input
                        required
                        list="emergency-relationship-presets"
                        placeholder="Relationship (e.g. Mother) *"
                        value={contactForm.relationship}
                        onChange={(e) =>
                          setContactForm({
                            ...contactForm,
                            relationship: e.target.value,
                          })
                        }
                        className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                      />
                      <datalist id="emergency-relationship-presets">
                        {RELATIONSHIP_PRESETS.map((rel) => (
                          <option key={rel} value={rel} />
                        ))}
                      </datalist>
                      <input
                        required
                        placeholder="10-digit Mobile (+91) *"
                        value={contactForm.phone}
                        onChange={(e) =>
                          setContactForm({ ...contactForm, phone: e.target.value })
                        }
                        className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
                      />
                    </div>
                    <input
                      type="email"
                      placeholder="Email for automatic SOS alert (optional, e.g. family@gmail.com)"
                      value={contactForm.email || ""}
                      onChange={(e) =>
                        setContactForm({ ...contactForm, email: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-md border border-outline-variant text-body-md"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-label-md text-on-surface-variant cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(contactForm.isPrimary)}
                          onChange={(e) =>
                            setContactForm({
                              ...contactForm,
                              isPrimary: e.target.checked,
                            })
                          }
                          className="rounded border-outline-variant"
                        />
                        Set as primary emergency contact
                      </label>
                      <div className="flex gap-2">
                        {editingContactId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingContactId("");
                              setContactForm({
                                name: "",
                                relationship: "",
                                phone: "",
                                email: "",
                                isPrimary: false,
                              });
                            }}
                            className="px-3.5 py-2 rounded-md border border-outline-variant text-label-md"
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={contactBusy}
                          className="px-4 py-2 rounded-md bg-primary text-on-primary font-label text-label-md disabled:opacity-60"
                        >
                          {contactBusy
                            ? "Saving..."
                            : editingContactId
                            ? "Update Contact"
                            : "+ Save Contact"}
                        </button>
                      </div>
                    </div>
                  </form>
                </section>

                {/* Manual Address Fallback & Optional Note */}
                <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-headline text-title-md text-on-surface flex items-center gap-2">
                      <MapPin className="w-5 h-5 text-primary" aria-hidden="true" />
                      <span>Location Fallback &amp; Note</span>
                    </h2>
                    <button
                      type="button"
                      onClick={handleCaptureLiveGps}
                      disabled={gpsState.status === "capturing"}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-primary-container text-on-primary-container font-label text-label-md disabled:opacity-60"
                    >
                      <MapPin className="w-4 h-4" aria-hidden="true" />
                      <span>Get Live GPS</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="Manual address / landmark (used only if live GPS fails or permission is denied)"
                    value={manualAddress}
                    onChange={(e) => setManualAddress(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-md border border-outline-variant bg-surface text-body-md"
                  />
                  <textarea
                    rows={2}
                    placeholder="Optional brief emergency note..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-md border border-outline-variant text-body-md"
                  />
                </section>
              </div>

              {/* Right Column: Emergency Request Tracking & Recent History */}
              <div className="lg:col-span-5 flex flex-col gap-6">
                <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
                  <h2 className="font-headline text-title-lg text-on-surface">
                    Emergency Request Tracking
                  </h2>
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

                      {tracked.hospitalId?.name && (
                        <p className="text-label-md text-on-surface-variant">
                          Hospital: <strong>{tracked.hospitalId.name}</strong>
                        </p>
                      )}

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

                      <div className="space-y-2">
                        <p className="font-label text-label-md text-on-surface">
                          Emergency Response Progress
                        </p>
                        {tracked.status === "Cancelled" && (
                          <div className="p-2.5 rounded-md bg-emergency-container text-on-emergency-container text-label-md">
                            This emergency request was cancelled.
                          </div>
                        )}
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
                                <CheckCircle2
                                  className="w-4 h-4 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{step}</span>
                              </li>
                            );
                          })}
                        </ol>
                      </div>

                      <div className="space-y-2 pt-3 border-t border-outline-variant">
                        <p className="font-label text-label-md text-on-surface">
                          Assigned Ambulance Details
                        </p>
                        {tracked.ambulanceId &&
                        typeof tracked.ambulanceId === "object" ? (
                          <div className="p-3 rounded-lg bg-primary-container/40 border border-primary/25 space-y-1 text-body-sm text-on-surface">
                            <p>
                              <strong>Vehicle Number:</strong>{" "}
                              {tracked.ambulanceId.vehicleNumber || "—"}
                            </p>
                            <p>
                              <strong>Type:</strong>{" "}
                              {tracked.ambulanceId.type || "Basic"}
                            </p>
                            <p>
                              <strong>Driver:</strong>{" "}
                              {tracked.ambulanceId.driverName || "—"}
                            </p>
                            <p>
                              <strong>Driver Phone:</strong>{" "}
                              {tracked.ambulanceId.driverPhone ? (
                                <a
                                  href={buildTelHref(
                                    tracked.ambulanceId.driverPhone
                                  )}
                                  className="text-primary underline"
                                >
                                  {tracked.ambulanceId.driverPhone}
                                </a>
                              ) : (
                                "Not available"
                              )}
                            </p>
                          </div>
                        ) : (
                          <p className="text-body-sm text-on-surface-variant">
                            {tracked.status === "Cancelled"
                              ? "No ambulance was dispatched for this cancelled request."
                              : "Awaiting ambulance assignment from dispatch."}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {myEmergencies.length > 0 && (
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
                          setActiveAlert(emg);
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
          </>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
