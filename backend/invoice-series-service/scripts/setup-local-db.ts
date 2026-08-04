/**
 * Local DynamoDB Table Setup and Test Data Seeding Script for Invoice Series Service
 * Creates local tables matching CDK schemas and seeds initial test data.
 */

import "dotenv/config"
import {
  DynamoDBClient,
  CreateTableCommand,
  ListTablesCommand,
  CreateTableCommandInput,
} from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"

const endpoint = process.env.DYNAMODB_ENDPOINT || "http://127.0.0.1:8000"
const region = process.env.REGION || "ap-southeast-1"

console.log(
  `Connecting to DynamoDB Local at ${endpoint} (region: ${region})...`
)

const client = new DynamoDBClient({
  endpoint,
  region,
  credentials: {
    accessKeyId: "local",
    secretAccessKey: "local",
  },
})

const docClient = DynamoDBDocumentClient.from(client)

const tables: CreateTableCommandInput[] = [
  // 1. Invoice Series Table
  {
    TableName: process.env.INVOICE_SERIES_TABLE || "local-invoice-series",
    KeySchema: [
      { AttributeName: "PK", KeyType: "HASH" },
      { AttributeName: "SK", KeyType: "RANGE" },
    ],
    AttributeDefinitions: [
      { AttributeName: "PK", AttributeType: "S" },
      { AttributeName: "SK", AttributeType: "S" },
      { AttributeName: "GSI1PK", AttributeType: "S" },
      { AttributeName: "GSI1SK", AttributeType: "S" },
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: "GSI1",
        KeySchema: [
          { AttributeName: "GSI1PK", KeyType: "HASH" },
          { AttributeName: "GSI1SK", KeyType: "RANGE" },
        ],
        Projection: { ProjectionType: "ALL" },
      },
    ],
    BillingMode: "PAY_PER_REQUEST",
  },

  // 2. Invoice Issuance Table
  {
    TableName: process.env.INVOICE_ISSUANCE_TABLE || "local-invoice-issuance",
    KeySchema: [
      { AttributeName: "PK", KeyType: "HASH" },
      { AttributeName: "SK", KeyType: "RANGE" },
    ],
    AttributeDefinitions: [
      { AttributeName: "PK", AttributeType: "S" },
      { AttributeName: "SK", AttributeType: "S" },
    ],
    BillingMode: "PAY_PER_REQUEST",
  },

  // 3. Audit Log Table
  {
    TableName: process.env.AUDIT_LOG_TABLE || "local-audit-log",
    KeySchema: [
      { AttributeName: "entityId", KeyType: "HASH" },
      { AttributeName: "timestamp", KeyType: "RANGE" },
    ],
    AttributeDefinitions: [
      { AttributeName: "entityId", AttributeType: "S" },
      { AttributeName: "timestamp", AttributeType: "S" },
      { AttributeName: "eventType", AttributeType: "S" },
      { AttributeName: "actorId", AttributeType: "S" },
      { AttributeName: "resource", AttributeType: "S" },
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: "EventTypeIndex",
        KeySchema: [
          { AttributeName: "eventType", KeyType: "HASH" },
          { AttributeName: "timestamp", KeyType: "RANGE" },
        ],
        Projection: { ProjectionType: "ALL" },
      },
      {
        IndexName: "ActorIndex",
        KeySchema: [
          { AttributeName: "actorId", KeyType: "HASH" },
          { AttributeName: "timestamp", KeyType: "RANGE" },
        ],
        Projection: { ProjectionType: "ALL" },
      },
      {
        IndexName: "ResourceIndex",
        KeySchema: [
          { AttributeName: "resource", KeyType: "HASH" },
          { AttributeName: "timestamp", KeyType: "RANGE" },
        ],
        Projection: { ProjectionType: "ALL" },
      },
    ],
    BillingMode: "PAY_PER_REQUEST",
  },
]

async function setupTables() {
  try {
    const listRes = await client.send(new ListTablesCommand({}))
    const existingTables = listRes.TableNames || []

    for (const tableDef of tables) {
      if (existingTables.includes(tableDef.TableName!)) {
        console.log(
          `Table "${tableDef.TableName}" already exists. Skipping creation.`
        )
      } else {
        console.log(`Creating table "${tableDef.TableName}"...`)
        await client.send(new CreateTableCommand(tableDef))
        console.log(`Table "${tableDef.TableName}" created successfully.`)
      }
    }

    console.log("\nSeeding initial test data...")
    const seriesTable =
      process.env.INVOICE_SERIES_TABLE || "local-invoice-series"

    const now = new Date().toISOString()
    const testSeriesItem = {
      PK: "COMPANY#COMP01",
      SK: "SERIES#550e8400-e29b-41d4-a716-446655440000",
      id: "550e8400-e29b-41d4-a716-446655440000",
      company_id: "COMP01",
      branch_code: "00000",
      document_type: "SALES_INVOICE",
      permit_type: "ATP",
      permit_reference: "ATP-1234567890",
      series_prefix: "SI",
      range_start: 1,
      range_end: 1000,
      next_number: 1,
      status: "ACTIVE",
      version: 1,
      GSI1PK: "COMPANY#COMP01#BRANCH#00000#DOC#SALES_INVOICE",
      GSI1SK: "RANGESTART#000000000001",
      created_at: now,
      created_by: "system-seed",
      updated_at: now,
      updated_by: "system-seed",
    }

    await docClient.send(
      new PutCommand({
        TableName: seriesTable,
        Item: testSeriesItem,
      })
    )

    console.log(`Seeded test series item into "${seriesTable}".`)
    console.log("Local DynamoDB setup complete! 🚀\n")
    process.exit(0)
  } catch (err) {
    console.error("Error setting up DynamoDB Local:", err)
    process.exit(1)
  }
}

setupTables()
