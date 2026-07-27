"""
Attachment Storage Construct
S3 bucket for uploaded file bytes, backing the generic attachment service
"""

from aws_cdk import (
    Duration,
    RemovalPolicy,
)
from aws_cdk import (
    aws_s3 as s3,
)
from constructs import Construct

# 10 years, matching the ticket's retention requirement. This is a floor,
# not an expiry - no lifecycle expiration rule is configured, so objects
# are never automatically deleted.
RETENTION_DAYS = 365 * 10


class AttachmentStorageConstruct(Construct):
    """
    S3 bucket for attachment file bytes.

    - Object Lock (Governance mode, 10-year default retention) enforces
      "no hard deletes" at the storage layer, independent of IAM policy.
      Governance mode (rather than Compliance) still permits an emergency
      override via the s3:BypassGovernanceRetention permission, which is
      deliberately not granted to the attachment Lambda's role.
    - Versioning is required for Object Lock and is enabled accordingly.
    - CORS allows direct browser PUT uploads via pre-signed URLs.
    - Objects transition to a cheaper storage class over time for cost,
      but are never expired/deleted automatically.
    """

    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        self.bucket = s3.Bucket(
            self,
            "AttachmentsBucket",
            # S3 bucket names are globally unique across ALL AWS accounts.
            # Verify this name is free (or qualify it with account/region)
            # before deploying to a shared/production account.
            bucket_name="ph-tax-attachments",
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            encryption=s3.BucketEncryption.S3_MANAGED,
            enforce_ssl=True,
            versioned=True,
            object_lock_enabled=True,
            object_lock_default_retention=s3.ObjectLockRetention.governance(
                Duration.days(RETENTION_DAYS)
            ),
            removal_policy=RemovalPolicy.RETAIN,
            cors=[
                s3.CorsRule(
                    allowed_methods=[s3.HttpMethods.PUT, s3.HttpMethods.GET],
                    allowed_origins=["*"],  # Update with actual frontend domain(s)
                    allowed_headers=["*"],
                    exposed_headers=["ETag"],
                    max_age=3000,
                )
            ],
            lifecycle_rules=[
                s3.LifecycleRule(
                    id="TransitionToInfrequentAccessThenGlacier",
                    enabled=True,
                    transitions=[
                        s3.Transition(
                            storage_class=s3.StorageClass.INFREQUENT_ACCESS,
                            transition_after=Duration.days(90),
                        ),
                        s3.Transition(
                            storage_class=s3.StorageClass.GLACIER,
                            transition_after=Duration.days(365),
                        ),
                    ],
                    # No expiration - retention is a floor, not an auto-delete.
                )
            ],
        )
