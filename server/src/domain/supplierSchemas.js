import { z } from "zod";
import { paginationFields } from "../http/pagination.js";
import { PAY_METHODS } from "../models/Purchase.js";

const realDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((t) => {
    const d = new Date(`${t}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
  }, "Not a real date");
const paise = z.number().int().min(0).max(10_000_000_000);
const text = (n) => z.string().trim().max(n);

export const supplierCreateSchema = z
  .object({
    name: z.string().trim().min(1, "Enter the supplier name").max(100),
    phone: text(20).optional(),
    address: text(200).optional(),
    gstin: text(20).optional(),
    note: text(200).optional(),
    openingBalancePaise: paise.optional(),
  })
  .strict();

export const supplierUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    phone: text(20).optional(),
    address: text(200).optional(),
    gstin: text(20).optional(),
    note: text(200).optional(),
    openingBalancePaise: paise.optional(),
    status: z.enum(["active", "inactive"]).optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, "Nothing to change");

export const supplierListSchema = z.object({
  status: z.enum(["active", "inactive", "all"]).default("active"),
  q: z.string().trim().max(100).optional(),
  ...paginationFields,
});

const line = z
  .object({
    variantId: z.string().min(1),
    quantity: z.number().int().min(1).max(10_000_000),
    costPaise: paise,
  })
  .strict();

export const purchaseCreateSchema = z
  .object({
    supplierId: z.string().min(1),
    date: realDate,
    billNo: text(50).optional(),
    lines: z.array(line).min(1).max(200),
    paidPaise: paise.optional(),
    method: z.enum(PAY_METHODS).optional(),
    note: text(200).optional(),
    updateCost: z.boolean().optional(),
  })
  .strict();

export const cancelSchema = z
  .object({ reason: z.string().trim().min(3, "Give a reason").max(200) })
  .strict();

export const purchaseListSchema = z.object({
  supplierId: z.string().optional(),
  status: z.enum(["active", "cancelled", "all"]).default("active"),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  ...paginationFields,
});

export const supplierPaymentSchema = z
  .object({
    date: realDate,
    amountPaise: z.number().int().min(1).max(10_000_000_000),
    method: z.enum(PAY_METHODS),
    note: text(200).optional(),
  })
  .strict();
