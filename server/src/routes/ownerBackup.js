import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../http/asyncHandler.js";
import { AuditLog } from "../models/AuditLog.js";
import { audit } from "../services/audit.js";

// Accounts (password hashes) are never included in a backup file.
const backupModels = () =>
  Object.keys(mongoose.models)
    .filter((n) => n !== "User")
    .sort();

// Mounted under /api/owner/backup (admin only).
export function ownerBackupRouter() {
  const router = Router();

  // When was the last full backup downloaded?
  router.get(
    "/status",
    asyncHandler(async (req, res) => {
      const last = await AuditLog.findOne({ action: "backup.downloaded" }).sort(
        { at: -1 },
      );
      res.json({
        lastBackupAt: last?.at ?? null,
        lastBackupBy: last?.username ?? "",
      });
    }),
  );

  // The whole shop in ONE JSON file: { manifest, collections: { name: [records] } }.
  // It is written piece by piece, so a big shop does not fill the server's memory.
  // Accounts (password hashes) are never included.
  router.get(
    "/download",
    asyncHandler(async (req, res) => {
      const names = backupModels();
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="pos-backup-${stamp}.json"`,
      );

      const counts = {};
      res.write(
        `{"createdAt":${JSON.stringify(new Date().toISOString())},"database":${JSON.stringify(mongoose.connection.name)},"collections":{`,
      );
      let firstCollection = true;
      for (const name of names) {
        const model = mongoose.models[name];
        res.write(
          `${firstCollection ? "" : ","}${JSON.stringify(model.collection.name)}:[`,
        );
        firstCollection = false;
        let n = 0;
        for await (const doc of model.find({}).lean().cursor()) {
          res.write(`${n ? "," : ""}${JSON.stringify(doc)}`);
          n += 1;
        }
        res.write("]");
        counts[model.collection.name] = n;
      }
      res.write(`},"counts":${JSON.stringify(counts)}}`);
      res.end();
      await audit(req, {
        action: "backup.downloaded",
        entity: "backup",
        details: { counts },
      });
    }),
  );

  return router;
}
