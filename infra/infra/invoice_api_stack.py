"""
Invoice API Stack

InvoiceApiConstruct is deployed as its own CloudFormation stack rather than
folded into InfraStack, following the same reasoning as PeriodApiStack (TX-05):
InfraStack sits at/over AWS CloudFormation's hard 500-resources-per-stack
ceiling (every microservice's own full REST API - RestApi + Deployment + Stage
+ Authorizer + GatewayResponses + per-method Resources/Permissions - adds
roughly 30-40 resources, and the invoice service is the largest of them all).
Splitting it out keeps InfraStack under the limit and lets the invoice service
deploy independently. This stack depends on InfraStack for its Cognito user
pool, the shared app_table, the sales-invoice PDF bucket, and the shared
attachment bucket/table, passed in as constructor arguments and wired
cross-stack in app.py.
"""

import aws_cdk as cdk
from aws_cdk import Stack
from constructs import Construct

from infra.constructs.invoice_api_construct import InvoiceApiConstruct


class InvoiceApiStack(Stack):
    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        app_table,
        sales_invoice_pdf_bucket,
        attachments_table,
        attachments_bucket,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        self.invoice_api = InvoiceApiConstruct(
            self,
            "InvoiceApi",
            user_pool=user_pool,
            user_pool_client=user_pool_client,
            app_table=app_table,
            sales_invoice_pdf_bucket=sales_invoice_pdf_bucket,
            attachments_table=attachments_table,
            attachments_bucket=attachments_bucket,
        )

        cdk.CfnOutput(
            self,
            "InvoiceApiUrl",
            value=self.invoice_api.api.url,
            description="Invoice API Gateway URL",
        )
