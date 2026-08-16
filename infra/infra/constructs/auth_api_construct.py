"""
Auth API Construct for Lambda and API Gateway
Implements HonoJS-based Lambda with Cognito Authorizer
"""

from aws_cdk import (
    Duration,
    Stack,
)
from aws_cdk import (
    aws_apigateway as apigateway,
)
from aws_cdk import (
    aws_iam as iam,
)
from aws_cdk import (
    aws_lambda as _lambda,
)
from aws_cdk import (
    aws_logs as logs,
)
from constructs import Construct


class AuthApiConstruct(Construct):
    """
    API Gateway and Lambda for authentication and user management.

    Features:
    - HonoJS Lambda function (Node.js 20.x)
    - Cognito authorizer for protected routes
    - Public routes (login, refresh, accept-invitation)
    - Protected routes (logout, user management)
    - IAM permissions for Cognito and DynamoDB
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        users_table,
        audit_log_table,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Auth Lambda (HonoJS)
        auth_lambda_log_group = logs.LogGroup(
            self,
            "AuthLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-auth-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.auth_lambda = _lambda.Function(
            self,
            "AuthLambda",
            function_name="ph-tax-auth-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/auth-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": users_table.table_name,
                "USERS_TABLE": users_table.table_name,
                "AUDIT_LOG_TABLE": audit_log_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=auth_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,  # Enable X-Ray tracing
        )

        # Audit Lambda (HonoJS)
        audit_lambda_log_group = logs.LogGroup(
            self,
            "AuditLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-audit-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.audit_lambda = _lambda.Function(
            self,
            "AuditLambda",
            function_name="ph-tax-audit-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/audit-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": users_table.table_name,
                "USERS_TABLE": users_table.table_name,
                "AUDIT_LOG_TABLE": audit_log_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=audit_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions
        users_table.grant_read_write_data(self.auth_lambda)
        audit_log_table.grant_write_data(self.auth_lambda)

        # Grant DynamoDB read-only permissions to Audit Lambda
        users_table.grant_read_data(self.audit_lambda)
        audit_log_table.grant_read_data(self.audit_lambda)

        # Grant read access to GSIs of the audit log table
        self.audit_lambda.add_to_role_policy(
            iam.PolicyStatement(
                effect=iam.Effect.ALLOW,
                actions=[
                    "dynamodb:Query",
                    "dynamodb:Scan",
                ],
                resources=[f"{audit_log_table.table_arn}/index/*"],
            )
        )

        # Grant Cognito permissions
        self.auth_lambda.add_to_role_policy(
            iam.PolicyStatement(
                effect=iam.Effect.ALLOW,
                actions=[
                    "cognito-idp:AdminInitiateAuth",
                    "cognito-idp:AdminRespondToAuthChallenge",
                    "cognito-idp:AssociateSoftwareToken",
                    "cognito-idp:VerifySoftwareToken",
                    "cognito-idp:AdminCreateUser",
                    "cognito-idp:AdminSetUserPassword",
                    "cognito-idp:AdminAddUserToGroup",
                    "cognito-idp:AdminRemoveUserFromGroup",
                    "cognito-idp:AdminDisableUser",
                    "cognito-idp:AdminEnableUser",
                    "cognito-idp:AdminGetUser",
                    "cognito-idp:AdminUpdateUserAttributes",
                    "cognito-idp:AdminResetUserPassword",
                    "cognito-idp:AdminListGroupsForUser",
                    "cognito-idp:ListUsers",
                    "cognito-idp:GlobalSignOut",
                ],
                resources=[user_pool.user_pool_arn],
            )
        )

        # Grant SES permissions for sending emails
        self.auth_lambda.add_to_role_policy(
            iam.PolicyStatement(
                effect=iam.Effect.ALLOW,
                actions=["ses:SendEmail", "ses:SendRawEmail"],
                resources=["*"],  # SES doesn't support resource-level permissions
            )
        )

        # Cognito Authorizer
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "CognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "AuthApi",
            rest_api_name="ph-tax-auth-api",
            description="Authentication and User Management API for PH Tax App",
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,  # Update with actual frontend domain
                allow_methods=apigateway.Cors.ALL_METHODS,
                allow_headers=[
                    "Content-Type",
                    "Authorization",
                    "X-Requested-With",
                    "X-Api-Key",
                ],
                allow_credentials=True,
            ),
            deploy_options=apigateway.StageOptions(
                stage_name="prod",
                throttling_rate_limit=100,
                throttling_burst_limit=200,
                logging_level=apigateway.MethodLoggingLevel.INFO,
                data_trace_enabled=True,
                metrics_enabled=True,
            ),
            cloud_watch_role=True,
        )

        # API Gateway generates 401/403 (and other) error responses itself
        # when the Cognito authorizer rejects a request, before the Lambda
        # (and its Hono `cors()` middleware) ever runs. Without CORS headers
        # on these Gateway Responses, browsers block the response as a CORS
        # failure instead of surfacing the real 401, which makes it
        # impossible for frontend code to read the status and retry after
        # a token refresh.
        cors_error_headers = {
            "Access-Control-Allow-Origin": "'*'",
            "Access-Control-Allow-Headers": "'Content-Type,Authorization,X-Requested-With,X-Api-Key'",
            "Access-Control-Allow-Methods": "'GET,POST,PATCH,DELETE,OPTIONS'",
        }
        self.api.add_gateway_response(
            "Default4xxCors",
            type=apigateway.ResponseType.DEFAULT_4_XX,
            response_headers=cors_error_headers,
        )
        self.api.add_gateway_response(
            "Default5xxCors",
            type=apigateway.ResponseType.DEFAULT_5_XX,
            response_headers=cors_error_headers,
        )

        # Lambda integration
        integration = apigateway.LambdaIntegration(
            self.auth_lambda, proxy=True, allow_test_invoke=True
        )

        audit_integration = apigateway.LambdaIntegration(
            self.audit_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # Auth routes
        auth_resource = self.api.root.add_resource("auth")

        # Public auth routes (no authorization required)
        auth_resource.add_resource("login").add_method("POST", integration)

        auth_resource.add_resource("refresh").add_method("POST", integration)

        auth_resource.add_resource("accept-invitation").add_method("POST", integration)

        # MFA challenge routes (public - the user isn't fully authenticated
        # yet, they're completing a Cognito auth challenge with a session token)
        mfa_resource = auth_resource.add_resource("mfa")

        mfa_resource.add_resource("verify").add_method("POST", integration)

        mfa_resource.add_resource("setup").add_resource("verify").add_method(
            "POST", integration
        )

        # Protected auth routes (require Cognito token)
        auth_resource.add_resource("logout").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # User management routes (protected)
        users_resource = self.api.root.add_resource("users")

        # GET /users - List users (Admin only)
        users_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /users - Create user (Admin only)
        users_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # User-specific routes
        user_id_resource = users_resource.add_resource("{userId}")

        # GET /users/{userId} - Get user details
        user_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # PATCH /users/{userId} - Update user (Admin only)
        user_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /users/{userId}/deactivate - Deactivate user (Admin only)
        user_id_resource.add_resource("deactivate").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /users/{userId}/reactivate - Reactivate user (Admin only)
        user_id_resource.add_resource("reactivate").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /users/{userId}/reset-password - Reset password (Admin only)
        user_id_resource.add_resource("reset-password").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # Audit log routes (protected, requires Cognito token, integrated with AuditLambda)
        audit_log_resource = self.api.root.add_resource("audit-log")
        audit_log_resource.add_method(
            "GET",
            audit_integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # Invoice management routes (integrated with AuthLambda)
        invoices_resource = self.api.root.add_resource("invoices")
        invoices_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        invoices_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        invoice_id_resource = invoices_resource.add_resource("{id}")
        invoice_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        invoice_id_resource.add_resource("void").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        invoice_id_resource.add_resource("lock").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        invoice_id_resource.add_resource("adjust").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
