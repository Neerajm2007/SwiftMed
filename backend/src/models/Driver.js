import mongoose from "mongoose";

const driverSchema = new mongoose.Schema(
  {
    driverCode: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: [true, "Driver name is required"],
      trim: true,
      maxlength: 120,
    },
    phone: {
      type: String,
      required: [true, "Driver contact number is required"],
      trim: true,
      match: [/^[0-9+\-\s]{7,20}$/, "Please provide a valid phone number"],
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Please provide a valid email address"],
    },
    licenseNumber: {
      type: String,
      trim: true,
      uppercase: true,
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
      default: null,
      index: true,
    },
    assignedAmbulanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ambulance",
      default: null,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    availabilityStatus: {
      type: String,
      enum: ["Available", "Assigned", "On Duty", "Unavailable", "Inactive"],
      default: "Available",
      index: true,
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

driverSchema.pre("validate", function ensureDriverCode(next) {
  if (!this.driverCode) {
    const suffix = Math.random().toString(36).substring(2, 6).toUpperCase();
    this.driverCode = `DRV-${Date.now().toString(36).slice(-4).toUpperCase()}${suffix}`;
  }
  return next();
});

const Driver = mongoose.model("Driver", driverSchema);
export default Driver;
