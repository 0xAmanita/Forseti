"""
Database Construct for User Profiles and Audit Logging
Implements DynamoDB tables with proper GSIs
"""

from aws_cdk import (
    RemovalPolicy,
)
from aws_cdk import (
    aws_dynamodb as dynamodb,
)
from constructs import Construct


class DatabaseConstruct(Construct):
    """
    DynamoDB tables for user profiles, audit logs, and attachments.

    Tables:
    - Users: Extended user profiles with role and permissions
    - AuditLog: Immutable event log with 10-year retention
    - Attachments: Metadata for uploaded files, referenced by any business
      entity (invoices, purchases, returns, etc.). Retained indefinitely -
      no `ttl` attribute, since DynamoDB TTL performs an actual delete and
      this table must never lose rows.
    - AppTable: Single-table design (CP-03). Generic PK/SK with an
      entity-type prefix per item, so multiple entity types can share this
      table without a schema change. Currently houses only TaxRates
      (versioned, effective-dated VAT / Percentage Tax / EWT ATC rates) -
      Users/AuditLog/Attachments stay in their own tables for now, but a
      future ticket may fold them into this table too. Old TaxRate
      versions are closed (effectiveTo set), never deleted, so historical
      transactions keep resolving to the rate that was active on their date.
    """

    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Users Table - Extended user profiles
        self.users_table = dynamodb.Table(
            self,
            "UsersTable",
            table_name="ph-tax-users",
            partition_key=dynamodb.Attribute(
                name="userId", type=dynamodb.AttributeType.STRING
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,  # Protect user data
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
            time_to_live_attribute="ttl",  # Optional: for soft-deleted users
        )

        # GSI for email lookups (unique constraint enforced in application)
        self.users_table.add_global_secondary_index(
            index_name="EmailIndex",
            partition_key=dynamodb.Attribute(
                name="email", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI for role-based queries
        self.users_table.add_global_secondary_index(
            index_name="RoleIndex",
            partition_key=dynamodb.Attribute(
                name="role", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="createdAt", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI for status-based queries
        self.users_table.add_global_secondary_index(
            index_name="StatusIndex",
            partition_key=dynamodb.Attribute(
                name="status", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="createdAt", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # Audit Log Table - Immutable event log
        self.audit_log_table = dynamodb.Table(
            self,
            "AuditLogTable",
            table_name="ph-tax-audit-log",
            partition_key=dynamodb.Attribute(
                name="entityId",  # userId, invoiceId, etc.
                type=dynamodb.AttributeType.STRING,
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp",  # ISO 8601 with milliseconds
                type=dynamodb.AttributeType.STRING,
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,  # Never delete audit logs
            stream=dynamodb.StreamViewType.NEW_IMAGE,  # For compliance reporting
            time_to_live_attribute="ttl",  # Optional: archive after 10 years
        )

        # GSI for event type queries (e.g., all USER_SIGN_IN events)
        self.audit_log_table.add_global_secondary_index(
            index_name="EventTypeIndex",
            partition_key=dynamodb.Attribute(
                name="eventType", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI for actor (who did it) queries
        self.audit_log_table.add_global_secondary_index(
            index_name="ActorIndex",
            partition_key=dynamodb.Attribute(
                name="actorId", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI for resource-based queries (e.g., all User modifications)
        self.audit_log_table.add_global_secondary_index(
            index_name="ResourceIndex",
            partition_key=dynamodb.Attribute(
                name="resource", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # Attachments Table - Generic attachment metadata for any business entity
        self.attachments_table = dynamodb.Table(
            self,
            "AttachmentsTable",
            table_name="ph-tax-attachments",
            partition_key=dynamodb.Attribute(
                name="attachmentId", type=dynamodb.AttributeType.STRING
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,  # 10-year retention floor - never delete
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
            # No time_to_live_attribute: TTL performs a hard delete, which
            # this table must never do (retention is a floor, not an expiry).
        )

        # GSI for entity-scoped queries: GET /attachments?entityType=&entityId=
        # entityKey is `${entityType}#${entityId}`, set by the application.
        self.attachments_table.add_global_secondary_index(
            index_name="EntityIndex",
            partition_key=dynamodb.Attribute(
                name="entityKey", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="createdAt", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI for status queries (e.g. finding stale PENDING uploads to clean up)
        self.attachments_table.add_global_secondary_index(
            index_name="StatusIndex",
            partition_key=dynamodb.Attribute(
                name="status", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="createdAt", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI for "my uploads" queries
        self.attachments_table.add_global_secondary_index(
            index_name="UploaderIndex",
            partition_key=dynamodb.Attribute(
                name="uploadedBy", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="createdAt", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # App Table - single-table design (CP-03). Generic PK/SK so more
        # entity types can share this table later without a schema change.
        # Currently the only occupant is TaxRates:
        #   PK = "TAXRATE#<rateKey>"     e.g. "TAXRATE#VAT", "TAXRATE#EWT#WC160"
        #   SK = "RATE#<effectiveFrom>"  e.g. "RATE#2024-01-01"
        # Domain fields (rateKey, effectiveFrom, effectiveTo, rate, ...) are
        # stored redundantly alongside PK/SK rather than parsed back out of
        # them - see SPECIFICATIONS.md for the full single-table contract.
        self.app_table = dynamodb.Table(
            self,
            "AppTable",
            table_name="ph-tax-table",
            partition_key=dynamodb.Attribute(
                name="PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(name="SK", type=dynamodb.AttributeType.STRING),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,  # Drives tax calculations - never lose it
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
            # No time_to_live_attribute: old TaxRate versions are closed
            # (effectiveTo set), never expired/deleted - history must stay
            # resolvable.
            #
            # No GSIs yet: TaxRates has zero secondary access patterns.
            # GSI1/GSI2/GSI3 are reserved slots for when other entities join
            # this table - Users' EmailIndex/RoleIndex/StatusIndex,
            # AuditLog's EventTypeIndex/ActorIndex/ResourceIndex, and
            # Attachments' EntityIndex/StatusIndex/UploaderIndex would each
            # need to be re-expressed as one of these three overloaded
            # indexes rather than inventing a new naming scheme.
        )

        # Invoice Series Table - BIR ATP/PTU/CAS sequence range registers (CP-02)
        self.invoice_series_table = dynamodb.Table(
            self,
            "InvoiceSeriesTable",
            table_name="ph-tax-invoice-series",
            partition_key=dynamodb.Attribute(
                name="PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="SK", type=dynamodb.AttributeType.STRING
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
        )

        # GSI1 for branch/document-type slot query and range overlap enforcement
        # GSI1PK: COMPANY#{companyId}#BRANCH#{branchCode}#DOC#{documentType}
        # GSI1SK: RANGESTART#{rangeStart zero-padded 12 digits}
        self.invoice_series_table.add_global_secondary_index(
            index_name="GSI1",
            partition_key=dynamodb.Attribute(
                name="GSI1PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="GSI1SK", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # Invoice Issuance Table - Append-only log of issued invoice sequence numbers
        self.invoice_issuance_table = dynamodb.Table(
            self,
            "InvoiceIssuanceTable",
            table_name="ph-tax-invoice-issuance",
            partition_key=dynamodb.Attribute(
                name="PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="SK", type=dynamodb.AttributeType.STRING
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,
            stream=dynamodb.StreamViewType.NEW_IMAGE,
        )
