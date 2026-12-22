import mongoose from "mongoose";

const smsQueueItemSchema = new mongoose.Schema(
  {
    emergencyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EmergencyRequest",
      required: true,
      index: true,
    },
    requestCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    recipient: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ["pending", "sending", "accepted", "failed", "delivered"],
      default: "pending",
      index: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    deviceId: {
      type: String,
      trim: true,
    },
    providerMessageId: {
      type: String,
      trim: true,
    },
    lastError: {
      type: String,
      trim: true,
    },
    submittedAt: {
      type: Date,
    },
    deliveredAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Strictly prevent duplicate SMS records for the same emergency request and recipient
smsQueueItemSchema.index({ requestCode: 1, recipient: 1 }, { unique: true });

const SmsQueueItem = mongoose.model("SmsQueueItem", smsQueueItemSchema);
export default SmsQueueItem;
