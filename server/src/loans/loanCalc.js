// Loan calculations. Pure functions: no database, no clock, no random. Money = whole paise,
// rates = basis points of a percent (12% = 1200), dates = "YYYY-MM-DD" text.
// The lender's agreement decides the method, the day count and the payment order, so none of
// those are assumed: every one is a parameter.
import { addDays, addMonths, compareDates, daysBetween, daysInYear, parseDate } from "./dates.js";
import { mulDivRound, sum } from "./money.js";

export const FREQUENCIES = {
  monthly: { perYear: 12 },
  fortnightly: { perYear: 26, days: 14 },
  weekly: { perYear: 52, days: 7 },
};
export const DAY_COUNTS = ["ACT/365", "ACT/360", "ACT/ACT"];

const freqOf = (frequency) => {
  const f = FREQUENCIES[frequency];
  if (!f) throw new Error(`Unknown repayment frequency: ${frequency}`);
  return f;
};

export function dueDate(firstDueDate, index, frequency = "monthly") {
  const f = freqOf(frequency);
  return f.days ? addDays(firstDueDate, index * f.days) : addMonths(firstDueDate, index);
}

const need = (cond, message) => {
  if (!cond) throw new Error(message);
};
const wholePaise = (n) => Number.isInteger(n) && n >= 0;

// Splits `total` into n whole-paise parts that add up exactly (the odd paise are spread out).
const spread = (total, n, i) => Math.floor(((i + 1) * total) / n) - Math.floor((i * total) / n);

const newRow = (no, due, opening, principal, interest) => ({
  no,
  dueDate: due,
  openingPaise: opening,
  principalPaise: principal,
  interestPaise: interest,
  emiPaise: principal + interest,
  closingPaise: opening - principal,
  principalPaidPaise: 0,
  interestPaidPaise: 0,
  status: "pending",
});

// ---------------------------------------------------------------- Flat rate
// Interest = principal x annual rate x years, on the ORIGINAL principal.
export function flatSchedule({ principalPaise, annualRateBp, installments, firstDueDate, frequency = "monthly" }) {
  need(wholePaise(principalPaise) && principalPaise > 0, "Principal must be more than zero");
  need(wholePaise(annualRateBp), "Interest rate is not valid");
  need(Number.isInteger(installments) && installments > 0, "Number of installments must be at least 1");
  const { perYear } = freqOf(frequency);
  const totalInterestPaise = mulDivRound(principalPaise, annualRateBp * installments, perYear * 10000);
  const rows = [];
  let open = principalPaise;
  for (let i = 0; i < installments; i++) {
    const principal = spread(principalPaise, installments, i);
    const interest = spread(totalInterestPaise, installments, i);
    rows.push(newRow(i + 1, dueDate(firstDueDate, i, frequency), open, principal, interest));
    open -= principal;
  }
  return summarise(rows, principalPaise);
}

// ---------------------------------------------------------------- Reducing balance
// EMI = P r (1+r)^n / ((1+r)^n - 1), r = rate per period. The EMI is rounded to a whole paise
// once; every row after that uses exact whole-number maths and the last row clears the loan.
export function computeEmi({ principalPaise, annualRateBp, installments, frequency = "monthly" }) {
  const { perYear } = freqOf(frequency);
  if (annualRateBp === 0) return Math.ceil(principalPaise / installments);
  const r = annualRateBp / 10000 / perYear;
  const f = Math.pow(1 + r, installments);
  return Math.round((principalPaise * r * f) / (f - 1));
}

export function reducingSchedule({
  principalPaise,
  annualRateBp,
  installments,
  firstDueDate,
  frequency = "monthly",
  emiPaise,
}) {
  need(wholePaise(principalPaise) && principalPaise > 0, "Principal must be more than zero");
  need(wholePaise(annualRateBp), "Interest rate is not valid");
  need(Number.isInteger(installments) && installments > 0, "Number of installments must be at least 1");
  const { perYear } = freqOf(frequency);
  const emi = emiPaise ?? computeEmi({ principalPaise, annualRateBp, installments, frequency });
  need(wholePaise(emi) && emi > 0, "EMI is not valid");
  const rows = [];
  let open = principalPaise;
  for (let i = 1; i <= installments && open > 0; i++) {
    const interest = mulDivRound(open, annualRateBp, perYear * 10000);
    let principal = i === installments ? open : emi - interest;
    need(principal > 0, "The EMI is too small to cover the interest");
    if (principal > open) principal = open; // a bigger EMI finishes the loan early
    rows.push(newRow(i, dueDate(firstDueDate, i - 1, frequency), open, principal, interest));
    open -= principal;
  }
  return { ...summarise(rows, principalPaise), emiPaise: emi };
}

function summarise(rows, principalPaise) {
  const totalInterestPaise = sum(rows.map((r) => r.interestPaise));
  return {
    rows,
    principalPaise,
    totalInterestPaise,
    totalPayablePaise: principalPaise + totalInterestPaise,
    emiPaise: rows.length ? rows[0].emiPaise : 0,
  };
}

// ---------------------------------------------------------------- Daily reducing balance
// Interest for `from` (counted) up to `to` (not counted) on a fixed principal.
// ACT/365 and ACT/360 use a fixed year; ACT/ACT uses 365 or 366 for each calendar year it touches.
export function interestForPeriod({ principalPaise, annualRateBp, from, to, basis = "ACT/365" }) {
  need(DAY_COUNTS.includes(basis), `Unknown day count: ${basis}`);
  const days = daysBetween(from, to);
  need(days >= 0, "The end date is before the start date");
  if (days === 0 || principalPaise === 0 || annualRateBp === 0) return 0;
  if (basis === "ACT/365") return mulDivRound(principalPaise, annualRateBp * days, 365 * 10000);
  if (basis === "ACT/360") return mulDivRound(principalPaise, annualRateBp * days, 360 * 10000);
  // ACT/ACT: d366 / 366 + d365 / 365 over a common denominator of 365 x 366
  let numerator = 0;
  let cursor = from;
  while (compareDates(cursor, to) < 0) {
    const { y } = parseDate(cursor);
    const yearEnd = `${String(y + 1).padStart(4, "0")}-01-01`;
    const stop = compareDates(yearEnd, to) < 0 ? yearEnd : to;
    numerator += daysBetween(cursor, stop) * (daysInYear(y) === 366 ? 365 : 366);
    cursor = stop;
  }
  return mulDivRound(principalPaise, annualRateBp * numerator, 365 * 366 * 10000);
}

// Walks through the principal payments and adds up the interest on what was really outstanding
// on each day. A payment on date D reduces the principal FROM date D.
export function dailyLedger({ principalPaise, annualRateBp, basis = "ACT/365", startDate, asOf, payments = [] }) {
  need(compareDates(asOf, startDate) >= 0, "The as-of date is before the interest start date");
  const ordered = [...payments]
    .filter((p) => p.principalPaise > 0 && compareDates(p.date, asOf) <= 0)
    .sort((a, b) => compareDates(a.date, b.date));
  let open = principalPaise;
  let cursor = startDate;
  let accrued = 0;
  const segments = [];
  const close = (to) => {
    const interest = interestForPeriod({ principalPaise: open, annualRateBp, from: cursor, to, basis });
    if (daysBetween(cursor, to) > 0) segments.push({ from: cursor, to, principalPaise: open, interestPaise: interest });
    accrued += interest;
    cursor = to;
  };
  for (const p of ordered) {
    need(compareDates(p.date, startDate) >= 0, "A payment is dated before the interest start date");
    close(p.date);
    open -= Math.min(p.principalPaise, open);
  }
  close(asOf);
  return { segments, accruedInterestPaise: accrued, outstandingPrincipalPaise: open };
}

// What it costs to close the loan on `valueDate`.
export function foreclosureQuote({
  principalPaise,
  annualRateBp,
  basis,
  startDate,
  valueDate,
  payments = [],
  interestPaidPaise = 0,
  prepaymentChargeBp = 0,
  otherChargesPaise = 0,
}) {
  const ledger = dailyLedger({ principalPaise, annualRateBp, basis, startDate, asOf: valueDate, payments });
  const interestDuePaise = Math.max(0, ledger.accruedInterestPaise - interestPaidPaise);
  const prepaymentChargePaise = mulDivRound(ledger.outstandingPrincipalPaise, prepaymentChargeBp, 10000);
  return {
    outstandingPrincipalPaise: ledger.outstandingPrincipalPaise,
    interestDuePaise,
    prepaymentChargePaise,
    otherChargesPaise,
    totalPaise: ledger.outstandingPrincipalPaise + interestDuePaise + prepaymentChargePaise + otherChargesPaise,
  };
}

// ---------------------------------------------------------------- Interest-free borrowing
export function borrowingBalance({ borrowedPaise, repayments = [] }) {
  const repaidPaise = sum(repayments.map((r) => r.principalPaise));
  return {
    borrowedPaise,
    repaidPaise,
    outstandingPaise: Math.max(0, borrowedPaise - repaidPaise),
    overpaidPaise: Math.max(0, repaidPaise - borrowedPaise),
  };
}

// ---------------------------------------------------------------- Payments against a schedule
export const rowDuePaise = (r) => r.principalPaise + r.interestPaise;
export const rowPaidPaise = (r) => r.principalPaidPaise + r.interestPaidPaise;
export const rowRemainingPaise = (r) =>
  r.status === "cancelled" ? 0 : Math.max(0, rowDuePaise(r) - rowPaidPaise(r));

export function rowStatus(row, today) {
  if (row.status === "deferred" || row.status === "cancelled") return row.status;
  const remaining = rowRemainingPaise(row);
  if (remaining === 0) return "paid";
  if (rowPaidPaise(row) > 0) return "partially_paid";
  return compareDates(row.dueDate, today) < 0 ? "overdue" : "pending";
}

export const isOverdue = (row, today) =>
  !["deferred", "cancelled"].includes(row.status) && rowRemainingPaise(row) > 0 && compareDates(row.dueDate, today) < 0;

const open = (rows) => rows.filter((r) => r.status !== "cancelled" && r.status !== "deferred");

// Works out where a payment goes. Nothing is changed: it returns the split, and the caller
// saves it. method: schedule (earliest EMI first, interest then principal) | principal_first |
// interest_first | manual.
export function allocatePayment({ amountPaise, lateFeePaise = 0, method = "schedule", rows = [], manual }) {
  need(Number.isInteger(amountPaise) && amountPaise > 0, "Payment amount must be more than zero");
  need(wholePaise(lateFeePaise) && lateFeePaise <= amountPaise, "The late fee is more than the payment");
  const rest = amountPaise - lateFeePaise;
  const live = open(rows);
  const interestLeft = sum(live.map((r) => r.interestPaise - r.interestPaidPaise));
  const principalLeft = sum(live.map((r) => r.principalPaise - r.principalPaidPaise));
  let principal = 0;
  let interest = 0;

  if (method === "manual") {
    need(manual && wholePaise(manual.principalPaise) && wholePaise(manual.interestPaise), "Enter the principal and interest parts");
    need(manual.principalPaise + manual.interestPaise === rest, "Principal and interest must add up to the payment (after the late fee)");
    principal = manual.principalPaise;
    interest = manual.interestPaise;
  } else if (method === "interest_first") {
    interest = Math.min(rest, interestLeft);
    principal = rest - interest;
  } else if (method === "principal_first") {
    principal = Math.min(rest, principalLeft);
    interest = rest - principal;
  } else if (method === "schedule") {
    let pool = rest;
    for (const r of live) {
      if (pool === 0) break;
      const i = Math.min(pool, r.interestPaise - r.interestPaidPaise);
      pool -= i;
      interest += i;
      const p = Math.min(pool, r.principalPaise - r.principalPaidPaise);
      pool -= p;
      principal += p;
    }
    principal += pool; // anything left over is an extra principal payment
  } else {
    throw new Error(`Unknown payment method: ${method}`);
  }
  need(principal <= principalLeft || method === "schedule", "More principal than is owed");
  need(interest <= interestLeft || method === "schedule", "More interest than is owed");
  return { lateFeePaise, principalPaise: principal, interestPaise: interest };
}

// Puts a principal / interest split onto the schedule rows, earliest first, and returns the
// new rows (the old ones are not touched) plus any principal that goes beyond the schedule.
export function applyToRows(rows, { principalPaise, interestPaise }, today) {
  let p = principalPaise;
  let i = interestPaise;
  const next = rows.map((r) => {
    if (r.status === "cancelled" || r.status === "deferred") return { ...r };
    const takeI = Math.min(i, r.interestPaise - r.interestPaidPaise);
    i -= takeI;
    const takeP = Math.min(p, r.principalPaise - r.principalPaidPaise);
    p -= takeP;
    const row = { ...r, interestPaidPaise: r.interestPaidPaise + takeI, principalPaidPaise: r.principalPaidPaise + takeP };
    return { ...row, status: rowStatus({ ...row, status: "pending" }, today) };
  });
  return { rows: next, extraPrincipalPaise: p, extraInterestPaise: i };
}

// Undoes a payment (for a reversal): the same split is taken back, latest EMI first.
export function removeFromRows(rows, { principalPaise, interestPaise }, today) {
  let p = principalPaise;
  let i = interestPaise;
  const next = [...rows]
    .reverse()
    .map((r) => {
      if (r.status === "cancelled" || r.status === "deferred") return { ...r };
      const backI = Math.min(i, r.interestPaidPaise);
      i -= backI;
      const backP = Math.min(p, r.principalPaidPaise);
      p -= backP;
      const row = { ...r, interestPaidPaise: r.interestPaidPaise - backI, principalPaidPaise: r.principalPaidPaise - backP };
      return { ...row, status: rowStatus({ ...row, status: "pending" }, today) };
    })
    .reverse();
  return { rows: next, notFoundPrincipalPaise: p, notFoundInterestPaise: i };
}

// ---------------------------------------------------------------- Prepayment / revised schedule
// After an extra principal payment: keep the tenure and lower the EMI, or keep the EMI and
// finish sooner.
export function reschedule({
  outstandingPrincipalPaise,
  annualRateBp,
  remainingInstallments,
  firstDueDate,
  frequency = "monthly",
  option,
  currentEmiPaise,
}) {
  need(["reduce_emi", "reduce_tenure"].includes(option), "Choose reduce EMI or reduce tenure");
  if (option === "reduce_emi") {
    return reducingSchedule({ principalPaise: outstandingPrincipalPaise, annualRateBp, installments: remainingInstallments, firstDueDate, frequency });
  }
  return reducingSchedule({
    principalPaise: outstandingPrincipalPaise,
    annualRateBp,
    installments: remainingInstallments,
    firstDueDate,
    frequency,
    emiPaise: currentEmiPaise,
  });
}