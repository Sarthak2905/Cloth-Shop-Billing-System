import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

const paise = { type: Number, min: 0, validate: Number.isInteger, default: 0 };

// One EMI of a loan. The numbers come from loans/loanCalc.js.
const rowSchema = new mongoose.Schema(
  {
    no: { type: Number, required: true },
    dueDate: { type: String, required: true },
    openingPaise: paise,
    principalPaise: paise,
    interestPaise: paise,
    emiPaise: paise,
    closingPaise: paise,
    principalPaidPaise: paise,
    interestPaidPaise: paise,
    status: {
      type: String,
      enum: ["pending", "paid", "partially_paid", "overdue", "deferred", "cancelled"],
      default: "pending",
    },
  },
  { _id: false },
);

// A loan's repayment schedule. Every change of the plan (a restructure, a prepayment, a new
// EMI) makes a NEW version; the old versions stay as they were, so history is never rewritten.
const scheduleSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    loanId: { type: String, required: true, index: true },
    version: { type: Number, required: true },
    current: { type: Boolean, default: true },
    reason: { type: String, default: "Created with the loan", maxlength: 200 },
    rows: { type: [rowSchema], default: [] },
  },
  { timestamps: true },
);
scheduleSchema.index({ loanId: 1, version: 1 }, { unique: true });

export const LoanSchedule =
  mongoose.models.LoanSchedule ?? mongoose.model("LoanSchedule", scheduleSchema);