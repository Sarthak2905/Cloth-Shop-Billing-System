import { Router } from "express";
import {
  oldDueCreateSchema,
  oldDueListSchema,
  oldDueReceiptSchema,
  reasonSchema,
} from "../domain/oldDueSchemas.js";
import { AppError, conflict, notFound } from "../errors.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { parse } from "../http/validate.js";
import { OldDue, dueOf, publicOldDue, receivedOf } from "../models/OldDue.js";
import { audit } from "../services/audit.js";

// Mounted under /api/owner/old-udhari (admin only).
export function ownerOldDuesRouter() {
  const router = Router();

  const load = async (id) => {
    const doc = await OldDue.findById(id);
    if (!doc) throw notFound("Old udhari not found");
    return doc;
  };

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const query = parse(oldDueListSchema, req.query);
      const docs = await OldDue.find({ status: "active" })
        .sort({ date: 1, createdAt: 1 })
        .limit(2000);
      const q = (query.q ?? "").toLowerCase();
      const digits = q.replace(/\D/g, "");
      let items = docs.filter((d) => {
        if (query.status === "open" && dueOf(d) <= 0) return false;
        if (query.status === "closed" && dueOf(d) > 0) return false;
        if (!q) return true;
               return (
          d.customerName.toLowerCase().includes(q) ||
          (d.address ?? "").toLowerCase().includes(q) ||
          (digits.length >= 3 && (d.phone ?? "").includes(digits))
        );
      });
      items = items.map(publicOldDue);
      res.json({
        items,
        count: items.length,
        totalDuePaise: items.reduce((s, i) => s + i.duePaise, 0),
      });
    }),
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const data = parse(oldDueCreateSchema, req.body);
      const doc = await OldDue.create({
        ...data,
        createdByName: req.user.username ?? "",
      });
      await audit(req, {
        action: "oldDue.created",
        entity: "oldDue",
        entityId: doc._id,
        details: {
          customerName: doc.customerName,
          amountPaise: doc.amountPaise,
        },
      });
      res.status(201).json({ oldDue: publicOldDue(doc) });
    }),
  );

  // The customer pays some of it (or all of it).
  router.post(
    "/:id/receipts",
    asyncHandler(async (req, res) => {
      const data = parse(oldDueReceiptSchema, req.body);
      const doc = await load(req.params.id);
      if (doc.status === "cancelled")
        throw conflict("CANCELLED", "This entry is cancelled");
      const due = dueOf(doc);
      if (due <= 0)
        throw conflict("NOTHING_DUE", "Nothing is due on this entry");
      if (data.amountPaise > due) {
        throw new AppError(
          400,
          "TOO_MUCH",
          "That is more than the customer owes",
        );
      }
      doc.receipts.push({ ...data, createdByName: req.user.username ?? "" });
      await doc.save();
      await audit(req, {
        action: "oldDue.received",
        entity: "oldDue",
        entityId: doc._id,
        details: {
          customerName: doc.customerName,
          amountPaise: data.amountPaise,
          method: data.method,
        },
      });
      res.status(201).json({ oldDue: publicOldDue(doc) });
    }),
  );

  // A receipt written by mistake.
  router.post(
    "/:id/receipts/:receiptId/cancel",
    asyncHandler(async (req, res) => {
      const { reason } = parse(reasonSchema, req.body);
      const doc = await load(req.params.id);
      const receipt = doc.receipts.id(req.params.receiptId);
      if (!receipt) throw notFound("Receipt not found");
      if (receipt.status === "cancelled") {
        throw conflict(
          "ALREADY_CANCELLED",
          "This receipt is already cancelled",
        );
      }
      receipt.status = "cancelled";
      receipt.cancelReason = reason;
      // the money is owed again, so a waiver can never exceed what is left to waive
      const room = doc.amountPaise - receivedOf(doc);
      if ((doc.waivedPaise ?? 0) > room) doc.waivedPaise = Math.max(0, room);
      await doc.save();
      await audit(req, {
        action: "oldDue.receipt.cancelled",
        entity: "oldDue",
        entityId: doc._id,
        details: { reason, amountPaise: receipt.amountPaise },
      });
      res.json({ oldDue: publicOldDue(doc) });
    }),
  );

  // The owner will not collect the rest.
  router.post(
    "/:id/waive",
    asyncHandler(async (req, res) => {
      const { reason } = parse(reasonSchema, req.body);
      const doc = await load(req.params.id);
      if (doc.status === "cancelled")
        throw conflict("CANCELLED", "This entry is cancelled");
      const due = dueOf(doc);
      if (due <= 0)
        throw conflict("NOTHING_DUE", "Nothing is due on this entry");
      doc.waivedPaise = (doc.waivedPaise ?? 0) + due;
      doc.waiveReason = reason;
      await doc.save();
      await audit(req, {
        action: "oldDue.waived",
        entity: "oldDue",
        entityId: doc._id,
        details: { reason, amountPaise: due },
      });
      res.json({ oldDue: publicOldDue(doc) });
    }),
  );

  // The entry itself was a mistake. Refused once money was received on it.
  router.post(
    "/:id/cancel",
    asyncHandler(async (req, res) => {
      const { reason } = parse(reasonSchema, req.body);
      const doc = await load(req.params.id);
      if (doc.status === "cancelled")
        throw conflict("ALREADY_CANCELLED", "Already cancelled");
      if (receivedOf(doc) > 0) {
        throw conflict(
          "HAS_RECEIPTS",
          "Money was received on this entry. Cancel the receipts first, or let the rest go.",
        );
      }
      doc.status = "cancelled";
      doc.cancelReason = reason;
      await doc.save();
      await audit(req, {
        action: "oldDue.cancelled",
        entity: "oldDue",
        entityId: doc._id,
        details: { reason },
      });
      res.json({ oldDue: publicOldDue(doc) });
    }),
  );

  return router;
}
