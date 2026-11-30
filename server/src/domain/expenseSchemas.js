import { z } from "zod";
import { paginationFields } from "../http/pagination.js";
import { EXPENSE_CATEGORIES, EXPENSE_METHODS } from "../models/Expense.js";

// A real calendar day, for saving.
const realDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((text) => {
    const d = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
  }, "Not a real date");

// For filtering: "2026-11-31" is fine as the end of a month.
const looseDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD");

const fields = {
  date: realDate,
  category: z.enum(EXPENSE_CATEGORIES),
  amountPaise: z.number().int().min(1).max(100_000_000),
  method: z.enum(EXPENSE_METHODS),
  note: z.string().trim().max(200),
};

export const expenseCreateSchema = z
  .object({
    date: fields.date,
    category: fields.category,
    amountPaise: fields.amountPaise,
    method: fields.method,
    note: fields.note.optional(),
  })
  .strict();

export const expenseUpdateSchema = z
  .object({
    date: fields.date.optional(),
    category: fields.category.optional(),
    amountPaise: fields.amountPaise.optional(),
    method: fields.method.optional(),
    note: fields.note.optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, "Nothing to change");

export const expenseCancelSchema = z
  .object({ reason: z.string().trim().min(3, "Give a reason").max(200) })
  .strict();

const filterFields = {
  from: looseDate.optional(),
  to: looseDate.optional(),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
};

export const expenseListSchema = z.object({
  ...filterFields,
  status: z.enum(["active", "cancelled", "all"]).default("active"),
  ...paginationFields,
});

export const expenseSummarySchema = z.object(filterFields);
