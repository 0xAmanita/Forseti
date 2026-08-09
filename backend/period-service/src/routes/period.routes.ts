/**
 * Period Routes
 * Lock/unlock/list handlers land in Phase 4. This stub only mounts
 * requireAuth so every request under /tax/periods already requires a
 * valid bearer token ahead of the business logic.
 */

import { Hono } from "hono"
import { requireAuth } from "../middleware/auth.middleware"
import { HonoVariables } from "../types"

const periodRoutes = new Hono<{ Variables: HonoVariables }>()

periodRoutes.use("*", requireAuth)

export default periodRoutes
