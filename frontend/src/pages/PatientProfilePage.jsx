import { useEffect, useState } from "react";
import PatientLayout from "../layouts/PatientLayout";
import { useAuth } from "../context/AuthContext";
import {
  addEmergencyContactApi,
  deleteEmergencyContactApi,
  getEmergencyContactsApi,
  getPatientProfileApi,
  updateEmergencyContactApi,
  updatePatientProfileApi,
} from "../services/api";

export default function PatientProfilePage() {
  const { refreshUser } = useAuth();
  const [form, setForm] = useState({
    name: "",
    phone: "",
    gender: "Female",
    bloodGroup: "O+",
    street: "",
    city: "",
    district: "",
    state: "",
    pincode: "",
    guardianName: "",
    guardianRelationship: "",
    guardianPhone: "",
    allergies: "",
    chronicConditions: "",
    familyHistory: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [contacts, setContacts] = useState([]);
  const [contactForm, setContactForm] = useState({ name: "", relationship: "", phone: "" });
  const [editingId, setEditingId] = useState("");
  const [contactBusy, setContactBusy] = useState(false);

  const loadContacts = async () => {
    try {
      const res = await getEmergencyContactsApi();
      setContacts(res.data || []);
    } catch {}
  };

  useEffect(() => {
    Promise.all([getPatientProfileApi(), getEmergencyContactsApi()])
      .then(([res, cRes]) => {
        const u = res.data?.user || {};
        const p = res.data?.patient || {};
        setContacts(cRes.data || []);
        setForm({
          name: u.name || "",
          phone: u.phone || "",
          gender: p.gender || "Female",
          bloodGroup: p.bloodGroup || "O+",
          street: p.address?.street || "",
          city: p.address?.city || "",
          district: p.address?.district || "",
          state: p.address?.state || "",
          pincode: p.address?.pincode || "",
          guardianName: p.guardian?.name || "",
          guardianRelationship: p.guardian?.relationship || "",
          guardianPhone: p.guardian?.phone || "",
          allergies: (p.medicalHistory?.allergies || []).join(", "),
          chronicConditions: (p.medicalHistory?.chronicConditions || []).join(
            ", "
          ),
          familyHistory: p.medicalHistory?.familyHistory || "",
        });
      })
      .catch(() => setError("Failed to load profile."))
      .finally(() => setLoading(false));
  }, []);

  const handleSaveContact = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    setContactBusy(true);
    try {
      const res = editingId
        ? await updateEmergencyContactApi(editingId, contactForm)
        : await addEmergencyContactApi(contactForm);
      setContacts(res.data || []);
      setContactForm({ name: "", relationship: "", phone: "" });
      setEditingId("");
      setMsg(editingId ? "Emergency contact updated." : "Emergency contact added.");
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to save emergency contact.");
    } finally {
      setContactBusy(false);
    }
  };

  const handleDeleteContact = async (id) => {
    setMsg("");
    setError("");
    try {
      const res = await deleteEmergencyContactApi(id);
      setContacts(res.data || []);
      setMsg("Emergency contact removed.");
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to delete emergency contact.");
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    setSaving(true);
    try {
      const splitList = (str) =>
        str
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

      await updatePatientProfileApi({
        name: form.name,
        phone: form.phone,
        gender: form.gender,
        bloodGroup: form.bloodGroup,
        address: {
          street: form.street,
          city: form.city,
          district: form.district,
          state: form.state,
          pincode: form.pincode,
        },
        guardian: {
          name: form.guardianName,
          relationship: form.guardianRelationship,
          phone: form.guardianPhone,
        },
        medicalHistory: {
          allergies: splitList(form.allergies),
          chronicConditions: splitList(form.chronicConditions),
          familyHistory: form.familyHistory,
        },
      });
      await refreshUser();
      setMsg("Profile, guardian info, and medical history updated.");
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PatientLayout title="My Profile & Medical History">
      {loading ? (
        <p className="text-body-md text-on-surface-variant">Loading profile...</p>
      ) : (
        <>
        <form
          onSubmit={handleSave}
          className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-6"
        >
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Full Name</span>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-md border border-outline-variant text-body-md" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Phone</span>
              <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-md border border-outline-variant text-body-md" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Gender</span>
              <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="px-3 py-2 rounded-md border border-outline-variant text-body-md">
                <option>Female</option>
                <option>Male</option>
                <option>Other</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Blood Group</span>
              <select value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })} className="px-3 py-2 rounded-md border border-outline-variant text-body-md">
                {["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"].map((bg) => (
                  <option key={bg}>{bg}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-outline-variant">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Guardian Name</span>
              <input value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} className="px-3 py-2 rounded-md border border-outline-variant text-body-md" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Relationship</span>
              <input value={form.guardianRelationship} onChange={(e) => setForm({ ...form, guardianRelationship: e.target.value })} className="px-3 py-2 rounded-md border border-outline-variant text-body-md" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Guardian Phone</span>
              <input value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} className="px-3 py-2 rounded-md border border-outline-variant text-body-md" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-outline-variant">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">
                Allergies (comma-separated)
              </span>
              <input value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} placeholder="Penicillin, Dust" className="px-3 py-2 rounded-md border border-outline-variant text-body-md" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">
                Chronic Conditions (comma-separated)
              </span>
              <input value={form.chronicConditions} onChange={(e) => setForm({ ...form, chronicConditions: e.target.value })} placeholder="Hypertension, Diabetes" className="px-3 py-2 rounded-md border border-outline-variant text-body-md" />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-md bg-primary text-on-primary font-label text-label-lg disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </form>

        {/* Emergency Contacts Management */}
        <section className="mt-6 bg-surface rounded-xl border border-outline-variant p-6 shadow-sm space-y-4">
          <div>
            <h2 className="font-headline text-title-lg text-on-surface">
              Saved Emergency Contacts (India +91)
            </h2>
            <p className="text-body-md text-on-surface-variant">
              All saved contacts receive SMS alerts with your live GPS Google Maps link when you trigger Emergency.
            </p>
          </div>

          <form onSubmit={handleSaveContact} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              required
              placeholder="Contact Name *"
              value={contactForm.name}
              onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
              className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
            />
            <input
              required
              placeholder="Relationship (e.g. Spouse) *"
              value={contactForm.relationship}
              onChange={(e) => setContactForm({ ...contactForm, relationship: e.target.value })}
              className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
            />
            <input
              required
              placeholder="10-digit Indian Mobile *"
              value={contactForm.phone}
              onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
              className="px-3 py-2 rounded-md border border-outline-variant text-body-md"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={contactBusy}
                className="flex-1 px-4 py-2 rounded-md bg-primary text-on-primary font-label text-label-md disabled:opacity-60"
              >
                {contactBusy ? "Saving..." : editingId ? "Update" : "+ Add Contact"}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId("");
                    setContactForm({ name: "", relationship: "", phone: "" });
                  }}
                  className="px-3 py-2 rounded-md border border-outline-variant text-label-md"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {contacts.length === 0 ? (
            <p className="text-body-md text-on-surface-variant">
              No emergency contacts saved yet. Add at least one contact above.
            </p>
          ) : (
            <div className="space-y-2">
              {contacts.map((c) => (
                <div
                  key={c._id}
                  className="p-3 rounded-lg bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-label text-label-lg text-on-surface">
                      {c.name}{" "}
                      <span className="text-label-sm text-primary">({c.relationship})</span>
                      {c.isGuardian && (
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-primary-container text-primary text-[11px]">
                          From Guardian Profile
                        </span>
                      )}
                    </p>
                    <p className="font-mono text-body-md text-on-surface-variant">{c.phone}</p>
                  </div>
                  {!c.isGuardian && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(c._id);
                          setContactForm({ name: c.name, relationship: c.relationship, phone: c.phone });
                        }}
                        className="px-3 py-1 rounded border border-outline-variant text-primary text-label-sm"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteContact(c._id)}
                        className="px-3 py-1 rounded border border-emergency text-emergency text-label-sm"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
        </>
      )}
    </PatientLayout>
  );
}
