import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { getProducts, getSettings, uid, writeMeta } from "@/lib/db";
import { printHtml } from "@/lib/shiftReport";
import { getPreorders, savePreorders, type Preorder, type PreorderItem } from "@/lib/butcher";
import type { Product } from "@/lib/types";

export const Route = createFileRoute("/preorders")({
  head: () => ({
    meta: [
      { title: "الطلبات المسبقة — زيروس" },
      { name: "description", content: "طلبات الزبائن قبل موعدها وتحويلها لفاتورة" },
      { property: "og:title", content: "الطلبات المسبقة — زيروس" },
      { property: "og:description", content: "طلبات الزبائن قبل موعدها وتحويلها لفاتورة" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PreordersPage,
});

const ADMIN = false;
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function PreordersPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  useEffect(() => { if (ready && (!user || (ADMIN && user.role !== "admin"))) navigate({ to: user ? "/" : "/login" }); }, [ready, user, navigate]);
  const [orders, setOrders] = useState<Preorder[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState({ name: "", phone: "", due: "", note: "" });
  const [items, setItems] = useState<PreorderItem[]>([]);
  const [pick, setPick] = useState({ productId: "", qty: "" });
  const load = () => { setOrders(getPreorders()); setProducts(getProducts().filter((p) => p.active)); };
  useEffect(load, []);
  const open = useMemo(() => orders.filter((o) => o.status === "open").sort((a, b) => a.dueAt.localeCompare(b.dueAt)), [orders]);
  if (!ready || !user) return null;

  const addItem = () => {
    const p = products.find((x) => x.id === pick.productId); const qty = Number(pick.qty);
    if (!p || !(qty > 0)) { toast.error("اختر المادة واكتب الكمية"); return; }
    setItems([...items, { productId: p.id, name: p.name, unit: p.unit, qty }]); setPick({ productId: "", qty: "" });
  };
  const save = () => {
    if (!form.name.trim() || !items.length || !form.due) { toast.error("اكتب اسم الزبون والموعد وأضف مادة"); return; }
    savePreorders([...getPreorders(), { id: uid(), customerName: form.name.trim(), items, dueAt: new Date(form.due).toISOString(), status: "open", userName: user.name, createdAt: new Date().toISOString(), ...(form.phone.trim() ? { phone: form.phone.trim() } : {}), ...(form.note.trim() ? { note: form.note.trim() } : {}) }]);
    setForm({ name: "", phone: "", due: "", note: "" }); setItems([]); load(); toast.success("انحفظ الطلب");
  };
  const toInvoice = (o: Preorder) => { writeMeta("loadPreorder", o.id); navigate({ to: "/" }); };
  const cancel = (o: Preorder) => { savePreorders(getPreorders().map((x) => (x.id === o.id ? { ...x, status: "cancelled" } : x))); load(); };
  const printList = () => {
    const rows = open.map((o) => `<div style="border-bottom:1px dashed #000;padding:2mm 0"><b>${esc(o.customerName)}</b> ${o.phone ? esc(o.phone) : ""}<br>${new Date(o.dueAt).toLocaleString("en-GB")}<br>${o.items.map((i) => `${esc(i.name)}: ${i.unit === "kg" ? `${i.qty} كغم` : `${i.qty} قطعة`}`).join("<br>")}${o.note ? `<br>${esc(o.note)}` : ""}</div>`).join("");
    printHtml(`<html dir="rtl"><body style="font-family:Cairo,Arial;font-size:12px;margin:4mm"><h3 style="text-align:center">${esc(getSettings().storeName)} — الطلبات</h3>${rows || "ماكو طلبات"}</body></html>`);
  };
  const day = (iso: string) => { const d = new Date(iso), t = new Date(); const tm = new Date(t); tm.setDate(t.getDate() + 1); return d.toDateString() === t.toDateString() ? "اليوم" : d.toDateString() === tm.toDateString() ? "باچر" : d < t ? "متأخر" : ""; };

  return (
    <AppLayout>
      <div className="grid gap-4 p-4 xl:grid-cols-[420px_1fr]">
        <section className="space-y-2 rounded-xl border border-border bg-card p-4">
          <h1 className="text-2xl font-black">طلب جديد</h1>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اسم الزبون" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="الهاتف (اختياري)" dir="ltr" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          <label className="block text-sm">موعد الاستلام</label>
          <input type="datetime-local" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          <div className="flex gap-2"><select value={pick.productId} onChange={(e) => setPick({ ...pick, productId: e.target.value })} className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg"><option value="">المادة</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><input type="number" step=".001" value={pick.qty} onChange={(e) => setPick({ ...pick, qty: e.target.value })} placeholder="الكمية" dir="ltr" className="h-12 w-28 shrink-0 rounded-lg border border-input bg-background px-2" /><Button className="h-12 shrink-0" onClick={addItem}>+</Button></div>
          {items.map((i, k) => <div key={k} className="flex justify-between rounded-lg bg-secondary p-2"><span>{i.name} — {i.qty} {i.unit === "kg" ? "كغم" : "قطعة"}</span><button className="text-destructive" onClick={() => setItems(items.filter((_, j) => j !== k))}>حذف</button></div>)}
          <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="ملاحظة (مثلاً: مقطّع صغار)" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          <Button className="h-14 w-full text-lg" onClick={save}>حفظ الطلب</Button>
        </section>
        <section className="space-y-2 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between"><h2 className="text-2xl font-black">الطلبات المفتوحة</h2><Button variant="secondary" onClick={printList}>طباعة القائمة</Button></div>
          {open.map((o) => (
            <div key={o.id} className="grid gap-2 rounded-xl bg-secondary p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0"><div className="text-lg font-bold">{o.customerName} {day(o.dueAt) && <span className="rounded bg-primary/20 px-2 text-sm">{day(o.dueAt)}</span>}</div><div dir="ltr" className="text-right text-sm text-muted-foreground">{new Date(o.dueAt).toLocaleString("en-GB")} {o.phone}</div><div className="text-sm">{o.items.map((i) => `${i.name} ${i.qty} ${i.unit === "kg" ? "كغم" : "قطعة"}`).join("، ")}</div>{o.note && <div className="text-sm text-muted-foreground">{o.note}</div>}</div>
              <div className="flex gap-2 sm:flex-col"><Button onClick={() => toInvoice(o)}>تحويل لفاتورة</Button><Button variant="outline" onClick={() => cancel(o)}>إلغاء</Button></div>
            </div>
          ))}
          {!open.length && <p className="text-muted-foreground">ماكو طلبات مفتوحة</p>}
        </section>
      </div>
    </AppLayout>
  );
}
