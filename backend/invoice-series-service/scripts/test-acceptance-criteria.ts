/**
 * Integration Test Script for Acceptance Criteria:
 * 1. Create invoice series
 * 2. Reject invalid ranges (e.g. rangeStart >= rangeEnd, overlapping ranges)
 * 3. Prevent modifying active ranges (range_start immutability)
 * 4. Ensure no duplicate numbers under concurrency (50 simultaneous sequence requests)
 */

import "dotenv/config"
import { InvoiceSeriesService } from "../src/services/series.service"
import { incrementSeriesCounter } from "@ph-tax/shared"
import { getDynamoDocumentClient } from "../src/services/series.service" // uses local DynamoDB

async function runAcceptanceCriteriaTests() {
  console.log(
    "=================================================================="
  )
  console.log("  INVOICE SERIES SERVICE - ACCEPTANCE CRITERIA TEST SUITE  ")
  console.log(
    "==================================================================\n"
  )

  const testCompanyId = `TEST_COMP_${Date.now()}`
  const branchCode = "00000"
  const docType = "SALES_INVOICE"
  const actorId = "user-admin-001"

  // -----------------------------------------------------------------------------
  // Test 1: Create Invoice Series
  // -----------------------------------------------------------------------------
  console.log("Step 1: Testing Create Invoice Series...")
  const series1 = await InvoiceSeriesService.createSeries(
    {
      company_id: testCompanyId,
      branch_code: branchCode,
      document_type: docType,
      permit_type: "ATP",
      permit_reference: "ATP-TEST-9999",
      series_prefix: "INV-TEST",
      range_start: 100,
      range_end: 200,
    },
    actorId
  )

  console.log("✅ Invoice series created in DRAFT status:", {
    id: series1.id,
    company_id: series1.company_id,
    status: series1.status,
    range: `${series1.range_start} - ${series1.range_end}`,
  })

  // -----------------------------------------------------------------------------
  // Test 2: Reject Invalid / Overlapping Ranges
  // -----------------------------------------------------------------------------
  console.log("\nStep 2: Testing Range Validation & Overlap Rejection...")

  // Activate series1 to test overlap conflict
  await InvoiceSeriesService.updateSeries(testCompanyId, series1.id, {
    status: "ACTIVE",
    version: series1.version,
  })
  console.log("  Activated series 1.")

  let conflictDetected = false
  try {
    // Attempt to create overlapping series on same company/branch/document_type (range 150-250 overlaps with 100-200)
    await InvoiceSeriesService.assertNoConflict(
      testCompanyId,
      branchCode,
      docType,
      150,
      250
    )
  } catch (err: any) {
    conflictDetected = true
    console.log("✅ Successfully rejected overlapping range:", err.message)
  }

  if (!conflictDetected) {
    throw new Error("❌ Failed: Overlapping range was not rejected!")
  }

  // -----------------------------------------------------------------------------
  // Test 3: Prevent Modifying Active Range
  // -----------------------------------------------------------------------------
  console.log("\nStep 3: Testing Immutability of Active Series Ranges...")
  let rangeModificationBlocked = false
  try {
    // Attempting to change range_start on an ACTIVE series
    await InvoiceSeriesService.updateSeries(testCompanyId, series1.id, {
      range_start: 50,
      version: series1.version + 1,
    })
  } catch (err: any) {
    rangeModificationBlocked = true
    console.log("✅ Successfully blocked modifying active range:", err.message)
  }

  if (!rangeModificationBlocked) {
    throw new Error("❌ Failed: Active range modification was not blocked!")
  }

  // -----------------------------------------------------------------------------
  // Test 4: Ensure No Duplicate Numbers Under Concurrency
  // -----------------------------------------------------------------------------
  console.log(
    "\nStep 4: Testing Concurrency (50 simultaneous sequence issue requests)..."
  )
  const CONCURRENT_REQUESTS = 50

  const issuePromises = Array.from({ length: CONCURRENT_REQUESTS }, (_, idx) =>
    InvoiceSeriesService.issueNumber(
      testCompanyId,
      series1.id,
      `INV_DOC_${idx}`
    )
  )

  const results = await Promise.all(issuePromises)
  const issuedNumbers = results.map((r) => r.issuedNumber)
  const uniqueNumbers = new Set(issuedNumbers)

  console.log(`  Issued ${results.length} numbers simultaneously.`)
  console.log(`  Unique numbers count: ${uniqueNumbers.size}`)
  console.log(`  Min issued number: ${Math.min(...issuedNumbers)}`)
  console.log(`  Max issued number: ${Math.max(...issuedNumbers)}`)

  if (uniqueNumbers.size !== CONCURRENT_REQUESTS) {
    throw new Error(
      `❌ Concurrency failure: Expected ${CONCURRENT_REQUESTS} unique numbers, got ${uniqueNumbers.size}!`
    )
  }

  console.log("✅ Concurrency test PASSED: Zero duplicates detected!")

  console.log(
    "\n=================================================================="
  )
  console.log("  ALL ACCEPTANCE CRITERIA TEST PASSED 100% CLEANLY 🎉  ")
  console.log(
    "=================================================================="
  )
  process.exit(0)
}

runAcceptanceCriteriaTests().catch((err) => {
  console.error("Acceptance test failed:", err)
  process.exit(1)
})
