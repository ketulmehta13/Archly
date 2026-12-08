import { describe, expect, it } from "vitest";
import { closestName, identifierProblem, isReservedWord, singularize } from "@/core/schema/naming";

describe("naming", () => {
  it.each([
    ["users", "user"],
    ["categories", "category"],
    ["addresses", "address"],
    ["boxes", "box"],
    ["status", "statu"], // naive by design; junction names stay readable
    ["class", "class"],
    ["data", "data"],
  ])("singularize(%s) = %s", (input, expected) => {
    expect(singularize(input)).toBe(expected);
  });

  it("validates identifiers", () => {
    expect(identifierProblem("order_items")).toBeNull();
    expect(identifierProblem("_private")).toBeNull();
    expect(identifierProblem("1st")).not.toBeNull();
    expect(identifierProblem("has-dash")).not.toBeNull();
    expect(identifierProblem("")).not.toBeNull();
    expect(identifierProblem("x".repeat(64))).not.toBeNull();
  });

  it("flags reserved words case-insensitively", () => {
    expect(isReservedWord("User")).toBe(true);
    expect(isReservedWord("users")).toBe(false);
  });

  it("suggests close names only", () => {
    expect(closestName("order", ["users", "orders"])).toBe("orders");
    expect(closestName("invoices", ["users", "orders"])).toBeNull();
  });
});
