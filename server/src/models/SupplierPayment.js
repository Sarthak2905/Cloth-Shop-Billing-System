import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { PAY_METHODS } from "./Purchase.js";

// Money paid to a supplier later (against what the shop owes). Cancelled, never deleted.
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    supplierId: { type: String, required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    method: { type: String, enum: PAY_METHODS, required: true },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    status: {
      type: String,
      enum: ["active", "cancelled"],
      default: "active",
      index: true,
    },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: "" },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true },
);

export const SupplierPayment =
  mongoose.models.SupplierPayment ?? mongoose.model("SupplierPayment", schema);

export function publicSupplierPayment(p) {
  return {
    id: p._id,
    supplierId: p.supplierId,
    date: p.date,
    amountPaise: p.amountPaise,
    method: p.method,
    note: p.note ?? "",
    status: p.status,
    cancelReason: p.cancelReason ?? "",
    createdByName: p.createdByName ?? "",
    createdAt: p.createdAt,
  };
}
