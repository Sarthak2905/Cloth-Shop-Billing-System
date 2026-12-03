import { AppError, badRequest, conflict, notFound } from "../errors.js";
import { runInTransaction } from "../db/transaction.js";
import { addDays, compareDates } from "../loans/dates.js";
import {
  allocatePayment,
  applyToRows,
  dailyLedger,
  foreclosureQuote,
  interestForPeriod,
  reschedule,
  rowRemainingPaise,
  rowStatus,
} from "../loans/loanCalc.js";
import { mulDivRound, sum } from "../loans/money.js";
import { nextSequence } from "../models/Counter.js";
import { Loan, LoanPayment } from "../models/Loan.js";
import { LoanSchedule } from "../models/LoanSchedule.js";

const rupees = (p) =>
  `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fail = (message, code = "PAYMENT_RULE") => {
  throw badRequest(message, code);
};
// The calculation code throws plain errors with clear messages: show them as a 400.
const guard = (fn) => {
  try {
    return fn();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw badRequest(err.message, "PAYMENT_RULE");
  }
};

const isOpen = (r) => r.status !== "cancelled" && r.status !== "deferred";

// ---------------------------------------------------------------- the plan (no database)
// Works out what a payment would do. Nothing is saved. `rows` = the current schedule rows
// (plain objects) or null, `pays` = this loan's active payments (plain objects).
export function planPayment({ loan, rows, pays, input, today, preview = false }) {
  const valueDate = input.date;
  if (compareDates(valueDate, loan.loanTakenDate) < 0) fail("The payment date is before the day the loan was taken");
  if (!preview && compareDates(valueDate, today) > 0) fail("The payment date cannot be in the future");

  const kind = input.kind ?? "emi";
  const category = loan.category;
  const lateFee = input.lateFeePaise ?? 0;
  const paidPrincipal = sum(pays.map((p) => p.principalPaise));
  const paidInterest = sum(pays.map((p) => p.interestPaise ?? 0));
  const outstanding = loan.principalPaise - paidPrincipal;
  if (outstanding <= 0 && kind !== "closure") fail("Nothing is owed on this loan");

  const plan = {
    kind,
    principalPaise: 0,
    interestPaise: 0,
    lateFeePaise: lateFee,
    chargesPaise: 0,
    outstandingBeforePaise: outstanding,
    allocationMethod: "",
    rows: null, // the schedule rows after the payment (same version)
    newVersion: null, // { rows, reason, emiPaise } when the payment makes a new schedule version
    rowAlloc: [],
    suggestedLateFeePaise: 0,
    closes: false,
  };
  const finish = () => {
    plan.totalPaise = plan.principalPaise + plan.interestPaise + plan.lateFeePaise + plan.chargesPaise;
    if (input.amountPaise && plan.totalPaise !== input.amountPaise) {
      throw conflict(
        "AMOUNT_CHANGED",
        `This payment comes to ${rupees(plan.totalPaise)}, not ${rupees(input.amountPaise)}`,
        { totalPaise: plan.totalPaise },
      );
    }
    plan.outstandingAfterPaise = outstanding - plan.principalPaise;
    return plan;
  };
  const amount = input.amountPaise ?? 0;
  if (kind !== "closure" && lateFee > amount) fail("The late fee is more than the payment");
  const rest = amount - lateFee;

  // ---------- interest-free borrowing: pay back whenever, no interest, no EMI
  if (category === "interest_free") {
    if (!["repayment", "closure"].includes(kind)) fail("An interest-free borrowing is repaid with a plain repayment");
    if (lateFee > 0) fail("An interest-free borrowing has no late fee");
    if (kind === "repayment") {
      if (rest > outstanding) fail(`Only ${rupees(outstanding)} is still owed`);
      plan.principalPaise = rest;
    } else {
      plan.principalPaise = outstanding;
    }
    plan.closes = outstanding - plan.principalPaise === 0;
    return finish();
  }
  if (kind === "repayment") fail("A plain repayment is only for an interest-free borrowing");

  // ---------- daily reducing balance: interest is counted day by day from the real payment dates
  if (category === "reducing_daily") {
    if (compareDates(valueDate, loan.interestStartDate) < 0) fail("The payment date is before the interest start date");
    const last = pays.map((p) => p.date).sort().pop();
    if (last && compareDates(valueDate, last) < 0) {
      fail(`A payment cannot be dated before the previous payment (${last}). Record it in date order`);
    }
    const ledgerArgs = {
      principalPaise: loan.principalPaise,
      annualRateBp: loan.annualRateBp,
      basis: loan.dayCount,
      startDate: loan.interestStartDate,
      asOf: valueDate,
      payments: pays.map((p) => ({ date: p.date, principalPaise: p.principalPaise })),
    };
    const ledger = guard(() => dailyLedger(ledgerArgs));
    const interestDue = Math.max(0, ledger.accruedInterestPaise - paidInterest);
    plan.interestDueBeforePaise = interestDue;
    if (kind === "closure") {
      const quote = guard(() =>
        foreclosureQuote({
          ...ledgerArgs,
          valueDate,
          interestPaidPaise: paidInterest,
          prepaymentChargeBp: input.prepaymentChargeBp ?? 0,
        }),
      );
      plan.principalPaise = quote.outstandingPrincipalPaise;
      plan.interestPaise = quote.interestDuePaise;
      plan.chargesPaise = quote.prepaymentChargePaise;
      plan.closes = true;
      return finish();
    }
    if (kind === "interest_only") {
      if (rest > interestDue) fail(`Only ${rupees(interestDue)} of interest is due till ${valueDate}`);
      plan.interestPaise = rest;
    } else if (kind === "extra_principal") {
      if (rest > outstanding) fail(`Only ${rupees(outstanding)} is still owed`);
      plan.principalPaise = rest;
    } else {
      const method = input.allocationMethod ?? (loan.allocationMethod === "schedule" ? "interest_first" : loan.allocationMethod);
      plan.allocationMethod = method;
      const row = { status: "pending", principalPaise: outstanding, principalPaidPaise: 0, interestPaise: interestDue, interestPaidPaise: 0 };
      const split = guard(() =>
        allocatePayment({ amountPaise: amount, lateFeePaise: lateFee, method: method === "schedule" ? "interest_first" : method, rows: [row], manual: input.manual }),
      );
      if (split.principalPaise > outstanding) fail(`Only ${rupees(outstanding)} of principal is still owed`);
      if (split.interestPaise > interestDue) fail(`Only ${rupees(interestDue)} of interest is due till ${valueDate}`);
      plan.principalPaise = split.principalPaise;
      plan.interestPaise = split.interestPaise;
    }
    plan.closes = outstanding - plan.principalPaise === 0 && interestDue - plan.interestPaise === 0;
    return finish();
  }

  // ---------- flat and monthly reducing loans: payments go against the EMI schedule
  if (!rows?.length) fail("This loan has no repayment schedule");
  const live = rows.filter(isOpen);
  const remainingAll = sum(live.map(rowRemainingPaise));
  const overdueRows = live.filter((r) => rowRemainingPaise(r) > 0 && compareDates(addDays(r.dueDate, loan.graceDays ?? 0), valueDate) < 0);
  plan.suggestedLateFeePaise = overdueRows.length * (loan.lateFeeFlatPaise ?? 0);
  const applyRows = (split) => {
    const applied = applyToRows(rows, split, today);
    if (applied.extraPrincipalPaise > 0 || applied.extraInterestPaise > 0) fail("The payment is more than what is left on the schedule");
    plan.rows = applied.rows;
    plan.rowAlloc = [];
    applied.rows.forEach((r, i) => {
      const dp = r.principalPaidPaise - rows[i].principalPaidPaise;
      const di = r.interestPaidPaise - rows[i].interestPaidPaise;
      if (dp > 0 || di > 0) plan.rowAlloc.push({ no: r.no, principalPaise: dp, interestPaise: di });
    });
  };

  if (kind === "closure") {
    const dueRows = live.filter((r) => compareDates(r.dueDate, valueDate) <= 0);
    const futureRows = live.filter((r) => compareDates(r.dueDate, valueDate) > 0);
    const principalAll = sum(live.map((r) => r.principalPaise - r.principalPaidPaise));
    let interest = sum(dueRows.map((r) => r.interestPaise - r.interestPaidPaise));
    const dueInterestOnly = interest;
    if (category === "reducing_monthly") {
      // interest from the last EMI date up to the closing day, on what is still owed then
      const before = rows.filter((r) => compareDates(r.dueDate, valueDate) <= 0);
      const from = before.length ? before[before.length - 1].dueDate : loan.interestStartDate;
      const principalAfterDue = sum(futureRows.map((r) => r.principalPaise - r.principalPaidPaise));
      interest += guard(() =>
        interestForPeriod({ principalPaise: principalAfterDue, annualRateBp: loan.annualRateBp, from, to: valueDate, basis: loan.dayCount }),
      );
    }
    plan.principalPaise = principalAll;
    plan.interestPaise = interest;
    plan.chargesPaise = mulDivRound(principalAll, input.prepaymentChargeBp ?? 0, 10000);
    // the rows take what they can hold; the unpaid future EMIs are cancelled in a NEW version
    const applied = applyToRows(rows, { principalPaise: principalAll, interestPaise: dueInterestOnly }, today);
    const closedRows = applied.rows.map((r) => (isOpen(r) && rowRemainingPaise(r) > 0 ? { ...r, status: "cancelled" } : r));
    plan.newVersion = { rows: closedRows, reason: `Closed early on ${valueDate}`, emiPaise: null };
    plan.rowAlloc = [];
    applied.rows.forEach((r, i) => {
      const dp = r.principalPaidPaise - rows[i].principalPaidPaise;
      const di = r.interestPaidPaise - rows[i].interestPaidPaise;
      if (dp > 0 || di > 0) plan.rowAlloc.push({ no: r.no, principalPaise: dp, interestPaise: di });
    });
    plan.closes = true;
    return finish();
  }

  if (kind === "interest_only") {
    const interestLeft = sum(live.map((r) => r.interestPaise - r.interestPaidPaise));
    if (rest > interestLeft) fail(`Only ${rupees(interestLeft)} of interest is left on the schedule`);
    plan.interestPaise = rest;
    applyRows({ principalPaise: 0, interestPaise: rest });
  } else if (kind === "extra_principal") {
    const principalLeft = sum(live.map((r) => r.principalPaise - r.principalPaidPaise));
    if (rest > principalLeft) fail(`Only ${rupees(principalLeft)} of principal is left`);
    if (rest === principalLeft) fail("This pays all the principal. Use Close loan instead");
    plan.principalPaise = rest;
    if (category === "flat") {
      // flat interest is fixed by the agreement: the extra principal just pays the next EMIs' principal
      applyRows({ principalPaise: rest, interestPaise: 0 });
    } else {
      // monthly reducing: the remaining EMIs are worked out again on the smaller balance
      const unpaid = live.filter((r) => rowRemainingPaise(r) > 0);
      if (unpaid.some((r) => compareDates(r.dueDate, valueDate) <= 0)) {
        fail("Pay the EMIs that are already due first. Then the extra principal can be added");
      }
      if (unpaid.some((r) => r.principalPaidPaise + r.interestPaidPaise > 0)) {
        fail("An EMI is part paid. Pay it fully first. Then the extra principal can be added");
      }
      const option = input.rescheduleOption ?? "reduce_tenure";
      const fresh = guard(() =>
        reschedule({
          outstandingPrincipalPaise: principalLeft - rest,
          annualRateBp: loan.annualRateBp,
          remainingInstallments: unpaid.length,
          firstDueDate: unpaid[0].dueDate,
          frequency: loan.frequency,
          option,
          currentEmiPaise: loan.emiPaise,
        }),
      );
      const keep = rows.filter((r) => !unpaid.includes(r));
      const base = keep.length ? Math.max(...keep.map((r) => r.no)) : 0;
      const renumbered = fresh.rows.map((r, i) => ({ ...r, no: base + i + 1 }));
      plan.newVersion = {
        rows: [...keep, ...renumbered],
        reason: `Extra principal ${rupees(rest)} on ${valueDate} (${option === "reduce_emi" ? "lower EMI" : "shorter tenure"})`,
        emiPaise: fresh.emiPaise,
      };
      plan.rows = null;
      plan.rowAlloc = [];
    }
  } else {
    // a normal EMI payment
    if (rest > remainingAll) {
      fail(`Only ${rupees(remainingAll)} is left on the EMIs. To pay more, choose Extra principal`);
    }
    const method = input.allocationMethod ?? loan.allocationMethod ?? "schedule";
    plan.allocationMethod = method;
    const split = guard(() => allocatePayment({ amountPaise: amount, lateFeePaise: lateFee, method, rows, manual: input.manual }));
    plan.principalPaise = split.principalPaise;
    plan.interestPaise = split.interestPaise;
    applyRows({ principalPaise: split.principalPaise, interestPaise: split.interestPaise });
  }
  const after = plan.newVersion ? plan.newVersion.rows : plan.rows;
  plan.closes = outstanding - plan.principalPaise === 0 && sum(after.map(rowRemainingPaise)) === 0;
  return finish();
}

// ---------------------------------------------------------------- saving
async function loadState(loanId, session) {
  const loan = await Loan.findById(loanId).session(session);
  if (!loan) throw notFound("Loan not found");
  const sched = await LoanSchedule.findOne({ loanId, current: true }).session(session);
  const pays = await LoanPayment.find({ loanId, status: "active" }).session(session).lean();
  return { loan, sched, pays };
}

const plain = (doc) => (doc && typeof doc.toObject === "function" ? doc.toObject() : doc);

export async function previewPayment(loanId, input, today) {
  const { loan, sched, pays } = await loadState(loanId);
  if (loan.category === "simple") throw conflict("SIMPLE_LOAN", "This is an older style loan: use its own payment form");
  if (loan.status === "closed") throw conflict("LOAN_CLOSED", "This loan is already closed");
  const plan = planPayment({ loan: plain(loan), rows: sched ? plain(sched).rows : null, pays, input, today, preview: true });
  return {
    kind: plan.kind,
    principalPaise: plan.principalPaise,
    interestPaise: plan.interestPaise,
    lateFeePaise: plan.lateFeePaise,
    chargesPaise: plan.chargesPaise,
    totalPaise: plan.totalPaise,
    outstandingBeforePaise: plan.outstandingBeforePaise,
    outstandingAfterPaise: plan.outstandingAfterPaise,
    suggestedLateFeePaise: plan.suggestedLateFeePaise,
    closesLoan: plan.closes,
    makesNewSchedule: Boolean(plan.newVersion),
    rowsTouched: plan.rowAlloc,
  };
}

export async function recordPayment({ loanId, input, user, today }) {
  const run = () =>
    runInTransaction(async (session) => {
      if (input.requestId) {
        const again = await LoanPayment.findOne({ requestId: input.requestId }).session(session);
        if (again) return { payment: again, loan: await Loan.findById(again.loanId).session(session), created: false };
      }
      const { loan, sched, pays } = await loadState(loanId, session);
      if (loan.category === "simple") throw conflict("SIMPLE_LOAN", "This is an older style loan: use its own payment form");
      if (loan.status === "closed") throw conflict("LOAN_CLOSED", "This loan is already closed");
      if (input.reference && pays.some((p) => p.reference && p.reference.toLowerCase() === input.reference.toLowerCase())) {
        throw conflict("DUPLICATE_REFERENCE", "A payment with this reference is already recorded on this loan");
      }
      const schedObj = sched ? plain(sched) : null;
      const plan = planPayment({ loan: plain(loan), rows: schedObj?.rows ?? null, pays, input, today });

      let createdVersion = 0;
      const scheduleVersion = sched?.version ?? 0;
      if (plan.newVersion) {
        const top = await LoanSchedule.findOne({ loanId }).sort({ version: -1 }).session(session);
        createdVersion = top.version + 1;
        await LoanSchedule.updateOne({ _id: sched._id }, { $set: { current: false } }, { session });
        await LoanSchedule.create(
          [{ loanId, version: createdVersion, current: true, reason: plan.newVersion.reason, rows: plan.newVersion.rows }],
          { session },
        );
      } else if (plan.rows) {
        await LoanSchedule.updateOne({ _id: sched._id }, { $set: { rows: plan.rows } }, { session });
      }

      const loanChanges = {};
      if (createdVersion) loanChanges.scheduleVersion = createdVersion;
      if (plan.newVersion?.emiPaise) loanChanges.emiPaise = plan.newVersion.emiPaise;
      if (plan.closes) loanChanges.status = "closed";
      if (Object.keys(loanChanges).length) await Loan.updateOne({ _id: loan._id }, { $set: loanChanges }, { session });

      const seq = await nextSequence("loanReceipt", session);
      const [payment] = await LoanPayment.create(
        [
          {
            loanId: loan._id,
            date: input.date,
            principalPaise: plan.principalPaise,
            interestPaise: plan.interestPaise,
            lateFeePaise: plan.lateFeePaise,
            chargesPaise: plan.chargesPaise,
            method: input.method,
            note: input.note ?? "",
            reference: input.reference ?? "",
            kind: plan.kind,
            allocationMethod: plan.allocationMethod,
            scheduleVersion,
            createdVersion,
            emiBeforePaise: loan.emiPaise ?? 0,
            rowAlloc: plan.rowAlloc,
            balanceAfterPaise: plan.outstandingAfterPaise,
            closedLoan: plan.closes,
            receiptNo: `LR-${String(seq).padStart(6, "0")}`,
            createdBy: user?.username ?? "",
            requestId: input.requestId,
          },
        ],
        { session },
      );
      return { payment, loan: await Loan.findById(loan._id).session(session), created: true };
    });
  try {
    return await run();
  } catch (err) {
    if (err?.code === 11000 && input.requestId) {
      const again = await LoanPayment.findOne({ requestId: input.requestId });
      if (again) return { payment: again, loan: await Loan.findById(again.loanId), created: false };
    }
    throw err;
  }
}

// Takes a payment back. The payment stays on file marked "reversed" with who, when and why.
export async function reversePayment({ paymentId, reason, user, today }) {
  return runInTransaction(async (session) => {
    const payment = await LoanPayment.findById(paymentId).session(session);
    if (!payment) throw notFound("Payment not found");
    if (payment.status !== "active") throw conflict("ALREADY_REVERSED", "This payment is already reversed");
    const loan = await Loan.findById(payment.loanId).session(session);
    if (!loan || loan.category === "simple") throw conflict("SIMPLE_LOAN", "Use the older cancel for this loan's payments");
    const others = await LoanPayment.find({ loanId: loan._id, status: "active", _id: { $ne: payment._id } })
      .session(session)
      .lean();
    const sched = await LoanSchedule.findOne({ loanId: loan._id, current: true }).session(session);

    if (loan.category === "reducing_daily") {
      const later = others.find((p) => p.date > payment.date || (p.date === payment.date && String(p.createdAt) > String(payment.createdAt)));
      if (later) throw conflict("REVERSE_LATER_FIRST", "Reverse the later payments first (daily interest depends on their order)");
    }

    if (payment.createdVersion) {
      // the payment made a new schedule version: go back to the version before it
      const usedLater = others.some((p) => p.scheduleVersion === payment.createdVersion);
      if (!sched || sched.version !== payment.createdVersion || usedLater) {
        throw conflict("REVERSE_LATER_FIRST", "Reverse the payments made after this one first");
      }
      await LoanSchedule.updateOne({ _id: sched._id }, { $set: { current: false, reason: `${sched.reason} (reversed)` } }, { session });
      await LoanSchedule.updateOne({ loanId: loan._id, version: payment.scheduleVersion }, { $set: { current: true } }, { session });
      await Loan.updateOne(
        { _id: loan._id },
        { $set: { scheduleVersion: payment.scheduleVersion, emiPaise: payment.emiBeforePaise, status: "active" } },
        { session },
      );
    } else {
      if (payment.rowAlloc?.length) {
        if (!sched || sched.version !== payment.scheduleVersion) {
          throw conflict("REVERSE_LATER_FIRST", "The schedule was changed after this payment. Reverse the later payments first");
        }
        const rows = plain(sched).rows.map((r) => {
          const a = payment.rowAlloc.find((x) => x.no === r.no);
          if (!a) return r;
          const back = {
            ...r,
            principalPaidPaise: r.principalPaidPaise - a.principalPaise,
            interestPaidPaise: r.interestPaidPaise - a.interestPaise,
          };
          return { ...back, status: rowStatus({ ...back, status: "pending" }, today) };
        });
        await LoanSchedule.updateOne({ _id: sched._id }, { $set: { rows } }, { session });
      }
      if (loan.status === "closed") await Loan.updateOne({ _id: loan._id }, { $set: { status: "active" } }, { session });
    }
    payment.status = "reversed";
    payment.cancelReason = reason;
    payment.reversedAt = new Date();
    payment.reversedBy = user?.username ?? "";
    await payment.save({ session });
    return { payment, loan: await Loan.findById(loan._id).session(session) };
  });
}