import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { formatMoney, getProducts, getSettings, saveProducts } from "@/lib/db";
import { printHtml } from "@/lib/shiftReport";
import type { Product } from "@/lib/types";

export const Route = createFileRoute("/prices")({
  head: () => ({
    meta: [
      { title: "تسعيرة اليوم — زيروس" },
      { name: "description", content: "تغيير أسعار كل المواد مرة وحدة وطباعة ورقة التسعيرة" },
      { property: "og:title", content: "تسعيرة اليوم — زيروس" },
      { property: "og:description", content: "تغيير أسعار كل المواد مرة وحدة وطباعة ورقة التسعيرة" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PricesPage,
});

const ADMIN = true;
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function PricesPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  useEffect(() => { if (ready && (!user || (ADMIN && user.role !== "admin"))) navigate({ to: user ? "/" : "/login" }); }, [ready, user, navigate]);
  const [products, setProducts] = useState<Product[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [onlyKg, setOnlyKg] = useState(true);
  useEffect(() => setProducts(getProducts().filter((p) => p.active)), []);
  const list = products.filter((p) => !onlyKg || p.unit === "kg");
  const changed = Object.entries(draft).filter(([id, v]) => v !== "" && Number(v) >= 0 && products.find((p) => p.id === id)?.price !== Number(v));
  if (!ready || !user || user.role !== "admin") return null;

  const save = () => {
    const map = new Map(changed.map(([id, v]) => [id, Number(v)]));
    const all = getProducts().map((p) => (map.has(p.id) ? { ...p, price: map.get(p.id) ?? p.price } : p));
    saveProducts(all); setProducts(all.filter((p) => p.active)); setDraft({});
    window.dispatchEvent(new CustomEvent("grocery-pos:products-updated"));
    toast.success(`تغيّر سعر ${map.size} مادة`);
  };
  const print = () => {
    const st = getSettings();
    const rows = list.map((p) => `<tr><td style="padding:1.5mm">${esc(p.name)}</td><td style="padding:1.5mm;font-size:16px;font-weight:bold">${p.price.toLocaleString("en-US")}</td></tr>`).join("");
    printHtml(`<html dir="rtl"><body style="font-family:Cairo,Arial;font-size:14px;margin:4mm"><h2 style="text-align:center">${esc(st.storeName)}</h2><h3 style="text-align:center">تسعيرة اليوم ${new Date().toLocaleDateString("en-GB")}</h3><table style="width:100%;border-collapse:collapse" border="1"><tr><th>المادة</th><th>السعر ${onlyKg ? "للكيلو" : ""}</th></tr>${rows}</table></body></html>`);
  };

  return (
    <AppLayout>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-black">تسعيرة اليوم</h1>
          <div className="flex flex-wrap gap-2"><label className="flex items-center gap-2"><input type="checkbox" checked={onlyKg} onChange={(e) => setOnlyKg(e.target.checked)} />مواد الكيلو فقط</label><Button variant="secondary" onClick={print}>طباعة ورقة التسعيرة</Button><Button disabled={!changed.length} onClick={save}>حفظ الأسعار ({changed.length})</Button></div></div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <label key={p.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
              {p.image ? <img src={p.image} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" /> : <span className="h-12 w-12 shrink-0 rounded-lg bg-secondary" />}
              <span className="min-w-0 flex-1"><span className="block truncate text-lg font-bold">{p.name}</span><span dir="ltr" className="text-sm text-muted-foreground">{formatMoney(p.price)}</span></span>
              <input type="number" inputMode="numeric" value={draft[p.id] ?? ""} onChange={(e) => setDraft({ ...draft, [p.id]: e.target.value })} placeholder={String(p.price)} dir="ltr" className="h-12 w-32 shrink-0 rounded-lg border border-input bg-background px-2 text-lg font-bold" />
            </label>
          ))}
        </div>
      </div>
    </AppLayout>
  );
}
