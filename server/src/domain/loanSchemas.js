import { z } from "zod";
import { DAY_COUNTS, FREQUENCIES } from "../loans/loanCalc.js";

const realDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((t) => {
    const d = new Date(`${t}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
  }, "Not a real date");
const paise = z.number().int().min(0).max(100_000_000_000);
const text = (n) => z.string().trim().max(n);

// Creating a loan with the newer module (anything except the old "simple" way).
export const loanCreateV2Schema = z
  .object({
    category: z.enum([
      "flat",
      "reducing_monthly",
      "reducing_daily",
      "interest_free",
    ]),
    name: z.string().trim().min(1, "Enter a loan name").max(100),
    lender: text(100).optional(),
    accountNumber: text(50).optional(),
    purpose: text(200).optional(),
    note: text(200).optional(),
    principalPaise: paise.refine((n) => n > 0, "Enter the loan amount"),
    // the rate is typed as a percent with at most 2 decimals, e.g. 10.25
    annualRatePercent: z.number().min(0).max(100).optional(),
    dayCount: z.enum(DAY_COUNTS).optional(),
    frequency: z.enum(Object.keys(FREQUENCIES)).optional(),
    installments: z.number().int().min(1).max(1200).optional(),
    emiPaise: paise.optional(), // only when the lender's EMI differs from the calculated one
    loanTakenDate: realDate,
    startDate: realDate.optional(),
    interestStartDate: realDate.optional(),
    firstDueDate: realDate.optional(),
    expectedClosureDate: realDate.optional(),
    allocationMethod: z
      .enum(["schedule", "principal_first", "interest_first", "manual"])
      .optional(),
    graceDays: z.number().int().min(0).max(365).optional(),
    lateFeeFlatPaise: paise.optional(),
    // money received into the shop: cash, upi or bank. "none" = not added to the shop's money.
    receivedMethod: z.enum(["cash", "upi", "bank", "none"]).default("none"),
    requestId: z.string().trim().min(8).max(64).optional(),
  })
  .strict();

export const scheduleQuerySchema = z.object({
  status: z
    .enum([
      "pending",
      "paid",
      "partially_paid",
      "overdue",
      "deferred",
      "cancelled",
    ])
    .optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Use YYYY-MM")
    .optional(),
  year: z
    .string()
    .regex(/^\d{4}$/, "Use YYYY")
    .optional(),
  version: z.coerce.number().int().min(1).optional(),
});

// ---------------------------------------------------------------- Loan payments
export const LOAN_PAY_KINDS = [
  "emi",
  "interest_only",
  "extra_principal",
  "repayment",
  "closure",
];
const ALLOCATION = ["schedule", "principal_first", "interest_first", "manual"];

// Paying a loan. amountPaise is everything handed over (the late fee included). For an
// early closure it can be left out: the server works the amount out.
export const loanPaymentSchema = z
  .object({
    kind: z.enum(LOAN_PAY_KINDS).default("emi"),
    amountPaise: paise.optional(),
    lateFeePaise: paise.default(0),
    method: z.enum(["cash", "upi", "bank"]),
    date: realDate, // the value date: the day the money really moved
    reference: text(60).optional(),
    note: text(200).optional(),
    allocationMethod: z.enum(ALLOCATION).optional(), // leave out to use the loan's own rule
    manual: z
      .object({ principalPaise: paise, interestPaise: paise })
      .strict()
      .optional(),
    rescheduleOption: z.enum(["reduce_emi", "reduce_tenure"]).optional(),
    prepaymentChargeBp: z.number().int().min(0).max(2000).optional(), // for early closure only
    requestId: z.string().trim().min(8).max(64).optional(),
  })
  .strict()
  .refine((o) => o.kind === "closure" || (o.amountPaise ?? 0) > 0, {
    message: "Enter the amount",
    path: ["amountPaise"],
  });

const qnum = z.string().regex(/^\d+$/, "Use whole paise").transform(Number);
// The same fields as a query string, for "what would happen if I paid this?"
export const loanPreviewQuerySchema = z.object({
  kind: z.enum(LOAN_PAY_KINDS).default("emi"),
  amountPaise: qnum.optional(),
  lateFeePaise: qnum.optional(),
  date: realDate,
  allocationMethod: z.enum(ALLOCATION).optional(),
  manualPrincipalPaise: qnum.optional(),
  manualInterestPaise: qnum.optional(),
  rescheduleOption: z.enum(["reduce_emi", "reduce_tenure"]).optional(),
  prepaymentChargeBp: qnum.optional(),
});

export const reverseSchema = z
  .object({ reason: z.string().trim().min(3, "Give a reason").max(200) })
  .strict();

export const loanLedgerQuerySchema = z
  .object({
    from: realDate,
    to: realDate,
    loanId: z.string().trim().max(64).optional(),
  })
  .refine((r) => r.from <= r.to, "The start day is after the end day");