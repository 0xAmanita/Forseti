"""
Period API Construct for Lambda and API Gateway
Implements accounting period locking (TX-05): lock/unlock reporting periods
and expose their lock status.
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


class PeriodApiConstruct(Construct):
    """
    API Gateway and Lambda for the accounting period locking service.

    Features:
    - HonoJS Lambda function (Node.js 20.x)
    - Cognito authorizer on /tax/periods routes (health stays public)
    - POST /tax/periods/{period}/lock, POST /tax/periods/{period}/unlock,
      GET /tax/periods
    - IAM scoped to Get/BatchGet/Query/Put/Update on the shared single-table
      app_table. Deliberately no DeleteItem: unlocking is a status transition
      and period rows are compliance artefacts that are never removed.
    - Audit entries are written into app_table (AUDITLOG#<period> /
      LOG#<timestamp>, via GSI2/GSI3/GSI4), so this construct takes no
      audit_log_table dependency - see SPECIFICATIONS.md AD-6.
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        app_table,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Period Lambda (HonoJS)
        period_lambda_log_group = logs.LogGroup(
            self,
            "PeriodLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-period-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.period_lambda = _lambda.Function(
            self,
            "PeriodLambda",
            function_name="ph-tax-period-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/period-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": app_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=period_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions - explicitly excludes DeleteItem and
        # Scan: every read path here is a keyed GetItem/BatchGetItem or a
        # GSI1 Query, never a full-table scan. TransactWriteItems backs the
        # atomic three-month write a quarter lock/unlock performs.
        app_table.grant(
            self.period_lambda,
            "dynamodb:GetItem",
            "dynamodb:BatchGetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Query",
            "dynamodb:TransactWriteItems",
        )

        # Cognito Authorizer (separate instance scoped to this API, same pool)
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "PeriodCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-period-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "PeriodApi",
            rest_api_name="ph-tax-period-api",
            description="Accounting Period Locking API for PH Tax App",
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,  # Update with actual frontend domain
                allow_methods=["GET", "POST", "OPTIONS"],
                allow_headers=[
                    "Content-Type",
                    "Authorization",
                    "X-Requested-With",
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
            "Access-Control-Allow-Headers": "'Content-Type,Authorization,X-Requested-With'",
            "Access-Control-Allow-Methods": "'GET,POST,OPTIONS'",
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
            self.period_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /tax/periods
        tax_resource = self.api.root.add_resource("tax")
        periods_resource = tax_resource.add_resource("periods")

        # GET /tax/periods - list periods and their lock status
        periods_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /tax/periods/{period}
        period_resource = periods_resource.add_resource("{period}")

        # POST /tax/periods/{period}/lock
        lock_resource = period_resource.add_resource("lock")
        lock_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /tax/periods/{period}/unlock
        unlock_resource = period_resource.add_resource("unlock")
        unlock_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
