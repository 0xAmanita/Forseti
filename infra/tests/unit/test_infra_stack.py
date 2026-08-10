"""
Retention / no-hard-delete assertions for the attachment infrastructure
(DS-03 Phase 5), plus table/API shape assertions for the configurable tax
rate infrastructure (CP-03 Phase 4). These synthesize the stack in-process
via aws_cdk's own assertions API (no `cdk` CLI invocation, no AWS calls) so
they can run as a normal pytest unit test.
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
        m
        for m in methods.values()
        if m["Properties"].get("HttpMethod") == "DELETE"
        and "Attachment" in str(m.get("Properties", {}))
    ]

    # No DELETE method should exist anywhere under the attachment API - the
    # ticket intentionally has no delete endpoint; removal is out of scope.
    assert attachment_lambda_delete_methods == []


# ---------------------------------------------------------------------------
# Configurable Tax Rate Table (CP-03)
# ---------------------------------------------------------------------------


def test_app_table_has_expected_key_schema_and_is_retained():
    template = _synth_template()

    template.has_resource(
        "AWS::DynamoDB::Table",
        {
            "DeletionPolicy": "Retain",
            "UpdateReplacePolicy": "Retain",
            "Properties": Match.object_like({"TableName": "ph-tax-table"}),
        },
    )

    tables = template.find_resources(
        "AWS::DynamoDB::Table",
        {"Properties": Match.object_like({"TableName": "ph-tax-table"})},
    )
    assert len(tables) == 1
    (table,) = tables.values()

    # Generic PK (partition) + SK (sort) - single-table design, so multiple
    # entity types can share this table without a schema change. TaxRate
    # items use PK="TAXRATE#<rateKey>", SK="RATE#<effectiveFrom>".
    key_types = {
        entry["AttributeName"]: entry["KeyType"]
        for entry in table["Properties"]["KeySchema"]
    }
    assert key_types == {"PK": "HASH", "SK": "RANGE"}

    assert table["Properties"]["BillingMode"] == "PAY_PER_REQUEST"
    assert (
        table["Properties"]["PointInTimeRecoverySpecification"][
            "PointInTimeRecoveryEnabled"
        ]
        is True
    )

    # TTL is enabled on the `ttl` attribute for AuditLog items (10-year
    # retention, migrated in from invoice-service - see SPECIFICATIONS.md
    # Section 4). TaxRate/Invoice items never set `ttl`, so DynamoDB TTL -
    # which only expires items that actually carry the attribute - leaves
    # them alone: old TaxRate versions stay closed (effectiveTo set), never
    # expired/deleted, so history stays resolvable indefinitely.
    assert table["Properties"]["TimeToLiveSpecification"] == {
        "AttributeName": "ttl",
        "Enabled": True,
    }


def test_app_table_has_four_gsis_for_invoice_series_status_and_audit_log_queries():
    """
    GSI1 is overloaded for Invoice Series slot lookups and Invoice status
    queries. GSI2/GSI3/GSI4 replace ph-tax-audit-log's EventTypeIndex/
    ActorIndex/ResourceIndex for the AuditLog items invoice-service now
    writes into this table (see SPECIFICATIONS.md Section 4).
    """
    template = _synth_template()

    tables = template.find_resources(
        "AWS::DynamoDB::Table",
        {"Properties": Match.object_like({"TableName": "ph-tax-table"})},
    )
    (table,) = tables.values()

    gsis = {
        gsi["IndexName"]: {
            entry["AttributeName"]: entry["KeyType"] for entry in gsi["KeySchema"]
        }
        for gsi in table["Properties"]["GlobalSecondaryIndexes"]
    }

    assert {"GSI1", "GSI2", "GSI3", "GSI4"}.issubset(gsis.keys())
    for index_name in ("GSI1", "GSI2", "GSI3", "GSI4"):
        assert gsis[index_name] == {
            f"{index_name}PK": "HASH",
            f"{index_name}SK": "RANGE",
        }


def test_other_tables_remain_unaffected_by_single_table_migration():
    """
    CP-03's single-table migration is scoped to TaxRates only - Users,
    AuditLog, and Attachments must still be their own separate tables,
    untouched. A future ticket may fold them into ph-tax-table too.
    """
    template = _synth_template()

    for table_name in ("ph-tax-users", "ph-tax-audit-log", "ph-tax-attachments"):
        tables = template.find_resources(
            "AWS::DynamoDB::Table",
            {"Properties": Match.object_like({"TableName": table_name})},
        )
        assert len(tables) == 1, f"expected {table_name} to still exist unchanged"


def test_tax_rate_lambda_role_is_never_granted_delete_permissions():
    template = _synth_template()

    role_logical_id = _find_role_logical_id_for_function(
        template, "ph-tax-tax-rate-service"
    )
    statements = _policy_statements_for_role(template, role_logical_id)
    assert statements, "expected at least one IAM policy statement for the role"

    forbidden_actions = {"dynamodb:DeleteItem"}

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
        "tax rate lambda role must never be granted delete permissions, "
        f"found: {overlap} (all granted actions: {sorted(granted_actions)})"
    )


def _methods_for_resource_path_part(template: Template, path_part: str) -> list:
    resources = template.find_resources(
        "AWS::ApiGateway::Resource",
        {"Properties": Match.object_like({"PathPart": path_part})},
    )
    assert len(resources) == 1, f"expected exactly one resource with path {path_part}"
    (resource_logical_id,) = resources.keys()

    methods = template.find_resources("AWS::ApiGateway::Method")
    return [
        m
        for m in methods.values()
        if m["Properties"].get("ResourceId", {}).get("Ref") == resource_logical_id
    ]


def test_tax_rate_api_exposes_exactly_get_and_post_on_tax_rates_resource():
    template = _synth_template()

    methods = _methods_for_resource_path_part(template, "tax-rates")
    http_methods = {m["Properties"]["HttpMethod"] for m in methods}

    # OPTIONS is CDK's auto-added CORS preflight method, not a real endpoint.
    assert http_methods == {"GET", "POST", "OPTIONS"}


def test_tax_rates_methods_require_cognito_authorization():
    template = _synth_template()

    methods = _methods_for_resource_path_part(template, "tax-rates")
    business_methods = [
        m for m in methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    assert len(business_methods) == 2

    for method in business_methods:
        assert method["Properties"]["AuthorizationType"] == "COGNITO_USER_POOLS"

    # The CORS preflight OPTIONS method is intentionally unauthenticated -
    # browsers never attach credentials to a preflight request.
    (options_method,) = [
        m for m in methods if m["Properties"]["HttpMethod"] == "OPTIONS"
    ]
    assert options_method["Properties"]["AuthorizationType"] == "NONE"


# ---------------------------------------------------------------------------
# Customer Master Data (MD-01)
# ---------------------------------------------------------------------------


def test_app_table_has_customer_gsis():
    template = _synth_template()

    tables = template.find_resources(
        "AWS::DynamoDB::Table",
        {"Properties": Match.object_like({"TableName": "ph-tax-table"})},
    )
    assert len(tables) == 1
    (table,) = tables.values()

    gsis = {
        gsi["IndexName"]: gsi
        for gsi in table["Properties"].get("GlobalSecondaryIndexes", [])
    }
    assert {"EntityNameIndex", "MissingTinIndex"}.issubset(gsis.keys())

    # EntityNameIndex: PK=entityType, SK=nameLower - name-prefix search and
    # name-sorted listing, reusable by any future entity type that also
    # sets nameLower.
    entity_name_keys = {
        entry["AttributeName"]: entry["KeyType"]
        for entry in gsis["EntityNameIndex"]["KeySchema"]
    }
    assert entity_name_keys == {"entityType": "HASH", "nameLower": "RANGE"}

    # MissingTinIndex: PK=missingTinFlag (sparse), SK=nameLower - "which
    # items of this type are missing a TIN".
    missing_tin_keys = {
        entry["AttributeName"]: entry["KeyType"]
        for entry in gsis["MissingTinIndex"]["KeySchema"]
    }
    assert missing_tin_keys == {"missingTinFlag": "HASH", "nameLower": "RANGE"}

    for gsi in gsis.values():
        assert gsi["Projection"]["ProjectionType"] == "ALL"


def test_customer_lambda_role_is_never_granted_delete_permissions():
    template = _synth_template()

    role_logical_id = _find_role_logical_id_for_function(
        template, "ph-tax-customer-service"
    )
    statements = _policy_statements_for_role(template, role_logical_id)
    assert statements, "expected at least one IAM policy statement for the role"

    forbidden_actions = {"dynamodb:DeleteItem"}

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
        "customer lambda role must never be granted delete permissions, "
        f"found: {overlap} (all granted actions: {sorted(granted_actions)})"
    )


def test_invoice_series_table_and_issuance_table_are_retained():
    template = _synth_template()

    template.has_resource(
        "AWS::DynamoDB::Table",
        {
            "DeletionPolicy": "Retain",
            "UpdateReplacePolicy": "Retain",
            "Properties": Match.object_like({"TableName": "ph-tax-table"}),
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


def test_invoice_series_lambda_role_has_delete_permissions():
    template = _synth_template()

    role_logical_id = _find_role_logical_id_for_function(
        template, "ph-tax-invoice-series-service"
    )
    statements = _policy_statements_for_role(template, role_logical_id)
    assert statements, (
        "expected at least one IAM policy statement for invoice series role"
    )

    granted_actions: set = set()
    for statement in statements:
        actions = statement.get("Action")
        if actions is None:
            continue
        if isinstance(actions, str):
            actions = [actions]
        granted_actions.update(actions)

    assert "dynamodb:DeleteItem" in granted_actions, (
        "invoice series lambda role must be granted DeleteItem for deleting draft series"
    )


def test_customer_api_exposes_exactly_get_and_post_on_customers_resource():
    template = _synth_template()

    methods = _methods_for_resource_path_part(template, "customers")
    http_methods = {m["Properties"]["HttpMethod"] for m in methods}

    # OPTIONS is CDK's auto-added CORS preflight method, not a real endpoint.
    assert http_methods == {"GET", "POST", "OPTIONS"}


def test_customer_id_resource_exposes_exactly_get_and_patch():
    template = _synth_template()

    methods = _methods_for_resource_path_part(template, "{customerId}")
    http_methods = {m["Properties"]["HttpMethod"] for m in methods}

    assert http_methods == {"GET", "PATCH", "OPTIONS"}


def test_customers_methods_require_cognito_authorization():
    template = _synth_template()

    methods = _methods_for_resource_path_part(
        template, "customers"
    ) + _methods_for_resource_path_part(template, "{customerId}")
    business_methods = [
        m for m in methods if m["Properties"]["HttpMethod"] != "OPTIONS"
    ]
    # POST/GET on /customers + GET/PATCH on /customers/{customerId}
    assert len(business_methods) == 4

    for method in business_methods:
        assert method["Properties"]["AuthorizationType"] == "COGNITO_USER_POOLS"

    # The CORS preflight OPTIONS methods are intentionally unauthenticated -
    # browsers never attach credentials to a preflight request.
    options_methods = [m for m in methods if m["Properties"]["HttpMethod"] == "OPTIONS"]
    assert len(options_methods) == 2
    for options_method in options_methods:
        assert options_method["Properties"]["AuthorizationType"] == "NONE"


# ---------------------------------------------------------------------------
# Invoice Status Lifecycle & AR Aging (SI-07)
# ---------------------------------------------------------------------------


def _resolve_nested_resource(template: Template, path_parts: list) -> str:
    """
    Resolve a chain of API Gateway PathParts (e.g. ["sales-invoices", "{id}",
    "issue"]) to the logical id of the final resource, walking down the
    parent chain one PathPart at a time. A bare PathPart lookup is not
    unique across the whole stack - e.g. "issue" also exists under
    invoice-series-service's /invoice-series/{seriesId}/issue, and "void"
    also exists under auth-service - so each step is scoped to the previous
    step's resource via ParentId.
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


def test_issue_and_void_resources_expose_exactly_one_post_method_each():
    template = _synth_template()

    for path_part in ("issue", "void"):
        resource_id = _resolve_nested_resource(
            template, ["sales-invoices", "{id}", path_part]
        )
        methods = _methods_for_resource_logical_id(template, resource_id)
        business_methods = [
            m for m in methods if m["Properties"]["HttpMethod"] != "OPTIONS"
        ]
        assert len(business_methods) == 1, (
            f"expected exactly one non-OPTIONS method on /sales-invoices/{{id}}/{path_part}"
        )
        assert business_methods[0]["Properties"]["HttpMethod"] == "POST"
        assert (
            business_methods[0]["Properties"]["AuthorizationType"]
            == "COGNITO_USER_POOLS"
        )


def test_ar_aging_resource_exposes_exactly_one_get_method():
    template = _synth_template()

    resource_id = _resolve_nested_resource(template, ["reports", "{proxy+}"])
    methods = _methods_for_resource_logical_id(template, resource_id)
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
    template = _synth_template()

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


def test_period_api_is_not_part_of_this_stack():
    """
    PeriodApiConstruct (TX-05) is deployed in its own stack, PeriodApiStack
    (see test_period_api_stack.py) - adding it here would push this stack
    over CloudFormation's hard 500-resources-per-stack ceiling. This is a
    regression guard against it being folded back in by accident.
    """
    template = _synth_template()

    functions = template.find_resources(
        "AWS::Lambda::Function",
        {"Properties": Match.object_like({"FunctionName": "ph-tax-period-service"})},
    )
    assert functions == {}
