import type {
  PosUser,
  Product,
  Sale,
  Shift,
  Settings,
  LicenseState,
  ProductGroup,
  Purchase,
  Supplier,
  SupplierPayment,
  StockMovement,
  ReceiptDesign,
  Expense,
  HeldCart,
} from "./types";
import { posTileWidth } from "./posTileSize";

/**
 * Local data layer. In the browser preview it persists to localStorage.
 * In the Electron build the same API is backed by a SQLite database file,
 * so the exe keeps a real local database with automatic backups.
 */

const PREFIX = "grocery-pos:";

type NativeBridge = {
  dbGetAll: () => Record<string, string>;
  dbSet: (key: string, value: string) => boolean;
  backupDb: (folder: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  saveBackup: (f: string, n: string, c: string) => Promise<boolean>;
};

function native(): NativeBridge | null {
  const n = (window as unknown as { posNative?: NativeBridge }).posNative;
  return n && typeof n.dbGetAll === "function" ? n : null;
}

// In the Windows app, SQLite rows are mirrored into memory once at startup
// so the rest of the code keeps a simple synchronous API.
let sqliteCache: Record<string, string> | null = null;

function store(): Record<string, string> {
  const n = native();
  if (n) {
    if (!sqliteCache) {
      try {
        sqliteCache = n.dbGetAll() ?? {};
      } catch {
        sqliteCache = {};
      }
    }
    return sqliteCache;
  }
  // Browser preview fallback: localStorage
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX)) out[k.slice(PREFIX.length)] = localStorage.getItem(k) ?? "";
  }
  return out;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = store()[key];
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write<T>(key: string, value: T) {
  const json = JSON.stringify(value);
  const n = native();
  if (n) {
    // Load the SQLite mirror first so an early write never falls back to browser storage and gets lost.
    const cache = store();
    cache[key] = json;
    n.dbSet(key, json);
    return;
  }
  localStorage.setItem(PREFIX + key, json);
}

export function uid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// ---------- Users ----------
const DEFAULT_ADMIN: PosUser = {
  id: "admin",
  name: "المدير",
  pin: "1234",
  role: "admin",
  active: true,
};

export function getUsers(): PosUser[] {
  const users = read<PosUser[]>("users", []);
  if (!users.some((u) => u.role === "admin")) return [DEFAULT_ADMIN, ...users];
  return users;
}

export function saveUsers(users: PosUser[]) {
  write("users", users);
}

// ---------- Products ----------
export function getProducts(): Product[] {
  const saved = read<Product[] | null>("products", null);
  return saved ?? seedProducts();
}

function seedProducts(): Product[] {
  // Fresh installs start empty so each customer enters their own products.
  return [];
}

export function saveProducts(products: Product[]) {
  write("products", products);
  window.dispatchEvent(new CustomEvent("grocery-pos:products-updated"));
}

// ---------- Product groups ----------
export function getGroups(): ProductGroup[] {
  const saved = read<ProductGroup[] | null>("groups", null);
  if (saved) return saved.slice().sort((a, b) => a.order - b.order);
  const names = [...new Set(getProducts().map((p) => p.category).filter(Boolean))];
  const groups = names.map((name, order) => ({ id: uid(), name, color: "primary", icon: "package", order, active: true }));
  write("groups", groups);
  if (groups.length) {
    const byName = new Map(groups.map((g) => [g.name, g.id]));
    saveProducts(getProducts().map((p) => {
      const groupId = p.groupId ?? byName.get(p.category);
      return groupId ? { ...p, groupId } : p;
    }));
  }
  return groups;
}

export function saveGroups(groups: ProductGroup[]) {
  write("groups", groups);
  window.dispatchEvent(new CustomEvent("grocery-pos:groups-updated"));
}

// ---------- Sales ----------
export function getSales(): Sale[] {
  return read<Sale[]>("sales", []);
}

export function addSale(sale: Sale) {
  const sales = getSales();
  sales.push(sale);
  write("sales", sales);
}

/** إرجاع فاتورة: يعيد الكميات للمخزون ويسجل حركة مرتجع، ويبقي الفاتورة محفوظة للتدقيق. */
export function returnSale(saleId: string, userName: string): boolean {
  const sales = getSales();
  const sale = sales.find((s) => s.id === saleId && !s.returnedAt);
  if (!sale) return false;
  const quantities = new Map<string, number>();
  for (const item of sale.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.qty);
  const movements = getStockMovements();
  const now = new Date().toISOString();
  const products = getProducts().map((product) => {
    const qty = quantities.get(product.id);
    if (!qty) return product;
    const stock = product.stock + qty;
    movements.push({ id: uid(), productId: product.id, productName: product.name, type: "return", qty, balanceAfter: stock, referenceId: sale.id, note: `إرجاع فاتورة ${saleLabel(sale)}`, userName, createdAt: now });
    return { ...product, stock };
  });
  saveProducts(products);
  saveStockMovements(movements);
  write("sales", sales.map((s) => (s.id === saleId ? { ...s, returnedAt: now, returnedBy: userName } : s)));
  return true;
}

// ---------- Held carts (تعليق الفواتير) ----------
export function getHeldCarts(): HeldCart[] { return read<HeldCart[]>("heldCarts", []); }
export function saveHeldCarts(items: HeldCart[]) { write("heldCarts", items); }
export function holdCart(items: HeldCart["items"], userName: string, note?: string): HeldCart {
  const held: HeldCart = { id: uid(), items, heldAt: new Date().toISOString(), userName, ...(note ? { note } : {}) };
  saveHeldCarts([...getHeldCarts(), held]);
  return held;
}
export function takeHeldCart(id: string): HeldCart | undefined {
  const all = getHeldCarts();
  const held = all.find((h) => h.id === id);
  if (held) saveHeldCarts(all.filter((h) => h.id !== id));
  return held;
}

/** Proportional kg offer rate; piece offers continue to use whole bundles. */
export function weightedUnitPrice(p: Product): number {
  if (!p.offerOff && p.unit === "kg" && p.offerQty && p.offerPrice && Number.isFinite(p.offerQty) && Number.isFinite(p.offerPrice) && p.offerQty > 0 && p.offerPrice > 0) {
    return p.offerPrice / p.offerQty;
  }
  return p.price;
}

/** Exact line amount; cash rounding belongs only to the final invoice total. */
export function lineTotalWithOffer(p: Product, qty: number, price?: number): number {
  if (p.unit === "kg") return qty * weightedUnitPrice(p);
  const unitPrice = price ?? p.price;
  if (!p.offerOff && p.unit === "piece" && p.offerQty && p.offerPrice && p.offerQty > 1 && p.offerPrice > 0) {
    const bundles = Math.floor(qty / p.offerQty);
    const rest = qty - bundles * p.offerQty;
    return bundles * p.offerPrice + rest * unitPrice;
  }
  return qty * unitPrice;
}

// ---------- Suppliers, purchases and stock ----------
export function getSuppliers(): Supplier[] { return read<Supplier[]>("suppliers", []); }
export function saveSuppliers(items: Supplier[]) { write("suppliers", items); }
export function getPurchases(): Purchase[] { return read<Purchase[]>("purchases", []); }
export function savePurchases(items: Purchase[]) { write("purchases", items); }
export function getSupplierPayments(): SupplierPayment[] { return read<SupplierPayment[]>("supplierPayments", []); }
export function saveSupplierPayments(items: SupplierPayment[]) { write("supplierPayments", items); }
export function getStockMovements(): StockMovement[] { return read<StockMovement[]>("stockMovements", []); }
export function saveStockMovements(items: StockMovement[]) { write("stockMovements", items); }

export function postPurchase(purchase: Purchase, userName: string) {
  savePurchases([...getPurchases(), purchase]);
  const movements = getStockMovements();
  const quantities = new Map<string, { qty: number; cost: number }>();
  for (const item of purchase.items) {
    const current = quantities.get(item.productId) ?? { qty: 0, cost: item.cost };
    quantities.set(item.productId, { qty: current.qty + item.qty, cost: item.cost });
  }
  const products = getProducts().map((product) => {
    const item = quantities.get(product.id);
    if (!item) return product;
    const stock = product.stock + item.qty;
    movements.push({ id: uid(), productId: product.id, productName: product.name, type: "purchase", qty: item.qty, balanceAfter: stock, referenceId: purchase.id, userName, createdAt: purchase.createdAt });
    return { ...product, stock, costPrice: item.cost };
  });
  saveProducts(products);
  saveStockMovements(movements);
}

export function cancelPurchase(id: string, userName: string): boolean {
  const purchases = getPurchases();
  const purchase = purchases.find((p) => p.id === id && p.status === "posted");
  if (!purchase) return false;
  const movements = getStockMovements();
  const quantities = new Map<string, number>();
  for (const item of purchase.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.qty);
  const products = getProducts().map((product) => {
    const qty = quantities.get(product.id);
    if (!qty) return product;
    const stock = Math.max(0, product.stock - qty);
    movements.push({ id: uid(), productId: product.id, productName: product.name, type: "purchase-cancel", qty: -qty, balanceAfter: stock, referenceId: purchase.id, userName, createdAt: new Date().toISOString() });
    return { ...product, stock };
  });
  saveProducts(products);
  saveStockMovements(movements);
  savePurchases(purchases.map((p) => p.id === id ? { ...p, status: "cancelled" } : p));
  return true;
}

export function adjustStock(productId: string, newQty: number, reason: string, userName: string) {
  const products = getProducts();
  const product = products.find((p) => p.id === productId);
  if (!product) return false;
  const qty = newQty - product.stock;
  saveProducts(products.map((p) => p.id === productId ? { ...p, stock: newQty } : p));
  saveStockMovements([...getStockMovements(), { id: uid(), productId, productName: product.name, type: reason === "تلف" ? "damage" : "adjustment", qty, balanceAfter: newQty, note: reason, userName, createdAt: new Date().toISOString() }]);
  return true;
}

export function recordSaleMovements(sale: Sale) {
  const products = getProducts();
  const movements = getStockMovements();
  for (const item of sale.items) {
    const product = products.find((p) => p.id === item.productId);
    if (product) movements.push({ id: uid(), productId: item.productId, productName: item.name, type: "sale", qty: -item.qty, balanceAfter: product.stock, referenceId: sale.id, userName: sale.userName, createdAt: sale.createdAt });
  }
  saveStockMovements(movements);
}

/** Invoice numbers are counted per cashier device, so several cashiers never collide. */
export function nextSaleNumber(): number {
  const term = getSettings().syncEnabled ? (getSettings().terminalCode || "1") : undefined;
  const sales = getSales().filter((s) => (s.terminal ?? undefined) === term || (!term && !s.terminal));
  return sales.length ? Math.max(...sales.map((s) => s.number)) + 1 : 1;
}

export function currentTerminal(): string | undefined {
  const s = getSettings();
  return s.syncEnabled ? (s.terminalCode || "1") : undefined;
}

export function saleLabel(sale: Sale): string {
  return sale.terminal ? `${sale.terminal}-${sale.number}` : String(sale.number);
}

// ---------- Generic access for multi-cashier sync ----------
export function readCollection<T>(key: string): T[] { return read<T[]>(key, []); }
export function writeCollection<T>(key: string, items: T[]) {
  write(key, items);
  if (key === "products") window.dispatchEvent(new CustomEvent("grocery-pos:products-updated"));
  if (key === "groups") window.dispatchEvent(new CustomEvent("grocery-pos:groups-updated"));
  window.dispatchEvent(new CustomEvent("grocery-pos:data-synced", { detail: key }));
}
export function readMeta<T>(key: string, fallback: T): T { return read<T>(`meta:${key}`, fallback); }
export function writeMeta<T>(key: string, value: T) { write(`meta:${key}`, value); }

// ---------- Expenses ----------
export function getExpenses(): Expense[] { return read<Expense[]>("expenses", []); }
export function saveExpenses(items: Expense[]) { write("expenses", items); }

// ---------- Factory reset ----------
/** Clears all business data and settings; keeps the license so the device stays activated. */
export function resetAllData() {
  for (const k of ["users","products","groups","sales","shifts","suppliers","purchases","supplierPayments","stockMovements","expenses","heldCarts","customers","customerPayments","cuttings","preorders"]) write(k, []);
  write("settings", {});
  write("receiptDesign:58", null);
  write("receiptDesign:80", null);
  write("session", null);
  write("meta:sync", null);
}

// ---------- Shifts ----------
export function getShifts(): Shift[] {
  return read<Shift[]>("shifts", []);
}

export function saveShifts(shifts: Shift[]) {
  write("shifts", shifts);
}

export function getOpenShift(): Shift | undefined {
  return getShifts().find((s) => !s.closedAt);
}

// ---------- Settings ----------
const DEFAULT_SETTINGS: Settings = {
  storeName: "متجري",
  currency: "د.ع",
  backupFolder: "",
  autoBackup: true,
  scaleIp: "192.168.1.87",
  scalePort: 3001,
  scaleMode: "serial",
  scaleCom: "",
  scaleBaud: 9600,
  useProductGroups: false,
  pictureMode: false,
  speakTotals: false,
  colorPreset: "emerald",
  colorMode: "dark",
  customColor: "#10b981",
  productFont: "Cairo",
  productFontSize: 16,
  productTileWidth: posTileWidth(),
  printerName: "",
  paperWidth: 80,
  autoPrint: false,
  printCopies: 1,
  autoCut: true,
  openDrawer: false,
  labelBarcodeEnabled: false,
  discountEnabled: true,
  deliveryEnabled: false,
  deliveryFee: 0,
  cashRounding: true,
  useScale: true,
  labelPrefixes: "20,21,22",
  labelPluLength: 5,
  labelValueType: "weight",
  labelWeightDecimals: 3,
};

export function getSettings(): Settings {
  const settings = { ...DEFAULT_SETTINGS, ...read<Partial<Settings>>("settings", {}) };
  return { ...settings, productTileWidth: posTileWidth(settings.productTileWidth) };
}

export function saveSettings(s: Settings) {
  write("settings", s);
  window.dispatchEvent(new CustomEvent("grocery-pos:settings-updated"));
}

const DEFAULT_RECEIPT_ELEMENTS: ReceiptDesign["elements"] = [
  { id: "logo", label: "الشعار", visible: true, fontSize: 12, fontFamily: "Cairo", bold: false, align: "center", spacing: 4, divider: false, offsetX: 0, offsetY: 0 },
  { id: "store", label: "اسم المتجر", visible: true, fontSize: 20, fontFamily: "Cairo", bold: true, align: "center", spacing: 4, divider: false, offsetX: 0, offsetY: 0 },
  { id: "contact", label: "العنوان والهاتف", visible: true, fontSize: 11, fontFamily: "Cairo", bold: false, align: "center", spacing: 5, divider: true, offsetX: 0, offsetY: 0 },
  { id: "invoice", label: "رقم الفاتورة", visible: true, fontSize: 12, fontFamily: "Cairo", bold: true, align: "right", spacing: 2, divider: false, offsetX: 0, offsetY: 0 },
  { id: "date", label: "التاريخ والوقت", visible: true, fontSize: 11, fontFamily: "Cairo", bold: false, align: "right", spacing: 2, divider: false, offsetX: 0, offsetY: 0 },
  { id: "cashier", label: "اسم الكاشير", visible: true, fontSize: 11, fontFamily: "Cairo", bold: false, align: "right", spacing: 5, divider: true, offsetX: 0, offsetY: 0 },
  { id: "items", label: "جدول المنتجات", visible: true, fontSize: 11, fontFamily: "Cairo", bold: false, align: "right", spacing: 5, divider: true, offsetX: 0, offsetY: 0 },
  { id: "totals", label: "الإجمالي والمدفوع والباقي", visible: true, fontSize: 14, fontFamily: "Cairo", bold: true, align: "right", spacing: 5, divider: true, offsetX: 0, offsetY: 0 },
  { id: "footer", label: "الرسالة الختامية", visible: true, fontSize: 11, fontFamily: "Cairo", bold: false, align: "center", spacing: 2, divider: false, offsetX: 0, offsetY: 0 },
];

export function getReceiptDesign(width: 58 | 80): ReceiptDesign {
  const saved = read<ReceiptDesign | null>(`receiptDesign:${width}`, null);
  if (saved) return { ...saved, tableBorders: saved.tableBorders ?? true, elements: saved.elements.map((element) => ({ ...element, offsetX: element.offsetX ?? 0, offsetY: element.offsetY ?? 0 })) };
  return { paperWidth: width, elements: DEFAULT_RECEIPT_ELEMENTS.map((e) => ({ ...e })), tableBorders: true, address: "", phone: "", footer: "شكراً لتسوقكم معنا" };
}
export function saveReceiptDesign(design: ReceiptDesign) { write(`receiptDesign:${design.paperWidth}`, design); }
export function readLayoutRaw<T>(key: string): T | null { return read<T | null>(`layout:${key}`, null); }
export function writeLayoutRaw<T>(key: string, value: T) { write(`layout:${key}`, value); }

// ---------- License ----------
export function getLicense(): LicenseState {
  return read<LicenseState>("license", { activated: false });
}

export function saveLicense(l: LicenseState) {
  write("license", l);
}

// ---------- Session ----------
export function getSessionUserId(): string | null {
  return read<string | null>("session", null);
}

export function setSessionUserId(id: string | null) {
  write("session", id);
}

// ---------- Backup ----------
export function exportBackup(): string {
  const data = {
    exportedAt: new Date().toISOString(),
    users: getUsers(),
    products: getProducts(),
    sales: getSales(),
    shifts: getShifts(),
    settings: getSettings(),
    groups: getGroups(),
    suppliers: getSuppliers(),
    purchases: getPurchases(),
    supplierPayments: getSupplierPayments(),
    stockMovements: getStockMovements(),
    receipt58: getReceiptDesign(58),
    receipt80: getReceiptDesign(80),
    expenses: getExpenses(),
    heldCarts: getHeldCarts(),
    ...Object.fromEntries(["customers", "customerPayments", "cuttings", "preorders"].map((k) => [k, read(k, [])])),
    layouts: Object.fromEntries(["receipt:58", "receipt:80", "shift:58", "shift:80"].map((k) => [k, readLayoutRaw(k)]).filter(([, v]) => v)),
  };
  return JSON.stringify(data, null, 2);
}

export function importBackup(json: string): boolean {
  try {
    const data = JSON.parse(json);
    if (data.users) write("users", data.users);
    if (data.products) write("products", data.products);
    if (data.sales) write("sales", data.sales);
    if (data.shifts) write("shifts", data.shifts);
    if (data.settings) write("settings", data.settings);
    if (data.groups) write("groups", data.groups);
    if (data.suppliers) write("suppliers", data.suppliers);
    if (data.purchases) write("purchases", data.purchases);
    if (data.supplierPayments) write("supplierPayments", data.supplierPayments);
    if (data.stockMovements) write("stockMovements", data.stockMovements);
    if (data.receipt58) write("receiptDesign:58", data.receipt58);
    if (data.expenses) write("expenses", data.expenses);
    if (data.heldCarts) write("heldCarts", data.heldCarts);
    for (const k of ["customers", "customerPayments", "cuttings", "preorders"]) if (data[k]) write(k, data[k]);
    if (data.receipt80) write("receiptDesign:80", data.receipt80);
    if (data.layouts) for (const [k, v] of Object.entries(data.layouts as Record<string, unknown>)) write(`layout:${k}`, v);
    return true;
  } catch {
    return false;
  }
}

/** Automatic backup: downloads a dated JSON copy once per day when enabled. */
export function maybeAutoBackup() {
  const s = getSettings();
  if (!s.autoBackup) return;
  const today = new Date().toISOString().slice(0, 10);
  if (s.lastBackupAt === today) return;
  const n = native();
  if (n && s.backupFolder) {
    // Windows app: copy the real SQLite database file into the chosen folder
    n.backupDb(s.backupFolder).then((r) => {
      if (r.ok) saveSettings({ ...getSettings(), lastBackupAt: today });
    });
    return;
  }
  const blob = new Blob([exportBackup()], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `backup-${today}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  saveSettings({ ...s, lastBackupAt: today });
}

export function formatMoney(n: number, currency?: string): string {
  const unit = currency ?? getSettings().currency;
  return `${n.toLocaleString("en-GB")} ${unit}`.trim();
}

/** Settle the final invoice total to the nearest 250 IQD when enabled. */
export function roundToCash250(amount: number): number {
  return Math.round(amount / 250) * 250;
}

/** Round to nearest 250 only when cash rounding is on (default on; pass `rounding` to override). */
export function roundCash(amount: number, rounding?: boolean): number {
  const on = rounding ?? getSettings().cashRounding !== false;
  return on ? roundToCash250(amount) : amount;
}

/** Sum exact line amounts, apply the invoice discount, then optionally round once. */
export function saleTotal(items: ReadonlyArray<{ total: number }>, discount: number, rounding: boolean): number {
  return roundCash(Math.max(0, items.reduce((sum, item) => sum + item.total, 0) - discount), rounding);
}

/** Delivery orders: the fixed fee is added after rounding so it stays exact. */
export function saleTotalWithDelivery(items: ReadonlyArray<{ total: number }>, discount: number, rounding: boolean, fee: number): number {
  return saleTotal(items, discount, rounding) + Math.max(0, fee);
}

/** Parse an EAN-13 scale label barcode. Returns null when it isn't a scale label. */
export function parseScaleLabel(code: string, s: Settings, products: Product[]) {
  const c = code.trim();
  if (!s.labelBarcodeEnabled || !/^\d{13}$/.test(c)) return null;
  const prefixes = s.labelPrefixes.split(",").map((x) => x.trim()).filter(Boolean);
  const prefix = prefixes.find((x) => c.startsWith(x));
  if (!prefix) return null;
  const pluLen = Math.max(1, Math.min(6, s.labelPluLength || 5));
  const plu = c.slice(prefix.length, prefix.length + pluLen);
  const valueDigits = c.slice(prefix.length + pluLen, 12);
  const product = products.find((p) => p.plu && Number(p.plu) === Number(plu));
  if (!product) return { error: `لا يوجد منتج برقم الميزان ${Number(plu)}` } as const;
  const raw = Number(valueDigits);
  if (s.labelValueType === "price") {
    const total = raw;
    const qty = product.price > 0 ? Math.round((total / product.price) * 1000) / 1000 : 1;
    return { product, qty, total } as const;
  }
  const qty = raw / Math.pow(10, s.labelWeightDecimals ?? 3);
  if (qty <= 0) return { error: "الوزن في الملصق غير صحيح" } as const;
  return { product, qty, total: lineTotalWithOffer(product, qty) } as const;
}
