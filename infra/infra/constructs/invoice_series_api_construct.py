"""
Invoice Series API Construct for Lambda and API Gateway
Implements BIR-compliant sequence series management and atomic number issuance.
"""

from aws_cdk import (
    Duration,
    Stack,
)
from aws_cdk import (
    aws_apigateway as apigateway,
)
from aws_cdk import (
    aws_lambda as _lambda,
)
from aws_cdk import (
    aws_logs as logs,
)
from constructs import Construct


class InvoiceSeriesApiConstruct(Construct):
    """
    API Gateway and Lambda for the Invoice Series Service (CP-02 / SI-01).

    Features:
    - HonoJS Lambda function (Node.js 20.x)
    - Cognito authorizer on all domain endpoints
    - POST /invoice-series (create series)
    - GET /invoice-series/{seriesId} (retrieve with computed counts)
    - PATCH /invoice-series/{seriesId} (state transitions & prefix edits)
    - POST /invoice-series/{seriesId}/issue (atomic counter increment)
    - Non-deleting IAM permissions on DynamoDB tables
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        invoice_series_table,
        invoice_issuance_table,
        audit_log_table,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Lambda Function (HonoJS)
        invoice_series_lambda_log_group = logs.LogGroup(
            self,
            "InvoiceSeriesLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-invoice-series-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.invoice_series_lambda = _lambda.Function(
            self,
            "InvoiceSeriesLambda",
            function_name="ph-tax-invoice-series-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/invoice-series-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": invoice_series_table.table_name,
                "INVOICE_SERIES_TABLE": invoice_series_table.table_name,
                "INVOICE_ISSUANCE_TABLE": invoice_issuance_table.table_name,
                "AUDIT_LOG_TABLE": audit_log_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=invoice_series_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions for invoice_series_table
        invoice_series_table.grant(
            self.invoice_series_lambda,
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:DeleteItem",
            "dynamodb:Query",
        )

        # Grant DynamoDB permissions for invoice_issuance_table (append-only: PutItem, GetItem, Query)
        invoice_issuance_table.grant(
            self.invoice_series_lambda,
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Query",
        )

        # Grant audit log write permission (PutItem only)
        audit_log_table.grant(self.invoice_series_lambda, "dynamodb:PutItem")

        # Cognito Authorizer
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "InvoiceSeriesCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-invoice-series-cognito-authorizer",
        )

        # REST API Gateway
        self.api = apigateway.RestApi(
            self,
            "InvoiceSeriesApi",
            rest_api_name="ph-tax-invoice-series-api",
            description="BIR-Compliant Invoice Series Management & Issuance API",
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,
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

        # CORS Gateway Responses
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
        self.api.add_gateway_response(
            "UnauthorizedCors",
            type=apigateway.ResponseType.UNAUTHORIZED,
            response_headers=cors_error_headers,
        )
        self.api.add_gateway_response(
            "AccessDeniedCors",
            type=apigateway.ResponseType.ACCESS_DENIED,
            response_headers=cors_error_headers,
        )

        # Lambda Proxy Integration
        integration = apigateway.LambdaIntegration(
            self.invoice_series_lambda, proxy=True, allow_test_invoke=True
        )

        # GET /health (Public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /invoice-series
        series_resource = self.api.root.add_resource("invoice-series")

        # POST /invoice-series - Create new DRAFT series
        series_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /invoice-series - List all series for a company
        series_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /invoice-series/{seriesId}
        series_id_resource = series_resource.add_resource("{seriesId}")

        # GET /invoice-series/{seriesId} - Get series detail
        series_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # PATCH /invoice-series/{seriesId} - Update series (prefix / status transition)
        series_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # DELETE /invoice-series/{seriesId} - Delete DRAFT series
        series_id_resource.add_method(
            "DELETE",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /invoice-series/{seriesId}/issue - Atomic number issuance
        series_id_resource.add_resource("issue").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
