/**
 * AWS Lambda Handler Entry Point for Supplier Service
 */

import { handle } from "hono/aws-lambda"
import app from "./app"

export const handler = handle(app)
