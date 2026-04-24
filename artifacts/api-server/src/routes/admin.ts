import { Router, type IRouter } from "express";
import {
  listLinks,
  adminAddLink,
  adminUpdateLink,
  adminRemoveLink,
  adminResetClicks,
  adminGetStats,
  adminBroadcast,
} from "../bot";
import { requireAdmin } from "../middlewares/adminAuth";

const adminRouter: IRouter = Router();

adminRouter.post("/admin/login", (req, res) => {
  const expected = process.env["ADMIN_PASSWORD"];
  if (!expected) {
    res.status(500).json({ error: "ADMIN_PASSWORD not configured" });
    return;
  }
  const password = (req.body && typeof req.body.password === "string") ? req.body.password : "";
  if (password !== expected) {
    res.status(401).json({ ok: false, error: "Invalid password" });
    return;
  }
  res.json({ ok: true });
});

adminRouter.get("/admin/links", requireAdmin, (_req, res) => {
  res.json({ links: listLinks() });
});

adminRouter.post("/admin/links", requireAdmin, (req, res) => {
  const { title, url } = req.body ?? {};
  if (typeof title !== "string" || !title.trim()) {
    res.status(400).json({ error: "title is required" });
    return;
  }
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
    res.status(400).json({ error: "url must start with http:// or https://" });
    return;
  }
  const link = adminAddLink(title.trim(), url.trim());
  res.status(201).json({ link });
});

adminRouter.put("/admin/links/:index", requireAdmin, (req, res) => {
  const idx = parseInt(req.params.index, 10);
  if (Number.isNaN(idx)) {
    res.status(400).json({ error: "Invalid index" });
    return;
  }
  const { title, url } = req.body ?? {};
  if (url !== undefined && (typeof url !== "string" || !/^https?:\/\//i.test(url))) {
    res.status(400).json({ error: "url must start with http:// or https://" });
    return;
  }
  if (title !== undefined && (typeof title !== "string" || !title.trim())) {
    res.status(400).json({ error: "title cannot be empty" });
    return;
  }
  const updated = adminUpdateLink(idx, {
    title: typeof title === "string" ? title.trim() : undefined,
    url: typeof url === "string" ? url.trim() : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: "Link not found" });
    return;
  }
  res.json({ link: updated });
});

adminRouter.delete("/admin/links/:index", requireAdmin, (req, res) => {
  const idx = parseInt(req.params.index, 10);
  if (Number.isNaN(idx)) {
    res.status(400).json({ error: "Invalid index" });
    return;
  }
  const removed = adminRemoveLink(idx);
  if (!removed) {
    res.status(404).json({ error: "Link not found" });
    return;
  }
  res.json({ link: removed });
});

adminRouter.post("/admin/links/reset-clicks", requireAdmin, (req, res) => {
  const idxRaw = req.body?.index;
  if (idxRaw === undefined || idxRaw === null) {
    adminResetClicks();
  } else {
    const idx = Number(idxRaw);
    if (Number.isNaN(idx)) {
      res.status(400).json({ error: "Invalid index" });
      return;
    }
    adminResetClicks(idx);
  }
  res.json({ ok: true });
});

adminRouter.get("/admin/stats", requireAdmin, (_req, res) => {
  res.json(adminGetStats());
});

adminRouter.post("/admin/broadcast", requireAdmin, async (req, res) => {
  const text = req.body?.text;
  if (typeof text !== "string" || !text.trim()) {
    res.status(400).json({ error: "text is required" });
    return;
  }
  const result = await adminBroadcast(text.trim());
  res.json(result);
});

export default adminRouter;
