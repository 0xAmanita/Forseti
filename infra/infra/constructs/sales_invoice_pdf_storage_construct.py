"""
Sales Invoice PDF Storage Construct
S3 bucket for generated sales invoice PDFs (SI-08)
"""

from aws_cdk import (
    Duration,
    RemovalPolicy,
)
from aws_cdk import (
    aws_s3 as s3,
)
from constructs import Construct

# 10 years, matching the attachment bucket's existing retention floor and PH
# bookkeeping-record retention expectations. This is a floor, not an expiry -
# no lifecycle expiration rule is configured, objects are never auto-deleted.
RETENTION_DAYS = 365 * 10


class SalesInvoicePdfStorageConstruct(Construct):
    """
    S3 bucket for generated sales-invoice PDF bytes.

    - Object Lock (Governance mode, 10-year default retention) + versioning,
      matching AttachmentStorageConstruct's "no hard deletes" posture.
    - No CORS PUT rule: unlike attachments, PDFs are never uploaded directly
      by a browser - only the invoice-service Lambda ever calls PutObject.
      GET is included defensively in case the frontend ever fetches the
      presigned URL via JS (fetch/blob) instead of a plain link/window.open.
    - Objects transition to cheaper storage classes over time; Glacier is
      safe here (unlike for arbitrary user uploads) because a sales invoice
      PDF is fully derivable from the Invoice + Profile records at any time,
      so a "restore from Glacier" round trip is never required - the service
      just regenerates it on demand (see PdfStorageService's version-based
      cache check).
    """

    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        self.bucket = s3.Bucket(
            self,
            "SalesInvoicePdfBucket",
            # S3 bucket names are globally unique across ALL AWS accounts.
            # Verify this name is free (or qualify it with account/region)
            # before deploying to a shared/production account.
            bucket_name="ph-tax-sales-invoice-pdfs",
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
                    allowed_methods=[s3.HttpMethods.GET],
                    allowed_origins=["*"],  # Update with actual frontend domain(s)
                    allowed_headers=["*"],
                    exposed_headers=["Content-Disposition", "Content-Type", "ETag"],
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
