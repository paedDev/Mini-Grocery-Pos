import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Camera,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  AlertTriangle,
  UserPlus,
  X,
  ImagePlus,
  Pencil,
} from 'lucide-react';
import type {
  CartItem,
  Customer,
  Product,
  ReceiptData,
  Sale,
  SaleItem,
  StoreSettings,
} from '../types';
import { api } from '../lib/api';
import { formatPHP, formatQty, roundMoney, roundQty } from '../lib/format';
import { playErrorBeep, playScanBeep, playSuccessChime } from '../lib/sound';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { CameraScannerModal } from '../components/CameraScannerModal';
import { compressProductImage } from '../lib/image';

interface PosPageProps {
  settings: StoreSettings;
  onRefreshGlobal: () => void;
  onOpenReceipt: (receipt: ReceiptData) => void;
}

const PHP_BILLS = [20, 50, 100, 200, 500, 1000];
const DECIMAL_PRESETS = [0.25, 0.5, 1, 2];

export function PosPage({
  settings,
  onRefreshGlobal,
  onOpenReceipt,
}: PosPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountInput, setDiscountInput] = useState('');

  // Modals & notifications
  const [cameraOpen, setCameraOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);
  const [lastCompleted, setLastCompleted] = useState<{
    sale: Sale;
    items: SaleItem[];
    warnings: string[];
  } | null>(null);

  // Checkout state
  const [paymentMethod, setPaymentMethod] = useState<
    'cash' | 'gcash' | 'utang' | 'split'
  >('cash');
  const [tenderedInput, setTenderedInput] = useState('');
  const [splitCashInput, setSplitCashInput] = useState('');
  const [gcashRefNo, setGcashRefNo] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Quick-add product for unknown barcode
  const [qaName, setQaName] = useState('');
  const [qaCategory, setQaCategory] = useState('General');
  const [qaUnit, setQaUnit] = useState('pcs');
  const [qaCost, setQaCost] = useState('');
  const [qaPrice, setQaPrice] = useState('');
  const [qaStock, setQaStock] = useState('10');
  const [qaImage, setQaImage] = useState<string | null>(null);
  const [qaSaving, setQaSaving] = useState(false);

  // Inline cart price edit
  const [editingPriceId, setEditingPriceId] = useState<number | null>(null);
  const [editingPriceVal, setEditingPriceVal] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    try {
      const [prodRes, custRes] = await Promise.all([
        api.getProducts(),
        api.getCustomers(),
      ]);
      setProducts(prodRes.products);
      setCategories(prodRes.categories);
      setCustomers(custRes.customers);
    } catch (err) {
      setScanNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load store items',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Clear toast notice after 3.5s
  useEffect(() => {
    if (!scanNotice) return;
    const t = setTimeout(() => setScanNotice(null), 3500);
    return () => clearTimeout(t);
  }, [scanNotice]);

  const addToCart = useCallback((product: Product, addQty = 1) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          product,
          qty: roundQty(next[idx].qty + addQty),
        };
        return next;
      }
      return [
        ...prev,
        { product, qty: roundQty(addQty), unitPrice: product.selling_price },
      ];
    });
  }, []);

  const handleBarcodeScanned = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      const localMatch = products.find((p) => p.barcode === code);
      if (localMatch) {
        addToCart(localMatch, 1);
        playScanBeep();
        setScanNotice({
          type: localMatch.stock_qty <= 0 ? 'warn' : 'ok',
          text:
            localMatch.stock_qty <= 0
              ? `Added ${localMatch.name} (Stock is ${localMatch.stock_qty} ${localMatch.unit} — checkout allowed)`
              : `Scanned: ${localMatch.name} (${formatPHP(localMatch.selling_price)})`,
        });
        return;
      }

      try {
        const res = await api.getProductByBarcode(code);
        addToCart(res.product, 1);
        playScanBeep();
        setScanNotice({
          type: 'ok',
          text: `Scanned: ${res.product.name}`,
        });
        loadData();
      } catch {
        playErrorBeep();
        setUnknownBarcode(code);
        setQaName('');
        setQaCategory('General');
        setQaUnit('pcs');
        setQaCost('');
        setQaPrice('');
        setQaStock('10');
        setQaImage(null);
      }
    },
    [products, addToCart, loadData]
  );

  // Global USB / Bluetooth barcode scanner listener (paused when modal is open)
  useBarcodeScanner({
    enabled: !checkoutOpen && !cameraOpen && !unknownBarcode,
    onScan: handleBarcodeScanned,
  });

  // Keyboard shortcuts: F2 focus search, F4 checkout, Esc close modals
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (cart.length > 0 && !checkoutOpen && !unknownBarcode) {
          openCheckout();
        }
      } else if (e.key === 'Escape') {
        if (checkoutOpen) setCheckoutOpen(false);
        if (unknownBarcode) setUnknownBarcode(null);
        if (cameraOpen) setCameraOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory === 'Quick Items' && !p.is_quick_item) return false;
      if (
        selectedCategory !== 'All' &&
        selectedCategory !== 'Quick Items' &&
        p.category !== selectedCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  const subtotal = useMemo(
    () =>
      roundMoney(
        cart.reduce((sum, c) => sum + c.qty * c.unitPrice, 0)
      ),
    [cart]
  );

  const discount = useMemo(() => {
    const val = Math.max(0, roundMoney(Number(discountInput) || 0));
    return Math.min(val, subtotal);
  }, [discountInput, subtotal]);

  const totalAmount = roundMoney(subtotal - discount);

  function openCheckout() {
    setCheckoutError(null);
    setPaymentMethod('cash');
    setTenderedInput(String(totalAmount));
    setSplitCashInput('');
    setGcashRefNo('');
    setCheckoutOpen(true);
  }

  function updateItemQty(productId: number, nextQty: number) {
    const clean = roundQty(nextQty);
    if (clean <= 0) {
      setCart((prev) => prev.filter((c) => c.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((c) =>
        c.product.id === productId ? { ...c, qty: clean } : c
      )
    );
  }

  function updateItemPrice(productId: number, nextPrice: number) {
    const clean = Math.max(0, roundMoney(nextPrice));
    setCart((prev) =>
      prev.map((c) =>
        c.product.id === productId ? { ...c, unitPrice: clean } : c
      )
    );
    setEditingPriceId(null);
  }

  async function handleSearchEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    const term = search.trim();
    if (!term) return;
    e.preventDefault();

    const exactBarcode = products.find((p) => p.barcode === term);
    if (exactBarcode) {
      addToCart(exactBarcode, 1);
      playScanBeep();
      setSearch('');
      setScanNotice({
        type: 'ok',
        text: `Added ${exactBarcode.name}`,
      });
      return;
    }

    if (filteredProducts.length === 1) {
      addToCart(filteredProducts[0], 1);
      playScanBeep();
      setSearch('');
      return;
    }

    // Looks like a numeric/alphanumeric barcode not in catalog
    if (/^[0-9A-Za-z-]{4,}$/.test(term) && filteredProducts.length === 0) {
      setSearch('');
      await handleBarcodeScanned(term);
    }
  }

  async function handleQuickAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!quickCustName.trim()) return;
    try {
      const res = await api.createCustomer({
        name: quickCustName.trim(),
        phone: quickCustPhone.trim(),
      });
      setCustomers((prev) => [res.customer, ...prev]);
      setSelectedCustomerId(String(res.customer.id));
      setQuickCustName('');
      setQuickCustPhone('');
      setQuickCustOpen(false);
    } catch (err) {
      setCheckoutError(
        err instanceof Error ? err.message : 'Failed to create customer'
      );
    }
  }

  async function handleCompleteSale(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) return;

    setCheckoutError(null);
    setSubmitting(true);

    try {
      const cashTendered = roundMoney(Number(tenderedInput) || 0);
      const splitCash = Math.min(
        totalAmount,
        Math.max(0, roundMoney(Number(splitCashInput) || 0))
      );
      const splitUtang = roundMoney(totalAmount - splitCash);

      if (paymentMethod === 'cash' && cashTendered < totalAmount) {
        setCheckoutError('Cash tendered must be at least the total amount.');
        setSubmitting(false);
        return;
      }
      if (
        (paymentMethod === 'utang' ||
          (paymentMethod === 'split' && splitUtang > 0)) &&
        !selectedCustomerId
      ) {
        setCheckoutError('Please select or add a customer for Utang.');
        setSubmitting(false);
        return;
      }

      const res = await api.createSale({
        items: cart.map((c) => ({
          product_id: c.product.id,
          qty: c.qty,
          unit_price: c.unitPrice,
        })),
        discount,
        payment_method: paymentMethod,
        amount_tendered: paymentMethod === 'cash' ? cashTendered : splitCash,
        cash_paid: paymentMethod === 'split' ? splitCash : undefined,
        utang_amount: paymentMethod === 'split' ? splitUtang : undefined,
        customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
        gcash_ref_no: paymentMethod === 'gcash' ? gcashRefNo.trim() : '',
      });

      playSuccessChime();
      setCart([]);
      setDiscountInput('');
      setCheckoutOpen(false);
      setLastCompleted(res);

      if (settings.auto_open_receipt === 'true') {
        onOpenReceipt({ kind: 'sale', sale: res.sale, items: res.items });
      }

      await loadData();
      onRefreshGlobal();
    } catch (err) {
      playErrorBeep();
      setCheckoutError(
        err instanceof Error ? err.message : 'Failed to complete checkout'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickAddProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!unknownBarcode || !qaName.trim()) return;
    setQaSaving(true);
    try {
      const res = await api.createProduct({
        barcode: unknownBarcode,
        name: qaName.trim(),
        category: qaCategory.trim() || 'General',
        unit: qaUnit.trim() || 'pcs',
        image_url: qaImage,
        cost_price: Number(qaCost) || 0,
        selling_price: Number(qaPrice) || 0,
        stock_qty: Number(qaStock) || 0,
      });
      setProducts((prev) => [res.product, ...prev]);
      addToCart(res.product, 1);
      playScanBeep();
      setScanNotice({
        type: 'ok',
        text: `Added new item "${res.product.name}" and placed in cart`,
      });
      setUnknownBarcode(null);
      onRefreshGlobal();
    } catch (err) {
      setScanNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save product',
      });
    } finally {
      setQaSaving(false);
    }
  }

  async function handleSeedDemo() {
    try {
      const res = await api.seedDemoProducts();
      await loadData();
      onRefreshGlobal();
      setScanNotice({
        type: 'ok',
        text: `Loaded ${res.inserted} sample Philippine mini-grocery items!`,
      });
    } catch (err) {
      setScanNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load sample items',
      });
    }
  }

  const selectedCustomer = customers.find(
    (c) => String(c.id) === selectedCustomerId
  );
  const splitCashVal = Math.min(
    totalAmount,
    Math.max(0, roundMoney(Number(splitCashInput) || 0))
  );
  const splitUtangVal = roundMoney(totalAmount - splitCashVal);
  const utangAddPreview =
    paymentMethod === 'utang'
      ? totalAmount
      : paymentMethod === 'split'
        ? splitUtangVal
        : 0;
  const willExceedLimit =
    selectedCustomer &&
    selectedCustomer.credit_limit !== null &&
    selectedCustomer.credit_limit > 0 &&
    selectedCustomer.current_balance + utangAddPreview >
      selectedCustomer.credit_limit;

  const cashChangePreview = roundMoney(
    (Number(tenderedInput) || 0) - totalAmount
  );

  return (
    <div className="space-y-3">
      {/* Non-blocking Sale Complete Banner */}
      {lastCompleted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 shadow-xs">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-emerald-950">
                <span>Sale Complete — {lastCompleted.sale.receipt_no}</span>
                <span className="rounded-lg bg-emerald-600 px-2 py-0.5 text-xs text-white">
                  {formatPHP(lastCompleted.sale.total_amount)}
                </span>
                {lastCompleted.sale.change_due > 0 && (
                  <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                    Change: {formatPHP(lastCompleted.sale.change_due)}
                  </span>
                )}
              </div>
              {lastCompleted.warnings.length > 0 && (
                <div className="mt-1 space-y-0.5 text-xs text-amber-800">
                  {lastCompleted.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenReceipt({
                  kind: 'sale',
                  sale: lastCompleted.sale,
                  items: lastCompleted.items,
                })
              }
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Printer className="h-4 w-4" />
              <span>Print Receipt</span>
            </button>
            <button
              type="button"
              onClick={() => setLastCompleted(null)}
              className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Scan toast notice */}
      {scanNotice && (
        <div
          className={`flex items-center justify-between rounded-xl px-4 py-2.5 text-sm font-medium ${
            scanNotice.type === 'ok'
              ? 'border border-emerald-200 bg-white text-emerald-800 shadow-xs'
              : scanNotice.type === 'warn'
                ? 'border border-amber-200 bg-amber-50 text-amber-900'
                : 'border border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{scanNotice.text}</span>
          <button
            type="button"
            onClick={() => setScanNotice(null)}
            className="ml-3 opacity-60 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main 2-column POS Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT: Search, Scanner & Product Grid */}
        <section className="flex flex-col gap-3 lg:col-span-7 xl:col-span-8">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchEnter}
                  placeholder="Scan barcode or search item name... (F2)"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-10 pl-10 text-sm focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                title="Scan barcode using webcam or camera"
              >
                <Camera className="h-4 w-4 text-emerald-600" />
                <span className="hidden sm:inline">Camera Scan</span>
              </button>

              <div className="hidden items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-medium text-slate-600 xl:flex">
                <Barcode className="h-4 w-4 text-emerald-600" />
                <span>USB Scanner Ready</span>
              </div>
            </div>

            {/* Category Pills */}
            <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
              {['All', 'Quick Items', ...categories].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    selectedCategory === cat
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Product Grid */}
          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Loading store items...
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <ShoppingBag className="mx-auto h-10 w-10 text-slate-300" />
              <h2 className="mt-3 text-base font-bold text-slate-800">
                Your store catalog is empty
              </h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                Scan any product barcode to quick-add it, add items in Inventory, or load sample Philippine grocery items to try out the POS right away.
              </p>
              <button
                type="button"
                onClick={handleSeedDemo}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Sparkles className="h-4 w-4" />
                <span>Load Sample Grocery Items</span>
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No items match &ldquo;{search}&rdquo;. Press Enter if you entered a new barcode to quick-add it.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((product) => {
                const isOut = product.stock_qty <= 0;
                const isLow =
                  !isOut && product.stock_qty <= product.low_stock_threshold;
                const inCart = cart.find((c) => c.product.id === product.id);

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => {
                      addToCart(product, 1);
                      playScanBeep();
                    }}
                    className={`group relative flex flex-col justify-between rounded-2xl border bg-white p-3 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-sm active:translate-y-0 ${
                      inCart
                        ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                        : 'border-slate-200'
                    }`}
                  >
                    {inCart && (
                      <span className="absolute -top-2 -right-2 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white shadow-xs">
                        {formatQty(inCart.qty)}
                      </span>
                    )}

                    <div>
                      {product.image_url && (
                        <div className="mb-2.5 h-24 w-full overflow-hidden rounded-xl bg-slate-100">
                          <img
                            src={product.image_url}
                            alt={product.name}
                            className="h-full w-full object-cover transition group-hover:scale-105"
                          />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-medium text-slate-400">
                          {product.category}
                        </span>
                        {product.allow_decimal === 1 && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            /{product.unit}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-slate-900 group-hover:text-emerald-700">
                        {product.name}
                      </h3>
                    </div>

                    <div className="mt-3 flex items-end justify-between gap-1 border-t border-slate-100 pt-2">
                      <div>
                        <div className="text-base font-bold text-slate-900">
                          {formatPHP(product.selling_price)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          per {product.unit}
                        </div>
                      </div>
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                          isOut
                            ? 'bg-rose-100 text-rose-700'
                            : isLow
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {formatQty(product.stock_qty)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT: Active Cart */}
        <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs lg:sticky lg:top-20 lg:col-span-5 lg:max-h-[calc(100vh-6.5rem)] xl:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-5 w-5 text-emerald-600" />
              <h2 className="font-bold text-slate-900">Current Cart</h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                {cart.length} item{cart.length === 1 ? '' : 's'}
              </span>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setDiscountInput('');
                }}
                className="text-xs font-semibold text-rose-600 hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto px-4">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center text-slate-400">
                <Barcode className="h-10 w-10 opacity-40" />
                <p className="mt-2 text-sm font-medium text-slate-500">
                  Cart is empty
                </p>
                <p className="text-xs">
                  Tap an item or scan a barcode to start a sale
                </p>
              </div>
            ) : (
              cart.map(({ product, qty, unitPrice }) => {
                const lineTotal = roundMoney(qty * unitPrice);
                const overStock = qty > product.stock_qty;
                const priceChanged = unitPrice !== product.selling_price;

                return (
                  <div key={product.id} className="py-3">
                    <div className="flex items-start justify-between gap-2">
                      {product.image_url && (
                        <img
                          src={product.image_url}
                          alt={product.name}
                          className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900">
                          {product.name}
                        </div>
                        {editingPriceId === product.id ? (
                          <div className="mt-1 flex items-center gap-1">
                            <span className="text-xs text-slate-500">₱</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              autoFocus
                              value={editingPriceVal}
                              onChange={(e) => setEditingPriceVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  updateItemPrice(product.id, Number(editingPriceVal));
                                } else if (e.key === 'Escape') {
                                  setEditingPriceId(null);
                                }
                              }}
                              className="w-20 rounded-md border border-emerald-400 px-1.5 py-0.5 text-xs font-bold focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateItemPrice(product.id, Number(editingPriceVal))
                              }
                              className="rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                            >
                              Set
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPriceId(product.id);
                              setEditingPriceVal(String(unitPrice));
                            }}
                            className="group/price inline-flex items-center gap-1 text-xs text-slate-500 hover:text-emerald-700"
                            title="Tap to adjust price for this sale"
                          >
                            <span className={priceChanged ? 'font-bold text-indigo-700' : ''}>
                              {formatPHP(unitPrice)} / {product.unit}
                            </span>
                            <Pencil className="h-3 w-3 opacity-50 group-hover/price:opacity-100" />
                          </button>
                        )}
                        {overStock && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>
                              Stock is {formatQty(product.stock_qty, product.unit)} (allowed)
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-slate-900">
                          {formatPHP(lineTotal)}
                        </div>
                        <button
                          type="button"
                          onClick={() => updateItemQty(product.id, 0)}
                          className="mt-0.5 text-slate-400 hover:text-rose-600"
                          title="Remove item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateItemQty(
                              product.id,
                              qty - (product.allow_decimal ? 0.25 : 1)
                            )
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          step={product.allow_decimal ? '0.05' : '1'}
                          min="0"
                          value={qty}
                          onChange={(e) =>
                            updateItemQty(product.id, Number(e.target.value))
                          }
                          className="h-8 w-16 rounded-lg border border-slate-300 text-center text-sm font-semibold focus:border-emerald-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateItemQty(
                              product.id,
                              qty + (product.allow_decimal ? 0.25 : 1)
                            )
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {product.allow_decimal === 1 && (
                        <div className="flex items-center gap-1">
                          {DECIMAL_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => updateItemQty(product.id, preset)}
                              className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                                qty === preset
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                              }`}
                            >
                              {preset} {product.unit}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Cart Totals & Checkout CTA */}
          <div className="space-y-3 border-t border-slate-200 bg-slate-50/70 p-4 rounded-b-2xl">
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-semibold">{formatPHP(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span>Discount (₱)</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0.00"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-sm font-semibold focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-lg font-extrabold text-slate-900">
                <span>Total</span>
                <span className="text-emerald-700">{formatPHP(totalAmount)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={cart.length === 0}
              onClick={openCheckout}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CreditCard className="h-5 w-5" />
              <span>Checkout (F4)</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Camera Scanner Modal */}
      <CameraScannerModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={handleBarcodeScanned}
      />

      {/* Checkout Modal */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Complete Checkout
                </h2>
                <p className="text-xs text-slate-500">
                  Total Due:{' '}
                  <strong className="text-emerald-700">
                    {formatPHP(totalAmount)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCompleteSale} className="space-y-4 p-5">
              {/* Payment Method Selector */}
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 'cash', label: 'Cash' },
                    { id: 'gcash', label: 'GCash' },
                    { id: 'utang', label: 'Utang' },
                    { id: 'split', label: 'Cash+Utang' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(m.id);
                      setCheckoutError(null);
                    }}
                    className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                      paymentMethod === m.id
                        ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* CASH PAYMENT */}
              {paymentMethod === 'cash' && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Cash Received (₱)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      autoFocus
                      value={tenderedInput}
                      onChange={(e) => setTenderedInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-bold focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTenderedInput(String(totalAmount))}
                      className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      Exact ({formatPHP(totalAmount)})
                    </button>
                    {PHP_BILLS.map((bill) => (
                      <button
                        key={bill}
                        type="button"
                        onClick={() => setTenderedInput(String(bill))}
                        className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
                      >
                        ₱{bill}
                      </button>
                    ))}
                  </div>

                  <div
                    className={`flex items-center justify-between rounded-xl px-4 py-3 ${
                      cashChangePreview >= 0
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'bg-rose-50 text-rose-800'
                    }`}
                  >
                    <span className="text-sm font-semibold">
                      {cashChangePreview >= 0 ? 'Change Due' : 'Short By'}
                    </span>
                    <span className="text-xl font-extrabold">
                      {formatPHP(Math.abs(cashChangePreview))}
                    </span>
                  </div>
                </div>
              )}

              {/* GCASH PAYMENT */}
              {paymentMethod === 'gcash' && (
                <div className="space-y-3">
                  <div className="rounded-xl bg-blue-50 p-3 text-xs text-blue-900">
                    Customer sends <strong>{formatPHP(totalAmount)}</strong> to your store GCash. Your <strong>GCash Wallet</strong> balance will automatically increase by {formatPHP(totalAmount)}.
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      GCash Reference # (Optional)
                    </label>
                    <input
                      type="text"
                      value={gcashRefNo}
                      onChange={(e) => setGcashRefNo(e.target.value)}
                      placeholder="e.g. 9012 3456 7890"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* SPLIT CASH + UTANG */}
              {paymentMethod === 'split' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Cash Paid Now (₱)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={totalAmount}
                      value={splitCashInput}
                      onChange={(e) => setSplitCashInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Remaining to Utang
                    </label>
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-base font-bold text-amber-900">
                      {formatPHP(splitUtangVal)}
                    </div>
                  </div>
                </div>
              )}

              {/* CUSTOMER PICKER FOR UTANG OR SPLIT */}
              {(paymentMethod === 'utang' || paymentMethod === 'split') && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600">
                      Select Utang Customer
                    </label>
                    <button
                      type="button"
                      onClick={() => setQuickCustOpen((v) => !v)}
                      className="flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>{quickCustOpen ? 'Cancel' : 'New Customer'}</span>
                    </button>
                  </div>

                  {quickCustOpen ? (
                    <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <input
                        type="text"
                        placeholder="Customer Name *"
                        value={quickCustName}
                        onChange={(e) => setQuickCustName(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                      <input
                        type="text"
                        placeholder="Phone (optional)"
                        value={quickCustPhone}
                        onChange={(e) => setQuickCustPhone(e.target.value)}
                        className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleQuickAddCustomer}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Add
                      </button>
                    </div>
                  ) : (
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">-- Choose customer --</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — Current Bal: {formatPHP(c.current_balance)}
                          {c.credit_limit ? ` (Limit: ${formatPHP(c.credit_limit)})` : ''}
                        </option>
                      ))}
                    </select>
                  )}

                  {willExceedLimit && selectedCustomer && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>
                        New balance ({formatPHP(selectedCustomer.current_balance + utangAddPreview)}) exceeds {selectedCustomer.name}&apos;s credit limit of {formatPHP(selectedCustomer.credit_limit || 0)}. You may still proceed to override.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {checkoutError && (
                <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  {checkoutError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setCheckoutOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : `Confirm Sale (${formatPHP(totalAmount)})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unknown Barcode Quick-Add Modal */}
      {unknownBarcode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Barcode Not Found — Quick Add
                </h2>
                <p className="font-mono text-xs text-emerald-700">
                  Barcode: {unknownBarcode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnknownBarcode(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleQuickAddProduct} className="space-y-3 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={qaName}
                  onChange={(e) => setQaName(e.target.value)}
                  placeholder="e.g. Lucky Me Pancit Canton"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Category
                  </label>
                  <input
                    type="text"
                    value={qaCategory}
                    onChange={(e) => setQaCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Unit
                  </label>
                  <select
                    value={qaUnit}
                    onChange={(e) => setQaUnit(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="pcs">pcs</option>
                    <option value="pack">pack</option>
                    <option value="bottle">bottle</option>
                    <option value="can">can</option>
                    <option value="sachet">sachet</option>
                    <option value="box">box</option>
                    <option value="kg">kg (decimal)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Cost (₱)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={qaCost}
                    onChange={(e) => setQaCost(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Sell Price (₱) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={qaPrice}
                    onChange={(e) => setQaPrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Stock Qty
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={qaStock}
                    onChange={(e) => setQaStock(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Product Photo (Optional)
                </label>
                <div className="flex items-center gap-3">
                  {qaImage ? (
                    <img
                      src={qaImage}
                      alt="Preview"
                      className="h-14 w-14 rounded-xl border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-400">
                      <ImagePlus className="h-5 w-5" />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <label className="cursor-pointer rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      Choose Photo
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUrl = await compressProductImage(file);
                            setQaImage(dataUrl);
                          } catch {
                            // ignore invalid file
                          }
                        }}
                      />
                    </label>
                    {qaImage && (
                      <button
                        type="button"
                        onClick={() => setQaImage(null)}
                        className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnknownBarcode(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={qaSaving}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {qaSaving ? 'Saving...' : 'Save & Add to Cart'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
