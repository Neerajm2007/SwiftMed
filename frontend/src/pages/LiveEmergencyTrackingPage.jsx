import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ExternalLink,
  MapPin,
  Radio,
  RefreshCw,
  ShieldAlert,
  Square,
} from "lucide-react";
import PublicHeader from "../components/PublicHeader";
import PublicFooter from "../components/PublicFooter";
import {
  getLiveTrackingApi,
  stopEmergencyTrackingApi,
} from "../services/api";

const formatIst = (ts) => {
  if (!ts) return "Not yet updated";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "Not yet updated";
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "medium",
  });
};

const buildOsmEmbedUrl = (lat, lng) => {
  const d = 0.008;
  const bbox = `${lng - d},${lat - d},${lng + d},${lat + d}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(
    bbox
  )}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lng}`)}`;
};

export default function LiveEmergencyTrackingPage() {
  const { code } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";

  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const res = await getLiveTrackingApi(code, token);
      setSession(res.data || null);
      setError("");
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Could not load this emergency live tracking session."
      );
    } finally {
      setLoading(false);
    }
  }, [code, token]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (session?.liveTracking?.status !== "active") return undefined;
    const id = setInterval(loadSession, 5000);
    return () => clearInterval(id);
  }, [session?.liveTracking?.status, loadSession]);

  const handleStopTracking = async () => {
    if (!session?._id || stopping) return;
    setStopping(true);
    try {
      await stopEmergencyTrackingApi(session._id);
      await loadSession();
    } catch (err) {
      setError(
        err?.response?.data?.message || "Could not stop live tracking."
      );
    } finally {
      setStopping(false);
    }
  };

  const loc = session?.location;
  const hasCoords =
    loc?.lat !== undefined &&
    loc?.lat !== null &&
    loc?.lng !== undefined &&
    loc?.lng !== null &&
    Number.isFinite(Number(loc.lat)) &&
    Number.isFinite(Number(loc.lng));
  const lat = hasCoords ? Number(loc.lat) : null;
  const lng = hasCoords ? Number(loc.lng) : null;
  const mapsUrl = hasCoords
    ? `https://www.google.com/maps?q=${lat},${lng}`
    : loc?.mapsUrl || "";
  const trackingStatus = session?.liveTracking?.status || "unavailable";
  const statusLabel =
    trackingStatus === "active"
      ? "Active"
      : trackingStatus === "stopped"
      ? "Stopped"
      : "Location unavailable";

  const statusClasses =
    trackingStatus === "active"
      ? "bg-accent-container text-on-accent-container"
      : trackingStatus === "stopped"
      ? "bg-surface-container-high text-on-surface-variant"
      : "bg-warning-container text-on-warning-container";

  return (
    <div className="min-h-screen flex flex-col bg-surface-container-lowest">
      <PublicHeader />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-label text-label-md text-emergency flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4" aria-hidden="true" />
              SwiftMed Live Emergency Tracking
            </p>
            <h1 className="font-headline text-headline-sm text-on-surface mt-1">
              Request <span className="font-mono text-primary">{code}</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-label text-label-md ${statusClasses}`}
            >
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              Tracking: {statusLabel}
            </span>
            <button
              type="button"
              onClick={loadSession}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-outline-variant bg-surface text-on-surface font-label text-label-md hover:border-primary"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        {loading ? (
          <div className="bg-surface rounded-xl border border-outline-variant p-8 text-center text-body-md text-on-surface-variant">
            Loading live tracking session...
          </div>
        ) : error ? (
          <div className="bg-emergency-container text-on-emergency-container rounded-xl border border-emergency/30 p-6 space-y-3">
            <div className="flex items-center gap-2 font-label text-label-lg">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              Unable to Open Tracking Session
            </div>
            <p className="text-body-md">{error}</p>
            <Link
              to="/emergency"
              className="inline-flex items-center gap-1.5 text-label-md font-label underline"
            >
              Back to Emergency Page
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Summary Info Card */}
            <section className="bg-surface rounded-xl border border-outline-variant p-6 shadow-sm grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <p className="font-label text-label-sm text-on-surface-variant">
                  Patient
                </p>
                <p className="font-label text-label-lg text-on-surface mt-0.5">
                  {session?.patientLabel || "Patient"}
                </p>
                {session?.patientPhone && (
                  <p className="font-mono text-label-sm text-on-surface-variant">
                    {session.patientPhone}
                  </p>
                )}
              </div>
              <div>
                <p className="font-label text-label-sm text-on-surface-variant">
                  Emergency Type
                </p>
                <p className="font-label text-label-lg text-emergency mt-0.5">
                  {session?.emergencyType || "Medical Emergency"}
                </p>
                {session?.hospitalName && (
                  <p className="text-label-sm text-on-surface-variant">
                    {session.hospitalName}
                  </p>
                )}
              </div>
              <div>
                <p className="font-label text-label-sm text-on-surface-variant">
                  Last Location Update (IST)
                </p>
                <p className="font-label text-label-md text-on-surface mt-0.5">
                  {formatIst(session?.liveTracking?.lastUpdatedAt)}
                </p>
                <p className="text-label-sm text-on-surface-variant">
                  Updates received: {session?.liveTracking?.updateCount || 0}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 md:justify-end">
                {mapsUrl && (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md"
                  >
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    Google Maps
                  </a>
                )}
                {session?.canStopTracking && trackingStatus === "active" && (
                  <button
                    type="button"
                    disabled={stopping}
                    onClick={handleStopTracking}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-emergency text-on-emergency hover:opacity-90 font-label text-label-md disabled:opacity-60"
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    {stopping ? "Stopping..." : "Stop Tracking"}
                  </button>
                )}
              </div>
            </section>

            {/* Interactive Map */}
            <section className="bg-surface rounded-xl border border-outline-variant p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-2">
                <h2 className="font-headline text-title-md text-on-surface flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-emergency" aria-hidden="true" />
                  Latest GPS Location
                </h2>
                {hasCoords && (
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    {lat.toFixed(6)}, {lng.toFixed(6)}
                    {loc?.accuracy ? ` (±${Math.round(loc.accuracy)}m)` : ""}
                  </span>
                )}
              </div>

              {hasCoords ? (
                <iframe
                  title={`Live location map for ${code}`}
                  src={buildOsmEmbedUrl(lat, lng)}
                  className="w-full h-[380px] rounded-lg border border-outline-variant"
                  loading="lazy"
                />
              ) : (
                <div className="h-48 rounded-lg border border-dashed border-outline-variant flex items-center justify-center text-body-md text-on-surface-variant">
                  Location unavailable for this emergency request.
                </div>
              )}

              {trackingStatus === "active" && (
                <p className="text-label-sm text-on-surface-variant px-2">
                  This map automatically refreshes every 5 seconds while the
                  patient&apos;s emergency tracking session is active.
                </p>
              )}
              {!session?.canStopTracking && (
                <p className="text-label-sm text-on-surface-variant px-2">
                  Privacy notice: This link was issued with an expiring emergency
                  token and intentionally hides the patient&apos;s phone number,
                  email, and medical records.
                </p>
              )}
            </section>

            {/* Recent Location History */}
            {Array.isArray(session?.liveTracking?.history) &&
              session.liveTracking.history.length > 1 && (
                <section className="bg-surface rounded-xl border border-outline-variant p-5 shadow-sm">
                  <h3 className="font-headline text-title-sm text-on-surface mb-3">
                    Recent Location Updates
                  </h3>
                  <div className="max-h-52 overflow-y-auto divide-y divide-outline-variant">
                    {[...session.liveTracking.history]
                      .reverse()
                      .slice(0, 15)
                      .map((pt, idx) => (
                        <div
                          key={`${pt.recordedAt}-${idx}`}
                          className="py-2 flex flex-wrap items-center justify-between gap-2 text-label-sm"
                        >
                          <span className="font-mono text-on-surface">
                            {Number(pt.lat).toFixed(6)},{" "}
                            {Number(pt.lng).toFixed(6)}
                            {pt.accuracy ? ` (±${Math.round(pt.accuracy)}m)` : ""}
                          </span>
                          <span className="text-on-surface-variant">
                            {formatIst(pt.recordedAt)}
                          </span>
                        </div>
                      ))}
                  </div>
                </section>
              )}
          </div>
        )}
      </main>
      <PublicFooter />
    </div>
  );
}
