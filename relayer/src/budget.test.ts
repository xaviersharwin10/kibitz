import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetAt, budgetOpts, type BudgetOpts } from "./budget.ts";

const G = (x: number) => BigInt(Math.round(x * 1e6));
const DAY = 86_400;
const o: BudgetOpts = { start: 1_000_000, from: G(20), initial: G(2), perDay: G(0.7), overdraft: G(1), hardFloor: G(0.5) };

test("budget: the initial allowance is spendable at once", () => {
  assert.equal(budgetAt(o, G(20), o.start).budget, G(2));
  assert.equal(budgetAt(o, G(19), o.start).budget, G(1));
});

test("budget: unspent allowance carries over", () => {
  // three idle days: 2 + 3 * 0.7
  assert.equal(budgetAt(o, G(20), o.start + 3 * DAY).budget, G(4.1));
});

test("budget: spent out, it refills at the daily rate", () => {
  const b = budgetAt(o, G(17.5), o.start); // 0.5 into the overdraft
  assert.equal(b.budget, G(-0.5));
  assert.ok(Math.abs(b.refillSec - (0.5 / 0.7) * DAY) < 2);
});

test("budget: a top-up raises the budget by the same amount", () => {
  assert.equal(budgetAt(o, G(30), o.start).budget, G(12));
});

test("budget: never spends below the hard floor", () => {
  // after 100 days the schedule floor would be far below zero
  assert.equal(budgetAt(o, G(3), o.start + 100 * DAY).budget, G(2.5));
});

test("budget: options parse GNOT amounts and a start date", () => {
  const p = budgetOpts({ "budget-per-day": "0.7", "budget-from": "20", "budget-start": "2026-12-17T00:00:00Z" }, G(5))!;
  assert.equal(p.from, G(20));
  assert.equal(p.perDay, G(0.7));
  assert.equal(p.start, Date.parse("2026-12-17T00:00:00Z") / 1000);
  assert.equal(budgetOpts({}, G(5)), null);
});
