"""
Retention / no-hard-delete assertions for the attachment infrastructure
(DS-03 Phase 5). These synthesize the stack in-process via aws_cdk's own
assertions API (no `cdk` CLI invocation, no AWS calls) so they can run as
a normal pytest unit test.
"""

import aws_cdk as cdk
from aws_cdk.assertions import Match, Template

from infra.infra_stack import InfraStack


def _synth_template() -> Template:
    app = cdk.App()
    stack = InfraStack(app, "TestStack")
    return Template.from_stack(stack)


def test_attachments_table_is_retained_with_no_ttl():
    template = _synth_template()

    template.has_resource(
        "AWS::DynamoDB::Table",
        {
            "DeletionPolicy": "Retain",
            "UpdateReplacePolicy": "Retain",
            "Properties": Match.object_like({"TableName": "ph-tax-attachments"}),
        },
    )

    tables = template.find_resources(
        "AWS::DynamoDB::Table",
        {"Properties": Match.object_like({"TableName": "ph-tax-attachments"})},
    )
    assert len(tables) == 1
    (table,) = tables.values()

    # No TimeToLiveSpecification: DynamoDB TTL performs a hard delete, which
    # this table must never do - retention is a floor, not an expiry.
    assert "TimeToLiveSpecification" not in table["Properties"]


def test_attachments_bucket_enforces_object_lock_and_never_expires():
    template = _synth_template()

    template.has_resource(
        "AWS::S3::Bucket",
        {
            "DeletionPolicy": "Retain",
            "UpdateReplacePolicy": "Retain",
            "Properties": Match.object_like({"BucketName": "ph-tax-attachments"}),
        },
    )

    template.has_resource_properties(
        "AWS::S3::Bucket",
        Match.object_like(
            {
                "BucketName": "ph-tax-attachments",
                "VersioningConfiguration": {"Status": "Enabled"},
                "ObjectLockEnabled": True,
                "ObjectLockConfiguration": Match.object_like(
                    {
                        "ObjectLockEnabled": "Enabled",
                        "Rule": Match.object_like(
                            {
                                "DefaultRetention": Match.object_like(
                                    {"Mode": "GOVERNANCE", "Days": 3650}
                                )
                            }
                        ),
                    }
                ),
            }
        ),
    )

    buckets = template.find_resources(
        "AWS::S3::Bucket",
        {"Properties": Match.object_like({"BucketName": "ph-tax-attachments"})},
    )
    assert len(buckets) == 1
    (bucket,) = buckets.values()

    # No lifecycle rule may expire/delete objects - only storage-class
    # transitions are allowed, per the "10-year retention is a floor" decision.
    lifecycle_rules = bucket["Properties"]["LifecycleConfiguration"]["Rules"]
    for rule in lifecycle_rules:
        assert "ExpirationInDays" not in rule
        assert "ExpirationDate" not in rule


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


def test_attachment_lambda_role_is_never_granted_delete_permissions():
    template = _synth_template()

    role_logical_id = _find_role_logical_id_for_function(
        template, "ph-tax-attachment-service"
    )
    statements = _policy_statements_for_role(template, role_logical_id)
    assert statements, "expected at least one IAM policy statement for the role"

    forbidden_actions = {
        "s3:DeleteObject",
        "s3:DeleteObject*",
        "s3:DeleteObjectVersion",
        "s3:BypassGovernanceRetention",
        "dynamodb:DeleteItem",
    }

    granted_actions: set = set()
    for statement in statements:
        actions = statement.get("Action")
        if actions is None:
            continue
        if isinstance(actions, str):
            actions = [actions]
        granted_actions.update(actions)

    overlap = granted_actions & forbidden_actions
    assert not overlap, (
        "attachment lambda role must never be granted delete permissions, "
        f"found: {overlap} (all granted actions: {sorted(granted_actions)})"
    )


def test_no_delete_endpoint_exposed_on_attachment_api():
    template = _synth_template()

    methods = template.find_resources("AWS::ApiGateway::Method")
    attachment_lambda_delete_methods = [
        m for m in methods.values() if m["Properties"].get("HttpMethod") == "DELETE"
    ]

    # No DELETE method should exist anywhere under the attachment API - the
    # ticket intentionally has no delete endpoint; removal is out of scope.
    assert attachment_lambda_delete_methods == []


def test_invoice_series_table_and_issuance_table_are_retained():
    template = _synth_template()

    template.has_resource(
        "AWS::DynamoDB::Table",
        {
            "DeletionPolicy": "Retain",
            "UpdateReplacePolicy": "Retain",
            "Properties": Match.object_like({"TableName": "ph-tax-invoice-series"}),
        },
    )

    template.has_resource(
        "AWS::DynamoDB::Table",
        {
            "DeletionPolicy": "Retain",
            "UpdateReplacePolicy": "Retain",
            "Properties": Match.object_like({"TableName": "ph-tax-invoice-issuance"}),
        },
    )


def test_invoice_series_lambda_role_has_no_delete_permissions():
    template = _synth_template()

    role_logical_id = _find_role_logical_id_for_function(
        template, "ph-tax-invoice-series-service"
    )
    statements = _policy_statements_for_role(template, role_logical_id)
    assert statements, "expected at least one IAM policy statement for invoice series role"

    forbidden_actions = {
        "dynamodb:DeleteItem",
    }

    granted_actions: set = set()
    for statement in statements:
        actions = statement.get("Action")
        if actions is None:
            continue
        if isinstance(actions, str):
            actions = [actions]
        granted_actions.update(actions)

    overlap = granted_actions & forbidden_actions
    assert not overlap, (
        "invoice series lambda role must never be granted DeleteItem, "
        f"found: {overlap}"
    )
