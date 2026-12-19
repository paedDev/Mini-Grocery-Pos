import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  History,
  ImagePlus,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { Product, ProductSummary, StockMovement } from '../types';
import { api } from '../lib/api';
import { formatDateTime, formatPHP, formatQty, roundMoney } from '../lib/format';
import { compressProductImage } from '../lib/image';
import { CameraScannerModal } from '../components/CameraScannerModal';

interface InventoryPageProps {
  onRefreshGlobal: () => void;
}

const DEFAULT_SUMMARY: ProductSummary = {
  totalSkus: 0,
  lowStockCount: 0,
  outOfStockCount: 0,
  totalCostValue: 0,
  totalRetailValue: 0,
};

const UNIT_OPTIONS = ['pcs', 'pack', 'bottle', 'can', 'sachet', 'box', 'kg', 'g', 'L', 'ml'];
const DECIMAL_UNITS = new Set(['kg', 'g', 'L', 'ml']);

export function InventoryPage({ onRefreshGlobal }: InventoryPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [summary, setSummary] = useState<ProductSummary>(DEFAULT_SUMMARY);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inline quick price editing
  const [quickEditId, setQuickEditId] = useState<number | null>(null);
  const [quickCost, setQuickCost] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);

  // Add/Edit Product Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [fBarcode, setFBarcode] = useState('');
  const [fName, setFName] = useState('');
  const [fCategory, setFCategory] = useState('General');
  const [fUnit, setFUnit] = useState('pcs');
  const [fAllowDecimal, setFAllowDecimal] = useState(false);
  const [fIsQuick, setFIsQuick] = useState(false);
  const [fCost, setFCost] = useState('');
  const [fPrice, setFPrice] = useState('');
  const [fStock, setFStock] = useState('0');
  const [fThreshold, setFThreshold] = useState('5');
  const [fImage, setFImage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  // Restock / Recount Modal
  const [restockTarget, setRestockTarget] = useState<Product | null>(null);
  const [restockMode, setRestockMode] = useState<'add' | 'set'>('add');
  const [restockQty, setRestockQty] = useState('');
  const [restockCost, setRestockCost] = useState('');
  const [restockNote, setRestockNote] = useState('');
  const [restockSaving, setRestockSaving] = useState(false);

  // Stock History Modal
  const [historyTarget, setHistoryTarget] = useState<Product | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadProducts = useCallback(async () => {
    try {
      const res = await api.getProducts({
        q: search.trim() || undefined,
        category: categoryFilter,
        lowStockOnly,
      });
      setProducts(res.products);
      setCategories(res.categories);
      setSummary(res.summary);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load products',
      });
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, lowStockOnly]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  function openAddModal() {
    setEditingProduct(null);
    setFBarcode('');
    setFName('');
    setFCategory('General');
    setFUnit('pcs');
    setFAllowDecimal(false);
    setFIsQuick(false);
    setFCost('');
    setFPrice('');
    setFStock('0');
    setFThreshold('5');
    setFImage(null);
    setFormError(null);
    setFormOpen(true);
  }

  function openEditModal(p: Product) {
    setEditingProduct(p);
    setFBarcode(p.barcode ?? '');
    setFName(p.name);
    setFCategory(p.category);
    setFUnit(p.unit);
    setFAllowDecimal(p.allow_decimal === 1);
    setFIsQuick(p.is_quick_item === 1);
    setFCost(String(p.cost_price));
    setFPrice(String(p.selling_price));
    setFStock(String(p.stock_qty));
    setFThreshold(String(p.low_stock_threshold));
    setFImage(p.image_url ?? null);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!fName.trim()) {
      setFormError('Product name is required');
      return;
    }
    setFormError(null);
    setFormSaving(true);
    try {
      const payload = {
        barcode: fBarcode.trim() || null,
        name: fName.trim(),
        category: fCategory.trim() || 'General',
        unit: fUnit.trim() || 'pcs',
        image_url: fImage,
        allow_decimal: fAllowDecimal ? 1 : 0,
        is_quick_item: fIsQuick ? 1 : 0,
        cost_price: Number(fCost) || 0,
        selling_price: Number(fPrice) || 0,
        stock_qty: Number(fStock) || 0,
        low_stock_threshold: Number(fThreshold) || 0,
      };
      if (editingProduct) {
        await api.updateProduct(editingProduct.id, payload);
        setNotice({ type: 'ok', text: `Updated "${payload.name}"` });
      } else {
        await api.createProduct(payload);
        setNotice({ type: 'ok', text: `Added "${payload.name}"` });
      }
      setFormOpen(false);
      await loadProducts();
      onRefreshGlobal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save item');
    } finally {
      setFormSaving(false);
    }
  }

  async function handleQuickPriceSave(product: Product) {
    setQuickSaving(true);
    try {
      await api.updateProduct(product.id, {
        cost_price: Number(quickCost) || 0,
        selling_price: Number(quickPrice) || 0,
      });
      setQuickEditId(null);
      setNotice({
        type: 'ok',
        text: `Updated price for ${product.name} to ${formatPHP(Number(quickPrice) || 0)}`,
      });
      await loadProducts();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update price',
      });
    } finally {
      setQuickSaving(false);
    }
  }

  function openRestockModal(p: Product) {
    setRestockTarget(p);
    setRestockMode('add');
    setRestockQty('');
    setRestockCost(String(p.cost_price));
    setRestockNote('');
  }

  async function handleRestockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!restockTarget) return;
    const val = Number(restockQty);
    if (!Number.isFinite(val) || (restockMode === 'add' && val === 0)) return;
    setRestockSaving(true);
    try {
      await api.restockProduct(restockTarget.id, {
        mode: restockMode,
        qty: val,
        reason: restockMode === 'set' ? 'recount' : 'restock',
        unit_cost: restockCost !== '' ? Number(restockCost) : undefined,
        note: restockNote.trim() || undefined,
      });
      setNotice({
        type: 'ok',
        text:
          restockMode === 'set'
            ? `Stock recounted for ${restockTarget.name} (${val} ${restockTarget.unit})`
            : `Restocked ${restockTarget.name} (${val > 0 ? '+' : ''}${val} ${restockTarget.unit})`,
      });
      setRestockTarget(null);
      await loadProducts();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update stock',
      });
    } finally {
      setRestockSaving(false);
    }
  }

  async function openHistory(p: Product) {
    setHistoryTarget(p);
    setHistoryLoading(true);
    try {
      const res = await api.getProductMovements(p.id);
      setMovements(res.movements);
    } catch {
      setMovements([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleDelete(p: Product) {
    if (!window.confirm(`Remove "${p.name}" from active store products?`)) return;
    try {
      await api.deleteProduct(p.id);
      setNotice({ type: 'ok', text: `Removed "${p.name}"` });
      await loadProducts();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete product',
      });
    }
  }

  async function handleSeedDemo() {
    try {
      const res = await api.seedDemoProducts();
      setNotice({
        type: 'ok',
        text: `Added ${res.inserted} sample grocery items!`,
      });
      await loadProducts();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to seed sample items',
      });
    }
  }

  const previewProfit = roundMoney((Number(fPrice) || 0) - (Number(fCost) || 0));

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Total Products</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900">
            {summary.totalSkus}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setLowStockOnly((v) => !v)}
          className={`rounded-2xl border p-4 text-left shadow-2xs transition ${
            lowStockOnly
              ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-400/30'
              : 'border-amber-200 bg-white hover:bg-amber-50/40'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-amber-700">
            <span>Low Stock Alerts</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="mt-1 text-2xl font-extrabold text-amber-800">
            {summary.lowStockCount}
          </div>
        </button>
        <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-rose-600">Out / Negative Stock</div>
          <div className="mt-1 text-2xl font-extrabold text-rose-700">
            {summary.outOfStockCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Inventory Cost</div>
          <div className="mt-1 text-xl font-extrabold text-slate-900">
            {formatPHP(summary.totalCostValue)}
          </div>
        </div>
        <div className="col-span-2 rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xs lg:col-span-1">
          <div className="text-xs font-semibold text-emerald-700">Retail Value</div>
          <div className="mt-1 text-xl font-extrabold text-emerald-700">
            {formatPHP(summary.totalRetailValue)}
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl px-4 py-2.5 text-sm font-medium ${
            notice.type === 'ok'
              ? 'border border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Search & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, barcode, or category..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pr-4 pl-10 text-sm focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
          >
            <option value="All">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setLowStockOnly((v) => !v)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
              lowStockOnly
                ? 'border-amber-500 bg-amber-500 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Low Stock Only</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {summary.totalSkus === 0 && (
            <button
              type="button"
              onClick={handleSeedDemo}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Sparkles className="h-4 w-4" />
              <span>Load Samples</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-xs hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* Product Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Loading inventory...
          </div>
        ) : products.length === 0 ? (
          <div className="p-12 text-center">
            <Package className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-600">
              No products found
            </p>
            <p className="text-xs text-slate-400">
              Click &ldquo;Add Product&rdquo; to add items with photos, barcodes, and prices.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Cost &amp; Sell Price</th>
                  <th className="px-4 py-3">Profit / Unit</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => {
                  const unitProfit = roundMoney(p.selling_price - p.cost_price);
                  const isOut = p.stock_qty <= 0;
                  const isLow = !isOut && p.stock_qty <= p.low_stock_threshold;
                  const isQuickEditing = quickEditId === p.id;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                            title="Click to add or change photo"
                          >
                            {p.image_url ? (
                              <img
                                src={p.image_url}
                                alt={p.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400 group-hover:text-emerald-600">
                                <ImagePlus className="h-5 w-5" />
                              </div>
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-slate-900">
                              <span className="truncate">{p.name}</span>
                              {p.is_quick_item === 1 && (
                                <Star
                                  className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500"
                                  aria-label="Pinned Quick Item"
                                />
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span className="font-mono">
                                {p.barcode || 'No barcode'}
                              </span>
                              <span>•</span>
                              <span>per {p.unit}</span>
                              {p.allow_decimal === 1 && (
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  decimal
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-xs font-semibold text-slate-600">
                        {p.category}
                      </td>

                      <td className="px-4 py-3">
                        {isQuickEditing ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] text-slate-400">Cost</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={quickCost}
                                onChange={(e) => setQuickCost(e.target.value)}
                                className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold"
                              />
                            </div>
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] text-slate-400">Sell</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                autoFocus
                                value={quickPrice}
                                onChange={(e) => setQuickPrice(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleQuickPriceSave(p);
                                  if (e.key === 'Escape') setQuickEditId(null);
                                }}
                                className="w-20 rounded-lg border border-emerald-400 px-2 py-1 text-xs font-bold"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={quickSaving}
                              onClick={() => handleQuickPriceSave(p)}
                              className="rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                              title="Save price"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuickEditId(null)}
                              className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div>
                              <div className="font-extrabold text-slate-900">
                                {formatPHP(p.selling_price)}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Cost: {formatPHP(p.cost_price)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setQuickEditId(p.id);
                                setQuickCost(String(p.cost_price));
                                setQuickPrice(String(p.selling_price));
                              }}
                              className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                              title="Quick edit cost & selling price"
                            >
                              Edit Price
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-bold ${
                            unitProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {unitProfit >= 0 ? '+' : ''}
                          {formatPHP(unitProfit)}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold ${
                            isOut
                              ? 'bg-rose-100 text-rose-800'
                              : isLow
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {formatQty(p.stock_qty, p.unit)}
                        </span>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          Alert &le; {formatQty(p.low_stock_threshold)}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openRestockModal(p)}
                            className="flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                            title="Add stock or recount"
                          >
                            <PackagePlus className="h-3.5 w-3.5" />
                            <span>Stock</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            title="Edit product & photo"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openHistory(p)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            title="Stock movement history"
                          >
                            <History className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete product"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveProduct}
              className="flex-1 space-y-3.5 overflow-y-auto p-5"
            >
              {/* Photo Picker */}
              <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                {fImage ? (
                  <img
                    src={fImage}
                    alt="Product"
                    className="h-20 w-20 shrink-0 rounded-2xl border border-slate-200 bg-white object-cover"
                  />
                ) : (
                  <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-slate-400">
                    <ImagePlus className="h-6 w-6" />
                    <span className="mt-1 text-[10px]">No Photo</span>
                  </div>
                )}
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-slate-700">
                    Product Photo (Stored Offline)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Auto-resized for fast offline display on the Cashier screen.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <label className="cursor-pointer rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
                      {fImage ? 'Change Photo' : 'Upload / Take Photo'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const compressed = await compressProductImage(file);
                            setFImage(compressed);
                          } catch {
                            setFormError('Could not load selected image');
                          }
                        }}
                      />
                    </label>
                    {fImage && (
                      <button
                        type="button"
                        onClick={() => setFImage(null)}
                        className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  placeholder="e.g. Lucky Me Pancit Canton Original"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Barcode (Optional — leave blank for loose/non-barcoded items)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={fBarcode}
                    onChange={(e) => setFBarcode(e.target.value)}
                    placeholder="Scan with USB scanner or type barcode"
                    className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Camera className="h-4 w-4 text-emerald-600" />
                    <span>Scan</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Category
                  </label>
                  <input
                    type="text"
                    value={fCategory}
                    onChange={(e) => setFCategory(e.target.value)}
                    placeholder="e.g. Beverages, Noodles"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Unit
                  </label>
                  <select
                    value={fUnit}
                    onChange={(e) => {
                      const next = e.target.value;
                      setFUnit(next);
                      setFAllowDecimal(DECIMAL_UNITS.has(next));
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Cost / Puhunan (₱)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={fCost}
                    onChange={(e) => setFCost(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Selling Price (₱) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={fPrice}
                    onChange={(e) => setFPrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-emerald-400 px-3 py-2 text-sm font-extrabold"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900">
                Estimated Profit per {fUnit}:{' '}
                <strong className={previewProfit < 0 ? 'text-rose-700' : ''}>
                  {formatPHP(previewProfit)}
                </strong>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Current Stock ({fUnit})
                  </label>
                  <input
                    type="number"
                    step={fAllowDecimal ? '0.01' : '1'}
                    value={fStock}
                    onChange={(e) => setFStock(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Low-Stock Alert Level
                  </label>
                  <input
                    type="number"
                    step={fAllowDecimal ? '0.1' : '1'}
                    min="0"
                    value={fThreshold}
                    onChange={(e) => setFThreshold(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs font-semibold text-slate-700">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={fAllowDecimal}
                    onChange={(e) => setFAllowDecimal(e.target.checked)}
                    className="h-4 w-4 rounded accent-emerald-600"
                  />
                  <span>Allow decimal qty (e.g. 0.5 kg)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={fIsQuick}
                    onChange={(e) => setFIsQuick(e.target.checked)}
                    className="h-4 w-4 rounded accent-amber-500"
                  />
                  <span>Pin to Quick Items on Cashier</span>
                </label>
              </div>

              {formError && (
                <div className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {formSaving ? 'Saving...' : editingProduct ? 'Save Changes' : 'Add Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Restock / Recount Modal */}
      {restockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Update Stock — {restockTarget.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Current Stock:{' '}
                  <strong>{formatQty(restockTarget.stock_qty, restockTarget.unit)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleRestockSubmit} className="space-y-3.5 p-5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRestockMode('add')}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    restockMode === 'add'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  + Add Restock Delivery
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRestockMode('set');
                    setRestockQty(String(Math.max(0, restockTarget.stock_qty)));
                  }}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    restockMode === 'set'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  = Set Exact Count
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  {restockMode === 'add'
                    ? `Quantity to Add (${restockTarget.unit})`
                    : `Actual Counted Stock (${restockTarget.unit})`}
                </label>
                <input
                  type="number"
                  step={restockTarget.allow_decimal ? '0.01' : '1'}
                  required
                  autoFocus
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  placeholder={restockMode === 'add' ? 'e.g. 24' : 'e.g. 12'}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Unit Cost / Puhunan (₱)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={restockCost}
                  onChange={(e) => setRestockCost(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={restockNote}
                  onChange={(e) => setRestockNote(e.target.value)}
                  placeholder="e.g. Puregold delivery, shelf recount"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestockTarget(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={restockSaving}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {restockSaving ? 'Updating...' : 'Save Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Movement History Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Stock History — {historyTarget.name}
                </h2>
                <p className="text-xs text-slate-500">Latest 50 stock changes</p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {historyLoading ? (
                <p className="py-8 text-center text-sm text-slate-400">Loading...</p>
              ) : movements.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  No stock movements yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {movements.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-bold capitalize text-slate-800">
                          {m.reason}{' '}
                          <span className="font-normal text-slate-500">
                            {m.note ? `— ${m.note}` : ''}
                          </span>
                        </div>
                        <div className="text-slate-400">
                          {formatDateTime(m.created_at)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className={`font-extrabold ${
                            m.delta >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {m.delta >= 0 ? '+' : ''}
                          {formatQty(m.delta, historyTarget.unit)}
                        </div>
                        <div className="text-slate-400">
                          Bal: {formatQty(m.balance_after)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <CameraScannerModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={(code) => setFBarcode(code)}
        title="Scan Product Barcode"
      />
    </div>
  );
}
