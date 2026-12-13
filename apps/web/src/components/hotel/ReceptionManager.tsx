import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  CalendarCheck,
  ClipboardList,
  Clock,
  DoorOpen,
  FileText,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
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
import type { HotelRoomRecord } from './RoomsManager';
import type { HotelReservationFull } from './ReservationsManager';

interface ReceptionReservation extends HotelReservationFull {
  guestPhotoUrl?: string;
  guestIdType?: string;
  guestIdNumber?: string;
  identityVerified?: boolean;
  actualCheckInAt?: string;
  actualCheckOutAt?: string;
  checkInObservations?: string;
  invoiceNumber?: string;
  consumptions?: Array<{ label: string; amount: number; status: string }>;
  consumptionsTotal?: number;
}

interface HousekeepingTaskLocal {
  _id: string;
  establishmentId: string;
  roomId: string;
  roomNumber: string;
  reservationId?: string;
  taskType: string;
  priority: string;
  status: string;
  notes: string;
  createdAt: string;
}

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
function localHkKey(email?: string) {
  return `katdestate_hotel_housekeeping_${(email || 'default').trim().toLowerCase()}`;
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

export function ReceptionManager() {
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

  const [arrivals, setArrivals] = useState<ReceptionReservation[]>([]);
  const [departures, setDepartures] = useState<ReceptionReservation[]>([]);
  const [rooms, setRooms] = useState<HotelRoomRecord[]>(() =>
    readJson<HotelRoomRecord>(localRoomsKey(user?.email)),
  );
  const [loading, setLoading] = useState(false);

  const [tab, setTab] = useState<'arrivals' | 'departures'>('arrivals');
  const [search, setSearch] = useState('');
  const [selectedStay, setSelectedStay] = useState<ReceptionReservation | null>(null);

  // Check-in modal state
  const [checkInTarget, setCheckInTarget] = useState<ReceptionReservation | null>(null);
  const [ciRoomId, setCiRoomId] = useState('');
  const [ciIdentityVerified, setCiIdentityVerified] = useState(true);
  const [ciIdType, setCiIdType] = useState('CNI');
  const [ciIdNumber, setCiIdNumber] = useState('');
  const [ciAddDeposit, setCiAddDeposit] = useState(0);
  const [ciTime, setCiTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [ciObservations, setCiObservations] = useState('');
  const [ciSubmitting, setCiSubmitting] = useState(false);

  // Check-out modal state
  const [checkOutTarget, setCheckOutTarget] = useState<ReceptionReservation | null>(null);
  const [coExtraCharges, setCoExtraCharges] = useState<Array<{ label: string; amount: number }>>([]);
  const [coExtraLabel, setCoExtraLabel] = useState('');
  const [coExtraAmount, setCoExtraAmount] = useState(0);
  const [coPaymentAmount, setCoPaymentAmount] = useState(0);
  const [coPaymentMethod, setCoPaymentMethod] = useState<'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK_TRANSFER'>('CASH');
  const [coTime, setCoTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [coTriggerCleaning, setCoTriggerCleaning] = useState(true);
  const [coSubmitting, setCoSubmitting] = useState(false);

  // Printable document modal (Fiche d'enregistrement or Facture)
  const [docPreview, setDocPreview] = useState<{
    type: 'REGISTRATION' | 'INVOICE';
    stay: ReceptionReservation;
  } | null>(null);

  const activeEst = useMemo(
    () =>
      establishments.find((e) => e._id === activeEstablishmentId) || establishments[0] || null,
    [establishments, activeEstablishmentId],
  );

  const loadBoard = useCallback(async () => {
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
          const board = await apiRequest<{
            arrivals: ReceptionReservation[];
            departures: ReceptionReservation[];
            rooms: HotelRoomRecord[];
          }>(`/organizations/${orgId}/reception?establishmentId=${currentEstId}`);
          if (board) {
            setArrivals(board.arrivals || []);
            setDepartures(board.departures || []);
            if (Array.isArray(board.rooms)) {
              setRooms(board.rooms);
              writeJson(localRoomsKey(user?.email), board.rooms);
            }
            setLoading(false);
            return;
          }
        } catch {}
      }
    }

    // Local fallback
    const localEst = readJson<HotelEstablishmentRecord>(localEstKey(user?.email));
    setEstablishments(localEst);
    if (!currentEstId && localEst[0]) {
      currentEstId = localEst[0]._id;
      setActiveEstablishmentId(currentEstId);
    }
    const localRes = readJson<ReceptionReservation>(localResKey(user?.email)).filter(
      (r) => !currentEstId || r.establishmentId === currentEstId,
    );
    setArrivals(localRes.filter((r) => r.status === 'PENDING' || r.status === 'CONFIRMED'));
    setDepartures(localRes.filter((r) => r.status === 'CHECKED_IN'));
    setRooms(
      readJson<HotelRoomRecord>(localRoomsKey(user?.email)).filter(
        (r) => !currentEstId || r.establishmentId === currentEstId,
      ),
    );
    setLoading(false);
  }, [orgId, user?.email, activeEstablishmentId]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const activeList = useMemo(() => {
    const src = tab === 'arrivals' ? arrivals : departures;
    if (!search.trim()) return src;
    const q = search.trim().toLowerCase();
    return src.filter(
      (r) =>
        r.guestName.toLowerCase().includes(q) ||
        (r.reference || '').toLowerCase().includes(q) ||
        (r.roomNumber || '').toLowerCase().includes(q),
    );
  }, [tab, arrivals, departures, search]);

  const openCheckInModal = (stay: ReceptionReservation) => {
    setCheckInTarget(stay);
    setCiRoomId(stay.roomId || rooms[0]?._id || '');
    setCiIdentityVerified(Boolean(stay.identityVerified));
    setCiIdType(stay.guestIdType || 'CNI');
    setCiIdNumber(stay.guestIdNumber || '');
    setCiAddDeposit(0);
    setCiTime(new Date().toTimeString().slice(0, 5));
    setCiObservations(stay.checkInObservations || '');
  };

  const openCheckOutModal = (stay: ReceptionReservation) => {
    setCheckOutTarget(stay);
    setCoExtraCharges([]);
    setCoExtraLabel('');
    setCoExtraAmount(0);
    const due = Math.max(
      0,
      (stay.totalAmount || 0) + (stay.consumptionsTotal || 0) - (stay.paidAmount || 0),
    );
    setCoPaymentAmount(due);
    setCoTime(new Date().toTimeString().slice(0, 5));
    setCoTriggerCleaning(true);
  };

  const handleConfirmCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInTarget) return;
    setCiSubmitting(true);

    const todayStr = new Date().toISOString().slice(0, 10);
    const actualCheckInIso = new Date(`${todayStr}T${ciTime}:00`).toISOString();
    const assignedRoom = rooms.find((r) => r._id === ciRoomId);

    try {
      let updatedStay: ReceptionReservation | null = null;
      if (orgId) {
        try {
          updatedStay = await apiRequest<ReceptionReservation>(
            `/organizations/${orgId}/reservations/${checkInTarget._id}/check-in`,
            {
              method: 'POST',
              body: {
                roomId: ciRoomId || undefined,
                identityVerified: ciIdentityVerified,
                idType: ciIdType,
                idNumber: ciIdNumber,
                additionalDeposit: Number(ciAddDeposit) || 0,
                actualCheckInAt: actualCheckInIso,
                observations: ciObservations,
              },
            },
          );
        } catch (err: any) {
          if (err?.status >= 400) {
            toast({ title: err.message || 'Erreur Check-In', variant: 'error' });
            setCiSubmitting(false);
            return;
          }
        }
      }

      if (!updatedStay) {
        const newPaid = (checkInTarget.paidAmount || 0) + (Number(ciAddDeposit) || 0);
        updatedStay = {
          ...checkInTarget,
          roomId: ciRoomId || checkInTarget.roomId,
          roomNumber: assignedRoom?.roomNumber || checkInTarget.roomNumber,
          identityVerified: ciIdentityVerified,
          guestIdType: ciIdType,
          guestIdNumber: ciIdNumber,
          paidAmount: newPaid,
          balanceDue: Math.max(0, (checkInTarget.totalAmount || 0) - newPaid),
          actualCheckInAt: actualCheckInIso,
          checkInObservations: ciObservations,
          status: 'CHECKED_IN',
        };
      }

      // Update local stores
      const allRes = readJson<ReceptionReservation>(localResKey(user?.email));
      writeJson(
        localResKey(user?.email),
        allRes.map((r) => (r._id === checkInTarget._id ? updatedStay! : r)),
      );
      const allRooms = readJson<HotelRoomRecord>(localRoomsKey(user?.email));
      writeJson(
        localRoomsKey(user?.email),
        allRooms.map((rm) =>
          rm._id === updatedStay!.roomId ? { ...rm, status: 'OCCUPIED' as const } : rm,
        ),
      );

      setArrivals((prev) => prev.filter((r) => r._id !== checkInTarget._id));
      setDepartures((prev) => [updatedStay!, ...prev]);
      setSelectedStay(updatedStay);
      setCheckInTarget(null);
      setDocPreview({ type: 'REGISTRATION', stay: updatedStay });
      toast({
        title: `Check-In confirmé — Ch. ${updatedStay.roomNumber || ''}`,
        description: 'Statut de la chambre passé en Occupée.',
        variant: 'success',
      });
    } finally {
      setCiSubmitting(false);
    }
  };

  const coExtrasSum = coExtraCharges.reduce((s, c) => s + c.amount, 0);
  const coCalculatedTotal = checkOutTarget
    ? (checkOutTarget.totalAmount || 0) + (checkOutTarget.consumptionsTotal || 0) + coExtrasSum
    : 0;
  const coCalculatedBalance = checkOutTarget
    ? Math.max(0, coCalculatedTotal - (checkOutTarget.paidAmount || 0) - (Number(coPaymentAmount) || 0))
    : 0;

  const handleConfirmCheckOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkOutTarget) return;
    setCoSubmitting(true);

    const todayStr = new Date().toISOString().slice(0, 10);
    const actualCheckOutIso = new Date(`${todayStr}T${coTime}:00`).toISOString();

    try {
      let updatedStay: ReceptionReservation | null = null;
      if (orgId) {
        try {
          updatedStay = await apiRequest<ReceptionReservation>(
            `/organizations/${orgId}/reservations/${checkOutTarget._id}/check-out`,
            {
              method: 'POST',
              body: {
                extraCharges: coExtraCharges,
                finalPaymentAmount: Number(coPaymentAmount) || 0,
                paymentMethod: coPaymentMethod,
                actualCheckOutAt: actualCheckOutIso,
                triggerCleaning: coTriggerCleaning,
              },
            },
          );
        } catch (err: any) {
          if (err?.status >= 400) {
            toast({ title: err.message || 'Erreur Check-Out', variant: 'error' });
            setCoSubmitting(false);
            return;
          }
        }
      }

      if (!updatedStay) {
        const ymd = todayStr.replace(/-/g, '');
        const inv = `FAC-${ymd}-${checkOutTarget._id.slice(-4).toUpperCase()}`;
        const newPaid = (checkOutTarget.paidAmount || 0) + (Number(coPaymentAmount) || 0);
        updatedStay = {
          ...checkOutTarget,
          totalAmount: coCalculatedTotal,
          paidAmount: newPaid,
          balanceDue: Math.max(0, coCalculatedTotal - newPaid),
          invoiceNumber: inv,
          actualCheckOutAt: actualCheckOutIso,
          status: 'CHECKED_OUT',
        };
      }

      const allRes = readJson<ReceptionReservation>(localResKey(user?.email));
      writeJson(
        localResKey(user?.email),
        allRes.map((r) => (r._id === checkOutTarget._id ? updatedStay! : r)),
      );
      const allRooms = readJson<HotelRoomRecord>(localRoomsKey(user?.email));
      writeJson(
        localRoomsKey(user?.email),
        allRooms.map((rm) =>
          rm._id === updatedStay!.roomId ? { ...rm, status: 'CLEANING' as const } : rm,
        ),
      );

      if (coTriggerCleaning) {
        const hkList = readJson<HousekeepingTaskLocal>(localHkKey(user?.email));
        hkList.unshift({
          _id: `hk-${Date.now()}`,
          establishmentId: updatedStay.establishmentId,
          roomId: updatedStay.roomId,
          roomNumber: updatedStay.roomNumber || '—',
          reservationId: updatedStay._id,
          taskType: 'CHECKOUT_CLEANING',
          priority: 'HIGH',
          status: 'PENDING',
          notes: `Nettoyage suite au départ de ${updatedStay.guestName}`,
          createdAt: new Date().toISOString(),
        });
        writeJson(localHkKey(user?.email), hkList);
      }

      setDepartures((prev) => prev.filter((r) => r._id !== checkOutTarget._id));
      setSelectedStay(updatedStay);
      setCheckOutTarget(null);
      setDocPreview({ type: 'INVOICE', stay: updatedStay });
      toast({
        title: `Check-Out clôturé — Facture ${updatedStay.invoiceNumber || ''}`,
        description: coTriggerCleaning ? 'Tâche de nettoyage déclenchée pour le Housekeeping.' : undefined,
        variant: 'success',
      });
    } finally {
      setCoSubmitting(false);
    }
  };

  const todayFormatted = new Date().toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xl bg-slate-50 dark:bg-slate-950 flex flex-col lg:flex-row min-h-[700px]">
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
                Réception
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
              to="/hotel/checkin-out"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium bg-blue-600 text-white shadow-md shadow-blue-900/40"
            >
              <DoorOpen className="size-4 shrink-0" />
              <span>Réception (In/Out)</span>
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
              to="/hotel/housekeeping"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <ClipboardList className="size-4 shrink-0" />
              <span>Housekeeping</span>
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
        {/* Top Bar fidèle à l'image */}
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              Réception
            </h2>
            <p className="text-xs text-slate-500">
              Check-in / Check-out • {activeEst?.name || 'Sélectionnez un établissement'}
            </p>
          </div>

          <div className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200">
            Aujourd’hui : {todayFormatted}
          </div>
        </header>

        <div className="p-6 flex-1 grid grid-cols-1 xl:grid-cols-12 gap-6 overflow-y-auto">
          {/* Colonne Principale : Onglets Arrivées / Départs + Cartes Clients */}
          <div className={`${selectedStay ? 'xl:col-span-8' : 'xl:col-span-12'} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* 2 Onglets Arrivées & Départs */}
              <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setTab('arrivals')}
                  className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-all ${
                    tab === 'arrivals'
                      ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm border-b-2 border-blue-600'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Arrivées ({arrivals.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('departures')}
                  className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-all ${
                    tab === 'departures'
                      ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm border-b-2 border-blue-600'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Départs ({departures.length})
                </button>
              </div>

              {/* Search */}
              <div className="relative flex-1 max-w-xs">
                <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher réservation, client, ch..."
                  className="pl-9 bg-white dark:bg-slate-900 rounded-xl text-xs"
                />
              </div>
            </div>

            {loading ? (
              <div className="p-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="size-5 animate-spin text-blue-600" /> Chargement de la réception...
              </div>
            ) : activeList.length === 0 ? (
              <Card className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
                <CardContent className="p-10 text-center space-y-2">
                  <DoorOpen className="size-9 text-blue-600 mx-auto" />
                  <p className="text-sm font-bold">
                    {tab === 'arrivals' ? 'Aucune arrivée prévue' : 'Aucun départ prévu'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {tab === 'arrivals'
                      ? 'Les réservations confirmées ou en attente apparaîtront ici pour le check-in.'
                      : 'Les clients actuellement enregistrés (Check-In) apparaîtront ici pour le check-out.'}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {activeList.map((stay) => {
                  const isSelected = selectedStay?._id === stay._id;
                  const timeStr =
                    tab === 'arrivals'
                      ? new Date(stay.checkInDate).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : new Date(stay.checkOutDate).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                  return (
                    <Card
                      key={stay._id}
                      onClick={() => setSelectedStay(stay)}
                      className={`bg-white dark:bg-slate-900 transition-all cursor-pointer hover:shadow-md ${
                        isSelected
                          ? 'ring-2 ring-blue-600 border-blue-600'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          {stay.guestPhotoUrl ? (
                            <img
                              src={stay.guestPhotoUrl}
                              alt={stay.guestName}
                              className="size-11 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="size-11 rounded-full bg-blue-600/15 text-blue-600 font-extrabold flex items-center justify-center shrink-0">
                              {stay.guestName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="font-bold text-sm text-slate-900 dark:text-white">
                              {stay.guestName}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              Réf. : {stay.reference || stay._id.slice(-8).toUpperCase()}
                            </p>
                          </div>
                        </div>

                        <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          Chambre {stay.roomNumber || '—'}
                        </div>

                        <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                          <Clock className="size-3.5 text-blue-600" />
                          <span>{timeStr === '00:00' ? (tab === 'arrivals' ? '14:00' : '12:00') : timeStr}</span>
                        </div>

                        <div className="text-sm font-black text-slate-900 dark:text-white">
                          {stay.totalAmount.toLocaleString('fr-FR')} {stay.currency}
                        </div>

                        <div onClick={(e) => e.stopPropagation()}>
                          {tab === 'arrivals' ? (
                            <Button
                              size="sm"
                              onClick={() => openCheckInModal(stay)}
                              className="bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs px-4 rounded-xl shadow-sm gap-1.5"
                            >
                              <LogIn className="size-3.5" />
                              <span>Check-in</span>
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => openCheckOutModal(stay)}
                              className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs px-4 rounded-xl shadow-sm gap-1.5"
                            >
                              <LogOut className="size-3.5" />
                              <span>Check-out</span>
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          {/* Panneau latéral présentant les détails du séjour */}
          {selectedStay && (
            <div className="xl:col-span-4">
              <Card className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-5 space-y-4 sticky top-4">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                      Détails du séjour
                    </span>
                    <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      {selectedStay.guestName}
                    </h3>
                    <p className="text-xs font-mono text-slate-400">
                      {selectedStay.reference || selectedStay._id}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedStay(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-2xl">
                  <div>
                    <span className="text-slate-400 block">Chambre</span>
                    <strong>Ch. {selectedStay.roomNumber || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Durée</span>
                    <strong>{selectedStay.nights} nuit(s)</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Arrivée</span>
                    <strong>{new Date(selectedStay.checkInDate).toLocaleDateString('fr-FR')}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Départ</span>
                    <strong>{new Date(selectedStay.checkOutDate).toLocaleDateString('fr-FR')}</strong>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total séjour</span>
                    <strong>{selectedStay.totalAmount.toLocaleString('fr-FR')} {selectedStay.currency}</strong>
                  </div>
                  {(selectedStay.consumptionsTotal || 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Consommations (Resto/Svc)</span>
                      <strong>+{(selectedStay.consumptionsTotal || 0).toLocaleString('fr-FR')} {selectedStay.currency}</strong>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Acompte / Payé</span>
                    <strong className="text-emerald-600">{(selectedStay.paidAmount || 0).toLocaleString('fr-FR')} {selectedStay.currency}</strong>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-bold">Solde restant</span>
                    <strong className="text-rose-600">
                      {Math.max(
                        0,
                        selectedStay.totalAmount +
                          (selectedStay.consumptionsTotal || 0) -
                          (selectedStay.paidAmount || 0),
                      ).toLocaleString('fr-FR')}{' '}
                      {selectedStay.currency}
                    </strong>
                  </div>
                </div>

                {selectedStay.checkInObservations && (
                  <div className="p-3 rounded-xl bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
                    <strong className="block text-[10px] uppercase">Observations</strong>
                    {selectedStay.checkInObservations}
                  </div>
                )}

                <div className="flex flex-col gap-2 pt-2">
                  {(selectedStay.status === 'PENDING' || selectedStay.status === 'CONFIRMED') && (
                    <Button
                      onClick={() => openCheckInModal(selectedStay)}
                      className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs gap-1.5"
                    >
                      <LogIn className="size-4" /> Procéder au Check-in
                    </Button>
                  )}
                  {selectedStay.status === 'CHECKED_IN' && (
                    <Button
                      onClick={() => openCheckOutModal(selectedStay)}
                      className="w-full bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs gap-1.5"
                    >
                      <LogOut className="size-4" /> Procéder au Check-out
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDocPreview({
                        type: selectedStay.status === 'CHECKED_OUT' ? 'INVOICE' : 'REGISTRATION',
                        stay: selectedStay,
                      })
                    }
                    className="w-full text-xs gap-1.5"
                  >
                    <FileText className="size-3.5" />
                    {selectedStay.status === 'CHECKED_OUT'
                      ? 'Voir la facture'
                      : 'Fiche d’enregistrement'}
                  </Button>
                </div>
              </Card>
            </div>
          )}
        </div>
      </div>

      {/* Modal Confirmation Check-In */}
      {checkInTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmCheckIn}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-xl w-full p-6 space-y-4 shadow-2xl relative max-h-[92vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={() => setCheckInTarget(null)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            <h3 className="text-lg font-extrabold flex items-center gap-2 text-emerald-600">
              <LogIn className="size-5" /> Confirmation Check-in — {checkInTarget.guestName}
            </h3>

            {/* Vérification Identité */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-blue-600" /> Vérification d’identité
                </span>
                <label className="flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={ciIdentityVerified}
                    onChange={(e) => setCiIdentityVerified(e.target.checked)}
                  />
                  <span>Identité vérifiée</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={ciIdType}
                  onChange={(e) => setCiIdType(e.target.value)}
                  className="h-9 rounded-xl border border-input bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold"
                >
                  <option value="CNI">CNI</option>
                  <option value="PASSPORT">Passeport</option>
                  <option value="RESIDENCE_CARD">Carte de séjour</option>
                </select>
                <Input
                  value={ciIdNumber}
                  onChange={(e) => setCiIdNumber(e.target.value)}
                  placeholder="Numéro de pièce..."
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Chambre & Heure réelle */}
            <div className="grid grid-cols-2 gap-3 text-xs font-semibold">
              <label className="block space-y-1">
                <span>Attribuer la chambre *</span>
                <select
                  value={ciRoomId}
                  onChange={(e) => setCiRoomId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-semibold"
                >
                  {rooms.map((r) => (
                    <option key={r._id} value={r._id}>
                      Ch. {r.roomNumber} ({r.categoryName}) — {r.status}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span>Heure réelle d’arrivée *</span>
                <Input type="time" value={ciTime} onChange={(e) => setCiTime(e.target.value)} required />
              </label>
            </div>

            {/* Acompte */}
            <div className="p-3.5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 text-xs space-y-2">
              <div className="flex justify-between">
                <span>Acompte déjà versé :</span>
                <strong>{(checkInTarget.paidAmount || 0).toLocaleString('fr-FR')} {checkInTarget.currency}</strong>
              </div>
              <label className="block space-y-1 font-semibold">
                <span>Encaisser un acompte complémentaire au check-in</span>
                <Input
                  type="number"
                  min={0}
                  value={ciAddDeposit}
                  onChange={(e) => setCiAddDeposit(Number(e.target.value))}
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs font-semibold">
              <span>Observations</span>
              <textarea
                rows={2}
                value={ciObservations}
                onChange={(e) => setCiObservations(e.target.value)}
                placeholder="Demandes particulières, heure remise des clés..."
                className="w-full rounded-xl border border-input bg-background p-2.5 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCheckInTarget(null)}>
                Annuler
              </Button>
              <Button
                type="submit"
                disabled={ciSubmitting}
                className="bg-emerald-500 hover:bg-emerald-600 text-white font-bold"
              >
                {ciSubmitting ? 'Validation...' : 'Valider Check-in & Occuper chambre'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Confirmation Check-Out */}
      {checkOutTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmCheckOut}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-xl w-full p-6 space-y-4 shadow-2xl relative max-h-[92vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={() => setCheckOutTarget(null)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            <h3 className="text-lg font-extrabold flex items-center gap-2 text-amber-600">
              <LogOut className="size-5" /> Clôture Check-out — {checkOutTarget.guestName}
            </h3>

            {/* Consommations */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 space-y-2 text-xs">
              <span className="font-bold block">Consommations (Restaurant & Services)</span>
              {(checkOutTarget.consumptions || []).length === 0 ? (
                <p className="text-slate-400">Aucune consommation restaurant/service en attente.</p>
              ) : (
                (checkOutTarget.consumptions || []).map((c, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span>{c.label}</span>
                    <strong>{c.amount.toLocaleString('fr-FR')} {checkOutTarget.currency}</strong>
                  </div>
                ))
              )}
            </div>

            {/* Frais supplémentaires */}
            <div className="space-y-2 text-xs">
              <span className="font-bold block">Ajouter des frais supplémentaires</span>
              <div className="flex gap-2">
                <Input
                  value={coExtraLabel}
                  onChange={(e) => setCoExtraLabel(e.target.value)}
                  placeholder="Ex: Mini-bar, Late check-out..."
                  className="text-xs"
                />
                <Input
                  type="number"
                  min={0}
                  value={coExtraAmount}
                  onChange={(e) => setCoExtraAmount(Number(e.target.value))}
                  placeholder="Montant"
                  className="text-xs max-w-[110px]"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (coExtraLabel.trim() && coExtraAmount > 0) {
                      setCoExtraCharges((prev) => [
                        ...prev,
                        { label: coExtraLabel.trim(), amount: coExtraAmount },
                      ]);
                      setCoPaymentAmount((p) => p + coExtraAmount);
                      setCoExtraLabel('');
                      setCoExtraAmount(0);
                    }
                  }}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
              {coExtraCharges.map((c, idx) => (
                <div key={idx} className="flex justify-between bg-slate-50 dark:bg-slate-800 px-3 py-1 rounded-lg">
                  <span>{c.label}</span>
                  <strong>+{c.amount.toLocaleString('fr-FR')} {checkOutTarget.currency}</strong>
                </div>
              ))}
            </div>

            {/* Solde & Paiement final */}
            <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 text-xs space-y-2">
              <div className="flex justify-between">
                <span>Total global séjour + consommations + extras :</span>
                <strong>{coCalculatedTotal.toLocaleString('fr-FR')} {checkOutTarget.currency}</strong>
              </div>
              <div className="flex justify-between">
                <span>Déjà payé :</span>
                <strong className="text-emerald-600">{(checkOutTarget.paidAmount || 0).toLocaleString('fr-FR')} {checkOutTarget.currency}</strong>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="block space-y-1 font-semibold">
                  <span>Paiement final encaissé</span>
                  <Input
                    type="number"
                    min={0}
                    value={coPaymentAmount}
                    onChange={(e) => setCoPaymentAmount(Number(e.target.value))}
                  />
                </label>
                <label className="block space-y-1 font-semibold">
                  <span>Mode de paiement</span>
                  <select
                    value={coPaymentMethod}
                    onChange={(e) => setCoPaymentMethod(e.target.value as any)}
                    className="h-10 w-full rounded-xl border border-input bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold"
                  >
                    <option value="CASH">Espèces</option>
                    <option value="CARD">Carte</option>
                    <option value="MOBILE_MONEY">Mobile Money</option>
                    <option value="BANK_TRANSFER">Virement</option>
                  </select>
                </label>
              </div>
              <div className="flex justify-between pt-1 border-t border-blue-200/60">
                <span className="font-bold">Solde après paiement :</span>
                <strong className={coCalculatedBalance > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                  {coCalculatedBalance.toLocaleString('fr-FR')} {checkOutTarget.currency}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-center text-xs">
              <label className="block space-y-1 font-semibold">
                <span>Heure réelle de départ</span>
                <Input type="time" value={coTime} onChange={(e) => setCoTime(e.target.value)} required />
              </label>
              <label className="flex items-center gap-2 font-semibold pt-4">
                <input
                  type="checkbox"
                  checked={coTriggerCleaning}
                  onChange={(e) => setCoTriggerCleaning(e.target.checked)}
                />
                <span>Déclencher tâche de nettoyage (Housekeeping)</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCheckOutTarget(null)}>
                Annuler
              </Button>
              <Button
                type="submit"
                disabled={coSubmitting}
                className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold"
              >
                {coSubmitting ? 'Clôture...' : 'Clôturer séjour & Générer facture'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Fiche d'enregistrement / Facture imprimable */}
      {docPreview && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white text-slate-900 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl relative">
            <button
              type="button"
              onClick={() => setDocPreview(null)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            <div className="border-b pb-3">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                {activeEst?.name || 'KadtEstate Hôtellerie'}
              </p>
              <h3 className="text-lg font-extrabold">
                {docPreview.type === 'REGISTRATION'
                  ? 'Fiche d’enregistrement (Check-In)'
                  : `Facture ${docPreview.stay.invoiceNumber || ''}`}
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                Réf. : {docPreview.stay.reference || docPreview.stay._id}
              </p>
            </div>

            <div className="space-y-1.5 text-xs">
              <p><strong>Client :</strong> {docPreview.stay.guestName}</p>
              <p><strong>Chambre :</strong> {docPreview.stay.roomNumber || '—'}</p>
              <p>
                <strong>Séjour :</strong> Du {new Date(docPreview.stay.checkInDate).toLocaleDateString('fr-FR')} au{' '}
                {new Date(docPreview.stay.checkOutDate).toLocaleDateString('fr-FR')} ({docPreview.stay.nights} nuit(s))
              </p>
              <p>
                <strong>Total :</strong> {docPreview.stay.totalAmount.toLocaleString('fr-FR')} {docPreview.stay.currency}
              </p>
              <p>
                <strong>Payé :</strong> {(docPreview.stay.paidAmount || 0).toLocaleString('fr-FR')} {docPreview.stay.currency}
              </p>
              <p>
                <strong>Solde restant :</strong> {(docPreview.stay.balanceDue || 0).toLocaleString('fr-FR')} {docPreview.stay.currency}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="outline" size="sm" onClick={() => setDocPreview(null)}>
                Fermer
              </Button>
              <Button
                size="sm"
                onClick={() => window.print()}
                className="bg-blue-600 text-white gap-1.5"
              >
                <Printer className="size-3.5" /> Imprimer
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
