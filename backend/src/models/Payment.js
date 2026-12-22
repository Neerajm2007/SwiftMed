import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    billId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bill",
      required: true,
      index: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Patient",
      required: true,
      index: true,
    },
    gatewayProvider: {
      type: String,
      enum: ["CASHFREE", "UPI_MANUAL", "DEMO"],
      default: "CASHFREE",
    },
    gatewayOrderId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    gatewayPaymentId: {
      type: String,
      trim: true,
      index: true,
      sparse: true,
    },
    gatewaySignature: {
      type: String,
      trim: true,
      select: false,
    },
    transactionId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      uppercase: true,
    },
    paymentMode: {
      type: String,
      enum: ["DEMO", "CASHFREE", "UPI_MANUAL"],
      default: "DEMO",
    },
    paymentMethod: {
      type: String,
      enum: [
        "UPI",
        "UPI – Scan & Pay",
        "Google Pay",
        "PhonePe",
        "Paytm",
        "Debit Card",
        "Credit Card",
        "Net Banking",
        "DEMO",
        "CASHFREE",
      ],
      default: "UPI",
      trim: true,
    },
    upiTransactionRef: {
      type: String,
      trim: true,
      uppercase: true,
      unique: true,
      sparse: true,
    },
    upiIdUsed: {
      type: String,
      trim: true,
    },
    submittedAt: {
      type: Date,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    verifiedAt: {
      type: Date,
    },
    verificationNote: {
      type: String,
      trim: true,
    },
    failureReason: {
      type: String,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: [0, "Payment amount cannot be negative"],
    },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: [
        "Pending",
        "Pending Verification",
        "Successful",
        "Failed",
        "Cancelled",
        "Rejected",
        "Refunded",
      ],
      default: "Pending",
      index: true,
    },
    refundId: {
      type: String,
      trim: true,
    },
    receiptNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      uppercase: true,
    },
    paidAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

const Payment = mongoose.model("Payment", paymentSchema);
export default Payment;
