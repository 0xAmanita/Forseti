#!/usr/bin/env python3
import os

import aws_cdk as cdk
from infra.infra_stack import InfraStack
from infra.period_api_stack import PeriodApiStack
from infra.invoice_api_stack import InvoiceApiStack
from infra.withholding_api_stack import WithholdingApiStack

app = cdk.App()

# CloudFormationValidatePlugin flags Lambda's "TZ" environment variable as a
# reserved key (rule E3663). TZ is deliberately set to Asia/Manila on every
# service Lambda for BIR-compliant date/time handling; AWS::Lambda::Function
# has no separate TimeZone property, and AWS's own docs list overriding TZ
# via Environment.Variables as the supported way to control a Lambda's
# runtime timezone, so the warning is a false positive for this app.
cdk.Validations.of(app).acknowledge(
    cdk.Acknowledgment(
        id="CloudFormation-Validate::E3663",
        reason="TZ=Asia/Manila is intentional for BIR tax period date handling; "
        "Lambda has no dedicated TimeZone property, so this is the supported override.",
    )
)

# Account/Region-dependent features (cross-stack references, context
# lookups) require both stacks to share the same explicit environment - a
# stack synthesized as environment-agnostic can't be referenced by another
# stack cross-stack the way PeriodApiStack references InfraStack here.
env = cdk.Environment(
    account=os.getenv("CDK_DEFAULT_ACCOUNT"), region=os.getenv("CDK_DEFAULT_REGION")
)

main_stack = InfraStack(
    app,
    "PHTaxDevStack",
    description="Philippine Tax Invoicing & Sales Management App - Davao Dev Squad",
    env=env,
)

# Accounting Period Locking (TX-05) - its own stack; see period_api_stack.py
# for why it isn't folded into PHTaxDevStack directly.
period_api_stack = PeriodApiStack(
    app,
    "PHTaxPeriodApiStack",
    description="Accounting Period Locking API - Philippine Tax Invoicing App",
    user_pool=main_stack.user_pool,
    user_pool_client=main_stack.user_pool_client,
    app_table=main_stack.app_table,
    env=env,
)
period_api_stack.add_stack_dependency(main_stack)

# Invoice API (PI-01/SI-01/SI-02/SI-04/SI-05/SI-06/SI-08/RP-*/WT-*/PI-05) - its
# own stack; see invoice_api_stack.py for why it isn't folded into
# PHTaxDevStack (same 500-resource ceiling rationale as PeriodApiStack).
invoice_api_stack = InvoiceApiStack(
    app,
    "PHTaxInvoiceApiStack",
    description="Invoice API - Philippine Tax Invoicing App",
    user_pool=main_stack.user_pool,
    user_pool_client=main_stack.user_pool_client,
    app_table=main_stack.app_table,
    sales_invoice_pdf_bucket=main_stack.sales_invoice_pdf_bucket,
    attachments_table=main_stack.attachments_table,
    attachments_bucket=main_stack.attachments_bucket,
    env=env,
)
invoice_api_stack.add_stack_dependency(main_stack)

# Withholding Tax Worksheets (TX-03) - its own stack; see
# withholding_api_stack.py for why it isn't folded into PHTaxDevStack.
withholding_api_stack = WithholdingApiStack(
    app,
    "PHTaxWithholdingApiStack",
    description="Withholding Tax Worksheet API (BIR 0619-E / 1601-EQ) - Philippine Tax Invoicing App",
    user_pool=main_stack.user_pool,
    user_pool_client=main_stack.user_pool_client,
    app_table=main_stack.app_table,
    env=env,
)
withholding_api_stack.add_stack_dependency(main_stack)

app.synth()
