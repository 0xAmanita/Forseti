"""
Admin User Initialization Construct
Creates the first admin user on stack deployment
"""

import json
from aws_cdk import (
    Duration,
    RemovalPolicy,
    CustomResource,
    aws_lambda as _lambda,
    aws_iam as iam,
    aws_logs as logs,
    aws_secretsmanager as secretsmanager,
    custom_resources as cr,
)
from constructs import Construct


class AdminInitConstruct(Construct):
    """
    Custom resource to initialize the first admin user.

    Creates an admin user with a temporary password on first deployment.
    The password itself is generated and stored in Secrets Manager - it is
    never written to a CloudFormation output, Lambda log, or custom
    resource attribute.
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        admin_email: str = "admin@company.com",
        **kwargs
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        self.admin_email = admin_email

        # Secret holding the admin credentials. Secrets Manager generates the
        # password value itself (CDK/CloudFormation never sees the plaintext),
        # matching the Cognito password policy (12+ chars, mixed case, digit, symbol).
        self.admin_secret = secretsmanager.Secret(
            self, "AdminCredentialsSecret",
            secret_name="ph-tax-app/admin-credentials",
            description="Initial admin user credentials for PH Tax App (change password after first login)",
            generate_secret_string=secretsmanager.SecretStringGenerator(
                secret_string_template=json.dumps({"username": admin_email}),
                generate_string_key="password",
                password_length=16,
                require_each_included_type=True,
                exclude_characters="\"'\\/@ ",
            ),
            removal_policy=RemovalPolicy.RETAIN,
        )

        # Lambda function to handle custom resource
        admin_init_lambda = _lambda.Function(
            self, "AdminInitLambda",
            function_name="ph-tax-admin-init",
            runtime=_lambda.Runtime.PYTHON_3_11,
            code=_lambda.Code.from_inline("""
import json
import boto3
import cfnresponse

cognito = boto3.client('cognito-idp')
secretsmanager = boto3.client('secretsmanager')

def get_admin_password(secret_arn):
    \"\"\"Fetch the pre-generated admin password from Secrets Manager.\"\"\"
    response = secretsmanager.get_secret_value(SecretId=secret_arn)
    secret_data = json.loads(response['SecretString'])
    return secret_data['password']

def handler(event, context):
    print(f"Event: {json.dumps(event)}")

    request_type = event['RequestType']
    user_pool_id = event['ResourceProperties']['UserPoolId']
    admin_email = event['ResourceProperties']['AdminEmail']
    secret_arn = event['ResourceProperties']['SecretArn']

    try:
        if request_type == 'Create':
            # Check if user already exists
            try:
                cognito.admin_get_user(
                    UserPoolId=user_pool_id,
                    Username=admin_email
                )
                # User exists
                print(f"Admin user {admin_email} already exists")
                cfnresponse.send(event, context, cfnresponse.SUCCESS, {
                    'AdminEmail': admin_email,
                    'Message': 'Admin user already exists'
                })
                return
            except cognito.exceptions.UserNotFoundException:
                # User doesn't exist, create it
                pass

            temp_password = get_admin_password(secret_arn)

            # Create admin user
            cognito.admin_create_user(
                UserPoolId=user_pool_id,
                Username=admin_email,
                UserAttributes=[
                    {'Name': 'email', 'Value': admin_email},
                    {'Name': 'email_verified', 'Value': 'true'},
                    {'Name': 'given_name', 'Value': 'System'},
                    {'Name': 'family_name', 'Value': 'Administrator'},
                ],
                TemporaryPassword=temp_password,
                MessageAction='SUPPRESS'  # Don't send email
            )

            # Set permanent password to avoid forcing password change
            cognito.admin_set_user_password(
                UserPoolId=user_pool_id,
                Username=admin_email,
                Password=temp_password,
                Permanent=False  # User must change on first login
            )

            # Add to Admin group
            try:
                cognito.admin_add_user_to_group(
                    UserPoolId=user_pool_id,
                    Username=admin_email,
                    GroupName='Admin'
                )
            except Exception as e:
                print(f"Error adding to group (may not exist yet): {e}")

            print(f"Admin user created: {admin_email} (password stored in Secrets Manager: {secret_arn})")

            cfnresponse.send(event, context, cfnresponse.SUCCESS, {
                'AdminEmail': admin_email,
                'Message': 'Admin user created successfully. Retrieve the temporary password from Secrets Manager.'
            })

        elif request_type == 'Update':
            # No update action needed
            cfnresponse.send(event, context, cfnresponse.SUCCESS, {
                'Message': 'No update required'
            })

        elif request_type == 'Delete':
            # Don't delete admin user on stack deletion
            cfnresponse.send(event, context, cfnresponse.SUCCESS, {
                'Message': 'Admin user retained (not deleted)'
            })

    except Exception as e:
        print(f"Error: {str(e)}")
        cfnresponse.send(event, context, cfnresponse.FAILED, {
            'Error': str(e)
        })
"""),
            handler="index.handler",
            timeout=Duration.seconds(60),
            log_retention=logs.RetentionDays.ONE_WEEK
        )

        # Grant Cognito permissions
        admin_init_lambda.add_to_role_policy(
            iam.PolicyStatement(
                effect=iam.Effect.ALLOW,
                actions=[
                    "cognito-idp:AdminCreateUser",
                    "cognito-idp:AdminSetUserPassword",
                    "cognito-idp:AdminAddUserToGroup",
                    "cognito-idp:AdminGetUser"
                ],
                resources=[user_pool.user_pool_arn]
            )
        )

        # Grant read-only access to the generated admin secret
        self.admin_secret.grant_read(admin_init_lambda)

        # Custom resource provider
        provider = cr.Provider(
            self, "AdminInitProvider",
            on_event_handler=admin_init_lambda,
            log_retention=logs.RetentionDays.ONE_WEEK
        )
        
        # Custom resource
        self.custom_resource = CustomResource(
            self, "AdminInitResource",
            service_token=provider.service_token,
            properties={
                "UserPoolId": user_pool.user_pool_id,
                "AdminEmail": self.admin_email,
                "SecretArn": self.admin_secret.secret_arn
            }
        )

        # Make custom resource depend on user pool and the generated secret
        self.custom_resource.node.add_dependency(user_pool)
        self.custom_resource.node.add_dependency(self.admin_secret)
