import { round2 } from "@ph-tax/shared"
import { describeMonth } from "@ph-tax/shared"
import {
  WithholdingWorksheet,
  WithholdingFormType,
  WithholdingTransaction,
  WithholdingAgent,
  WithholdingWorksheetItem,
  PeriodLockSnapshot,
  FormLine,
  WithholdingWarning,
  SourceCriteria,
} from "../types"
import { AtcGroupingService } from "./atc-grouping.service"
import { FORM_META } from "../utils/form-meta"
import { getCurrentTimestamp } from "../utils/validators"

export class Worksheet1601EQService {
  static build(input: {
    periodCode: string
    transactions: WithholdingTransaction[]
    warnings: WithholdingWarning[]
    agent: WithholdingAgent
    sourceCriteria: SourceCriteria
    sourcePeriodLocks: PeriodLockSnapshot[]
    monthCodes: string[]
    month0619EWorksheets: Map<string, WithholdingWorksheetItem>
    actor: { userId: string; email: string }
    basis: "ACCRUAL"
  }): Omit<
    WithholdingWorksheet,
    "worksheetId" | "createdAt" | "updatedAt" | "version"
  > {
    const {
      periodCode,
      transactions,
      warnings,
      agent,
      sourceCriteria,
      sourcePeriodLocks,
      monthCodes,
      month0619EWorksheets,
      actor,
      basis,
    } = input

    const periodDesc = describeMonth(monthCodes[0])
    const quarterEnd = describeMonth(monthCodes[2])

    const atcGroups = AtcGroupingService.groupByAtc(transactions, {
      withMonthlyBreakdown: true,
    })

    const payeeSchedule = AtcGroupingService.buildPayeeSchedule(transactions)

    const monthlyBreakdown = AtcGroupingService.buildMonthlyBreakdown(
      transactions,
      monthCodes
    )

    const summary = AtcGroupingService.summarise(transactions, atcGroups)

    // Add warning if no transactions
    const allWarnings = [...warnings]
    if (transactions.length === 0) {
      allWarnings.push({
        code: "NO_WITHHOLDING_TRANSACTIONS",
        message:
          "No withholding transactions found for this period. This is a valid no-payment return.",
      })
    }

    // Calculate lessRemittedPreviousMonths and check for mismatches per §3.5
    let lessRemittedPreviousMonths = 0

    for (let i = 0; i < 2; i++) {
      const monthCode = monthCodes[i]
      const worksheet0619E = month0619EWorksheets.get(monthCode)

      if (worksheet0619E) {
        const remitted0619E = worksheet0619E.summary.totalTaxWithheld
        lessRemittedPreviousMonths = round2(
          lessRemittedPreviousMonths + remitted0619E
        )

        // Check for MONTHLY_REMITTANCE_MISMATCH
        const recomputedAmount = monthlyBreakdown[i].taxWithheld
        if (remitted0619E !== recomputedAmount) {
          allWarnings.push({
            code: "MONTHLY_REMITTANCE_MISMATCH",
            message: `Mismatch detected: BIR Form 0619-E for ${monthCode} recorded ${remitted0619E}, but re-aggregating transactions gives ${recomputedAmount}. This indicates that transactions may have changed after the monthly form was prepared.`,
            details: {
              monthCode,
              form0619EAmount: remitted0619E,
              recomputedAmount,
            },
          })
        }
      }

      // Attach form0619EWorksheetId and form0619ERemitted if worksheet exists
      if (worksheet0619E && worksheet0619E.status === "GENERATED") {
        monthlyBreakdown[i].form0619EWorksheetId = worksheet0619E.worksheetId
        monthlyBreakdown[i].form0619ERemitted =
          worksheet0619E.summary.totalTaxWithheld
      }
    }

    const taxStillDue = round2(
      summary.totalTaxWithheld - lessRemittedPreviousMonths
    )

    // Build formLines per §3.5
    const formLines: FormLine[] = [
      {
        line: "For the Quarter",
        label: "Calendar Quarter Ending",
        value: quarterEnd.periodEnd,
        computed: true,
      },
      {
        line: "3",
        label: "Taxpayer Identification Number (TIN)",
        value: agent.tin,
        computed: true,
      },
      {
        line: "4",
        label: "RDO Code",
        value: agent.rdoCode,
        computed: true,
      },
      {
        line: "5",
        label: "Withholding Agent's Name",
        value: agent.registeredName,
        computed: true,
      },
      {
        line: "6",
        label: "Registered Address",
        value: agent.registeredAddress,
        computed: true,
      },
      {
        line: "6A",
        label: "ZIP Code",
        value: agent.zipCode ?? "",
        computed: true,
      },
      {
        line: "7",
        label: "Category of Withholding Agent",
        value: "Private",
        computed: true,
      },
      {
        line: "14",
        label: "Total Amount of Taxes Withheld for the Quarter (Schedule 1)",
        value: summary.totalTaxWithheld,
        computed: true,
      },
      {
        line: "15",
        label:
          "Less: Tax Remitted in Returns Previously Filed (0619-E, months 1–2)",
        value: lessRemittedPreviousMonths,
        computed: true,
      },
      {
        line: "16",
        label: "Tax Still Due / (Overremittance)",
        value: taxStillDue,
        computed: true,
      },
      {
        line: "17A",
        label: "Add: Penalties — Surcharge",
        value: 0,
        computed: false,
      },
      {
        line: "17B",
        label: "Add: Penalties — Interest",
        value: 0,
        computed: false,
      },
      {
        line: "17C",
        label: "Add: Penalties — Compromise",
        value: 0,
        computed: false,
      },
      {
        line: "17D",
        label: "Total Penalties",
        value: 0,
        computed: false,
      },
      {
        line: "18",
        label: "TOTAL AMOUNT STILL DUE / (Overremittance)",
        value: taxStillDue,
        computed: true,
      },
      // Schedule 1 control totals (see Form-revision caveat in §0.4)
      {
        line: "Sch1-1M",
        label: "Schedule 1 — 1st Month of the Quarter",
        value: monthlyBreakdown[0].taxWithheld,
        computed: true,
      },
      {
        line: "Sch1-2M",
        label: "Schedule 1 — 2nd Month of the Quarter",
        value: monthlyBreakdown[1].taxWithheld,
        computed: true,
      },
      {
        line: "Sch1-3M",
        label: "Schedule 1 — 3rd Month of the Quarter",
        value: monthlyBreakdown[2].taxWithheld,
        computed: true,
      },
    ]

    // Derive dataStability per AD-7
    const dataStability = sourcePeriodLocks.every((l) => l.status === "LOCKED")
      ? "STABLE"
      : "PROVISIONAL"

    return {
      formType: "1601EQ" as WithholdingFormType,
      formName: FORM_META["1601EQ"].formName,
      formRevision: FORM_META["1601EQ"].formRevision,
      periodCode,
      periodScope: "QUARTER",
      periodStart: periodDesc.periodStart,
      periodEnd: quarterEnd.periodEnd,
      year: periodDesc.year,
      quarter: periodDesc.quarter,
      basis,
      status: "GENERATED",
      revision: 1,
      withholdingAgent: agent,
      summary: {
        ...summary,
        lessRemittedPreviousMonths,
        taxStillDue,
      },
      atcGroups,
      payeeSchedule,
      monthlyBreakdown,
      formLines,
      warnings: allWarnings,
      sourceCriteria,
      sourceTransactionIds: transactions.map((t) => t.purchaseInvoiceId),
      sourceTransactionCount: transactions.length,
      sourcePeriodLocks,
      dataStability,
      truncated: false,
      generatedAt: getCurrentTimestamp(),
      generatedBy: actor.userId,
      generatedByEmail: actor.email,
    }
  }
}
