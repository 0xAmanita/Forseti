import Decimal from "decimal.js"

// BIR requires round-half-up (not banker's rounding) at 2 decimal places (centavo).
Decimal.set({ rounding: Decimal.ROUND_HALF_UP })

export function round2(value: Decimal.Value): number {
  const rounded = new Decimal(value).toDecimalPlaces(2).toNumber()
  return rounded === 0 ? 0 : rounded
}

export function multiply(a: Decimal.Value, b: Decimal.Value): Decimal {
  return new Decimal(a).times(b)
}

export function sum(values: Decimal.Value[]): Decimal {
  return values.reduce((acc: Decimal, v) => acc.plus(v), new Decimal(0))
}
