import { Router, type IRouter } from "express";
import healthRouter from "./health";
import redirectRouter from "./redirect";

const router: IRouter = Router();

router.use(healthRouter);
router.use(redirectRouter);

export default router;
