import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { PAY_METHODS } from "./Purchase.js";

// An old udhari: money a customer owed BEFORE the shop started using the software.
// It has no bill and no stock. The shop only keeps the amount and what was received later.
const receiptSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    method: { type: String, enum: PAY_METHODS, required: true },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    status: { type: String, enum: ["active", "cancelled"], default: "active" },
    cancelReason: { type: String, default: "" },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true },
);

const schema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    customerName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: {
      type: String,
      default: "",
      trim: true,
      maxlength: 20,
      index: true,
    },
    address: { type: String, default: "", trim: true, maxlength: 200 },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    receipts: { type: [receiptSchema], default: [] },
    // the rest was let go (the owner will not collect it)
    waivedPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },
    waiveReason: { type: String, default: "" },
    status: {
      type: String,
      enum: ["active", "cancelled"],
      default: "active",
      index: true,
    },
    cancelReason: { type: String, default: "" },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true },
);

export const OldDue =
  mongoose.models.OldDue ?? mongoose.model("OldDue", schema);

export const receivedOf = (d) =>
  d.receipts
    .filter((r) => r.status === "active")
    .reduce((s, r) => s + r.amountPaise, 0);

// What the customer still owes. A cancelled entry owes nothing.
export function dueOf(d) {
  if (d.status === "cancelled") return 0;
  return Math.max(0, d.amountPaise - receivedOf(d) - (d.waivedPaise ?? 0));
}

export function publicOldDue(d) {
  return {
    id: d._id,
    customerName: d.customerName,
    phone: d.phone ?? "",
    address: d.address ?? "",
    amountPaise: d.amountPaise,
    date: d.date,
    note: d.note ?? "",
    receivedPaise: receivedOf(d),
    waivedPaise: d.waivedPaise ?? 0,
    waiveReason: d.waiveReason ?? "",
    duePaise: dueOf(d),
    status: d.status,
    cancelReason: d.cancelReason ?? "",
    createdByName: d.createdByName ?? "",
    receipts: d.receipts.map((r) => ({
      id: r._id,
      date: r.date,
      amountPaise: r.amountPaise,
      method: r.method,
      note: r.note ?? "",
      status: r.status,
      cancelReason: r.cancelReason ?? "",
    })),
  };
}
