"""
Admin User Initialization Construct
Creates the first admin user on stack deployment
"""

import json

from aws_cdk import (
    CustomResource,
    Duration,
    RemovalPolicy,
)
from aws_cdk import (
    aws_iam as iam,
)
from aws_cdk import (
    aws_lambda as _lambda,
)
from aws_cdk import (
    aws_logs as logs,
)
from aws_cdk import (
    aws_secretsmanager as secretsmanager,
)
from aws_cdk import (
    custom_resources as cr,
)
from constructs import Construct


class AdminInitConstruct(Construct):
    """
    Custom resource to initialize the first admin user.

    Creates an admin user with a temporary password on first deployment,
    and writes the matching DynamoDB user profile (role, permissions) so
    the admin can sign in through the app's normal login flow, which looks
    up profiles by email in DynamoDB rather than Cognito alone.
    The password itself is generated and stored in Secrets Manager - it is
    never written to a CloudFormation output, Lambda log, or custom
    resource attribute.
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        users_table,
        admin_email: str = "admin@company.com",
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        self.admin_email = admin_email

        # Secret holding the admin credentials. Secrets Manager generates the
        # password value itself (CDK/CloudFormation never sees the plaintext),
        # matching the Cognito password policy (12+ chars, mixed case, digit, symbol).
        self.admin_secret = secretsmanager.Secret(
            self,
            "AdminCredentialsSecret",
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

        # Admin Init Lambda Log Group
        admin_init_log_group = logs.LogGroup(
            self,
            "AdminInitLogGroup",
            log_group_name="/aws/lambda/ph-tax-admin-init",
            retention=logs.RetentionDays.ONE_WEEK,
            removal_policy=RemovalPolicy.DESTROY,
        )

        # Lambda function to handle custom resource
        admin_init_lambda = _lambda.Function(
            self,
            "AdminInitLambda",
            function_name="ph-tax-admin-init",
            runtime=_lambda.Runtime.PYTHON_3_11,
            code=_lambda.Code.from_inline("""
import json
import uuid
from datetime import datetime, timezone

import boto3
from boto3.dynamodb.conditions import Key
import cfnresponse

cognito = boto3.client('cognito-idp')
secretsmanager = boto3.client('secretsmanager')
dynamodb = boto3.resource('dynamodb')

def get_admin_password(secret_arn):
    \"\"\"Fetch the pre-generated admin password from Secrets Manager.\"\"\"
    response = secretsmanager.get_secret_value(SecretId=secret_arn)
    secret_data = json.loads(response['SecretString'])
    return secret_data['password']

def ensure_user_profile(users_table_name, admin_email):
    \"\"\"
    Backfill the DynamoDB user profile for the bootstrap admin if it's
    missing. Cognito is the source of truth for the login identity, but the
    app looks up user profiles (role, permissions) in DynamoDB by email, so
    the admin can't sign in through the normal flow without this row.
    \"\"\"
    table = dynamodb.Table(users_table_name)

    # Query GSI1 for single-table email lookup or EmailIndex fallback
    try:
        existing = table.query(
            IndexName='GSI1',
            KeyConditionExpression=Key('GSI1PK').eq(f'USER#EMAIL#{admin_email}'),
            Limit=1
        )
    except Exception:
        existing = table.query(
            IndexName='EmailIndex',
            KeyConditionExpression=Key('email').eq(admin_email),
            Limit=1
        )

    if existing.get('Items'):
        print(f"User profile already exists for {admin_email}")
        return

    now = datetime.now(timezone.utc).isoformat()
    user_id = str(uuid.uuid4())
    table.put_item(
        Item={
            'PK': f'USER#{user_id}',
            'SK': 'USER#METADATA',
            'entityType': 'USER',
            'GSI1PK': f'USER#EMAIL#{admin_email}',
            'GSI1SK': f'USER#{user_id}',
            'nameLower': 'system administrator',
            'userId': user_id,
            'email': admin_email,
            'cognitoUsername': admin_email,
            'firstName': 'System',
            'lastName': 'Administrator',
            'role': 'Admin',
            'status': 'FORCE_CHANGE_PASSWORD',
            'mfaEnabled': False,
            'permissions': ['*'],
            'createdAt': now,
            'createdBy': 'system-bootstrap',
        },
        ConditionExpression='attribute_not_exists(PK)'
    )
    print(f"User profile created for {admin_email}")

def handler(event, context):
    print(f"Event: {json.dumps(event)}")

    request_type = event['RequestType']
    user_pool_id = event['ResourceProperties']['UserPoolId']
    admin_email = event['ResourceProperties']['AdminEmail']
    secret_arn = event['ResourceProperties']['SecretArn']
    users_table_name = event['ResourceProperties']['UsersTableName']

    try:
        if request_type == 'Create':
            # Check if user already exists
            try:
                cognito.admin_get_user(
                    UserPoolId=user_pool_id,
                    Username=admin_email
                )
                # User exists in Cognito - still make sure the DynamoDB
                # profile row exists (e.g. re-run after a partial failure).
                print(f"Admin user {admin_email} already exists")
                ensure_user_profile(users_table_name, admin_email)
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

            # Create the matching DynamoDB user profile so the admin can be
            # looked up by email through the app's normal login flow.
            ensure_user_profile(users_table_name, admin_email)

            print(f"Admin user created: {admin_email} (password stored in Secrets Manager: {secret_arn})")

            cfnresponse.send(event, context, cfnresponse.SUCCESS, {
                'AdminEmail': admin_email,
                'Message': 'Admin user created successfully. Retrieve the temporary password from Secrets Manager.'
            })

        elif request_type == 'Update':
            # Backfill the DynamoDB profile in case this stack was deployed
            # before user-profile provisioning existed.
            ensure_user_profile(users_table_name, admin_email)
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
            log_group=admin_init_log_group,
        )

        # Grant Cognito permissions
        admin_init_lambda.add_to_role_policy(
            iam.PolicyStatement(
                effect=iam.Effect.ALLOW,
                actions=[
                    "cognito-idp:AdminCreateUser",
                    "cognito-idp:AdminSetUserPassword",
                    "cognito-idp:AdminAddUserToGroup",
                    "cognito-idp:AdminGetUser",
                ],
                resources=[user_pool.user_pool_arn],
            )
        )

        # Grant read-only access to the generated admin secret
        self.admin_secret.grant_read(admin_init_lambda)

        # Grant read/write access to the users table for profile backfill
        users_table.grant_read_write_data(admin_init_lambda)

        # Custom resource provider log group
        provider_log_group = logs.LogGroup(
            self,
            "AdminInitProviderLogGroup",
            log_group_name="/aws/lambda/ph-tax-admin-init-provider",
            retention=logs.RetentionDays.ONE_WEEK,
            removal_policy=RemovalPolicy.DESTROY,
        )

        # Custom resource provider
        provider = cr.Provider(
            self,
            "AdminInitProvider",
            on_event_handler=admin_init_lambda,
            log_group=provider_log_group,
        )

        # Custom resource
        self.custom_resource = CustomResource(
            self,
            "AdminInitResource",
            service_token=provider.service_token,
            properties={
                "UserPoolId": user_pool.user_pool_id,
                "AdminEmail": self.admin_email,
                "SecretArn": self.admin_secret.secret_arn,
                "UsersTableName": users_table.table_name,
            },
        )

        # Make custom resource depend on user pool, the generated secret, and the users table
        self.custom_resource.node.add_dependency(user_pool)
        self.custom_resource.node.add_dependency(self.admin_secret)
        self.custom_resource.node.add_dependency(users_table)
