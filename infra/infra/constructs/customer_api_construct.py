"""
Customer API Construct for Lambda and API Gateway
Implements customer master data CRUD and search (MD-01):
POST /customers, GET /customers, GET /customers/{customerId},
PATCH /customers/{customerId}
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


class CustomerApiConstruct(Construct):
    """
    API Gateway and Lambda for the customer master data service.

    Features:
    - HonoJS Lambda function (Node.js 20.x), separate from the other services
    - Cognito authorizer on all routes (no public customer routes)
    - POST /customers, GET /customers, GET /customers/{customerId},
      PATCH /customers/{customerId}
    - IAM scoped to read/write on the shared single-table `app_table` - no
      DeleteItem, matching the "never grant delete" posture already
      enforced for attachment-service and tax-rate-service (this ticket has
      no delete endpoint at all). Table-wide for now since TaxRates and
      Customers are the table's only occupants; if more entities join
      `app_table` later, this grant should gain a dynamodb:LeadingKeys
      condition scoping it to the "CUSTOMER#" prefix.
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

        # Customer Lambda (HonoJS)
        customer_lambda_log_group = logs.LogGroup(
            self,
            "CustomerLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-customer-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.customer_lambda = _lambda.Function(
            self,
            "CustomerLambda",
            function_name="ph-tax-customer-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/customer-service/dist"),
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
            log_group=customer_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions - explicitly excludes DeleteItem; Query
        # is needed for the EntityNameIndex/MissingTinIndex searches.
        app_table.grant(
            self.customer_lambda,
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Query",
        )

        # This service only ever writes new audit entries, never deletes them.
        audit_log_table.grant(self.customer_lambda, "dynamodb:PutItem")

        # Cognito Authorizer (separate instance scoped to this API, same pool)
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "CustomerCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-customer-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "CustomerApi",
            rest_api_name="ph-tax-customer-api",
            description="Customer Master Data API for PH Tax App",
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,  # Update with actual frontend domain
                allow_methods=apigateway.Cors.ALL_METHODS,
                allow_headers=[
                    "Content-Type",
                    "Authorization",
                    "If-Match",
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
            self.customer_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /customers
        customers_resource = self.api.root.add_resource("customers")

        # POST /customers - create a customer
        customers_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /customers - list/search customers (name prefix and/or
        # missing-TIN filter, cursor-paginated)
        customers_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /customers/{customerId} - get customer details
        # PATCH /customers/{customerId} - update customer
        customer_id_resource = customers_resource.add_resource("{customerId}")
        customer_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        customer_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
