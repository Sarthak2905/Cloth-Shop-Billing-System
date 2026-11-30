import { Router } from "express";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { buildDashboard } from "../services/ownerDashboard.js";
import { ownerBackupRouter } from "./ownerBackup.js";
import { ownerExpensesRouter } from "./ownerExpenses.js";
import { ownerAccountsRouter } from "./ownerAccounts.js";
import { ownerPurchasesRouter } from "./ownerPurchases.js";
import { ownerSuppliersRouter } from "./ownerSuppliers.js";
import { ownerOldDuesRouter } from "./ownerOldDues.js";

// Everything in the owner area is for the admin only. A cashier gets a 403.
export function ownerRouter(config) {
  const router = Router();
  router.use(requireAuth(config));
  router.use(requireRole("admin"));

  router.get(
    "/dashboard",
    asyncHandler(async (req, res) => {
      res.json(await buildDashboard());
    }),
  );

  router.use("/expenses", ownerExpensesRouter());
  router.use("/suppliers", ownerSuppliersRouter());
  router.use("/purchases", ownerPurchasesRouter());
  router.use("/old-udhari", ownerOldDuesRouter());
  router.use("/backup", ownerBackupRouter());
  router.use("/", ownerAccountsRouter());

  return router;
}
