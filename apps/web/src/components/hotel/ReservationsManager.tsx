import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  Eye,
  History,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Plus,
  Receipt,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useSession } from '../../app/session';
import { apiRequest } from '../../lib/api-client';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Input } from '../ui/input';
import { useToast } from '../ui/toast';
import type { HotelEstablishmentRecord } from './EstablishmentsManager';
import type { HotelRoomRecord } from './RoomsManager';

export type ReservationStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'CHECKED_OUT'
  | 'CANCELLED';

export type CalendarViewMode = 'day' | 'week' | 'month' | 'timeline';

export interface HotelGuestRecord {
  _id: string;
  establishmentId: string;
  fullName: string;
  email?: string;
  phone?: string;
  vip?: boolean;
}

export interface ReservationServiceLine {
  name: string;
  price: number;
  quantity: number;
}

export interface ReservationHistoryEntry {
  action: string;
  details: string;
  actorName: string;
  at: string;
}

export interface HotelReservationFull {
  _id: string;
  establishmentId: string;
  reference?: string;
  roomId: string;
  roomNumber?: string | undefined;
  guestId?: string | undefined;
  guestName: string;
  guestEmail?: string | undefined;
  guestPhone?: string | undefined;
  source?: 'DIRECT' | 'OTA' | 'CORPORATE' | 'WALK_IN' | undefined;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomSubtotal?: number | undefined;
  services?: ReservationServiceLine[] | undefined;
  servicesTotal?: number | undefined;
  discountAmount?: number | undefined;
  discountReason?: string | undefined;
  totalAmount: number;
  depositAmount?: number | undefined;
  paidAmount?: number | undefined;
  balanceDue?: number | undefined;
  currency: string;
  notes?: string | undefined;
  confirmationEmailSentAt?: string | undefined;
  history?: ReservationHistoryEntry[] | undefined;
  status: ReservationStatus;
}

const RESERVATION_STATUS_META: Record<
  ReservationStatus,
  { label: string; badgeClass: string; barClass: string }
> = {
  CONFIRMED: {
    label: 'Confirmée',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    barClass: 'bg-emerald-500 text-white',
  },
  PENDING: {
    label: 'En attente',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    barClass: 'bg-amber-500 text-slate-950',
  },
  CHECKED_IN: {
    label: 'Arrivé (Check-In)',
    badgeClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
    barClass: 'bg-blue-600 text-white',
  },
  CHECKED_OUT: {
    label: 'Départ (Check-Out)',
    badgeClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    barClass: 'bg-slate-600 text-white',
  },
  CANCELLED: {
    label: 'Annulée',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    barClass: 'bg-rose-500/80 text-white line-through',
  },
};

const QUICK_SERVICES: Array<{ name: string; price: number }> = [
  { name: 'Petit-déjeuner', price: 7500 },
  { name: 'Navette aéroport', price: 20000 },
  { name: 'Accès Spa & Piscine', price: 15000 },
  { name: 'Blanchisserie', price: 5000 },
  { name: 'Lit supplémentaire', price: 12000 },
];

const ACTIVE_ESTABLISHMENT_KEY = 'katdestate_active_hotel_establishment_id';

function localEstKey(email?: string) {
  return `katdestate_hotel_establishments_${(email || 'default').trim().toLowerCase()}`;
}
function localRoomsKey(email?: string) {
  return `katdestate_hotel_rooms_${(email || 'default').trim().toLowerCase()}`;
}
function localResKey(email?: string) {
  return `katdestate_hotel_reservations_${(email || 'default').trim().toLowerCase()}`;
}
function localGuestsKey(email?: string) {
  return `katdestate_hotel_guests_${(email || 'default').trim().toLowerCase()}`;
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

function generateLocalRef(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RES-${ymd}-${rand}`;
}

function toDayIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ReservationsManager() {
  const { user, memberships } = useSession();
  const { toast } = useToast();
  const orgId = memberships?.[0]?.organizationId;

  const [establishments, setEstablishments] = useState<HotelEstablishmentRecord[]>(() =>
    readJson<HotelEstablishmentRecord>(localEstKey(user?.email)),
  );
  const [activeEstablishmentId, setActiveEstablishmentId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(ACTIVE_ESTABLISHMENT_KEY) || '';
  });

  const [rooms, setRooms] = useState<HotelRoomRecord[]>(() =>
    readJson<HotelRoomRecord>(localRoomsKey(user?.email)),
  );
  const [guests, setGuests] = useState<HotelGuestRecord[]>(() =>
    readJson<HotelGuestRecord>(localGuestsKey(user?.email)),
  );
  const [reservations, setReservations] = useState<HotelReservationFull[]>(() =>
    readJson<HotelReservationFull>(localResKey(user?.email)),
  );

  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  // Calendar state
  const [calendarMode, setCalendarMode] = useState<CalendarViewMode>('timeline');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HotelReservationFull | null>(null);
  const [saving, setSaving] = useState(false);

  const [guestMode, setGuestMode] = useState<'EXISTING' | 'NEW'>('NEW');
  const [selectedGuestId, setSelectedGuestId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [roomId, setRoomId] = useState('');
  const [source, setSource] = useState<'DIRECT' | 'OTA' | 'CORPORATE' | 'WALK_IN'>('DIRECT');
  const [checkInDate, setCheckInDate] = useState(() => toDayIso(new Date()));
  const [checkOutDate, setCheckOutDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return toDayIso(d);
  });
  const [services, setServices] = useState<ReservationServiceLine[]>([]);
  const [customServiceName, setCustomServiceName] = useState('');
  const [customServicePrice, setCustomServicePrice] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [discountReason, setDiscountReason] = useState('');
  const [depositAmount, setDepositAmount] = useState(0);
  const [depositMethod, setDepositMethod] = useState<'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK_TRANSFER'>('MOBILE_MONEY');
  const [notes, setNotes] = useState('');
  const [sendEmailOnSave, setSendEmailOnSave] = useState(false);

  // Detail modal
  const [detailTarget, setDetailTarget] = useState<HotelReservationFull | null>(null);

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
          const [resData, roomsData, guestsData] = await Promise.all([
            apiRequest<HotelReservationFull[]>(
              `/organizations/${orgId}/reservations?establishmentId=${currentEstId}`,
            ),
            apiRequest<HotelRoomRecord[]>(
              `/organizations/${orgId}/rooms?establishmentId=${currentEstId}`,
            ),
            apiRequest<HotelGuestRecord[]>(
              `/organizations/${orgId}/guests?establishmentId=${currentEstId}`,
            ),
          ]);
          if (Array.isArray(resData)) {
            setReservations(resData);
            writeJson(localResKey(user?.email), resData);
          }
          if (Array.isArray(roomsData)) {
            setRooms(roomsData);
            writeJson(localRoomsKey(user?.email), roomsData);
          }
          if (Array.isArray(guestsData)) {
            setGuests(guestsData);
            writeJson(localGuestsKey(user?.email), guestsData);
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
    setRooms(readJson<HotelRoomRecord>(localRoomsKey(user?.email)));
    setGuests(readJson<HotelGuestRecord>(localGuestsKey(user?.email)));
    setReservations(readJson<HotelReservationFull>(localResKey(user?.email)));
    setLoading(false);
  }, [orgId, user?.email, activeEstablishmentId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const scopedRooms = useMemo(() => {
    if (!activeEst) return rooms;
    return rooms.filter((r) => !r.establishmentId || r.establishmentId === activeEst._id);
  }, [rooms, activeEst]);

  const scopedGuests = useMemo(() => {
    if (!activeEst) return guests;
    return guests.filter((g) => !g.establishmentId || g.establishmentId === activeEst._id);
  }, [guests, activeEst]);

  const scopedReservations = useMemo(() => {
    if (!activeEst) return reservations;
    return reservations.filter((r) => !r.establishmentId || r.establishmentId === activeEst._id);
  }, [reservations, activeEst]);

  const stats = useMemo(() => {
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return scopedReservations.reduce(
      (acc, r) => {
        acc.total += 1;
        if (r.status === 'CONFIRMED' || r.status === 'CHECKED_IN') acc.confirmed += 1;
        else if (r.status === 'PENDING') acc.pending += 1;
        else if (r.status === 'CANCELLED') acc.cancelled += 1;
        const cIn = new Date(r.checkInDate);
        if (r.status !== 'CANCELLED' && cIn >= startToday && cIn <= endToday) {
          acc.arrivalsToday += 1;
        }
        return acc;
      },
      { total: 0, confirmed: 0, pending: 0, cancelled: 0, arrivalsToday: 0 },
    );
  }, [scopedReservations]);

  const filteredReservations = useMemo(() => {
    return scopedReservations.filter((r) => {
      if (filterStatus !== 'ALL' && r.status !== filterStatus) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const matches =
          r.guestName.toLowerCase().includes(q) ||
          (r.reference || '').toLowerCase().includes(q) ||
          (r.roomNumber || '').toLowerCase().includes(q) ||
          (r.guestPhone || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [scopedReservations, filterStatus, search]);

  // Pricing computation for form
  const selectedRoomObj = useMemo(
    () => scopedRooms.find((r) => r._id === roomId) || null,
    [scopedRooms, roomId],
  );
  const nightsCount = useMemo(() => {
    const cIn = new Date(checkInDate);
    const cOut = new Date(checkOutDate);
    if (Number.isNaN(cIn.getTime()) || Number.isNaN(cOut.getTime()) || cOut <= cIn) return 1;
    return Math.max(1, Math.ceil((cOut.getTime() - cIn.getTime()) / (1000 * 60 * 60 * 24)));
  }, [checkInDate, checkOutDate]);
  const roomSubtotal = nightsCount * (selectedRoomObj?.pricePerNight || 0);
  const servicesTotal = services.reduce((sum, s) => sum + s.price * s.quantity, 0);
  const computedTotal = Math.max(0, roomSubtotal + servicesTotal - (Number(discountAmount) || 0));
  const computedBalance = Math.max(0, computedTotal - (Number(depositAmount) || 0));
  const currency = selectedRoomObj?.currency || activeEst?.currency || 'FCFA';

  // Calendar days calculation
  const calendarDays = useMemo(() => {
    const base = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate());
    if (calendarMode === 'day') {
      return [base];
    }
    if (calendarMode === 'week' || calendarMode === 'timeline') {
      const start = new Date(base);
      const dayOfWeek = start.getDay();
      const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      start.setDate(start.getDate() + diff);
      return Array.from({ length: calendarMode === 'timeline' ? 14 : 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return d;
      });
    }
    // Month
    const year = base.getFullYear();
    const month = base.getMonth();
    const lastDay = new Date(year, month + 1, 0).getDate();
    return Array.from({ length: lastDay }, (_, i) => new Date(year, month, i + 1));
  }, [anchorDate, calendarMode]);

  const shiftCalendar = (dir: -1 | 1) => {
    const next = new Date(anchorDate);
    if (calendarMode === 'day') next.setDate(next.getDate() + dir);
    else if (calendarMode === 'week' || calendarMode === 'timeline') next.setDate(next.getDate() + dir * 7);
    else next.setMonth(next.getMonth() + dir);
    setAnchorDate(next);
  };

  const openCreateForm = () => {
    setEditing(null);
    setGuestMode(scopedGuests.length > 0 ? 'EXISTING' : 'NEW');
    setSelectedGuestId(scopedGuests[0]?._id || '');
    setGuestName(scopedGuests[0]?.fullName || '');
    setGuestEmail(scopedGuests[0]?.email || '');
    setGuestPhone(scopedGuests[0]?.phone || '');
    setRoomId(scopedRooms[0]?._id || '');
    setSource('DIRECT');
    setCheckInDate(toDayIso(new Date()));
    const d2 = new Date();
    d2.setDate(d2.getDate() + 2);
    setCheckOutDate(toDayIso(d2));
    setServices([]);
    setDiscountAmount(0);
    setDiscountReason('');
    setDepositAmount(0);
    setNotes('');
    setSendEmailOnSave(false);
    setFormOpen(true);
  };

  const openEditForm = (res: HotelReservationFull) => {
    setEditing(res);
    setGuestMode(res.guestId ? 'EXISTING' : 'NEW');
    setSelectedGuestId(res.guestId || '');
    setGuestName(res.guestName);
    setGuestEmail(res.guestEmail || '');
    setGuestPhone(res.guestPhone || '');
    setRoomId(res.roomId);
    setSource(res.source || 'DIRECT');
    setCheckInDate(res.checkInDate.slice(0, 10));
    setCheckOutDate(res.checkOutDate.slice(0, 10));
    setServices(res.services || []);
    setDiscountAmount(res.discountAmount || 0);
    setDiscountReason(res.discountReason || '');
    setDepositAmount(res.depositAmount ?? res.paidAmount ?? 0);
    setNotes(res.notes || '');
    setSendEmailOnSave(false);
    setFormOpen(true);
  };

  const handleSubmitReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEst) {
      toast({ title: 'Veuillez d’abord sélectionner ou créer un établissement.', variant: 'error' });
      return;
    }
    if (!roomId) {
      toast({ title: 'Veuillez sélectionner une chambre.', variant: 'error' });
      return;
    }
    const finalGuestName =
      guestMode === 'EXISTING'
        ? scopedGuests.find((g) => g._id === selectedGuestId)?.fullName || guestName
        : guestName;
    if (!finalGuestName.trim()) {
      toast({ title: 'Veuillez indiquer le nom du client.', variant: 'error' });
      return;
    }

    const cIn = new Date(checkInDate);
    const cOut = new Date(checkOutDate);
    if (cOut <= cIn) {
      toast({ title: 'La date de départ doit être après la date d’arrivée.', variant: 'error' });
      return;
    }

    // Vérification locale anti-double réservation
    const overlap = scopedReservations.find(
      (r) =>
        r._id !== editing?._id &&
        r.roomId === roomId &&
        ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(r.status) &&
        new Date(r.checkInDate) < cOut &&
        new Date(r.checkOutDate) > cIn,
    );
    if (overlap) {
      toast({
        title: 'Double réservation bloquée',
        description: `Cette chambre est déjà attribuée à ${overlap.guestName} (${overlap.reference || ''}) sur cette période.`,
        variant: 'error',
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        establishmentId: activeEst._id,
        roomId,
        guestId: guestMode === 'EXISTING' && selectedGuestId ? selectedGuestId : undefined,
        guestName: finalGuestName.trim(),
        guestEmail:
          guestMode === 'EXISTING'
            ? scopedGuests.find((g) => g._id === selectedGuestId)?.email || guestEmail
            : guestEmail,
        guestPhone:
          guestMode === 'EXISTING'
            ? scopedGuests.find((g) => g._id === selectedGuestId)?.phone || guestPhone
            : guestPhone,
        source,
        checkInDate,
        checkOutDate,
        services,
        discountAmount: Number(discountAmount) || 0,
        discountReason: discountReason.trim(),
        depositAmount: Number(depositAmount) || 0,
        depositMethod,
        notes: notes.trim(),
      };

      let saved: HotelReservationFull | null = null;
      if (orgId) {
        try {
          if (editing) {
            saved = await apiRequest<HotelReservationFull>(
              `/organizations/${orgId}/reservations/${editing._id}`,
              { method: 'PATCH', body: payload },
            );
          } else {
            saved = await apiRequest<HotelReservationFull>(
              `/organizations/${orgId}/reservations`,
              { method: 'POST', body: payload },
            );
          }
          if (saved && sendEmailOnSave && payload.guestEmail) {
            await apiRequest(`/organizations/${orgId}/reservations/${saved._id}/send-confirmation`, {
              method: 'POST',
              body: { email: payload.guestEmail },
            });
          }
        } catch (err: any) {
          if (err?.status === 409 || err?.status === 422) {
            toast({ title: 'Réservation refusée', description: err.message, variant: 'error' });
            setSaving(false);
            return;
          }
        }
      }

      if (!saved) {
        const ref = editing?.reference || generateLocalRef();
        const nowIso = new Date().toISOString();
        saved = {
          _id: editing?._id || `res-${Date.now()}`,
          establishmentId: activeEst._id,
          reference: ref,
          roomId,
          roomNumber: selectedRoomObj?.roomNumber || '',
          guestId: payload.guestId,
          guestName: payload.guestName,
          guestEmail: payload.guestEmail,
          guestPhone: payload.guestPhone,
          source,
          checkInDate,
          checkOutDate,
          nights: nightsCount,
          roomSubtotal,
          services,
          servicesTotal,
          discountAmount: payload.discountAmount,
          discountReason: payload.discountReason,
          totalAmount: computedTotal,
          depositAmount: payload.depositAmount,
          paidAmount: payload.depositAmount,
          balanceDue: computedBalance,
          currency,
          notes: payload.notes,
          confirmationEmailSentAt: sendEmailOnSave ? nowIso : editing?.confirmationEmailSentAt,
          history: [
            ...(editing?.history || []),
            {
              action: editing ? 'MODIFICATION' : 'CREATION',
              details: `Référence ${ref} • ${nightsCount} nuit(s) • Total ${computedTotal} ${currency}`,
              actorName: user?.displayName || 'Gestionnaire',
              at: nowIso,
            },
          ],
          status: editing?.status || 'CONFIRMED',
        };
      }

      setReservations((prev) => {
        const next = editing
          ? prev.map((r) => (r._id === saved!._id ? saved! : r))
          : [saved!, ...prev];
        writeJson(localResKey(user?.email), next);
        return next;
      });

      if (guestMode === 'NEW' && payload.guestName) {
        setGuests((prev) => {
          if (prev.some((g) => g.fullName.toLowerCase() === payload.guestName.toLowerCase())) {
            return prev;
          }
          const next = [
            {
              _id: saved?.guestId || `guest-${Date.now()}`,
              establishmentId: activeEst._id,
              fullName: payload.guestName,
              email: payload.guestEmail,
              phone: payload.guestPhone,
            },
            ...prev,
          ];
          writeJson(localGuestsKey(user?.email), next);
          return next;
        });
      }

      toast({
        title: editing
          ? `Réservation ${saved?.reference || ''} mise à jour !`
          : `Réservation ${saved?.reference || ''} créée !`,
        description: sendEmailOnSave && payload.guestEmail ? `Confirmation envoyée à ${payload.guestEmail}` : undefined,
        variant: 'success',
      });
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleReservationAction = async (
    res: HotelReservationFull,
    action: 'cancel' | 'check-in' | 'check-out' | 'send-confirmation',
  ) => {
    if (orgId) {
      try {
        await apiRequest(`/organizations/${orgId}/reservations/${res._id}/${action}`, {
          method: 'POST',
          body: action === 'send-confirmation' ? { email: res.guestEmail } : {},
        });
      } catch (err: any) {
        if (err?.status >= 400) {
          toast({ title: err.message || 'Erreur lors de l’opération', variant: 'error' });
          return;
        }
      }
    }

    const nowIso = new Date().toISOString();
    setReservations((prev) => {
      const next = prev.map((item) => {
        if (item._id !== res._id) return item;
        const nextStatus: ReservationStatus =
          action === 'cancel'
            ? 'CANCELLED'
            : action === 'check-in'
              ? 'CHECKED_IN'
              : action === 'check-out'
                ? 'CHECKED_OUT'
                : item.status;
        const updated: HotelReservationFull = {
          ...item,
          status: nextStatus,
          confirmationEmailSentAt:
            action === 'send-confirmation' ? nowIso : item.confirmationEmailSentAt,
          history: [
            ...(item.history || []),
            {
              action: action.toUpperCase(),
              details: `Action ${action} exécutée`,
              actorName: user?.displayName || 'Staff',
              at: nowIso,
            },
          ],
        };
        if (detailTarget?._id === res._id) setDetailTarget(updated);
        return updated;
      });
      writeJson(localResKey(user?.email), next);
      return next;
    });

    toast({
      title:
        action === 'cancel'
          ? 'Réservation annulée'
          : action === 'check-in'
            ? 'Check-In enregistré'
            : action === 'check-out'
              ? 'Check-Out clôturé'
              : `Confirmation envoyée à ${res.guestEmail || 'client'}`,
      variant: 'success',
    });
  };

  return (
    <div className="rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xl bg-slate-50 dark:bg-slate-950 flex flex-col lg:flex-row min-h-[720px]">
      {/* Sidebar Bleu Nuit fidèle à l'image */}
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
                Réservations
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
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium bg-blue-600 text-white shadow-md shadow-blue-900/40"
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
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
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
              Réservations
            </h2>
            <p className="text-xs text-slate-500">
              Gérez toutes vos réservations • {activeEst?.name || 'Sélectionnez un établissement'}
            </p>
          </div>

          <Button
            onClick={openCreateForm}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-blue-600/20 gap-1.5"
          >
            <Plus className="size-4" />
            <span>Nouvelle réservation</span>
          </Button>
        </header>

        <div className="p-6 space-y-6 flex-1 overflow-y-auto">
          {/* 5 Cartes Statistiques en haut (fidèles à l'image) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <Card className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
              <CardContent className="p-3.5 flex items-center gap-3">
                <div className="size-10 rounded-full bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
                  <Calendar className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.total}</p>
                  <p className="text-[11px] text-slate-500 font-medium mt-1">Total</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/40">
              <CardContent className="p-3.5 flex items-center gap-3">
                <div className="size-10 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.confirmed}</p>
                  <p className="text-[11px] text-slate-500 font-medium mt-1">Confirmées</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/70 dark:border-amber-900/40">
              <CardContent className="p-3.5 flex items-center gap-3">
                <div className="size-10 rounded-full bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <Clock className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.pending}</p>
                  <p className="text-[11px] text-slate-500 font-medium mt-1">En attente</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/40">
              <CardContent className="p-3.5 flex items-center gap-3">
                <div className="size-10 rounded-full bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0">
                  <XCircle className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.cancelled}</p>
                  <p className="text-[11px] text-slate-500 font-medium mt-1">Annulées</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-blue-50/50 dark:bg-blue-950/20 border-blue-200/70 dark:border-blue-900/40">
              <CardContent className="p-3.5 flex items-center gap-3">
                <div className="size-10 rounded-full bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
                  <LogIn className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black leading-none">{stats.arrivalsToday}</p>
                  <p className="text-[11px] text-slate-500 font-medium mt-1">Arrivées aujourd’hui</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Calendrier Interactif (Jour / Semaine / Mois / Chronologique par chambre) */}
          <Card className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                {(
                  [
                    ['day', 'Jour'],
                    ['week', 'Semaine'],
                    ['month', 'Mois'],
                    ['timeline', 'Par chambre'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCalendarMode(mode)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      calendarMode === mode
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/60'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => shiftCalendar(-1)} className="h-8 px-2">
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white min-w-[140px] text-center capitalize">
                  {anchorDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
                </span>
                <Button size="sm" variant="outline" onClick={() => shiftCalendar(1)} className="h-8 px-2">
                  <ChevronRight className="size-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setAnchorDate(new Date())}
                  className="h-8 text-xs font-semibold"
                >
                  Aujourd’hui
                </Button>
              </div>
            </div>

            {calendarMode === 'timeline' || calendarMode === 'week' || calendarMode === 'day' ? (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-2xl">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70">
                      <th className="p-2.5 text-left font-bold border-b border-r border-slate-200 dark:border-slate-700 min-w-[120px]">
                        Chambres
                      </th>
                      {calendarDays.map((d) => (
                        <th
                          key={toDayIso(d)}
                          className="p-2 text-center font-semibold border-b border-r border-slate-200 dark:border-slate-700 min-w-[54px]"
                        >
                          <div className="text-[10px] text-slate-400">
                            {d.toLocaleDateString('fr-FR', { weekday: 'short' })}
                          </div>
                          <div>{d.getDate()}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {scopedRooms.length === 0 ? (
                      <tr>
                        <td colSpan={calendarDays.length + 1} className="p-6 text-center text-slate-400">
                          Aucune chambre enregistrée pour afficher la chronologie.
                        </td>
                      </tr>
                    ) : (
                      scopedRooms.map((room) => (
                        <tr key={room._id} className="border-b border-slate-100 dark:border-slate-800">
                          <td className="p-2.5 font-bold border-r border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900">
                            Ch. {room.roomNumber}
                            <span className="block text-[10px] font-normal text-slate-400">
                              {room.categoryName}
                            </span>
                          </td>
                          {calendarDays.map((d) => {
                            const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
                            const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
                            const match = scopedReservations.find(
                              (r) =>
                                r.roomId === room._id &&
                                r.status !== 'CANCELLED' &&
                                new Date(r.checkInDate) <= dayEnd &&
                                new Date(r.checkOutDate) > dayStart,
                            );
                            return (
                              <td
                                key={toDayIso(d)}
                                className="p-1 border-r border-slate-100 dark:border-slate-800 align-middle"
                              >
                                {match && (
                                  <button
                                    type="button"
                                    onClick={() => setDetailTarget(match)}
                                    title={`${match.guestName} (${match.reference || ''})`}
                                    className={`w-full px-1.5 py-1 rounded-md text-[10px] font-bold truncate ${RESERVATION_STATUS_META[match.status].barClass}`}
                                  >
                                    {match.guestName.split(' ')[0]}
                                  </button>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Vue Mensuelle */
              <div className="grid grid-cols-7 gap-1.5">
                {calendarDays.map((d) => {
                  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
                  const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
                  const dayRes = scopedReservations.filter(
                    (r) =>
                      r.status !== 'CANCELLED' &&
                      new Date(r.checkInDate) <= dayEnd &&
                      new Date(r.checkOutDate) > dayStart,
                  );
                  return (
                    <div
                      key={toDayIso(d)}
                      className="min-h-[76px] p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/60 space-y-1"
                    >
                      <span className="text-[11px] font-bold text-slate-500">{d.getDate()}</span>
                      <div className="space-y-0.5">
                        {dayRes.slice(0, 2).map((r) => (
                          <button
                            key={r._id}
                            type="button"
                            onClick={() => setDetailTarget(r)}
                            className={`w-full text-left px-1 py-0.5 rounded text-[9px] font-bold truncate ${RESERVATION_STATUS_META[r.status].barClass}`}
                          >
                            Ch.{r.roomNumber} {r.guestName.split(' ')[0]}
                          </button>
                        ))}
                        {dayRes.length > 2 && (
                          <span className="text-[9px] text-slate-400 block">
                            +{dayRes.length - 2} autres
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Filtres + Tableau des réservations */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher par client, référence (RES-...), chambre..."
                  className="pl-9 bg-white dark:bg-slate-900 rounded-xl"
                />
              </div>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="h-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs font-semibold"
              >
                <option value="ALL">Statut : Tous</option>
                {Object.entries(RESERVATION_STATUS_META).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <Card className="overflow-hidden bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
              {loading && scopedReservations.length === 0 ? (
                <div className="p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="size-5 animate-spin text-blue-600" /> Chargement...
                </div>
              ) : filteredReservations.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <CalendarCheck className="size-9 text-blue-600 mx-auto" />
                  <p className="text-sm font-bold">Aucune réservation trouvée</p>
                  <p className="text-xs text-slate-500">
                    Cliquez sur « + Nouvelle réservation » pour enregistrer un séjour.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase text-[11px]">
                      <tr>
                        <th className="p-3">Client</th>
                        <th className="p-3">Référence</th>
                        <th className="p-3">Chambre</th>
                        <th className="p-3">Dates</th>
                        <th className="p-3">Montant / Solde</th>
                        <th className="p-3">Statut</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredReservations.map((res) => {
                        const st = RESERVATION_STATUS_META[res.status];
                        const balance = res.balanceDue ?? Math.max(0, res.totalAmount - (res.paidAmount || 0));
                        return (
                          <tr key={res._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3">
                              <p className="font-bold text-slate-900 dark:text-white">{res.guestName}</p>
                              <p className="text-[10px] text-slate-400">{res.guestPhone || res.guestEmail || '—'}</p>
                            </td>
                            <td className="p-3 font-mono font-bold text-blue-600">
                              {res.reference || res._id.slice(-8).toUpperCase()}
                            </td>
                            <td className="p-3 font-bold">Ch. {res.roomNumber || '—'}</td>
                            <td className="p-3">
                              <span>{new Date(res.checkInDate).toLocaleDateString('fr-FR')}</span> →{' '}
                              <span>{new Date(res.checkOutDate).toLocaleDateString('fr-FR')}</span>
                              <span className="block text-[10px] text-slate-400">{res.nights} nuit(s)</span>
                            </td>
                            <td className="p-3">
                              <p className="font-bold text-emerald-600">
                                {res.totalAmount.toLocaleString('fr-FR')} {res.currency}
                              </p>
                              {balance > 0 && (
                                <p className="text-[10px] text-rose-500 font-semibold">
                                  Reste : {balance.toLocaleString('fr-FR')} {res.currency}
                                </p>
                              )}
                            </td>
                            <td className="p-3">
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${st.badgeClass}`}>
                                {st.label}
                              </span>
                            </td>
                            <td className="p-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  title="Détails & Historique"
                                  onClick={() => setDetailTarget(res)}
                                  className="h-7 px-2"
                                >
                                  <Eye className="size-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  title="Modifier"
                                  onClick={() => openEditForm(res)}
                                  className="h-7 px-2 text-blue-600"
                                >
                                  <Edit2 className="size-3.5" />
                                </Button>
                                {res.status === 'CONFIRMED' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    title="Check-In"
                                    onClick={() => void handleReservationAction(res, 'check-in')}
                                    className="h-7 px-2 text-emerald-600"
                                  >
                                    <LogIn className="size-3.5" />
                                  </Button>
                                )}
                                {res.status === 'CHECKED_IN' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    title="Check-Out"
                                    onClick={() => void handleReservationAction(res, 'check-out')}
                                    className="h-7 px-2 text-amber-600"
                                  >
                                    <LogOut className="size-3.5" />
                                  </Button>
                                )}
                                {res.status !== 'CANCELLED' && res.status !== 'CHECKED_OUT' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    title="Annuler"
                                    onClick={() => void handleReservationAction(res, 'cancel')}
                                    className="h-7 px-2 text-rose-600"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>

      {/* Modal Détails & Historique */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full p-6 space-y-5 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setDetailTarget(null)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            <div className="space-y-1 pr-8">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg bg-blue-600 text-white">
                  {detailTarget.reference || detailTarget._id}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${RESERVATION_STATUS_META[detailTarget.status].badgeClass}`}
                >
                  {RESERVATION_STATUS_META[detailTarget.status].label}
                </span>
              </div>
              <h3 className="text-xl font-extrabold">{detailTarget.guestName}</h3>
              <p className="text-xs text-slate-500">
                Chambre {detailTarget.roomNumber} • Du{' '}
                {new Date(detailTarget.checkInDate).toLocaleDateString('fr-FR')} au{' '}
                {new Date(detailTarget.checkOutDate).toLocaleDateString('fr-FR')} ({detailTarget.nights} nuit(s))
              </p>
            </div>

            {/* Décompte financier */}
            <div className="grid grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl">
              <div>
                <span className="text-slate-400 block">Total</span>
                <strong className="text-base text-slate-900 dark:text-white">
                  {detailTarget.totalAmount.toLocaleString('fr-FR')} {detailTarget.currency}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Acompte payé</span>
                <strong className="text-base text-emerald-600">
                  {(detailTarget.paidAmount || 0).toLocaleString('fr-FR')} {detailTarget.currency}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Solde restant</span>
                <strong className="text-base text-rose-600">
                  {(detailTarget.balanceDue ?? Math.max(0, detailTarget.totalAmount - (detailTarget.paidAmount || 0))).toLocaleString('fr-FR')}{' '}
                  {detailTarget.currency}
                </strong>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap gap-2">
              {detailTarget.guestEmail && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleReservationAction(detailTarget, 'send-confirmation')}
                  className="gap-1.5 text-xs"
                >
                  <Mail className="size-3.5 text-blue-600" />
                  Envoyer confirmation email
                </Button>
              )}
              {detailTarget.status === 'CONFIRMED' && (
                <Button
                  size="sm"
                  onClick={() => void handleReservationAction(detailTarget, 'check-in')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs"
                >
                  <LogIn className="size-3.5" /> Check-In
                </Button>
              )}
              {detailTarget.status === 'CHECKED_IN' && (
                <Button
                  size="sm"
                  onClick={() => void handleReservationAction(detailTarget, 'check-out')}
                  className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5 text-xs"
                >
                  <LogOut className="size-3.5" /> Check-Out
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const t = detailTarget;
                  setDetailTarget(null);
                  openEditForm(t);
                }}
                className="gap-1.5 text-xs"
              >
                <Edit2 className="size-3.5" /> Modifier
              </Button>
              {detailTarget.status !== 'CANCELLED' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleReservationAction(detailTarget, 'cancel')}
                  className="gap-1.5 text-xs text-rose-600"
                >
                  <XCircle className="size-3.5" /> Annuler
                </Button>
              )}
            </div>

            {/* Historique */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <History className="size-3.5" /> Historique de la réservation
              </h4>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {(detailTarget.history || []).map((h, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                    <div className="flex justify-between font-bold">
                      <span>{h.action}</span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(h.at).toLocaleString('fr-FR')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{h.details}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nouvelle Réservation / Modification */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitReservation}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-3xl w-full p-6 sm:p-8 space-y-5 shadow-2xl relative max-h-[92vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            <h3 className="text-xl font-extrabold flex items-center gap-2">
              <CalendarCheck className="size-5 text-blue-600" />
              {editing ? `Modifier ${editing.reference || ''}` : 'Nouvelle réservation'}
            </h3>

            {/* Client existant ou nouveau */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <UserPlus className="size-4 text-blue-600" /> Client
                </span>
                <div className="flex gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setGuestMode('EXISTING')}
                    className={`px-2.5 py-1 rounded-lg font-semibold ${
                      guestMode === 'EXISTING' ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    Client existant ({scopedGuests.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGuestMode('NEW')}
                    className={`px-2.5 py-1 rounded-lg font-semibold ${
                      guestMode === 'NEW' ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    + Nouveau client
                  </button>
                </div>
              </div>

              {guestMode === 'EXISTING' && scopedGuests.length > 0 ? (
                <select
                  value={selectedGuestId}
                  onChange={(e) => setSelectedGuestId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-white dark:bg-slate-900 px-3 text-xs font-semibold"
                >
                  {scopedGuests.map((g) => (
                    <option key={g._id} value={g._id}>
                      {g.fullName} {g.phone ? `(${g.phone})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="grid sm:grid-cols-3 gap-3">
                  <Input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Nom complet *"
                    required
                  />
                  <Input
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="Email (pour confirmation)"
                  />
                  <Input
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="Téléphone"
                  />
                </div>
              )}
            </div>

            {/* Chambre, Dates & Canal */}
            <div className="grid sm:grid-cols-4 gap-3">
              <label className="block space-y-1 text-xs font-semibold sm:col-span-2">
                <span>Chambre *</span>
                <select
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-semibold"
                  required
                >
                  <option value="">Sélectionner une chambre</option>
                  {scopedRooms.map((r) => (
                    <option key={r._id} value={r._id}>
                      Ch. {r.roomNumber} ({r.categoryName}) — {r.pricePerNight.toLocaleString('fr-FR')} {r.currency}/nuit
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-semibold">
                <span>Arrivée *</span>
                <Input
                  type="date"
                  value={checkInDate}
                  onChange={(e) => setCheckInDate(e.target.value)}
                  required
                />
              </label>

              <label className="block space-y-1 text-xs font-semibold">
                <span>Départ * ({nightsCount} nuit(s))</span>
                <Input
                  type="date"
                  value={checkOutDate}
                  onChange={(e) => setCheckOutDate(e.target.value)}
                  required
                />
              </label>
            </div>

            {/* Services additionnels */}
            <div className="space-y-2">
              <span className="text-xs font-bold block">Services supplémentaires</span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_SERVICES.map((svc) => (
                  <button
                    type="button"
                    key={svc.name}
                    onClick={() =>
                      setServices((prev) => [...prev, { name: svc.name, price: svc.price, quantity: 1 }])
                    }
                    className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 border"
                  >
                    + {svc.name} ({svc.price.toLocaleString('fr-FR')})
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  value={customServiceName}
                  onChange={(e) => setCustomServiceName(e.target.value)}
                  placeholder="Service personnalisé..."
                  className="text-xs"
                />
                <Input
                  type="number"
                  min={0}
                  value={customServicePrice}
                  onChange={(e) => setCustomServicePrice(Number(e.target.value))}
                  placeholder="Prix"
                  className="text-xs max-w-[120px]"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (customServiceName.trim()) {
                      setServices((prev) => [
                        ...prev,
                        { name: customServiceName.trim(), price: Number(customServicePrice) || 0, quantity: 1 },
                      ]);
                      setCustomServiceName('');
                      setCustomServicePrice(0);
                    }
                  }}
                >
                  Ajouter
                </Button>
              </div>
              {services.length > 0 && (
                <div className="space-y-1">
                  {services.map((s, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg">
                      <span>{s.name}</span>
                      <div className="flex items-center gap-2">
                        <strong>{s.price.toLocaleString('fr-FR')} {currency}</strong>
                        <button
                          type="button"
                          onClick={() => setServices((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-rose-500 font-bold"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Réduction & Acompte */}
            <div className="grid sm:grid-cols-4 gap-3">
              <label className="block space-y-1 text-xs font-semibold">
                <span>Réduction</span>
                <Input
                  type="number"
                  min={0}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(Number(e.target.value))}
                />
              </label>
              <label className="block space-y-1 text-xs font-semibold">
                <span>Motif réduction</span>
                <Input
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  placeholder="Ex: Fidélité / Corporate"
                />
              </label>
              <label className="block space-y-1 text-xs font-semibold">
                <span>Acompte versé</span>
                <Input
                  type="number"
                  min={0}
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(Number(e.target.value))}
                />
              </label>
              <label className="block space-y-1 text-xs font-semibold">
                <span>Mode d’acompte</span>
                <select
                  value={depositMethod}
                  onChange={(e) => setDepositMethod(e.target.value as any)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-2.5 text-xs font-semibold"
                >
                  <option value="MOBILE_MONEY">Mobile Money</option>
                  <option value="CASH">Espèces</option>
                  <option value="CARD">Carte Bancaire</option>
                  <option value="BANK_TRANSFER">Virement</option>
                </select>
              </label>
            </div>

            {/* Récapitulatif financier */}
            <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block">Chambre ({nightsCount}n)</span>
                <strong>{roomSubtotal.toLocaleString('fr-FR')} {currency}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Services</span>
                <strong>+{servicesTotal.toLocaleString('fr-FR')} {currency}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Total net</span>
                <strong className="text-emerald-600 text-sm">{computedTotal.toLocaleString('fr-FR')} {currency}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Solde restant</span>
                <strong className="text-rose-600 text-sm">{computedBalance.toLocaleString('fr-FR')} {currency}</strong>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={sendEmailOnSave}
                onChange={(e) => setSendEmailOnSave(e.target.checked)}
                className="rounded"
              />
              <span>Envoyer immédiatement la confirmation par email au client</span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={saving} className="bg-blue-600 text-white font-bold">
                {saving ? 'Enregistrement...' : editing ? 'Mettre à jour' : 'Confirmer la réservation'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
