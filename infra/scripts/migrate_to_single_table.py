#!/usr/bin/env python3
"""
Single-Table DynamoDB Migration Script (`infra/scripts/migrate_to_single_table.py`)

Scans records from legacy DynamoDB tables:
- ph-tax-users
- ph-tax-audit-log
- ph-tax-attachments
- ph-tax-invoice-issuance

Transforms items into single-table schema format and batch writes them to `ph-tax-table`.

Usage:
  python infra/scripts/migrate_to_single_table.py [--dry-run] [--region REGION]
"""

import argparse
import logging
import sys
from typing import Any, Dict, List

import boto3
from botocore.exceptions import ClientError

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger(__name__)

TARGET_TABLE_NAME = "ph-tax-table"
LEGACY_TABLES = {
    "users": "ph-tax-users",
    "audit_log": "ph-tax-audit-log",
    "attachments": "ph-tax-attachments",
    "issuance": "ph-tax-invoice-issuance",
}


def transform_user_item(item: Dict[str, Any]) -> Dict[str, Any]:
    """Transform ph-tax-users item into ph-tax-table format."""
    user_id = item.get("userId")
    email = item.get("email")
    role = item.get("role", "ReadOnly")
    status = item.get("status", "ACTIVE")
    created_at = item.get("createdAt", "")

    first_name = item.get("firstName", "")
    last_name = item.get("lastName", "")
    name_lower = f"{first_name} {last_name}".strip().lower()

    transformed = dict(item)
    transformed["PK"] = f"USER#{user_id}"
    transformed["SK"] = "USER#METADATA"
    transformed["entityType"] = "USER"

    if name_lower:
        transformed["nameLower"] = name_lower

    if email:
        transformed["GSI1PK"] = f"USER#EMAIL#{email}"
        transformed["GSI1SK"] = f"USER#{user_id}"

    return transformed


def transform_audit_item(item: Dict[str, Any]) -> Dict[str, Any]:
    """Transform ph-tax-audit-log item into ph-tax-table format."""
    entity_id = item.get("entityId", "UNKNOWN")
    timestamp = item.get("timestamp", "")
    event_type = item.get("eventType")
    actor_id = item.get("actorId")
    resource = item.get("resource")

    transformed = dict(item)
    transformed["PK"] = f"AUDITLOG#{entity_id}"
    transformed["SK"] = f"LOG#{timestamp}"
    transformed["entityType"] = "AUDITLOG"

    transformed["GSI1PK"] = "AUDITLOG"
    transformed["GSI1SK"] = timestamp

    if event_type:
        transformed["GSI2PK"] = f"AUDITLOG#EVENTTYPE#{event_type}"
        transformed["GSI2SK"] = timestamp

    if actor_id:
        transformed["GSI3PK"] = f"AUDITLOG#ACTOR#{actor_id}"
        transformed["GSI3SK"] = timestamp

    if resource:
        transformed["GSI4PK"] = f"AUDITLOG#RESOURCE#{resource}"
        transformed["GSI4SK"] = timestamp

    return transformed


def transform_attachment_item(item: Dict[str, Any]) -> Dict[str, Any]:
    """Transform ph-tax-attachments item into ph-tax-table format."""
    attachment_id = item.get("attachmentId")
    entity_key = item.get("entityKey")
    status = item.get("status")
    uploaded_by = item.get("uploadedBy")
    created_at = item.get("createdAt", "")

    transformed = dict(item)
    transformed["PK"] = f"ATTACHMENT#{attachment_id}"
    transformed["SK"] = "ATTACHMENT#METADATA"
    transformed["entityType"] = "ATTACHMENT"

    if entity_key:
        transformed["GSI1PK"] = f"ATTACHMENT#ENTITY#{entity_key}"
        transformed["GSI1SK"] = created_at
    elif status:
        transformed["GSI1PK"] = f"ATTACHMENT#STATUS#{status}"
        transformed["GSI1SK"] = created_at
    elif uploaded_by:
        transformed["GSI1PK"] = f"ATTACHMENT#UPLOADER#{uploaded_by}"
        transformed["GSI1SK"] = created_at

    return transformed


def transform_issuance_item(item: Dict[str, Any]) -> Dict[str, Any]:
    """Transform ph-tax-invoice-issuance item into ph-tax-table format."""
    pk = item.get("PK", "")
    sk = item.get("SK", "")
    issued_at = item.get("issuedAt", item.get("createdAt", ""))

    transformed = dict(item)
    transformed["PK"] = pk if pk.startswith("SERIES#") else f"ISSUANCE#{pk}"
    transformed["SK"] = sk
    transformed["entityType"] = "ISSUANCE"

    if issued_at:
        transformed["GSI1PK"] = "ISSUANCE"
        transformed["GSI1SK"] = issued_at

    return transformed


def scan_all_items(dynamodb_resource: Any, table_name: str) -> List[Dict[str, Any]]:
    """Scan all items from a source DynamoDB table handling pagination."""
    table = dynamodb_resource.Table(table_name)
    items: List[Dict[str, Any]] = []

    try:
        response = table.scan()
        items.extend(response.get("Items", []))

        while "LastEvaluatedKey" in response:
            response = table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
            items.extend(response.get("Items", []))

        logger.info("Scanned %d items from %s", len(items), table_name)
    except ClientError as err:
        logger.error(
            "Failed to scan table %s: %s", table_name, err.response["Error"]["Message"]
        )

    return items


def batch_write_items(
    dynamodb_resource: Any, target_table_name: str, items: List[Dict[str, Any]]
) -> int:
    """Batch write transformed items into the target single-table."""
    target_table = dynamodb_resource.Table(target_table_name)
    written_count = 0

    with target_table.batch_writer() as batch:
        for item in items:
            batch.put_item(Item=item)
            written_count += 1

    return written_count


def run_migration(region: str, dry_run: bool = False):
    """Run migration process across all legacy tables."""
    logger.info("Starting Single-Table Unification Migration")
    logger.info("Region: %s | Dry Run: %s", region, dry_run)

    dynamodb = boto3.resource("dynamodb", region_name=region)

    transformers = {
        LEGACY_TABLES["users"]: transform_user_item,
        LEGACY_TABLES["audit_log"]: transform_audit_item,
        LEGACY_TABLES["attachments"]: transform_attachment_item,
        LEGACY_TABLES["issuance"]: transform_issuance_item,
    }

    total_scanned = 0
    total_migrated = 0

    for entity_label, source_table_name in LEGACY_TABLES.items():
        logger.info(
            "Processing legacy table [%s] (%s)...", entity_label, source_table_name
        )
        source_items = scan_all_items(dynamodb, source_table_name)
        total_scanned += len(source_items)

        transform_fn = transformers[source_table_name]
        transformed_items = [transform_fn(item) for item in source_items]

        if dry_run:
            logger.info(
                "[DRY RUN] Would write %d items from %s to %s",
                len(transformed_items),
                source_table_name,
                TARGET_TABLE_NAME,
            )
            if transformed_items:
                logger.info("[DRY RUN Sample Item]: %s", transformed_items[0])
            total_migrated += len(transformed_items)
        else:
            if transformed_items:
                written = batch_write_items(
                    dynamodb, TARGET_TABLE_NAME, transformed_items
                )
                total_migrated += written
                logger.info(
                    "Successfully wrote %d items from %s into %s",
                    written,
                    source_table_name,
                    TARGET_TABLE_NAME,
                )

    logger.info("==========================================")
    logger.info("Migration Summary:")
    logger.info("Total Source Items Scanned: %d", total_scanned)
    logger.info(
        "Total Items %s: %d",
        "Validated (Dry Run)" if dry_run else "Migrated",
        total_migrated,
    )
    logger.info("==========================================")


def main():
    parser = argparse.ArgumentParser(
        description="Migrate legacy DynamoDB tables into ph-tax-table single-table"
    )
    parser.add_argument(
        "--region",
        default="ap-southeast-1",
        help="AWS Region (default: ap-southeast-1)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Perform scan and transformation validation without writing",
    )

    args = parser.parse_args()
    run_migration(region=args.region, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
