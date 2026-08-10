"""
Accounting Period Locking Stack (TX-05)

PeriodApiConstruct is deployed as its own CloudFormation stack rather than
folded into InfraStack: InfraStack already sits close to AWS CloudFormation's
hard 500-resources-per-stack ceiling (every microservice's own full REST API
- RestApi + Deployment + Stage + Authorizer + GatewayResponses + per-method
Resources/Permissions - adds roughly 30-40 resources), and adding the period
service's resources there pushed it over that limit. This stack depends on
InfraStack for its Cognito user pool and the shared app_table, passed in as
constructor arguments and wired cross-stack in app.py.
"""

import aws_cdk as cdk
from aws_cdk import Stack
from constructs import Construct

from infra.constructs.period_api_construct import PeriodApiConstruct


class PeriodApiStack(Stack):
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

        # Period API with its own Lambda and API Gateway, backed by the
        # shared single-table app_table (owned by InfraStack). Audit entries
        # also live in app_table (AUDITLOG#<period> / LOG#<timestamp>, via
        # GSI2/GSI3/GSI4) - no separate audit_log_table dependency, per
        # SPECIFICATIONS.md AD-6.
        self.period_api = PeriodApiConstruct(
            self,
            "PeriodApi",
            user_pool=user_pool,
            user_pool_client=user_pool_client,
            app_table=app_table,
        )

        cdk.CfnOutput(
            self,
            "PeriodApiUrl",
            value=self.period_api.api.url,
            description="Accounting Period Locking API Gateway URL",
        )
