import { Router } from "express";
import {
  expenseCancelSchema,
  expenseCreateSchema,
  expenseListSchema,
  expenseSummarySchema,
  expenseUpdateSchema,
} from "../domain/expenseSchemas.js";
import { conflict, notFound } from "../errors.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { pageInfo } from "../http/pagination.js";
import { parse } from "../http/validate.js";
import { Expense, publicExpense } from "../models/Expense.js";
import { audit } from "../services/audit.js";

function filterFrom(query) {
  const filter = {};
  if (query.status && query.status !== "all") filter.status = query.status;
  if (query.category) filter.category = query.category;
  if (query.from || query.to) {
    filter.date = {
      ...(query.from ? { $gte: query.from } : {}),
      ...(query.to ? { $lte: query.to } : {}),
    };
  }
  return filter;
}

// Mounted under /api/owner, which is already admin-only.
export function ownerExpensesRouter() {
  const router = Router();

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const query = parse(expenseListSchema, req.query);
      const { skip } = pageInfo(query);
      const filter = filterFrom(query);

      const [items, total] = await Promise.all([
        Expense.find(filter)
          .sort({ date: -1, createdAt: -1 })
          .skip(skip)
          .limit(query.limit),
        Expense.countDocuments(filter),
      ]);
      res.json({
        items: items.map(publicExpense),
        page: query.page,
        limit: query.limit,
        total,
      });
    }),
  );

  // Totals of the active (not cancelled) expenses, by category.
  // Declared before "/:id" so "summary" is not taken for an id.
  router.get(
    "/summary",
    asyncHandler(async (req, res) => {
      const query = parse(expenseSummarySchema, req.query);
      const rows = await Expense.aggregate([
        { $match: { ...filterFrom(query), status: "active" } },
        {
          $group: {
            _id: "$category",
            totalPaise: { $sum: "$amountPaise" },
            count: { $sum: 1 },
          },
        },
        { $sort: { totalPaise: -1 } },
      ]);
      res.json({
        totalPaise: rows.reduce((sum, r) => sum + r.totalPaise, 0),
        count: rows.reduce((sum, r) => sum + r.count, 0),
        byCategory: rows.map((r) => ({
          category: r._id,
          totalPaise: r.totalPaise,
          count: r.count,
        })),
      });
    }),
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const data = parse(expenseCreateSchema, req.body);
      const expense = await Expense.create({
        ...data,
        createdBy: req.user._id,
        createdByName: req.user.username ?? "",
      });
      await audit(req, {
        action: "expense.created",
        entity: "expense",
        entityId: expense._id,
        details: {
          date: expense.date,
          category: expense.category,
          amountPaise: expense.amountPaise,
          method: expense.method,
        },
      });
      res.status(201).json({ expense: publicExpense(expense) });
    }),
  );

  router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      const changes = parse(expenseUpdateSchema, req.body);
      const expense = await Expense.findById(req.params.id);
      if (!expense) throw notFound("Expense not found");
      if (expense.status === "cancelled") {
        throw conflict(
          "EXPENSE_CANCELLED",
          "A cancelled expense cannot be edited",
        );
      }

      const changed = {};
      for (const [field, value] of Object.entries(changes)) {
        if (expense[field] !== value) {
          changed[field] = { from: expense[field], to: value };
          expense[field] = value;
        }
      }
      if (Object.keys(changed).length > 0) {
        await expense.save();
        await audit(req, {
          action: "expense.updated",
          entity: "expense",
          entityId: expense._id,
          details: { changes: changed },
        });
      }
      res.json({ expense: publicExpense(expense) });
    }),
  );

  // There is no delete. Cancelling keeps the record and leaves it out of the totals.
  router.post(
    "/:id/cancel",
    asyncHandler(async (req, res) => {
      const { reason } = parse(expenseCancelSchema, req.body);
      const expense = await Expense.findById(req.params.id);
      if (!expense) throw notFound("Expense not found");
      if (expense.status === "cancelled") {
        throw conflict(
          "EXPENSE_CANCELLED",
          "This expense is already cancelled",
        );
      }
      expense.status = "cancelled";
      expense.cancelledAt = new Date();
      expense.cancelReason = reason;
      await expense.save();
      await audit(req, {
        action: "expense.cancelled",
        entity: "expense",
        entityId: expense._id,
        details: {
          reason,
          date: expense.date,
          category: expense.category,
          amountPaise: expense.amountPaise,
        },
      });
      res.json({ expense: publicExpense(expense) });
    }),
  );

  return router;
}
