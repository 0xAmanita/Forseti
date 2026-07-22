"""
Cognito Construct for Authentication and Authorization
Implements AWS Cognito User Pool with RBAC groups
"""

from aws_cdk import (
    Duration,
    RemovalPolicy,
    aws_cognito as cognito,
)
from constructs import Construct


class CognitoConstruct(Construct):
    """
    AWS Cognito User Pool for authentication with RBAC groups.

    Features:
    - Email-based sign-in (no username)
    - Strong password policy (12+ chars, complexity)
    - Mandatory MFA (TOTP)
    - Configurable token/session validity
    - Custom attributes (employee_id, department, created_by)
    - 4 RBAC groups: Admin, Accountant, Encoder, ReadOnly
    - Advanced security mode for bot detection
    - Device tracking
    """

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        access_token_validity_minutes: int = 60,
        id_token_validity_minutes: int = 60,
        refresh_token_validity_days: int = 30,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)
        
        # User Pool
        self.user_pool = cognito.UserPool(
            self, "PHTaxUserPool",
            user_pool_name="ph-tax-app-users",
            self_sign_up_enabled=False,  # Admin-created users only
            sign_in_aliases=cognito.SignInAliases(
                email=True,
                username=False
            ),
            auto_verify=cognito.AutoVerifiedAttrs(email=True),
            standard_attributes=cognito.StandardAttributes(
                email=cognito.StandardAttribute(
                    required=True,
                    mutable=True
                ),
                given_name=cognito.StandardAttribute(
                    required=True,
                    mutable=True
                ),
                family_name=cognito.StandardAttribute(
                    required=True,
                    mutable=True
                )
            ),
            custom_attributes={
                "employee_id": cognito.StringAttribute(
                    min_len=1,
                    max_len=50,
                    mutable=False
                ),
                "department": cognito.StringAttribute(
                    min_len=1,
                    max_len=100,
                    mutable=True
                ),
                "created_by": cognito.StringAttribute(
                    min_len=1,
                    max_len=255,
                    mutable=False
                )
            },
            password_policy=cognito.PasswordPolicy(
                min_length=12,
                require_lowercase=True,
                require_uppercase=True,
                require_digits=True,
                require_symbols=True,
                temp_password_validity=Duration.days(3)
            ),
            mfa=cognito.Mfa.REQUIRED,  # TOTP MFA is mandatory for all users
            mfa_second_factor=cognito.MfaSecondFactor(
                sms=False,
                otp=True  # TOTP only
            ),
            account_recovery=cognito.AccountRecovery.EMAIL_ONLY,
            standard_threat_protection_mode=cognito.StandardThreatProtectionMode.FULL_FUNCTION,
            device_tracking=cognito.DeviceTracking(
                challenge_required_on_new_device=True,
                device_only_remembered_on_user_prompt=True
            ),
            removal_policy=RemovalPolicy.RETAIN,  # Protect user data
            user_invitation=cognito.UserInvitationConfig(
                email_subject="Welcome to PH Tax App - Account Created",
                email_body=(
                    "Hi {username},\n\n"
                    "An administrator has created an account for you in the "
                    "Philippine Tax Invoicing & Sales Management Application.\n\n"
                    "Your temporary password is: {####}\n\n"
                    "Please sign in and change your password immediately.\n\n"
                    "---\n"
                    "PH Tax App Team"
                )
            ),
            user_verification=cognito.UserVerificationConfig(
                email_subject="Verify your PH Tax App email",
                email_body="Your verification code is {####}",
                email_style=cognito.VerificationEmailStyle.CODE
            )
        )
        
        # User Pool Client
        self.user_pool_client = self.user_pool.add_client(
            "PHTaxAppClient",
            user_pool_client_name="ph-tax-web-app",
            auth_flows=cognito.AuthFlow(
                user_password=True,
                user_srp=True,
                admin_user_password=True,
                custom=True
            ),
            generate_secret=False,  # Public client (web app)
            access_token_validity=Duration.minutes(access_token_validity_minutes),
            id_token_validity=Duration.minutes(id_token_validity_minutes),
            refresh_token_validity=Duration.days(refresh_token_validity_days),
            prevent_user_existence_errors=True,
            supported_identity_providers=[
                cognito.UserPoolClientIdentityProvider.COGNITO
            ],
            read_attributes=cognito.ClientAttributes().with_standard_attributes(
                email=True,
                given_name=True,
                family_name=True,
                email_verified=True
            ).with_custom_attributes("employee_id", "department", "created_by"),
            write_attributes=cognito.ClientAttributes().with_standard_attributes(
                email=True,
                given_name=True,
                family_name=True
            )
        )
        
        # Cognito Groups (RBAC Roles)
        self.admin_group = cognito.CfnUserPoolGroup(
            self, "AdminGroup",
            user_pool_id=self.user_pool.user_pool_id,
            group_name="Admin",
            description="System administrators with full access to all resources and user management",
            precedence=1
        )
        
        self.accountant_group = cognito.CfnUserPoolGroup(
            self, "AccountantGroup",
            user_pool_id=self.user_pool.user_pool_id,
            group_name="Accountant",
            description="Accountants who can view all data, prepare returns, and lock periods",
            precedence=2
        )
        
        self.encoder_group = cognito.CfnUserPoolGroup(
            self, "EncoderGroup",
            user_pool_id=self.user_pool.user_pool_id,
            group_name="Encoder",
            description="Data entry staff with limited access to create and edit transactions",
            precedence=3
        )
        
        self.readonly_group = cognito.CfnUserPoolGroup(
            self, "ReadOnlyGroup",
            user_pool_id=self.user_pool.user_pool_id,
            group_name="ReadOnly",
            description="View-only access for observers and auditors",
            precedence=4
        )
