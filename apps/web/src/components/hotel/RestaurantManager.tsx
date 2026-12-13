import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  ChefHat,
  Clock,
  CreditCard,
  History,
  LayoutDashboard,
  Minus,
  Package,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  Users,
  BedDouble,
  CalendarCheck,
  CheckCircle2,
  X,
} from 'lucide-react';
import { apiRequest, type HttpMethod } from '../../lib/api-client';

type ScreenTab = 'pos' | 'catalog' | 'tables' | 'kitchen' | 'history';

interface MenuCategory {
  _id: string;
  name: string;
  kind: 'FOOD' | 'DRINK';
}

interface IngredientLink {
  stockItemId: string;
  stockItemName: string;
  quantityUsed: number;
  unit?: string | undefined;
}

interface MenuItem {
  _id: string;
  categoryId?: string | undefined;
  categoryName: string;
  kind: 'DISH' | 'DRINK';
  name: string;
  description?: string | undefined;
  price: number;
  photoUrl?: string | undefined;
  available: boolean;
  ingredients?: IngredientLink[] | undefined;
}

interface RestaurantTable {
  _id: string;
  tableNumber: string;
  capacity: number;
  zone: string;
  status: 'FREE' | 'OCCUPIED' | 'RESERVED';
}

interface StockItem {
  _id: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  minThreshold: number;
  unitCost: number;
  status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

interface ActiveReservation {
  _id: string;
  reference: string;
  guestName: string;
  roomNumber?: string | undefined;
}

interface OrderItem {
  menuItemId?: string | undefined;
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

interface RestaurantOrder {
  _id: string;
  orderNumber?: string | undefined;
  orderType: 'DINE_IN' | 'ROOM_SERVICE' | 'TAKEAWAY';
  tableId?: string | undefined;
  tableNumber?: string | undefined;
  reservationId?: string | undefined;
  roomNumber?: string | undefined;
  guestName?: string | undefined;
  externalCustomerName?: string | undefined;
  externalCustomerPhone?: string | undefined;
  items: OrderItem[];
  itemsCount: number;
  totalAmount: number;
  chargedToRoomInvoice: boolean;
  notes?: string | undefined;
  status: 'PENDING' | 'PREPARING' | 'SERVED' | 'PAID' | 'CANCELLED';
  createdAt: string;
}

interface Establishment {
  _id: string;
  name: string;
}

interface RestaurantOverviewData {
  establishment: Establishment | null;
  categories: MenuCategory[];
  menuItems: MenuItem[];
  tables: RestaurantTable[];
  orders: RestaurantOrder[];
  stockItems: StockItem[];
  activeReservations: ActiveReservation[];
  stats: {
    totalOrders: number;
    revenue: number;
    preparingCount: number;
    completedCount: number;
  };
}

interface CartEntry {
  menuItem: MenuItem;
  quantity: number;
}

const ORDER_STATUS_META: Record<
  RestaurantOrder['status'],
  { label: string; className: string }
> = {
  PENDING: { label: 'En attente', className: 'bg-amber-100 text-amber-800 border-amber-200' },
  PREPARING: { label: 'En préparation', className: 'bg-orange-100 text-orange-800 border-orange-200' },
  SERVED: { label: 'Servie', className: 'bg-blue-100 text-blue-800 border-blue-200' },
  PAID: { label: 'Payée', className: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  CANCELLED: { label: 'Annulée', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const TABLE_STATUS_META: Record<
  RestaurantTable['status'],
  { label: string; badge: string; card: string }
> = {
  FREE: {
    label: 'Libre',
    badge: 'bg-emerald-100 text-emerald-700',
    card: 'border-emerald-200 bg-emerald-50/40',
  },
  OCCUPIED: {
    label: 'Occupée',
    badge: 'bg-rose-100 text-rose-700',
    card: 'border-rose-200 bg-rose-50/40',
  },
  RESERVED: {
    label: 'Réservée',
    badge: 'bg-amber-100 text-amber-700',
    card: 'border-amber-200 bg-amber-50/40',
  },
};

export function RestaurantManager() {
  const apiFetch = useCallback(
    <T,>(path: string, init?: { method?: HttpMethod; body?: string }) => {
      const normalizedPath = path.startsWith('/api/v1') ? path.slice(7) : path;
      const parsedBody =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : init?.body;
      return apiRequest<T>(normalizedPath, {
        ...(init?.method ? { method: init.method } : {}),
        ...(parsedBody !== undefined ? { body: parsedBody } : {}),
      });
    },
    [],
  );

  const [screen, setScreen] = useState<ScreenTab>('pos');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [establishment, setEstablishment] = useState<Establishment | null>(null);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [activeReservations, setActiveReservations] = useState<ActiveReservation[]>([]);
  const [stats, setStats] = useState({
    totalOrders: 0,
    revenue: 0,
    preparingCount: 0,
    completedCount: 0,
  });

  // POS state
  const [posSearch, setPosSearch] = useState('');
  const [posCategory, setPosCategory] = useState<string>('ALL');
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [orderType, setOrderType] = useState<'DINE_IN' | 'ROOM_SERVICE' | 'TAKEAWAY'>('DINE_IN');
  const [selectedTableId, setSelectedTableId] = useState('');
  const [selectedReservationId, setSelectedReservationId] = useState('');
  const [chargeToRoom, setChargeToRoom] = useState(true);
  const [externalCustomerName, setExternalCustomerName] = useState('');
  const [externalCustomerPhone, setExternalCustomerPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Catalog modals / forms
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'FOOD' | 'DRINK'>('FOOD');

  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState('');
  const [itemType, setItemType] = useState<'FOOD' | 'DRINK'>('FOOD');
  const [itemPrepTime, setItemPrepTime] = useState('15');
  const [itemPhotoDataUrl, setItemPhotoDataUrl] = useState<string | undefined>(undefined);
  const [itemPhotoPreview, setItemPhotoPreview] = useState<string | undefined>(undefined);
  const [itemAvailable, setItemAvailable] = useState(true);
  const [itemIngredients, setItemIngredients] = useState<IngredientLink[]>([]);
  const [ingStockId, setIngStockId] = useState('');
  const [ingQty, setIngQty] = useState('1');
  const [savingItem, setSavingItem] = useState(false);

  // Quick Stock Item modal
  const [showStockModal, setShowStockModal] = useState(false);
  const [stockName, setStockName] = useState('');
  const [stockUnit, setStockUnit] = useState('kg');
  const [stockQty, setStockQty] = useState('20');
  const [stockThreshold, setStockThreshold] = useState('5');

  // Table modal
  const [showTableModal, setShowTableModal] = useState(false);
  const [tableNumber, setTableNumber] = useState('');
  const [tableCapacity, setTableCapacity] = useState('4');
  const [tableZone, setTableZone] = useState('Salle principale');

  // History & Print ticket
  const [historyFilter, setHistoryFilter] = useState<string>('ALL');
  const [historySearch, setHistorySearch] = useState('');
  const [printOrder, setPrintOrder] = useState<RestaurantOrder | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<RestaurantOverviewData>('/api/v1/hotel/restaurant/overview');
      setEstablishment(data.establishment);
      setCategories(data.categories || []);
      setMenuItems(data.menuItems || []);
      setTables(data.tables || []);
      setOrders(data.orders || []);
      setStockItems(data.stockItems || []);
      setActiveReservations(data.activeReservations || []);
      setStats(
        data.stats || {
          totalOrders: 0,
          revenue: 0,
          preparingCount: 0,
          completedCount: 0,
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger le module restaurant.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  // Cart helpers
  const addToCart = (menuItem: MenuItem) => {
    if (!menuItem.available) return;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.menuItem._id === menuItem._id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { menuItem, quantity: 1 }];
    });
  };

  const updateCartQty = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItem._id === menuItemId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0),
    );
  };

  const cartCount = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);
  const cartTotal = useMemo(
    () => cart.reduce((s, c) => s + c.quantity * c.menuItem.price, 0),
    [cart],
  );

  const filteredMenuItems = useMemo(() => {
    return menuItems.filter((item) => {
      const matchesSearch =
        !posSearch.trim() ||
        item.name.toLowerCase().includes(posSearch.trim().toLowerCase()) ||
        item.categoryName.toLowerCase().includes(posSearch.trim().toLowerCase());
      const matchesCat =
        posCategory === 'ALL' ||
        (posCategory === 'FOOD' && item.kind === 'DISH') ||
        (posCategory === 'DRINK' && item.kind === 'DRINK') ||
        item.categoryId === posCategory ||
        item.categoryName === posCategory;
      return matchesSearch && matchesCat;
    });
  }, [menuItems, posSearch, posCategory]);

  const kitchenOrders = useMemo(
    () => orders.filter((o) => o.status === 'PENDING' || o.status === 'PREPARING'),
    [orders],
  );

  const filteredHistoryOrders = useMemo(() => {
    return orders.filter((o) => {
      const matchesStatus = historyFilter === 'ALL' || o.status === historyFilter;
      const q = historySearch.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (o.orderNumber || '').toLowerCase().includes(q) ||
        (o.guestName || '').toLowerCase().includes(q) ||
        (o.tableNumber || '').toLowerCase().includes(q) ||
        (o.roomNumber || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [orders, historyFilter, historySearch]);

  const handleSubmitOrder = async () => {
    if (cart.length === 0) return;
    if (orderType === 'DINE_IN' && !selectedTableId) {
      setError('Veuillez sélectionner une table pour une commande sur place.');
      return;
    }
    if (orderType === 'ROOM_SERVICE' && !selectedReservationId) {
      setError('Veuillez sélectionner la réservation / chambre du client.');
      return;
    }
    setSubmittingOrder(true);
    setError(null);
    try {
      const created = await apiFetch<RestaurantOrder>('/api/v1/hotel/restaurant/orders', {
        method: 'POST',
        body: JSON.stringify({
          establishmentId: establishment?._id,
          orderType,
          tableId: orderType === 'DINE_IN' ? selectedTableId : undefined,
          reservationId: orderType === 'ROOM_SERVICE' ? selectedReservationId : undefined,
          chargeToRoom: orderType === 'ROOM_SERVICE' ? chargeToRoom : false,
          externalCustomerName:
            orderType !== 'ROOM_SERVICE' ? externalCustomerName.trim() || undefined : undefined,
          externalCustomerPhone:
            orderType !== 'ROOM_SERVICE' ? externalCustomerPhone.trim() || undefined : undefined,
          notes: orderNotes.trim() || undefined,
          items: cart.map((c) => ({
            menuItemId: c.menuItem._id,
            name: c.menuItem.name,
            quantity: c.quantity,
            unitPrice: c.menuItem.price,
          })),
        }),
      });
      setCart([]);
      setOrderNotes('');
      setExternalCustomerName('');
      setExternalCustomerPhone('');
      showToast(
        `Commande ${created.orderNumber || ''} envoyée en cuisine${
          created.chargedToRoomInvoice ? ' et ajoutée à la facture de la chambre' : ''
        }.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création de la commande.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status: RestaurantOrder['status'],
  ) => {
    try {
      await apiFetch(`/api/v1/hotel/restaurant/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(`Statut mis à jour : ${ORDER_STATUS_META[status].label}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour du statut.');
    }
  };

  // Category CRUD
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await apiFetch('/api/v1/hotel/restaurant/categories', {
        method: 'POST',
        body: JSON.stringify({
          establishmentId: establishment?._id,
          name: catName.trim(),
          type: catType,
        }),
      });
      setCatName('');
      setShowCategoryModal(false);
      showToast('Catégorie ajoutée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création catégorie.');
    }
  };

  const handleDeleteCategory = async (id: string) => {
    try {
      await apiFetch(`/api/v1/hotel/restaurant/categories/${id}`, { method: 'DELETE' });
      showToast('Catégorie supprimée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression catégorie.');
    }
  };

  // Menu Item CRUD
  const openCreateItem = () => {
    setEditingItem(null);
    setItemName('');
    setItemDesc('');
    setItemPrice('');
    setItemCategoryId(categories[0]?._id || '');
    setItemType(categories[0]?.kind || 'FOOD');
    setItemPrepTime('15');
    setItemPhotoDataUrl(undefined);
    setItemPhotoPreview(undefined);
    setItemAvailable(true);
    setItemIngredients([]);
    setShowItemModal(true);
  };

  const openEditItem = (item: MenuItem) => {
    setEditingItem(item);
    setItemName(item.name);
    setItemDesc(item.description || '');
    setItemPrice(String(item.price));
    setItemCategoryId(item.categoryId || '');
    setItemType(item.kind === 'DRINK' ? 'DRINK' : 'FOOD');
    setItemPrepTime('15');
    setItemPhotoDataUrl(undefined);
    setItemPhotoPreview(item.photoUrl);
    setItemAvailable(item.available);
    setItemIngredients(item.ingredients || []);
    setShowItemModal(true);
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setItemPhotoDataUrl(reader.result);
        setItemPhotoPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddIngredientLink = () => {
    if (!ingStockId) return;
    const st = stockItems.find((s) => s._id === ingStockId);
    if (!st) return;
    const q = Math.max(0.1, Number(ingQty) || 1);
    setItemIngredients((prev) => [
      ...prev.filter((i) => i.stockItemId !== st._id),
      { stockItemId: st._id, stockItemName: st.name, quantityUsed: q, unit: st.unit },
    ]);
    setIngStockId('');
    setIngQty('1');
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) return;
    setSavingItem(true);
    try {
      const payload = {
        establishmentId: establishment?._id,
        categoryId: itemCategoryId || undefined,
        type: itemType,
        name: itemName.trim(),
        description: itemDesc.trim(),
        price: Number(itemPrice) || 0,
        prepTimeMinutes: Number(itemPrepTime) || 15,
        available: itemAvailable,
        photoDataUrl: itemPhotoDataUrl,
        ingredients: itemIngredients,
      };
      if (editingItem) {
        await apiFetch(`/api/v1/hotel/restaurant/menu-items/${editingItem._id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('Produit mis à jour.');
      } else {
        await apiFetch('/api/v1/hotel/restaurant/menu-items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Produit ajouté au catalogue.');
      }
      setShowItemModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du produit.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await apiFetch(`/api/v1/hotel/restaurant/menu-items/${id}`, { method: 'DELETE' });
      showToast('Produit supprimé.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    }
  };

  // Stock item creation
  const handleCreateStockItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockName.trim()) return;
    try {
      await apiFetch('/api/v1/hotel/restaurant/stock-items', {
        method: 'POST',
        body: JSON.stringify({
          establishmentId: establishment?._id,
          name: stockName.trim(),
          category: 'INGREDIENT',
          unit: stockUnit.trim() || 'unité',
          quantity: Number(stockQty) || 0,
          minThreshold: Number(stockThreshold) || 5,
        }),
      });
      setStockName('');
      setShowStockModal(false);
      showToast('Ingrédient ajouté au stock.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur ajout ingrédient.');
    }
  };

  // Table CRUD
  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableNumber.trim()) return;
    try {
      await apiFetch('/api/v1/hotel/restaurant/tables', {
        method: 'POST',
        body: JSON.stringify({
          establishmentId: establishment?._id,
          number: tableNumber.trim(),
          capacity: Number(tableCapacity) || 4,
          zone: tableZone.trim() || 'Salle principale',
        }),
      });
      setTableNumber('');
      setShowTableModal(false);
      showToast('Table créée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création table.');
    }
  };

  const handleSetTableStatus = async (id: string, status: RestaurantTable['status']) => {
    try {
      await apiFetch(`/api/v1/hotel/restaurant/tables/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour table.');
    }
  };

  const handleDeleteTable = async (id: string) => {
    try {
      await apiFetch(`/api/v1/hotel/restaurant/tables/${id}`, { method: 'DELETE' });
      showToast('Table supprimée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression table.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex flex-col lg:flex-row">
      {/* Sidebar bleu nuit (#0B1E40) fidèle au design KadtEstate */}
      <aside className="w-full lg:w-64 bg-[#0B1E40] text-white flex flex-col shrink-0">
        <div className="px-6 py-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-500 flex items-center justify-center font-bold text-white shadow">
            K
          </div>
          <div>
            <p className="font-bold text-base tracking-tight">KadtEstate</p>
            <p className="text-[11px] text-blue-200">Restaurant &amp; POS</p>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300/70">
            Écrans Restaurant
          </p>
          <button
            type="button"
            onClick={() => setScreen('pos')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              screen === 'pos'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            Commandes (POS)
          </button>
          <button
            type="button"
            onClick={() => setScreen('catalog')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              screen === 'catalog'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <UtensilsCrossed className="w-4 h-4" />
            Catalogue &amp; Plats
          </button>
          <button
            type="button"
            onClick={() => setScreen('kitchen')}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              screen === 'kitchen'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <span className="flex items-center gap-3">
              <ChefHat className="w-4 h-4" />
              Écran Cuisine
            </span>
            {kitchenOrders.length > 0 && (
              <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500 text-white font-semibold">
                {kitchenOrders.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setScreen('tables')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              screen === 'tables'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Gestion des tables
          </button>
          <button
            type="button"
            onClick={() => setScreen('history')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              screen === 'history'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <History className="w-4 h-4" />
            Historique ventes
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
            to="/hotel/guests"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <Users className="w-4 h-4" />
            Clients CRM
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
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A]">
              Restaurant {establishment?.name || 'KadtEstate'}
            </h1>
            <p className="text-sm text-slate-500">Commandes et service</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowStockModal(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50"
            >
              <Package className="w-4 h-4 text-blue-600" />
              Stock ingrédients ({stockItems.length})
            </button>
            <button
              type="button"
              onClick={openCreateItem}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Nouveau plat / boisson
            </button>
          </div>
        </div>

        {/* Alerts */}
        {error && (
          <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-rose-500">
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

        {/* 4 KPI Cards (matching image) */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
          <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-4">
            <p className="text-2xl font-bold text-[#0F172A]">{stats.totalOrders}</p>
            <p className="text-xs font-medium text-emerald-700 mt-1">Commandes</p>
          </div>
          <div className="rounded-2xl bg-blue-50/80 border border-blue-100 p-4">
            <p className="text-2xl font-bold text-[#0F172A]">
              {stats.revenue.toLocaleString('fr-FR')} FCFA
            </p>
            <p className="text-xs font-medium text-blue-700 mt-1">Chiffre d&apos;affaires</p>
          </div>
          <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-4">
            <p className="text-2xl font-bold text-amber-700">{stats.preparingCount}</p>
            <p className="text-xs font-medium text-amber-700 mt-1">En préparation</p>
          </div>
          <div className="rounded-2xl bg-teal-50/80 border border-teal-100 p-4">
            <p className="text-2xl font-bold text-teal-700">{stats.completedCount}</p>
            <p className="text-xs font-medium text-teal-700 mt-1">Terminées</p>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center text-slate-500">
            Chargement du restaurant...
          </div>
        ) : screen === 'pos' ? (
          /* ─── ÉCRAN 1: PRISE DE COMMANDE POS (TABLETTE TACTILE + PANIER LATÉRAL) ─── */
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-8 space-y-4">
              {/* Search & Category Pills */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={posSearch}
                    onChange={(e) => setPosSearch(e.target.value)}
                    placeholder="Rechercher un plat ou une boisson..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'ALL', label: 'Tous' },
                    { id: 'FOOD', label: 'Plats' },
                    { id: 'DRINK', label: 'Boissons' },
                    ...categories.map((c) => ({ id: c._id, label: c.name })),
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setPosCategory(pill.id)}
                      className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
                        posCategory === pill.id
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Menu Grid */}
              {filteredMenuItems.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
                  <UtensilsCrossed className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                  <p className="font-semibold text-slate-700">Aucun plat trouvé</p>
                  <p className="text-sm text-slate-500 mt-1">
                    Ajoutez vos plats et boissons dans l&apos;onglet Catalogue pour démarrer le service.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredMenuItems.map((item) => (
                    <button
                      key={item._id}
                      type="button"
                      disabled={!item.available}
                      onClick={() => addToCart(item)}
                      className={`text-left bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm transition active:scale-[0.98] ${
                        item.available
                          ? 'hover:border-blue-400 hover:shadow-md cursor-pointer'
                          : 'opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="h-36 bg-slate-100 relative overflow-hidden">
                        {item.photoUrl ? (
                          <img
                            src={item.photoUrl}
                            alt={item.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400">
                            <UtensilsCrossed className="w-10 h-10" />
                          </div>
                        )}
                        <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-white/90 text-[11px] font-semibold text-slate-700 shadow-sm">
                          {item.categoryName}
                        </span>
                        {!item.available && (
                          <span className="absolute inset-0 bg-slate-900/50 flex items-center justify-center text-white text-xs font-bold uppercase">
                            Indisponible
                          </span>
                        )}
                      </div>
                      <div className="p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-bold text-slate-900 text-sm line-clamp-1">
                            {item.name}
                          </h3>
                          <span className="text-xs text-slate-500 flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" />
                            15m
                          </span>
                        </div>
                        <p className="text-blue-600 font-bold text-base mt-1.5">
                          {item.price.toLocaleString('fr-FR')} FCFA
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right-Side Panier (X) */}
            <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm sticky top-4 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-lg font-bold text-slate-900">Panier ({cartCount})</h2>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="text-xs text-rose-600 hover:underline font-medium"
                  >
                    Vider
                  </button>
                )}
              </div>

              {/* Order Type Selector */}
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(
                  [
                    { id: 'DINE_IN', label: 'Table' },
                    { id: 'ROOM_SERVICE', label: 'Chambre' },
                    { id: 'TAKEAWAY', label: 'Emporter' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setOrderType(t.id)}
                    className={`py-2 rounded-lg text-xs font-semibold transition ${
                      orderType === t.id
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Target Selection */}
              {orderType === 'DINE_IN' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600">Table</label>
                  <select
                    value={selectedTableId}
                    onChange={(e) => setSelectedTableId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">-- Choisir une table --</option>
                    {tables.map((t) => (
                      <option key={t._id} value={t._id}>
                        Table {t.tableNumber} ({t.capacity} pl. • {TABLE_STATUS_META[t.status].label})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {orderType === 'ROOM_SERVICE' && (
                <div className="space-y-2.5">
                  <label className="block text-xs font-semibold text-slate-600">
                    Chambre / Client résident
                  </label>
                  <select
                    value={selectedReservationId}
                    onChange={(e) => setSelectedReservationId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">-- Sélectionner une réservation --</option>
                    {activeReservations.map((r) => (
                      <option key={r._id} value={r._id}>
                        Ch. {r.roomNumber || 'N/A'} — {r.guestName} ({r.reference})
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={chargeToRoom}
                      onChange={(e) => setChargeToRoom(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Imputer automatiquement à la facture de la chambre
                  </label>
                </div>
              )}

              {orderType !== 'ROOM_SERVICE' && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={externalCustomerName}
                    onChange={(e) => setExternalCustomerName(e.target.value)}
                    placeholder="Nom client (optionnel)"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={externalCustomerPhone}
                    onChange={(e) => setExternalCustomerPhone(e.target.value)}
                    placeholder="Téléphone"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              )}

              {/* Cart Items */}
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                {cart.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-6">
                    Touchez un plat à gauche pour l&apos;ajouter au panier.
                  </p>
                ) : (
                  cart.map((entry) => (
                    <div key={entry.menuItem._id} className="py-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {entry.menuItem.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {entry.menuItem.price.toLocaleString('fr-FR')} FCFA
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(entry.menuItem._id, -1)}
                          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-5 text-center text-sm font-bold">{entry.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(entry.menuItem._id, 1)}
                          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <textarea
                rows={2}
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Instructions cuisine (ex: sans piment, bien cuit)..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />

              <div className="border-t border-slate-100 pt-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-600">Total</span>
                <span className="text-xl font-bold text-slate-900">
                  {cartTotal.toLocaleString('fr-FR')} FCFA
                </span>
              </div>

              <button
                type="button"
                disabled={cart.length === 0 || submittingOrder}
                onClick={() => void handleSubmitOrder()}
                className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-sm shadow-sm flex items-center justify-center gap-2"
              >
                <ChefHat className="w-4 h-4" />
                {submittingOrder ? 'Envoi en cours...' : 'Envoyer en cuisine'}
              </button>
            </div>
          </div>
        ) : screen === 'catalog' ? (
          /* ─── ÉCRAN 2: CATALOGUE DES PLATS & CATÉGORIES ─── */
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900">Catégories de menu</h2>
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(true)}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  + Ajouter une catégorie
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {categories.length === 0 ? (
                  <p className="text-sm text-slate-500">Aucune catégorie créée.</p>
                ) : (
                  categories.map((cat) => (
                    <div
                      key={cat._id}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 text-sm font-medium text-slate-800"
                    >
                      <span>{cat.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white text-slate-500">
                        {cat.kind === 'DRINK' ? 'Boisson' : 'Plat'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCategory(cat._id)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Plats et boissons ({menuItems.length})
                </h2>
                <button
                  type="button"
                  onClick={openCreateItem}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                >
                  + Ajouter un produit
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Produit</th>
                      <th className="px-5 py-3">Catégorie</th>
                      <th className="px-5 py-3">Prix</th>
                      <th className="px-5 py-3">Ingrédients liés</th>
                      <th className="px-5 py-3">Statut</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {menuItems.map((item) => (
                      <tr key={item._id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 flex items-center gap-3">
                          {item.photoUrl ? (
                            <img
                              src={item.photoUrl}
                              alt={item.name}
                              className="w-10 h-10 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400">
                              <UtensilsCrossed className="w-4 h-4" />
                            </div>
                          )}
                          <div>
                            <p className="font-semibold text-slate-900">{item.name}</p>
                            <p className="text-xs text-slate-500">
                              {item.kind === 'DRINK' ? 'Boisson' : 'Plat'}
                            </p>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-slate-600">{item.categoryName}</td>
                        <td className="px-5 py-3.5 font-semibold text-slate-900">
                          {item.price.toLocaleString('fr-FR')} FCFA
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-500">
                          {item.ingredients && item.ingredients.length > 0
                            ? item.ingredients
                                .map((i) => `${i.stockItemName} (${i.quantityUsed} ${i.unit})`)
                                .join(', ')
                            : 'Aucun'}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                              item.available
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {item.available ? 'Disponible' : 'Indisponible'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => openEditItem(item)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteItem(item._id)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : screen === 'tables' ? (
          /* ─── ÉCRAN 3: GESTION DES TABLES ─── */
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Plan et statut des tables ({tables.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowTableModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
              >
                <Plus className="w-4 h-4" />
                Ajouter une table
              </button>
            </div>
            {tables.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
                Aucune table configurée. Ajoutez vos tables pour prendre des commandes en salle.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {tables.map((t) => {
                  const meta = TABLE_STATUS_META[t.status];
                  return (
                    <div
                      key={t._id}
                      className={`rounded-2xl border p-4 space-y-3 bg-white ${meta.card}`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <h3 className="font-bold text-slate-900 text-lg">Table {t.tableNumber}</h3>
                          <p className="text-xs text-slate-500">
                            {t.zone} • {t.capacity} places
                          </p>
                        </div>
                        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${meta.badge}`}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="flex gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setOrderType('DINE_IN');
                            setSelectedTableId(t._id);
                            setScreen('pos');
                          }}
                          className="flex-1 py-2 px-3 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                        >
                          Commander
                        </button>
                        {t.status !== 'FREE' && (
                          <button
                            type="button"
                            onClick={() => void handleSetTableStatus(t._id, 'FREE')}
                            className="py-2 px-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700"
                          >
                            Libérer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteTable(t._id)}
                          className="p-2 rounded-xl bg-white border border-slate-200 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : screen === 'kitchen' ? (
          /* ─── ÉCRAN 4: ÉCRAN CUISINE (KDS) ─── */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Écran Cuisine — Commandes actives ({kitchenOrders.length})
              </h2>
            </div>
            {kitchenOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                Aucune commande en attente ou en préparation en cuisine.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {kitchenOrders.map((order) => (
                  <div
                    key={order._id}
                    className="bg-white rounded-2xl border-2 border-amber-200 p-5 shadow-sm flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="text-xs font-bold text-slate-500">
                            {order.orderNumber || order._id.slice(-6).toUpperCase()}
                          </span>
                          <h3 className="text-base font-bold text-slate-900">
                            {order.orderType === 'ROOM_SERVICE'
                              ? `Chambre ${order.roomNumber || 'N/A'}`
                              : order.orderType === 'DINE_IN'
                                ? `Table ${order.tableNumber || 'N/A'}`
                                : 'À emporter'}
                          </h3>
                          <p className="text-xs text-slate-500">{order.guestName}</p>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            ORDER_STATUS_META[order.status].className
                          }`}
                        >
                          {ORDER_STATUS_META[order.status].label}
                        </span>
                      </div>

                      <ul className="divide-y divide-slate-100 border-t border-b border-slate-100 py-2">
                        {order.items.map((it, idx) => (
                          <li key={idx} className="py-1.5 flex justify-between text-sm">
                            <span className="font-semibold text-slate-800">
                              {it.quantity}x {it.name}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {order.notes && (
                        <p className="text-xs bg-amber-50 text-amber-800 rounded-lg px-3 py-2">
                          Note : {order.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex gap-2">
                      {order.status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateOrderStatus(order._id, 'PREPARING')}
                          className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
                        >
                          Démarrer préparation
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleUpdateOrderStatus(order._id, 'SERVED')}
                        className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        Marquer servi
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintOrder(order)}
                        className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                        title="Imprimer bon de commande"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* ─── ÉCRAN 5: HISTORIQUE DES COMMANDES & VENTES ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Rechercher une commande, table, chambre..."
                  className="w-full pl-10 pr-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <select
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="ALL">Tous les statuts</option>
                <option value="PENDING">En attente</option>
                <option value="PREPARING">En préparation</option>
                <option value="SERVED">Servies</option>
                <option value="PAID">Payées</option>
                <option value="CANCELLED">Annulées</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">N° Commande</th>
                    <th className="px-5 py-3">Client / Destination</th>
                    <th className="px-5 py-3">Articles</th>
                    <th className="px-5 py-3">Montant</th>
                    <th className="px-5 py-3">Statut</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistoryOrders.map((order) => (
                    <tr key={order._id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {order.orderNumber || order._id.slice(-6).toUpperCase()}
                        <div className="text-[11px] font-normal text-slate-500">
                          {new Date(order.createdAt).toLocaleString('fr-FR')}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">{order.guestName || 'Client'}</p>
                        <p className="text-xs text-slate-500">
                          {order.orderType === 'ROOM_SERVICE'
                            ? `Chambre ${order.roomNumber || 'N/A'}`
                            : order.orderType === 'DINE_IN'
                              ? `Table ${order.tableNumber || 'N/A'}`
                              : 'À emporter'}
                          {order.chargedToRoomInvoice && (
                            <span className="ml-2 inline-flex items-center gap-1 text-blue-600 font-semibold">
                              <Receipt className="w-3 h-3" /> Facture chambre
                            </span>
                          )}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {order.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-slate-900">
                        {order.totalAmount.toLocaleString('fr-FR')} FCFA
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            ORDER_STATUS_META[order.status].className
                          }`}
                        >
                          {ORDER_STATUS_META[order.status].label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-2">
                        {order.status !== 'PAID' && order.status !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrderStatus(order._id, 'PAID')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                          >
                            Marquer payée
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPrintOrder(order)}
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                          title="Imprimer bon"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Modal Catégorie */}
      {showCategoryModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCategory}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Nouvelle catégorie</h3>
              <button type="button" onClick={() => setShowCategoryModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Ex: Grillades, Cocktails, Desserts..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
            <select
              value={catType}
              onChange={(e) => setCatType(e.target.value as 'FOOD' | 'DRINK')}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            >
              <option value="FOOD">Plats / Cuisine</option>
              <option value="DRINK">Boissons / Bar</option>
            </select>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm"
            >
              Enregistrer
            </button>
          </form>
        </div>
      )}

      {/* Modal Produit (Plat / Boisson) */}
      {showItemModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveItem}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingItem ? 'Modifier le produit' : 'Nouveau plat ou boisson'}
              </h3>
              <button type="button" onClick={() => setShowItemModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Nom du plat / boisson"
                className="col-span-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="number"
                required
                min={0}
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                placeholder="Prix (FCFA)"
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="number"
                min={1}
                value={itemPrepTime}
                onChange={(e) => setItemPrepTime(e.target.value)}
                placeholder="Préparation (min)"
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <select
                value={itemCategoryId}
                onChange={(e) => setItemCategoryId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              >
                <option value="">Catégorie par défaut</option>
                {categories.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={itemType}
                onChange={(e) => setItemType(e.target.value as 'FOOD' | 'DRINK')}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              >
                <option value="FOOD">Plat</option>
                <option value="DRINK">Boisson</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              placeholder="Description..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Photo du plat (upload Cloudinary)
              </label>
              <input type="file" accept="image/*" onChange={handlePhotoChange} className="text-xs" />
              {itemPhotoPreview && (
                <img
                  src={itemPhotoPreview}
                  alt="Aperçu"
                  className="mt-2 h-24 w-36 object-cover rounded-xl border border-slate-200"
                />
              )}
            </div>

            {/* Liaison stock ingrédients */}
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Ingrédients consommés en stock (optionnel)
              </p>
              <div className="flex gap-2">
                <select
                  value={ingStockId}
                  onChange={(e) => setIngStockId(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                >
                  <option value="">-- Choisir un ingrédient --</option>
                  {stockItems.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} ({s.quantity} {s.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={ingQty}
                  onChange={(e) => setIngQty(e.target.value)}
                  className="w-20 rounded-xl border border-slate-200 px-2 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddIngredientLink}
                  className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                >
                  Lier
                </button>
              </div>
              {itemIngredients.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {itemIngredients.map((ing) => (
                    <span
                      key={ing.stockItemId}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs"
                    >
                      {ing.stockItemName}: {ing.quantityUsed} {ing.unit}
                      <button
                        type="button"
                        onClick={() =>
                          setItemIngredients((prev) =>
                            prev.filter((i) => i.stockItemId !== ing.stockItemId),
                          )
                        }
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={itemAvailable}
                onChange={(e) => setItemAvailable(e.target.checked)}
              />
              Disponible à la vente
            </label>

            <button
              type="submit"
              disabled={savingItem}
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
            >
              {savingItem ? 'Enregistrement...' : 'Enregistrer le produit'}
            </button>
          </form>
        </div>
      )}

      {/* Modal Table */}
      {showTableModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTable}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Ajouter une table</h3>
              <button type="button" onClick={() => setShowTableModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={tableNumber}
              onChange={(e) => setTableNumber(e.target.value)}
              placeholder="Numéro de table (ex: T1, 04...)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
            <input
              type="number"
              min={1}
              value={tableCapacity}
              onChange={(e) => setTableCapacity(e.target.value)}
              placeholder="Capacité (places)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
            <input
              type="text"
              value={tableZone}
              onChange={(e) => setTableZone(e.target.value)}
              placeholder="Zone (Salle principale, Terrasse, VIP...)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm"
            >
              Créer la table
            </button>
          </form>
        </div>
      )}

      {/* Modal Stock Ingrédients */}
      {showStockModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Stock des ingrédients</h3>
              <button type="button" onClick={() => setShowStockModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateStockItem} className="grid grid-cols-4 gap-2">
              <input
                type="text"
                required
                value={stockName}
                onChange={(e) => setStockName(e.target.value)}
                placeholder="Ingrédient"
                className="col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                type="number"
                min={0}
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                placeholder="Qté"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={stockUnit}
                onChange={(e) => setStockUnit(e.target.value)}
                placeholder="Unité (kg, L)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                type="number"
                min={0}
                value={stockThreshold}
                onChange={(e) => setStockThreshold(e.target.value)}
                placeholder="Seuil alerte"
                className="col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="col-span-2 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
              >
                + Ajouter au stock
              </button>
            </form>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {stockItems.map((s) => (
                <div key={s._id} className="py-2 flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-800">{s.name}</span>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                      s.status === 'OUT_OF_STOCK'
                        ? 'bg-rose-100 text-rose-700'
                        : s.status === 'LOW_STOCK'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {s.quantity} {s.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Impression Bon de Commande */}
      {printOrder && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-slate-900">
                  Bon {printOrder.orderNumber || printOrder._id.slice(-6).toUpperCase()}
                </h3>
                <p className="text-xs text-slate-500">
                  {establishment?.name || 'KadtEstate Restaurant'}
                </p>
              </div>
              <button type="button" onClick={() => setPrintOrder(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="text-xs space-y-1 text-slate-700">
              <p>
                <strong>Client :</strong> {printOrder.guestName}
              </p>
              <p>
                <strong>Destination :</strong>{' '}
                {printOrder.orderType === 'ROOM_SERVICE'
                  ? `Chambre ${printOrder.roomNumber || 'N/A'}`
                  : printOrder.orderType === 'DINE_IN'
                    ? `Table ${printOrder.tableNumber || 'N/A'}`
                    : 'À emporter'}
              </p>
              <p>
                <strong>Date :</strong> {new Date(printOrder.createdAt).toLocaleString('fr-FR')}
              </p>
            </div>
            <div className="border-t border-b border-dashed border-slate-300 py-3 space-y-1.5 text-sm">
              {printOrder.items.map((it, i) => (
                <div key={i} className="flex justify-between">
                  <span>
                    {it.quantity}x {it.name}
                  </span>
                  <span className="font-semibold">{it.total.toLocaleString('fr-FR')} FCFA</span>
                </div>
              ))}
            </div>
            <div className="flex justify-between font-bold text-base">
              <span>Total</span>
              <span>{printOrder.totalAmount.toLocaleString('fr-FR')} FCFA</span>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4" />
              Imprimer le bon
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
