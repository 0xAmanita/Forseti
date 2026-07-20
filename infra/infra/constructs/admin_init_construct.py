"""
Admin User Initialization Construct
Creates the first admin user on stack deployment
"""

import json
from aws_cdk import (
    Duration,
    CustomResource,
    aws_lambda as _lambda,
    aws_iam as iam,
    aws_logs as logs,
    custom_resources as cr,
)
from constructs import Construct


class AdminInitConstruct(Construct):
    """
    Custom resource to initialize the first admin user.
    
    Creates an admin user with temporary password on first deployment.
    The admin email and initial password are output to CloudFormation.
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
        
        # Lambda function to handle custom resource
        admin_init_lambda = _lambda.Function(
            self, "AdminInitLambda",
            function_name="ph-tax-admin-init",
            runtime=_lambda.Runtime.PYTHON_3_11,
            code=_lambda.Code.from_inline("""
import json
import boto3
import cfnresponse
import secrets
import string

cognito = boto3.client('cognito-idp')

def generate_password():
    \"\"\"Generate a secure temporary password.\"\"\"
    chars = string.ascii_letters + string.digits + string.punctuation
    while True:
        password = ''.join(secrets.choice(chars) for _ in range(16))
        # Ensure password meets requirements
        if (any(c.islower() for c in password)
                and any(c.isupper() for c in password)
                and any(c.isdigit() for c in password)
                and any(c in string.punctuation for c in password)):
            return password

def handler(event, context):
    print(f"Event: {json.dumps(event)}")
    
    request_type = event['RequestType']
    user_pool_id = event['ResourceProperties']['UserPoolId']
    admin_email = event['ResourceProperties']['AdminEmail']
    
    try:
        if request_type == 'Create':
            # Generate temporary password
            temp_password = generate_password()
            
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
            
            # Create admin user
            response = cognito.admin_create_user(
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
            
            print(f"Admin user created: {admin_email}")
            print(f"Temporary password: {temp_password}")
            
            cfnresponse.send(event, context, cfnresponse.SUCCESS, {
                'AdminEmail': admin_email,
                'TemporaryPassword': temp_password,
                'Message': 'Admin user created successfully'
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
                "AdminEmail": self.admin_email
            }
        )
        
        # Make custom resource depend on user pool
        self.custom_resource.node.add_dependency(user_pool)
