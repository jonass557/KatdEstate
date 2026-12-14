import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BedDouble,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  History,
  LayoutDashboard,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Truck,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api-client';

type StocksTab = 'inventory' | 'suppliers' | 'movements';

interface StockCategory {
  _id: string;
  name: string;
  kind: 'FOOD' | 'BEVERAGE' | 'CLEANING' | 'CONSUMABLE' | 'MAINTENANCE' | 'OTHER';
}

interface StockItem {
  _id: string;
  name: string;
  sku?: string | undefined;
  category: string;
  unit: string;
  quantity: number;
  minThreshold: number;
  unitCost: number;
  location?: string | undefined;
  supplierName?: string | undefined;
  status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

interface Supplier {
  _id: string;
  name: string;
  contactName?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  category?: string | undefined;
  address?: string | undefined;
}

interface StockMovement {
  _id: string;
  stockItemId: string;
  stockItemName: string;
  movementType: 'IN' | 'OUT' | 'LOSS' | 'RESTAURANT_AUTO' | 'PO_RECEIPT';
  quantity: number;
  previousQty: number;
  newQty: number;
  reason?: string | undefined;
  reference?: string | undefined;
  actorName?: string | undefined;
  createdAt: string;
}

interface PurchaseOrder {
  _id: string;
  orderNumber: string;
  supplierName: string;
  items: Array<{ stockItemId: string; itemName: string; quantity: number; unitCost: number; total: number }>;
  totalAmount: number;
  expectedDeliveryDate?: string | undefined;
  status: 'DRAFT' | 'ORDERED' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED';
  createdAt: string;
}

interface StocksOverviewData {
  establishment: { _id: string; name: string } | null;
  categories: StockCategory[];
  items: StockItem[];
  suppliers: Supplier[];
  movements: StockMovement[];
  purchaseOrders: PurchaseOrder[];
  stats: {
    totalProducts: number;
    inStockCount: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalStockValue: number;
    pendingOrdersCount: number;
  };
}

const STOCK_STATUS_META: Record<StockItem['status'], { label: string; className: string }> = {
  IN_STOCK: { label: 'En stock', className: 'bg-emerald-100 text-emerald-700' },
  LOW_STOCK: { label: 'Stock faible', className: 'bg-amber-100 text-amber-800' },
  OUT_OF_STOCK: { label: 'Rupture', className: 'bg-rose-100 text-rose-700' },
};

const MOVEMENT_LABELS: Record<StockMovement['movementType'], { label: string; cls: string }> = {
  IN: { label: 'Entrée', cls: 'bg-emerald-100 text-emerald-700' },
  OUT: { label: 'Sortie', cls: 'bg-blue-100 text-blue-700' },
  LOSS: { label: 'Perte', cls: 'bg-rose-100 text-rose-700' },
  RESTAURANT_AUTO: { label: 'Restaurant POS', cls: 'bg-amber-100 text-amber-800' },
  PO_RECEIPT: { label: 'Livraison fournisseur', cls: 'bg-indigo-100 text-indigo-700' },
};

const PO_STATUS_META: Record<PurchaseOrder['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'Brouillon', cls: 'bg-slate-100 text-slate-700' },
  ORDERED: { label: 'Commandée', cls: 'bg-blue-100 text-blue-700' },
  IN_TRANSIT: { label: 'En transit', cls: 'bg-amber-100 text-amber-800' },
  DELIVERED: { label: 'Livrée', cls: 'bg-emerald-100 text-emerald-700' },
  CANCELLED: { label: 'Annulée', cls: 'bg-rose-100 text-rose-700' },
};

export function StocksManager() {
  const [tab, setTab] = useState<StocksTab>('inventory');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [establishment, setEstablishment] = useState<{ _id: string; name: string } | null>(null);
  const [categories, setCategories] = useState<StockCategory[]>([]);
  const [items, setItems] = useState<StockItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [stats, setStats] = useState({
    totalProducts: 0,
    inStockCount: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    totalStockValue: 0,
    pendingOrdersCount: 0,
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  // Product modal
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState('FOOD');
  const [itemUnit, setItemUnit] = useState('kg');
  const [itemQty, setItemQty] = useState('0');
  const [itemMin, setItemMin] = useState('5');
  const [itemCost, setItemCost] = useState('0');
  const [itemLocation, setItemLocation] = useState('Magasin principal');

  // Category modal
  const [showCatModal, setShowCatModal] = useState(false);
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<StockCategory['kind']>('FOOD');

  // Movement modal
  const [movementItem, setMovementItem] = useState<StockItem | null>(null);
  const [movementType, setMovementType] = useState<'IN' | 'OUT' | 'LOSS'>('IN');
  const [movementQty, setMovementQty] = useState('1');
  const [movementReason, setMovementReason] = useState('');

  // Supplier modal
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCategory, setSupCategory] = useState('Alimentaire');

  // Purchase Order modal
  const [showPoModal, setShowPoModal] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poItemId, setPoItemId] = useState('');
  const [poQty, setPoQty] = useState('10');
  const [poUnitCost, setPoUnitCost] = useState('0');
  const [poDeliveryDate, setPoDeliveryDate] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<StocksOverviewData>('/hotel/stocks/overview');
      setEstablishment(data.establishment);
      setCategories(data.categories || []);
      setItems(data.items || []);
      setSuppliers(data.suppliers || []);
      setMovements(data.movements || []);
      setPurchaseOrders(data.purchaseOrders || []);
      setStats(
        data.stats || {
          totalProducts: 0,
          inStockCount: 0,
          lowStockCount: 0,
          outOfStockCount: 0,
          totalStockValue: 0,
          pendingOrdersCount: 0,
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement des stocks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      const matchesStatus = statusFilter === 'ALL' || it.status === statusFilter;
      const matchesCat = categoryFilter === 'ALL' || it.category === categoryFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q || it.name.toLowerCase().includes(q) || it.category.toLowerCase().includes(q);
      return matchesStatus && matchesCat && matchesSearch;
    });
  }, [items, statusFilter, categoryFilter, searchQuery]);

  const alertItems = useMemo(
    () => items.filter((i) => i.status === 'LOW_STOCK' || i.status === 'OUT_OF_STOCK'),
    [items],
  );

  const openCreateItem = () => {
    setEditingItem(null);
    setItemName('');
    setItemCategory(categories[0]?.name || 'FOOD');
    setItemUnit('kg');
    setItemQty('0');
    setItemMin('5');
    setItemCost('0');
    setItemLocation('Magasin principal');
    setShowItemModal(true);
  };

  const openEditItem = (it: StockItem) => {
    setEditingItem(it);
    setItemName(it.name);
    setItemCategory(it.category);
    setItemUnit(it.unit);
    setItemQty(String(it.quantity));
    setItemMin(String(it.minThreshold));
    setItemCost(String(it.unitCost || 0));
    setItemLocation(it.location || 'Magasin principal');
    setShowItemModal(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) return;
    try {
      if (editingItem) {
        await apiRequest(`/hotel/stocks/items/${editingItem._id}`, {
          method: 'PATCH',
          body: {
            name: itemName.trim(),
            category: itemCategory,
            unit: itemUnit.trim(),
            minThreshold: Number(itemMin) || 0,
            unitCost: Number(itemCost) || 0,
            location: itemLocation.trim(),
          },
        });
        showToast('Produit mis à jour.');
      } else {
        await apiRequest('/hotel/restaurant/stock-items', {
          method: 'POST',
          body: {
            establishmentId: establishment?._id,
            name: itemName.trim(),
            category: itemCategory,
            unit: itemUnit.trim() || 'unité',
            quantity: Number(itemQty) || 0,
            minThreshold: Number(itemMin) || 5,
            unitCost: Number(itemCost) || 0,
          },
        });
        showToast('Produit ajouté au stock.');
      }
      setShowItemModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde produit.');
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await apiRequest(`/hotel/stocks/items/${id}`, { method: 'DELETE' });
      showToast('Produit supprimé.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression produit.');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await apiRequest('/hotel/stocks/categories', {
        method: 'POST',
        body: { establishmentId: establishment?._id, name: catName.trim(), kind: catKind },
      });
      setCatName('');
      setShowCatModal(false);
      showToast('Catégorie ajoutée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création catégorie.');
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementItem) return;
    try {
      await apiRequest('/hotel/stocks/movements', {
        method: 'POST',
        body: {
          stockItemId: movementItem._id,
          movementType,
          quantity: Number(movementQty) || 1,
          reason: movementReason.trim(),
        },
      });
      setMovementItem(null);
      setMovementReason('');
      showToast('Mouvement de stock enregistré.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mouvement stock.');
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;
    try {
      await apiRequest('/hotel/stocks/suppliers', {
        method: 'POST',
        body: {
          establishmentId: establishment?._id,
          name: supName.trim(),
          contactName: supContact.trim(),
          phone: supPhone.trim(),
          email: supEmail.trim(),
          category: supCategory,
        },
      });
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      setShowSupplierModal(false);
      showToast('Fournisseur ajouté.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création fournisseur.');
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poItemId) return;
    try {
      await apiRequest('/hotel/stocks/purchase-orders', {
        method: 'POST',
        body: {
          establishmentId: establishment?._id,
          supplierId: poSupplierId || undefined,
          expectedDeliveryDate: poDeliveryDate || undefined,
          items: [
            {
              stockItemId: poItemId,
              quantity: Number(poQty) || 1,
              unitCost: Number(poUnitCost) || 0,
            },
          ],
        },
      });
      setShowPoModal(false);
      showToast('Commande fournisseur créée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur commande fournisseur.');
    }
  };

  const handleUpdatePoStatus = async (id: string, status: PurchaseOrder['status']) => {
    try {
      await apiRequest(`/hotel/stocks/purchase-orders/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
      showToast(
        status === 'DELIVERED'
          ? 'Livraison validée et stock incrémenté automatiquement.'
          : 'Statut commande mis à jour.',
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour livraison.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex flex-col lg:flex-row">
      {/* Sidebar bleu nuit (#0B1E40) */}
      <aside className="w-full lg:w-64 bg-[#0B1E40] text-white flex flex-col shrink-0">
        <div className="px-6 py-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-500 flex items-center justify-center font-bold text-white shadow">
            K
          </div>
          <div>
            <p className="font-bold text-base tracking-tight">KadtEstate</p>
            <p className="text-[11px] text-blue-200">Stocks &amp; Achats</p>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300/70">
            Module Stocks
          </p>
          <button
            type="button"
            onClick={() => setTab('inventory')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'inventory'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Package className="w-4 h-4" />
            Produits &amp; Inventaire
          </button>
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'suppliers'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <span className="flex items-center gap-3">
              <Truck className="w-4 h-4" />
              Fournisseurs &amp; Achats
            </span>
            {stats.pendingOrdersCount > 0 && (
              <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500 text-white font-semibold">
                {stats.pendingOrdersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'movements'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <History className="w-4 h-4" />
            Mouvements &amp; Pertes
          </button>

          <p className="px-3 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300/70">
            Suite Hôtelière
          </p>
          <Link
            to="/hotel/dashboard"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <LayoutDashboard className="w-4 h-4" />
            Vue générale
          </Link>
          <Link
            to="/hotel/establishments"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <Building2 className="w-4 h-4" />
            Établissements
          </Link>
          <Link
            to="/hotel/rooms"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <BedDouble className="w-4 h-4" />
            Chambres
          </Link>
          <Link
            to="/hotel/reservations"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <CalendarCheck className="w-4 h-4" />
            Réservations
          </Link>
          <Link
            to="/hotel/restaurant"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <UtensilsCrossed className="w-4 h-4" />
            Restaurant
          </Link>
          <Link
            to="/hotel/services"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <Sparkles className="w-4 h-4" />
            Services
          </Link>
          <Link
            to="/hotel/housekeeping"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <ClipboardList className="w-4 h-4" />
            Housekeeping
          </Link>
          <Link
            to="/hotel/hr"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <Users className="w-4 h-4" />
            RH &amp; Personnel
          </Link>
          <Link
            to="/hotel/billing"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <CreditCard className="w-4 h-4" />
            Facturation
          </Link>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 lg:p-8 overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A]">
              Stocks &amp; Approvisionnements — {establishment?.name || 'KadtEstate'}
            </h1>
            <p className="text-sm text-slate-500">
              Alimentaire, entretien, consommables, fournisseurs et synchronisation Restaurant POS
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowCatModal(true)}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              + Catégorie
            </button>
            <button
              type="button"
              onClick={() => {
                setPoItemId(items[0]?._id || '');
                setPoSupplierId(suppliers[0]?._id || '');
                setShowPoModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Commander fournisseur
            </button>
            <button
              type="button"
              onClick={openCreateItem}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Ajouter un produit
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {notice && (
          <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-700 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* 5 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
          <div className="rounded-2xl bg-blue-50/80 border border-blue-100 p-4">
            <p className="text-2xl font-bold text-[#0F172A]">{stats.totalProducts}</p>
            <p className="text-xs font-medium text-blue-700 mt-1">Total produits</p>
          </div>
          <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-4">
            <p className="text-2xl font-bold text-emerald-700">{stats.inStockCount}</p>
            <p className="text-xs font-medium text-emerald-700 mt-1">En stock</p>
          </div>
          <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-4">
            <p className="text-2xl font-bold text-amber-700">{stats.lowStockCount}</p>
            <p className="text-xs font-medium text-amber-700 mt-1">Stock faible</p>
          </div>
          <div className="rounded-2xl bg-rose-50/80 border border-rose-100 p-4">
            <p className="text-2xl font-bold text-rose-700">{stats.outOfStockCount}</p>
            <p className="text-xs font-medium text-rose-700 mt-1">En rupture</p>
          </div>
          <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 p-4">
            <p className="text-xl font-bold text-indigo-700">
              {stats.totalStockValue.toLocaleString('fr-FR')} FCFA
            </p>
            <p className="text-xs font-medium text-indigo-700 mt-1">Valeur inventaire</p>
          </div>
        </div>

        {/* Alertes Stock */}
        {alertItems.length > 0 && (
          <div className="mb-6 rounded-2xl bg-amber-50 border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-amber-900">
                  Alertes de stock ({alertItems.length} produit(s) sous le seuil minimum)
                </p>
                <p className="text-xs text-amber-800 mt-0.5">
                  {alertItems
                    .slice(0, 4)
                    .map((a) => `${a.name} (${a.quantity} ${a.unit})`)
                    .join(' • ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPoItemId(alertItems[0]?._id || '');
                setShowPoModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold shrink-0"
            >
              Réapprovisionner
            </button>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
            Chargement des stocks...
          </div>
        ) : tab === 'inventory' ? (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un produit..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
                >
                  <option value="ALL">Tous les statuts</option>
                  <option value="IN_STOCK">En stock</option>
                  <option value="LOW_STOCK">Stock faible</option>
                  <option value="OUT_OF_STOCK">Rupture</option>
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
                >
                  <option value="ALL">Toutes catégories</option>
                  <option value="FOOD">Alimentaire</option>
                  <option value="BEVERAGE">Boissons</option>
                  <option value="CLEANING">Entretien</option>
                  <option value="CONSUMABLE">Consommables</option>
                  {categories.map((c) => (
                    <option key={c._id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Produit</th>
                    <th className="px-5 py-3">Catégorie</th>
                    <th className="px-5 py-3">Quantité</th>
                    <th className="px-5 py-3">Seuil min</th>
                    <th className="px-5 py-3">Coût U.</th>
                    <th className="px-5 py-3">Statut</th>
                    <th className="px-5 py-3 text-right">Mouvements &amp; Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((it) => {
                    const meta = STOCK_STATUS_META[it.status];
                    return (
                      <tr key={it._id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">{it.name}</p>
                          <p className="text-xs text-slate-500">{it.location || 'Magasin'}</p>
                        </td>
                        <td className="px-5 py-3.5 text-slate-600">{it.category}</td>
                        <td className="px-5 py-3.5 font-bold text-slate-900">
                          {it.quantity} {it.unit}
                        </td>
                        <td className="px-5 py-3.5 text-slate-500">
                          {it.minThreshold} {it.unit}
                        </td>
                        <td className="px-5 py-3.5 text-slate-700">
                          {(it.unitCost || 0).toLocaleString('fr-FR')} FCFA
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${meta.className}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMovementItem(it);
                              setMovementType('IN');
                              setMovementQty('1');
                            }}
                            className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold"
                            title="Entrée"
                          >
                            + Entrée
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMovementItem(it);
                              setMovementType('OUT');
                              setMovementQty('1');
                            }}
                            className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold"
                            title="Sortie"
                          >
                            - Sortie
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMovementItem(it);
                              setMovementType('LOSS');
                              setMovementQty('1');
                            }}
                            className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold"
                            title="Perte"
                          >
                            Perte
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditItem(it)}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteItem(it._id)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === 'suppliers' ? (
          /* ─── FOURNISSEURS & COMMANDES ─── */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Fournisseurs ({suppliers.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(true)}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                >
                  + Fournisseur
                </button>
              </div>
              <div className="space-y-2.5">
                {suppliers.map((s) => (
                  <div key={s._id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-bold text-slate-900 text-sm">{s.name}</p>
                        <p className="text-xs text-slate-500">
                          {s.category} • {s.phone || s.email || s.contactName}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Commandes fournisseurs &amp; Livraisons ({purchaseOrders.length})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setPoItemId(items[0]?._id || '');
                    setPoSupplierId(suppliers[0]?._id || '');
                    setShowPoModal(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                >
                  + Nouvelle commande
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {purchaseOrders.map((po) => {
                  const meta = PO_STATUS_META[po.status];
                  return (
                    <div key={po._id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-slate-900 text-sm">
                          {po.orderNumber} — {po.supplierName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {po.items.map((i) => `${i.quantity}x ${i.itemName}`).join(', ')} •{' '}
                          {po.totalAmount.toLocaleString('fr-FR')} FCFA
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${meta.cls}`}>
                          {meta.label}
                        </span>
                        {po.status === 'ORDERED' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdatePoStatus(po._id, 'IN_TRANSIT')}
                            className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-xs font-semibold"
                          >
                            En transit
                          </button>
                        )}
                        {(po.status === 'ORDERED' || po.status === 'IN_TRANSIT') && (
                          <button
                            type="button"
                            onClick={() => void handleUpdatePoStatus(po._id, 'DELIVERED')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Livrer (Stock +)
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* ─── HISTORIQUE DES MOUVEMENTS & PERTES ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                Historique complet des mouvements ({movements.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {movements.map((m) => {
                const meta = MOVEMENT_LABELS[m.movementType];
                return (
                  <div key={m._id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      {m.movementType === 'IN' || m.movementType === 'PO_RECEIPT' ? (
                        <ArrowUpRight className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <ArrowDownRight className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {m.stockItemName} ({m.previousQty} → {m.newQty})
                        </p>
                        <p className="text-xs text-slate-500">
                          {m.reason || m.reference || 'Mouvement manuel'} • {m.actorName}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${meta.cls}`}>
                        {meta.label} ({m.quantity})
                      </span>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {new Date(m.createdAt).toLocaleString('fr-FR')}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Modal Produit */}
      {showItemModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveItem} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingItem ? 'Modifier le produit' : 'Ajouter un produit en stock'}
              </h3>
              <button type="button" onClick={() => setShowItemModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Nom du produit (ex: Riz parfumé, Eau de javel...)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={itemCategory}
                onChange={(e) => setItemCategory(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="FOOD">Alimentaire</option>
                <option value="BEVERAGE">Boissons</option>
                <option value="CLEANING">Entretien</option>
                <option value="CONSUMABLE">Consommables</option>
                <option value="MAINTENANCE">Maintenance</option>
                {categories.map((c) => (
                  <option key={c._id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                placeholder="Unité (kg, L, boîte)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              {!editingItem && (
                <input
                  type="number"
                  min={0}
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                  placeholder="Quantité initiale"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              )}
              <input
                type="number"
                min={0}
                value={itemMin}
                onChange={(e) => setItemMin(e.target.value)}
                placeholder="Seuil minimum"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="number"
                min={0}
                value={itemCost}
                onChange={(e) => setItemCost(e.target.value)}
                placeholder="Coût unitaire (FCFA)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={itemLocation}
                onChange={(e) => setItemLocation(e.target.value)}
                placeholder="Emplacement"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Enregistrer
            </button>
          </form>
        </div>
      )}

      {/* Modal Catégorie */}
      {showCatModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateCategory} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Nouvelle catégorie</h3>
              <button type="button" onClick={() => setShowCatModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Ex: Produits laitiers, Linge..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <select
              value={catKind}
              onChange={(e) => setCatKind(e.target.value as StockCategory['kind'])}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            >
              <option value="FOOD">Alimentaire</option>
              <option value="BEVERAGE">Boissons</option>
              <option value="CLEANING">Entretien</option>
              <option value="CONSUMABLE">Consommables</option>
              <option value="MAINTENANCE">Maintenance</option>
            </select>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Créer
            </button>
          </form>
        </div>
      )}

      {/* Modal Mouvement */}
      {movementItem && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleRecordMovement} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {movementType === 'IN' ? 'Entrée' : movementType === 'OUT' ? 'Sortie' : 'Perte'} — {movementItem.name}
              </h3>
              <button type="button" onClick={() => setMovementItem(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={movementQty}
              onChange={(e) => setMovementQty(e.target.value)}
              placeholder={`Quantité (${movementItem.unit})`}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <input
              type="text"
              value={movementReason}
              onChange={(e) => setMovementReason(e.target.value)}
              placeholder="Motif / Remarque..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Valider le mouvement
            </button>
          </form>
        </div>
      )}

      {/* Modal Fournisseur */}
      {showSupplierModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSupplier} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Nouveau fournisseur</h3>
              <button type="button" onClick={() => setShowSupplierModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="Nom de l'entreprise"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <input
              type="text"
              value={supContact}
              onChange={(e) => setSupContact(e.target.value)}
              placeholder="Nom du contact"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <input
              type="text"
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              placeholder="Téléphone"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <input
              type="email"
              value={supEmail}
              onChange={(e) => setSupEmail(e.target.value)}
              placeholder="Email"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <input
              type="text"
              value={supCategory}
              onChange={(e) => setSupCategory(e.target.value)}
              placeholder="Spécialité (Alimentaire, Entretien...)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Enregistrer
            </button>
          </form>
        </div>
      )}

      {/* Modal Commande Fournisseur */}
      {showPoModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreatePo} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Commande d&apos;approvisionnement</h3>
              <button type="button" onClick={() => setShowPoModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <select
              value={poSupplierId}
              onChange={(e) => setPoSupplierId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">-- Fournisseur général --</option>
              {suppliers.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              required
              value={poItemId}
              onChange={(e) => setPoItemId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">-- Produit à commander --</option>
              {items.map((it) => (
                <option key={it._id} value={it._id}>
                  {it.name} (actuel : {it.quantity} {it.unit})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                value={poQty}
                onChange={(e) => setPoQty(e.target.value)}
                placeholder="Quantité"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="number"
                min={0}
                value={poUnitCost}
                onChange={(e) => setPoUnitCost(e.target.value)}
                placeholder="Prix U. (FCFA)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <input
              type="date"
              value={poDeliveryDate}
              onChange={(e) => setPoDeliveryDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Créer la commande
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
