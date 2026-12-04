import { describe, expect, it } from "vitest";
import { matchesPayoutPeriod, payoutWorkPeriods } from "@/lib/payout-periods";

const december = { year: 2026, month: 12 };
const octoberWork = { executionYear: 2026, executionMonth: 10 };

describe("payout execution periods", () => {
  it("shows October work paid in December under October", () => {
    const periods = payoutWorkPeriods([octoberWork], december);
    expect(periods).toEqual([{ year: 2026, month: 10 }]);
    expect(matchesPayoutPeriod(periods, [2026], [10])).toBe(true);
    expect(matchesPayoutPeriod(periods, [2026], [12])).toBe(false);
  });

  it("lists each distinct period and matches either month in its own year", () => {
    const periods = payoutWorkPeriods([
      octoberWork,
      { executionYear: 2025, executionMonth: 12 },
      octoberWork,
    ], december);
    expect(periods).toEqual([{ year: 2025, month: 12 }, { year: 2026, month: 10 }]);
    for (const month of [10, 12]) expect(matchesPayoutPeriod(periods, [], [month])).toBe(true);
    expect(matchesPayoutPeriod(periods, [2026], [12])).toBe(false);
    expect(matchesPayoutPeriod(periods, [2025], [12])).toBe(true);
  });

  it("keeps the entered period for a payout without linked work", () => {
    expect(payoutWorkPeriods([], december)).toEqual([december]);
  });
});
