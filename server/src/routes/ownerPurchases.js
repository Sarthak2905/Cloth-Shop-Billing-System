import { Router } from "express";
import { runInTransaction } from "../db/transaction.js";
import {
  cancelSchema,
  purchaseCreateSchema,
  purchaseListSchema,
} from "../domain/supplierSchemas.js";
import { AppError, conflict, notFound } from "../errors.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { pageInfo } from "../http/pagination.js";
import { parse } from "../http/validate.js";
import { Product } from "../models/Product.js";
import { Purchase, publicPurchase } from "../models/Purchase.js";
import { Supplier } from "../models/Supplier.js";
import { Variant } from "../models/Variant.js";
import { audit } from "../services/audit.js";
import { applyStockChange } from "../services/stock.js";

// Meter items: quantity is whole centimetres and cost is per meter.
const lineTotal = (unit, cost, qty) =>
  unit === "meter" ? Math.round((cost * qty) / 100) : cost * qty;

// Mounted under /api/owner/purchases (admin only).
export function ownerPurchasesRouter() {
  const router = Router();

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const query = parse(purchaseListSchema, req.query);
      const { skip } = pageInfo(query);
      const filter = {};
      if (query.status !== "all") filter.status = query.status;
      if (query.supplierId) filter.supplierId = query.supplierId;
      if (query.from || query.to) {
        filter.date = {
          ...(query.from ? { $gte: query.from } : {}),
          ...(query.to ? { $lte: query.to } : {}),
        };
      }
      const [items, total] = await Promise.all([
        Purchase.find(filter)
          .sort({ date: -1, createdAt: -1 })
          .skip(skip)
          .limit(query.limit),
        Purchase.countDocuments(filter),
      ]);
      res.json({
        items: items.map(publicPurchase),
        page: query.page,
        limit: query.limit,
        total,
      });
    }),
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const data = parse(purchaseCreateSchema, req.body);
      const supplier = await Supplier.findById(data.supplierId);
      if (!supplier) throw notFound("Supplier not found");
      if (supplier.status !== "active") {
        throw conflict("SUPPLIER_INACTIVE", "This supplier is inactive");
      }

      const ids = [...new Set(data.lines.map((l) => l.variantId))];
      const variants = await Variant.find({ _id: { $in: ids } });
      const byId = new Map(variants.map((v) => [v._id, v]));
      const products = await Product.find(
        { _id: { $in: variants.map((v) => v.productId) } },
        "name",
      );
      const names = new Map(products.map((p) => [p._id, p.name]));

      const lines = data.lines.map((l, i) => {
        const v = byId.get(l.variantId);
        if (!v) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Some fields are invalid",
            [{ field: `lines.${i}.variantId`, message: "Item not found" }],
          );
        }
        return {
          variantId: v._id,
          barcode: v.barcode,
          productName: names.get(v.productId) ?? "",
          size: v.size ?? "",
          unit: v.unit,
          quantity: l.quantity,
          costPaise: l.costPaise,
          lineTotalPaise: lineTotal(v.unit, l.costPaise, l.quantity),
        };
      });
      const totalPaise = lines.reduce((s, l) => s + l.lineTotalPaise, 0);
      const paidPaise = data.paidPaise ?? 0;
      if (paidPaise > totalPaise) {
        throw new AppError(400, "VALIDATION_ERROR", "Some fields are invalid", [
          { field: "paidPaise", message: "Paid is more than the bill total" },
        ]);
      }

      const purchase = await runInTransaction(async (session) => {
        const [created] = await Purchase.create(
          [
            {
              supplierId: supplier._id,
              supplierName: supplier.name,
              date: data.date,
              billNo: data.billNo ?? "",
              lines,
              totalPaise,
              paidPaise,
              method: data.method ?? "cash",
              note: data.note ?? "",
              createdByName: req.user.username ?? "",
            },
          ],
          { session },
        );
        for (const l of lines) {
          await applyStockChange({
            variantId: l.variantId,
            quantityChange: l.quantity,
            type: "purchase",
            reason: `Purchase from ${supplier.name}${data.billNo ? ` (bill ${data.billNo})` : ""}`,
            referenceId: created._id,
            userId: req.user._id,
            session,
          });
          if (data.updateCost === true) {
            await Variant.updateOne(
              { _id: l.variantId },
              { $set: { costPaise: l.costPaise } },
              { session },
            );
          }
        }
        return created;
      });

      await audit(req, {
        action: "purchase.created",
        entity: "purchase",
        entityId: purchase._id,
        details: {
          supplier: supplier.name,
          totalPaise,
          paidPaise,
          lines: lines.length,
          updateCost: data.updateCost === true,
        },
      });
      res.status(201).json({ purchase: publicPurchase(purchase) });
    }),
  );

  // Find items to buy: by barcode (exact, any case), SKU, or part of the product name.
  // Declared before "/:id" so "items" is not taken for an id.
  router.get(
    "/items/search",
    asyncHandler(async (req, res) => {
      const q = String(req.query.q ?? "")
        .trim()
        .slice(0, 60);
      if (!q) return res.json({ items: [] });
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const exact = new RegExp(`^${rx.source}$`, "i");
      const prods = await Product.find({ name: rx }, "name").limit(40);
      const variants = await Variant.find({
        status: "active",
        $or: [
          { barcode: exact },
          { sku: rx },
          { productId: { $in: prods.map((p) => p._id) } },
        ],
      }).limit(40);
      const need = [...new Set(variants.map((v) => v.productId))];
      const all = await Product.find({ _id: { $in: need } }, "name");
      const names = new Map(all.map((p) => [p._id, p.name]));
      res.json({
        items: variants.map((v) => ({
          variantId: v._id,
          barcode: v.barcode,
          productName: names.get(v.productId) ?? "",
          size: v.size ?? "",
          unit: v.unit,
          costPaise: v.costPaise,
          currentStock: v.currentStock,
        })),
      });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const purchase = await Purchase.findById(req.params.id);
      if (!purchase) throw notFound("Purchase not found");
      res.json({ purchase: publicPurchase(purchase) });
    }),
  );

  // Cancelling takes the stock back out. If some of it was already sold, it is refused.
  router.post(
    "/:id/cancel",
    asyncHandler(async (req, res) => {
      const { reason } = parse(cancelSchema, req.body);
      const found = await Purchase.findById(req.params.id);
      if (!found) throw notFound("Purchase not found");
      if (found.status === "cancelled") {
        throw conflict(
          "ALREADY_CANCELLED",
          "This purchase is already cancelled",
        );
      }
      const purchase = await runInTransaction(async (session) => {
        const p = await Purchase.findOneAndUpdate(
          { _id: found._id, status: "active" },
          {
            $set: {
              status: "cancelled",
              cancelledAt: new Date(),
              cancelReason: reason,
            },
          },
          { returnDocument: "after", session },
        );
        if (!p)
          throw conflict(
            "ALREADY_CANCELLED",
            "This purchase is already cancelled",
          );
        for (const l of p.lines) {
          await applyStockChange({
            variantId: l.variantId,
            quantityChange: -l.quantity,
            type: "adjustment",
            reason: `Purchase cancelled: ${reason}`,
            referenceId: p._id,
            userId: req.user._id,
            session,
          });
        }
        return p;
      });
      await audit(req, {
        action: "purchase.cancelled",
        entity: "purchase",
        entityId: purchase._id,
        details: { reason, totalPaise: purchase.totalPaise },
      });
      res.json({ purchase: publicPurchase(purchase) });
    }),
  );

  return router;
}
