"""
Withholding Tax Worksheet Stack (TX-03)

WithholdingApiConstruct is deployed as its own CloudFormation stack rather
than folded into InfraStack: InfraStack already sits close to AWS
CloudFormation's hard 500-resources-per-stack ceiling (every microservice's
own full REST API - RestApi + Deployment + Stage + Authorizer +
GatewayResponses + per-method Resources/Permissions - adds roughly 30-40
resources), and PeriodApiStack already split out for exactly this reason
(see infra/period_api_stack.py). This stack depends on InfraStack for its
Cognito user pool and the shared app_table, passed in as constructor
arguments and wired cross-stack in app.py.
"""

import aws_cdk as cdk
from aws_cdk import Stack
from constructs import Construct

from infra.constructs.withholding_api_construct import WithholdingApiConstruct


class WithholdingApiStack(Stack):
    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        user_pool,
        user_pool_client,
        app_table,
        **kwargs,
    ) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Withholding API with its own Lambda and API Gateway, backed by the
        # shared single-table app_table (owned by InfraStack). Audit entries
        # also live in app_table (AUDITLOG#<worksheetId> / LOG#<timestamp>,
        # via GSI2/GSI3/GSI4) - no separate audit_log_table dependency, per
        # SPECIFICATIONS.md AD-6.
        self.withholding_api = WithholdingApiConstruct(
            self,
            "WithholdingApi",
            user_pool=user_pool,
            user_pool_client=user_pool_client,
            app_table=app_table,
        )

        cdk.CfnOutput(
            self,
            "WithholdingApiUrl",
            value=self.withholding_api.api.url,
            description="Withholding Tax Worksheet API Gateway URL",
        )
