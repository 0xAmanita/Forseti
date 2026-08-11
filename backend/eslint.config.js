import js from "@eslint/js"
import tseslint from "typescript-eslint"

export default [
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**"],
  },

  js.configs.recommended,

  ...tseslint.configs.recommended,

  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            "attachment-service/vitest.config.ts",
            "auth-service/vitest.config.ts",
            "profile-service/vitest.config.ts",
            "audit-service/vitest.config.ts",
            "customer-service/vitest.config.ts",
            "supplier-service/vitest.config.ts",
            "tax-rate-service/vitest.config.ts",
            "invoice-service/vitest.config.ts",
            "invoice-series-service/vitest.config.ts",
            "shared/vitest.config.ts",
            "period-service/vitest.config.ts",
            "withholding-service/vitest.config.ts",
            "invoice-series-service/scripts/setup-local-db.ts",
            "invoice-series-service/scripts/test-acceptance-criteria.ts",
            // invoice-service's and tax-rate-service's tsconfig.json exclude
            // test files from `include` (keeps `tsc --noEmit` scoped to
            // production code), which also hides them from typescript-
            // eslint's project-based file discovery. allowDefaultProject
            // glob patterns can't use "**", so these are listed explicitly
            // rather than globbed - update this list when a service's test
            // suite gains or loses a file.
            "invoice-service/src/routes/__tests__/invoices.routes.test.ts",
            "invoice-service/src/routes/__tests__/memo.routes.test.ts",
            "invoice-service/src/routes/__tests__/reports.routes.test.ts",
            "invoice-service/src/services/__tests__/ar-aging.service.test.ts",
            "invoice-service/src/services/__tests__/audit.service.test.ts",
            "invoice-service/src/services/__tests__/invoice.service.test.ts",
            "invoice-service/src/services/__tests__/memo.service.test.ts",
            "invoice-service/src/services/__tests__/period-enforcement.test.ts",
            "invoice-service/src/services/__tests__/pdf-generation.service.test.ts",
            "invoice-service/src/services/__tests__/pdf-storage.service.test.ts",
            "invoice-service/src/services/__tests__/company-profile.service.test.ts",
            "invoice-service/src/services/__tests__/vat-classification.service.test.ts",
            "invoice-service/src/services/__tests__/vat-computation.service.test.ts",
            "invoice-service/src/utils/__tests__/memo-validators.test.ts",
            "invoice-service/src/utils/__tests__/validators.test.ts",
            "tax-rate-service/src/routes/__tests__/tax-rate.routes.test.ts",
            "tax-rate-service/src/services/__tests__/tax-rate.service.test.ts",
            "period-service/src/services/__tests__/period.service.test.ts",
            "period-service/src/services/__tests__/audit.service.test.ts",
            "period-service/src/routes/__tests__/period.routes.test.ts",
            "withholding-service/src/utils/__tests__/validators.test.ts",
            "withholding-service/src/utils/__tests__/atc.test.ts",
            "withholding-service/src/services/__tests__/transaction-source.service.test.ts",
            "withholding-service/src/services/__tests__/atc-grouping.service.test.ts",
            "withholding-service/src/services/__tests__/withholding-agent.service.test.ts",
            "withholding-service/src/services/__tests__/worksheet-0619e.service.test.ts",
            "withholding-service/src/services/__tests__/worksheet-1601eq.service.test.ts",
            "withholding-service/src/services/__tests__/withholding-worksheet.repository.test.ts",
            "withholding-service/src/services/__tests__/withholding.service.test.ts",
            "withholding-service/src/services/__tests__/audit.service.test.ts",
            "withholding-service/src/routes/__tests__/withholding.routes.test.ts",
          ],
          // 11 workspaces now each contribute a vitest.config.ts (plus a
          // handful of stray scripts/test files) to this list, past
          // typescript-eslint's default cap of 8. Bumped with headroom for
          // new workspaces rather than raised one-by-one every time.
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 50,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Leading underscore is this codebase's existing convention for a
      // deliberately-unused destructured binding (e.g. stripping DynamoDB
      // key attributes: `const { PK: _PK, ...rest } = item`).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { varsIgnorePattern: "^_", argsIgnorePattern: "^_" },
      ],
    },
  },

  {
    files: ["**/esbuild.config.js"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        process: "readonly",
        require: "readonly",
        module: "readonly",
        __dirname: "readonly",
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]
