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
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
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
