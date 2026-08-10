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
    - Cognito authorizer on all routes
    - POST /sales-invoices, GET /sales-invoices, GET /sales-invoices/{id},
      PATCH /sales-invoices/{id}, POST /sales-invoices/{id}/validate,
      POST /sales-invoices/{id}/compute, POST /sales-invoices/{id}/issue,
      POST /sales-invoices/{id}/void, GET /sales-invoices/{id}/pdf
    - GET /reports/ar-aging - Accounts Receivable aging report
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
        self.invoice_lambda = _lambda.Function(
            self,
            "InvoiceLambda",
            function_name="ph-tax-invoice-service",
            runtime=_lambda.Runtime.NODEJS_20_X,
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
            log_retention=logs.RetentionDays.ONE_MONTH,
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

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /sales-invoices
        sales_invoices_resource = self.api.root.add_resource("sales-invoices")

        # POST /sales-invoices - Create a draft invoice
        sales_invoices_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /sales-invoices - List invoices with filtering
        sales_invoices_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}
        invoice_id_resource = sales_invoices_resource.add_resource("{id}")

        # GET /sales-invoices/{id} - Get invoice details
        invoice_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # PATCH /sales-invoices/{id} - Update draft invoice
        invoice_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}/validate
        validate_resource = invoice_id_resource.add_resource("validate")

        # POST /sales-invoices/{id}/validate - Validate draft invoice
        validate_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}/compute
        compute_resource = invoice_id_resource.add_resource("compute")

        # POST /sales-invoices/{id}/compute - Compute VAT and invoice totals
        compute_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}/issue
        issue_resource = invoice_id_resource.add_resource("issue")

        # POST /sales-invoices/{id}/issue - Issue a draft invoice
        issue_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}/void
        void_resource = invoice_id_resource.add_resource("void")

        # POST /sales-invoices/{id}/void - Void an issued invoice with a reason
        void_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}/payments
        payments_resource = invoice_id_resource.add_resource("payments")

        # GET /sales-invoices/{id}/payments - List payments for an invoice
        payments_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /sales-invoices/{id}/payments - Record a customer payment
        payments_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}/memos - List all memos linked to invoice
        memos_resource = invoice_id_resource.add_resource("memos")
        memos_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /sales-invoices/{id}/pdf
        pdf_resource = invoice_id_resource.add_resource("pdf")

        # GET /sales-invoices/{id}/pdf - Generate (or retrieve cached) a
        # presigned download URL for the invoice PDF (SI-08)
        pdf_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /credit-memos
        credit_memos_resource = self.api.root.add_resource("credit-memos")
        credit_memos_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        credit_memo_id_resource = credit_memos_resource.add_resource("{id}")
        credit_memo_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /debit-memos
        debit_memos_resource = self.api.root.add_resource("debit-memos")
        debit_memos_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        debit_memo_id_resource = debit_memos_resource.add_resource("{id}")
        debit_memo_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /reports
        reports_resource = self.api.root.add_resource("reports")

        # /reports/ar-aging
        ar_aging_resource = reports_resource.add_resource("ar-aging")

        # GET /reports/ar-aging - Generate the AR aging report
        ar_aging_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /reports/sales
        sales_resource = reports_resource.add_resource("sales")

        # GET /reports/sales - Generate the Sales & VAT report
        sales_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /reports/purchases
        purchases_resource = reports_resource.add_resource("purchases")

        # GET /reports/purchases - Generate the Purchase & Input VAT report
        purchases_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /purchase-invoices
        purchase_invoices_resource = self.api.root.add_resource("purchase-invoices")

        # POST /purchase-invoices - Create draft purchase invoice
        purchase_invoices_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /purchase-invoices - Search purchase invoices
        purchase_invoices_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /purchase-invoices/{id}
        purchase_id_resource = purchase_invoices_resource.add_resource("{id}")

        # GET /purchase-invoices/{id} - Get purchase invoice details
        purchase_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # PATCH /purchase-invoices/{id} - Update draft purchase invoice
        purchase_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /purchase-invoices/{id}/payments
        purchase_payments_resource = purchase_id_resource.add_resource("payments")
        purchase_payments_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        purchase_payments_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /purchase-invoices/{id}/compute-ewt
        purchase_compute_ewt_resource = purchase_id_resource.add_resource("compute-ewt")
        purchase_compute_ewt_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /withholding-tax and /withholding-tax/{proxy+}
        withholding_tax_resource = self.api.root.add_resource("withholding-tax")
        withholding_tax_proxy = withholding_tax_resource.add_resource("{proxy+}")
        withholding_tax_proxy.add_method(
            "ANY",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
