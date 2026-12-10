import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { formatMoney, getProducts } from "@/lib/db";
import { cuttingMath, getCuttings, postCutting, recordWaste, wasteSummary, type Cutting } from "@/lib/butcher";
import type { Product } from "@/lib/types";

export const Route = createFileRoute("/cutting")({
  head: () => ({
    meta: [
      { title: "التقطيع والهالك — زيروس" },
      { name: "description", content: "تقطيع الذبيحة إلى قطع وحساب الهالك وكلفة الكيلو" },
      { property: "og:title", content: "التقطيع والهالك — زيروس" },
      { property: "og:description", content: "تقطيع الذبيحة إلى قطع وحساب الهالك وكلفة الكيلو" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CuttingPage,
});

const ADMIN = true;
const REASONS = ["تلف", "عظم", "شحم", "انتهاء صلاحية", "أخرى"];

function CuttingPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  useEffect(() => { if (ready && (!user || (ADMIN && user.role !== "admin"))) navigate({ to: user ? "/" : "/login" }); }, [ready, user, navigate]);
  const [products, setProducts] = useState<Product[]>([]);
  const [history, setHistory] = useState<Cutting[]>([]);
  const [srcId, setSrcId] = useState("");
  const [srcW, setSrcW] = useState("");
  const [parts, setParts] = useState<Record<string, string>>({});
  const [waste, setWaste] = useState({ productId: "", qty: "", reason: REASONS[0]! });
  const load = () => { setProducts(getProducts().filter((p) => p.active && p.unit === "kg")); setHistory(getCuttings().slice().reverse()); };
  useEffect(load, []);
  const src = products.find((p) => p.id === srcId);
  const partList = products.filter((p) => p.id !== srcId);
  const weights = partList.map((p) => Number(parts[p.id] || 0)).filter((w) => w > 0);
  const m = cuttingMath(Number(srcW) || 0, src?.costPrice ?? 0, weights);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayWaste = wasteSummary(today.toISOString(), new Date(Date.now() + 1000).toISOString());
  if (!ready || !user || user.role !== "admin") return null;

  const save = () => {
    const sw = Number(srcW);
    if (!src || !(sw > 0)) { toast.error("اختر الذبيحة واكتب وزنها"); return; }
    if (m.used > sw) { toast.error("أوزان القطع أكثر من وزن الذبيحة"); return; }
    const c = postCutting(src.id, sw, partList.filter((p) => Number(parts[p.id] || 0) > 0).map((p) => ({ productId: p.id, name: p.name, weight: Number(parts[p.id]) })), user.name);
    if (!c) { toast.error("اكتب وزن قطعة وحدة على الأقل"); return; }
    setParts({}); setSrcW(""); load(); toast.success(`انحفظ التقطيع — الهالك ${c.waste.toFixed(3)} كغم`);
  };

  return (
    <AppLayout>
      <div className="grid gap-4 p-4 xl:grid-cols-[1fr_380px]">
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <h1 className="text-2xl font-black">تقطيع ذبيحة</h1>
          <div className="grid gap-2 sm:grid-cols-2">
            <select value={srcId} onChange={(e) => setSrcId(e.target.value)} className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg"><option value="">اختر الذبيحة (مادة بالكيلو)</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} — مخزون {p.stock.toFixed(3)} كغم</option>)}</select>
            <input type="number" step=".001" value={srcW} onChange={(e) => setSrcW(e.target.value)} placeholder="وزن الذبيحة كغم" dir="ltr" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          </div>
          {src && <>
            <p className="text-sm text-muted-foreground">اكتب وزن كل قطعة طلعت من الذبيحة (اترك الباقي فارغ):</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {partList.map((p) => <label key={p.id} className="flex items-center gap-2 rounded-lg bg-secondary p-2"><span className="min-w-0 flex-1 truncate font-bold">{p.name}</span><input type="number" step=".001" value={parts[p.id] ?? ""} onChange={(e) => setParts({ ...parts, [p.id]: e.target.value })} dir="ltr" className="h-10 w-28 shrink-0 rounded-md border border-input bg-background px-2" placeholder="كغم" /></label>)}
            </div>
            <div className="grid grid-cols-2 gap-2 text-center lg:grid-cols-4">
              <div className="rounded-lg bg-secondary p-3"><div className="text-sm">وزن القطع</div><div dir="ltr" className="text-xl font-black">{m.used.toFixed(3)}</div></div>
              <div className="rounded-lg bg-destructive/15 p-3"><div className="text-sm">الهالك</div><div dir="ltr" className="text-xl font-black">{m.waste.toFixed(3)} ({m.wastePct}%)</div></div>
              <div className="rounded-lg bg-secondary p-3"><div className="text-sm">كلفة الذبيحة للكيلو</div><div dir="ltr" className="text-xl font-black">{formatMoney(src.costPrice ?? 0)}</div></div>
              <div className="rounded-lg bg-primary/15 p-3"><div className="text-sm">الكلفة الحقيقية للكيلو</div><div dir="ltr" className="text-xl font-black">{formatMoney(m.costPerKg)}</div></div>
            </div>
            {!src.costPrice && <p className="text-sm text-muted-foreground">ما مسجّل سعر كلفة للذبيحة، فالكلفة الحقيقية ما تنحسب. تقدر تضيفه من صفحة المنتجات.</p>}
            <Button className="h-14 w-full text-lg" onClick={save}>حفظ التقطيع</Button>
          </>}
          <h2 className="pt-2 text-lg font-bold">آخر عمليات التقطيع</h2>
          <div className="space-y-2">{history.slice(0, 15).map((c) => <div key={c.id} className="rounded-lg bg-secondary p-2 text-sm"><b>{c.sourceName}</b> <span dir="ltr">{c.sourceWeight.toFixed(3)}</span> كغم ← {c.parts.map((p) => `${p.name} ${p.weight}`).join("، ")} — هالك <span dir="ltr">{c.waste.toFixed(3)}</span> — <span dir="ltr">{new Date(c.createdAt).toLocaleString("en-GB")}</span></div>)}{!history.length && <p className="text-muted-foreground">ماكو تقطيع بعد</p>}</div>
        </section>
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <h2 className="text-xl font-black">تسجيل هالك</h2>
          <select value={waste.productId} onChange={(e) => setWaste({ ...waste, productId: e.target.value })} className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg"><option value="">اختر المادة</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <input type="number" step=".001" value={waste.qty} onChange={(e) => setWaste({ ...waste, qty: e.target.value })} placeholder="الوزن كغم" dir="ltr" className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg" />
          <select value={waste.reason} onChange={(e) => setWaste({ ...waste, reason: e.target.value })} className="h-12 w-full rounded-lg border border-input bg-background px-3 text-lg">{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
          <Button className="h-12 w-full" variant="destructive" onClick={() => { if (!recordWaste(waste.productId, Number(waste.qty), waste.reason, user.name)) { toast.error("اختر المادة واكتب الوزن"); return; } setWaste({ ...waste, qty: "" }); load(); toast.success("انسجل الهالك"); }}>تسجيل الهالك</Button>
          <h3 className="pt-2 font-bold">هالك اليوم</h3>
          {todayWaste.map((w) => <div key={w.reason} className="flex justify-between rounded-lg bg-secondary p-2"><span>{w.reason} — <span dir="ltr">{w.kg.toFixed(3)}</span> كغم</span><span dir="ltr">{formatMoney(w.value)}</span></div>)}
          {!todayWaste.length && <p className="text-muted-foreground">ماكو هالك اليوم</p>}
        </section>
      </div>
    </AppLayout>
  );
}
