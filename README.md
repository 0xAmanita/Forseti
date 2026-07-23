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
