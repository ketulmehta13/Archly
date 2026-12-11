import { describe, expect, it } from "vitest";
import { atLimit, DEFAULT_PLANS, findPlan, limitLabel, priceLabel } from "@/core/plans";
import { copyName, nameFromIdea } from "@/lib/naming";

describe("copyName", () => {
  it("adds 'copy', then numbers further copies", () => {
    expect(copyName("Checkout", ["Checkout"])).toBe("Checkout copy");
    expect(copyName("Checkout", ["Checkout", "Checkout copy"])).toBe("Checkout copy 2");
    expect(copyName("Checkout", ["Checkout", "checkout COPY", "Checkout copy 2"])).toBe("Checkout copy 3");
  });
});

describe("nameFromIdea", () => {
  it("takes the first six words, capitalised, without trailing punctuation", () => {
    expect(nameFromIdea("a booking app for a yoga studio: classes and memberships")).toBe("A booking app for a yoga");
    expect(nameFromIdea("  CRM   for bakers. ")).toBe("CRM for bakers");
  });

  it("falls back to a default name for an empty idea", () => {
    expect(nameFromIdea("   ")).toBe("Untitled project");
  });
});

describe("plans", () => {
  it("offers free, pro and team, with free first and costing nothing", () => {
    expect(DEFAULT_PLANS.map((p) => p.id)).toEqual(["free", "pro", "team"]);
    expect(DEFAULT_PLANS[0]!.priceMonthly).toBe(0);
    expect(DEFAULT_PLANS.filter((p) => p.highlighted)).toHaveLength(1);
  });

  it("falls back to the free plan for an unknown or missing plan id", () => {
    expect(findPlan(DEFAULT_PLANS, undefined).id).toBe("free");
    expect(findPlan(DEFAULT_PLANS, "enterprise").id).toBe("free");
    expect(findPlan(DEFAULT_PLANS, "team").id).toBe("team");
  });

  it("formats prices and limits, and treats null as unlimited", () => {
    expect(priceLabel({ priceMonthly: 0 })).toBe("Free");
    expect(priceLabel({ priceMonthly: 2499 })).toBe("₹2,499");
    expect(limitLabel(null)).toBe("Unlimited");
    expect(atLimit(3, 3)).toBe(true);
    expect(atLimit(3, 2)).toBe(false);
    expect(atLimit(null, 1_000_000)).toBe(false);
  });
});
