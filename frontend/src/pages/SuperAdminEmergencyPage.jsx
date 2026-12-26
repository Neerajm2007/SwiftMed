import { useCallback, useEffect, useMemo, useState } from "react";
import SuperAdminLayout from "../layouts/SuperAdminLayout";
import {
  assignSaDriverToAmbulanceApi,
  createSaAmbulanceApi,
  createSaAssignmentApi,
  createSaDriverApi,
  deleteSaAmbulanceApi,
  getSaAmbulancesApi,
  getSaAssignmentsApi,
  getSaDriversApi,
  getSaEmergenciesApi,
  getSaEmergencySummaryApi,
  getSuperHospitalsApi,
  reassignSaAssignmentApi,
  recordSaDriverResponseApi,
  toggleSaDriverStatusApi,
  updateSaAmbulanceApi,
  updateSaDriverApi,
  updateSaEmergencyStatusApi,
} from "../services/api";

const TABS = [
  { id: "requests", label: "Emergency Requests", icon: "emergency" },
  { id: "ambulances", label: "Ambulance Management", icon: "ambulance" },
  { id: "drivers", label: "Driver Management", icon: "badge" },
  { id: "assignments", label: "Ambulance Assignments", icon: "assignment_ind" },
  { id: "history", label: "Emergency History", icon: "history" },
];

const EMERGENCY_STATUSES = [
  "Pending",
  "Assigned",
  "Accepted",
  "Ambulance On the Way",
  "Arrived",
  "Completed",
  "Cancelled",
];

const AMBULANCE_TYPES = ["Basic", "ALS/ICU", "Cardiac", "Neonatal", "Patient Transport"];
const AMBULANCE_STATUSES = ["Available", "Assigned", "On the Way", "Busy", "Inactive"];
const DRIVER_STATUSES = ["Available", "Assigned", "On Duty", "Unavailable", "Inactive"];

const statusBadgeClass = (status = "") => {
  const s = String(status).toLowerCase();
  if (s === "available" || s === "completed" || s === "accepted" || s === "sent") {
    return "bg-accent-container text-on-accent-container";
  }
  if (
    s === "pending" ||
    s === "emergency requested" ||
    s === "requested" ||
    s === "queued" ||
    s === "admin notified"
  ) {
    return "bg-secondary-container text-on-secondary-container";
  }
  if (
    s === "assigned" ||
    s === "ambulance assigned" ||
    s === "ambulance on the way" ||
    s === "on the way" ||
    s === "on duty" ||
    s === "arrived" ||
    s === "busy"
  ) {
    return "bg-primary-container text-on-primary-container";
  }
  if (
    s === "cancelled" ||
    s === "rejected" ||
    s === "failed" ||
    s === "inactive" ||
    s === "not_configured"
  ) {
    return "bg-emergency-container text-on-emergency-container";
  }
  return "bg-surface-container text-on-surface-variant";
};

const formatDate = (d) =>
  d
    ? new Date(d).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";

export default function SuperAdminEmergencyPage() {
  const [activeTab, setActiveTab] = useState("requests");
  const [summary, setSummary] = useState(null);
  const [hospitals, setHospitals] = useState([]);
  const [emergencies, setEmergencies] = useState([]);
  const [history, setHistory] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Modals / Forms
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [assignPick, setAssignPick] = useState({});
  const [ambForm, setAmbForm] = useState({
    vehicleNumber: "",
    type: "Basic",
    hospitalId: "",
    driverId: "",
    driverName: "",
    driverPhone: "",
    availabilityStatus: "Available",
    address: "",
  });
  const [editingAmbId, setEditingAmbId] = useState(null);

  const [drvForm, setDrvForm] = useState({
    name: "",
    phone: "",
    email: "",
    licenseNumber: "",
    hospitalId: "",
    assignedAmbulanceId: "",
    availabilityStatus: "Available",
  });
  const [editingDrvId, setEditingDrvId] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, reqRes, histRes, ambRes, drvRes, asgRes, hospRes] =
        await Promise.all([
          getSaEmergencySummaryApi(),
          getSaEmergenciesApi({ scope: "active" }),
          getSaEmergenciesApi({ scope: "history" }),
          getSaAmbulancesApi({ includeInactive: "true" }),
          getSaDriversApi({ includeInactive: "true" }),
          getSaAssignmentsApi(),
          getSuperHospitalsApi(),
        ]);
      setSummary(sumRes.data || null);
      setEmergencies(reqRes.data || []);
      setHistory(histRes.data || []);
      setAmbulances(ambRes.data || []);
      setDrivers(drvRes.data || []);
      setAssignments(asgRes.data || []);
      setHospitals(hospRes.data || []);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Failed to load Emergency & Ambulance Management data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const flash = (okMsg = "", errMsg = "") => {
    setMsg(okMsg);
    setError(errMsg);
  };

  const availableAmbulances = useMemo(
    () =>
      ambulances.filter(
        (a) => a.isActive !== false && a.availabilityStatus === "Available"
      ),
    [ambulances]
  );

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return emergencies.filter((r) => {
      if (statusFilter !== "all") {
        if (statusFilter === "Pending") {
          const pendingSet = [
            "Pending",
            "Emergency Requested",
            "Requested",
            "Admin Notified",
            "Emergency Contacts Notified",
          ];
          if (!pendingSet.includes(r.status)) return false;
        } else if (r.status !== statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        String(r.requestCode || "").toLowerCase().includes(q) ||
        String(r.patientSnapshot?.name || "").toLowerCase().includes(q) ||
        String(r.patientSnapshot?.phone || "").toLowerCase().includes(q) ||
        String(r.emergencyType || "").toLowerCase().includes(q) ||
        String(r.location?.manualAddress || "").toLowerCase().includes(q)
      );
    });
  }, [emergencies, search, statusFilter]);

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((r) => {
      if (!q) return true;
      return (
        String(r.requestCode || "").toLowerCase().includes(q) ||
        String(r.patientSnapshot?.name || "").toLowerCase().includes(q) ||
        String(r.emergencyType || "").toLowerCase().includes(q)
      );
    });
  }, [history, search]);

  // Ambulance CRUD
  const handleSaveAmbulance = async (e) => {
    e.preventDefault();
    flash();
    const payload = {
      vehicleNumber: ambForm.vehicleNumber,
      type: ambForm.type,
      hospitalId: ambForm.hospitalId || hospitals[0]?._id || undefined,
      driverId: ambForm.driverId || undefined,
      driverName: ambForm.driverName,
      driverPhone: ambForm.driverPhone,
      availabilityStatus: ambForm.availabilityStatus,
      ...(ambForm.address
        ? { currentLocation: { address: ambForm.address } }
        : {}),
    };
    try {
      if (editingAmbId) {
        await updateSaAmbulanceApi(editingAmbId, payload);
        flash("Ambulance updated successfully.");
      } else {
        await createSaAmbulanceApi(payload);
        flash("Ambulance registered successfully.");
      }
      setEditingAmbId(null);
      setAmbForm({
        vehicleNumber: "",
        type: "Basic",
        hospitalId: "",
        driverId: "",
        driverName: "",
        driverPhone: "",
        availabilityStatus: "Available",
        address: "",
      });
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Failed to save ambulance.");
    }
  };

  const handleEditAmbulance = (amb) => {
    setEditingAmbId(amb._id);
    setAmbForm({
      vehicleNumber: amb.vehicleNumber || "",
      type: amb.type || "Basic",
      hospitalId: amb.hospitalId?._id || amb.hospitalId || "",
      driverId: amb.driverId?._id || "",
      driverName: amb.driverName || "",
      driverPhone: amb.driverPhone || "",
      availabilityStatus: amb.availabilityStatus || "Available",
      address: amb.currentLocation?.address || "",
    });
    setActiveTab("ambulances");
  };

  const handleDeactivateAmbulance = async (amb) => {
    flash();
    try {
      await deleteSaAmbulanceApi(amb._id, false);
      flash(`Ambulance ${amb.vehicleNumber} deactivated.`);
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Failed to deactivate ambulance.");
    }
  };

  // Driver CRUD
  const handleSaveDriver = async (e) => {
    e.preventDefault();
    flash();
    const payload = {
      name: drvForm.name,
      phone: drvForm.phone,
      email: drvForm.email || undefined,
      licenseNumber: drvForm.licenseNumber || undefined,
      hospitalId: drvForm.hospitalId || undefined,
      assignedAmbulanceId: drvForm.assignedAmbulanceId || undefined,
      availabilityStatus: drvForm.availabilityStatus,
    };
    try {
      if (editingDrvId) {
        await updateSaDriverApi(editingDrvId, payload);
        flash("Driver updated successfully.");
      } else {
        await createSaDriverApi(payload);
        flash("Driver registered successfully.");
      }
      setEditingDrvId(null);
      setDrvForm({
        name: "",
        phone: "",
        email: "",
        licenseNumber: "",
        hospitalId: "",
        assignedAmbulanceId: "",
        availabilityStatus: "Available",
      });
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Failed to save driver.");
    }
  };

  const handleToggleDriver = async (drv) => {
    flash();
    try {
      await toggleSaDriverStatusApi(drv._id, !drv.isActive);
      flash(`Driver ${drv.name} ${!drv.isActive ? "activated" : "deactivated"}.`);
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Failed to update driver status.");
    }
  };

  const handleLinkDriverAmbulance = async (driverId, ambulanceId) => {
    flash();
    try {
      await assignSaDriverToAmbulanceApi(driverId, ambulanceId || null);
      flash("Driver ambulance assignment updated.");
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Failed to link driver to ambulance.");
    }
  };

  // Assignments & Emergency Status
  const handleAssignAmbulance = async (emergencyRequestId) => {
    flash();
    const ambulanceId = assignPick[emergencyRequestId];
    if (!ambulanceId) {
      flash("", "Please select an available ambulance first.");
      return;
    }
    try {
      const res = await createSaAssignmentApi({ emergencyRequestId, ambulanceId });
      flash(res.message || "Ambulance assigned.");
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Assignment failed.");
    }
  };

  const handleReassign = async (assignmentId, ambulanceId) => {
    flash();
    if (!ambulanceId) {
      flash("", "Select a replacement available ambulance.");
      return;
    }
    try {
      const res = await reassignSaAssignmentApi(assignmentId, { ambulanceId });
      flash(res.message || "Ambulance reassigned.");
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Reassignment failed.");
    }
  };

  const handleDriverResponse = async (assignmentId, response) => {
    flash();
    let rejectionReason = "";
    if (response === "Rejected") {
      rejectionReason =
        window.prompt("Reason for driver rejection (optional):") ||
        "Driver unavailable";
    }
    try {
      const res = await recordSaDriverResponseApi(assignmentId, {
        response,
        rejectionReason,
      });
      flash(res.message || `Driver response recorded: ${response}`);
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Failed to record driver response.");
    }
  };

  const handleStatusChange = async (emergencyId, status) => {
    flash();
    try {
      await updateSaEmergencyStatusApi(emergencyId, status);
      flash(`Emergency status updated to ${status}.`);
      await loadAll();
    } catch (err) {
      flash("", err?.response?.data?.message || "Failed to update emergency status.");
    }
  };

  return (
    <SuperAdminLayout title="Emergency & Ambulance Management">
      <div className="flex flex-col gap-6">
        {msg && (
          <div className="rounded-md bg-accent-container text-on-accent-container px-4 py-3 text-body-md">
            {msg}
          </div>
        )}
        {error && (
          <div className="rounded-md bg-emergency-container text-on-emergency-container px-4 py-3 text-body-md">
            {error}
          </div>
        )}

        {/* SMS Gateway truth notice */}
        {summary && !summary.smsGatewayConfigured && (
          <div className="rounded-md border border-outline-variant bg-secondary-container/50 text-on-secondary-container px-4 py-3 text-body-sm">
            <strong>Driver SMS Gateway Notice:</strong>{" "}
            <code>ANDROID_SMS_GATEWAY_URL</code> /{" "}
            <code>ANDROID_SMS_GATEWAY_TOKEN</code> are not configured. Driver
            assignments will truthfully report <strong>not_configured</strong>{" "}
            unless a Brevo SMTP driver email is available. Contact drivers manually
            when required.
          </div>
        )}

        {/* Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
          <div className="bg-surface rounded-lg border border-outline-variant p-4 shadow-sm">
            <p className="font-label text-label-sm text-on-surface-variant">
              Total Requests
            </p>
            <p className="font-headline text-headline-sm text-on-surface tabular-nums mt-1">
              {summary?.totalRequests ?? 0}
            </p>
          </div>
          <div className="bg-surface rounded-lg border border-outline-variant p-4 shadow-sm">
            <p className="font-label text-label-sm text-on-surface-variant">
              Pending Requests
            </p>
            <p className="font-headline text-headline-sm text-emergency tabular-nums mt-1">
              {summary?.pendingRequests ?? 0}
            </p>
          </div>
          <div className="bg-surface rounded-lg border border-outline-variant p-4 shadow-sm">
            <p className="font-label text-label-sm text-on-surface-variant">
              Assigned Ambulances
            </p>
            <p className="font-headline text-headline-sm text-primary tabular-nums mt-1">
              {summary?.assignedAmbulances ?? 0}
            </p>
          </div>
          <div className="bg-surface rounded-lg border border-outline-variant p-4 shadow-sm">
            <p className="font-label text-label-sm text-on-surface-variant">
              Available Ambulances
            </p>
            <p className="font-headline text-headline-sm text-on-accent-container tabular-nums mt-1">
              {summary?.availableAmbulances ?? 0}
            </p>
          </div>
          <div className="bg-surface rounded-lg border border-outline-variant p-4 shadow-sm">
            <p className="font-label text-label-sm text-on-surface-variant">
              Available Drivers
            </p>
            <p className="font-headline text-headline-sm text-on-secondary-container tabular-nums mt-1">
              {summary?.availableDrivers ?? 0} / {summary?.totalDrivers ?? 0}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-md font-label text-label-md transition-colors ${
                activeTab === t.id
                  ? "bg-primary text-on-primary"
                  : "bg-surface border border-outline-variant text-on-surface-variant hover:bg-surface-container-low"
              }`}
            >
              <span className="material-symbols-outlined text-lg" aria-hidden="true">
                {t.icon}
              </span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <p className="text-body-md text-on-surface-variant">
            Loading emergency management data...
          </p>
        ) : (
          <>
            {/* TAB 1: EMERGENCY REQUESTS */}
            {activeTab === "requests" && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    placeholder="Search request ID, patient, phone, type, location..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="flex-1 rounded-md border border-outline-variant bg-surface px-3 py-2 text-body-md"
                  />
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="rounded-md border border-outline-variant bg-surface px-3 py-2 text-body-md"
                  >
                    <option value="all">All Active Statuses</option>
                    {EMERGENCY_STATUSES.filter(
                      (s) => s !== "Completed" && s !== "Cancelled"
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {filteredRequests.length === 0 ? (
                  <div className="bg-surface rounded-xl border border-outline-variant p-8 text-center text-on-surface-variant">
                    No active emergency requests match your filter.
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {filteredRequests.map((req) => (
                      <div
                        key={req._id}
                        className="bg-surface rounded-xl border border-outline-variant p-5 shadow-sm flex flex-col gap-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-headline text-title-md text-on-surface">
                                {req.requestCode}
                              </span>
                              <span
                                className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${statusBadgeClass(
                                  req.status
                                )}`}
                              >
                                {req.status}
                              </span>
                            </div>
                            <p className="text-body-md text-on-surface mt-1">
                              <strong>{req.patientSnapshot?.name}</strong> (
                              {req.patientSnapshot?.phone}) &bull;{" "}
                              {req.emergencyType}
                            </p>
                            <p className="text-body-sm text-on-surface-variant mt-0.5">
                              {req.description || "Immediate assistance requested."}
                            </p>
                            <p className="text-body-sm text-on-surface-variant mt-1">
                              <strong>Location:</strong>{" "}
                              {req.location?.mapsUrl ? (
                                <a
                                  href={req.location.mapsUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-primary underline"
                                >
                                  Open GPS Map
                                </a>
                              ) : (
                                req.location?.manualAddress || "Not provided"
                              )}{" "}
                              &bull; <strong>Requested:</strong>{" "}
                              {formatDate(req.createdAt)}
                            </p>
                            {req.ambulanceId && (
                              <p className="text-body-sm text-primary mt-1">
                                <strong>Assigned Ambulance:</strong>{" "}
                                {req.ambulanceId.vehicleNumber} (
                                {req.ambulanceId.type}) — Driver:{" "}
                                {req.ambulanceId.driverName} (
                                {req.ambulanceId.driverPhone})
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedRequest(req)}
                            className="px-3 py-1.5 rounded-md border border-outline-variant text-label-md hover:bg-surface-container-low"
                          >
                            View Details
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-outline-variant">
                          <select
                            value={assignPick[req._id] || ""}
                            onChange={(e) =>
                              setAssignPick({
                                ...assignPick,
                                [req._id]: e.target.value,
                              })
                            }
                            className="rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-body-sm"
                          >
                            <option value="">Select available ambulance...</option>
                            {availableAmbulances.map((a) => (
                              <option key={a._id} value={a._id}>
                                {a.vehicleNumber} ({a.type}) — {a.driverName}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleAssignAmbulance(req._id)}
                            className="px-3.5 py-1.5 rounded-md bg-primary text-on-primary font-label text-label-md"
                          >
                            {req.ambulanceId ? "Reassign" : "Assign Ambulance"}
                          </button>

                          <select
                            value={
                              EMERGENCY_STATUSES.includes(req.status)
                                ? req.status
                                : ""
                            }
                            onChange={(e) =>
                              e.target.value &&
                              handleStatusChange(req._id, e.target.value)
                            }
                            className="ml-auto rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-body-sm"
                          >
                            <option value="" disabled>
                              Update status...
                            </option>
                            {EMERGENCY_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: AMBULANCE MANAGEMENT */}
            {activeTab === "ambulances" && (
              <div className="flex flex-col gap-6">
                <form
                  onSubmit={handleSaveAmbulance}
                  className="bg-surface rounded-xl border border-outline-variant p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <h2 className="sm:col-span-2 lg:col-span-4 font-headline text-title-md text-on-surface">
                    {editingAmbId ? "Edit Ambulance" : "Register New Ambulance"}
                  </h2>
                  <input
                    required
                    placeholder="Vehicle Reg # (e.g. KA-09-G-4102)"
                    value={ambForm.vehicleNumber}
                    onChange={(e) =>
                      setAmbForm({ ...ambForm, vehicleNumber: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <select
                    value={ambForm.type}
                    onChange={(e) =>
                      setAmbForm({ ...ambForm, type: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  >
                    {AMBULANCE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={ambForm.hospitalId}
                    onChange={(e) =>
                      setAmbForm({ ...ambForm, hospitalId: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  >
                    <option value="">Default Active Hospital</option>
                    {hospitals.map((h) => (
                      <option key={h._id} value={h._id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={ambForm.availabilityStatus}
                    onChange={(e) =>
                      setAmbForm({
                        ...ambForm,
                        availabilityStatus: e.target.value,
                      })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  >
                    {AMBULANCE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Driver Name"
                    value={ambForm.driverName}
                    onChange={(e) =>
                      setAmbForm({ ...ambForm, driverName: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <input
                    required
                    placeholder="Driver Phone"
                    value={ambForm.driverPhone}
                    onChange={(e) =>
                      setAmbForm({ ...ambForm, driverPhone: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <input
                    placeholder="Current Location / Base Station"
                    value={ambForm.address}
                    onChange={(e) =>
                      setAmbForm({ ...ambForm, address: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="flex-1 rounded-md bg-primary text-on-primary px-4 py-2 font-label text-label-md"
                    >
                      {editingAmbId ? "Save Changes" : "Register"}
                    </button>
                    {editingAmbId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAmbId(null);
                          setAmbForm({
                            vehicleNumber: "",
                            type: "Basic",
                            hospitalId: "",
                            driverId: "",
                            driverName: "",
                            driverPhone: "",
                            availabilityStatus: "Available",
                            address: "",
                          });
                        }}
                        className="rounded-md border border-outline-variant px-3 py-2 font-label text-label-md"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>

                <div className="bg-surface rounded-xl border border-outline-variant overflow-x-auto shadow-sm">
                  <table className="w-full text-left text-body-sm">
                    <thead className="bg-surface-container-low text-on-surface-variant font-label">
                      <tr>
                        <th className="p-3">Ambulance ID</th>
                        <th className="p-3">Vehicle #</th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Driver</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Location</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {ambulances.map((a) => (
                        <tr key={a._id}>
                          <td className="p-3 font-medium">{a.ambulanceId || "—"}</td>
                          <td className="p-3 font-semibold">{a.vehicleNumber}</td>
                          <td className="p-3">{a.type}</td>
                          <td className="p-3">
                            {a.driverName}
                            <span className="block text-on-surface-variant">
                              {a.driverPhone}
                            </span>
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${statusBadgeClass(
                                a.availabilityStatus
                              )}`}
                            >
                              {a.availabilityStatus}
                            </span>
                          </td>
                          <td className="p-3">
                            {a.currentLocation?.address || "—"}
                          </td>
                          <td className="p-3 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => handleEditAmbulance(a)}
                              className="text-primary hover:underline font-label"
                            >
                              Edit
                            </button>
                            {a.isActive !== false && (
                              <button
                                type="button"
                                onClick={() => handleDeactivateAmbulance(a)}
                                className="text-emergency hover:underline font-label"
                              >
                                Deactivate
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {ambulances.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="p-6 text-center text-on-surface-variant"
                          >
                            No ambulances registered yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 3: DRIVER MANAGEMENT */}
            {activeTab === "drivers" && (
              <div className="flex flex-col gap-6">
                <form
                  onSubmit={handleSaveDriver}
                  className="bg-surface rounded-xl border border-outline-variant p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <h2 className="sm:col-span-2 lg:col-span-4 font-headline text-title-md text-on-surface">
                    {editingDrvId ? "Edit Driver" : "Register Driver"}
                  </h2>
                  <input
                    required
                    placeholder="Driver Full Name"
                    value={drvForm.name}
                    onChange={(e) =>
                      setDrvForm({ ...drvForm, name: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <input
                    required
                    placeholder="Contact Phone"
                    value={drvForm.phone}
                    onChange={(e) =>
                      setDrvForm({ ...drvForm, phone: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <input
                    type="email"
                    placeholder="Email (optional, for dispatch alerts)"
                    value={drvForm.email}
                    onChange={(e) =>
                      setDrvForm({ ...drvForm, email: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <input
                    placeholder="License Number (optional)"
                    value={drvForm.licenseNumber}
                    onChange={(e) =>
                      setDrvForm({ ...drvForm, licenseNumber: e.target.value })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  />
                  <select
                    value={drvForm.assignedAmbulanceId}
                    onChange={(e) =>
                      setDrvForm({
                        ...drvForm,
                        assignedAmbulanceId: e.target.value,
                      })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  >
                    <option value="">No assigned ambulance</option>
                    {ambulances
                      .filter((a) => a.isActive !== false)
                      .map((a) => (
                        <option key={a._id} value={a._id}>
                          {a.vehicleNumber} ({a.type})
                        </option>
                      ))}
                  </select>
                  <select
                    value={drvForm.availabilityStatus}
                    onChange={(e) =>
                      setDrvForm({
                        ...drvForm,
                        availabilityStatus: e.target.value,
                      })
                    }
                    className="rounded-md border border-outline-variant px-3 py-2 text-body-md"
                  >
                    {DRIVER_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2 sm:col-span-2">
                    <button
                      type="submit"
                      className="flex-1 rounded-md bg-primary text-on-primary px-4 py-2 font-label text-label-md"
                    >
                      {editingDrvId ? "Save Driver" : "Register Driver"}
                    </button>
                    {editingDrvId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDrvId(null);
                          setDrvForm({
                            name: "",
                            phone: "",
                            email: "",
                            licenseNumber: "",
                            hospitalId: "",
                            assignedAmbulanceId: "",
                            availabilityStatus: "Available",
                          });
                        }}
                        className="rounded-md border border-outline-variant px-3 py-2 font-label text-label-md"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>

                <div className="bg-surface rounded-xl border border-outline-variant overflow-x-auto shadow-sm">
                  <table className="w-full text-left text-body-sm">
                    <thead className="bg-surface-container-low text-on-surface-variant font-label">
                      <tr>
                        <th className="p-3">Driver ID</th>
                        <th className="p-3">Name</th>
                        <th className="p-3">Contact</th>
                        <th className="p-3">Assigned Ambulance</th>
                        <th className="p-3">Availability</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {drivers.map((d) => (
                        <tr key={d._id}>
                          <td className="p-3 font-medium">{d.driverCode}</td>
                          <td className="p-3 font-semibold">{d.name}</td>
                          <td className="p-3">
                            {d.phone}
                            {d.email && (
                              <span className="block text-on-surface-variant">
                                {d.email}
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            <select
                              value={d.assignedAmbulanceId?._id || ""}
                              onChange={(e) =>
                                handleLinkDriverAmbulance(d._id, e.target.value)
                              }
                              className="rounded-md border border-outline-variant px-2 py-1 text-body-sm"
                            >
                              <option value="">Unassigned</option>
                              {ambulances
                                .filter((a) => a.isActive !== false)
                                .map((a) => (
                                  <option key={a._id} value={a._id}>
                                    {a.vehicleNumber}
                                  </option>
                                ))}
                            </select>
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${statusBadgeClass(
                                d.availabilityStatus
                              )}`}
                            >
                              {d.availabilityStatus}
                            </span>
                          </td>
                          <td className="p-3 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDrvId(d._id);
                                setDrvForm({
                                  name: d.name || "",
                                  phone: d.phone || "",
                                  email: d.email || "",
                                  licenseNumber: d.licenseNumber || "",
                                  hospitalId: d.hospitalId?._id || "",
                                  assignedAmbulanceId:
                                    d.assignedAmbulanceId?._id || "",
                                  availabilityStatus:
                                    d.availabilityStatus || "Available",
                                });
                              }}
                              className="text-primary hover:underline font-label"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleDriver(d)}
                              className="text-emergency hover:underline font-label"
                            >
                              {d.isActive ? "Deactivate" : "Activate"}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {drivers.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="p-6 text-center text-on-surface-variant"
                          >
                            No drivers registered yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 4: AMBULANCE ASSIGNMENTS */}
            {activeTab === "assignments" && (
              <div className="bg-surface rounded-xl border border-outline-variant overflow-x-auto shadow-sm">
                <table className="w-full text-left text-body-sm">
                  <thead className="bg-surface-container-low text-on-surface-variant font-label">
                    <tr>
                      <th className="p-3">Request</th>
                      <th className="p-3">Ambulance / Driver</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Driver Response</th>
                      <th className="p-3">Notification</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {assignments.map((asg) => (
                      <tr key={asg._id}>
                        <td className="p-3">
                          <span className="font-semibold">
                            {asg.emergencyRequestId?.requestCode || "—"}
                          </span>
                          <span className="block text-on-surface-variant">
                            {asg.emergencyRequestId?.patientSnapshot?.name}
                          </span>
                        </td>
                        <td className="p-3">
                          {asg.ambulanceId?.vehicleNumber || "—"}
                          <span className="block text-on-surface-variant">
                            {asg.driverId?.name || asg.ambulanceId?.driverName} (
                            {asg.driverId?.phone || asg.ambulanceId?.driverPhone})
                          </span>
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${statusBadgeClass(
                              asg.status
                            )}`}
                          >
                            {asg.status}
                          </span>
                        </td>
                        <td className="p-3">
                          {asg.driverResponse}
                          {asg.rejectionReason && (
                            <span className="block text-emergency text-label-sm">
                              {asg.rejectionReason}
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-full font-label text-label-sm ${statusBadgeClass(
                              asg.driverNotification?.status
                            )}`}
                          >
                            {asg.driverNotification?.status || "not_configured"}
                          </span>
                          <span className="block text-on-surface-variant text-label-sm mt-0.5">
                            {asg.driverNotification?.channel || "none"}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          {asg.isActive ? (
                            <div className="flex flex-col items-end gap-1.5">
                              {asg.driverResponse === "Pending" && (
                                <div className="space-x-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDriverResponse(asg._id, "Accepted")
                                    }
                                    className="text-on-accent-container hover:underline font-label"
                                  >
                                    Driver Accept
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDriverResponse(asg._id, "Rejected")
                                    }
                                    className="text-emergency hover:underline font-label"
                                  >
                                    Driver Reject
                                  </button>
                                </div>
                              )}
                              <div className="flex items-center gap-1">
                                <select
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      handleReassign(asg._id, e.target.value);
                                      e.target.value = "";
                                    }
                                  }}
                                  className="rounded border border-outline-variant px-2 py-1 text-label-sm"
                                >
                                  <option value="">Reassign to...</option>
                                  {availableAmbulances.map((a) => (
                                    <option key={a._id} value={a._id}>
                                      {a.vehicleNumber}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          ) : (
                            <span className="text-on-surface-variant">Closed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {assignments.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="p-6 text-center text-on-surface-variant"
                        >
                          No ambulance assignments recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* TAB 5: EMERGENCY HISTORY */}
            {activeTab === "history" && (
              <div className="flex flex-col gap-4">
                <input
                  type="text"
                  placeholder="Search completed/cancelled requests..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="rounded-md border border-outline-variant bg-surface px-3 py-2 text-body-md"
                />
                <div className="bg-surface rounded-xl border border-outline-variant overflow-x-auto shadow-sm">
                  <table className="w-full text-left text-body-sm">
                    <thead className="bg-surface-container-low text-on-surface-variant font-label">
                      <tr>
                        <th className="p-3">Request ID</th>
                        <th className="p-3">Patient</th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Ambulance</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Updated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {filteredHistory.map((h) => (
                        <tr key={h._id}>
                          <td className="p-3 font-semibold">{h.requestCode}</td>
                          <td className="p-3">
                            {h.patientSnapshot?.name} (
                            {h.patientSnapshot?.phone})
                          </td>
                          <td className="p-3">{h.emergencyType}</td>
                          <td className="p-3">
                            {h.ambulanceId?.vehicleNumber || "—"}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${statusBadgeClass(
                                h.status
                              )}`}
                            >
                              {h.status}
                            </span>
                          </td>
                          <td className="p-3">{formatDate(h.updatedAt)}</td>
                        </tr>
                      ))}
                      {filteredHistory.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="p-6 text-center text-on-surface-variant"
                          >
                            No completed or cancelled emergency requests yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* Request Details Modal */}
        {selectedRequest && (
          <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
            <div className="bg-surface rounded-xl border border-outline-variant max-w-lg w-full p-6 shadow-lg flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-lg">
                  {selectedRequest.requestCode}
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedRequest(null)}
                  className="p-1 rounded-md text-on-surface-variant hover:bg-surface-container-low"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
              <p className="text-body-md">
                <strong>Patient:</strong> {selectedRequest.patientSnapshot?.name} (
                {selectedRequest.patientSnapshot?.phone})
              </p>
              <p className="text-body-md">
                <strong>Emergency Type:</strong> {selectedRequest.emergencyType}
              </p>
              <p className="text-body-md">
                <strong>Description:</strong>{" "}
                {selectedRequest.description || "None provided"}
              </p>
              <p className="text-body-md">
                <strong>Status:</strong> {selectedRequest.status}
              </p>
              <p className="text-body-md">
                <strong>Requested At:</strong>{" "}
                {formatDate(selectedRequest.createdAt)}
              </p>
              <p className="text-body-md">
                <strong>Location:</strong>{" "}
                {selectedRequest.location?.mapsUrl ? (
                  <a
                    href={selectedRequest.location.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline"
                  >
                    {selectedRequest.location.mapsUrl}
                  </a>
                ) : (
                  selectedRequest.location?.manualAddress || "Unavailable"
                )}
              </p>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="mt-2 self-end px-4 py-2 rounded-md bg-primary text-on-primary font-label text-label-md"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}
