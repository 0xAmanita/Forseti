import { describeMonth } from "@ph-tax/shared"
import {
  WithholdingWorksheet,
  WithholdingFormType,
  WithholdingTransaction,
  WithholdingAgent,
  PeriodLockSnapshot,
  FormLine,
  WithholdingWarning,
  SourceCriteria,
} from "../types"
import { AtcGroupingService } from "./atc-grouping.service"
import { FORM_META } from "../utils/form-meta"
import { getCurrentTimestamp } from "../utils/validators"

export class Worksheet0619EService {
  static build(input: {
    periodCode: string
    transactions: WithholdingTransaction[]
    warnings: WithholdingWarning[]
    agent: WithholdingAgent
    sourceCriteria: SourceCriteria
    sourcePeriodLocks: PeriodLockSnapshot[]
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
      actor,
      basis,
    } = input

    const periodDesc = describeMonth(periodCode)
    const monthOfQuarter = ((periodDesc.month - 1) % 3) + 1

    const atcGroups = AtcGroupingService.groupByAtc(transactions, {
      withMonthlyBreakdown: false,
    })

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

    // Build formLines per §3.4
    const formLines: FormLine[] = [
      {
        line: "For the Month",
        label: "Month of Withholding (MM/YYYY)",
        value: `${String(periodDesc.month).padStart(2, "0")}/${periodDesc.year}`,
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
        line: "12",
        label: "Amount of Remittance",
        value: summary.totalTaxWithheld,
        computed: true,
      },
      {
        line: "13",
        label: "Less: Tax Remitted in Return Previously Filed (amended return)",
        value: 0,
        computed: false,
      },
      {
        line: "14",
        label: "Tax Still Due / (Overremittance)",
        value: summary.totalTaxWithheld,
        computed: true,
      },
      {
        line: "15A",
        label: "Add: Penalties — Surcharge",
        value: 0,
        computed: false,
      },
      {
        line: "15B",
        label: "Add: Penalties — Interest",
        value: 0,
        computed: false,
      },
      {
        line: "15C",
        label: "Add: Penalties — Compromise",
        value: 0,
        computed: false,
      },
      {
        line: "15D",
        label: "Total Penalties",
        value: 0,
        computed: false,
      },
      {
        line: "16",
        label: "TOTAL AMOUNT STILL DUE / (Overremittance)",
        value: summary.totalTaxWithheld,
        computed: true,
      },
    ]

    // Derive dataStability per AD-7
    const dataStability = sourcePeriodLocks.every((l) => l.status === "LOCKED")
      ? "STABLE"
      : "PROVISIONAL"

    return {
      formType: "0619E" as WithholdingFormType,
      formName: FORM_META["0619E"].formName,
      formRevision: FORM_META["0619E"].formRevision,
      periodCode,
      periodScope: "MONTH",
      periodStart: periodDesc.periodStart,
      periodEnd: periodDesc.periodEnd,
      year: periodDesc.year,
      quarter: periodDesc.quarter,
      month: periodDesc.month,
      monthOfQuarter: monthOfQuarter as 1 | 2,
      basis,
      status: "GENERATED",
      revision: 1,
      withholdingAgent: agent,
      summary,
      atcGroups,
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
