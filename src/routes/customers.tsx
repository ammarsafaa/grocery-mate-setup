import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { formatMoney, getOpenShift, getSales, getSettings, uid } from "@/lib/db";
import { printHtml } from "@/lib/shiftReport";
import { addCustomerPayment, customerBalance, customerStatement, getCustomerPayments, getCustomers, saveCustomers, type Customer, type CustomerPayment } from "@/lib/butcher";
import type { Sale } from "@/lib/types";

export const Route = createFileRoute("/customers")({
  head: () => ({
    meta: [
      { title: "الزبائن والآجل — زيروس" },
      { name: "description", content: "ديون الزبائن والتسديد وكشف الحساب" },
      { property: "og:title", content: "الزبائن والآجل — زيروس" },
      { property: "og:description", content: "ديون الزبائن والتسديد وكشف الحساب" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CustomersPage,
});

const ADMIN = true;
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function CustomersPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  useEffect(() => { if (ready && (!user || (ADMIN && user.role !== "admin"))) navigate({ to: user ? "/" : "/login" }); }, [ready, user, navigate]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [pays, setPays] = useState<CustomerPayment[]>([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ name: "", phone: "" });
  const [sel, setSel] = useState<Customer | null>(null);
  const [amount, setAmount] = useState("");
  const load = () => { setCustomers(getCustomers()); setSales(getSales()); setPays(getCustomerPayments()); };
  useEffect(load, []);
  const rows = useMemo(() => customers.filter((c) => c.active && (!q.trim() || c.name.includes(q.trim()) || (c.phone ?? "").includes(q.trim()))).map((c) => ({ c, bal: customerBalance(c.id, sales, pays) })).sort((a, b) => b.bal - a.bal), [customers, sales, pays, q]);
  const totalDebt = rows.reduce((t, r) => t + Math.max(0, r.bal), 0);
  if (!ready || !user || user.role !== "admin") return null;

  const add = () => {
    if (!form.name.trim()) { toast.error("اكتب اسم الزبون"); return; }
    saveCustomers([...getCustomers(), { id: uid(), name: form.name.trim(), active: true, createdAt: new Date().toISOString(), ...(form.phone.trim() ? { phone: form.phone.trim() } : {}) }]);
    setForm({ name: "", phone: "" }); load(); toast.success("انضاف الزبون");
  };
  const pay = () => {
    const a = Number(amount);
    if (!sel || !(a > 0)) { toast.error("اكتب مبلغ التسديد"); return; }
    addCustomerPayment(sel.id, a, user.name, getOpenShift()?.id);
    setAmount(""); load(); toast.success(`انسجل تسديد ${formatMoney(a)}`);
  };
  const statement = sel ? customerStatement(sel.id, sales, pays) : [];
  const printStatement = () => {
    if (!sel) return;
    const st = getSettings();
    const body = statement.map((l) => `<tr><td>${new Date(l.date).toLocaleDateString("en-GB")}</td><td>${esc(l.label)}</td><td>${l.debit ? l.debit.toLocaleString("en-US") : ""}</td><td>${l.credit ? l.credit.toLocaleString("en-US") : ""}</td><td>${l.balance.toLocaleString("en-US")}</td></tr>`).join("");
    printHtml(`<html dir="rtl"><body style="font-family:Cairo,Arial;font-size:12px;margin:4mm"><h3 style="text-align:center">${esc(st.storeName)}</h3><b>كشف حساب: ${esc(sel.name)}</b><table style="width:100%;border-collapse:collapse" border="1"><tr><th>التاريخ</th><th>البيان</th><th>عليه</th><th>دفع</th><th>الرصيد</th></tr>${body}</table><h3>المتبقي عليه: ${customerBalance(sel.id, sales, pays).toLocaleString("en-US")} ${esc(st.currency)}</h3></body></html>`);
  };

  return (
    <AppLayout>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-black">الزبائن والآجل</h1><div className="rounded-xl bg-destructive/15 px-4 py-2 font-bold">مجموع الديون: <span dir="ltr">{formatMoney(totalDebt)}</span></div></div>
        <div className="grid gap-2 rounded-xl border border-border bg-card p-3 sm:grid-cols-[1fr_1fr_auto]">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اسم الزبون" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="الهاتف (اختياري)" dir="ltr" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          <Button className="h-12" onClick={add}>إضافة زبون</Button>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم أو الرقم" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {rows.map(({ c, bal }) => (
            <button key={c.id} onClick={() => setSel(c)} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-4 text-right hover:border-primary">
              <span className="min-w-0"><span className="block truncate text-lg font-bold">{c.name}</span>{c.phone && <span dir="ltr" className="text-sm text-muted-foreground">{c.phone}</span>}</span>
              <span dir="ltr" className={bal > 0 ? "shrink-0 text-lg font-black text-destructive" : "shrink-0 text-lg font-black text-primary"}>{formatMoney(bal)}</span>
            </button>
          ))}
          {!rows.length && <p className="text-muted-foreground">ماكو زبائن بعد. تقدر تضيفهم من هنا أو من زر «آجل» بنقطة البيع.</p>}
        </div>
      </div>
      {sel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-border bg-card p-5">
            <div className="mb-3 flex items-center justify-between gap-2"><h3 className="text-xl font-bold">{sel.name}</h3><span dir="ltr" className="text-xl font-black text-destructive">{formatMoney(customerBalance(sel.id, sales, pays))}</span></div>
            <div className="mb-3 flex gap-2"><input type="number" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="مبلغ التسديد" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" /><Button className="h-12 px-6" onClick={pay}>تسديد</Button></div>
            <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border">
              <table className="w-full text-sm"><thead className="bg-secondary"><tr><th className="p-2 text-right">التاريخ</th><th className="p-2 text-right">البيان</th><th className="p-2 text-right">عليه</th><th className="p-2 text-right">دفع</th><th className="p-2 text-right">الرصيد</th></tr></thead>
                <tbody>{statement.map((l, i) => <tr key={i} className="border-t border-border"><td className="p-2" dir="ltr">{new Date(l.date).toLocaleDateString("en-GB")}</td><td className="p-2">{l.label}</td><td className="p-2" dir="ltr">{l.debit ? formatMoney(l.debit) : ""}</td><td className="p-2" dir="ltr">{l.credit ? formatMoney(l.credit) : ""}</td><td className="p-2 font-bold" dir="ltr">{formatMoney(l.balance)}</td></tr>)}
                {!statement.length && <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">ماكو حركات</td></tr>}</tbody></table>
            </div>
            <div className="mt-3 flex gap-2"><Button variant="secondary" className="h-12 flex-1" onClick={printStatement}>طباعة كشف الحساب</Button><Button variant="outline" className="h-12" onClick={() => setSel(null)}>رجوع</Button></div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
