# Authentication Service

HonoJS-based Lambda function for authentication and user management.

## Features

- 🔐 AWS Cognito authentication
- 👥 User management (Admin-only)
- 🎫 JWT token verification
- 🔑 RBAC with 4 roles (Admin, Accountant, Encoder, ReadOnly)
- 📧 Email invitations via SES
- 📝 Audit logging to DynamoDB
- 🛡️ Security-first design

## Tech Stack

- **Runtime:** Node.js 20.x
- **Framework:** HonoJS
- **Language:** TypeScript
- **AWS Services:** Cognito, DynamoDB, SES
- **Bundler:** esbuild

## Project Structure

```
src/
├── index.ts              # Lambda handler entry point
├── app.ts                # Main Hono application
├── types/
│   └── index.ts          # TypeScript type definitions
├── middleware/
│   ├── auth.middleware.ts    # JWT verification
│   ├── rbac.middleware.ts    # Permission checking
│   └── audit.middleware.ts   # Event logging
├── routes/
│   ├── auth.routes.ts        # Authentication endpoints
│   └── users.routes.ts       # User management endpoints
├── services/
│   ├── cognito.service.ts    # Cognito operations
│   ├── user.service.ts       # DynamoDB user operations
│   ├── audit.service.ts      # Audit logging
│   └── email.service.ts      # Email sending
└── utils/
    ├── config.ts             # Environment config
    ├── validators.ts         # Input validation
    ├── permissions.ts        # Permission helpers
    └── logger.ts             # Structured logging
```

## Development

### Prerequisites

- Node.js 20.x
- npm or yarn

### Install Dependencies

```bash
npm install
```

### Type Check

```bash
npm run type-check
```

### Build

```bash
npm run build
# or
./build.sh
```

### Watch Mode

```bash
npm run build:watch
```

## Environment Variables

Required environment variables (set by CDK):

- `USER_POOL_ID` - Cognito User Pool ID
- `CLIENT_ID` - Cognito User Pool Client ID
- `USERS_TABLE` - DynamoDB Users table name
- `AUDIT_LOG_TABLE` - DynamoDB Audit Log table name
- `REGION` - AWS region
- `TZ` - Timezone (Asia/Manila)
- `NODE_ENV` - Environment (production/development)

Optional:

- `SES_FROM_EMAIL` - Email sender address
- `APP_URL` - Frontend application URL
- `ALLOWED_ORIGINS` - CORS allowed origins (comma-separated)

## API Endpoints

### Public Endpoints

- `GET /health` - Health check
- `POST /auth/login` - User sign-in
- `POST /auth/refresh` - Refresh access token
- `POST /auth/accept-invitation` - Accept invitation and set password

### Protected Endpoints

**Authentication:**

- `POST /auth/logout` - Sign out (requires auth)

**User Management (Admin only):**

- `GET /users` - List users (Admin, Accountant)
- `POST /users` - Create user (Admin)
- `GET /users/:userId` - Get user details (Admin, Accountant)
- `PATCH /users/:userId` - Update user (Admin)
- `POST /users/:userId/deactivate` - Deactivate user (Admin)
- `POST /users/:userId/reactivate` - Reactivate user (Admin)
- `POST /users/:userId/reset-password` - Reset password (Admin)

## Deployment

The Lambda function is deployed automatically via AWS CDK.

### Build and Deploy

```bash
# From auth-service directory
npm run build

# From infra directory
cd ../../infra
cdk deploy
```

## Testing

```bash
npm test
```

## Security

- All passwords require 12+ characters with complexity
- JWT tokens expire after 1 hour
- Refresh tokens valid for 30 days
- All auth events logged to audit table
- CORS configured for specific origins
- Rate limiting at API Gateway level

## RBAC Permissions

### Admin

- Full access to all resources
- User management
- System configuration

### Accountant

- View all data
- Create/edit invoices and purchases
- Prepare returns and lock periods
- View audit logs
- Cannot manage users

### Encoder

- Create/edit invoices and purchases
- View reports
- Cannot delete or lock periods

### ReadOnly

- View-only access to all data
- Cannot modify anything

## Troubleshooting

### Build fails

```bash
# Clean and rebuild
rm -rf node_modules dist
npm install
npm run build
```

### Type errors

```bash
npm run type-check
```

### Lambda errors

Check CloudWatch Logs for the Lambda function.

## License

Proprietary - PH Tax App
