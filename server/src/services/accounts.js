import { AccountConfig } from "../models/AccountConfig.js";
import { Asset } from "../models/Asset.js";
import { Expense } from "../models/Expense.js";
import { Loan, LoanPayment } from "../models/Loan.js";
import { OldDue } from "../models/OldDue.js";
import { oldDueTotals } from "./oldDues.js";
import { Purchase } from "../models/Purchase.js";
import { Sale } from "../models/Sale.js";
import { SupplierPayment } from "../models/SupplierPayment.js";
import { Variant } from "../models/Variant.js";
import { shopOffsetMinutes, tzString } from "./ownerDashboard.js";
import { totalPayable } from "./suppliers.js";

const MINUTE = 60000;

// "YYYY-MM-DD" -> the moment that shop day starts
export function dayStart(key, offsetMin = shopOffsetMinutes()) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - offsetMin * MINUTE);
}
export function nextDay(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}
export function prevDay(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// cash stays cash; UPI, card and bank all land in the bank account
const account = (method) => (method === "cash" ? "cash" : "bank");

// Every movement of money between two shop days (inclusive), as rows:
//   { date, source, account: "cash"|"bank", direction: "in"|"out", amountPaise }
export async function moneyMovements(from, to) {
  const tz = tzString(shopOffsetMinutes());
  const dayRange = { $gte: from, $lte: to };
  const rows = [];
  const add = (date, source, method, direction, amountPaise) => {
    if (amountPaise)
      rows.push({
        date,
        source,
        account: account(method),
        direction,
        amountPaise,
      });
  };

  // money customers paid. Cash given back as change is taken off the cash.
  const sales = await Sale.aggregate([
    { $match: { status: "completed", receivedPaise: { $gt: 0 } } },
    {
      $addFields: {
        day: {
          $dateToString: {
            format: "%Y-%m-%d",
            date: { $ifNull: ["$paymentRecordedAt", "$soldAt"] },
            timezone: tz,
          },
        },
      },
    },
    { $match: { day: dayRange } },
    { $unwind: "$payments" },
    {
      $group: {
        _id: { day: "$day", method: "$payments.method" },
        paid: { $sum: "$payments.amountPaise" },
      },
    },
  ]);
  for (const r of sales) add(r._id.day, "sales", r._id.method, "in", r.paid);

  const changes = await Sale.aggregate([
    { $match: { status: "completed", "payment.changePaise": { $gt: 0 } } },
    {
      $addFields: {
        day: {
          $dateToString: {
            format: "%Y-%m-%d",
            date: { $ifNull: ["$paymentRecordedAt", "$soldAt"] },
            timezone: tz,
          },
        },
      },
    },
    { $match: { day: dayRange } },
    { $group: { _id: "$day", given: { $sum: "$payment.changePaise" } } },
  ]);
  for (const r of changes) add(r._id, "sales", "cash", "out", r.given);

  const expenses = await Expense.aggregate([
    { $match: { status: "active", date: dayRange } },
    {
      $group: {
        _id: { d: "$date", m: "$method" },
        t: { $sum: "$amountPaise" },
      },
    },
  ]);
  for (const r of expenses) add(r._id.d, "expenses", r._id.m, "out", r.t);

  const purchases = await Purchase.aggregate([
    { $match: { status: "active", date: dayRange, paidPaise: { $gt: 0 } } },
    {
      $group: { _id: { d: "$date", m: "$method" }, t: { $sum: "$paidPaise" } },
    },
  ]);
  for (const r of purchases) add(r._id.d, "purchases", r._id.m, "out", r.t);

  const supplierPays = await SupplierPayment.aggregate([
    { $match: { status: "active", date: dayRange } },
    {
      $group: {
        _id: { d: "$date", m: "$method" },
        t: { $sum: "$amountPaise" },
      },
    },
  ]);
  for (const r of supplierPays) add(r._id.d, "suppliers", r._id.m, "out", r.t);

  // old udhari received from customers is money coming in
  const oldReceipts = await OldDue.aggregate([
    { $match: { status: "active" } },
    { $unwind: "$receipts" },
    { $match: { "receipts.status": "active", "receipts.date": dayRange } },
    {
      $group: {
        _id: { d: "$receipts.date", m: "$receipts.method" },
        t: { $sum: "$receipts.amountPaise" },
      },
    },
  ]);
  for (const r of oldReceipts) add(r._id.d, "old udhari", r._id.m, "in", r.t);

   const loanPays = await LoanPayment.aggregate([
     { $match: { status: "active", date: dayRange } },
     {
       $group: {
         _id: { d: "$date", m: "$method" },
         // principal and interest, and (newer loans) the late fee and any charges
         t: {
           $sum: {
             $add: [
               "$principalPaise",
               { $ifNull: ["$interestPaise", 0] },
               { $ifNull: ["$lateFeePaise", 0] },
               { $ifNull: ["$chargesPaise", 0] },
             ],
           },
         },
       },
     },
   ]);
   for (const r of loanPays) add(r._id.d, "loans", r._id.m, "out", r.t);

   // money borrowed and put into the shop's cash or bank. Only when the owner said where it went
   // (receivedMethod). The cash book never looks before its start date, so older loans are
   // already inside the opening balance.
   const borrowed = await Loan.aggregate([
     {
       $match: {
         receivedMethod: { $in: ["cash", "upi", "bank"] },
         loanTakenDate: dayRange,
       },
     },
     {
       $group: {
         _id: { d: "$loanTakenDate", m: "$receivedMethod" },
         t: { $sum: "$principalPaise" },
       },
     },
   ]);
   for (const r of borrowed) add(r._id.d, "loan received", r._id.m, "in", r.t);

  return rows;
}

const net = (rows, acct) =>
  rows
    .filter((r) => r.account === acct)
    .reduce(
      (s, r) => s + (r.direction === "in" ? r.amountPaise : -r.amountPaise),
      0,
    );

export async function getConfig() {
  return (
    (await AccountConfig.findById("accounts")) ?? {
      startDate: "",
      openingCashPaise: 0,
      openingBankPaise: 0,
    }
  );
}

// Cash and bank book for a period: opening, money in/out by source, closing, and per day.
export async function cashBook({ from, to }) {
  const cfg = await getConfig();
  if (!cfg.startDate) return { configured: false };
  const start = from > cfg.startDate ? from : cfg.startDate;

  const before =
    start > cfg.startDate
      ? await moneyMovements(cfg.startDate, prevDay(start))
      : [];
  const period = start <= to ? await moneyMovements(start, to) : [];

  const out = {
    configured: true,
    startDate: cfg.startDate,
    from: start,
    to,
    accounts: {},
  };
  for (const acct of ["cash", "bank"]) {
    const opening =
      (acct === "cash" ? cfg.openingCashPaise : cfg.openingBankPaise) +
      net(before, acct);
    const mine = period.filter((r) => r.account === acct);
    const bySource = {};
    for (const r of mine) {
      bySource[r.source] ??= { inPaise: 0, outPaise: 0 };
      bySource[r.source][r.direction === "in" ? "inPaise" : "outPaise"] +=
        r.amountPaise;
    }
    const days = new Map();
    for (const r of mine) {
      const d = days.get(r.date) ?? { date: r.date, inPaise: 0, outPaise: 0 };
      d[r.direction === "in" ? "inPaise" : "outPaise"] += r.amountPaise;
      days.set(r.date, d);
    }
    const inPaise = mine
      .filter((r) => r.direction === "in")
      .reduce((s, r) => s + r.amountPaise, 0);
    const outPaise = mine
      .filter((r) => r.direction === "out")
      .reduce((s, r) => s + r.amountPaise, 0);
    out.accounts[acct] = {
      openingPaise: opening,
      inPaise,
      outPaise,
      closingPaise: opening + inPaise - outPaise,
      bySource,
      days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    };
  }
  return out;
}

const billCost = {
  $sum: {
    $map: {
      input: "$items",
      as: "i",
      in: { $multiply: ["$$i.costPaise", "$$i.quantity"] },
    },
  },
};

// Profit and loss between two shop days. GST is not income: it is left out.
export async function profitLoss({ from, to }) {
  const lo = dayStart(from);
  const hi = dayStart(nextDay(to));
  const [sales] = await Sale.aggregate([
    { $match: { status: "completed", soldAt: { $gte: lo, $lt: hi } } },
    {
      $project: {
        totalPaise: 1,
        taxPaise: 1,
        netPaise: { $sum: "$items.taxableValuePaise" },
        costPaise: billCost,
        discountPaise: { $ifNull: ["$discountPaise", 0] },
      },
    },
    {
      $group: {
        _id: null,
        bills: { $sum: 1 },
        totalPaise: { $sum: "$totalPaise" },
        taxPaise: { $sum: "$taxPaise" },
        netPaise: { $sum: "$netPaise" },
        costPaise: { $sum: "$costPaise" },
        discountPaise: { $sum: "$discountPaise" },
      },
    },
  ]);
  const s = sales ?? {};
    const [exp, interest, bought] = await Promise.all([
      Expense.aggregate([
        { $match: { status: "active", date: { $gte: from, $lte: to } } },
        { $group: { _id: "$category", totalPaise: { $sum: "$amountPaise" } } },
        { $sort: { totalPaise: -1 } },
      ]),
      LoanPayment.aggregate([
        { $match: { status: "active", date: { $gte: from, $lte: to } } },
        {
          $group: {
            _id: null,
            t: { $sum: { $ifNull: ["$interestPaise", 0] } },
            fees: {
              $sum: {
                $add: [
                  { $ifNull: ["$lateFeePaise", 0] },
                  { $ifNull: ["$chargesPaise", 0] },
                ],
              },
            },
          },
        },
      ]),
      Purchase.aggregate([
        { $match: { status: "active", date: { $gte: from, $lte: to } } },
        { $group: { _id: null, t: { $sum: "$totalPaise" } } },
      ]),
    ]);
  const expensePaise = exp.reduce((x, r) => x + r.totalPaise, 0);
  const loanInterestPaise = interest[0]?.t ?? 0;
  const loanFeesPaise = interest[0]?.fees ?? 0; // late fees and prepayment charges
  const netPaise = s.netPaise ?? 0;
  const costPaise = s.costPaise ?? 0;
  const grossProfitPaise = netPaise - costPaise;
  return {
    from,
    to,
    bills: s.bills ?? 0,
    billedPaise: s.totalPaise ?? 0, // what customers paid, GST included
    gstPaise: s.taxPaise ?? 0,
    salesPaise: netPaise, // sales without GST
    costPaise,
    grossProfitPaise,
    expensePaise,
    expenseByCategory: exp.map((r) => ({
      category: r._id,
      totalPaise: r.totalPaise,
    })),
    loanInterestPaise,
    loanInterestPaise,
    loanFeesPaise,
    netProfitPaise:
      grossProfitPaise - expensePaise - loanInterestPaise - loanFeesPaise,
    purchasesPaise: bought[0]?.t ?? 0, // stock bought in the period (information only)
  };
}

// GST collected on sales, by rate.
export async function gstSummary({ from, to }) {
  const lo = dayStart(from);
  const hi = dayStart(nextDay(to));
  const rows = await Sale.aggregate([
    { $match: { status: "completed", soldAt: { $gte: lo, $lt: hi } } },
    { $unwind: "$items" },
    {
      $group: {
        _id: "$items.taxRatePercent",
        taxablePaise: { $sum: "$items.taxableValuePaise" },
        taxPaise: { $sum: "$items.taxPaise" },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  const byRate = rows.map((r) => ({
    ratePercent: r._id,
    taxablePaise: r.taxablePaise,
    taxPaise: r.taxPaise,
  }));
  return {
    from,
    to,
    byRate,
    taxablePaise: byRate.reduce((s, r) => s + r.taxablePaise, 0),
    taxPaise: byRate.reduce((s, r) => s + r.taxPaise, 0),
  };
}

export async function loanBalances() {
  const [loans, paid] = await Promise.all([
    Loan.find({}),
    LoanPayment.aggregate([
      { $match: { status: "active" } },
      { $group: { _id: "$loanId", p: { $sum: "$principalPaise" } } },
    ]),
  ]);
  const paidBy = new Map(paid.map((r) => [r._id, r.p]));
  return loans.map((l) => ({
    loan: l,
    paidPrincipalPaise: paidBy.get(l._id) ?? 0,
  }));
}

// What the shop has and what it owes, today.
export async function balanceSheet() {
  const [stockRows, [dues], payable, loans, book, fixed] = await Promise.all([
    Variant.aggregate([
      { $match: { status: "active", currentStock: { $gt: 0 } } },
      {
        $group: {
          _id: "$unit",
          value: { $sum: { $multiply: ["$currentStock", "$costPaise"] } },
        },
      },
    ]),
    Sale.aggregate([
      {
        $match: {
          status: "completed",
          $or: [{ paymentStatus: "pending" }, { keepDue: true }],
        },
      },
      {
        $project: {
          due: {
            $subtract: ["$totalPaise", { $ifNull: ["$receivedPaise", 0] }],
          },
        },
      },
      { $match: { due: { $gt: 0 } } },
      { $group: { _id: null, t: { $sum: "$due" } } },
    ]),
    totalPayable(),
    loanBalances(),
    (async () => {
      const cfg = await getConfig();
      if (!cfg.startDate) return null;
      const far = new Date(Date.now() + 2 * 86400000)
        .toISOString()
        .slice(0, 10);
      return cashBook({ from: cfg.startDate, to: far });
    })(),
    Asset.aggregate([
      { $match: { status: "active" } },
      { $group: { _id: null, t: { $sum: "$valuePaise" } } },
    ]),
  ]);
  const fixedPaise = fixed[0]?.t ?? 0;

  let stockPaise = 0;
  for (const r of stockRows) {
    stockPaise += r._id === "meter" ? Math.round(r.value / 100) : r.value;
  }
  const loanPaise = loans
    .filter((x) => x.loan.status === "active")
    .reduce(
      (s, x) => s + Math.max(0, x.loan.outstandingPaise - x.paidPrincipalPaise),
      0,
    );
  const cashPaise = book?.accounts?.cash.closingPaise ?? null;
  const bankPaise = book?.accounts?.bank.closingPaise ?? null;
  const duesPaise = (dues?.t ?? 0) + (await oldDueTotals()).totalPaise;

  const assetsPaise =
    (cashPaise ?? 0) + (bankPaise ?? 0) + stockPaise + duesPaise + fixedPaise;
  const liabilitiesPaise = payable + loanPaise;
  return {
    booksConfigured: book !== null,
    assets: {
      cashPaise,
      bankPaise,
      stockAtCostPaise: stockPaise,
      customerDuesPaise: duesPaise,
      otherAssetsPaise: fixedPaise,
      totalPaise: assetsPaise,
    },
    liabilities: {
      supplierPayablePaise: payable,
      loansPaise: loanPaise,
      totalPaise: liabilitiesPaise,
    },
    netWorthPaise: assetsPaise - liabilitiesPaise,
  };
}
