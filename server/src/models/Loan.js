import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { PAY_METHODS } from "./Purchase.js";

const paise = (min = 0) => ({ type: Number, min, validate: Number.isInteger });

export const LOAN_CATEGORIES = [
  "simple",
  "flat",
  "reducing_monthly",
  "reducing_daily",
  "interest_free",
];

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

    // ---- Loan & Borrowings module (all optional, so every older loan stays valid) ----
    // "simple" = a loan entered the old way (outstanding balance, EMI, payments).
    category: {
      type: String,
      enum: LOAN_CATEGORIES,
      default: "simple",
      index: true,
    },
    principalPaise: { ...paise(0), default: 0 }, // the original amount borrowed
    annualRateBp: {
      type: Number,
      min: 0,
      max: 10000,
      validate: Number.isInteger,
      default: 0,
    }, // 12% = 1200
    dayCount: {
      type: String,
      enum: ["ACT/365", "ACT/360", "ACT/ACT"],
      default: "ACT/365",
    },
    frequency: {
      type: String,
      enum: ["monthly", "fortnightly", "weekly"],
      default: "monthly",
    },
    installments: {
      type: Number,
      min: 0,
      max: 1200,
      validate: Number.isInteger,
      default: 0,
    },
    loanTakenDate: { type: String, default: "" },
    startDate: { type: String, default: "" },
    interestStartDate: { type: String, default: "" },
    firstDueDate: { type: String, default: "" },
    expectedClosureDate: { type: String, default: "" },
    // how a payment is split (principal / interest) is the lender's rule, so it is set per loan
    allocationMethod: {
      type: String,
      enum: ["schedule", "principal_first", "interest_first", "manual"],
      default: "schedule",
    },
    graceDays: {
      type: Number,
      min: 0,
      max: 365,
      validate: Number.isInteger,
      default: 0,
    },
    lateFeeFlatPaise: { ...paise(0), default: 0 },
    accountNumber: { type: String, default: "", trim: true, maxlength: 50 },
    purpose: { type: String, default: "", trim: true, maxlength: 200 },
    // where the borrowed money went: "none" = it was never added to the shop's cash or bank
    receivedMethod: {
      type: String,
      enum: ["cash", "upi", "bank", "none"],
      default: "none",
    },
    scheduleVersion: { type: Number, default: 1 },
    scheduleIndicative: { type: Boolean, default: false }, // daily loans: the schedule is an estimate
    createdBy: { type: String, default: "" },
    // a closed loan the owner "deleted": hidden from the list, but its payments stay in the books
    archivedAt: { type: Date, default: null },
    // sent by the screen once per form: a double click or a retry cannot create the loan twice
    requestId: { type: String, unique: true, sparse: true },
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
    // "cancelled" = the old way (simple loans); "reversed" = a payment taken back by the loan module.
    // Neither is ever deleted.
    status: {
      type: String,
      enum: ["active", "cancelled", "reversed"],
      default: "active",
      index: true,
    },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: "" },

    // ---- Loan & Borrowings module (all optional, so every older payment stays valid) ----
    kind: {
      type: String,
      enum: ["emi", "interest_only", "extra_principal", "repayment", "closure"],
    },
    lateFeePaise: { ...paise(0), default: 0 },
    chargesPaise: { ...paise(0), default: 0 }, // prepayment charge or other fees
    reference: { type: String, default: "", trim: true, maxlength: 60 }, // UPI / cheque / bank reference
    allocationMethod: { type: String, default: "" },
    scheduleVersion: { type: Number, default: 0 }, // the schedule version the payment was applied to
    createdVersion: { type: Number, default: 0 }, // set when the payment itself made a new schedule version
    emiBeforePaise: { ...paise(0), default: 0 },
    rowAlloc: {
      type: [
        {
          _id: false,
          no: Number,
          principalPaise: Number,
          interestPaise: Number,
        },
      ],
      default: [],
    },
    balanceAfterPaise: { type: Number, default: 0 }, // principal still owed after this payment
    closedLoan: { type: Boolean, default: false },
    receiptNo: { type: String, default: "" },
    createdBy: { type: String, default: "" },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: String, default: "" },
    // sent by the screen once per form: a double click or a retry cannot record the payment twice
    requestId: { type: String, unique: true, sparse: true },
  },
  { timestamps: true },
);
export const LoanPayment =
  mongoose.models.LoanPayment ?? mongoose.model("LoanPayment", paymentSchema);

// Only loans made with the newer module carry the extra fields, so the older loans'
// answers look exactly as before.
const publicLoanExtra = (l) =>
  !l.category || l.category === "simple"
    ? { category: "simple" }
    : {
        category: l.category,
        principalPaise: l.principalPaise,
        annualRateBp: l.annualRateBp,
        dayCount: l.dayCount,
        frequency: l.frequency,
        installments: l.installments,
        loanTakenDate: l.loanTakenDate,
        startDate: l.startDate,
        interestStartDate: l.interestStartDate,
        firstDueDate: l.firstDueDate,
        expectedClosureDate: l.expectedClosureDate,
        allocationMethod: l.allocationMethod,
        graceDays: l.graceDays,
        lateFeeFlatPaise: l.lateFeeFlatPaise,
        accountNumber: l.accountNumber,
        purpose: l.purpose,
        receivedMethod: l.receivedMethod,
        scheduleVersion: l.scheduleVersion,
        scheduleIndicative: l.scheduleIndicative,
      };

export const publicLoan = (l, paidPrincipalPaise = 0) => ({
  ...publicLoanExtra(l),
  id: l._id,
  name: l.name,
  lender: l.lender ?? "",
  emiPaise: l.emiPaise ?? 0,
  emiDay: l.emiDay,
  note: l.note ?? "",
  status: l.status,
  archived: Boolean(l.archivedAt),
  startOutstandingPaise: l.outstandingPaise,
  outstandingPaise: l.outstandingPaise - paidPrincipalPaise,
});

export const publicLoanPayment = (p) => ({
  id: p._id,
  loanId: p.loanId,
  date: p.date,
  principalPaise: p.principalPaise,
  interestPaise: p.interestPaise ?? 0,
  totalPaise:
    p.principalPaise +
    (p.interestPaise ?? 0) +
    (p.lateFeePaise ?? 0) +
    (p.chargesPaise ?? 0),
  lateFeePaise: p.lateFeePaise ?? 0,
  chargesPaise: p.chargesPaise ?? 0,
  kind: p.kind ?? "payment",
  reference: p.reference ?? "",
  receiptNo: p.receiptNo ?? "",
  balanceAfterPaise: p.balanceAfterPaise ?? 0,
  method: p.method,
  note: p.note ?? "",
  status: p.status,
  cancelReason: p.cancelReason ?? "",
});
