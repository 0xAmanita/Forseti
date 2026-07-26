# Philippine Tax Invoicing & Sales Management Application

This repository contains the infrastructure and application code for the Philippine Tax Invoicing and Sales Management Application.

## Project Structure

- `backend/`: Application backend service codebase.
- `infra/`: AWS CDK (Cloud Development Kit) infrastructure project using Python to define cloud resources.
- `.gitignore`: Root-level Git ignore configuration to prevent local environment dependencies (like virtual environments and IDE folders) from being pushed to the repository.
- 
## CI/CD

This project uses **GitHub Actions** to automate validation and deployment of the AWS CDK infrastructure.

### Workflow Overview

| Workflow | Trigger | Purpose |
|----------|---------|---------|
| **CI** | Pull requests to `dev` | Validates infrastructure changes by running linting, tests, CDK synthesis, and CDK diff. |
| **CD** | Pushes to `dev` | Deploys the latest AWS CDK stack to the development AWS environment. |


### Local Development

Before opening a Pull Request/ Commiting Changes, run the following commands locally:

```bash
ruff format .
ruff check . --fix
pytest -v
cdk synth 
```

This helps ensure the CI pipeline passes successfully.

### Branch Strategy

- `dev` – Development branch (CI validation and CD deployment)
- Feature branches – Used for development and merged into `dev` through Pull Requests

All infrastructure changes should be made through Pull Requests to ensure they are validated by the CI pipeline before deployment.

## Shared Workspace

The backend uses **npm workspaces** to share common code across services.

Shared modules are located in:

```
backend/shared
```

Import shared utilities using:

```ts
import { validateTIN } from "@ph-tax/shared";
```

instead of relative paths.

### Using the Shared Package

If your service depends on the shared package, add it to your `package.json`:

```json
{
  "dependencies": {
    "@ph-tax/shared": "*"
  }
}
```

Then, from the `backend` root, run:

```bash
npm install
```

This links the local workspace so it can be imported by your service.

### Adding Shared Code

Place reusable code inside:

```
shared/src/
```

Examples:

- validation
- types
- constants
- utilities
- business rules
- error classes

Export new modules in the index.ts for example:

```ts
// shared/src/index.ts
export * from "./validation/tin";
```

Only export modules that should be publicly available to other services.

### Building

From the backend root:

```bash
npm install
npm run build
```

This builds the shared package and all backend workspaces.