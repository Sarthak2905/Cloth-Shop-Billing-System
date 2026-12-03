import { Router } from "express";
import {
    loanLedgerQuerySchema,
  loanPaymentSchema,
  loanPreviewQuerySchema,
  reverseSchema,
    scheduleQuerySchema,
  
} from "../domain/loanSchemas.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { parse } from "../http/validate.js";
import {
  Loan,
  LoanPayment,
  publicLoan,
  publicLoanPayment,
} from "../models/Loan.js";
import { LoanSchedule } from "../models/LoanSchedule.js";
import {
  publicRow,
  scheduleTotals,
  currentSchedule,
  withLiveStatus,
} from "../services/loanService.js";
import { audit } from "../services/audit.js";
import { loanEntries } from "../services/loanLedger.js";
import {
  previewPayment,
  recordPayment,
  reversePayment,
} from "../services/loanPayments.js";
import { shopDateKey, shopOffsetMinutes } from "../services/ownerDashboard.js";

// Looking at one loan, its repayment schedule and its payments.
export function ownerLoansRouter() {
  const router = Router();

  // The loan side of the books for a period (must come before "/:id").
  router.get(
    "/ledger",
    asyncHandler(async (req, res) => {
      const q = parse(loanLedgerQuerySchema, req.query);
      res.json(await loanEntries(q));
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      const paid = await LoanPayment.aggregate([
        { $match: { loanId: loan._id, status: "active" } },
        { $group: { _id: null, p: { $sum: "$principalPaise" } } },
      ]);
      const sched = await currentSchedule(loan._id);
      const today = shopDateKey(new Date(), shopOffsetMinutes());
      const rows = sched ? withLiveStatus(sched.rows, today) : null;
      res.json({
        loan: publicLoan(loan, paid[0]?.p ?? 0),
        schedule: sched
          ? { version: sched.version, totals: scheduleTotals(rows) }
          : null,
      });
    }),
  );

  router.get(
    "/:id/schedule",
    asyncHandler(async (req, res) => {
      const q = parse(scheduleQuerySchema, req.query);
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      const sched = await currentSchedule(loan._id, q.version);
      if (!sched)
        return res.json({
          version: null,
          rows: [],
          totals: scheduleTotals([]),
          versions: [],
        });
      const today = shopDateKey(new Date(), shopOffsetMinutes());
      let rows = withLiveStatus(sched.rows, today);
      const totals = scheduleTotals(rows);
      if (q.status) rows = rows.filter((r) => r.status === q.status);
      if (q.month) rows = rows.filter((r) => r.dueDate.startsWith(q.month));
      if (q.year) rows = rows.filter((r) => r.dueDate.startsWith(q.year));
      const all = await LoanSchedule.find({ loanId: loan._id }).sort({
        version: 1,
      });
      const versions = all.map((v) => ({
        version: v.version,
        current: v.current,
        reason: v.reason,
        createdAt: v.createdAt,
      }));
      res.json({
        version: sched.version,
        totals,
        rows: rows.map(publicRow),
        versions,
      });
    }),
  );

  const todayKey = () => shopDateKey(new Date(), shopOffsetMinutes());
  const activePaid = async (loanId) => {
    const r = await LoanPayment.aggregate([
      { $match: { loanId, status: "active" } },
      { $group: { _id: null, p: { $sum: "$principalPaise" } } },
    ]);
    return r[0]?.p ?? 0;
  };

  // every payment of one loan, newest first (reversed ones too: nothing is hidden)
  router.get(
    "/:id/payments",
    asyncHandler(async (req, res) => {
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      const items = await LoanPayment.find({ loanId: loan._id }).sort({
        date: -1,
        createdAt: -1,
      });
      res.json({ items: items.map(publicLoanPayment) });
    }),
  );

  // "what would happen if I paid this?" Nothing is saved. Also gives the early-closure amount.
  router.get(
    "/:id/payment-preview",
    asyncHandler(async (req, res) => {
      const q = parse(loanPreviewQuerySchema, req.query);
      const input = {
        kind: q.kind,
        amountPaise: q.amountPaise,
        lateFeePaise: q.lateFeePaise ?? 0,
        date: q.date,
        allocationMethod: q.allocationMethod,
        rescheduleOption: q.rescheduleOption,
        prepaymentChargeBp: q.prepaymentChargeBp,
        manual:
          q.manualPrincipalPaise !== undefined ||
          q.manualInterestPaise !== undefined
            ? {
                principalPaise: q.manualPrincipalPaise ?? 0,
                interestPaise: q.manualInterestPaise ?? 0,
              }
            : undefined,
      };
      if (input.kind !== "closure" && !input.amountPaise)
        throw badRequest(
          "Enter the amount to see how it will be split",
          "AMOUNT_NEEDED",
        );
      res.json(await previewPayment(req.params.id, input, todayKey()));
    }),
  );

  // Records a payment. Older-style (simple) loans fall through to their own payment form.
  router.post(
    "/:id/payments",
    asyncHandler(async (req, res, next) => {
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      if (!loan.category || loan.category === "simple") return next();
      const input = parse(loanPaymentSchema, req.body);
      const done = await recordPayment({
        loanId: loan._id,
        input,
        user: req.user,
        today: todayKey(),
      });
      if (done.created) {
        await audit(req, {
          action: "loan.payment",
          entity: "loanPayment",
          entityId: done.payment._id,
          details: {
            loan: loan.name,
            kind: done.payment.kind,
            principalPaise: done.payment.principalPaise,
            interestPaise: done.payment.interestPaise,
            lateFeePaise: done.payment.lateFeePaise,
            chargesPaise: done.payment.chargesPaise,
            receiptNo: done.payment.receiptNo,
          },
        });
      }
      const sched = await currentSchedule(loan._id);
      res.status(done.created ? 201 : 200).json({
        payment: publicLoanPayment(done.payment),
        loan: publicLoan(done.loan, await activePaid(loan._id)),
        schedule: sched
          ? {
              version: sched.version,
              totals: scheduleTotals(withLiveStatus(sched.rows, todayKey())),
            }
          : null,
        duplicate: !done.created,
      });
    }),
  );

  // Takes a payment back. It is never deleted: it stays on file as "reversed".
  router.post(
    "/payments/:paymentId/reverse",
    asyncHandler(async (req, res) => {
      const { reason } = parse(reverseSchema, req.body);
      const done = await reversePayment({
        paymentId: req.params.paymentId,
        reason,
        user: req.user,
        today: todayKey(),
      });
      await audit(req, {
        action: "loan.payment.reversed",
        entity: "loanPayment",
        entityId: done.payment._id,
        details: {
          reason,
          receiptNo: done.payment.receiptNo,
          totalPaise: publicLoanPayment(done.payment).totalPaise,
        },
      });
      res.json({
        payment: publicLoanPayment(done.payment),
        loan: publicLoan(done.loan, await activePaid(done.loan._id)),
      });
    }),
  );

  // The old "cancel" must not be used on the new kinds of loan: it would not fix the schedule.
  router.post(
    "/payments/:paymentId/cancel",
    asyncHandler(async (req, res, next) => {
      const payment = await LoanPayment.findById(req.params.paymentId);
      if (payment) {
        const loan = await Loan.findById(payment.loanId);
        if (loan && loan.category && loan.category !== "simple") {
          throw conflict(
            "USE_REVERSE",
            "Take back a payment on this kind of loan with Reverse payment",
          );
        }
      }
      next();
    }),
  );

  // A receipt for one payment.
  router.get(
    "/payments/:paymentId/receipt",
    asyncHandler(async (req, res) => {
      const payment = await LoanPayment.findById(req.params.paymentId);
      if (!payment) throw notFound("Payment not found");
      const loan = await Loan.findById(payment.loanId);
      res.json({
        receiptNo: payment.receiptNo,
        loan: {
          id: loan._id,
          name: loan.name,
          lender: loan.lender,
          accountNumber: loan.accountNumber ?? "",
          category: loan.category ?? "simple",
        },
        payment: publicLoanPayment(payment),
        reversed: payment.status === "reversed",
        recordedBy: payment.createdBy ?? "",
      });
    }),
  );

  return router;
}
