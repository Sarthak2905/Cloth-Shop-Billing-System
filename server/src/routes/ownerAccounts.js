import { Router } from "express";
import { z } from "zod";
import { loanCreateV2Schema } from "../domain/loanSchemas.js";
import { cancelSchema } from "../domain/supplierSchemas.js";
import { conflict, notFound } from "../errors.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { pageInfo, paginationFields } from "../http/pagination.js";
import { parse } from "../http/validate.js";
import { AccountConfig } from "../models/AccountConfig.js";
import { Asset, publicAsset } from "../models/Asset.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  Loan,
  LoanPayment,
  publicLoan,
  publicLoanPayment,
} from "../models/Loan.js";
import { LoanSchedule } from "../models/LoanSchedule.js";
import { audit } from "../services/audit.js";
import {
  createLoanV2,
  publicRow,
  scheduleTotals,
} from "../services/loanService.js";
import {
  balanceSheet,
  cashBook,
  getConfig,
  gstSummary,
  loanBalances,
  profitLoss,
} from "../services/accounts.js";

const realDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((t) => {
    const d = new Date(`${t}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
  }, "Not a real date");
const paise = z.number().int().min(0).max(10_000_000_000);
const range = z
  .object({ from: realDate, to: realDate })
  .refine((r) => r.from <= r.to, "The start day is after the end day");

const configSchema = z
  .object({
    startDate: realDate,
    openingCashPaise: z.number().int().min(-10_000_000_000).max(10_000_000_000),
    openingBankPaise: z.number().int().min(-10_000_000_000).max(10_000_000_000),
  })
  .strict();

const loanCreate = z
  .object({
    name: z.string().trim().min(1).max(100),
    lender: z.string().trim().max(100).optional(),
    outstandingPaise: paise,
    emiPaise: paise.optional(),
    emiDay: z.number().int().min(1).max(28).optional(),
    note: z.string().trim().max(200).optional(),
  })
  .strict();
const loanUpdate = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    lender: z.string().trim().max(100).optional(),
    emiPaise: paise.optional(),
    emiDay: z.number().int().min(1).max(28).optional(),
    note: z.string().trim().max(200).optional(),
    status: z.enum(["active", "closed"]).optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, "Nothing to change");
const loanPay = z
  .object({
    date: realDate,
    principalPaise: paise,
    interestPaise: paise.optional(),
    method: z.enum(["cash", "upi", "bank"]),
    note: z.string().trim().max(200).optional(),
  })
  .strict()
  .refine(
    (o) => o.principalPaise + (o.interestPaise ?? 0) > 0,
    "Enter an amount",
  );

const assetCreate = z
  .object({
    name: z.string().trim().min(1).max(100),
    valuePaise: paise,
    boughtOn: realDate.optional(),
    note: z.string().trim().max(200).optional(),
  })
  .strict();
const assetUpdate = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    valuePaise: paise.optional(),
    note: z.string().trim().max(200).optional(),
    status: z.enum(["active", "gone"]).optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, "Nothing to change");
const targetSchema = z.object({ monthlyTargetPaise: paise }).strict();

const auditList = z.object({
  action: z.string().trim().max(60).optional(),
  ...paginationFields,
});

// Mounted under /api/owner (admin only).
export function ownerAccountsRouter() {
  const router = Router();

  router.get(
    "/accounts/config",
    asyncHandler(async (req, res) => {
      const c = await getConfig();
      res.json({
        configured: Boolean(c.startDate),
        startDate: c.startDate,
        openingCashPaise: c.openingCashPaise,
        openingBankPaise: c.openingBankPaise,
      });
    }),
  );

  router.put(
    "/accounts/config",
    asyncHandler(async (req, res) => {
      const data = parse(configSchema, req.body);
      const before = await getConfig();
      await AccountConfig.findOneAndUpdate(
        { _id: "accounts" },
        { $set: data },
        { upsert: true, returnDocument: "after" },
      );
      await audit(req, {
        action: "accounts.config",
        entity: "accounts",
        entityId: "accounts",
        details: {
          from: {
            startDate: before.startDate,
            openingCashPaise: before.openingCashPaise,
            openingBankPaise: before.openingBankPaise,
          },
          to: data,
        },
      });
      res.json({ configured: true, ...data });
    }),
  );

  router.get(
    "/accounts/cashbook",
    asyncHandler(async (req, res) =>
      res.json(await cashBook(parse(range, req.query))),
    ),
  );
  router.get(
    "/accounts/profit-loss",
    asyncHandler(async (req, res) =>
      res.json(await profitLoss(parse(range, req.query))),
    ),
  );
  router.get(
    "/accounts/gst",
    asyncHandler(async (req, res) =>
      res.json(await gstSummary(parse(range, req.query))),
    ),
  );
  router.get(
    "/accounts/balance",
    asyncHandler(async (req, res) => res.json(await balanceSheet())),
  );

  // ---- monthly sales target ----
  router.get(
    "/accounts/target",
    asyncHandler(async (req, res) => {
      const c = await AccountConfig.findById("accounts");
      res.json({ monthlyTargetPaise: c?.monthlyTargetPaise ?? 0 });
    }),
  );
  router.put(
    "/accounts/target",
    asyncHandler(async (req, res) => {
      const data = parse(targetSchema, req.body);
      await AccountConfig.findOneAndUpdate(
        { _id: "accounts" },
        { $set: data },
        { upsert: true },
      );
      await audit(req, {
        action: "accounts.target",
        entity: "accounts",
        entityId: "accounts",
        details: data,
      });
      res.json(data);
    }),
  );

  // ---- other assets (furniture, computer ...) ----
  router.get(
    "/assets",
    asyncHandler(async (req, res) => {
      const items = await Asset.find({}).sort({ status: 1, name: 1 });
      res.json({ items: items.map(publicAsset) });
    }),
  );
  router.post(
    "/assets",
    asyncHandler(async (req, res) => {
      const asset = await Asset.create(parse(assetCreate, req.body));
      await audit(req, {
        action: "asset.created",
        entity: "asset",
        entityId: asset._id,
        details: { name: asset.name, valuePaise: asset.valuePaise },
      });
      res.status(201).json({ asset: publicAsset(asset) });
    }),
  );
  router.patch(
    "/assets/:id",
    asyncHandler(async (req, res) => {
      const changes = parse(assetUpdate, req.body);
      const asset = await Asset.findById(req.params.id);
      if (!asset) throw notFound("Asset not found");
      const changed = {};
      for (const [k, v] of Object.entries(changes)) {
        if (asset[k] !== v) {
          changed[k] = { from: asset[k], to: v };
          asset[k] = v;
        }
      }
      if (Object.keys(changed).length) {
        await asset.save();
        await audit(req, {
          action: "asset.updated",
          entity: "asset",
          entityId: asset._id,
          details: { changes: changed },
        });
      }
      res.json({ asset: publicAsset(asset) });
    }),
  );

  // ---- loans and EMI ----
  router.get(
    "/loans",
    asyncHandler(async (req, res) => {
      // hidden ("deleted") loans only show when asked for: ?archived=1
      const wantHidden = req.query.archived === "1";
      const rows = (await loanBalances()).filter(
        (r) => Boolean(r.loan.archivedAt) === wantHidden,
      );
      const ids = rows.map((r) => r.loan._id);
      const pays = await LoanPayment.find({ loanId: { $in: ids } }).sort({
        date: -1,
        createdAt: -1,
      });
      res.json({
        items: rows.map((r) => ({
          ...publicLoan(r.loan, r.paidPrincipalPaise),
          payments: pays
            .filter((p) => p.loanId === r.loan._id)
            .map(publicLoanPayment),
        })),
      });
    }),
  );

  router.post(
    "/loans",
    asyncHandler(async (req, res) => {
      // A loan with a category (flat, reducing, daily, interest-free) is made by the loan module.
      if (req.body?.category && req.body.category !== "simple") {
        const data = parse(loanCreateV2Schema, req.body);
        const made = await createLoanV2(data, req.user?.username);
        if (made.created) {
          await audit(req, {
            action: "loan.created",
            entity: "loan",
            entityId: made.loan._id,
            details: {
              name: made.loan.name,
              category: made.loan.category,
              principalPaise: made.loan.principalPaise,
            },
          });
        }
        return res.status(made.created ? 201 : 200).json({
          loan: publicLoan(made.loan, 0),
          schedule: made.schedule
            ? {
                version: made.schedule.version,
                totals: scheduleTotals(made.schedule.rows),
                rows: made.schedule.rows.map(publicRow),
              }
            : null,
          duplicate: !made.created,
        });
      }
      const data = parse(loanCreate, req.body);
      const loan = await Loan.create(data);
      await audit(req, {
        action: "loan.created",
        entity: "loan",
        entityId: loan._id,
        details: { name: loan.name, outstandingPaise: loan.outstandingPaise },
      });
      res.status(201).json({ loan: publicLoan(loan, 0) });
    }),
  );

  // "Delete" a loan. A loan with no payments (a mistake) is removed for good. A closed loan that
  // has payments is only hidden, because its payments are already in the cash book and reports.
  router.delete(
    "/loans/:id",
    asyncHandler(async (req, res) => {
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      const payments = await LoanPayment.countDocuments({ loanId: loan._id });
      if (payments === 0) {
        await LoanSchedule.deleteMany({ loanId: loan._id });
        await Loan.deleteOne({ _id: loan._id });
        await audit(req, {
          action: "loan.deleted",
          entity: "loan",
          entityId: loan._id,
          details: { name: loan.name },
        });
        return res.json({ deleted: true, archived: false });
      }
      if (loan.status !== "closed") {
        throw conflict(
          "CLOSE_FIRST",
          "Close this loan first. A loan that has payments can be deleted only after it is closed",
        );
      }
      loan.archivedAt = new Date();
      await loan.save();
      await audit(req, {
        action: "loan.archived",
        entity: "loan",
        entityId: loan._id,
        details: { name: loan.name },
      });
      res.json({ deleted: false, archived: true });
    }),
  );

  router.post(
    "/loans/:id/restore",
    asyncHandler(async (req, res) => {
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      loan.archivedAt = null;
      await loan.save();
      await audit(req, {
        action: "loan.restored",
        entity: "loan",
        entityId: loan._id,
        details: { name: loan.name },
      });
      res.json({ loan: publicLoan(loan, 0) });
    }),
  );

  router.patch(
    "/loans/:id",
    asyncHandler(async (req, res) => {
      const changes = parse(loanUpdate, req.body);
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      const changed = {};
      for (const [k, v] of Object.entries(changes)) {
        if (loan[k] !== v) {
          changed[k] = { from: loan[k], to: v };
          loan[k] = v;
        }
      }
      if (Object.keys(changed).length) {
        await loan.save();
        await audit(req, {
          action: "loan.updated",
          entity: "loan",
          entityId: loan._id,
          details: { changes: changed },
        });
      }
      res.json({ loan: publicLoan(loan, 0) });
    }),
  );

  router.post(
    "/loans/:id/payments",
    asyncHandler(async (req, res) => {
      const data = parse(loanPay, req.body);
      const loan = await Loan.findById(req.params.id);
      if (!loan) throw notFound("Loan not found");
      if (loan.category && loan.category !== "simple") {
        throw conflict(
          "USE_LOAN_PAYMENTS",
          "Payments on this kind of loan are recorded with the loan payment form",
        );
      }
      const [row] = (await loanBalances()).filter(
        (r) => r.loan._id === loan._id,
      );
      const left = loan.outstandingPaise - (row?.paidPrincipalPaise ?? 0);
      if (data.principalPaise > left) {
        throw conflict(
          "MORE_THAN_OWED",
          "The principal is more than what is still owed on this loan",
        );
      }
      const payment = await LoanPayment.create({ ...data, loanId: loan._id });
      await audit(req, {
        action: "loan.payment",
        entity: "loanPayment",
        entityId: payment._id,
        details: {
          loan: loan.name,
          principalPaise: data.principalPaise,
          interestPaise: data.interestPaise ?? 0,
        },
      });
      res.status(201).json({ payment: publicLoanPayment(payment) });
    }),
  );

  router.post(
    "/loans/payments/:paymentId/cancel",
    asyncHandler(async (req, res) => {
      const { reason } = parse(cancelSchema, req.body);
      const payment = await LoanPayment.findById(req.params.paymentId);
      if (!payment) throw notFound("Payment not found");
      if (payment.status === "cancelled")
        throw conflict(
          "ALREADY_CANCELLED",
          "This payment is already cancelled",
        );
      payment.status = "cancelled";
      payment.cancelledAt = new Date();
      payment.cancelReason = reason;
      await payment.save();
      await audit(req, {
        action: "loan.payment.cancelled",
        entity: "loanPayment",
        entityId: payment._id,
        details: { reason },
      });
      res.json({ payment: publicLoanPayment(payment) });
    }),
  );

  // ---- who changed what ----
  router.get(
    "/audit",
    asyncHandler(async (req, res) => {
      const q = parse(auditList, req.query);
      const { skip } = pageInfo(q);
      const filter = q.action
        ? {
            action: new RegExp(
              `^${q.action.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
            ),
          }
        : {};
      const [items, total] = await Promise.all([
        AuditLog.find(filter).sort({ at: -1 }).skip(skip).limit(q.limit),
        AuditLog.countDocuments(filter),
      ]);
      res.json({
        items: items.map((a) => ({
          id: a._id,
          at: a.at,
          username: a.username ?? "",
          action: a.action,
          entity: a.entity,
          entityId: a.entityId,
          details: a.details ?? {},
        })),
        page: q.page,
        limit: q.limit,
        total,
      });
    }),
  );

  return router;
}
