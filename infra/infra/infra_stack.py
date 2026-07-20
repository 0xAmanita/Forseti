"""
Philippine Tax Invoicing & Sales Management Application
Main Infrastructure Stack
"""

import aws_cdk as cdk
from aws_cdk import (
    Stack,
    RemovalPolicy,
    aws_dynamodb as dynamodb,
    aws_s3 as s3,
    aws_lambda as _lambda,
    aws_apigateway as apigateway,
    aws_logs as logs,
)
from constructs import Construct

# Import authentication constructs
from .constructs import CognitoConstruct, DatabaseConstruct, AuthApiConstruct, AdminInitConstruct


class InfraStack(Stack):
    """
    Main infrastructure stack for PH Tax Invoicing App.
    
    Includes:
    - Authentication infrastructure (Cognito, DynamoDB, Lambda, API Gateway)
    - Boilerplate resources (sample table, bucket, lambda)
    """

    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # ====================================================================
        # AUTHENTICATION INFRASTRUCTURE
        # ====================================================================
        
        # 1. Cognito User Pool with RBAC groups
        cognito = CognitoConstruct(self, "Cognito")
        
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
            admin_email="admin@company.com"  # Change this to actual admin email
        )
        # Ensure admin group is created before initializing admin user
        admin_init.custom_resource.node.add_dependency(cognito.admin_group)
        
        # ====================================================================
        # BOILERPLATE RESOURCES (Keep for initial setup)
        # ====================================================================
        
        # Boilerplate DynamoDB NoSQL Table
        sample_table = dynamodb.Table(
            self, "InitialTable",
            partition_key=dynamodb.Attribute(name="id", type=dynamodb.AttributeType.STRING),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            removal_policy=RemovalPolicy.DESTROY
        )

        # Boilerplate Secure S3 Bucket (for future document attachments)
        sample_bucket = s3.Bucket(
            self, "InitialBucket",
            encryption=s3.BucketEncryption.S3_MANAGED,
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            enforce_ssl=True,
            removal_policy=RemovalPolicy.DESTROY
        )

        # Boilerplate Lambda Execution Stack
        sample_lambda = _lambda.Function(
            self, "InitialLambdaHandler",
            runtime=_lambda.Runtime.PYTHON_3_11,
            code=_lambda.Code.from_asset("../backend/sample-lambda"),
            handler="handler.main",
            log_retention=logs.RetentionDays.ONE_WEEK 
        )

        # Attach standard IAM Read/Write authorization parameters
        sample_table.grant_read_write_data(sample_lambda)
        sample_bucket.grant_read_write(sample_lambda)

        # Boilerplate Amazon API Gateway Router
        sample_api = apigateway.RestApi(
            self, "InitialApiGateway",
            rest_api_name="CoreInitializationApi",
            description="Initial baseline API endpoint gateway router.",
            default_cors_preflight_options=apigateway.CorsOptions(
                allow_origins=apigateway.Cors.ALL_ORIGINS,
                allow_methods=apigateway.Cors.ALL_METHODS
            )
        )

        # Bind all incoming traffic hitting the root path
        sample_api.root.add_proxy(
            default_integration=apigateway.LambdaIntegration(sample_lambda)
        )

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
            self, "AdminTempPassword",
            value=admin_init.custom_resource.get_att_string("TemporaryPassword"),
            description="Admin Temporary Password (CHANGE IMMEDIATELY)"
        )
        
        # Boilerplate outputs
        cdk.CfnOutput(
            self, "ApiEndpointUrl",
            value=sample_api.url,
            description="Live Gateway Endpoint URL"
        )
        
        cdk.CfnOutput(
            self, "DynamoDbTableName",
            value=sample_table.table_name,
            description="Database Table Identifier"
        )
        
        cdk.CfnOutput(
            self, "S3BucketName",
            value=sample_bucket.bucket_name,
            description="Storage Bucket Identifier"
        )