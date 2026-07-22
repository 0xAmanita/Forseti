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


class InfraStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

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
        )

        # Bind all incoming traffic hitting the root path directly to the sample Lambda function
        sample_api.root.add_proxy(
            default_integration=apigateway.LambdaIntegration(sample_lambda)
        )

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
