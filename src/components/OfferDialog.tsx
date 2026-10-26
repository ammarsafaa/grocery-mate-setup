import { useState } from "react";
import { Check, X, Delete } from "lucide-react";
import type { Product } from "@/lib/types";
import { formatMoney } from "@/lib/db";

type Field = "price" | "offerQty" | "offerPrice";

/** Admin-only picture-first offer control: big on/off buttons and a numeric pad. */
export function OfferDialog({ product, onClose, onSave }: { product: Product; onClose: () => void; onSave: (p: Product) => void }) {
  const [draft, setDraft] = useState<Product>({ ...product });
  const [field, setField] = useState<Field>("price");
  const [text, setText] = useState<Record<Field, string>>({
    price: String(product.price || ""),
    offerQty: String(product.offerQty || ""),
    offerPrice: String(product.offerPrice || ""),
  });
  const press = (k: string) => {
    const cur = text[field];
    const next = k === "del" ? cur.slice(0, -1) : k === "." && cur.includes(".") ? cur : cur + k;
    setText({ ...text, [field]: next });
  };
  const save = (offerOff: boolean) => {
    const price = Number(text.price);
    const q = Number(text.offerQty);
    const op = Number(text.offerPrice);
    const next: Product = { ...draft, price: price > 0 ? price : draft.price, offerOff };
    if (q > 0 && op > 0) { next.offerQty = q; next.offerPrice = op; }
    else { delete next.offerQty; delete next.offerPrice; }
    setDraft(next);
    onSave(next);
  };
  const box = (f: Field, icon: string) => (
    <button onClick={() => setField(f)} className={`flex h-16 flex-1 flex-col items-center justify-center rounded-xl border-2 text-2xl font-black ${field === f ? "border-primary bg-primary/15" : "border-border bg-secondary"}`}>
      <span className="text-base">{icon}</span>
      {text[f] ? formatMoney(Number(text[f])) : "—"}
    </button>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center gap-3">
          {product.image && <img src={product.image} alt="" className="h-16 w-16 rounded-xl object-cover" />}
          <span className="text-xl font-bold">{product.name}</span>
          <button onClick={onClose} className="mr-auto rounded-lg p-2 hover:bg-accent" aria-label="إغلاق"><X className="h-6 w-6" /></button>
        </div>
        <div className="mb-3 flex gap-2">
          {box("price", product.unit === "kg" ? "💰 / كغم" : "💰")}
          {box("offerQty", product.unit === "kg" ? "🏷️ ⚖️" : "🏷️ 🔢")}
          {box("offerPrice", "🏷️ 💰")}
        </div>
        <div className="mb-3 grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
            <button key={k} onClick={() => press(k)} className="flex h-14 items-center justify-center rounded-xl bg-secondary text-2xl font-black hover:bg-accent">
              {k === "del" ? <Delete className="h-6 w-6" /> : k}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button onClick={() => save(false)} aria-label="تشغيل العرض" className="flex h-16 flex-1 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Check className="h-10 w-10" /></button>
          <button onClick={() => save(true)} aria-label="إطفاء العرض" className="flex h-16 flex-1 items-center justify-center rounded-xl bg-destructive text-destructive-foreground"><X className="h-10 w-10" /></button>
        </div>
      </div>
    </div>
  );
}
