"""
Invoice API (SI-07 / PI-*) infra tests.

InvoiceApiConstruct is deployed in its own CloudFormation stack,
InvoiceApiStack, split out from the monolithic InfraStack once adding it
pushed InfraStack's resource count over AWS CloudFormation's hard
500-resources-per-stack limit (see infra/invoice_api_stack.py). This module
synthesizes a minimal "dependencies" stack providing the Cognito user pool,
DynamoDB tables, and S3 buckets that InvoiceApiStack references cross-stack,
mirroring how app.py wires InfraStack -> InvoiceApiStack in production - no
`cdk` CLI invocation, no AWS calls, so it runs as a normal pytest unit test.
"""

import aws_cdk as cdk
from aws_cdk import Stack
from aws_cdk.assertions import Match, Template
from constructs import Construct

from infra.constructs.attachment_storage_construct import AttachmentStorageConstruct
from infra.constructs.cognito_construct import CognitoConstruct
from infra.constructs.database_construct import DatabaseConstruct
from infra.constructs.sales_invoice_pdf_storage_construct import (
    SalesInvoicePdfStorageConstruct,
)
from infra.invoice_api_stack import InvoiceApiStack


class _DependenciesStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cognito = CognitoConstruct(self, "Cognito")
        self.database = DatabaseConstruct(self, "Database")
        self.sales_invoice_pdf_storage = SalesInvoicePdfStorageConstruct(
            self, "SalesInvoicePdfStorage"
        )
        self.attachment_storage = AttachmentStorageConstruct(self, "AttachmentStorage")


def _synth_invoice_stack() -> Template:
    app = cdk.App()
    env = cdk.Environment(account="123456789012", region="ap-southeast-1")
    deps = _DependenciesStack(app, "TestDepsStack", env=env)
    stack = InvoiceApiStack(
        app,
        "TestInvoiceApiStack",
        user_pool=deps.cognito.user_pool,
        user_pool_client=deps.cognito.user_pool_client,
        app_table=deps.database.app_table,
        sales_invoice_pdf_bucket=deps.sales_invoice_pdf_storage.bucket,
        attachments_table=deps.database.attachments_table,
        attachments_bucket=deps.attachment_storage.bucket,
        env=env,
    )
    return Template.from_stack(stack)


def _find_role_logical_id_for_function(template: Template, function_name: str) -> str:
    functions = template.find_resources(
        "AWS::Lambda::Function",
        {"Properties": Match.object_like({"FunctionName": function_name})},
    )
    assert len(functions) == 1, f"expected exactly one function named {function_name}"
    (function,) = functions.values()
    return function["Properties"]["Role"]["Fn::GetAtt"][0]


def _policy_statements_for_role(template: Template, role_logical_id: str) -> list:
    policies = template.find_resources("AWS::IAM::Policy")
    statements = []

    for policy in policies.values():
        roles = policy["Properties"].get("Roles", [])
        attached = any(
            isinstance(role_ref, dict) and role_ref.get("Ref") == role_logical_id
            for role_ref in roles
        )
        if attached:
            statements.extend(policy["Properties"]["PolicyDocument"]["Statement"])

    return statements


def _resolve_nested_resource(template: Template, path_parts: list) -> str:
    """
    Resolve a chain of API Gateway PathParts (e.g. ["sales-invoices",
    "{proxy+}"]) to the logical id of the final resource, walking down the
    parent chain one PathPart at a time. A bare PathPart lookup is not unique
    across the stack - every top-level resource has a "{proxy+}" child - so
    each step is scoped to the previous step's resource via ParentId.
    """
    resources = template.find_resources("AWS::ApiGateway::Resource")
    parent_id = None
    resource_logical_id = None
    for path_part in path_parts:
        matches = [
            logical_id
            for logical_id, r in resources.items()
            if r["Properties"].get("PathPart") == path_part
            and (
                parent_id is None
                or r["Properties"].get("ParentId", {}).get("Ref") == parent_id
            )
        ]
        assert len(matches) == 1, (
            f"expected exactly one resource with PathPart={path_part!r} "
            f"under parent {parent_id!r}, found {len(matches)}"
        )
        (resource_logical_id,) = matches
        parent_id = resource_logical_id
    return resource_logical_id


def _methods_for_resource_logical_id(
    template: Template, resource_logical_id: str
) -> list:
    methods = template.find_resources("AWS::ApiGateway::Method")
    return [
        m
        for m in methods.values()
        if m["Properties"].get("ResourceId", {}).get("Ref") == resource_logical_id
    ]


def test_invoice_api_url_output_exists():
    template = _synth_invoice_stack()
    template.has_output("InvoiceApiUrl", {})


def test_sales_invoices_proxy_serves_issue_and_void_with_authorized_any_method():
    """
    SI-07 (issue/void) routes are served by the Hono Lambda through the greedy
    ANY proxy on /sales-invoices/{proxy+} - see invoice_api_construct.py for
    why per-route API Gateway methods were collapsed into one ANY proxy per
    top-level resource. The proxy is the only method on the catch-all and is
    Cognito-authorized; the Lambda itself enforces the exact POST /issue and
    POST /void contract.
    """
    template = _synth_invoice_stack()

    proxy_id = _resolve_nested_resource(template, ["sales-invoices", "{proxy+}"])
    methods = _methods_for_resource_logical_id(template, proxy_id)
    business_methods = [
        m for m in methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    assert len(business_methods) == 1
    assert business_methods[0]["Properties"]["HttpMethod"] == "ANY"
    assert (
        business_methods[0]["Properties"]["AuthorizationType"] == "COGNITO_USER_POOLS"
    )

    collection_id = _resolve_nested_resource(template, ["sales-invoices"])
    collection_methods = _methods_for_resource_logical_id(template, collection_id)
    collection_business_methods = [
        m for m in collection_methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    assert {m["Properties"]["HttpMethod"] for m in collection_business_methods} == {
        "POST",
        "GET",
    }
    for method in collection_business_methods:
        assert method["Properties"]["AuthorizationType"] == "COGNITO_USER_POOLS"


def test_ar_aging_proxy_exposes_exactly_one_authorized_any_method():
    """
    AR aging is served by the Hono Lambda through the greedy ANY proxy on
    /reports/{proxy+} (RP-* tickets), mirroring the issue/void pattern. The
    proxy is the only method on the catch-all and is Cognito-authorized.
    """
    template = _synth_invoice_stack()

    proxy_id = _resolve_nested_resource(template, ["reports", "{proxy+}"])
    methods = _methods_for_resource_logical_id(template, proxy_id)
    business_methods = [
        m for m in methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    assert len(business_methods) == 1
    assert business_methods[0]["Properties"]["HttpMethod"] == "ANY"
    assert (
        business_methods[0]["Properties"]["AuthorizationType"] == "COGNITO_USER_POOLS"
    )


def test_invoice_lambda_role_grants_no_new_dynamodb_actions_for_si_07():
    """
    SI-07 only adds new API Gateway routes (issue/void/ar-aging) backed by
    the same existing invoice Lambda - it introduces no new DynamoDB access
    pattern, so the DynamoDB grant set must be exactly what it was before
    this ticket: no DeleteItem, and nothing beyond the five actions the
    Lambda already had, plus BatchGetItem added later by TX-05 (period-lock
    enforcement guard). Non-DynamoDB actions (e.g. X-Ray tracing, already
    enabled via `tracing=ACTIVE`) are out of scope for this check.
    """
    template = _synth_invoice_stack()

    role_logical_id = _find_role_logical_id_for_function(
        template, "ph-tax-invoice-service"
    )
    statements = _policy_statements_for_role(template, role_logical_id)
    assert statements, "expected at least one IAM policy statement for the role"

    granted_actions: set = set()
    for statement in statements:
        actions = statement.get("Action")
        if actions is None:
            continue
        if isinstance(actions, str):
            actions = [actions]
        granted_actions.update(actions)

    granted_dynamodb_actions = {a for a in granted_actions if a.startswith("dynamodb:")}
    expected_dynamodb_actions = {
        "dynamodb:GetItem",
        "dynamodb:BatchGetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:Query",
        "dynamodb:Scan",
        "dynamodb:TransactWriteItems",
    }
    assert granted_dynamodb_actions == expected_dynamodb_actions, (
        "invoice lambda role's dynamodb actions changed unexpectedly, "
        f"found: {sorted(granted_dynamodb_actions)}"
    )


def test_invoice_api_stack_introduces_no_new_dynamodb_table():
    """
    InvoiceApiStack only references the app_table/attachments_table passed in
    from InfraStack - it must never define a DynamoDB table of its own.
    """
    template = _synth_invoice_stack()
    tables = template.find_resources("AWS::DynamoDB::Table")
    assert tables == {}
