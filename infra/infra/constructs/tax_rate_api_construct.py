"""
Tax Rate API Construct for Lambda and API Gateway
Implements the configurable tax rate service (CP-03): versioned,
effective-dated VAT / Percentage Tax / EWT ATC rates, managed without a
deployment.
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


class TaxRateApiConstruct(Construct):
    """
    API Gateway and Lambda for the tax rate service.

    Features:
    - HonoJS Lambda function (Node.js 20.x), separate from the other services
    - Cognito authorizer on all routes (no public tax-rate routes)
    - POST /tax-rates, GET /tax-rates
    - IAM scoped to read/write on the shared single-table `app_table` - no
      DeleteItem, since old versions are closed (effectiveTo set), never
      hard-deleted, to keep historical resolutions stable. Table-wide for
      now since TaxRates is the table's only occupant; if other entities
      join `app_table` later, this grant should gain a dynamodb:LeadingKeys
      condition scoping it to the "TAXRATE#" prefix.
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        app_table,
        audit_log_table,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Tax Rate Lambda (HonoJS)
        tax_rate_lambda_log_group = logs.LogGroup(
            self,
            "TaxRateLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-tax-rate-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.tax_rate_lambda = _lambda.Function(
            self,
            "TaxRateLambda",
            function_name="ph-tax-tax-rate-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/tax-rate-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": app_table.table_name,
                "AUDIT_LOG_TABLE": audit_log_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=tax_rate_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions - explicitly excludes DeleteItem, same
        # reasoning as the attachments table: closing a version is an
        # UpdateItem (set effectiveTo), never a delete.
        app_table.grant(
            self.tax_rate_lambda,
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Query",
        )

        # This service only ever writes new audit entries, never deletes them.
        audit_log_table.grant(self.tax_rate_lambda, "dynamodb:PutItem")

        # Cognito Authorizer (separate instance scoped to this API, same pool)
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "TaxRateCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-tax-rate-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "TaxRateApi",
            rest_api_name="ph-tax-tax-rate-api",
            description="Configurable Tax Rate API for PH Tax App",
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
        # failure instead of surfacing the real 401/403.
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
            self.tax_rate_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /tax-rates
        tax_rates_resource = self.api.root.add_resource("tax-rates")

        # GET /tax-rates - resolve/list rates by type (and optional as-of date)
        tax_rates_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /tax-rates - create a new rate version
        tax_rates_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /tax-rates/history
        history_resource = tax_rates_resource.add_resource("history")

        # GET /tax-rates/history - return all rate versions chronologically
        history_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
