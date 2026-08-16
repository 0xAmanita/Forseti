"""
Withholding API Construct for Lambda and API Gateway
Implements TX-03: generate and retrieve withholding tax worksheets (BIR
0619-E / 1601-EQ) for a reporting period. Backed by the shared single-table
app_table (AD-1) - no new DynamoDB table is created. Audit entries are
written into app_table too (AUDITLOG#<worksheetId> / LOG#<timestamp>, via
GSI2/GSI3/GSI4), so this construct takes no audit_log_table dependency -
see SPECIFICATIONS.md AD-6.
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


class WithholdingApiConstruct(Construct):
    """
    API Gateway and Lambda for the withholding tax worksheet service.

    Features:
    - HonoJS Lambda function (Node.js 20.x)
    - Cognito authorizer on /tax/withholding routes (health stays public)
    - POST /tax/withholding/generate, GET /tax/withholding,
      GET /tax/withholding/{period}
    - IAM scoped to Get/BatchGet/Query/Scan/Put/TransactWrite on the shared
      single-table app_table. Deliberately no DeleteItem: worksheets are
      compliance artefacts and regeneration supersedes, never deletes. Also
      deliberately no UpdateItem, unlike period-service: this service never
      patches a row in place - first generation is a conditional PutItem and
      regeneration is a two-item TransactWriteItems (demote-then-replace) -
      see SPECIFICATIONS.md Section 5.1.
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

        # Withholding Lambda (HonoJS).
        #
        # Timeout/memory rationale: every other service in this repo uses
        # 30s/512MB. Worksheet generation is the only endpoint that performs
        # a paginated full-table Scan plus a batched supplier fetch plus a
        # transactional write in one request; a quarter's worth of purchase
        # invoices makes it materially heavier than a keyed CRUD call.
        # Node's Lambda CPU allocation scales with memory, so 1024MB also
        # halves the aggregation time. 60s still sits under API Gateway's
        # own 29-second integration timeout for the response, so a
        # generation that genuinely needs more than 29s will surface as a
        # Gateway 504 before the Lambda times out - the extra Lambda
        # headroom exists so the write completes and the next call finds a
        # persisted worksheet rather than a half-done one.
        withholding_lambda_log_group = logs.LogGroup(
            self,
            "WithholdingLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-withholding-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.withholding_lambda = _lambda.Function(
            self,
            "WithholdingLambda",
            function_name="ph-tax-withholding-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/withholding-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(60),  # NOT 30 - see rationale above
            memory_size=1024,  # NOT 512 - see rationale above
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": app_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=withholding_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions - least privilege, deliberately
        # enumerated. No DeleteItem (worksheets are never deleted, only
        # superseded) and no UpdateItem (the repository never does an
        # in-place update; see the class docstring).
        app_table.grant(
            self.withholding_lambda,
            "dynamodb:GetItem",
            "dynamodb:BatchGetItem",  # supplier fan-out + PeriodLockRepository
            "dynamodb:Query",  # GSI1 listing + TAXRATE#EWT resolution
            "dynamodb:Scan",  # PURCHASE_INVOICE + PROFILE sourcing
            "dynamodb:PutItem",  # first-generation save + both Puts inside
            # the regeneration TransactWriteCommand
            "dynamodb:TransactWriteItems",  # revision + current row, atomically
        )

        # Cognito Authorizer (separate instance scoped to this API, same pool)
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "WithholdingCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-withholding-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "WithholdingApi",
            rest_api_name="ph-tax-withholding-api",
            description="Withholding Tax Worksheet API (BIR 0619-E / 1601-EQ) for PH Tax App",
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
            self.withholding_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /tax/withholding
        tax_resource = self.api.root.add_resource("tax")
        withholding_resource = tax_resource.add_resource("withholding")

        # GET /tax/withholding - list generated worksheets (filterable)
        withholding_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /tax/withholding/generate - declared before {period} so the
        # literal "generate" path part is matched instead of the greedy
        # {period} parameter. API Gateway would resolve both correctly
        # regardless of declaration order (POST vs GET on {period} never
        # collide today), but keeping this order explicit mirrors the Hono
        # route file and protects a future ticket that adds
        # POST /tax/withholding/{period}/... from introducing a live bug.
        generate_resource = withholding_resource.add_resource("generate")
        generate_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /tax/withholding/{period} - retrieve the worksheet(s) for one
        # reporting period
        period_resource = withholding_resource.add_resource("{period}")
        period_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
