import mongoose from "mongoose";

const ambulanceAssignmentSchema = new mongoose.Schema(
  {
    emergencyRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EmergencyRequest",
      required: true,
      index: true,
    },
    ambulanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ambulance",
      required: true,
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Driver",
      default: null,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: [
        "Pending",
        "Assigned",
        "Accepted",
        "Rejected",
        "Ambulance On the Way",
        "Arrived",
        "Completed",
        "Cancelled",
        "Reassigned",
      ],
      default: "Assigned",
      index: true,
    },
    driverResponse: {
      type: String,
      enum: ["Pending", "Accepted", "Rejected"],
      default: "Pending",
    },
    driverResponseAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    driverNotification: {
      channel: {
        type: String,
        enum: ["sms_gateway", "email", "in_app", "none"],
        default: "none",
      },
      status: {
        type: String,
        enum: ["not_configured", "queued", "sent", "failed", "no_recipient"],
        default: "not_configured",
      },
      recipient: { type: String, trim: true },
      attemptedAt: { type: Date },
      message: { type: String, trim: true },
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

// Partial unique index guarantees one ambulance cannot have two active assignments simultaneously
ambulanceAssignmentSchema.index(
  { ambulanceId: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
  }
);

const AmbulanceAssignment = mongoose.model(
  "AmbulanceAssignment",
  ambulanceAssignmentSchema
);
export default AmbulanceAssignment;
