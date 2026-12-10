import { describe, expect, it } from "vitest";
import { customerBalance, cuttingMath, cashIn, customerStatement } from "./butcher";
import type { Sale } from "./types";

const sale = (id: string, total: number, extra: Partial<Sale> = {}): Sale => ({ id, number: 1, shiftId: "s", userId: "u", userName: "x", items: [], total, createdAt: "2026-12-10T10:00:00Z", ...extra });

describe("الآجل", () => {
  const sales = [sale("a", 10000, { credit: { customerId: "c1", customerName: "علي" } }), sale("b", 5000, { credit: { customerId: "c1", customerName: "علي" }, returnedAt: "x" }), sale("c", 3000)];
  const pays = [{ id: "p", customerId: "c1", amount: 4000, userName: "x", createdAt: "2026-12-10T11:00:00Z" }];
  it("الدين = فواتير الآجل ناقص التسديد، والمرجعة لا تُحسب", () => expect(customerBalance("c1", sales, pays)).toBe(6000));
  it("الصندوق = البيع النقدي + التسديد، بدون الآجل", () => expect(cashIn(sales, pays)).toBe(7000));
  it("كشف الحساب يبين الرصيد المتراكم", () => expect(customerStatement("c1", sales, pays).map((l) => l.balance)).toEqual([10000, 6000]));
});

describe("التقطيع", () => {
  it("ذبيحة 25 كغم بكلفة 10000 للكيلو، القطع 23 كغم: الهالك 2 كغم والكلفة توزع على القطع", () => {
    const m = cuttingMath(25, 10000, [10, 8, 5]);
    expect(m.waste).toBe(2);
    expect(m.costPerKg).toBe(Math.round(250000 / 23));
    expect(m.wastePct).toBe(8);
  });
});
