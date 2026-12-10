/**
 * Butcher-shop features: customer credit (آجل), carcass cutting with waste,
 * pre-orders and the waste summary. All data stays in the local store.
 */
import { getProducts, getSales, getStockMovements, readCollection, saveProducts, saveStockMovements, uid, writeCollection } from "./db";
import type { Sale, StockMovement } from "./types";

export interface Customer { id: string; name: string; phone?: string; active: boolean; createdAt: string }
export interface CustomerPayment { id: string; customerId: string; amount: number; note?: string; userName: string; shiftId?: string; createdAt: string }
export interface CuttingPart { productId: string; name: string; weight: number }
export interface Cutting { id: string; sourceProductId: string; sourceName: string; sourceWeight: number; parts: CuttingPart[]; waste: number; costPerKg: number; userName: string; createdAt: string }
export interface PreorderItem { productId: string; name: string; unit: "piece" | "kg"; qty: number }
export interface Preorder { id: string; customerName: string; phone?: string; items: PreorderItem[]; dueAt: string; note?: string; status: "open" | "done" | "cancelled"; userName: string; createdAt: string }

export const getCustomers = () => readCollection<Customer>("customers");
export const saveCustomers = (c: Customer[]) => writeCollection("customers", c);
export const getCustomerPayments = () => readCollection<CustomerPayment>("customerPayments");
export const saveCustomerPayments = (p: CustomerPayment[]) => writeCollection("customerPayments", p);
export const getCuttings = () => readCollection<Cutting>("cuttings");
export const getPreorders = () => readCollection<Preorder>("preorders");
export const savePreorders = (p: Preorder[]) => writeCollection("preorders", p);

/** Credit sales add to the debt, payments reduce it; returned invoices don't count. */
export function customerBalance(customerId: string, sales: Sale[], payments: CustomerPayment[]): number {
  const owed = sales.filter((s) => s.credit?.customerId === customerId && !s.returnedAt).reduce((t, s) => t + s.total, 0);
  const paid = payments.filter((p) => p.customerId === customerId).reduce((t, p) => t + p.amount, 0);
  return owed - paid;
}

export type StatementLine = { date: string; label: string; debit: number; credit: number; balance: number };
export function customerStatement(customerId: string, sales: Sale[], payments: CustomerPayment[]): StatementLine[] {
  const rows = [
    ...sales.filter((s) => s.credit?.customerId === customerId && !s.returnedAt).map((s) => ({ date: s.createdAt, label: `فاتورة ${s.terminal ? `${s.terminal}-` : ""}${s.number}`, debit: s.total, credit: 0 })),
    ...payments.filter((p) => p.customerId === customerId).map((p) => ({ date: p.createdAt, label: p.note ? `تسديد — ${p.note}` : "تسديد", debit: 0, credit: p.amount })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  let bal = 0;
  return rows.map((r) => { bal += r.debit - r.credit; return { ...r, balance: bal }; });
}

/** Cash that physically entered the drawer: cash sales plus debt payments. */
export function cashIn(sales: Sale[], payments: CustomerPayment[]): number {
  return sales.filter((s) => !s.returnedAt && !s.credit).reduce((t, s) => t + s.total, 0) + payments.reduce((t, p) => t + p.amount, 0);
}

export function addCustomerPayment(customerId: string, amount: number, userName: string, shiftId?: string, note?: string): CustomerPayment {
  const p: CustomerPayment = { id: uid(), customerId, amount, userName, createdAt: new Date().toISOString(), ...(shiftId ? { shiftId } : {}), ...(note ? { note } : {}) };
  saveCustomerPayments([...getCustomerPayments(), p]);
  return p;
}

/** Pure cutting math: waste is the real weight difference; cost spreads over the usable parts. */
export function cuttingMath(sourceWeight: number, sourceCostPerKg: number, partWeights: number[]) {
  const used = partWeights.reduce((t, w) => t + w, 0);
  const waste = Math.max(0, Math.round((sourceWeight - used) * 1000) / 1000);
  const costPerKg = used > 0 ? Math.round((sourceWeight * sourceCostPerKg) / used) : 0;
  return { used, waste, costPerKg, wastePct: sourceWeight > 0 ? Math.round((waste / sourceWeight) * 1000) / 10 : 0 };
}

export function postCutting(sourceProductId: string, sourceWeight: number, parts: CuttingPart[], userName: string): Cutting | null {
  const products = getProducts();
  const src = products.find((p) => p.id === sourceProductId);
  const valid = parts.filter((p) => p.weight > 0);
  if (!src || sourceWeight <= 0 || !valid.length) return null;
  const m = cuttingMath(sourceWeight, src.costPrice ?? 0, valid.map((p) => p.weight));
  if (m.used > sourceWeight) return null;
  const now = new Date().toISOString();
  const c: Cutting = { id: uid(), sourceProductId, sourceName: src.name, sourceWeight, parts: valid, waste: m.waste, costPerKg: m.costPerKg, userName, createdAt: now };
  const movements: StockMovement[] = getStockMovements();
  const add = new Map<string, number>();
  for (const p of valid) add.set(p.productId, (add.get(p.productId) ?? 0) + p.weight);
  const next = products.map((p) => {
    let stock = p.stock;
    if (p.id === sourceProductId) { stock -= sourceWeight; movements.push({ id: uid(), productId: p.id, productName: p.name, type: "adjustment", qty: -sourceWeight, balanceAfter: stock, referenceId: c.id, note: "تقطيع ذبيحة", userName, createdAt: now }); }
    const a = add.get(p.id);
    if (a) { stock += a; movements.push({ id: uid(), productId: p.id, productName: p.name, type: "adjustment", qty: a, balanceAfter: stock, referenceId: c.id, note: `من تقطيع ${src.name}`, userName, createdAt: now }); }
    return stock === p.stock ? p : { ...p, stock: Math.max(0, Math.round(stock * 1000) / 1000), ...(a && m.costPerKg ? { costPrice: m.costPerKg } : {}) };
  });
  saveProducts(next);
  saveStockMovements(movements);
  writeCollection("cuttings", [...getCuttings(), c]);
  return c;
}

export type WasteLine = { reason: string; kg: number; value: number };
/** Waste between two times: cutting waste plus damage adjustments, grouped by reason. */
export function wasteSummary(from: string, to: string, cuttings = getCuttings(), movements = getStockMovements(), costOf: (id: string) => number = (id) => getProducts().find((p) => p.id === id)?.costPrice ?? 0): WasteLine[] {
  const map = new Map<string, WasteLine>();
  const put = (reason: string, kg: number, value: number) => { const l = map.get(reason) ?? { reason, kg: 0, value: 0 }; l.kg += kg; l.value += value; map.set(reason, l); };
  for (const c of cuttings) if (c.createdAt >= from && c.createdAt <= to && c.waste > 0) {
    const srcCost = c.parts.length ? (c.costPerKg * c.parts.reduce((t, p) => t + p.weight, 0)) / c.sourceWeight : 0;
    put("تقطيع", c.waste, Math.round(c.waste * srcCost));
  }
  for (const m of movements) if (m.type === "damage" && m.qty < 0 && m.createdAt >= from && m.createdAt <= to) put(m.note || "تلف", -m.qty, Math.round(-m.qty * costOf(m.productId)));
  return [...map.values()].map((l) => ({ ...l, kg: Math.round(l.kg * 1000) / 1000 }));
}

/** Records waste with a reason (reduces stock) — reuses the damage movement type. */
export function recordWaste(productId: string, qty: number, reason: string, userName: string): boolean {
  const products = getProducts();
  const p = products.find((x) => x.id === productId);
  if (!p || qty <= 0) return false;
  const stock = Math.max(0, Math.round((p.stock - qty) * 1000) / 1000);
  saveProducts(products.map((x) => (x.id === productId ? { ...x, stock } : x)));
  saveStockMovements([...getStockMovements(), { id: uid(), productId, productName: p.name, type: "damage", qty: -qty, balanceAfter: stock, note: reason, userName, createdAt: new Date().toISOString() }]);
  return true;
}

export { getSales };
