import { Loan, LoanPayment } from "../models/Loan.js";
import { getConfig } from "./accounts.js";

// cash stays cash; UPI and bank both land in the bank account (same rule as the cash book)
const accountOf = (method) => (method === "cash" ? "cash" : "bank");

// The loan side of the books, as a plain list you can read: money borrowed, principal repaid,
// interest, late fees and charges. It is built from the loans and their payments each time.
// There is no second ledger, so it can never disagree with the cash book or the profit report.
//   expense = true  -> it is a cost of the business (interest, fees). Principal is not.
//   counted = false -> a reversed payment: shown for the record, left out of every total.
export async function loanEntries({ from, to, loanId }) {
  const cfg = await getConfig();
  const inRange = (d) => d >= from && d <= to;
  const loans = await Loan.find(loanId ? { _id: loanId } : {}).lean();
  const byId = new Map(loans.map((l) => [l._id, l]));
  const entries = [];
  const push = (e) => {
    const countedInBooks = e.counted && Boolean(cfg.startDate) && e.date >= cfg.startDate;
    entries.push({ ...e, inCashBook: countedInBooks });
  };

  for (const l of loans) {
    if (!["cash", "upi", "bank"].includes(l.receivedMethod) || !inRange(l.loanTakenDate)) continue;
    push({
      type: "loan_received", date: l.loanTakenDate, loanId: l._id, loanName: l.name, paymentId: "", receiptNo: "",
      account: accountOf(l.receivedMethod), direction: "in", amountPaise: l.principalPaise, expense: false, counted: true,
    });
  }

  const pays = await LoanPayment.find({
    loanId: { $in: loans.map((l) => l._id) },
    date: { $gte: from, $lte: to },
  })
    .sort({ date: 1, createdAt: 1 })
    .lean();
  for (const p of pays) {
    const l = byId.get(p.loanId);
    const base = {
      date: p.date, loanId: p.loanId, loanName: l?.name ?? "", paymentId: p._id, receiptNo: p.receiptNo ?? "",
      account: accountOf(p.method), direction: "out", counted: p.status === "active", status: p.status,
    };
    const parts = [
      ["principal_repaid", p.principalPaise, false],
      ["interest_paid", p.interestPaise ?? 0, true],
      ["late_fee", p.lateFeePaise ?? 0, true],
      ["loan_charges", p.chargesPaise ?? 0, true],
    ];
    for (const [type, amountPaise, expense] of parts) {
      if (amountPaise > 0) push({ ...base, type, amountPaise, expense });
    }
  }

  entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const sumOf = (type) => entries.filter((e) => e.counted && e.type === type).reduce((s, e) => s + e.amountPaise, 0);
  const totals = {
    receivedPaise: sumOf("loan_received"),
    principalRepaidPaise: sumOf("principal_repaid"),
    interestPaise: sumOf("interest_paid"),
    lateFeesPaise: sumOf("late_fee"),
    chargesPaise: sumOf("loan_charges"),
  };
  totals.expensePaise = totals.interestPaise + totals.lateFeesPaise + totals.chargesPaise;
  totals.cashOutPaise = totals.principalRepaidPaise + totals.expensePaise;
  return { from, to, booksStartDate: cfg.startDate || "", entries, totals };
}