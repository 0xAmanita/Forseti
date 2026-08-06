# Philippine Tax Invoicing & Sales Management Application - Backend Project Context

This document serves as the comprehensive architectural and technical reference for backend engineers working on the Philippine Tax Invoicing & Sales Management Application.

---

## 1. High-Level Architecture

- **Runtime & Engine**: Node.js 20.x + TypeScript, compiled with `esbuild` for deployment on AWS Lambda.
- **Web Framework**: [Hono](https://hono.dev/) (`hono` v4.x), adapted for AWS Lambda via `@hono/aws-lambda` / `hono/aws-lambda`.
- **Identity & Authentication**: AWS Cognito User Pool with mandatory Multi-Factor Authentication (MFA via TOTP). Incoming HTTP requests carry Bearer tokens verified by `aws-jwt-verify` (`CognitoJwtVerifier`).
- **Database Layer**: Amazon DynamoDB using AWS SDK v3 DocumentClient (`@aws-sdk/client-dynamodb` & `@aws-sdk/lib-dynamodb`) with Pay-Per-Request billing and Point-in-Time Recovery enabled across all tables.
  - **Single-Table Design (`ph-tax-table`)**: Houses core domain entities including Company Profiles, Configurable Tax Rates, and cross-cutting application items.
  - **Dedicated Domain Tables**: `ph-tax-users` (User identity & permissions), `ph-tax-audit-log` (Immutable compliance logs), `ph-tax-attachments` (File attachment metadata), and `ph-tax-invoice-series` / `ph-tax-invoice-issuance` (BIR sequential series register).
- **Storage Layer**: Amazon S3 (`@aws-sdk/client-s3` & `@aws-sdk/s3-request-presigner`) for document file attachment bytes.
- **Notification Layer**: AWS SES (`@aws-sdk/client-ses`) for system emails (user invitations, password resets).
- **Infrastructure as Code (IaC)**: AWS CDK (Python) in `infra/` managing DynamoDB tables, Cognito User Pool, S3 Bucket, Lambda functions, and API Gateway REST APIs across all microservices.
- **Monorepo Workspace**: Managed via npm Workspaces (`backend/package.json`) containing:
  - `backend/shared` (`@ph-tax/shared`)
  - `backend/auth-service`
  - `backend/attachment-service`
  - `backend/profile-service`
  - `backend/audit-service`
  - `backend/tax-rate-service`
  - `backend/invoice-series-service`
  - `backend/invoice-service`


---

## 2. Folder Structure

```
backend/
├── package.json               # Root monorepo configuration (npm workspaces)
├── tsconfig.json              # Shared TypeScript base configuration
├── eslint.config.js           # Shared ESLint configuration
├── .prettierrc                # Code formatting rules
├── shared/                    # Shared workspace package (@ph-tax/shared)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Shared exports
│       ├── validation/        # Shared validators (TIN validation, etc.)
│       │   └── tin.ts
│       ├── attachments/       # Shared S3 key builders & entity types
│       │   ├── entity-types.ts
│       │   └── key.ts
│       └── series/            # Shared atomic series counter & errors
│           ├── dynamo-client.ts
│           └── series-counter.ts
├── auth-service/              # Identity & User Management Microservice
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Lambda entrypoint (`hono/aws-lambda`)
│       ├── app.ts             # Hono app setup, middleware, routes
│       ├── types/             # Domain types, interfaces, permissions
│       ├── middleware/        # Auth, RBAC, audit middleware
│       ├── routes/            # /auth and /users endpoints
│       ├── services/          # Cognito, DynamoDB, SES integration
│       └── utils/             # Config, logger, validators
├── attachment-service/        # File Attachment Metadata & S3 Upload Service (DS-03)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Lambda entrypoint
│       ├── app.ts             # Hono application setup
│       ├── types/             # Attachment types & status enums
│       ├── middleware/        # JWT auth middleware
│       ├── routes/            # /attachments endpoints
│       ├── services/          # DynamoDB metadata, S3 storage, audit service
│       └── utils/             # Config, logger, validators
├── profile-service/           # Company Profile CRUD Service (CP-01)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Lambda entrypoint
│       ├── app.ts             # Hono application setup
│       ├── types/             # Company profile types & BIR registration details
│       ├── middleware/        # JWT auth & RBAC middleware
│       ├── routes/            # /profile endpoints
│       ├── services/          # Single-table DynamoDB profile persistence
│       └── utils/             # Config, logger, validators
├── audit-service/             # Immutable Compliance Audit Trail Service (DS-02)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Lambda entrypoint
│       ├── app.ts             # Hono application setup
│       ├── types/             # Audit log query types & event categories
│       ├── middleware/        # JWT auth & RBAC middleware
│       ├── routes/            # /audit-log query endpoints
│       ├── services/          # Audit query service
│       └── utils/             # Config, logger, validators
├── tax-rate-service/          # Configurable Tax Rate Management Service (CP-03)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Lambda entrypoint
│       ├── app.ts             # Hono application setup
│       ├── types/             # VAT, Percentage Tax, EWT ATC rate definitions
│       ├── middleware/        # JWT auth & RBAC middleware
│       ├── routes/            # /tax-rates endpoints
│       ├── services/          # Single-table DynamoDB tax rate persistence
│       └── utils/             # Config, logger, validators
├── invoice-series-service/    # BIR Invoice Series Register & Atomic Counter (CP-02 / SI-01)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Lambda entrypoint
│       ├── app.ts             # Hono application setup
│       ├── types/             # BIR series domain models & state transitions
│       ├── middleware/        # Auth & role-based access guard
│       ├── routes/            # /invoice-series endpoints
│       ├── services/          # DynamoDB series access, slot checks, audit service
│       └── utils/             # Config, logger, validators
└── invoice-service/           # Sales Invoice Management & VAT Classification Service (SI-01 / SI-02 / SI-03)
    ├── package.json
    ├── tsconfig.json
    └── src/
        ├── index.ts           # Lambda entrypoint
        ├── app.ts             # Hono application setup
        ├── types/             # Sales invoice domain models, line item VAT classifications
        ├── middleware/        # Auth & RBAC middleware
        ├── routes/            # /sales-invoices endpoints
        ├── services/          # Single-table DynamoDB invoice CRUD & VAT classification
        └── utils/             # Config, logger, validators

infra/                         # AWS CDK Infrastructure (Python)
├── app.py                     # CDK Application entrypoint
├── cdk.json                   # CDK configuration
└── infra/
    ├── infra_stack.py         # Main infrastructure stack
    └── constructs/
        ├── database_construct.py           # DynamoDB tables (Users, Audit, Attachments, AppTable)
        ├── cognito_construct.py            # Cognito User Pool & Client
        ├── attachment_storage_construct.py # S3 Bucket for attachment storage
        ├── auth_api_construct.py           # API Gateway & Lambda for auth-service
        ├── attachment_api_construct.py     # API Gateway & Lambda for attachment-service
        ├── profile_api_construct.py        # API Gateway & Lambda for profile-service
        ├── tax_rate_api_construct.py       # API Gateway & Lambda for tax-rate-service
        ├── invoice_series_api_construct.py # API Gateway & Lambda for invoice-series-service
        ├── invoice_api_construct.py        # API Gateway & Lambda for invoice-service
        └── admin_init_construct.py         # Bootstrap Initial Admin user script
```

---

## 3. Database Schema

Managed via AWS CDK in `infra/infra/constructs/database_construct.py`.

### 1. `ph-tax-table` Table (Single-Table Design - AppTable)
- **Partition Key**: `PK` (String)
- **Sort Key**: `SK` (String)
- **Billing Mode**: PAY_PER_REQUEST, Point-in-Time Recovery enabled, `RemovalPolicy.RETAIN`.
- **Occupants**:
  - **Company Profile (`CP-01`)**:
    - `PK`: `COMPANY#<companyId>`
    - `SK`: `PROFILE#<version>` (or `PROFILE#latest`)
    - Attributes: `companyName`, `tradeName`, `tin`, `taxType` (`VAT` | `NON_VAT`), `address`, `birRegistrationNo`, `updatedAt`, `updatedBy`.
  - **Configurable Tax Rates (`CP-03`)**:
    - `PK`: `TAXRATE#<rateKey>` (e.g. `TAXRATE#VAT`, `TAXRATE#EWT#WC160`)
    - `SK`: `RATE#<effectiveFrom>` (e.g. `RATE#2024-01-01`)
    - Attributes: `rateKey`, `taxCategory` (`VAT` | `PERCENTAGE_TAX` | `EWT`), `atcCode`, `ratePercent`, `effectiveFrom`, `effectiveTo`, `description`, `isCurrent`.
  - **Sales Invoices (`SI-01` / `SI-02` / `SI-03`)**:
    - `PK`: `INVOICE#<invoiceId>`
    - `SK`: `METADATA#<invoiceId>`
    - Attributes: `invoiceId`, `invoiceNumber`, `customerName`, `customerAddress`, `customerTin`, `lineItems`, `vatRate`, `totalVatableSales`, `totalZeroRatedSales`, `totalVatExemptSales`, `totalVatAmount`, `totalAmountDue`, `status` (`DRAFT` | `ISSUED` | `CANCELLED`), `version`, `createdAt`, `createdBy`, `updatedAt`, `updatedBy`.

### 2. `ph-tax-users` Table
- **Partition Key**: `userId` (String, UUID v4)
- **Key Attributes**: `email`, `cognitoUsername`, `firstName`, `lastName`, `role` (`Admin` | `Accountant` | `Encoder` | `ReadOnly`), `department`, `employeeId`, `status`, `mfaEnabled`, `permissions`, `createdAt`, `createdBy`.
- **GSIs**:
  - `EmailIndex`: PK `email` -> ALL
  - `RoleIndex`: PK `role`, SK `createdAt` -> ALL
  - `StatusIndex`: PK `status`, SK `createdAt` -> ALL

### 3. `ph-tax-audit-log` Table (Immutable Audit Log)
- **Partition Key**: `entityId` (String: `userId`, `seriesId`, `attachmentId`, `invoiceId`, or `"system"`)
- **Sort Key**: `timestamp` (String: ISO 8601)
- **Key Attributes**: `eventId`, `eventType`, `actorId`, `actorEmail`, `actorRole`, `action`, `resource`, `beforeState`, `afterState`, `success`, `errorMessage`, `metadata`, `ttl` (10-year retention).
- **GSIs**:
  - `EventTypeIndex`: PK `eventType`, SK `timestamp` -> ALL
  - `ActorIndex`: PK `actorId`, SK `timestamp` -> ALL
  - `ResourceIndex`: PK `resource`, SK `timestamp` -> ALL

### 4. `ph-tax-attachments` Table (File Attachment Metadata)
- **Partition Key**: `attachmentId` (String, UUID v4)
- **Key Attributes**: `entityKey` (`${entityType}#${entityId}`), `entityType`, `entityId`, `fileName`, `contentType`, `fileSizeBytes`, `s3Bucket`, `s3Key`, `status` (`PENDING` | `CONFIRMED` | `ARCHIVED`), `uploadedBy`, `uploadedByEmail`, `createdAt`, `confirmedAt`.
- **GSIs**:
  - `EntityIndex`: PK `entityKey`, SK `createdAt` -> ALL
  - `StatusIndex`: PK `status`, SK `createdAt` -> ALL
  - `UploaderIndex`: PK `uploadedBy`, SK `createdAt` -> ALL

### 5. `ph-tax-invoice-series` Table (BIR Sequence Series Register)
- **Partition Key**: `PK` (`COMPANY#{companyId}`)
- **Sort Key**: `SK` (`SERIES#{seriesId}`)
- **Key Attributes**: `id`, `company_id`, `branch_code`, `document_type`, `permit_type`, `permit_reference`, `series_prefix`, `range_start`, `range_end`, `next_number`, `status` (`DRAFT` | `ACTIVE` | `LOCKED` | `EXHAUSTED` | `CANCELLED`), `version`, `created_at`, `updated_at`.
- **GSIs**:
  - `GSI1`: PK `GSI1PK` (`COMPANY#{companyId}#BRANCH#{branchCode}#DOC#{documentType}`), SK `GSI1SK` (`RANGESTART#{rangeStart zero-padded 12 digits}`) -> ALL

---

## 4. API Endpoints

All responses follow the unified `ApiResponse<T>` envelope format:
```json
{
  "success": true,
  "data": { ... },
  "message": "Optional message",
  "error": "Error message if success is false",
  "code": "ERROR_CODE",
  "details": { ... }
}
```

### System Routes
- `GET /health`: Unauthenticated service health check on each microservice.

### Authentication Routes (`/auth`)
- `POST /auth/login`: User sign-in (email, password).
- `POST /auth/new-password`: Complete first-time password change challenge.
- `POST /auth/mfa/setup/verify`: Verify TOTP secret and finalize MFA setup.
- `POST /auth/mfa/verify`: Submit TOTP code for MFA login challenge.
- `POST /auth/logout`: Revoke tokens and log out.
- `POST /auth/refresh`: Exchange refresh token for new access/ID tokens.
- `POST /auth/accept-invitation`: Accept invitation token and set permanent password.

### User Management Routes (`/users`) - Admin Only
- `GET /users`: List users (filters: `role`, `status`, `limit`).
- `POST /users`: Create user profile, create Cognito user, send invitation email.
- `GET /users/:userId`: Get user profile by ID.
- `PATCH /users/:userId`: Update user details/role.
- `POST /users/:userId/deactivate`: Deactivate user (protects last Admin).
- `POST /users/:userId/reactivate`: Reactivate user.
- `POST /users/:userId/reset-password`: Initiate password reset.

### File Attachment Routes (`/attachments`)
- `POST /attachments/upload-url`: Request pre-signed S3 upload URL and record `PENDING` metadata.
- `POST /attachments/:attachmentId/confirm`: Verify object in S3 and promote status to `CONFIRMED`.
- `GET /attachments`: List attachments by `entityType` and `entityId`.

### Company Profile Routes (`/profile`)
- `GET /profile`: Get current company profile details.
- `POST /profile`: Create initial company profile (Admin only).
- `PATCH /profile`: Update company profile & BIR registration metadata (Admin only).

### Tax Rate Management Routes (`/tax-rates`)
- `GET /tax-rates`: Query active tax rates (optional filters: `category`, `effectiveDate`).
- `GET /tax-rates/:rateKey`: Get rate details and historical effective rate list.
- `POST /tax-rates`: Configure new tax rate rule or update effective date range (Admin only).

### Compliance Audit Trail Routes (`/audit-log`)
- `GET /audit-log`: Query audit events (filters: `actorId`, `eventType`, `resource`, `startDate`, `endDate`).

### Invoice Series Management Routes (`/invoice-series`)
- `POST /invoice-series`: Create a new series register in `DRAFT` status (Admin, Accountant).
- `GET /invoice-series/:seriesId`: Get series details and computed counts.
- `PATCH /invoice-series/:seriesId`: Apply updates / state transitions (`DRAFT` -> `ACTIVE`, `ACTIVE` -> `LOCKED`).
- `POST /invoice-series/:seriesId/issue`: Atomically issue next sequence number and log issuance entry.

### Sales Invoice Management Routes (`/sales-invoices`)
- `POST /sales-invoices`: Create a new draft sales invoice.
- `GET /sales-invoices`: List sales invoices (filters: `status`, `customerName`, `invoiceNumber`, `dateFrom`, `dateTo`, `limit`).
- `GET /sales-invoices/:invoiceId`: Retrieve sales invoice details.
- `PATCH /sales-invoices/:invoiceId`: Update draft sales invoice (optimistic concurrency locking via `If-Match` header).
- `POST /sales-invoices/:invoiceId/validate`: Validate invoice completeness and BIR compliance rules.
- `POST /sales-invoices/:invoiceId/classify`: Classify invoice line items into VATable, Zero-Rated, and VAT-Exempt sales.

---

## 5. Service Layer Responsibilities

1. **`CognitoService` & `UserService`** (`auth-service`): Integrates AWS Cognito User Pools & DynamoDB `ph-tax-users`.
2. **`AttachmentService` & `StorageService`** (`attachment-service`): Manages pre-signed S3 URLs & DynamoDB `ph-tax-attachments`.
3. **`CompanyProfileService`** (`profile-service`): Persistence layer for single-table DynamoDB `ph-tax-table` company profiles.
4. **`TaxRateService`** (`tax-rate-service`): Manages versioned tax rates (VAT, Percentage Tax, EWT) on `ph-tax-table`.
5. **`AuditQueryService`** (`audit-service`): Query interface for compliance logs.
6. **`InvoiceSeriesService`** (`invoice-series-service`): Optimistic concurrency locks, BIR range checks, and atomic counters from `@ph-tax/shared`.
7. **`InvoiceService`** (`invoice-service`): Persistence layer for sales invoices on `ph-tax-table`, handling optimistic locking, line item calculations, validation rules, and VAT classification.
8. **`AuditService`**: Non-blocking audit logger integrated across all microservices.

---

## 6. Coding Conventions & Standards

1. **TypeScript**: Strict checking (`tsc --noEmit`), explicit return types, typed Hono context (`Hono<{ Variables: HonoVariables }>`).
2. **Error Handling**: Standardized `AppError(statusCode, errorCode, message, details)` returning uniform `ApiResponse<T>` envelopes.
3. **Formatting & Quality**: Standardized via Prettier and ESLint across all monorepo workspace packages (`npm run quality`).
4. **AWS Infrastructure**: CDK constructs maintain `RemovalPolicy.RETAIN` and Point-in-Time Recovery on all DynamoDB tables.
