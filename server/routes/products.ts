import { Router } from 'express';
import {
  PosDatabase,
  localNowString,
  roundMoney,
  roundQty,
} from '../db.ts';

const DECIMAL_UNITS = new Set(['kg', 'g', 'l', 'L', 'ml', 'liter', 'liters']);

const DEMO_PRODUCTS = [
  { barcode: '4807770270017', name: 'Lucky Me Pancit Canton Original', category: 'Noodles', unit: 'pack', image_url: '/product-images/pancit-canton-original.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 12.5, selling_price: 16, stock_qty: 48, low_stock_threshold: 10 },
  { barcode: '4807770270024', name: 'Lucky Me Pancit Canton Calamansi', category: 'Noodles', unit: 'pack', image_url: '/product-images/pancit-canton-calamansi.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 12.5, selling_price: 16, stock_qty: 36, low_stock_threshold: 10 },
  { barcode: '4800016644801', name: 'C2 Green Tea Apple 355ml', category: 'Beverages', unit: 'bottle', image_url: '/product-images/green-tea-apple.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 16, selling_price: 22, stock_qty: 24, low_stock_threshold: 6 },
  { barcode: '4801981116010', name: 'Coca-Cola Mismo 295ml', category: 'Beverages', unit: 'bottle', image_url: '/product-images/cola-mismo.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 15, selling_price: 20, stock_qty: 30, low_stock_threshold: 8 },
  { barcode: '4800194114509', name: 'Argentina Corned Beef 150g', category: 'Canned Goods', unit: 'can', image_url: '/product-images/corned-beef.jpg', allow_decimal: 0, is_quick_item: 0, cost_price: 36, selling_price: 44, stock_qty: 18, low_stock_threshold: 5 },
  { barcode: '4800361390804', name: 'Bear Brand Fortified Swak 33g', category: 'Coffee & Milk', unit: 'sachet', image_url: '/product-images/milk-sachet.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 11, selling_price: 14, stock_qty: 40, low_stock_threshold: 12 },
  { barcode: '8996001600269', name: 'Kopiko Brown Coffee 27.5g', category: 'Coffee & Milk', unit: 'sachet', image_url: '/product-images/coffee-sachet.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 7.5, selling_price: 10, stock_qty: 50, low_stock_threshold: 15 },
  { barcode: '4800010075014', name: 'Silver Swan Soy Sauce 385ml', category: 'Condiments', unit: 'bottle', image_url: '/product-images/soy-sauce.jpg', allow_decimal: 0, is_quick_item: 0, cost_price: 21, selling_price: 27, stock_qty: 4, low_stock_threshold: 5 },
  { barcode: '4800092110511', name: 'SkyFlakes Crackers Single', category: 'Snacks', unit: 'pack', image_url: '/product-images/crackers.jpg', allow_decimal: 0, is_quick_item: 0, cost_price: 6.5, selling_price: 9, stock_qty: 32, low_stock_threshold: 10 },
  { barcode: null, name: 'Dinorado Rice (Per Kilo)', category: 'Rice & Grains', unit: 'kg', image_url: '/product-images/dinorado-rice.jpg', allow_decimal: 1, is_quick_item: 1, cost_price: 48, selling_price: 56, stock_qty: 25, low_stock_threshold: 5 },
  { barcode: null, name: 'Washed Sugar (Per Kilo)', category: 'Baking & Sugar', unit: 'kg', image_url: '/product-images/washed-sugar.jpg', allow_decimal: 1, is_quick_item: 1, cost_price: 68, selling_price: 80, stock_qty: 10, low_stock_threshold: 3 },
  { barcode: null, name: 'Fresh Egg (Medium)', category: 'Fresh & Eggs', unit: 'pcs', image_url: '/product-images/fresh-eggs.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 7, selling_price: 9, stock_qty: 60, low_stock_threshold: 15 },
];

export function createProductsRouter(posDb: PosDatabase) {
  const router = Router();
  const { db, transaction } = posDb;

  router.get('/', (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const category = String(req.query.category ?? '').trim();
    const lowStockOnly = req.query.lowStockOnly === 'true' || req.query.lowStockOnly === '1';
    const quickOnly = req.query.quickOnly === 'true' || req.query.quickOnly === '1';

    const conditions = ['is_active = 1'];
    const params: Array<string | number> = [];

    if (q) {
      conditions.push('(name LIKE ? OR barcode LIKE ? OR category LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (category && category !== 'All') {
      conditions.push('category = ?');
      params.push(category);
    }
    if (lowStockOnly) {
      conditions.push('stock_qty <= low_stock_threshold');
    }
    if (quickOnly) {
      conditions.push('is_quick_item = 1');
    }

    const products = db
      .prepare(
        `SELECT * FROM products
         WHERE ${conditions.join(' AND ')}
         ORDER BY is_quick_item DESC, name ASC`
      )
      .all(...params);

    const categoriesRows = db
      .prepare(
        'SELECT DISTINCT category FROM products WHERE is_active = 1 ORDER BY category ASC'
      )
      .all() as Array<{ category: string }>;

    const summary = db
      .prepare(
        `SELECT
          COUNT(*) as totalSkus,
          SUM(CASE WHEN stock_qty <= low_stock_threshold THEN 1 ELSE 0 END) as lowStockCount,
          SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END) as outOfStockCount,
          COALESCE(SUM(CASE WHEN stock_qty > 0 THEN stock_qty * cost_price ELSE 0 END), 0) as totalCostValue,
          COALESCE(SUM(CASE WHEN stock_qty > 0 THEN stock_qty * selling_price ELSE 0 END), 0) as totalRetailValue
        FROM products WHERE is_active = 1`
      )
      .get() as Record<string, number>;

    res.json({
      products,
      categories: categoriesRows.map((r) => r.category),
      summary: {
        totalSkus: Number(summary?.totalSkus ?? 0),
        lowStockCount: Number(summary?.lowStockCount ?? 0),
        outOfStockCount: Number(summary?.outOfStockCount ?? 0),
        totalCostValue: roundMoney(Number(summary?.totalCostValue ?? 0)),
        totalRetailValue: roundMoney(Number(summary?.totalRetailValue ?? 0)),
      },
    });
  });

  router.get('/barcode/:code', (req, res) => {
    const code = String(req.params.code ?? '').trim();
    if (!code) {
      res.status(400).json({ error: 'Barcode is required' });
      return;
    }
    const product = db
      .prepare('SELECT * FROM products WHERE barcode = ? AND is_active = 1')
      .get(code);
    if (!product) {
      res.status(404).json({ error: 'Product not found', barcode: code });
      return;
    }
    res.json({ product });
  });

  router.post('/', (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const rawBarcode = String(req.body?.barcode ?? '').trim();
    const barcode = rawBarcode.length > 0 ? rawBarcode : null;
    const category = String(req.body?.category ?? 'General').trim() || 'General';
    const unit = String(req.body?.unit ?? 'pcs').trim() || 'pcs';
    const rawImage = String(req.body?.image_url ?? '').trim();
    const imageUrl = rawImage.length > 0 ? rawImage : null;
    const allowDecimal =
      req.body?.allow_decimal !== undefined
        ? req.body.allow_decimal ? 1 : 0
        : DECIMAL_UNITS.has(unit) ? 1 : 0;
    const isQuickItem = req.body?.is_quick_item ? 1 : 0;
    const costPrice = roundMoney(Number(req.body?.cost_price ?? 0));
    const sellingPrice = roundMoney(Number(req.body?.selling_price ?? 0));
    const stockQty = roundQty(Number(req.body?.stock_qty ?? 0));
    const lowStockThreshold = roundQty(Number(req.body?.low_stock_threshold ?? 5));

    if (sellingPrice < 0 || costPrice < 0) {
      res.status(400).json({ error: 'Prices cannot be negative' });
      return;
    }

    if (barcode) {
      const existing = db
        .prepare('SELECT id, name FROM products WHERE barcode = ? AND is_active = 1')
        .get(barcode) as { id: number; name: string } | undefined;
      if (existing) {
        res.status(409).json({
          error: `Barcode "${barcode}" is already assigned to "${existing.name}"`,
        });
        return;
      }
    }

    const now = localNowString();
    const product = transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO products
            (barcode, name, category, unit, image_url, allow_decimal, is_quick_item, cost_price, selling_price, stock_qty, low_stock_threshold, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          barcode,
          name,
          category,
          unit,
          imageUrl,
          allowDecimal,
          isQuickItem,
          costPrice,
          sellingPrice,
          stockQty,
          lowStockThreshold,
          now,
          now
        );

      const productId = Number(info.lastInsertRowid);
      if (stockQty !== 0) {
        db.prepare(
          `INSERT INTO stock_movements (product_id, delta, balance_after, reason, unit_cost, note, created_at)
           VALUES (?, ?, ?, 'opening', ?, 'Initial stock', ?)`
        ).run(productId, stockQty, stockQty, costPrice, now);
      }

      return db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    });

    res.status(201).json({ product });
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM products WHERE id = ? AND is_active = 1')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const name = String(req.body?.name ?? existing.name).trim();
    if (!name) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const rawBarcode =
      req.body?.barcode !== undefined
        ? String(req.body.barcode ?? '').trim()
        : String(existing.barcode ?? '');
    const barcode = rawBarcode.length > 0 ? rawBarcode : null;

    if (barcode && barcode !== existing.barcode) {
      const dup = db
        .prepare('SELECT id, name FROM products WHERE barcode = ? AND id != ? AND is_active = 1')
        .get(barcode, id) as { id: number; name: string } | undefined;
      if (dup) {
        res.status(409).json({
          error: `Barcode "${barcode}" is already assigned to "${dup.name}"`,
        });
        return;
      }
    }

    const category = String(req.body?.category ?? existing.category).trim() || 'General';
    const unit = String(req.body?.unit ?? existing.unit).trim() || 'pcs';
    const imageUrl =
      req.body?.image_url === undefined
        ? (existing.image_url as string | null) ?? null
        : String(req.body.image_url ?? '').trim() || null;
    const allowDecimal =
      req.body?.allow_decimal !== undefined
        ? req.body.allow_decimal ? 1 : 0
        : Number(existing.allow_decimal);
    const isQuickItem =
      req.body?.is_quick_item !== undefined
        ? req.body.is_quick_item ? 1 : 0
        : Number(existing.is_quick_item);
    const costPrice = roundMoney(
      req.body?.cost_price !== undefined ? Number(req.body.cost_price) : Number(existing.cost_price)
    );
    const sellingPrice = roundMoney(
      req.body?.selling_price !== undefined
        ? Number(req.body.selling_price)
        : Number(existing.selling_price)
    );
    const lowStockThreshold = roundQty(
      req.body?.low_stock_threshold !== undefined
        ? Number(req.body.low_stock_threshold)
        : Number(existing.low_stock_threshold)
    );
    const nextStock =
      req.body?.stock_qty !== undefined
        ? roundQty(Number(req.body.stock_qty))
        : Number(existing.stock_qty);
    const prevStock = Number(existing.stock_qty);

    const now = localNowString();
    const updated = transaction(() => {
      db.prepare(
        `UPDATE products
         SET barcode = ?, name = ?, category = ?, unit = ?, image_url = ?, allow_decimal = ?, is_quick_item = ?,
             cost_price = ?, selling_price = ?, stock_qty = ?, low_stock_threshold = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        barcode,
        name,
        category,
        unit,
        imageUrl,
        allowDecimal,
        isQuickItem,
        costPrice,
        sellingPrice,
        nextStock,
        lowStockThreshold,
        now,
        id
      );

      const diff = roundQty(nextStock - prevStock);
      if (diff !== 0) {
        db.prepare(
          `INSERT INTO stock_movements (product_id, delta, balance_after, reason, unit_cost, note, created_at)
           VALUES (?, ?, ?, 'adjustment', ?, 'Edited in product form', ?)`
        ).run(id, diff, nextStock, costPrice, now);
      }

      return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    });

    res.json({ product: updated });
  });

  router.post('/:id/restock', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM products WHERE id = ? AND is_active = 1')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const mode = String(req.body?.mode ?? 'add'); // 'add' | 'set'
    const reason = String(req.body?.reason ?? (mode === 'set' ? 'recount' : 'restock'));
    const note = String(req.body?.note ?? '').trim();
    const prevStock = Number(existing.stock_qty);
    let nextStock = prevStock;
    let delta = 0;

    if (mode === 'set') {
      const target = roundQty(Number(req.body?.qty ?? 0));
      nextStock = target;
      delta = roundQty(target - prevStock);
    } else {
      delta = roundQty(Number(req.body?.delta ?? req.body?.qty ?? 0));
      if (delta === 0) {
        res.status(400).json({ error: 'Quantity change cannot be zero' });
        return;
      }
      nextStock = roundQty(prevStock + delta);
    }

    const unitCost =
      req.body?.unit_cost !== undefined && req.body?.unit_cost !== ''
        ? roundMoney(Number(req.body.unit_cost))
        : Number(existing.cost_price);

    const now = localNowString();
    const updated = transaction(() => {
      db.prepare(
        'UPDATE products SET stock_qty = ?, cost_price = ?, updated_at = ? WHERE id = ?'
      ).run(nextStock, unitCost, now, id);

      db.prepare(
        `INSERT INTO stock_movements (product_id, delta, balance_after, reason, unit_cost, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, delta, nextStock, reason, unitCost, note || reason, now);

      return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    });

    res.json({ product: updated });
  });

  router.get('/:id/movements', (req, res) => {
    const id = Number(req.params.id);
    const movements = db
      .prepare(
        'SELECT * FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT 50'
      )
      .all(id);
    res.json({ movements });
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM products WHERE id = ? AND is_active = 1')
      .get(id);
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const now = localNowString();
    db.prepare(
      'UPDATE products SET is_active = 0, barcode = NULL, updated_at = ? WHERE id = ?'
    ).run(now, id);

    res.json({ ok: true });
  });

  router.post('/seed-demo', (_req, res) => {
    const now = localNowString();
    const inserted = transaction(() => {
      let count = 0;
      const checkByBarcode = db.prepare(
        'SELECT id, image_url FROM products WHERE barcode = ? AND is_active = 1'
      );
      const checkByName = db.prepare(
        'SELECT id, image_url FROM products WHERE name = ? AND is_active = 1'
      );
      const backfillImg = db.prepare(
        'UPDATE products SET image_url = ?, updated_at = ? WHERE id = ?'
      );
      const insertProd = db.prepare(
        `INSERT INTO products
          (barcode, name, category, unit, image_url, allow_decimal, is_quick_item, cost_price, selling_price, stock_qty, low_stock_threshold, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      );
      const insertMove = db.prepare(
        `INSERT INTO stock_movements (product_id, delta, balance_after, reason, unit_cost, note, created_at)
         VALUES (?, ?, ?, 'opening', ?, 'Sample store item', ?)`
      );

      for (const item of DEMO_PRODUCTS) {
        const exists = (
          item.barcode
            ? checkByBarcode.get(item.barcode)
            : checkByName.get(item.name)
        ) as { id: number; image_url: string | null } | undefined;
        if (exists) {
          if (!exists.image_url && item.image_url) {
            backfillImg.run(item.image_url, now, exists.id);
          }
          continue;
        }
        const info = insertProd.run(
          item.barcode,
          item.name,
          item.category,
          item.unit,
          item.image_url,
          item.allow_decimal,
          item.is_quick_item,
          item.cost_price,
          item.selling_price,
          item.stock_qty,
          item.low_stock_threshold,
          now,
          now
        );
        insertMove.run(
          Number(info.lastInsertRowid),
          item.stock_qty,
          item.stock_qty,
          item.cost_price,
          now
        );
        count++;
      }
      return count;
    });

    res.json({ ok: true, inserted });
  });

  return router;
}
