"""
Philippine Tax Invoicing & Sales Management Application
Main Infrastructure Stack
"""

import os

import aws_cdk as cdk
from aws_cdk import Stack
from constructs import Construct

<<<<<<< HEAD
# Import authentication constructs
from .constructs import CognitoConstruct, DatabaseConstruct, AuthApiConstruct, AdminInitConstruct


class InfraStack(Stack):
    """
    Main infrastructure stack for PH Tax Invoicing App.

    Includes:
    - Authentication infrastructure (Cognito, DynamoDB, Lambda, API Gateway)
    """
=======
>>>>>>> origin/dev

class InfraStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

<<<<<<< HEAD
        # ====================================================================
        # AUTHENTICATION INFRASTRUCTURE
        # ====================================================================

        # Session/token validity is configurable per deployment via CDK context
        # (cdk.json "context", or `cdk deploy -c key=value`) with environment
        # variables as a fallback for pipelines that don't pass context flags.
        access_token_validity_minutes = self._resolve_int_setting(
            "cognitoAccessTokenValidityMinutes", "COGNITO_ACCESS_TOKEN_VALIDITY_MINUTES", 60
        )
        id_token_validity_minutes = self._resolve_int_setting(
            "cognitoIdTokenValidityMinutes", "COGNITO_ID_TOKEN_VALIDITY_MINUTES", 60
        )
        refresh_token_validity_days = self._resolve_int_setting(
            "cognitoRefreshTokenValidityDays", "COGNITO_REFRESH_TOKEN_VALIDITY_DAYS", 30
        )

        # 1. Cognito User Pool with RBAC groups
        cognito = CognitoConstruct(
            self, "Cognito",
            access_token_validity_minutes=access_token_validity_minutes,
            id_token_validity_minutes=id_token_validity_minutes,
            refresh_token_validity_days=refresh_token_validity_days,
        )
        
        # 2. DynamoDB tables for users and audit logs
        database = DatabaseConstruct(self, "Database")
        
        # 3. Auth API with Lambda and API Gateway
        auth_api = AuthApiConstruct(
            self, "AuthApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            users_table=database.users_table,
            audit_log_table=database.audit_log_table
        )
        
        # 4. Initialize first admin user
        admin_init = AdminInitConstruct(
            self, "AdminInit",
            user_pool=cognito.user_pool,
            users_table=database.users_table,
            admin_email="admin@company.com"  # Change this to actual admin email
        )
        # Ensure admin group is created before initializing admin user
        admin_init.custom_resource.node.add_dependency(cognito.admin_group)
        
        # ====================================================================
        # CLOUDFORMATION OUTPUTS
        # ====================================================================
        
        # Authentication outputs
        cdk.CfnOutput(
            self, "UserPoolId",
            value=cognito.user_pool.user_pool_id,
            description="Cognito User Pool ID"
        )
        
        cdk.CfnOutput(
            self, "UserPoolClientId",
            value=cognito.user_pool_client.user_pool_client_id,
            description="Cognito User Pool Client ID"
        )
        
        cdk.CfnOutput(
            self, "AuthApiUrl",
            value=auth_api.api.url,
            description="Authentication API Gateway URL"
        )
        
        cdk.CfnOutput(
            self, "UsersTableName",
            value=database.users_table.table_name,
            description="Users DynamoDB Table Name"
        )
        
        cdk.CfnOutput(
            self, "AuditLogTableName",
            value=database.audit_log_table.table_name,
            description="Audit Log DynamoDB Table Name"
        )
        
        cdk.CfnOutput(
            self, "AdminEmail",
            value=admin_init.admin_email,
            description="Initial Admin User Email"
        )
        
        cdk.CfnOutput(
            self, "AdminCredentialsSecretArn",
            value=admin_init.admin_secret.secret_arn,
            description=(
                "Secrets Manager ARN holding the initial admin temporary password. "
                "Retrieve it via `aws secretsmanager get-secret-value` (never printed to CFN outputs/logs)."
            )
=======
        # Boilerplate DynamoDB NoSQL Table
        sample_table = dynamodb.Table(
            self,
            "InitialTable",
            partition_key=dynamodb.Attribute(
                name="id", type=dynamodb.AttributeType.STRING
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,  # Eliminates idle billing costs
            removal_policy=RemovalPolicy.DESTROY,  # Deletes cleanly upon teardown in dev environments
        )

        # Boilerplate Secure S3 Bucket
        sample_bucket = s3.Bucket(
            self,
            "InitialBucket",
            encryption=s3.BucketEncryption.S3_MANAGED,
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,  # Restricts public visibility
            enforce_ssl=True,
            removal_policy=RemovalPolicy.DESTROY,
        )

        # Boilerplate Lambda Execution Stack
        sample_lambda = _lambda.Function(
            self,
            "InitialLambdaHandler",
            runtime=_lambda.Runtime.PYTHON_3_11,
            code=_lambda.Code.from_asset("../backend/sample-lambda"),
            handler="handler.main",
            # 4. OBSERVABILITY LAYER: Explicit CloudWatch Logs Provisioning
            log_retention=logs.RetentionDays.ONE_WEEK,
        )

        # Attach standard IAM Read/Write authorization parameters between resources
        sample_table.grant_read_write_data(sample_lambda)
        sample_bucket.grant_read_write(sample_lambda)

        # Boilerplate Amazon API Gateway Router
        sample_api = apigateway.RestApi(
            self,
            "InitialApiGateway",
            rest_api_name="CoreInitializationApi",
            description="Initial baseline API endpoint gateway router.",
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,
                allow_methods=apigateway.Cors.ALL_METHODS,
            ),
>>>>>>> origin/dev
        )

    def _resolve_int_setting(self, context_key: str, env_var: str, default: int) -> int:
        """
        Resolve a configurable integer setting with precedence:
        CDK context (cdk.json "context" or `cdk deploy -c key=value`) > env var > default.
        """
        context_value = self.node.try_get_context(context_key)
        if context_value is not None:
            return int(context_value)

<<<<<<< HEAD
        env_value = os.environ.get(env_var)
        if env_value is not None:
            return int(env_value)

        return default
=======
        # Visual Output reporting metrics for post-deployment verification
        cdk.CfnOutput(
            self,
            "ApiEndpointUrl",
            value=sample_api.url,
            description="Live Gateway Endpoint URL",
        )
        cdk.CfnOutput(
            self,
            "DynamoDbTableName",
            value=sample_table.table_name,
            description="Database Table Identifier",
        )
        cdk.CfnOutput(
            self,
            "S3BucketName",
            value=sample_bucket.bucket_name,
            description="Storage Bucket Identifier",
        )
>>>>>>> origin/dev
