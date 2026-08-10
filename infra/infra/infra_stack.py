"""
Philippine Tax Invoicing & Sales Management Application
Main Infrastructure Stack
"""

import os

import aws_cdk as cdk
from aws_cdk import Stack
from constructs import Construct

from infra.constructs.admin_init_construct import AdminInitConstruct
from infra.constructs.attachment_api_construct import AttachmentApiConstruct
from infra.constructs.attachment_storage_construct import AttachmentStorageConstruct
from infra.constructs.auth_api_construct import AuthApiConstruct
from infra.constructs.cognito_construct import CognitoConstruct
from infra.constructs.customer_api_construct import CustomerApiConstruct
from infra.constructs.database_construct import DatabaseConstruct
from infra.constructs.invoice_api_construct import InvoiceApiConstruct
from infra.constructs.invoice_series_api_construct import InvoiceSeriesApiConstruct
from infra.constructs.profile_api_construct import ProfileApiConstruct
from infra.constructs.sales_invoice_pdf_storage_construct import (
    SalesInvoicePdfStorageConstruct,
)
from infra.constructs.supplier_api_construct import SupplierApiConstruct
from infra.constructs.tax_rate_api_construct import TaxRateApiConstruct


class InfraStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # ====================================================================
        # AUTHENTICATION INFRASTRUCTURE
        # ====================================================================

        # Session/token validity is configurable per deployment via CDK context
        # (cdk.json "context", or `cdk deploy -c key=value`) with environment
        # variables as a fallback for pipelines that don't pass context flags.
        access_token_validity_minutes = self._resolve_int_setting(
            "cognitoAccessTokenValidityMinutes",
            "COGNITO_ACCESS_TOKEN_VALIDITY_MINUTES",
            60,
        )
        id_token_validity_minutes = self._resolve_int_setting(
            "cognitoIdTokenValidityMinutes", "COGNITO_ID_TOKEN_VALIDITY_MINUTES", 60
        )
        refresh_token_validity_days = self._resolve_int_setting(
            "cognitoRefreshTokenValidityDays", "COGNITO_REFRESH_TOKEN_VALIDITY_DAYS", 30
        )

        # 1. Cognito User Pool with RBAC groups
        cognito = CognitoConstruct(
            self,
            "Cognito",
            access_token_validity_minutes=access_token_validity_minutes,
            id_token_validity_minutes=id_token_validity_minutes,
            refresh_token_validity_days=refresh_token_validity_days,
        )

        # 2. DynamoDB tables for users, audit logs, series, and issuances
        database = DatabaseConstruct(self, "Database")

        # 3. Auth API with Lambda and API Gateway
        auth_api = AuthApiConstruct(
            self,
            "AuthApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            users_table=database.users_table,
            audit_log_table=database.audit_log_table,
        )

        # 4. Initialize first admin user
        admin_init = AdminInitConstruct(
            self,
            "AdminInit",
            user_pool=cognito.user_pool,
            users_table=database.users_table,
            admin_email="admin@company.com",  # Change this to actual admin email
        )
        # Ensure admin group is created before initializing admin user
        admin_init.custom_resource.node.add_dependency(cognito.admin_group)

        # ====================================================================
        # ATTACHMENT INFRASTRUCTURE (DS-03)
        # ====================================================================

        # 5. S3 bucket for attachment file bytes
        attachment_storage = AttachmentStorageConstruct(self, "AttachmentStorage")

        # 6. Attachment API with its own Lambda and API Gateway
        attachment_api = AttachmentApiConstruct(
            self,
            "AttachmentApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            attachments_table=database.attachments_table,
            attachments_bucket=attachment_storage.bucket,
            audit_log_table=database.audit_log_table,
        )

        # ====================================================================
        # PROFILE INFRASTRUCTURE
        # ====================================================================

        # 7. Profile API with its own Lambda and API Gateway
        profile_api = ProfileApiConstruct(
            self,
            "ProfileApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            profiles_table=database.app_table,
            audit_log_table=database.audit_log_table,
        )

        # ====================================================================
        # TAX RATE INFRASTRUCTURE (CP-03)
        # ====================================================================

        # 7. Tax Rate API with its own Lambda and API Gateway, backed by the
        #    shared single-table app_table (TaxRates is its only occupant
        #    for now)
        tax_rate_api = TaxRateApiConstruct(
            self,
            "TaxRateApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            app_table=database.app_table,
            audit_log_table=database.audit_log_table,
        )

        # ====================================================================
        # CUSTOMER MASTER DATA INFRASTRUCTURE (MD-01)
        # ====================================================================

        # 8. Customer API with its own Lambda and API Gateway, backed by the
        #    shared single-table app_table (Customers alongside TaxRates)
        customer_api = CustomerApiConstruct(
            self,
            "CustomerApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            app_table=database.app_table,
            audit_log_table=database.audit_log_table,
        )

        # ====================================================================
        # SALES INVOICE PDF INFRASTRUCTURE (SI-08)
        # ====================================================================

        # S3 bucket for generated sales invoice PDFs. Instantiated before
        # InvoiceApiConstruct since that construct needs the bucket reference
        # to wire up its Lambda's env var and IAM grants.
        sales_invoice_pdf_storage = SalesInvoicePdfStorageConstruct(
            self, "SalesInvoicePdfStorage"
        )

        # ====================================================================
        # INVOICE INFRASTRUCTURE
        # ====================================================================

        # 8. Invoice API with its own Lambda and API Gateway, backed by the
        #    shared single-table app_table alongside TaxRates. Invoice items
        #    use PK/SK = "INVOICE#<invoiceId>" and query by status via GSI1.
        #    Audit log entries also live in app_table (AUDITLOG#<entityId> /
        #    LOG#<timestamp>, via GSI2/GSI3/GSI4) - no separate audit_log_table
        #    dependency for this service, per SPECIFICATIONS.md Section 4.
        invoice_api = InvoiceApiConstruct(
            self,
            "InvoiceApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            app_table=database.app_table,
            sales_invoice_pdf_bucket=sales_invoice_pdf_storage.bucket,
            attachments_table=database.attachments_table,
            attachments_bucket=attachment_storage.bucket,
        )

        # ====================================================================
        # INVOICE SERIES INFRASTRUCTURE (CP-02 / SI-01)
        # ====================================================================

        # 7. Invoice Series API with its own Lambda and API Gateway
        invoice_series_api = InvoiceSeriesApiConstruct(
            self,
            "InvoiceSeriesApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            invoice_series_table=database.invoice_series_table,
            invoice_issuance_table=database.invoice_issuance_table,
            audit_log_table=database.audit_log_table,
        )

        # ====================================================================
        # SUPPLIER MASTER DATA INFRASTRUCTURE (MD-02-BE)
        # ====================================================================

        supplier_api = SupplierApiConstruct(
            self,
            "SupplierApi",
            user_pool=cognito.user_pool,
            user_pool_client=cognito.user_pool_client,
            app_table=database.app_table,
            audit_log_table=database.audit_log_table,
        )

        # Exposed for cross-stack wiring: PeriodApiStack (TX-05) is deployed
        # as a separate CloudFormation stack (see app.py) because adding its
        # resources here would push this stack over CloudFormation's hard
        # 500-resources-per-stack ceiling - every microservice's own full
        # REST API (RestApi + Deployment + Stage + Authorizer +
        # GatewayResponses + per-method Resources/Permissions) adds ~30-40
        # resources, and this stack was already close to the ceiling.
        self.user_pool = cognito.user_pool
        self.user_pool_client = cognito.user_pool_client
        self.app_table = database.app_table

        # ====================================================================
        # CLOUDFORMATION OUTPUTS
        # ====================================================================

        # Authentication outputs
        cdk.CfnOutput(
            self,
            "UserPoolId",
            value=cognito.user_pool.user_pool_id,
            description="Cognito User Pool ID",
        )

        cdk.CfnOutput(
            self,
            "UserPoolClientId",
            value=cognito.user_pool_client.user_pool_client_id,
            description="Cognito User Pool Client ID",
        )

        cdk.CfnOutput(
            self,
            "AuthApiUrl",
            value=auth_api.api.url,
            description="Authentication API Gateway URL",
        )

        cdk.CfnOutput(
            self,
            "UsersTableName",
            value=database.users_table.table_name,
            description="Users DynamoDB Table Name",
        )

        cdk.CfnOutput(
            self,
            "AuditLogTableName",
            value=database.audit_log_table.table_name,
            description="Audit Log DynamoDB Table Name",
        )

        cdk.CfnOutput(
            self,
            "AdminEmail",
            value=admin_init.admin_email,
            description="Initial Admin User Email",
        )

        cdk.CfnOutput(
            self,
            "AdminCredentialsSecretArn",
            value=admin_init.admin_secret.secret_arn,
            description=(
                "Secrets Manager ARN holding the initial admin temporary password. "
                "Retrieve it via `aws secretsmanager get-secret-value` (never printed to CFN outputs/logs)."
            ),
        )

        # Attachment outputs
        cdk.CfnOutput(
            self,
            "AttachmentApiUrl",
            value=attachment_api.api.url,
            description="Attachment API Gateway URL",
        )

        cdk.CfnOutput(
            self,
            "AttachmentsTableName",
            value=database.attachments_table.table_name,
            description="Attachments DynamoDB Table Name",
        )

        cdk.CfnOutput(
            self,
            "AttachmentsBucketName",
            value=attachment_storage.bucket.bucket_name,
            description="Attachments S3 Bucket Name",
        )

        # Profile outputs
        cdk.CfnOutput(
            self,
            "ProfileApiUrl",
            value=profile_api.api.url,
            description="Profile API Gateway URL",
        )

        cdk.CfnOutput(
            self,
            "ProfilesTableName",
            value=database.app_table.table_name,
            description="Profiles DynamoDB Table Name",
        )

        # Tax rate outputs
        cdk.CfnOutput(
            self,
            "TaxRateApiUrl",
            value=tax_rate_api.api.url,
            description="Tax Rate API Gateway URL",
        )

        # Invoice outputs
        cdk.CfnOutput(
            self,
            "InvoiceApiUrl",
            value=invoice_api.api.url,
            description="Invoice API Gateway URL",
        )

        cdk.CfnOutput(
            self,
            "AppTableName",
            value=database.app_table.table_name,
            description="Shared single-table DynamoDB table name (houses TaxRates and Customers)",
        )

        cdk.CfnOutput(
            self,
            "SalesInvoicePdfBucketName",
            value=sales_invoice_pdf_storage.bucket.bucket_name,
            description="Sales Invoice PDF S3 Bucket Name",
        )

        # Customer outputs
        cdk.CfnOutput(
            self,
            "CustomerApiUrl",
            value=customer_api.api.url,
            description="Customer API Gateway URL",
        )

        # Supplier outputs
        cdk.CfnOutput(
            self,
            "SupplierApiUrl",
            value=supplier_api.api.url,
            description="Supplier Master Data API Gateway URL",
        )

        # Invoice Series outputs
        cdk.CfnOutput(
            self,
            "InvoiceSeriesApiUrl",
            value=invoice_series_api.api.url,
            description="Invoice Series API Gateway URL",
        )

        cdk.CfnOutput(
            self,
            "InvoiceSeriesTableName",
            value=database.invoice_series_table.table_name,
            description="Invoice Series DynamoDB Table Name",
        )

        cdk.CfnOutput(
            self,
            "InvoiceIssuanceTableName",
            value=database.invoice_issuance_table.table_name,
            description="Invoice Issuance DynamoDB Table Name",
        )

    def _resolve_int_setting(self, context_key: str, env_var: str, default: int) -> int:
        """
        Resolve a configurable integer setting with precedence:
        CDK context (cdk.json "context" or `cdk deploy -c key=value`) > env var > default.
        """
        context_value = self.node.try_get_context(context_key)
        if context_value is not None:
            return int(context_value)

        env_value = os.environ.get(env_var)
        if env_value is not None:
            return int(env_value)

        return default
