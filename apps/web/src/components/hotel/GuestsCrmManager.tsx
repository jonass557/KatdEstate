import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BedDouble,
  CalendarCheck,
  CreditCard,
  Edit2,
  Eye,
  FileText,
  History,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Phone,
  Plus,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  StickyNote,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useSession } from '../../app/session';
import { apiRequest } from '../../lib/api-client';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Input } from '../ui/input';
import { useToast } from '../ui/toast';
import type { HotelEstablishmentRecord } from './EstablishmentsManager';
import type { HotelReservationFull } from './ReservationsManager';

export interface GuestNoteRecord {
  _id?: string;
  text: string;
  authorName: string;
  createdAt: string;
}

export interface HotelGuestCrmRecord {
  _id: string;
  establishmentId: string;
  firstName?: string | undefined;
  lastName?: string | undefined;
  fullName: string;
  email?: string | undefined;
  phone?: string | undefined;
  country?: string | undefined;
  city?: string | undefined;
  idType?: string | undefined;
  idNumber?: string | undefined;
  nationality?: string | undefined;
  photoUrl?: string | undefined;
  vip?: boolean | undefined;
  isAnonymized?: boolean | undefined;
  notes?: string | undefined;
  internalNotes?: GuestNoteRecord[] | undefined;
  staysCount?: number | undefined;
  totalSpent?: number | undefined;
  lastStayDate?: string | null | undefined;
  isRegular?: boolean | undefined;
  createdAt?: string | undefined;
}

interface GuestInvoiceItem {
  id: string;
  reservationId: string;
  reference: string;
  date: string;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  currency: string;
  status: 'PAID' | 'PARTIAL' | 'UNPAID';
}

interface GuestPaymentItem {
  _id: string;
  amount: number;
  currency: string;
  method: string;
  category: string;
  status: string;
  paidAt: string;
}

type ProfileTab = 'info' | 'reservations' | 'stays' | 'invoices' | 'payments' | 'notes';
type GuestFilter = 'ALL' | 'REGULAR' | 'VIP' | 'NEW' | 'ANONYMIZED';

const ACTIVE_ESTABLISHMENT_KEY = 'katdestate_active_hotel_establishment_id';

function localEstKey(email?: string) {
  return `katdestate_hotel_establishments_${(email || 'default').trim().toLowerCase()}`;
}
function localGuestsKey(email?: string) {
  return `katdestate_hotel_guests_${(email || 'default').trim().toLowerCase()}`;
}
function localResKey(email?: string) {
  return `katdestate_hotel_reservations_${(email || 'default').trim().toLowerCase()}`;
}

function readJson<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJson<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {}
}

async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 400;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        } else {
          resolve(String(reader.result || ''));
        }
      };
      img.onerror = () => resolve(String(reader.result || ''));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function GuestsCrmManager() {
  const { user, memberships } = useSession();
  const { toast } = useToast();
  const orgId = memberships?.[0]?.organizationId;
  const userRole = memberships?.[0]?.role || (user as any)?.platformRole || 'HOTEL_MANAGER';
  const canAccessIdentity = [
    'SUPER_ADMIN',
    'ADMIN',
    'OWNER',
    'HOTEL_MANAGER',
    'PROPERTY_MANAGER',
  ].includes(userRole);

  const [establishments, setEstablishments] = useState<HotelEstablishmentRecord[]>(() =>
    readJson<HotelEstablishmentRecord>(localEstKey(user?.email)),
  );
  const [activeEstablishmentId, setActiveEstablishmentId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(ACTIVE_ESTABLISHMENT_KEY) || '';
  });

  const [guests, setGuests] = useState<HotelGuestCrmRecord[]>(() =>
    readJson<HotelGuestCrmRecord>(localGuestsKey(user?.email)),
  );
  const [reservations, setReservations] = useState<HotelReservationFull[]>(() =>
    readJson<HotelReservationFull>(localResKey(user?.email)),
  );
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<GuestFilter>('ALL');

  // Create / Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HotelGuestCrmRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('Côte d’Ivoire');
  const [idType, setIdType] = useState('CNI');
  const [idNumber, setIdNumber] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [vip, setVip] = useState(false);
  const [notes, setNotes] = useState('');

  // Detail Profile Modal (6 tabs)
  const [detailGuest, setDetailGuest] = useState<HotelGuestCrmRecord | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>('info');
  const [detailReservations, setDetailReservations] = useState<HotelReservationFull[]>([]);
  const [detailStays, setDetailStays] = useState<HotelReservationFull[]>([]);
  const [detailInvoices, setDetailInvoices] = useState<GuestInvoiceItem[]>([]);
  const [detailPayments, setDetailPayments] = useState<GuestPaymentItem[]>([]);
  const [newNoteText, setNewNoteText] = useState('');

  const activeEst = useMemo(
    () =>
      establishments.find((e) => e._id === activeEstablishmentId) || establishments[0] || null,
    [establishments, activeEstablishmentId],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    let currentEstId = activeEstablishmentId;

    if (orgId) {
      try {
        const estRes = await apiRequest<HotelEstablishmentRecord[]>(
          `/organizations/${orgId}/establishments`,
        );
        if (Array.isArray(estRes) && estRes.length > 0) {
          setEstablishments(estRes);
          writeJson(localEstKey(user?.email), estRes);
          if (!currentEstId || !estRes.some((e) => e._id === currentEstId)) {
            currentEstId = estRes[0]!._id;
            setActiveEstablishmentId(currentEstId);
            localStorage.setItem(ACTIVE_ESTABLISHMENT_KEY, currentEstId);
          }
        }
      } catch {}

      if (currentEstId) {
        try {
          const [guestsRes, resData] = await Promise.all([
            apiRequest<HotelGuestCrmRecord[]>(
              `/organizations/${orgId}/guests?establishmentId=${currentEstId}`,
            ),
            apiRequest<HotelReservationFull[]>(
              `/organizations/${orgId}/reservations?establishmentId=${currentEstId}`,
            ),
          ]);
          if (Array.isArray(guestsRes)) {
            setGuests(guestsRes);
            writeJson(localGuestsKey(user?.email), guestsRes);
          }
          if (Array.isArray(resData)) {
            setReservations(resData);
            writeJson(localResKey(user?.email), resData);
          }
          setLoading(false);
          return;
        } catch {}
      }
    }

    const localEst = readJson<HotelEstablishmentRecord>(localEstKey(user?.email));
    setEstablishments(localEst);
    if (!currentEstId && localEst[0]) {
      currentEstId = localEst[0]._id;
      setActiveEstablishmentId(currentEstId);
    }
    setGuests(readJson<HotelGuestCrmRecord>(localGuestsKey(user?.email)));
    setReservations(readJson<HotelReservationFull>(localResKey(user?.email)));
    setLoading(false);
  }, [orgId, user?.email, activeEstablishmentId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Enrich guests locally if backend offline
  const enrichedGuests = useMemo(() => {
    const scoped = activeEst
      ? guests.filter((g) => !g.establishmentId || g.establishmentId === activeEst._id)
      : guests;

    return scoped.map((g) => {
      const gRes = reservations.filter(
        (r) => (r.guestId === g._id || r.guestName === g.fullName) && r.status !== 'CANCELLED',
      );
      const staysCount = g.staysCount ?? gRes.length;
      const totalSpent =
        g.totalSpent ?? gRes.reduce((s, r) => s + (r.paidAmount || r.totalAmount || 0), 0);
      const lastStayDate =
        g.lastStayDate ??
        (gRes[0] ? gRes[0].checkOutDate || gRes[0].checkInDate : null);
      const isRegular = g.isRegular ?? (staysCount >= 2 || Boolean(g.vip));
      return {
        ...g,
        staysCount,
        totalSpent,
        lastStayDate,
        isRegular,
      };
    });
  }, [guests, reservations, activeEst]);

  const stats = useMemo(() => {
    const now = new Date();
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      total: enrichedGuests.length,
      newClients: enrichedGuests.filter(
        (g) => !g.createdAt || new Date(g.createdAt) >= startMonth,
      ).length,
      regulars: enrichedGuests.filter((g) => g.isRegular).length,
      totalSpent: enrichedGuests.reduce((sum, g) => sum + (g.totalSpent || 0), 0),
    };
  }, [enrichedGuests]);

  const filteredGuests = useMemo(() => {
    const now = new Date();
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return enrichedGuests.filter((g) => {
      if (filterMode === 'REGULAR' && !g.isRegular) return false;
      if (filterMode === 'VIP' && !g.vip) return false;
      if (filterMode === 'NEW' && g.createdAt && new Date(g.createdAt) < startMonth) return false;
      if (filterMode === 'ANONYMIZED' && !g.isAnonymized) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const matches =
          g.fullName.toLowerCase().includes(q) ||
          (g.email || '').toLowerCase().includes(q) ||
          (g.phone || '').toLowerCase().includes(q) ||
          (g.city || '').toLowerCase().includes(q) ||
          (g.country || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [enrichedGuests, filterMode, search]);

  const openCreateForm = () => {
    setEditing(null);
    setFirstName('');
    setLastName('');
    setPhone('');
    setEmail('');
    setCity('');
    setCountry('Côte d’Ivoire');
    setIdType('CNI');
    setIdNumber('');
    setPhotoUrl('');
    setVip(false);
    setNotes('');
    setFormOpen(true);
  };

  const openEditForm = (g: HotelGuestCrmRecord) => {
    setEditing(g);
    const parts = g.fullName.split(' ');
    setFirstName(g.firstName || parts[0] || '');
    setLastName(g.lastName || parts.slice(1).join(' ') || '');
    setPhone(g.phone || '');
    setEmail(g.email || '');
    setCity(g.city || '');
    setCountry(g.country || 'Côte d’Ivoire');
    setIdType(g.idType || 'CNI');
    setIdNumber(g.idNumber || '');
    setPhotoUrl(g.photoUrl || '');
    setVip(Boolean(g.vip));
    setNotes(g.notes || '');
    setFormOpen(true);
  };

  const openGuestDetail = async (g: HotelGuestCrmRecord) => {
    setDetailGuest(g);
    setActiveTab('info');

    if (orgId) {
      try {
        const res = await apiRequest<{
          guest: HotelGuestCrmRecord;
          reservations: HotelReservationFull[];
          staysHistory: HotelReservationFull[];
          invoices: GuestInvoiceItem[];
          payments: GuestPaymentItem[];
        }>(`/organizations/${orgId}/guests/${g._id}`);
        if (res?.guest) {
          setDetailGuest(res.guest);
          setDetailReservations(res.reservations || []);
          setDetailStays(res.staysHistory || []);
          setDetailInvoices(res.invoices || []);
          setDetailPayments(res.payments || []);
          return;
        }
      } catch {}
    }

    // Local fallback
    const gRes = reservations.filter(
      (r) => r.guestId === g._id || r.guestName === g.fullName,
    );
    setDetailReservations(gRes);
    setDetailStays(gRes.filter((r) => ['CHECKED_IN', 'CHECKED_OUT'].includes(r.status)));
    setDetailInvoices(
      gRes
        .filter((r) => r.status !== 'CANCELLED')
        .map((r) => ({
          id: `INV-${r.reference || r._id.slice(-6).toUpperCase()}`,
          reservationId: r._id,
          reference: r.reference || r._id,
          date: r.checkInDate,
          totalAmount: r.totalAmount || 0,
          paidAmount: r.paidAmount || 0,
          balanceDue: r.balanceDue ?? Math.max(0, (r.totalAmount || 0) - (r.paidAmount || 0)),
          currency: r.currency || 'FCFA',
          status:
            (r.paidAmount || 0) >= (r.totalAmount || 0)
              ? 'PAID'
              : (r.paidAmount || 0) > 0
                ? 'PARTIAL'
                : 'UNPAID',
        })),
    );
    setDetailPayments(
      gRes
        .filter((r) => (r.paidAmount || 0) > 0)
        .map((r) => ({
          _id: `pay-${r._id}`,
          amount: r.paidAmount || 0,
          currency: r.currency || 'FCFA',
          method: 'MOBILE_MONEY',
          category: 'ROOM',
          status: 'PAID',
          paidAt: r.checkInDate,
        })),
    );
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEst) {
      toast({ title: 'Sélectionnez ou créez un établissement d’abord.', variant: 'error' });
      return;
    }
    const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
    if (!fullName) {
      toast({ title: 'Le prénom et le nom sont obligatoires.', variant: 'error' });
      return;
    }

    setSaving(true);
    const payload = {
      establishmentId: activeEst._id,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      fullName,
      phone: phone.trim(),
      email: email.trim().toLowerCase(),
      city: city.trim(),
      country: country.trim(),
      ...(canAccessIdentity ? { idType, idNumber: idNumber.trim() } : {}),
      photoUrl,
      vip,
      notes: notes.trim(),
    };

    try {
      let saved: HotelGuestCrmRecord | null = null;
      if (orgId) {
        try {
          if (editing) {
            saved = await apiRequest<HotelGuestCrmRecord>(
              `/organizations/${orgId}/guests/${editing._id}`,
              { method: 'PATCH', body: payload },
            );
          } else {
            saved = await apiRequest<HotelGuestCrmRecord>(`/organizations/${orgId}/guests`, {
              method: 'POST',
              body: payload,
            });
          }
        } catch {}
      }

      if (!saved) {
        saved = {
          _id: editing?._id || `guest-${Date.now()}`,
          ...payload,
          internalNotes: editing?.internalNotes || [],
          createdAt: editing?.createdAt || new Date().toISOString(),
        };
      }

      setGuests((prev) => {
        const next = editing
          ? prev.map((g) => (g._id === saved!._id ? saved! : g))
          : [saved!, ...prev];
        writeJson(localGuestsKey(user?.email), next);
        return next;
      });
      if (detailGuest?._id === saved._id) {
        setDetailGuest(saved);
      }
      toast({
        title: editing ? 'Fiche client mise à jour !' : 'Client ajouté au CRM !',
        variant: 'success',
      });
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailGuest || !newNoteText.trim()) return;
    const noteEntry: GuestNoteRecord = {
      text: newNoteText.trim(),
      authorName: user?.displayName || 'Réception',
      createdAt: new Date().toISOString(),
    };

    if (orgId) {
      try {
        await apiRequest(`/organizations/${orgId}/guests/${detailGuest._id}/notes`, {
          method: 'POST',
          body: { text: noteEntry.text, authorName: noteEntry.authorName },
        });
      } catch {}
    }

    const updatedNotes = [noteEntry, ...(detailGuest.internalNotes || [])];
    const updatedGuest = { ...detailGuest, internalNotes: updatedNotes };
    setDetailGuest(updatedGuest);
    setGuests((prev) => {
      const next = prev.map((g) => (g._id === detailGuest._id ? updatedGuest : g));
      writeJson(localGuestsKey(user?.email), next);
      return next;
    });
    setNewNoteText('');
    toast({ title: 'Note interne ajoutée.', variant: 'success' });
  };

  const handleDeleteOrAnonymize = async (g: HotelGuestCrmRecord, mode: 'auto' | 'anonymize') => {
    if (orgId) {
      try {
        const res = await apiRequest<{
          deleted: boolean;
          anonymized: boolean;
          guest?: HotelGuestCrmRecord;
        }>(`/organizations/${orgId}/guests/${g._id}?mode=${mode}`, {
          method: 'DELETE',
        });
        if (res?.anonymized && res.guest) {
          setGuests((prev) => {
            const next = prev.map((x) => (x._id === g._id ? res.guest! : x));
            writeJson(localGuestsKey(user?.email), next);
            return next;
          });
          if (detailGuest?._id === g._id) setDetailGuest(res.guest);
          toast({
            title: 'Données personnelles anonymisées (conformité RGPD)',
            description: 'L’historique comptable des séjours est conservé de façon anonyme.',
            variant: 'info',
          });
          return;
        }
      } catch {}
    }

    const hasHistory = reservations.some(
      (r) => r.guestId === g._id || r.guestName === g.fullName,
    );
    if (mode === 'anonymize' || hasHistory) {
      const anon: HotelGuestCrmRecord = {
        ...g,
        firstName: 'Anonymisé',
        lastName: '',
        fullName: `Client Anonymisé #${g._id.slice(-5).toUpperCase()}`,
        email: '',
        phone: '',
        idType: '',
        idNumber: '',
        city: '',
        country: '',
        photoUrl: '',
        isAnonymized: true,
      };
      setGuests((prev) => {
        const next = prev.map((x) => (x._id === g._id ? anon : x));
        writeJson(localGuestsKey(user?.email), next);
        return next;
      });
      if (detailGuest?._id === g._id) setDetailGuest(anon);
      toast({ title: 'Données client anonymisées.', variant: 'info' });
      return;
    }

    setGuests((prev) => {
      const next = prev.filter((x) => x._id !== g._id);
      writeJson(localGuestsKey(user?.email), next);
      return next;
    });
    if (detailGuest?._id === g._id) setDetailGuest(null);
    toast({ title: 'Client supprimé.', variant: 'info' });
  };

  return (
    <div className="rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xl bg-slate-50 dark:bg-slate-950 flex flex-col lg:flex-row min-h-[700px]">
      {/* Sidebar Bleu Nuit */}
      <aside className="w-full lg:w-60 bg-[#0B1E40] text-white flex flex-col justify-between p-5 shrink-0">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <div className="size-9 rounded-xl bg-white text-[#0B1E40] flex items-center justify-center font-black text-lg shadow">
              K
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight block leading-none">
                KadtEstate
              </span>
              <span className="text-[10px] text-blue-200/80 uppercase tracking-wider font-semibold">
                CRM Clients
              </span>
            </div>
          </div>

          <nav className="space-y-1 text-sm">
            <Link
              to="/hotel/overview"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <LayoutDashboard className="size-4 shrink-0" />
              <span>Vue générale</span>
            </Link>
            <Link
              to="/hotel/reservations"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <CalendarCheck className="size-4 shrink-0" />
              <span>Réservations</span>
            </Link>
            <Link
              to="/hotel/rooms"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <BedDouble className="size-4 shrink-0" />
              <span>Chambres</span>
            </Link>
            <Link
              to="/hotel/crm"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium bg-blue-600 text-white shadow-md shadow-blue-900/40"
            >
              <Users className="size-4 shrink-0" />
              <span>Clients</span>
            </Link>
            <Link
              to="/hotel/billing"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <Receipt className="size-4 shrink-0" />
              <span>Facturation</span>
            </Link>
            <Link
              to="/hotel/establishments"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <Settings className="size-4 shrink-0" />
              <span>Paramètres</span>
            </Link>
          </nav>
        </div>

        {establishments.length > 0 && (
          <div className="mt-6 pt-4 border-t border-white/15 space-y-2">
            <span className="text-[10px] uppercase tracking-wider font-bold text-blue-200/70 px-1 block">
              Établissement actif
            </span>
            <select
              value={activeEst?._id || ''}
              onChange={(e) => {
                setActiveEstablishmentId(e.target.value);
                localStorage.setItem(ACTIVE_ESTABLISHMENT_KEY, e.target.value);
              }}
              className="w-full h-9 rounded-xl bg-white/10 border border-white/20 px-2.5 text-xs font-semibold text-white"
            >
              {establishments.map((est) => (
                <option key={est._id} value={est._id} className="text-slate-900">
                  {est.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-950">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              Gestion des clients
            </h2>
            <p className="text-xs text-slate-500">
              CRM Hôtelier • {activeEst?.name || 'Sélectionnez un établissement'}
            </p>
          </div>

          <Button
            onClick={openCreateForm}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-blue-600/20 gap-1.5"
          >
            <Plus className="size-4" />
            <span>Ajouter un client</span>
          </Button>
        </header>

        <div className="p-6 space-y-5 flex-1 overflow-y-auto">
          {/* Search & Filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un client (nom, email, téléphone, ville)..."
                className="pl-9 bg-white dark:bg-slate-900 rounded-xl"
              />
            </div>

            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as GuestFilter)}
              className="h-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs font-semibold"
            >
              <option value="ALL">Tous les clients</option>
              <option value="REGULAR">Clients fidèles / réguliers</option>
              <option value="VIP">VIP</option>
              <option value="NEW">Nouveaux ce mois</option>
              <option value="ANONYMIZED">Anonymisés</option>
            </select>
          </div>

          {/* 4 Cartes Statistiques (fidèles à l'image) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-full bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
                  <Users className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.total}</p>
                  <p className="text-xs text-slate-500 mt-1">Total clients</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/70">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                  <UserCheck className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.newClients}</p>
                  <p className="text-xs text-slate-500 mt-1">Nouveaux ce mois</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-orange-50/50 dark:bg-orange-950/20 border-orange-200/70">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-full bg-orange-500/15 text-orange-600 flex items-center justify-center shrink-0">
                  <Award className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.regulars}</p>
                  <p className="text-xs text-slate-500 mt-1">Fidèles / Réguliers</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/70">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-full bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <CreditCard className="size-5" />
                </div>
                <div>
                  <p className="text-lg font-black leading-none truncate">
                    {stats.totalSpent.toLocaleString('fr-FR')}{' '}
                    <span className="text-[11px] font-semibold text-slate-500">
                      {activeEst?.currency || 'FCFA'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Dépenses cumulées</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Tableau avec Avatars */}
          <Card className="overflow-hidden bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
            {loading && enrichedGuests.length === 0 ? (
              <div className="p-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="size-5 animate-spin text-blue-600" /> Chargement du CRM...
              </div>
            ) : filteredGuests.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <Users className="size-10 text-blue-600 mx-auto" />
                <h3 className="text-base font-bold">Aucun client trouvé</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Ajoutez votre premier client ou créez une réservation pour alimenter automatiquement le CRM.
                </p>
                <Button onClick={openCreateForm} className="bg-blue-600 text-white text-xs font-bold">
                  <Plus className="size-4 mr-1" /> Ajouter un client
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="p-3">Client</th>
                      <th className="p-3">Téléphone</th>
                      <th className="p-3">Email</th>
                      <th className="p-3">Séjours</th>
                      <th className="p-3">Dernier séjour</th>
                      <th className="p-3">Dépenses cumulées</th>
                      <th className="p-3">Statut</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredGuests.map((g) => (
                      <tr
                        key={g._id}
                        onClick={() => void openGuestDetail(g)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            {g.photoUrl ? (
                              <img
                                src={g.photoUrl}
                                alt={g.fullName}
                                className="size-9 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="size-9 rounded-full bg-blue-600/15 text-blue-600 font-extrabold flex items-center justify-center shrink-0">
                                {g.fullName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <p className="font-bold text-slate-900 dark:text-white">{g.fullName}</p>
                              <p className="text-[10px] text-slate-400">
                                {[g.city, g.country].filter(Boolean).join(', ') || '—'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="p-3">{g.phone || '—'}</td>
                        <td className="p-3 text-slate-500">{g.email || '—'}</td>
                        <td className="p-3 font-bold">{g.staysCount ?? 0}</td>
                        <td className="p-3">
                          {g.lastStayDate
                            ? new Date(g.lastStayDate).toLocaleDateString('fr-FR')
                            : '—'}
                        </td>
                        <td className="p-3 font-bold text-emerald-600">
                          {(g.totalSpent ?? 0).toLocaleString('fr-FR')}{' '}
                          {activeEst?.currency || 'FCFA'}
                        </td>
                        <td className="p-3">
                          {g.isAnonymized ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                              Anonymisé
                            </span>
                          ) : g.vip ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-700">
                              VIP
                            </span>
                          ) : g.isRegular ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-700">
                              Fidèle
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-700">
                              Standard
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              title="Ouvrir la fiche"
                              onClick={() => void openGuestDetail(g)}
                              className="h-7 px-2"
                            >
                              <Eye className="size-3.5" />
                            </Button>
                            {!g.isAnonymized && (
                              <Button
                                size="sm"
                                variant="outline"
                                title="Modifier"
                                onClick={() => openEditForm(g)}
                                className="h-7 px-2 text-blue-600"
                              >
                                <Edit2 className="size-3.5" />
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              title="Supprimer / Anonymiser"
                              onClick={() => void handleDeleteOrAnonymize(g, 'auto')}
                              className="h-7 px-2 text-rose-600"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Fiche Client Détaillée avec les 6 Onglets Obligatoires */}
      {detailGuest && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-4xl w-full p-6 sm:p-8 space-y-5 shadow-2xl relative max-h-[92vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setDetailGuest(null)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            {/* Header Profil Client */}
            <div className="flex flex-wrap items-center justify-between gap-4 pr-8">
              <div className="flex items-center gap-4">
                {detailGuest.photoUrl ? (
                  <img
                    src={detailGuest.photoUrl}
                    alt={detailGuest.fullName}
                    className="size-16 rounded-2xl object-cover border-2 border-blue-500/30"
                  />
                ) : (
                  <div className="size-16 rounded-2xl bg-blue-600 text-white font-black text-xl flex items-center justify-center">
                    {detailGuest.fullName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl font-extrabold">{detailGuest.fullName}</h3>
                    {detailGuest.isRegular && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-600">
                        Client Fidèle
                      </span>
                    )}
                    {detailGuest.vip && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-600">
                        VIP
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    {[detailGuest.city, detailGuest.country].filter(Boolean).join(', ') || 'Localisation non renseignée'}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-[11px] text-slate-400 block">Dépenses cumulées</span>
                <strong className="text-xl font-black text-emerald-600">
                  {(detailGuest.totalSpent ?? 0).toLocaleString('fr-FR')} {activeEst?.currency || 'FCFA'}
                </strong>
              </div>
            </div>

            {/* 6 Onglets Obligatoires */}
            <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs">
              {(
                [
                  ['info', 'Informations générales', Users],
                  ['reservations', `Réservations (${detailReservations.length})`, CalendarCheck],
                  ['stays', `Historique des séjours (${detailStays.length})`, History],
                  ['invoices', `Factures (${detailInvoices.length})`, FileText],
                  ['payments', `Paiements (${detailPayments.length})`, CreditCard],
                  ['notes', `Notes (${detailGuest.internalNotes?.length || 0})`, StickyNote],
                ] as const
              ).map(([tabKey, label, IconComp]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold transition-all ${
                    activeTab === tabKey
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <IconComp className="size-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Onglet 1 : Informations générales */}
            {activeTab === 'info' && (
              <div className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 space-y-2">
                    <p className="font-bold text-slate-500 uppercase text-[10px]">Coordonnées</p>
                    <p className="flex items-center gap-2">
                      <Phone className="size-3.5 text-blue-600" /> {detailGuest.phone || '—'}
                    </p>
                    <p className="flex items-center gap-2">
                      <Mail className="size-3.5 text-blue-600" /> {detailGuest.email || '—'}
                    </p>
                    <p className="flex items-center gap-2">
                      <MapPin className="size-3.5 text-blue-600" />{' '}
                      {[detailGuest.city, detailGuest.country].filter(Boolean).join(', ') || '—'}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 space-y-2">
                    <p className="font-bold text-slate-500 uppercase text-[10px] flex items-center gap-1">
                      <Lock className="size-3 text-amber-600" /> Identité & Confidentialité
                    </p>
                    {canAccessIdentity ? (
                      <>
                        <p>Type de pièce : <strong>{detailGuest.idType || '—'}</strong></p>
                        <p>Numéro : <strong className="font-mono">{detailGuest.idNumber || '—'}</strong></p>
                      </>
                    ) : (
                      <p className="text-amber-600 flex items-center gap-1.5">
                        <ShieldAlert className="size-4" />
                        Accès restreint aux pièces d’identité selon vos permissions.
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  {!detailGuest.isAnonymized && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditForm(detailGuest)}
                      className="gap-1.5 text-xs"
                    >
                      <Edit2 className="size-3.5" /> Modifier la fiche
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleDeleteOrAnonymize(detailGuest, 'anonymize')}
                    className="gap-1.5 text-xs text-amber-600"
                  >
                    <ShieldAlert className="size-3.5" /> Anonymiser (RGPD)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleDeleteOrAnonymize(detailGuest, 'auto')}
                    className="gap-1.5 text-xs text-rose-600"
                  >
                    <Trash2 className="size-3.5" /> Supprimer
                  </Button>
                </div>
              </div>
            )}

            {/* Onglet 2 : Réservations */}
            {activeTab === 'reservations' && (
              <div className="space-y-2">
                {detailReservations.length === 0 ? (
                  <p className="text-xs text-slate-400 p-6 text-center">Aucune réservation.</p>
                ) : (
                  detailReservations.map((r) => (
                    <div key={r._id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                      <div>
                        <p className="font-bold">{r.reference || r._id} • Ch. {r.roomNumber || '—'}</p>
                        <p className="text-[11px] text-slate-500">
                          {new Date(r.checkInDate).toLocaleDateString('fr-FR')} → {new Date(r.checkOutDate).toLocaleDateString('fr-FR')}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-emerald-600">{r.totalAmount.toLocaleString('fr-FR')} {r.currency}</p>
                        <span className="text-[10px] font-semibold text-slate-400">{r.status}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Onglet 3 : Historique des séjours */}
            {activeTab === 'stays' && (
              <div className="space-y-2">
                {detailStays.length === 0 ? (
                  <p className="text-xs text-slate-400 p-6 text-center">Aucun séjour effectué pour le moment.</p>
                ) : (
                  detailStays.map((s) => (
                    <div key={s._id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                      <div>
                        <p className="font-bold">Chambre {s.roomNumber || '—'} ({s.nights} nuit(s))</p>
                        <p className="text-[11px] text-slate-500">
                          Du {new Date(s.checkInDate).toLocaleDateString('fr-FR')} au {new Date(s.checkOutDate).toLocaleDateString('fr-FR')}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-600">
                        {s.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Onglet 4 : Factures */}
            {activeTab === 'invoices' && (
              <div className="space-y-2">
                {detailInvoices.length === 0 ? (
                  <p className="text-xs text-slate-400 p-6 text-center">Aucune facture disponible.</p>
                ) : (
                  detailInvoices.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                      <div>
                        <p className="font-mono font-bold text-blue-600">{inv.id}</p>
                        <p className="text-[11px] text-slate-500">
                          Réf. {inv.reference} • {new Date(inv.date).toLocaleDateString('fr-FR')}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold">{inv.totalAmount.toLocaleString('fr-FR')} {inv.currency}</p>
                        <span className="text-[10px] font-bold text-emerald-600">{inv.status}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Onglet 5 : Paiements */}
            {activeTab === 'payments' && (
              <div className="space-y-2">
                {detailPayments.length === 0 ? (
                  <p className="text-xs text-slate-400 p-6 text-center">Aucun paiement enregistré.</p>
                ) : (
                  detailPayments.map((p) => (
                    <div key={p._id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                      <div>
                        <p className="font-bold">{p.method} ({p.category})</p>
                        <p className="text-[11px] text-slate-500">
                          {new Date(p.paidAt).toLocaleDateString('fr-FR')}
                        </p>
                      </div>
                      <p className="font-bold text-emerald-600">
                        +{p.amount.toLocaleString('fr-FR')} {p.currency}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Onglet 6 : Notes internes */}
            {activeTab === 'notes' && (
              <div className="space-y-3">
                <form onSubmit={handleAddInternalNote} className="flex gap-2">
                  <Input
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    placeholder="Ajouter une note interne (préférences, remarques...)"
                    className="text-xs"
                  />
                  <Button type="submit" size="sm" className="bg-blue-600 text-white font-bold">
                    Ajouter
                  </Button>
                </form>

                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {(detailGuest.internalNotes || []).length === 0 ? (
                    <p className="text-xs text-slate-400 p-4 text-center">Aucune note interne.</p>
                  ) : (
                    (detailGuest.internalNotes || []).map((n, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                        <div className="flex justify-between font-bold">
                          <span>{n.authorName}</span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(n.createdAt).toLocaleString('fr-FR')}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-600 dark:text-slate-300">{n.text}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Ajouter / Modifier un Client */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitForm}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full p-6 sm:p-8 space-y-5 shadow-2xl relative max-h-[92vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            <h3 className="text-xl font-extrabold flex items-center gap-2">
              <Users className="size-5 text-blue-600" />
              {editing ? `Modifier : ${editing.fullName}` : 'Ajouter un client'}
            </h3>

            {/* Photo de profil */}
            <div className="flex items-center gap-4">
              {photoUrl ? (
                <img src={photoUrl} alt="Avatar" className="size-16 rounded-2xl object-cover border" />
              ) : (
                <div className="size-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                  <ImagePlus className="size-6" />
                </div>
              )}
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold">
                <ImagePlus className="size-3.5" />
                <span>Photo de profil</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setPhotoUrl(await compressAvatarFile(f));
                  }}
                />
              </label>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block space-y-1 text-xs font-semibold">
                <span>Prénom *</span>
                <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
              </label>
              <label className="block space-y-1 text-xs font-semibold">
                <span>Nom *</span>
                <Input value={lastName} onChange={(e) => setLastName(e.target.value)} required />
              </label>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block space-y-1 text-xs font-semibold">
                <span>Téléphone</span>
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+225 07..." />
              </label>
              <label className="block space-y-1 text-xs font-semibold">
                <span>Email</span>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block space-y-1 text-xs font-semibold">
                <span>Ville</span>
                <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Abidjan" />
              </label>
              <label className="block space-y-1 text-xs font-semibold">
                <span>Pays</span>
                <Input value={country} onChange={(e) => setCountry(e.target.value)} />
              </label>
            </div>

            {canAccessIdentity && (
              <div className="grid sm:grid-cols-2 gap-4 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <label className="block space-y-1 text-xs font-semibold">
                  <span>Type de pièce d’identité</span>
                  <select
                    value={idType}
                    onChange={(e) => setIdType(e.target.value)}
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-semibold"
                  >
                    <option value="CNI">CNI</option>
                    <option value="PASSPORT">Passeport</option>
                    <option value="RESIDENCE_CARD">Carte de séjour</option>
                    <option value="DRIVER_LICENSE">Permis de conduire</option>
                  </select>
                </label>
                <label className="block space-y-1 text-xs font-semibold">
                  <span>Numéro de pièce</span>
                  <Input value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
                </label>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={vip}
                onChange={(e) => setVip(e.target.checked)}
                className="rounded"
              />
              <span>Marquer comme client VIP / Régulier</span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={saving} className="bg-blue-600 text-white font-bold">
                {saving ? 'Enregistrement...' : editing ? 'Mettre à jour' : 'Créer le client'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
