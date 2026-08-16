"""
Profile API Construct for Lambda and API Gateway
Implements company tax profile CRUD (POST, GET, PATCH /profiles)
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


class ProfileApiConstruct(Construct):
    """
    API Gateway and Lambda for company tax profile management.

    Features:
    - HonoJS Lambda function (Node.js 20.x)
    - Cognito authorizer on all routes
    - POST /profiles, GET /profiles/{profileId}, PATCH /profiles/{profileId}
    - IAM permissions for DynamoDB read/write on profiles table
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        profiles_table,
        audit_log_table,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Profile Lambda (HonoJS)
        profile_lambda_log_group = logs.LogGroup(
            self,
            "ProfileLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-profile-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.profile_lambda = _lambda.Function(
            self,
            "ProfileLambda",
            function_name="ph-tax-profile-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/profile-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": profiles_table.table_name,
                "AUDIT_LOG_TABLE": audit_log_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=profile_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions - explicitly excludes DeleteItem
        profiles_table.grant(
            self.profile_lambda,
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Scan",
        )

        # Grant write-only for audit logging
        audit_log_table.grant(self.profile_lambda, "dynamodb:PutItem")

        # Cognito Authorizer
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "ProfileCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-profile-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "ProfileApi",
            rest_api_name="ph-tax-profile-api",
            description="Company Tax Profile Management API for PH Tax App",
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

        # Lambda integration
        integration = apigateway.LambdaIntegration(
            self.profile_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /profiles
        profiles_resource = self.api.root.add_resource("profiles")

        # POST /profiles - Create a company tax profile
        profiles_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /profiles/{profileId} - Get profile details
        # PATCH /profiles/{profileId} - Update profile
        profile_id_resource = profiles_resource.add_resource("{profileId}")
        profile_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
        profile_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
