import { Router } from "express";
import {
  cancelSchema,
  supplierCreateSchema,
  supplierListSchema,
  supplierPaymentSchema,
  supplierUpdateSchema,
} from "../domain/supplierSchemas.js";
import { conflict, notFound } from "../errors.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { pageInfo } from "../http/pagination.js";
import { parse } from "../http/validate.js";
import { Purchase, publicPurchase } from "../models/Purchase.js";
import { Supplier, publicSupplier } from "../models/Supplier.js";
import {
  SupplierPayment,
  publicSupplierPayment,
} from "../models/SupplierPayment.js";
import { audit } from "../services/audit.js";
import { supplierBalances } from "../services/suppliers.js";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Mounted under /api/owner/suppliers (admin only).
export function ownerSuppliersRouter() {
  const router = Router();

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const query = parse(supplierListSchema, req.query);
      const { skip } = pageInfo(query);
      const filter = {};
      if (query.status !== "all") filter.status = query.status;
      if (query.q) filter.name = new RegExp(escapeRegex(query.q), "i");
      const [items, total] = await Promise.all([
        Supplier.find(filter).sort({ name: 1 }).skip(skip).limit(query.limit),
        Supplier.countDocuments(filter),
      ]);
      const balances = await supplierBalances(items.map((s) => s._id));
      res.json({
        items: items.map((s) => publicSupplier(s, balances.get(s._id) ?? 0)),
        page: query.page,
        limit: query.limit,
        total,
      });
    }),
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const data = parse(supplierCreateSchema, req.body);
      const supplier = await Supplier.create(data);
      await audit(req, {
        action: "supplier.created",
        entity: "supplier",
        entityId: supplier._id,
        details: { name: supplier.name },
      });
      res.status(201).json({
        supplier: publicSupplier(supplier, supplier.openingBalancePaise),
      });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const supplier = await Supplier.findById(req.params.id);
      if (!supplier) throw notFound("Supplier not found");
      const balances = await supplierBalances([supplier._id]);
      const [purchases, payments] = await Promise.all([
        Purchase.find({ supplierId: supplier._id })
          .sort({ date: -1, createdAt: -1 })
          .limit(200),
        SupplierPayment.find({ supplierId: supplier._id })
          .sort({ date: -1, createdAt: -1 })
          .limit(200),
      ]);
      res.json({
        supplier: publicSupplier(supplier, balances.get(supplier._id) ?? 0),
        purchases: purchases.map(publicPurchase),
        payments: payments.map(publicSupplierPayment),
      });
    }),
  );

  router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      const changes = parse(supplierUpdateSchema, req.body);
      const supplier = await Supplier.findById(req.params.id);
      if (!supplier) throw notFound("Supplier not found");
      const changed = {};
      for (const [field, value] of Object.entries(changes)) {
        if (supplier[field] !== value) {
          changed[field] = { from: supplier[field], to: value };
          supplier[field] = value;
        }
      }
      if (Object.keys(changed).length > 0) {
        await supplier.save();
        await audit(req, {
          action: "supplier.updated",
          entity: "supplier",
          entityId: supplier._id,
          details: { changes: changed },
        });
      }
      const balances = await supplierBalances([supplier._id]);
      res.json({
        supplier: publicSupplier(supplier, balances.get(supplier._id) ?? 0),
      });
    }),
  );

  // Pay the supplier (reduces what the shop owes).
  router.post(
    "/:id/payments",
    asyncHandler(async (req, res) => {
      const data = parse(supplierPaymentSchema, req.body);
      const supplier = await Supplier.findById(req.params.id);
      if (!supplier) throw notFound("Supplier not found");
      const payment = await SupplierPayment.create({
        ...data,
        supplierId: supplier._id,
        createdByName: req.user.username ?? "",
      });
      await audit(req, {
        action: "supplier.payment",
        entity: "supplierPayment",
        entityId: payment._id,
        details: {
          supplier: supplier.name,
          amountPaise: data.amountPaise,
          method: data.method,
        },
      });
      const balances = await supplierBalances([supplier._id]);
      res.status(201).json({
        payment: publicSupplierPayment(payment),
        balancePaise: balances.get(supplier._id) ?? 0,
      });
    }),
  );

  router.post(
    "/payments/:paymentId/cancel",
    asyncHandler(async (req, res) => {
      const { reason } = parse(cancelSchema, req.body);
      const payment = await SupplierPayment.findById(req.params.paymentId);
      if (!payment) throw notFound("Payment not found");
      if (payment.status === "cancelled") {
        throw conflict(
          "ALREADY_CANCELLED",
          "This payment is already cancelled",
        );
      }
      payment.status = "cancelled";
      payment.cancelledAt = new Date();
      payment.cancelReason = reason;
      await payment.save();
      await audit(req, {
        action: "supplier.payment.cancelled",
        entity: "supplierPayment",
        entityId: payment._id,
        details: { reason, amountPaise: payment.amountPaise },
      });
      res.json({ payment: publicSupplierPayment(payment) });
    }),
  );

  return router;
}
