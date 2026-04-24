import { Router, type IRouter } from "express";
import { getLinkUrl, recordLinkClick } from "../bot";

const redirectRouter: IRouter = Router();

redirectRouter.get("/r/:linkId", (req, res) => {
  const idx = parseInt(req.params.linkId, 10);
  if (Number.isNaN(idx) || idx < 0) {
    res.status(404).send("Link not found");
    return;
  }
  const url = getLinkUrl(idx);
  if (!url) {
    res.status(404).send("Link not found");
    return;
  }
  recordLinkClick(idx);
  res.redirect(302, url);
});

export default redirectRouter;
