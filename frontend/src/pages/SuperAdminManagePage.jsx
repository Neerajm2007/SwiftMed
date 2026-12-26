import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import SuperAdminLayout from "../layouts/SuperAdminLayout";
import PasswordInput from "../components/PasswordInput";
import {
  createSuperDepartmentApi,
  createSuperDeptAdminApi,
  createSuperDoctorApi,
  createSuperHospitalApi,
  getAdminUpiSubmissionsApi,
  getSuperAuditLogsApi,
  getSuperDepartmentsApi,
  getSuperDeptAdminsApi,
  getSuperDoctorsApi,
  getSuperHospitalsApi,
  toggleSuperDeptAdminStatusApi,
  toggleSuperDoctorStatusApi,
  verifyAdminUpiSubmissionApi,
} from "../services/api";

export default function SuperAdminManagePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "hospitals";

  const [hospitals, setHospitals] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [logs, setLogs] = useState([]);
  const [upiSubmissions, setUpiSubmissions] = useState([]);
  const [upiFilter, setUpiFilter] = useState("Pending Verification");
  const [upiNotes, setUpiNotes] = useState({});
  const [upiBusyId, setUpiBusyId] = useState("");
  const [togglingAdminId, setTogglingAdminId] = useState("");
  const [togglingDoctorId, setTogglingDoctorId] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const [hospForm, setHospForm] = useState({
    name: "",
    street: "",
    city: "",
    district: "",
    state: "Karnataka",
    pincode: "",
    phone: "",
    facilities: "24/7 Emergency, Pharmacy",
  });

  const [deptForm, setDeptForm] = useState({
    hospitalId: "",
    name: "",
    code: "",
    description: "",
  });

  const [adminForm, setAdminForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    hospitalId: "",
    departmentId: "",
  });

  const [doctorForm, setDoctorForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    hospitalId: "",
    departmentId: "",
    specialization: "",
    qualifications: "MBBS, MD",
    registrationNumber: "",
    experienceYears: "5",
    consultationFee: "400",
  });

  const loadAll = useCallback(async () => {
    const results = await Promise.allSettled([
      getSuperHospitalsApi(),
      getSuperDepartmentsApi(),
      getSuperDeptAdminsApi(),
      getSuperDoctorsApi(),
      getSuperAuditLogsApi(),
      getAdminUpiSubmissionsApi("all"),
    ]);
    const [hRes, dRes, aRes, docRes, logRes, upiRes] = results;
    if (hRes.status === "fulfilled") setHospitals(hRes.value.data || []);
    if (dRes.status === "fulfilled") setDepartments(dRes.value.data || []);
    if (aRes.status === "fulfilled") setAdmins(aRes.value.data || []);
    if (docRes.status === "fulfilled") setDoctors(docRes.value.data || []);
    if (logRes.status === "fulfilled") setLogs(logRes.value.data || []);
    if (upiRes.status === "fulfilled") setUpiSubmissions(upiRes.value.data || []);

    const firstRejected = results.find((r) => r.status === "rejected");
    if (firstRejected) {
      setError(
        firstRejected.reason?.response?.data?.message ||
          "Some platform data could not be loaded. Please refresh."
      );
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateHospital = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      await createSuperHospitalApi({
        name: hospForm.name,
        address: {
          street: hospForm.street,
          city: hospForm.city,
          district: hospForm.district,
          state: hospForm.state,
          pincode: hospForm.pincode,
        },
        contact: { phone: hospForm.phone },
        facilities: hospForm.facilities,
      });
      setMsg("Hospital created successfully.");
      setHospForm({
        name: "",
        street: "",
        city: "",
        district: "",
        state: "Karnataka",
        pincode: "",
        phone: "",
        facilities: "24/7 Emergency, Pharmacy",
      });
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to create hospital.");
    }
  };

  const handleCreateDept = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      await createSuperDepartmentApi(deptForm);
      setMsg("Department created successfully.");
      setDeptForm({ hospitalId: "", name: "", code: "", description: "" });
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to create department.");
    }
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      await createSuperDeptAdminApi(adminForm);
      setMsg("Department Admin created and assigned.");
      setAdminForm({
        name: "",
        email: "",
        phone: "",
        password: "",
        hospitalId: "",
        departmentId: "",
      });
      await loadAll();
    } catch (err) {
      setError(
        err?.response?.data?.message || "Failed to assign Department Admin."
      );
    }
  };

  const filteredDeptsForAdmin = departments.filter(
    (d) => !adminForm.hospitalId || d.hospitalId?._id === adminForm.hospitalId
  );

  const filteredDeptsForDoctor = departments.filter(
    (d) => !doctorForm.hospitalId || d.hospitalId?._id === doctorForm.hospitalId
  );

  const handleCreateDoctor = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      await createSuperDoctorApi({
        ...doctorForm,
        experienceYears: Number(doctorForm.experienceYears) || 0,
        consultationFee: Number(doctorForm.consultationFee) || 300,
      });
      setMsg("Doctor added and approved successfully.");
      setDoctorForm({
        name: "",
        email: "",
        phone: "",
        password: "",
        hospitalId: "",
        departmentId: "",
        specialization: "",
        qualifications: "MBBS, MD",
        registrationNumber: "",
        experienceYears: "5",
        consultationFee: "400",
      });
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to add doctor.");
    }
  };

  return (
    <SuperAdminLayout title="Platform Management">
      <div className="flex flex-col gap-6">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-3">
          {[
            ["hospitals", "Hospitals"],
            ["departments", "Departments"],
            ["admins", "Department Admins"],
            ["doctors", "All Doctors"],
            ["upi-payments", "UPI Verification"],
            ["audit", "Audit Logs"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSearchParams({ tab: key })}
              className={`px-4 py-2 rounded-md font-label text-label-md ${
                activeTab === key
                  ? "bg-primary text-on-primary"
                  : "bg-surface border border-outline-variant text-on-surface-variant"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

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

        {/* Hospitals Tab */}
        {activeTab === "hospitals" && (
          <div className="flex flex-col gap-6">
            <form
              onSubmit={handleCreateHospital}
              className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            >
              <input required placeholder="Hospital Name *" value={hospForm.name} onChange={(e) => setHospForm({ ...hospForm, name: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="Street *" value={hospForm.street} onChange={(e) => setHospForm({ ...hospForm, street: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="City *" value={hospForm.city} onChange={(e) => setHospForm({ ...hospForm, city: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="District *" value={hospForm.district} onChange={(e) => setHospForm({ ...hospForm, district: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="State *" value={hospForm.state} onChange={(e) => setHospForm({ ...hospForm, state: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="PIN Code *" value={hospForm.pincode} onChange={(e) => setHospForm({ ...hospForm, pincode: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="Contact Phone *" value={hospForm.phone} onChange={(e) => setHospForm({ ...hospForm, phone: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <button type="submit" className="px-4 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg">
                + Add Hospital
              </button>
            </form>

            <div className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-3">
              {hospitals.map((h) => (
                <div key={h._id} className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="font-label text-label-lg">{h.name}</p>
                    <p className="text-body-md text-on-surface-variant">{h.address?.city}, {h.address?.district} &bull; {h.contact?.phone}</p>
                  </div>
                  <span className="font-label text-label-md text-primary">
                    {h.departments?.length || 0} Departments
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Departments Tab */}
        {activeTab === "departments" && (
          <div className="flex flex-col gap-6">
            <form
              onSubmit={handleCreateDept}
              className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm grid grid-cols-1 sm:grid-cols-4 gap-4"
            >
              <select required value={deptForm.hospitalId} onChange={(e) => setDeptForm({ ...deptForm, hospitalId: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md">
                <option value="">Select Hospital *</option>
                {hospitals.map((h) => (
                  <option key={h._id} value={h._id}>{h.name}</option>
                ))}
              </select>
              <input required placeholder="Department Name *" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="Code (e.g. CARD) *" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <button type="submit" className="px-4 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg">
                + Add Department
              </button>
            </form>

            <div className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-3">
              {departments.map((d) => (
                <div key={d._id} className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex justify-between">
                  <div>
                    <p className="font-label text-label-lg">{d.name} ({d.code})</p>
                    <p className="text-body-md text-on-surface-variant">{d.hospitalId?.name}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Department Admins Tab */}
        {activeTab === "admins" && (
          <div className="flex flex-col gap-6">
            <form
              onSubmit={handleCreateAdmin}
              className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
            >
              <input required placeholder="Admin Name *" value={adminForm.name} onChange={(e) => setAdminForm({ ...adminForm, name: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required type="email" placeholder="Email *" value={adminForm.email} onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="Phone *" value={adminForm.phone} onChange={(e) => setAdminForm({ ...adminForm, phone: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <PasswordInput required minLength={8} placeholder="Password (min 8) *" value={adminForm.password} onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <select required value={adminForm.hospitalId} onChange={(e) => setAdminForm({ ...adminForm, hospitalId: e.target.value, departmentId: "" })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md">
                <option value="">Select Hospital *</option>
                {hospitals.map((h) => (
                  <option key={h._id} value={h._id}>{h.name}</option>
                ))}
              </select>
              <select required value={adminForm.departmentId} onChange={(e) => setAdminForm({ ...adminForm, departmentId: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md">
                <option value="">Select Department *</option>
                {filteredDeptsForAdmin.map((d) => (
                  <option key={d._id} value={d._id}>{d.name}</option>
                ))}
              </select>
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                <button type="submit" className="px-5 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg">
                  + Create &amp; Assign Dept Admin
                </button>
              </div>
            </form>

            <div className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-3">
              {admins.map((a) => (
                <div key={a._id} className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-label text-label-lg">{a.userId?.name} ({a.userId?.email})</p>
                      <span className={`px-2 py-0.5 rounded-full font-label text-label-sm ${a.isActive ? "bg-accent-container text-on-accent-container" : "bg-emergency-container text-on-emergency-container"}`}>
                        {a.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p className="text-body-md text-on-surface-variant">{a.departmentId?.name} &middot; {a.hospitalId?.name}</p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingAdminId === a._id}
                    onClick={async () => {
                      const nextState = !a.isActive;
                      const label = nextState ? "activate" : "deactivate";
                      if (
                        !window.confirm(
                          `Are you sure you want to ${label} Department Admin "${a.userId?.name || a.userId?.email}"?`
                        )
                      ) {
                        return;
                      }
                      setMsg("");
                      setError("");
                      setTogglingAdminId(a._id);
                      try {
                        await toggleSuperDeptAdminStatusApi(a._id, nextState);
                        setMsg(`Department Admin ${nextState ? "activated" : "deactivated"} successfully.`);
                        await loadAll();
                      } catch (err) {
                        setError(err?.response?.data?.message || "Failed to update Department Admin status.");
                      } finally {
                        setTogglingAdminId("");
                      }
                    }}
                    className={`px-3.5 py-2 rounded-md font-label text-label-md disabled:opacity-50 ${
                      a.isActive ? "border border-warning text-warning" : "bg-accent text-on-accent"
                    }`}
                  >
                    {togglingAdminId === a._id
                      ? "Updating..."
                      : a.isActive
                      ? "Deactivate"
                      : "Activate"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* All Doctors Tab */}
        {activeTab === "doctors" && (
          <div className="flex flex-col gap-6">
            <form
              onSubmit={handleCreateDoctor}
              className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
            >
              <input required placeholder="Doctor Name *" value={doctorForm.name} onChange={(e) => setDoctorForm({ ...doctorForm, name: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required type="email" placeholder="Email *" value={doctorForm.email} onChange={(e) => setDoctorForm({ ...doctorForm, email: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="Phone *" value={doctorForm.phone} onChange={(e) => setDoctorForm({ ...doctorForm, phone: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <PasswordInput required minLength={8} placeholder="Password (min 8) *" value={doctorForm.password} onChange={(e) => setDoctorForm({ ...doctorForm, password: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <select required value={doctorForm.hospitalId} onChange={(e) => setDoctorForm({ ...doctorForm, hospitalId: e.target.value, departmentId: "" })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md">
                <option value="">Select Hospital *</option>
                {hospitals.map((h) => (
                  <option key={h._id} value={h._id}>{h.name}</option>
                ))}
              </select>
              <select required value={doctorForm.departmentId} onChange={(e) => {
                const dept = departments.find((d) => d._id === e.target.value);
                setDoctorForm({
                  ...doctorForm,
                  departmentId: e.target.value,
                  specialization: dept?.name || doctorForm.specialization,
                });
              }} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md">
                <option value="">Select Department *</option>
                {filteredDeptsForDoctor.map((d) => (
                  <option key={d._id} value={d._id}>{d.name}</option>
                ))}
              </select>
              <input required placeholder="Specialization (e.g. Cardiology) *" value={doctorForm.specialization} onChange={(e) => setDoctorForm({ ...doctorForm, specialization: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input required placeholder="Registration No (e.g. KMC-50101) *" value={doctorForm.registrationNumber} onChange={(e) => setDoctorForm({ ...doctorForm, registrationNumber: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input placeholder="Qualifications (comma separated)" value={doctorForm.qualifications} onChange={(e) => setDoctorForm({ ...doctorForm, qualifications: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input type="number" min="0" placeholder="Experience (Years)" value={doctorForm.experienceYears} onChange={(e) => setDoctorForm({ ...doctorForm, experienceYears: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <input type="number" min="0" placeholder="Consultation Fee (₹)" value={doctorForm.consultationFee} onChange={(e) => setDoctorForm({ ...doctorForm, consultationFee: e.target.value })} className="px-3 py-2.5 rounded-md border border-outline-variant text-body-md" />
              <div className="flex items-center justify-end">
                <button type="submit" className="w-full px-5 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg">
                  + Add Doctor
                </button>
              </div>
            </form>

            <div className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-3">
              <p className="font-label text-label-lg text-on-surface-variant">
                Total Registered Doctors: {doctors.length}
              </p>
              {doctors.map((doc) => (
                <div key={doc._id} className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-label text-label-lg">{doc.userId?.name}</p>
                      <span className={`px-2 py-0.5 rounded-full font-label text-label-sm ${doc.isActive ? "bg-accent-container text-on-accent-container" : "bg-emergency-container text-on-emergency-container"}`}>
                        {doc.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p className="text-body-md text-on-surface-variant">
                      {doc.specialization} &middot; {doc.departmentId?.name} &middot; {doc.hospitalId?.name} &middot; &#8377;{doc.consultationFee}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingDoctorId === doc._id}
                    onClick={async () => {
                      const nextState = !doc.isActive;
                      const label = nextState ? "activate & approve" : "deactivate";
                      if (
                        !window.confirm(
                          `Are you sure you want to ${label} doctor "${doc.userId?.name || doc.specialization}"?`
                        )
                      ) {
                        return;
                      }
                      setMsg("");
                      setError("");
                      setTogglingDoctorId(doc._id);
                      try {
                        await toggleSuperDoctorStatusApi(doc._id, nextState);
                        setMsg(`Doctor ${nextState ? "approved & activated" : "deactivated"} successfully.`);
                        await loadAll();
                      } catch (err) {
                        setError(err?.response?.data?.message || "Failed to update doctor status.");
                      } finally {
                        setTogglingDoctorId("");
                      }
                    }}
                    className={`px-3.5 py-2 rounded-md font-label text-label-md disabled:opacity-50 ${
                      doc.isActive ? "border border-warning text-warning" : "bg-accent text-on-accent"
                    }`}
                  >
                    {togglingDoctorId === doc._id
                      ? "Updating..."
                      : doc.isActive
                      ? "Deactivate"
                      : "Approve & Activate"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* UPI Verification Tab */}
        {activeTab === "upi-payments" && (
          <div className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-title-lg text-on-surface">
                  Manual UPI Payment Verification
                </h2>
                <p className="font-body text-label-md text-on-surface-variant">
                  Verify each submitted UTR/Reference against merchant bank/UPI
                  records before approving.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {["Pending Verification", "Successful", "Rejected", "all"].map(
                  (statusKey) => (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setUpiFilter(statusKey)}
                      className={`px-3 py-1.5 rounded-full font-label text-label-sm ${
                        upiFilter === statusKey
                          ? "bg-primary text-on-primary"
                          : "bg-surface-container-low border border-outline-variant text-on-surface-variant"
                      }`}
                    >
                      {statusKey === "all"
                        ? `All (${upiSubmissions.length})`
                        : statusKey === "Successful"
                        ? `Approved (${
                            upiSubmissions.filter((s) => s.status === "Successful")
                              .length
                          })`
                        : `${statusKey} (${
                            upiSubmissions.filter((s) => s.status === statusKey)
                              .length
                          })`}
                    </button>
                  )
                )}
              </div>
            </div>

            {upiSubmissions.filter(
              (s) => upiFilter === "all" || s.status === upiFilter
            ).length === 0 ? (
              <p className="text-body-md text-on-surface-variant py-4">
                No UPI submissions matching &ldquo;{upiFilter}&rdquo;.
              </p>
            ) : (
              <div className="space-y-3">
                {upiSubmissions
                  .filter((s) => upiFilter === "all" || s.status === upiFilter)
                  .map((sub) => {
                    const isPending = sub.status === "Pending Verification";
                    const patientName =
                      sub.patientId?.userId?.name || "Patient";
                    const patientPhone =
                      sub.patientId?.userId?.phone || "N/A";
                    const bill = sub.billId || {};
                    const apptCode =
                      bill.appointmentId?.bookingCode || bill.billNumber || "N/A";
                    const doctorName =
                      bill.doctorId?.userId?.name || "Doctor";
                    return (
                      <div
                        key={sub._id}
                        className="p-4 rounded-lg bg-surface-container-low border border-outline-variant flex flex-col gap-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-mono-md text-primary font-semibold">
                                Ref: {sub.upiTransactionRef}
                              </span>
                              <span
                                className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                                  sub.status === "Successful"
                                    ? "bg-accent-container text-on-accent-container"
                                    : sub.status === "Rejected"
                                    ? "bg-emergency-container text-on-emergency-container"
                                    : "bg-warning-container text-on-warning-container"
                                }`}
                              >
                                {sub.status === "Successful"
                                  ? "APPROVED / PAID"
                                  : sub.status.toUpperCase()}
                              </span>
                            </div>
                            <p className="font-body text-body-md text-on-surface mt-1">
                              <strong>{patientName}</strong> ({patientPhone}) &bull;{" "}
                              Amt: <strong className="font-mono">&#8377;{sub.amount}</strong> &bull;{" "}
                              Doctor: {doctorName}
                            </p>
                            <p className="font-body text-label-sm text-on-surface-variant">
                              Apt/Bill: <span className="font-mono">{apptCode}</span>{" "}
                              &bull; Submitted:{" "}
                              {new Date(
                                sub.submittedAt || sub.createdAt
                              ).toLocaleString("en-IN")}
                              {sub.verifiedAt
                                ? ` · Verified: ${new Date(
                                    sub.verifiedAt
                                  ).toLocaleString("en-IN")} by ${
                                    sub.verifiedBy?.name || "Admin"
                                  }`
                                : ""}
                            </p>
                            {sub.receiptNumber && (
                              <p className="font-mono text-label-sm text-on-accent-container mt-0.5">
                                Receipt: {sub.receiptNumber} &bull; TXN:{" "}
                                {sub.transactionId}
                              </p>
                            )}
                            {sub.verificationNote && !isPending && (
                              <p className="text-label-sm italic text-on-surface-variant mt-0.5">
                                Note: {sub.verificationNote}
                              </p>
                            )}
                          </div>

                          {isPending && (
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
                              <input
                                type="text"
                                placeholder="Verification note (optional)"
                                value={upiNotes[sub._id] || ""}
                                onChange={(e) =>
                                  setUpiNotes((prev) => ({
                                    ...prev,
                                    [sub._id]: e.target.value,
                                  }))
                                }
                                className="px-3 py-2 rounded-md border border-outline-variant bg-surface text-body-md"
                              />
                              <button
                                type="button"
                                disabled={upiBusyId === sub._id}
                                onClick={async () => {
                                  setMsg("");
                                  setError("");
                                  setUpiBusyId(sub._id);
                                  try {
                                    const res = await verifyAdminUpiSubmissionApi(
                                      sub._id,
                                      {
                                        action: "APPROVE",
                                        note: upiNotes[sub._id] || "",
                                      }
                                    );
                                    setMsg(
                                      res.message ||
                                        "UPI payment approved and receipt generated."
                                    );
                                    await loadAll();
                                  } catch (err) {
                                    setError(
                                      err?.response?.data?.message ||
                                        "Failed to approve UPI payment."
                                    );
                                  } finally {
                                    setUpiBusyId("");
                                  }
                                }}
                                className="px-4 py-2 rounded-md bg-accent text-on-accent hover:opacity-90 font-label text-label-md disabled:opacity-60 whitespace-nowrap"
                              >
                                Approve &amp; Mark Paid
                              </button>
                              <button
                                type="button"
                                disabled={upiBusyId === sub._id}
                                onClick={async () => {
                                  setMsg("");
                                  setError("");
                                  setUpiBusyId(sub._id);
                                  try {
                                    const res = await verifyAdminUpiSubmissionApi(
                                      sub._id,
                                      {
                                        action: "REJECT",
                                        note: upiNotes[sub._id] || "",
                                      }
                                    );
                                    setMsg(
                                      res.message || "UPI submission rejected."
                                    );
                                    await loadAll();
                                  } catch (err) {
                                    setError(
                                      err?.response?.data?.message ||
                                        "Failed to reject UPI submission."
                                    );
                                  } finally {
                                    setUpiBusyId("");
                                  }
                                }}
                                className="px-4 py-2 rounded-md border border-emergency text-emergency hover:bg-emergency-container font-label text-label-md disabled:opacity-60 whitespace-nowrap"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* Audit Logs Tab */}
        {activeTab === "audit" && (
          <div className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-2">
            {logs.map((log) => (
              <div key={log._id} className="p-3 rounded-md bg-surface-container-low border border-outline-variant flex flex-wrap justify-between gap-2 text-body-md">
                <div>
                  <span className="font-mono text-label-md text-primary">{log.action}</span>{" "}
                  &bull; {log.resourceType} &bull; Actor: {log.actorId?.email || log.actorRole || "System"}
                </div>
                <span className={`font-label text-label-sm px-2 py-0.5 rounded-full ${log.outcome === "Denied" ? "bg-emergency-container text-on-emergency-container" : "bg-accent-container text-on-accent-container"}`}>
                  {log.outcome}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}
