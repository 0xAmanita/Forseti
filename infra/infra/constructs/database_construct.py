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
      table without a schema change. Currently houses TaxRates (versioned,
      effective-dated VAT / Percentage Tax / EWT ATC rates), Customers
      (MD-01 master data for invoicing), Invoices (sales invoices with
      status-based GSI1 queries), invoice-service's AuditLog entries
      (GSI2/GSI3/GSI4), Periods (TX-05 accounting period lock/unlock), and
      Withholding Worksheets (TX-03 BIR 0619-E / 1601-EQ) - Users/
      Attachments, and the other five services' AuditLog writes, stay in
      their own tables for now, but future tickets may fold them into this
      table too. Old TaxRate versions are closed (effectiveTo set), never
      deleted, so historical transactions keep resolving to the rate that
      was active on their date.
    """

    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # App Table - Primary single-table design housing all entity types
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
            removal_policy=RemovalPolicy.RETAIN,
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
            time_to_live_attribute="ttl",
        )

        # EntityNameIndex (MD-01) - name-prefix search and name-sorted listing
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

        # MissingTinIndex (MD-01) - sparse index for missing TIN lookups
        self.app_table.add_global_secondary_index(
            index_name="MissingTinIndex",
            partition_key=dynamodb.Attribute(
                name="missingTinFlag", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="nameLower", type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # GSI1: Overloaded index for secondary access patterns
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

        # GSI2/GSI3/GSI4: Overloaded indexes for AuditLog queries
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

        # Aliases for single-table consolidation
        self.users_table = self.app_table
        self.audit_log_table = self.app_table
        self.attachments_table = self.app_table
        self.invoice_series_table = self.app_table
        self.invoice_issuance_table = self.app_table

        # GSI2/GSI3 are reserved slots for future entity types.
