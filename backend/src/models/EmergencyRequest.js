import mongoose from "mongoose";

const emergencyRequestSchema = new mongoose.Schema(
  {
    requestCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Patient",
    },
    patientSnapshot: {
      name: { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true },
      bloodGroup: { type: String, trim: true },
    },
    guardianContact: {
      name: { type: String, trim: true },
      phone: { type: String, trim: true },
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
    },
    emergencyType: {
      type: String,
      required: [true, "Emergency type is required"],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    location: {
      lat: { type: Number, min: -90, max: 90 },
      lng: { type: Number, min: -180, max: 180 },
      manualAddress: { type: String, trim: true },
      mapsUrl: { type: String, trim: true },
      isGps: { type: Boolean, default: false },
      capturedAt: { type: Date },
      accuracy: { type: Number, min: 0 },
    },
    adminNotified: {
      type: Boolean,
      default: false,
    },
    adminNotifiedAt: {
      type: Date,
    },
    emailAlert: {
      status: {
        type: String,
        enum: ["not_configured", "no_recipients", "sent", "partial", "failed"],
        default: "no_recipients",
      },
      usedFallback: { type: Boolean, default: false },
      sentTo: { type: [String], default: [] },
      sentAt: { type: Date },
      message: { type: String, trim: true },
    },
    smsAlert: {
      status: {
        type: String,
        enum: [
          "not_configured",
          "no_recipients",
          "pending",
          "sending",
          "accepted",
          "partial",
          "failed",
          "delivered",
        ],
        default: "not_configured",
      },
      queuedTo: { type: [String], default: [] },
      acceptedTo: { type: [String], default: [] },
      providerRequestId: { type: String, trim: true },
      sentAt: { type: Date },
      message: { type: String, trim: true },
    },
    fcmAlert: {
      status: {
        type: String,
        enum: ["not_configured", "no_tokens", "sent", "partial", "failed"],
        default: "no_tokens",
      },
      sentCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
      removedTokens: { type: Number, default: 0 },
      sentAt: { type: Date },
      message: { type: String, trim: true },
    },
    liveTracking: {
      status: {
        type: String,
        enum: ["inactive", "active", "stopped", "unavailable"],
        default: "inactive",
      },
      tokenHash: { type: String, select: false },
      expiresAt: { type: Date },
      startedAt: { type: Date },
      stoppedAt: { type: Date },
      lastUpdatedAt: { type: Date },
      updateCount: { type: Number, default: 0 },
      history: {
        type: [
          {
            lat: { type: Number, min: -90, max: 90, required: true },
            lng: { type: Number, min: -180, max: 180, required: true },
            accuracy: { type: Number, min: 0 },
            recordedAt: { type: Date, default: Date.now },
          },
        ],
        default: [],
      },
    },
    ambulanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ambulance",
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Driver",
      default: null,
    },
    activeAssignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AmbulanceAssignment",
      default: null,
    },
    status: {
      type: String,
      enum: [
        "Pending",
        "Assigned",
        "Accepted",
        "Ambulance On the Way",
        "Arrived",
        "Completed",
        "Cancelled",
        "Emergency Requested",
        "Requested",
        "Admin Notified",
        "Emergency Contacts Notified",
        "Ambulance Assigned",
        "On the Way",
        "Patient Picked Up",
      ],
      default: "Pending",
    },
  },
  {
    timestamps: true,
  }
);

// Explicit null/undefined check so valid 0° latitude/longitude coordinates are accepted
emergencyRequestSchema.pre("validate", function validateLocation(next) {
  const loc = this.location || {};
  const hasGps =
    loc.lat !== null &&
    loc.lat !== undefined &&
    loc.lng !== null &&
    loc.lng !== undefined &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng) &&
    loc.lat >= -90 &&
    loc.lat <= 90 &&
    loc.lng >= -180 &&
    loc.lng <= 180;

  const hasManualAddress = Boolean(loc.manualAddress && loc.manualAddress.trim());

  if (!hasGps && !hasManualAddress) {
    return next(
      new Error("Either valid GPS coordinates or a manual address is required")
    );
  }

  return next();
});

emergencyRequestSchema.index({ status: 1, createdAt: -1 });
emergencyRequestSchema.index({ departmentId: 1, status: 1 });

const EmergencyRequest = mongoose.model(
  "EmergencyRequest",
  emergencyRequestSchema
);
export default EmergencyRequest;
