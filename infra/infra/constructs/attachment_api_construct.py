"""
Attachment API Construct for Lambda and API Gateway
Implements the generic attachment service (DS-03): pre-signed uploads,
confirmation, and multi-entity listing, backed by S3 + DynamoDB.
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


class AttachmentApiConstruct(Construct):
    """
    API Gateway and Lambda for the generic attachment service.

    Features:
    - HonoJS Lambda function (Node.js 20.x), separate from the auth service
    - Cognito authorizer on all routes (no public attachment routes)
    - POST /attachments/upload-url, POST /attachments/{attachmentId}/confirm,
      GET /attachments
    - IAM scoped to put/read on S3 (no delete - "no hard deletes" is
      enforced by never granting delete, on top of the bucket's Object
      Lock) and read/write on the attachments DynamoDB table
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        attachments_table,
        attachments_bucket,
        audit_log_table,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Attachment Lambda (HonoJS)
        attachment_lambda_log_group = logs.LogGroup(
            self,
            "AttachmentLambdaLogGroup",
            log_group_name="/aws/lambda/ph-tax-attachment-service",
            retention=logs.RetentionDays.ONE_MONTH,
        )
        self.attachment_lambda = _lambda.Function(
            self,
            "AttachmentLambda",
            function_name="ph-tax-attachment-service",
            runtime=_lambda.Runtime.NODEJS_24_X,
            code=_lambda.Code.from_asset("../backend/attachment-service/dist"),
            handler="index.handler",
            timeout=Duration.seconds(30),
            memory_size=512,
            environment={
                "USER_POOL_ID": user_pool.user_pool_id,
                "CLIENT_ID": user_pool_client.user_pool_client_id,
                "APP_TABLE": attachments_table.table_name,
                "ATTACHMENTS_TABLE": attachments_table.table_name,
                "ATTACHMENTS_BUCKET": attachments_bucket.bucket_name,
                "AUDIT_LOG_TABLE": audit_log_table.table_name,
                "REGION": Stack.of(self).region,
                "TZ": "Asia/Manila",
                "NODE_ENV": "production",
            },
            log_group=attachment_lambda_log_group,
            tracing=_lambda.Tracing.ACTIVE,
        )

        # Grant DynamoDB permissions - explicitly excludes DeleteItem.
        # grant_read_write_data() would include it, which would undercut the
        # same "no hard deletes" guarantee enforced on the S3 side below.
        attachments_table.grant(
            self.attachment_lambda,
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:Query",
        )

        # grant_write_data() would include DeleteItem too; this service only
        # ever writes new audit entries, never deletes them.
        audit_log_table.grant(self.attachment_lambda, "dynamodb:PutItem")

        # Grant S3 permissions - read + put only, deliberately no delete.
        # Object Lock (Governance mode) already blocks deletes at the
        # storage layer; withholding delete from the Lambda's own IAM role
        # is a second, independent enforcement of "no hard deletes".
        attachments_bucket.grant_read(self.attachment_lambda)
        attachments_bucket.grant_put(self.attachment_lambda)

        # Cognito Authorizer (separate instance scoped to this API, same pool)
        authorizer = apigateway.CognitoUserPoolsAuthorizer(
            self,
            "AttachmentCognitoAuthorizer",
            cognito_user_pools=[user_pool],
            identity_source="method.request.header.Authorization",
            results_cache_ttl=Duration.minutes(5),
            authorizer_name="ph-tax-attachment-cognito-authorizer",
        )

        # API Gateway
        self.api = apigateway.RestApi(
            self,
            "AttachmentApi",
            rest_api_name="ph-tax-attachment-api",
            description="Generic Attachment Management API for PH Tax App",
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
            self.attachment_lambda, proxy=True, allow_test_invoke=True
        )

        # Health check (public)
        self.api.root.add_resource("health").add_method("GET", integration)

        # /attachments
        attachments_resource = self.api.root.add_resource("attachments")

        # GET /attachments - list attachments for an entity (confirmed only
        # by default; the route handler is responsible for hiding PENDING/
        # ARCHIVED rows unless the caller is explicitly permitted to see them)
        attachments_resource.add_method(
            "GET",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # POST /attachments/upload-url - generate a pre-signed upload URL
        attachments_resource.add_resource("upload-url").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )

        # /attachments/{attachmentId}/confirm
        attachment_id_resource = attachments_resource.add_resource("{attachmentId}")

        # POST /attachments/{attachmentId}/confirm - confirm a completed upload
        attachment_id_resource.add_resource("confirm").add_method(
            "POST",
            integration,
            authorizer=authorizer,
            authorization_type=apigateway.AuthorizationType.COGNITO,
        )
