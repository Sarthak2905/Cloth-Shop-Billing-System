import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { PAY_METHODS } from "./Purchase.js";

const paise = (min = 0) => ({ type: Number, min, validate: Number.isInteger });

// A loan the shop is repaying (bank loan, vehicle loan ...). Never deleted: when it is
// fully paid it is marked "closed".
const loanSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    lender: { type: String, default: "", trim: true, maxlength: 100 },
    // what is still owed when you enter it (so an old loan can be entered mid-way)
    outstandingPaise: { ...paise(0), required: true },
    emiPaise: { ...paise(0), default: 0 },
    emiDay: { type: Number, min: 1, max: 28, default: 5 },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    status: {
      type: String,
      enum: ["active", "closed"],
      default: "active",
      index: true,
    },
  },
  { timestamps: true },
);
export const Loan = mongoose.models.Loan ?? mongoose.model("Loan", loanSchema);

const paymentSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    loanId: { type: String, required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    // principal reduces what is owed; interest is a running cost of the shop
    principalPaise: { ...paise(0), required: true },
    interestPaise: { ...paise(0), default: 0 },
    method: { type: String, enum: PAY_METHODS, required: true },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    status: {
      type: String,
      enum: ["active", "cancelled"],
      default: "active",
      index: true,
    },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: "" },
  },
  { timestamps: true },
);
export const LoanPayment =
  mongoose.models.LoanPayment ?? mongoose.model("LoanPayment", paymentSchema);

export const publicLoan = (l, paidPrincipalPaise = 0) => ({
  id: l._id,
  name: l.name,
  lender: l.lender ?? "",
  emiPaise: l.emiPaise ?? 0,
  emiDay: l.emiDay,
  note: l.note ?? "",
  status: l.status,
  startOutstandingPaise: l.outstandingPaise,
  outstandingPaise: l.outstandingPaise - paidPrincipalPaise,
});

export const publicLoanPayment = (p) => ({
  id: p._id,
  loanId: p.loanId,
  date: p.date,
  principalPaise: p.principalPaise,
  interestPaise: p.interestPaise ?? 0,
  totalPaise: p.principalPaise + (p.interestPaise ?? 0),
  method: p.method,
  note: p.note ?? "",
  status: p.status,
  cancelReason: p.cancelReason ?? "",
});
