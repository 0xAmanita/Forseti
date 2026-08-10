"""
Accounting Period Locking (TX-05) infra tests.

PeriodApiConstruct is deployed in its own CloudFormation stack,
PeriodApiStack, split out from the monolithic InfraStack once adding it
pushed InfraStack's resource count over AWS CloudFormation's hard
500-resources-per-stack limit (see infra/period_api_stack.py). This module
synthesizes a minimal "dependencies" stack providing just the Cognito user
pool and DynamoDB app_table that PeriodApiStack references cross-stack,
mirroring how app.py wires InfraStack -> PeriodApiStack in production - no
`cdk` CLI invocation, no AWS calls, so it runs as a normal pytest unit test.
"""

import aws_cdk as cdk
from aws_cdk import Stack
from aws_cdk.assertions import Match, Template
from constructs import Construct

from infra.constructs.cognito_construct import CognitoConstruct
from infra.constructs.database_construct import DatabaseConstruct
from infra.period_api_stack import PeriodApiStack


class _DependenciesStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cognito = CognitoConstruct(self, "Cognito")
        self.database = DatabaseConstruct(self, "Database")


def _synth_period_stack() -> Template:
    app = cdk.App()
    env = cdk.Environment(account="123456789012", region="ap-southeast-1")
    deps = _DependenciesStack(app, "TestDepsStack", env=env)
    stack = PeriodApiStack(
        app,
        "TestPeriodApiStack",
        user_pool=deps.cognito.user_pool,
        user_pool_client=deps.cognito.user_pool_client,
        app_table=deps.database.app_table,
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


def test_period_lambda_exists_with_app_table_env_and_no_audit_log_table():
    template = _synth_period_stack()

    functions = template.find_resources(
        "AWS::Lambda::Function",
        {"Properties": Match.object_like({"FunctionName": "ph-tax-period-service"})},
    )
    assert len(functions) == 1
    (function,) = functions.values()

    env_vars = function["Properties"]["Environment"]["Variables"]
    assert "APP_TABLE" in env_vars
    assert "AUDIT_LOG_TABLE" not in env_vars


def test_period_lambda_role_has_expected_dynamodb_actions_and_no_delete_or_scan():
    template = _synth_period_stack()

    role_logical_id = _find_role_logical_id_for_function(
        template, "ph-tax-period-service"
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
    assert {"dynamodb:TransactWriteItems", "dynamodb:BatchGetItem"}.issubset(
        granted_dynamodb_actions
    )
    assert "dynamodb:DeleteItem" not in granted_dynamodb_actions
    assert "dynamodb:Scan" not in granted_dynamodb_actions


def test_period_api_url_output_exists():
    template = _synth_period_stack()
    template.has_output("PeriodApiUrl", {})


def test_period_api_exposes_expected_resource_tree():
    template = _synth_period_stack()

    resource_id = _resolve_nested_resource(
        template, ["tax", "periods", "{period}", "lock"]
    )
    methods = _methods_for_resource_logical_id(template, resource_id)
    business_methods = [
        m for m in methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    assert len(business_methods) == 1
    assert business_methods[0]["Properties"]["HttpMethod"] == "POST"
    assert (
        business_methods[0]["Properties"]["AuthorizationType"] == "COGNITO_USER_POOLS"
    )

    unlock_resource_id = _resolve_nested_resource(
        template, ["tax", "periods", "{period}", "unlock"]
    )
    unlock_methods = _methods_for_resource_logical_id(template, unlock_resource_id)
    unlock_business_methods = [
        m for m in unlock_methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    assert len(unlock_business_methods) == 1
    assert unlock_business_methods[0]["Properties"]["HttpMethod"] == "POST"

    periods_resource_id = _resolve_nested_resource(template, ["tax", "periods"])
    periods_methods = _methods_for_resource_logical_id(template, periods_resource_id)
    periods_business_methods = [
        m for m in periods_methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    assert len(periods_business_methods) == 1
    assert periods_business_methods[0]["Properties"]["HttpMethod"] == "GET"


def test_period_api_stack_introduces_no_new_dynamodb_table():
    """
    PeriodApiStack only references the app_table passed in from InfraStack -
    it must never define a DynamoDB table of its own (AD-1/AD-2 in
    SPECIFICATIONS.md: period locking reuses the existing single table).
    """
    template = _synth_period_stack()
    tables = template.find_resources("AWS::DynamoDB::Table")
    assert tables == {}
