"""
Database Construct for User Profiles and Audit Logging
Implements DynamoDB tables with proper GSIs
"""

from aws_cdk import (
    RemovalPolicy,
    aws_dynamodb as dynamodb,
)
from constructs import Construct


class DatabaseConstruct(Construct):
    """
    DynamoDB tables for user profiles and audit logs.
    
    Tables:
    - Users: Extended user profiles with role and permissions
    - AuditLog: Immutable event log with 10-year retention
    """
    
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        
        # Users Table - Extended user profiles
        self.users_table = dynamodb.Table(
            self, "UsersTable",
            table_name="ph-tax-users",
            partition_key=dynamodb.Attribute(
                name="userId",
                type=dynamodb.AttributeType.STRING
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,  # Protect user data
            stream=dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
            time_to_live_attribute="ttl"  # Optional: for soft-deleted users
        )
        
        # GSI for email lookups (unique constraint enforced in application)
        self.users_table.add_global_secondary_index(
            index_name="EmailIndex",
            partition_key=dynamodb.Attribute(
                name="email",
                type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL
        )
        
        # GSI for role-based queries
        self.users_table.add_global_secondary_index(
            index_name="RoleIndex",
            partition_key=dynamodb.Attribute(
                name="role",
                type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="createdAt",
                type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL
        )
        
        # GSI for status-based queries
        self.users_table.add_global_secondary_index(
            index_name="StatusIndex",
            partition_key=dynamodb.Attribute(
                name="status",
                type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="createdAt",
                type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL
        )
        
        # Audit Log Table - Immutable event log
        self.audit_log_table = dynamodb.Table(
            self, "AuditLogTable",
            table_name="ph-tax-audit-log",
            partition_key=dynamodb.Attribute(
                name="entityId",  # userId, invoiceId, etc.
                type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp",  # ISO 8601 with milliseconds
                type=dynamodb.AttributeType.STRING
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            removal_policy=RemovalPolicy.RETAIN,  # Never delete audit logs
            stream=dynamodb.StreamViewType.NEW_IMAGE,  # For compliance reporting
            time_to_live_attribute="ttl"  # Optional: archive after 10 years
        )
        
        # GSI for event type queries (e.g., all USER_SIGN_IN events)
        self.audit_log_table.add_global_secondary_index(
            index_name="EventTypeIndex",
            partition_key=dynamodb.Attribute(
                name="eventType",
                type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp",
                type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL
        )
        
        # GSI for actor (who did it) queries
        self.audit_log_table.add_global_secondary_index(
            index_name="ActorIndex",
            partition_key=dynamodb.Attribute(
                name="actorId",
                type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp",
                type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL
        )
        
        # GSI for resource-based queries (e.g., all User modifications)
        self.audit_log_table.add_global_secondary_index(
            index_name="ResourceIndex",
            partition_key=dynamodb.Attribute(
                name="resource",
                type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="timestamp",
                type=dynamodb.AttributeType.STRING
            ),
            projection_type=dynamodb.ProjectionType.ALL
        )
