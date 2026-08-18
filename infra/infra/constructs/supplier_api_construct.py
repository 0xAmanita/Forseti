"""
Supplier API Construct for Lambda and API Gateway
Implements Supplier Master Data Management (MD-02-BE).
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


class SupplierApiConstruct(Construct):
    """
    API Gateway and Lambda for the Supplier Master Data service.

    Features:
    - HonoJS Lambda function (Node.js 20.x)
    - Cognito authorizer on all endpoints
    - POST /suppliers, GET /suppliers, GET /suppliers/{id}, PATCH /suppliers/{id}
    - No DELETE endpoint to prevent permanent deletion
    - Gateway Responses for CORS on 401/403 Authorizer errors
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

        stack = Stack.of(self)

        # ---------------------------------------------------------------
        # Lambda Function: Supplier Microservice
        # ---------------------------------------------------------------
        supplier_lambda_log_group = logs.LogGroup(
            self,
            "SupplierLambdaLogGroup",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.supplier_lambda = _lambda.Function(
            self,
            "SupplierLambda",
            runtime=_lambda.Runtime.NODEJS_24_X,
            handler="index.handler",
            code=_lambda.Code.from_asset("../backend/supplier-service/dist"),
            memory_size=256,
            timeout=Duration.seconds(30),
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": app_table.table_name,
                "AUDIT_LOG_TABLE": audit_log_table.table_name,
                "REGION": stack.region,
                "NODE_ENV": "production",
            },
            log_group=supplier_lambda_log_group,
        )

        # IAM Grants: Read/Write data on AppTable (single-table ph-tax-table) and AuditLogTable
        app_table.grant_read_write_data(self.supplier_lambda)
        audit_log_table.grant_write_data(self.supplier_lambda)

        # ---------------------------------------------------------------
        # REST API Gateway
        # ---------------------------------------------------------------
        self.api = apigateway.RestApi(
            self,
            "SupplierApi",
            rest_api_name=f"{stack.stack_name}-SupplierApi",
            description="Supplier Master Data Management API",
            deploy_options=apigateway.StageOptions(
                stage_name="prod",
                logging_level=apigateway.MethodLoggingLevel.INFO,
                data_trace_enabled=True,
                metrics_enabled=True,
            ),
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,
                allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
                allow_headers=[
                    "Content-Type",
                    "Authorization",
                    "If-Match",
                    "X-Requested-With",
                    "X-Api-Key",
                ],
                max_age=Duration.days(1),
            ),
        )

        # Cognito Authorizer
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "SupplierCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            authorizer_name="SupplierCognitoAuthorizer",
        )

        integration = apigateway.LambdaIntegration(
            self.supplier_lambda, proxy=True, allow_test_invoke=True
        )

        # /suppliers resource
        suppliers_resource = self.api.root.add_resource("suppliers")

        # POST /suppliers - Create supplier
        suppliers_resource.add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # GET /suppliers - List/Search suppliers
        suppliers_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /suppliers/{id}
        supplier_id_resource = suppliers_resource.add_resource("{id}")

        # GET /suppliers/{id} - Get supplier details
        supplier_id_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # PATCH /suppliers/{id} - Update supplier
        supplier_id_resource.add_method(
            "PATCH",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # ---------------------------------------------------------------
        # Gateway Responses: CORS headers on 401/403/4XX Authorizer Errors
        # ---------------------------------------------------------------
        cors_response_headers = {
            "Access-Control-Allow-Origin": "'*'",
            "Access-Control-Allow-Headers": "'Content-Type,Authorization,If-Match,X-Requested-With,X-Api-Key'",
            "Access-Control-Allow-Methods": "'GET,POST,PATCH,OPTIONS'",
        }

        self.api.add_gateway_response(
            "SupplierUnauthorizedCors",
            type=apigateway.ResponseType.UNAUTHORIZED,
            response_headers=cors_response_headers,
            status_code="401",
        )

        self.api.add_gateway_response(
            "SupplierAccessDeniedCors",
            type=apigateway.ResponseType.ACCESS_DENIED,
            response_headers=cors_response_headers,
            status_code="403",
        )

        self.api.add_gateway_response(
            "SupplierDefault4xxCors",
            type=apigateway.ResponseType.DEFAULT_4_XX,
            response_headers=cors_response_headers,
        )
