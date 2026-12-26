import mongoose from "mongoose";

const ambulanceSchema = new mongoose.Schema(
  {
    ambulanceId: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
      required: true,
      index: true,
    },
    vehicleNumber: {
      type: String,
      required: [true, "Vehicle number is required"],
      unique: true,
      uppercase: true,
      trim: true,
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Driver",
      default: null,
    },
    driverName: {
      type: String,
      required: [true, "Driver name is required"],
      trim: true,
    },
    driverPhone: {
      type: String,
      required: [true, "Driver phone is required"],
      trim: true,
    },
    type: {
      type: String,
      enum: ["Basic", "ALS/ICU", "Cardiac", "Neonatal", "Patient Transport"],
      default: "Basic",
    },
    availabilityStatus: {
      type: String,
      enum: [
        "Available",
        "Assigned",
        "On the Way",
        "Busy",
        "Inactive",
        "Dispatched",
        "Maintenance",
      ],
      default: "Available",
      index: true,
    },
    currentLocation: {
      lat: { type: Number, min: -90, max: 90 },
      lng: { type: Number, min: -180, max: 180 },
      address: { type: String, trim: true },
      updatedAt: { type: Date },
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  }
);

ambulanceSchema.pre("validate", function ensureAmbulanceId(next) {
  if (!this.ambulanceId) {
    const suffix = Math.random().toString(36).substring(2, 6).toUpperCase();
    this.ambulanceId = `AMB-${Date.now().toString(36).slice(-4).toUpperCase()}${suffix}`;
  }
  return next();
});

const Ambulance = mongoose.model("Ambulance", ambulanceSchema);
export default Ambulance;
