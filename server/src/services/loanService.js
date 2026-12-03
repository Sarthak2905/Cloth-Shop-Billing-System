import { badRequest } from "../errors.js";
import { compareDates, parseDate } from "../loans/dates.js";
import { flatSchedule, reducingSchedule, rowRemainingPaise, rowStatus } from "../loans/loanCalc.js";
import { rateToBp, sum } from "../loans/money.js";
import { Loan } from "../models/Loan.js";
import { LoanSchedule } from "../models/LoanSchedule.js";

// Turns what the owner typed into the loan's fields and its repayment schedule.
// It only calculates; nothing is saved here. Every rule below is a business rule
// of the lender's agreement, so each one gives a clear message.
export function planLoan(data) {
  const fail = (message) => {
    throw badRequest(message, "LOAN_RULE");
  };
  const { category } = data;
  const startDate = data.startDate ?? data.loanTakenDate;
  const interestStartDate = data.interestStartDate ?? startDate;
  if (compareDates(startDate, data.loanTakenDate) < 0) fail("The start date cannot be before the day the loan was taken");

  let annualRateBp = 0;
  try {
    annualRateBp = rateToBp(data.annualRatePercent ?? 0);
  } catch (err) {
    fail(err.message);
  }

  const frequency = data.frequency ?? "monthly";
  const fields = {
    category,
    name: data.name,
    lender: data.lender ?? "",
    accountNumber: data.accountNumber ?? "",
    purpose: data.purpose ?? "",
    note: data.note ?? "",
    principalPaise: data.principalPaise,
    outstandingPaise: data.principalPaise,
    annualRateBp,
    dayCount: data.dayCount ?? "ACT/365",
    frequency,
    installments: data.installments ?? 0,
    loanTakenDate: data.loanTakenDate,
    startDate,
    interestStartDate,
    firstDueDate: data.firstDueDate ?? "",
    expectedClosureDate: data.expectedClosureDate ?? "",
    allocationMethod: data.allocationMethod ?? "schedule",
    graceDays: data.graceDays ?? 0,
    lateFeeFlatPaise: data.lateFeeFlatPaise ?? 0,
    receivedMethod: data.receivedMethod ?? "none",
    emiPaise: 0,
    emiDay: 5,
    scheduleIndicative: false,
  };

  if (category === "interest_free") {
    if (annualRateBp !== 0) fail("An interest-free borrowing must have 0% interest");
    if (data.installments || data.emiPaise || data.firstDueDate) fail("An interest-free borrowing has no EMI: repay it whenever you can");
    fields.frequency = "monthly";
    fields.installments = 0;
    return { fields, schedule: null };
  }

  if (!data.installments) fail(category === "reducing_daily" ? "Enter the number of installments, or leave the schedule out" : "Enter the number of installments");
  const wantsSchedule = Boolean(data.installments && data.firstDueDate);
  if (category !== "reducing_daily" && !data.firstDueDate) fail("Enter the first EMI due date");
  if (data.firstDueDate && compareDates(data.firstDueDate, startDate) < 0) fail("The first EMI cannot be before the loan start date");
  if (category === "reducing_monthly" && frequency !== "monthly") fail("A monthly reducing loan is repaid monthly");
  if (category === "flat" && data.emiPaise) fail("A flat-rate EMI is calculated: use a manual adjustment later if the lender changed it");
  if (category === "reducing_daily" && annualRateBp === 0) fail("A daily reducing loan needs an interest rate");

  if (!wantsSchedule) return { fields, schedule: null };

  const common = {
    principalPaise: data.principalPaise,
    annualRateBp,
    installments: data.installments,
    firstDueDate: data.firstDueDate,
    frequency: category === "reducing_daily" ? "monthly" : frequency,
  };
  let result;
  try {
    result = category === "flat" ? flatSchedule(common) : reducingSchedule({ ...common, emiPaise: data.emiPaise });
  } catch (err) {
    fail(err.message);
  }
  fields.emiPaise = result.emiPaise;
  fields.emiDay = Math.min(28, parseDate(data.firstDueDate).d);
  fields.scheduleIndicative = category === "reducing_daily";
  if (category === "reducing_daily") fields.frequency = "monthly";
  return { fields, schedule: result };
}

export function scheduleTotals(rows) {
  const due = sum(rows.map((r) => r.principalPaise + r.interestPaise));
  const paid = sum(rows.map((r) => r.principalPaidPaise + r.interestPaidPaise));
  return {
    installments: rows.length,
    totalPrincipalPaise: sum(rows.map((r) => r.principalPaise)),
    totalInterestPaise: sum(rows.map((r) => r.interestPaise)),
    totalPayablePaise: due,
    paidPaise: paid,
    remainingPaise: sum(rows.map(rowRemainingPaise)),
    paidInstallments: rows.filter((r) => rowRemainingPaise(r) === 0).length,
  };
}

// Overdue is worked out from today's date each time it is shown, never stored.
export const withLiveStatus = (rows, today) =>
  rows.map((r) => {
    const plain = typeof r.toObject === "function" ? r.toObject() : r; // a saved row -> a plain object
    return { ...plain, status: rowStatus(plain, today) };
  });

export const publicRow = (r) => ({
  no: r.no,
  dueDate: r.dueDate,
  openingPaise: r.openingPaise,
  principalPaise: r.principalPaise,
  interestPaise: r.interestPaise,
  emiPaise: r.emiPaise,
  closingPaise: r.closingPaise,
  principalPaidPaise: r.principalPaidPaise,
  interestPaidPaise: r.interestPaidPaise,
  remainingPaise: rowRemainingPaise(r),
  status: r.status,
});

export async function currentSchedule(loanId, version) {
  return version
    ? LoanSchedule.findOne({ loanId, version })
    : LoanSchedule.findOne({ loanId, current: true });
}

// Saves a new-style loan and its first schedule. A repeated request with the same requestId
// returns the loan that already exists instead of making a second one.
export async function createLoanV2(data, who) {
  if (data.requestId) {
    const existing = await Loan.findOne({ requestId: data.requestId });
    if (existing) return { loan: existing, schedule: await currentSchedule(existing._id), created: false };
  }
  const { fields, schedule } = planLoan(data);
  const loan = await Loan.create({ ...fields, createdBy: who ?? "", requestId: data.requestId });
  let saved = null;
  if (schedule) {
    try {
      saved = await LoanSchedule.create({ loanId: loan._id, version: 1, rows: schedule.rows });
    } catch (err) {
      await Loan.deleteOne({ _id: loan._id }); // never leave a loan with no schedule behind
      throw err;
    }
  }
  return { loan, schedule: saved, created: true };
}