import { z } from "zod";
import { PAY_METHODS } from "../models/Purchase.js";

const realDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((t) => {
    const d = new Date(`${t}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
  }, "Not a real date");
const paise = z.number().int().min(1).max(10_000_000_000);
const text = (n) => z.string().trim().max(n);

export const oldDueCreateSchema = z
  .object({
    customerName: z.string().trim().min(1, "Enter the customer name").max(100),
    phone: text(20).optional(),
    address: text(200).optional(),
    amountPaise: paise,
    date: realDate,
    note: text(200).optional(),
  })
  .strict();

export const oldDueReceiptSchema = z
  .object({
    amountPaise: paise,
    method: z.enum(PAY_METHODS),
    date: realDate,
    note: text(200).optional(),
  })
  .strict();

export const oldDueListSchema = z.object({
  status: z.enum(["open", "closed", "all"]).default("open"),
  q: z.string().trim().max(100).optional(),
});

export const reasonSchema = z
  .object({ reason: z.string().trim().min(3, "Give a reason").max(200) })
  .strict();
