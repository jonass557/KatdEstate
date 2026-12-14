import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  Building2,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  LayoutDashboard,
  Pencil,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api-client';

type ServiceCategoryCode =
  | 'SPA'
  | 'LAUNDRY'
  | 'POOL'
  | 'TRANSPORT'
  | 'AIRPORT_SHUTTLE'
  | 'GYM'
  | 'ROOM_SERVICE'
  | 'BREAKFAST'
  | 'CONFERENCE'
  | 'OTHER';

interface ServiceItem {
  _id: string;
  name: string;
  description?: string | undefined;
  category: ServiceCategoryCode;
  price: number;
  currency: string;
  durationMinutes: number;
  schedule: string;
  available: boolean;
  photoUrl?: string | undefined;
  revenue?: number | undefined;
  bookingsCount?: number | undefined;
}

interface ServiceBooking {
  _id: string;
  serviceId?: string | undefined;
  serviceName: string;
  category: string;
  reservationId?: string | undefined;
  guestId?: string | undefined;
  guestName?: string | undefined;
  roomNumber?: string | undefined;
  quantity: number;
  unitPrice: number;
  amount: number;
  bookingDate: string;
  bookingTime?: string | undefined;
  chargedToRoomInvoice?: boolean | undefined;
  notes?: string | undefined;
  status: 'PENDING' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'PAID' | 'CANCELLED';
  createdAt: string;
}

interface ActiveReservation {
  _id: string;
  reference: string;
  guestName: string;
  guestId?: string | undefined;
  roomNumber?: string | undefined;
}

interface GuestOption {
  _id: string;
  firstName: string;
  lastName: string;
  phone?: string | undefined;
}

interface RevenueByCategory {
  category: string;
  revenue: number;
  count: number;
}

interface ServicesOverviewData {
  establishment: { _id: string; name: string } | null;
  services: ServiceItem[];
  bookings: ServiceBooking[];
  activeReservations: ActiveReservation[];
  guests: GuestOption[];
  revenueByCategory: RevenueByCategory[];
  stats: {
    totalServices: number;
    activeServices: number;
    totalBookings: number;
    totalRevenue: number;
    pendingCount: number;
  };
}

const SERVICE_CATEGORIES: Array<{ code: ServiceCategoryCode; label: string }> = [
  { code: 'SPA', label: 'Spa & Bien-être' },
  { code: 'LAUNDRY', label: 'Blanchisserie' },
  { code: 'POOL', label: 'Piscine' },
  { code: 'TRANSPORT', label: 'Transport' },
  { code: 'AIRPORT_SHUTTLE', label: 'Navette aéroport' },
  { code: 'GYM', label: 'Salle de sport' },
  { code: 'ROOM_SERVICE', label: 'Room service' },
  { code: 'BREAKFAST', label: 'Petit-déjeuner' },
  { code: 'CONFERENCE', label: 'Salle de conférence' },
  { code: 'OTHER', label: 'Autre' },
];

const CATEGORY_LABEL_MAP: Record<string, string> = Object.fromEntries(
  SERVICE_CATEGORIES.map((c) => [c.code, c.label]),
);

const BOOKING_STATUS_META: Record<
  ServiceBooking['status'],
  { label: string; className: string }
> = {
  PENDING: { label: 'En attente', className: 'bg-amber-100 text-amber-800' },
  CONFIRMED: { label: 'Confirmée', className: 'bg-blue-100 text-blue-800' },
  IN_PROGRESS: { label: 'En cours', className: 'bg-indigo-100 text-indigo-800' },
  COMPLETED: { label: 'Terminée', className: 'bg-teal-100 text-teal-800' },
  PAID: { label: 'Payée', className: 'bg-emerald-100 text-emerald-800' },
  CANCELLED: { label: 'Annulée', className: 'bg-slate-100 text-slate-600' },
};

export function ServicesManager() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [establishment, setEstablishment] = useState<{ _id: string; name: string } | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [bookings, setBookings] = useState<ServiceBooking[]>([]);
  const [activeReservations, setActiveReservations] = useState<ActiveReservation[]>([]);
  const [guests, setGuests] = useState<GuestOption[]>([]);
  const [revenueByCategory, setRevenueByCategory] = useState<RevenueByCategory[]>([]);
  const [stats, setStats] = useState({
    totalServices: 0,
    activeServices: 0,
    totalBookings: 0,
    totalRevenue: 0,
    pendingCount: 0,
  });

  // Filters
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewSection, setViewSection] = useState<'catalog' | 'tracking' | 'revenues'>('catalog');

  // Service Modal (Create/Edit)
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [srvName, setSrvName] = useState('');
  const [srvDesc, setSrvDesc] = useState('');
  const [srvCategory, setSrvCategory] = useState<ServiceCategoryCode>('SPA');
  const [srvPrice, setSrvPrice] = useState('');
  const [srvDuration, setSrvDuration] = useState('60');
  const [srvSchedule, setSrvSchedule] = useState('08:00 - 20:00');
  const [srvAvailable, setSrvAvailable] = useState(true);
  const [srvPhotoDataUrl, setSrvPhotoDataUrl] = useState<string | undefined>(undefined);
  const [srvPhotoPreview, setSrvPhotoPreview] = useState<string | undefined>(undefined);
  const [savingService, setSavingService] = useState(false);

  // Detail Drawer/Modal
  const [detailService, setDetailService] = useState<ServiceItem | null>(null);

  // Booking Modal
  const [bookingService, setBookingService] = useState<ServiceItem | null>(null);
  const [bookReservationId, setBookReservationId] = useState('');
  const [bookGuestId, setBookGuestId] = useState('');
  const [bookGuestName, setBookGuestName] = useState('');
  const [bookQuantity, setBookQuantity] = useState('1');
  const [bookDate, setBookDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bookTime, setBookTime] = useState('10:00');
  const [bookChargeInvoice, setBookChargeInvoice] = useState(true);
  const [bookNotes, setBookNotes] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<ServicesOverviewData>('/hotel/services/overview');
      setEstablishment(data.establishment);
      setServices(data.services || []);
      setBookings(data.bookings || []);
      setActiveReservations(data.activeReservations || []);
      setGuests(data.guests || []);
      setRevenueByCategory(data.revenueByCategory || []);
      setStats(
        data.stats || {
          totalServices: 0,
          activeServices: 0,
          totalBookings: 0,
          totalRevenue: 0,
          pendingCount: 0,
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les services.');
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

  const filteredServices = useMemo(() => {
    return services.filter((s) => {
      const matchesCat = selectedCategory === 'ALL' || s.category === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [services, selectedCategory, searchQuery]);

  const openCreateService = () => {
    setEditingService(null);
    setSrvName('');
    setSrvDesc('');
    setSrvCategory('SPA');
    setSrvPrice('');
    setSrvDuration('60');
    setSrvSchedule('08:00 - 20:00');
    setSrvAvailable(true);
    setSrvPhotoDataUrl(undefined);
    setSrvPhotoPreview(undefined);
    setShowServiceModal(true);
  };

  const openEditService = (srv: ServiceItem) => {
    setEditingService(srv);
    setSrvName(srv.name);
    setSrvDesc(srv.description || '');
    setSrvCategory(srv.category);
    setSrvPrice(String(srv.price));
    setSrvDuration(String(srv.durationMinutes || 60));
    setSrvSchedule(srv.schedule || '08:00 - 20:00');
    setSrvAvailable(srv.available);
    setSrvPhotoDataUrl(undefined);
    setSrvPhotoPreview(srv.photoUrl);
    setShowServiceModal(true);
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSrvPhotoDataUrl(reader.result);
        setSrvPhotoPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvName.trim()) return;
    setSavingService(true);
    try {
      const body = {
        establishmentId: establishment?._id,
        name: srvName.trim(),
        description: srvDesc.trim(),
        category: srvCategory,
        price: Number(srvPrice) || 0,
        durationMinutes: Number(srvDuration) || 60,
        schedule: srvSchedule.trim() || '08:00 - 20:00',
        available: srvAvailable,
        photoDataUrl: srvPhotoDataUrl,
      };
      if (editingService) {
        await apiRequest(`/hotel/services/catalog/${editingService._id}`, {
          method: 'PATCH',
          body,
        });
        showToast('Service mis à jour.');
      } else {
        await apiRequest('/hotel/services/catalog', {
          method: 'POST',
          body,
        });
        showToast('Service ajouté au catalogue.');
      }
      setShowServiceModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du service.');
    } finally {
      setSavingService(false);
    }
  };

  const handleDeleteService = async (id: string) => {
    try {
      await apiRequest(`/hotel/services/catalog/${id}`, { method: 'DELETE' });
      showToast('Service supprimé.');
      if (detailService?._id === id) setDetailService(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    }
  };

  const openBookModal = (srv: ServiceItem) => {
    setBookingService(srv);
    setBookReservationId(activeReservations[0]?._id || '');
    setBookGuestId('');
    setBookGuestName('');
    setBookQuantity('1');
    setBookDate(new Date().toISOString().slice(0, 10));
    setBookTime('10:00');
    setBookChargeInvoice(true);
    setBookNotes('');
  };

  const handleBookService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingService) return;
    setSubmittingBooking(true);
    try {
      await apiRequest('/hotel/services/bookings', {
        method: 'POST',
        body: {
          establishmentId: establishment?._id,
          serviceId: bookingService._id,
          reservationId: bookReservationId || undefined,
          guestId: bookGuestId || undefined,
          guestName: bookGuestName.trim() || undefined,
          quantity: Number(bookQuantity) || 1,
          bookingDate: bookDate,
          bookingTime: bookTime,
          chargeToInvoice: bookChargeInvoice,
          notes: bookNotes.trim() || undefined,
        },
      });
      setBookingService(null);
      showToast(
        bookChargeInvoice && bookReservationId
          ? 'Prestation réservée et ajoutée automatiquement à la facture de la chambre.'
          : 'Prestation réservée avec succès.',
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la réservation.');
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleUpdateBookingStatus = async (
    id: string,
    status: ServiceBooking['status'],
  ) => {
    try {
      await apiRequest(`/hotel/services/bookings/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
      showToast(`Statut mis à jour : ${BOOKING_STATUS_META[status].label}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour statut.');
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
            <p className="text-[11px] text-blue-200">Services Hôteliers</p>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300/70">
            Module Services
          </p>
          <button
            type="button"
            onClick={() => setViewSection('catalog')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              viewSection === 'catalog'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Catalogue des services
          </button>
          <button
            type="button"
            onClick={() => setViewSection('tracking')}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              viewSection === 'tracking'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <span className="flex items-center gap-3">
              <Calendar className="w-4 h-4" />
              Suivi des prestations
            </span>
            {stats.pendingCount > 0 && (
              <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500 text-white font-semibold">
                {stats.pendingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setViewSection('revenues')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              viewSection === 'revenues'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Revenus par service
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
            to="/hotel/billing"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <CreditCard className="w-4 h-4" />
            Facturation
          </Link>
          <Link
            to="/hotel/crm"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <Users className="w-4 h-4" />
            Clients CRM
          </Link>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 lg:p-8 overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A]">
              Services Hôteliers — {establishment?.name || 'KadtEstate'}
            </h1>
            <p className="text-sm text-slate-500">
              Spa, blanchisserie, navette, piscine, conférences et imputation sur facture
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateService}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Ajouter un service
          </button>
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

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
          <div className="rounded-2xl bg-blue-50/80 border border-blue-100 p-4">
            <p className="text-2xl font-bold text-[#0F172A]">{stats.activeServices}</p>
            <p className="text-xs font-medium text-blue-700 mt-1">
              Services actifs ({stats.totalServices} total)
            </p>
          </div>
          <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 p-4">
            <p className="text-2xl font-bold text-[#0F172A]">{stats.totalBookings}</p>
            <p className="text-xs font-medium text-indigo-700 mt-1">Prestations réservées</p>
          </div>
          <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-4">
            <p className="text-2xl font-bold text-[#0F172A]">
              {stats.totalRevenue.toLocaleString('fr-FR')} FCFA
            </p>
            <p className="text-xs font-medium text-emerald-700 mt-1">Revenus générés</p>
          </div>
          <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-4">
            <p className="text-2xl font-bold text-amber-700">{stats.pendingCount}</p>
            <p className="text-xs font-medium text-amber-700 mt-1">Prestations en cours / à traiter</p>
          </div>
        </div>

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
            Chargement des services...
          </div>
        ) : viewSection === 'catalog' ? (
          <div className="space-y-6">
            {/* Filters */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher une prestation (Spa, navette, petit-déjeuner...)"
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                    selectedCategory === 'ALL'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Toutes les catégories
                </button>
                {SERVICE_CATEGORIES.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setSelectedCategory(c.code)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                      selectedCategory === c.code
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Service Cards Grid */}
            {filteredServices.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
                <Sparkles className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <p className="font-semibold text-slate-700">Aucun service enregistré</p>
                <p className="text-sm text-slate-500 mt-1">
                  Cliquez sur « Ajouter un service » pour créer vos prestations (Spa, Navette, Piscine...).
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {filteredServices.map((srv) => (
                  <div
                    key={srv._id}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm flex flex-col"
                  >
                    <div className="h-44 bg-slate-100 relative overflow-hidden">
                      {srv.photoUrl ? (
                        <img
                          src={srv.photoUrl}
                          alt={srv.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <Sparkles className="w-12 h-12" />
                        </div>
                      )}
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-white/95 text-[11px] font-semibold text-slate-800 shadow-sm">
                        {CATEGORY_LABEL_MAP[srv.category] || srv.category}
                      </span>
                      <span
                        className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          srv.available
                            ? 'bg-emerald-500 text-white'
                            : 'bg-slate-700 text-white'
                        }`}
                      >
                        {srv.available ? 'Disponible' : 'Indisponible'}
                      </span>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-bold text-slate-900 text-base">{srv.name}</h3>
                          <span className="font-bold text-blue-600 text-sm whitespace-nowrap">
                            {srv.price.toLocaleString('fr-FR')} {srv.currency}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                          {srv.description || 'Prestation hôtelière sur réservation.'}
                        </p>
                        <div className="flex items-center gap-4 text-xs text-slate-500 mt-3">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {srv.durationMinutes} min
                          </span>
                          <span>Horaires : {srv.schedule}</span>
                        </div>
                        <div className="mt-2 text-xs text-emerald-700 font-medium">
                          {(srv.bookingsCount || 0)} réservation(s) •{' '}
                          {(srv.revenue || 0).toLocaleString('fr-FR')} FCFA
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={!srv.available}
                          onClick={() => openBookModal(srv)}
                          className="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          Réserver
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailService(srv)}
                          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                          title="Fiche détaillée"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditService(srv)}
                          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                          title="Modifier"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteService(srv._id)}
                          className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600"
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Tracking Preview under Catalog */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Suivi récent des prestations ({bookings.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setViewSection('tracking')}
                  className="text-xs font-semibold text-blue-600 hover:underline"
                >
                  Voir tout le suivi →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Date &amp; Heure</th>
                      <th className="px-5 py-3">Service</th>
                      <th className="px-5 py-3">Client</th>
                      <th className="px-5 py-3">Chambre</th>
                      <th className="px-5 py-3">Montant</th>
                      <th className="px-5 py-3">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bookings.slice(0, 6).map((b) => (
                      <tr key={b._id}>
                        <td className="px-5 py-3 text-xs text-slate-600">
                          {new Date(b.bookingDate || b.createdAt).toLocaleDateString('fr-FR')}{' '}
                          {b.bookingTime || ''}
                        </td>
                        <td className="px-5 py-3 font-semibold text-slate-900">
                          {b.serviceName} (x{b.quantity})
                        </td>
                        <td className="px-5 py-3 text-slate-700">{b.guestName || 'Client'}</td>
                        <td className="px-5 py-3 text-slate-600">
                          {b.roomNumber ? `Ch. ${b.roomNumber}` : 'Externe'}
                        </td>
                        <td className="px-5 py-3 font-bold text-slate-900">
                          {b.amount.toLocaleString('fr-FR')} FCFA
                          {b.chargedToRoomInvoice && (
                            <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                              Facture
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                              BOOKING_STATUS_META[b.status].className
                            }`}
                          >
                            {BOOKING_STATUS_META[b.status].label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : viewSection === 'tracking' ? (
          /* ─── SUIVI COMPLET DES PRESTATIONS ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                Tableau de suivi des prestations ({bookings.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Date &amp; Heure</th>
                    <th className="px-5 py-3">Prestation</th>
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3">Chambre</th>
                    <th className="px-5 py-3">Montant</th>
                    <th className="px-5 py-3">Statut</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bookings.map((b) => (
                    <tr key={b._id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {new Date(b.bookingDate || b.createdAt).toLocaleDateString('fr-FR')}{' '}
                        {b.bookingTime || ''}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {b.serviceName} (x{b.quantity})
                        </p>
                        <p className="text-xs text-slate-500">
                          {CATEGORY_LABEL_MAP[b.category] || b.category}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-800">{b.guestName || 'Client'}</td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {b.roomNumber ? `Ch. ${b.roomNumber}` : 'Externe'}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-slate-900">
                        {b.amount.toLocaleString('fr-FR')} FCFA
                        {b.chargedToRoomInvoice && (
                          <div className="text-[11px] font-medium text-blue-600">
                            Imputé à la facture
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                            BOOKING_STATUS_META[b.status].className
                          }`}
                        >
                          {BOOKING_STATUS_META[b.status].label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-1.5">
                        {(b.status === 'PENDING' || b.status === 'CONFIRMED') && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateBookingStatus(b._id, 'COMPLETED')}
                            className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-xs font-semibold"
                          >
                            Terminer
                          </button>
                        )}
                        {b.status !== 'PAID' && b.status !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateBookingStatus(b._id, 'PAID')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Payée
                          </button>
                        )}
                        {b.status !== 'CANCELLED' && b.status !== 'PAID' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateBookingStatus(b._id, 'CANCELLED')}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                          >
                            Annuler
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* ─── REVENUS PAR SERVICE & CATÉGORIE ─── */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Revenus par catégorie</h2>
              {revenueByCategory.length === 0 ? (
                <p className="text-sm text-slate-500">Aucun revenu enregistré pour le moment.</p>
              ) : (
                <div className="space-y-3">
                  {revenueByCategory.map((rc) => (
                    <div
                      key={rc.category}
                      className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <div>
                        <p className="font-semibold text-slate-900 text-sm">
                          {CATEGORY_LABEL_MAP[rc.category] || rc.category}
                        </p>
                        <p className="text-xs text-slate-500">{rc.count} prestation(s)</p>
                      </div>
                      <span className="font-bold text-emerald-700">
                        {rc.revenue.toLocaleString('fr-FR')} FCFA
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Revenus par service</h2>
              <div className="space-y-3">
                {services.map((s) => (
                  <div
                    key={s._id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 text-sm">{s.name}</p>
                      <p className="text-xs text-slate-500">
                        {s.bookingsCount || 0} réservation(s) •{' '}
                        {CATEGORY_LABEL_MAP[s.category] || s.category}
                      </p>
                    </div>
                    <span className="font-bold text-blue-700">
                      {(s.revenue || 0).toLocaleString('fr-FR')} FCFA
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Modal Créer / Modifier Service */}
      {showServiceModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveService}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingService ? 'Modifier le service' : 'Ajouter un service'}
              </h3>
              <button type="button" onClick={() => setShowServiceModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={srvName}
                onChange={(e) => setSrvName(e.target.value)}
                placeholder="Nom du service (ex: Massage relaxant, Navette VIP...)"
                className="col-span-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <select
                value={srvCategory}
                onChange={(e) => setSrvCategory(e.target.value as ServiceCategoryCode)}
                className="col-span-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              >
                {SERVICE_CATEGORIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                min={0}
                value={srvPrice}
                onChange={(e) => setSrvPrice(e.target.value)}
                placeholder="Prix (FCFA)"
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="number"
                min={5}
                value={srvDuration}
                onChange={(e) => setSrvDuration(e.target.value)}
                placeholder="Durée (minutes)"
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={srvSchedule}
                onChange={(e) => setSrvSchedule(e.target.value)}
                placeholder="Horaires (ex: 08:00 - 20:00)"
                className="col-span-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <textarea
              rows={3}
              value={srvDesc}
              onChange={(e) => setSrvDesc(e.target.value)}
              placeholder="Description détaillée de la prestation..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Photo du service (upload Cloudinary)
              </label>
              <input type="file" accept="image/*" onChange={handlePhotoChange} className="text-xs" />
              {srvPhotoPreview && (
                <img
                  src={srvPhotoPreview}
                  alt="Aperçu"
                  className="mt-2 h-24 w-36 object-cover rounded-xl border border-slate-200"
                />
              )}
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={srvAvailable}
                onChange={(e) => setSrvAvailable(e.target.checked)}
              />
              Service disponible à la réservation
            </label>
            <button
              type="submit"
              disabled={savingService}
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
            >
              {savingService ? 'Enregistrement...' : 'Enregistrer le service'}
            </button>
          </form>
        </div>
      )}

      {/* Fiche Détaillée Service */}
      {detailService && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-xl my-8">
            {detailService.photoUrl && (
              <img
                src={detailService.photoUrl}
                alt={detailService.name}
                className="w-full h-48 object-cover"
              />
            )}
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-xs font-semibold text-blue-600 uppercase">
                    {CATEGORY_LABEL_MAP[detailService.category] || detailService.category}
                  </span>
                  <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                    {detailService.name}
                  </h3>
                </div>
                <button type="button" onClick={() => setDetailService(null)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              <p className="text-sm text-slate-600">
                {detailService.description || 'Aucune description renseignée.'}
              </p>
              <div className="grid grid-cols-3 gap-3 bg-slate-50 rounded-xl p-3 text-center">
                <div>
                  <p className="text-xs text-slate-500">Tarif</p>
                  <p className="font-bold text-slate-900 text-sm">
                    {detailService.price.toLocaleString('fr-FR')} FCFA
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Durée</p>
                  <p className="font-bold text-slate-900 text-sm">
                    {detailService.durationMinutes} min
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Revenus</p>
                  <p className="font-bold text-emerald-700 text-sm">
                    {(detailService.revenue || 0).toLocaleString('fr-FR')} FCFA
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-500">
                <strong>Horaires :</strong> {detailService.schedule}
              </p>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  disabled={!detailService.available}
                  onClick={() => {
                    const target = detailService;
                    setDetailService(null);
                    openBookModal(target);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-50"
                >
                  Réserver ce service
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = detailService;
                    setDetailService(null);
                    openEditService(target);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold"
                >
                  Modifier
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Réserver un Service */}
      {bookingService && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleBookService}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Réserver : {bookingService.name}
                </h3>
                <p className="text-xs text-blue-600 font-semibold">
                  {bookingService.price.toLocaleString('fr-FR')} FCFA / unité
                </p>
              </div>
              <button type="button" onClick={() => setBookingService(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Associer à une chambre / réservation (optionnel)
              </label>
              <select
                value={bookReservationId}
                onChange={(e) => setBookReservationId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">-- Client externe / sans chambre --</option>
                {activeReservations.map((r) => (
                  <option key={r._id} value={r._id}>
                    Ch. {r.roomNumber || 'N/A'} — {r.guestName} ({r.reference})
                  </option>
                ))}
              </select>
            </div>

            {!bookReservationId && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-600">
                  Client CRM ou nom libre
                </label>
                <select
                  value={bookGuestId}
                  onChange={(e) => setBookGuestId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">-- Choisir un client CRM --</option>
                  {guests.map((g) => (
                    <option key={g._id} value={g._id}>
                      {g.firstName} {g.lastName}
                    </option>
                  ))}
                </select>
                {!bookGuestId && (
                  <input
                    type="text"
                    value={bookGuestName}
                    onChange={(e) => setBookGuestName(e.target.value)}
                    placeholder="Ou saisir le nom du client..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={bookDate}
                  onChange={(e) => setBookDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Heure</label>
                <input
                  type="time"
                  value={bookTime}
                  onChange={(e) => setBookTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Qté</label>
                <input
                  type="number"
                  min={1}
                  value={bookQuantity}
                  onChange={(e) => setBookQuantity(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            {bookReservationId && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bookChargeInvoice}
                  onChange={(e) => setBookChargeInvoice(e.target.checked)}
                />
                Ajouter automatiquement le coût à la facture de la chambre
              </label>
            )}

            <textarea
              rows={2}
              value={bookNotes}
              onChange={(e) => setBookNotes(e.target.value)}
              placeholder="Notes ou préférences client..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-sm font-semibold text-slate-600">Total</span>
              <span className="text-lg font-bold text-slate-900">
                {(bookingService.price * Math.max(1, Number(bookQuantity) || 1)).toLocaleString('fr-FR')}{' '}
                FCFA
              </span>
            </div>

            <button
              type="submit"
              disabled={submittingBooking}
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
            >
              {submittingBooking ? 'Enregistrement...' : 'Confirmer la réservation'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
