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
    - AuditLog: Immutable event log with 10-year retention. Still written by
      auth-service, attachment-service, profile-service, tax-rate-service,
      and invoice-series-service - invoice-service has migrated its audit
      writes into AppTable instead (see SPECIFICATIONS.md Section 4), and
      the remaining five services are expected to follow suit in their own
      tickets before this table can be retired.
    - Attachments: Metadata for uploaded files, referenced by any business
      entity (invoices, purchases, returns, etc.). Retained indefinitely -
      no `ttl` attribute, since DynamoDB TTL performs an actual delete and
      this table must never lose rows.
    - AppTable: Single-table design (CP-03). Generic PK/SK with an
      entity-type prefix per item, so multiple entity types can share this
      table without a schema change. Houses TaxRates (versioned,
      effective-dated VAT / Percentage Tax / EWT ATC rates) and, as of MD-01,
      Customers (master data for invoicing) - Users/AuditLog/Attachments
      stay in their own tables for now, but a future ticket may fold them
      into this table too. Old TaxRate versions are closed (effectiveTo
      set), never deleted, so historical transactions keep resolving to the
      rate that was active on their date.
      table without a schema change. Currently houses TaxRates
      (versioned, effective-dated VAT / Percentage Tax / EWT ATC rates),
      Invoices (sales invoices with status-based GSI1 queries), and
      invoice-service's AuditLog entries (GSI2/GSI3/GSI4) - Users/
      Attachments, and the other five services' AuditLog writes, stay in
      their own tables for now, but future tickets may fold them into this
      table too. Old TaxRate versions are closed (effectiveTo set), never
      deleted, so historical transactions keep resolving to the rate that
      was active on their date.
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

        # App Table - single-table design (CP-03, extended by MD-01). Generic
        # PK/SK so more entity types can share this table without a schema
        # change. Current occupants:
        #   TaxRate:  PK = "TAXRATE#<rateKey>"     e.g. "TAXRATE#VAT", "TAXRATE#EWT#WC160"
        #             SK = "RATE#<effectiveFrom>"  e.g. "RATE#2024-01-01"
        #   Customer: PK = "CUSTOMER#<customerId>"
        #             SK = "CUSTOMER#METADATA"
        # Domain fields (rateKey, effectiveFrom, effectiveTo, rate, ... /
        # customerName, tin, ...) are stored redundantly alongside PK/SK
        # rather than parsed back out of them - see SPECIFICATIONS.md for
        # the full single-table contract.
        # App Table - single-table design (CP-03). Generic PK/SK so more
        # entity types can share this table later without a schema change.
        # Occupants:
        #   TaxRates:  PK = "TAXRATE#<rateKey>"     e.g. "TAXRATE#VAT"
        #              SK = "RATE#<effectiveFrom>"  e.g. "RATE#2024-01-01"
        #   AuditLog (invoice-service only so far, see SPECIFICATIONS.md
        #   Section 4 - other services still use audit_log_table below):
        #              PK = "AUDITLOG#<entityId>"
        #              SK = "LOG#<timestamp>"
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
            removal_policy=RemovalPolicy.RETAIN,  # Drives tax calcs & customer master data - never lose it
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
            # No time_to_live_attribute: old TaxRate versions are closed
            # (effectiveTo set) rather than expired, and Customer records
            # have no expiry concept either - nothing in this table should
            # ever be TTL-deleted.
        )

        # EntityNameIndex (MD-01) - name-prefix search and name-sorted
        # listing. PK is the generic `entityType` discriminator (not
        # "CUSTOMER" specifically) and SK is `nameLower`, so any future
        # entity that sets a `nameLower` attribute on its items gets
        # prefix search / sorted listing for free without a new GSI. Items
        # that never set `nameLower` (TaxRate) are automatically excluded -
        # DynamoDB only projects an item into a GSI when every key attribute
        # is present, no filtering logic required.
        self.app_table.add_global_secondary_index(
            index_name="EntityNameIndex",
            partition_key=dynamodb.Attribute(
                name="entityType", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="nameLower", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # MissingTinIndex (MD-01) - sparse index answering "which items of
        # this type currently have no TIN on file". `missingTinFlag` is only
        # ever set (to the item's own `entityType`, e.g. "CUSTOMER") while a
        # TIN is absent, and removed the instant one is added - so this
        # index only ever contains items missing a TIN, no scan/filter
        # needed. Same reusability intent as EntityNameIndex: any future
        # entity type with an optional TIN can share this index.
        self.app_table.add_global_secondary_index(
            index_name="MissingTinIndex",
            partition_key=dynamodb.Attribute(
                name="missingTinFlag", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="nameLower", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
            removal_policy=RemovalPolicy.RETAIN,  # Drives core app data - never lose it
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
            # Only AuditLog items set the `ttl` attribute (10-year retention).
            # TaxRate/Invoice items never set it, so DynamoDB TTL - which only
            # expires items that actually carry the attribute - leaves them
            # alone: old TaxRate versions stay closed (effectiveTo set), never
            # expired/deleted, so history stays resolvable.
            time_to_live_attribute="ttl",
        )

        # GSI1: Overloaded index for single-table secondary access patterns.
        # Currently used by:
        #   1) Invoice Series slot lookups:
        #      GSI1PK = COMPANY#{companyId}#BRANCH#{branchCode}#DOC#{documentType}
        #      GSI1SK = RANGESTART#{rangeStart zero-padded 12 digits}
        #   2) Invoice status queries:
        #      GSI1PK = INVOICE#STATUS#<status> (e.g. "INVOICE#STATUS#DRAFT")
        #      GSI1SK = <createdAt>
        # Future entity types that join this table can overload this
        # same index with their own key conventions.
        self.app_table.add_global_secondary_index(
            index_name="GSI1",
            partition_key=dynamodb.Attribute(
                name="GSI1PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="GSI1SK", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI2/GSI3/GSI4: replace ph-tax-audit-log's EventTypeIndex/ActorIndex/
        # ResourceIndex for AuditLog items migrated in from invoice-service
        # (see SPECIFICATIONS.md Section 4). Each is a single independent
        # access pattern, so unlike GSI1 they can't be collapsed into one
        # overloaded index:
        #   GSI2PK = AUDITLOG#EVENTTYPE#<eventType>, GSI2SK = <timestamp>
        #   GSI3PK = AUDITLOG#ACTOR#<actorId>,       GSI3SK = <timestamp>
        #   GSI4PK = AUDITLOG#RESOURCE#<resource>,   GSI4SK = <timestamp>
        self.app_table.add_global_secondary_index(
            index_name="GSI2",
            partition_key=dynamodb.Attribute(
                name="GSI2PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="GSI2SK", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )
        self.app_table.add_global_secondary_index(
            index_name="GSI3",
            partition_key=dynamodb.Attribute(
                name="GSI3PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="GSI3SK", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )
        self.app_table.add_global_secondary_index(
            index_name="GSI4",
            partition_key=dynamodb.Attribute(
                name="GSI4PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="GSI4SK", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # Alias for invoice series service (integrated into AppTable single-table design)
        self.invoice_series_table = self.app_table

        # Invoice Issuance Table - Append-only log of issued invoice sequence numbers
        self.invoice_issuance_table = dynamodb.Table(
            self,
            "InvoiceIssuanceTable",
            table_name="ph-tax-invoice-issuance",
            partition_key=dynamodb.Attribute(
                name="PK", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(name="SK", type=dynamodb.AttributeType.STRING),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,
            stream=dynamodb.StreamViewType.NEW_IMAGE,
        )

        # GSI2/GSI3 are reserved slots for future entity types.
