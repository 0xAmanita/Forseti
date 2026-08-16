"""
Invoice API Construct for Lambda and API Gateway
Implements sales invoice CRUD (POST, GET, PATCH /sales-invoices)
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


class InvoiceApiConstruct(Construct):
    """
    API Gateway and Lambda for sales invoice management.

    Features:
    - HonoJS Lambda function (Node.js 20.x)
    - Cognito authorizer on all routes except the public /health check
    - One greedy ANY proxy per top-level resource (sales-invoices,
      credit-memos, debit-memos, reports, purchase-invoices, withholding-tax);
      the Hono app inside the Lambda does all path + method routing. This
      keeps the Lambda resource-based policy small (one AWS::Lambda::Permission
      per proxy) instead of one grant per method/path, which exceeded AWS's
      20,480-byte limit for the Lambda invoke policy.
    - IAM permissions for DynamoDB read/write/query/scan on the shared
      app_table (invoices, and AuditLog entries per SPECIFICATIONS.md
      Section 4 - this service no longer uses a separate audit log table)
    - IAM permissions for S3 GetObject/PutObject (never Delete) on the
      sales-invoice-pdf bucket, backing generated invoice PDFs (SI-08).
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        app_table,
        sales_invoice_pdf_bucket,
        attachments_table,
        attachments_bucket,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Invoice Lambda (HonoJS)
        invoice_lambda_log_group = logs.LogGroup(
            self,
            "InvoiceLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-invoice-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.invoice_lambda = _lambda.Function(
            self,
            "InvoiceLambda",
            function_name="ph-tax-invoice-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/invoice-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": app_table.table_name,
                "SALES_INVOICE_PDF_BUCKET": sales_invoice_pdf_bucket.bucket_name,
                "ATTACHMENTS_TABLE": attachments_table.table_name,
                "ATTACHMENTS_BUCKET": attachments_bucket.bucket_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=invoice_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant API Gateway permissive wildcard invocation permission
        self.invoice_lambda.add_permission(
            "ApiGatewayWildcardInvoke",
            principal=iam.ServicePrincipal("apigateway.amazonaws.com"),
            action="lambda:InvokeFunction",
            source_arn=f"arn:aws:execute-api:{Stack.of(self).region}:{Stack.of(self).account}:*/*/*/*",
        )

        # Grant DynamoDB permissions - explicitly excludes DeleteItem. Also
        # covers writing AuditLog items (AUDITLOG#<entityId> / LOG#<timestamp>)
        # into this same table - see SPECIFICATIONS.md Section 4.
        # TransactWriteItems backs the atomic payment + invoice balance/status
        # write used by the collections feature. BatchGetItem backs the
        # period-lock enforcement guard (TX-05), which batches lookups of
        # PERIOD#<code> rows across the dates touched by a single write.
        app_table.grant(
            self.invoice_lambda,
            "dynamodb:GetItem",
            "dynamodb:BatchGetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Query",
            "dynamodb:Scan",
            "dynamodb:TransactWriteItems",
        )

        # Grant S3 permissions for generated invoice PDFs - read + put only,
        # deliberately no delete (SI-08). Same "no hard deletes" rationale as
        # AttachmentApiConstruct: the bucket's own Object Lock (Governance
        # mode) already blocks deletes at the storage layer, and withholding
        # delete from the Lambda's IAM role is a second, independent
        # enforcement of that guarantee.
        sales_invoice_pdf_bucket.grant_read(self.invoice_lambda)
        sales_invoice_pdf_bucket.grant_put(self.invoice_lambda)
        # Grant attachment table permissions (read/write for purchase-invoice
        # attachment metadata; DeleteItem deliberately excluded per DS-01).
        attachments_table.grant(
            self.invoice_lambda,
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Query",
        )

        # Grant S3 read + put for pre-signed URL generation and download.
        # No delete grant - Object Lock + IAM both enforce "no hard deletes".
        attachments_bucket.grant_read(self.invoice_lambda)
        attachments_bucket.grant_put(self.invoice_lambda)

        # Cognito Authorizer
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "InvoiceCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-invoice-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "InvoiceApi",
            rest_api_name="ph-tax-invoice-api",
            description="Sales Invoice Management API for PH Tax App",
            binary_media_types=["application/pdf"],
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,
                allow_methods=apigateway.Cors.ALL_METHODS,
                allow_headers=[
                    "Content-Type",
                    "Authorization",
                    "If-Match",
                    "X-Requested-With",
                    "X-Api-Key",
                ],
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

        # CORS headers on Gateway error responses
        cors_error_headers = {
            "Access-Control-Allow-Origin": "'*'",
            "Access-Control-Allow-Headers": "'Content-Type,Authorization,If-Match,X-Requested-With,X-Api-Key'",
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
            self.invoice_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public) - the only route kept as a separate
        # integration, so it stays unauthenticated while every other route
        # sits behind the Cognito authorizer.
        self.api.root.add_resource("health").add_method("GET", integration)

        # Everything else is mounted through one greedy ANY proxy per
        # top-level resource, mirroring the long-standing /reports/{proxy+}
        # pattern. The Hono Lambda routes entirely on the real event.path and
        # event.httpMethod (backend/invoice-service/src/index.ts ->
        # hono/aws-lambda handle(); EventV1Processor.getPath() returns
        # event.path), so API Gateway doesn't need a per-method integration
        # for each path/verb.
        #
        # Why: before this refactor every add_method() with a
        # LambdaIntegration emitted its own AWS::Lambda::Permission, and the
        # accumulated resource-based policy on InvoiceLambda exceeded the
        # 20,480-byte hard limit ("final policy size ... bigger than limit").
        # One ANY proxy per top-level resource collapses ~40 grants into 6
        # while keeping every exposed path and verb identical - the Lambda
        # itself still enforces the exact method+path contract.
        # Bare collection URLs (e.g. GET /purchase-invoices, POST
        # /sales-invoices) must be declared as explicit methods: a {proxy+}
        # catch-all only matches paths with at least one child segment, so a
        # request to the bare resource would otherwise fall through with API
        # Gateway's "Missing Authentication Token" (403). Each such method is
        # a single additional AWS::Lambda::Permission - still far below the
        # 20,480-byte policy ceiling.
        collection_methods = {
            "sales-invoices": ["POST", "GET"],
            "credit-memos": ["POST"],
            "debit-memos": ["POST"],
            "purchase-invoices": ["POST", "GET"],
        }

        # Resources served entirely by a greedy ANY proxy. Every real route
        # under these has at least one child segment (/reports/{report},
        # /withholding-tax/2307/..., /tax/vat/2550q/..., /tax/slsp/...), so no bare collection method is needed.
        proxy_only = ["reports", "withholding-tax", "tax"]

        method_options = apigateway.MethodOptions(
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        for route_path, verbs in collection_methods.items():
            resource = self.api.root.add_resource(route_path)
            for verb in verbs:
                resource.add_method(
                    verb,
                    integration,
                    authorizer=authorizer,
                    authorization_type=apigateway.AuthorizationType.COGNITO,
                )
            resource.add_proxy(
                default_integration=integration,
                any_method=True,
                default_method_options=method_options,
            )

        for route_path in proxy_only:
            self.api.root.add_resource(route_path).add_proxy(
                default_integration=integration,
                any_method=True,
                default_method_options=method_options,
            )
