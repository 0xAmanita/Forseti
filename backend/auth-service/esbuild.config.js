#!/usr/bin/env node
/**
 * esbuild configuration for Lambda deployment
 * Bundles TypeScript code into a single JavaScript file
 */

const esbuild = require("esbuild")

esbuild
  .build({
    entryPoints: ["src/index.ts"],
    bundle: true,
    platform: "node",
    target: "node20",
    outfile: "dist/index.js",
    external: [
      "@aws-sdk/*", // AWS SDK is available in Lambda runtime
    ],
    sourcemap: true,
    minify: process.env.NODE_ENV === "production",
    logLevel: "info",
  })
  .catch(() => process.exit(1))
