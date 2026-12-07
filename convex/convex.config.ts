import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import { defineApp } from "convex/server";

const app = defineApp();
// How often a paired Apple Watch may call (`watch.ts`, APP-1179).
app.use(rateLimiter);

export default app;
