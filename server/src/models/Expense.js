import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

export const EXPENSE_CATEGORIES = [
  "rent",
  "electricity",
  "salary",
  "tea",
  "transport",
  "goods_transport",
  "emi_interest",
  "other",
];
export const EXPENSE_METHODS = ["cash", "upi", "bank"];

const wholeNumber = {
  validator: Number.isInteger,
  message: "{PATH} must be a whole number",
};

// A shop expense. It is never deleted: a mistake is edited, or cancelled with a reason.
// `date` is the shop's own calendar day as "YYYY-MM-DD", so day/month/year totals never
// depend on the server's time zone.
const expenseSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: wholeNumber,
    },
    method: { type: String, enum: EXPENSE_METHODS, required: true },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    status: {
      type: String,
      enum: ["active", "cancelled"],
      default: "active",
      index: true,
    },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: "" },
    createdBy: { type: String, default: null },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true },
);
expenseSchema.index({ date: -1, createdAt: -1 });

export const Expense =
  mongoose.models.Expense ?? mongoose.model("Expense", expenseSchema);

export function publicExpense(expense) {
  return {
    id: expense._id,
    date: expense.date,
    category: expense.category,
    amountPaise: expense.amountPaise,
    method: expense.method,
    note: expense.note ?? "",
    status: expense.status,
    cancelledAt: expense.cancelledAt ?? null,
    cancelReason: expense.cancelReason ?? "",
    createdByName: expense.createdByName ?? "",
    createdAt: expense.createdAt,
    updatedAt: expense.updatedAt,
  };
}
