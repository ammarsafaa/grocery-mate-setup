export type UserRole = "admin" | "cashier";

export interface PosUser {
  id: string;
  name: string;
  pin: string; // numbers only
  role: UserRole;
  active: boolean;
}

export interface Product {
  id: string;
  name: string;
  barcode?: string;
  price: number; // per unit or per kg
  unit: "piece" | "kg";
  category: string;
  stock: number;
  active: boolean;
  image?: string | undefined; // small data URL
  groupId?: string | undefined;
  costPrice?: number;
  minStock?: number;
  plu?: string; // scale product code (PLU)
  // Extra prices (piece products)
  wholesalePrice?: number; // سعر الجملة للقطعة
  wholesaleMinQty?: number; // أقل كمية يتفعل عندها سعر الجملة تلقائياً
  cartonPrice?: number; // سعر الكرتونة الكاملة
  cartonQty?: number; // عدد القطع داخل الكرتونة
   offerQty?: number; // Piece bundle quantity or kg offer weight
   offerPrice?: number; // Total bundle/weight price, not per-unit price
  offerOff?: boolean; // Offer paused by admin; values kept for re-enabling
}

export interface ProductGroup {
  id: string;
  name: string;
  color: string;
  icon: string;
  order: number;
  active: boolean;
  image?: string | undefined; // small data URL
}

export interface CartItem {
  productId: string;
  name: string;
  unit: "piece" | "kg";
  price: number;
  qty: number; // pieces or weight in kg
  total: number;
}

export interface Sale {
  id: string;
  number: number;
  shiftId: string;
  userId: string;
  userName: string;
  items: CartItem[];
  total: number;
  createdAt: string; // ISO
  paid?: number;
  change?: number;
  terminal?: string | undefined; // cashier device code when multi-cashier sync is on
  discount?: number; // خصم ثابت على الفاتورة
  returnedAt?: string; // ISO — الفاتورة أُرجعت
  returnedBy?: string;
  /** طلب توصيل: بيانات الزبون وأجور التوصيل (الأجور داخلة ضمن total) */
  delivery?: { name: string; phone: string; address: string; fee: number };
  /** فاتورة آجل: مكتوبة على زبون ولم تدخل الصندوق */
  credit?: { customerId: string; customerName: string };
}

/** فاتورة معلّقة: تبقى محفوظة حتى لو انسد البرنامج */
export interface HeldCart {
  id: string;
  items: CartItem[];
  heldAt: string; // ISO
  userName: string;
  note?: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  active: boolean;
}

export interface PurchaseItem {
  productId: string;
  name: string;
  unit: "piece" | "kg";
  qty: number;
  cost: number;
  total: number;
}

export interface Purchase {
  id: string;
  number: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseItem[];
  total: number;
  paid: number;
  balance: number;
  createdAt: string;
  status: "posted" | "cancelled";
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  amount: number;
  note?: string;
  createdAt: string;
}

export type StockMovementType = "purchase" | "sale" | "return" | "adjustment" | "damage" | "purchase-cancel";

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  qty: number;
  balanceAfter: number;
  referenceId?: string;
  note?: string;
  userName?: string;
  createdAt: string;
}

export type ReceiptElementType = "logo" | "store" | "contact" | "invoice" | "date" | "cashier" | "items" | "totals" | "footer";

export interface ReceiptElement {
  id: ReceiptElementType;
  label: string;
  visible: boolean;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
  align: "right" | "center" | "left";
  spacing: number;
  divider: boolean;
  offsetX?: number;
  offsetY?: number;
}

export interface ReceiptDesign {
  paperWidth: 58 | 80;
  elements: ReceiptElement[];
  tableBorders?: boolean;
  logo?: string;
  address: string;
  phone: string;
  footer: string;
}

export interface Shift {
  id: string;
  userId: string;
  userName: string;
  openedAt: string;
  closedAt?: string;
  openingCash: number;
  closingCash?: number;
  salesTotal?: number;
  salesCount?: number;
}

export interface Settings {
  storeName: string;
  // Multi-cashier sync with an in-store SQL Server (per device, never synced)
  /** First-run SQL Server setup finished ("done") or skipped ("skipped"). */
  sqlSetup?: "done" | "skipped";
  syncEnabled?: boolean;
  /** true = this device hosts SQL Server itself (main cashier) — no IP/port needed. */
  sqlIsMain?: boolean;
  sqlHost?: string;
  sqlPort?: number;
  sqlDatabase?: string;
  sqlUser?: string;
  sqlPassword?: string;
  terminalCode?: string;
  currency: string;
  backupFolder: string;
  autoBackup: boolean;
  lastBackupAt?: string;
  scaleIp: string;
  scalePort: number;
  scaleMode: "lan" | "serial"; // lan = كيبل شبكة، serial = كيبل RS232
  scaleCom: string; // e.g. "COM3"
  scaleBaud: number; // e.g. 9600
  useProductGroups: boolean;
  pictureMode?: boolean; // big pictures + colored buttons for cashiers who can't read
  easyShift?: boolean; // auto-open shift after PIN + quick close button in POS
  speakTotals?: boolean; // say the total and change out loud
  colorPreset: "emerald" | "blue" | "red" | "amber" | "custom";
  colorMode: "dark" | "light";
  customColor: string;
  productFont: "Cairo" | "Tajawal" | "Noto Kufi Arabic" | "Arial";
  productFontSize: number;
  productTileWidth?: number;
  printerName: string;
  paperWidth: 58 | 80;
  autoPrint: boolean;
  printCopies: number;
  autoCut: boolean;
  openDrawer: boolean;
  labelBarcodeEnabled: boolean;
  useScale: boolean;
  // Aclas LS6 label scale (LAN): products/prices are sent to the scale
  aclasEnabled?: boolean;
  aclasIp?: string;
  aclasAutoSend?: boolean;
  labelPrefixes: string; // comma separated, e.g. "20,21,22"
  labelPluLength: number;
  labelValueType: "weight" | "price";
  labelWeightDecimals: number;
  discountEnabled?: boolean; // زر خصم على الفاتورة في نقطة البيع
  deliveryEnabled?: boolean; // زر توصيل في نقطة البيع
  deliveryFee?: number; // أجور توصيل ثابتة تُضاف لمجموع فاتورة التوصيل
  deliveryNameOptional?: boolean; // اسم الزبون اختياري في طلب التوصيل (افتراضياً إلزامي)
  deliveryPhoneOptional?: boolean; // رقم الهاتف اختياري في طلب التوصيل (افتراضياً إلزامي)
  deliveryAddressOptional?: boolean; // العنوان اختياري في طلب التوصيل (افتراضياً إلزامي)
  cashRounding?: boolean; // تقريب مجموع الفاتورة فقط لأقرب 250 دينار (افتراضياً مفعّل)
  showChange?: boolean; // عرض خانة الباقي بنافذة الدفع (افتراضياً ظاهرة)
  telegramEnabled?: boolean;
  telegramToken?: string;
  telegramChatIds?: string; // comma separated
}

export interface LicenseState {
  activated: boolean;
  key?: string;
  machineId?: string;
  activatedAt?: string;
}

export interface Expense {
  id: string;
  title: string;
  category: string;
  amount: number;
  note?: string;
  userName?: string;
  createdAt: string;
}
