import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  CalendarCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  DoorOpen,
  Download,
  Eye,
  FileText,
  LayoutDashboard,
  Loader2,
  Mail,
  Percent,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Settings,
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

type BillingTab = 'transactions' | 'invoices' | 'payments' | 'refunds';

export interface HotelInvoiceRecord {
  _id: string;
  establishmentId: string;
  reservationId?: string | undefined;
  guestName: string;
  guestEmail?: string | undefined;
  invoiceNumber: string;
  items: Array<{
    label: string;
    category: 'ROOM' | 'RESTAURANT' | 'SERVICE' | 'EXTRA';
    quantity: number;
    unitPrice: number;
    total: number;
  }>;
  subtotal: number;
  taxRate: number;
  taxLabel: string;
  taxAmount: number;
  extraChargesTotal: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  refundedAmount: number;
  currency: string;
  status: 'UNPAID' | 'PARTIAL' | 'PAID' | 'REFUNDED';
  createdAt?: string;
}

export interface HotelPaymentRecord {
  _id: string;
  establishmentId: string;
  reservationId?: string;
  invoiceId?: string;
  guestName: string;
  amount: number;
  currency: string;
  method: string;
  provider?: string;
  providerReference?: string;
  country?: string;
  category: string;
  isRefund?: boolean;
  refundReason?: string;
  status: 'PAID' | 'PENDING' | 'PENDING_VERIFICATION' | 'FAILED' | 'REFUNDED';
  paidAt: string;
}

const PAYMENT_METHODS_BY_COUNTRY: Record<string, Array<{ id: string; label: string }>> = {
  CI: [
    { id: 'MTN_MOMO', label: 'MTN Mobile Money (CI)' },
    { id: 'ORANGE_MONEY', label: 'Orange Money (CI)' },
    { id: 'CINETPAY', label: 'CinetPay' },
    { id: 'CARD', label: 'Carte Bancaire (Visa/Mastercard)' },
    { id: 'BANK_TRANSFER', label: 'Virement Bancaire' },
    { id: 'CASH', label: 'Espèces (Comptoir)' },
  ],
  CM: [
    { id: 'MTN_MOMO', label: 'MTN Mobile Money (CM)' },
    { id: 'ORANGE_MONEY', label: 'Orange Money (CM)' },
    { id: 'CINETPAY', label: 'CinetPay' },
    { id: 'CARD', label: 'Carte Bancaire' },
    { id: 'BANK_TRANSFER', label: 'Virement Bancaire' },
    { id: 'CASH', label: 'Espèces' },
  ],
  SN: [
    { id: 'ORANGE_MONEY', label: 'Orange Money (SN)' },
    { id: 'CINETPAY', label: 'CinetPay' },
    { id: 'CARD', label: 'Carte Bancaire' },
    { id: 'BANK_TRANSFER', label: 'Virement Bancaire' },
    { id: 'CASH', label: 'Espèces' },
  ],
  INTL: [
    { id: 'FLUTTERWAVE', label: 'Flutterwave (Multi-pays)' },
    { id: 'CARD', label: 'Carte Bancaire Internationale' },
    { id: 'BANK_TRANSFER', label: 'Virement SWIFT / SEPA' },
    { id: 'CASH', label: 'Espèces' },
  ],
};

const ACTIVE_ESTABLISHMENT_KEY = 'katdestate_active_hotel_establishment_id';

function localEstKey(email?: string) {
  return `katdestate_hotel_establishments_${(email || 'default').trim().toLowerCase()}`;
}
function localInvKey(email?: string) {
  return `katdestate_hotel_invoices_${(email || 'default').trim().toLowerCase()}`;
}
function localPayKey(email?: string) {
  return `katdestate_hotel_payments_${(email || 'default').trim().toLowerCase()}`;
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

export function BillingPaymentsManager() {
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

  const [invoices, setInvoices] = useState<HotelInvoiceRecord[]>(() =>
    readJson<HotelInvoiceRecord>(localInvKey(user?.email)),
  );
  const [payments, setPayments] = useState<HotelPaymentRecord[]>(() =>
    readJson<HotelPaymentRecord>(localPayKey(user?.email)),
  );
  const [reservations, setReservations] = useState<HotelReservationFull[]>(() =>
    readJson<HotelReservationFull>(localResKey(user?.email)),
  );
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<BillingTab>('transactions');

  // Tax settings
  const [taxLabel, setTaxLabel] = useState('TVA / Taxe de séjour');
  const [taxRate, setTaxRate] = useState(18);
  const [currency, setCurrency] = useState('FCFA');
  const [taxModalOpen, setTaxModalOpen] = useState(false);

  // Create invoice modal
  const [createInvOpen, setCreateInvOpen] = useState(false);
  const [invMode, setInvMode] = useState<'RESERVATION' | 'MANUAL'>('RESERVATION');
  const [selectedResId, setSelectedResId] = useState('');
  const [manualGuestName, setManualGuestName] = useState('');
  const [manualGuestEmail, setManualGuestEmail] = useState('');
  const [manualLabel, setManualLabel] = useState('Hébergement');
  const [manualAmount, setManualAmount] = useState(50000);

  // Invoice preview / actions modal
  const [previewInvoice, setPreviewInvoice] = useState<HotelInvoiceRecord | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payCountry, setPayCountry] = useState('CI');
  const [payMethod, setPayMethod] = useState('CASH');
  const [payProviderRef, setPayProviderRef] = useState('');
  const [extraLabel, setExtraLabel] = useState('');
  const [extraAmount, setExtraAmount] = useState(0);
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundReason, setRefundReason] = useState('');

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
          const data = await apiRequest<{
            invoices: HotelInvoiceRecord[];
            transactions: HotelPaymentRecord[];
            reservations: HotelReservationFull[];
            taxSettings?: { taxLabel: string; taxRate: number; defaultCurrency: string };
          }>(`/organizations/${orgId}/billing?establishmentId=${currentEstId}`);
          if (data) {
            setInvoices(data.invoices || []);
            setPayments(data.transactions || []);
            setReservations(data.reservations || []);
            if (data.taxSettings) {
              setTaxLabel(data.taxSettings.taxLabel);
              setTaxRate(data.taxSettings.taxRate);
              setCurrency(data.taxSettings.defaultCurrency);
            }
            writeJson(localInvKey(user?.email), data.invoices || []);
            writeJson(localPayKey(user?.email), data.transactions || []);
            setLoading(false);
            return;
          }
        } catch {}
      }
    }

    const localEst = readJson<HotelEstablishmentRecord>(localEstKey(user?.email));
    setEstablishments(localEst);
    if (!currentEstId && localEst[0]) {
      currentEstId = localEst[0]._id;
      setActiveEstablishmentId(currentEstId);
    }
    setInvoices(readJson<HotelInvoiceRecord>(localInvKey(user?.email)));
    setPayments(readJson<HotelPaymentRecord>(localPayKey(user?.email)));
    setReservations(readJson<HotelReservationFull>(localResKey(user?.email)));
    setLoading(false);
  }, [orgId, user?.email, activeEstablishmentId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const scopedInvoices = useMemo(
    () =>
      activeEst
        ? invoices.filter((i) => !i.establishmentId || i.establishmentId === activeEst._id)
        : invoices,
    [invoices, activeEst],
  );
  const scopedTransactions = useMemo(
    () =>
      activeEst
        ? payments.filter((p) => !p.establishmentId || p.establishmentId === activeEst._id)
        : payments,
    [payments, activeEst],
  );
  const regularPayments = useMemo(
    () => scopedTransactions.filter((p) => !p.isRefund),
    [scopedTransactions],
  );
  const refundsList = useMemo(
    () => scopedTransactions.filter((p) => p.isRefund || p.status === 'REFUNDED'),
    [scopedTransactions],
  );

  const stats = useMemo(() => {
    const collected = regularPayments
      .filter((p) => p.status === 'PAID')
      .reduce((s, p) => s + p.amount, 0);
    const pending = regularPayments
      .filter((p) => p.status === 'PENDING' || p.status === 'PENDING_VERIFICATION')
      .reduce((s, p) => s + p.amount, 0);
    const unpaid = scopedInvoices
      .filter((i) => i.status === 'UNPAID' || i.status === 'PARTIAL')
      .reduce((s, i) => s + i.balanceDue, 0);
    const refunded = refundsList.reduce((s, p) => s + p.amount, 0);
    return { collected, pending, unpaid, refunded };
  }, [regularPayments, scopedInvoices, refundsList]);

  const handleSaveTaxSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (orgId && activeEst) {
      try {
        await apiRequest(`/organizations/${orgId}/tax-settings`, {
          method: 'PUT',
          body: {
            establishmentId: activeEst._id,
            taxLabel,
            taxRate: Number(taxRate) || 0,
            defaultCurrency: currency,
          },
        });
      } catch {}
    }
    setTaxModalOpen(false);
    toast({ title: `Configuration taxes enregistrée (${taxRate}% ${currency})`, variant: 'success' });
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEst) {
      toast({ title: 'Sélectionnez ou créez un établissement.', variant: 'error' });
      return;
    }

    let created: HotelInvoiceRecord | null = null;
    if (orgId) {
      try {
        created = await apiRequest<HotelInvoiceRecord>(`/organizations/${orgId}/invoices`, {
          method: 'POST',
          body:
            invMode === 'RESERVATION'
              ? { establishmentId: activeEst._id, reservationId: selectedResId, currency }
              : {
                  establishmentId: activeEst._id,
                  guestName: manualGuestName,
                  guestEmail: manualGuestEmail,
                  currency,
                  items: [{ label: manualLabel, category: 'ROOM', quantity: 1, unitPrice: manualAmount }],
                },
        });
      } catch {}
    }

    if (!created) {
      const resObj = reservations.find((r) => r._id === selectedResId);
      const sub = invMode === 'RESERVATION' && resObj ? resObj.totalAmount : Number(manualAmount) || 0;
      const tAmt = Math.round((sub * taxRate) / 100);
      const tot = sub + tAmt;
      const paid = invMode === 'RESERVATION' && resObj ? resObj.paidAmount || 0 : 0;
      const d = new Date();
      const invNum = `FAC-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      created = {
        _id: `inv-${Date.now()}`,
        establishmentId: activeEst._id,
        reservationId: resObj?._id,
        guestName: invMode === 'RESERVATION' && resObj ? resObj.guestName : manualGuestName || 'Client',
        guestEmail: invMode === 'RESERVATION' && resObj ? resObj.guestEmail : manualGuestEmail,
        invoiceNumber: invNum,
        items: [
          {
            label: invMode === 'RESERVATION' && resObj ? `Séjour Ch. ${resObj.roomNumber || ''} (${resObj.nights}n)` : manualLabel,
            category: 'ROOM',
            quantity: 1,
            unitPrice: sub,
            total: sub,
          },
        ],
        subtotal: sub,
        taxRate,
        taxLabel,
        taxAmount: tAmt,
        extraChargesTotal: 0,
        totalAmount: tot,
        paidAmount: paid,
        balanceDue: Math.max(0, tot - paid),
        refundedAmount: 0,
        currency,
        status: paid >= tot && tot > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID',
        createdAt: new Date().toISOString(),
      };
    }

    setInvoices((prev) => {
      const next = [created!, ...prev];
      writeJson(localInvKey(user?.email), next);
      return next;
    });
    setCreateInvOpen(false);
    setPreviewInvoice(created);
    toast({ title: `Facture ${created?.invoiceNumber || ''} générée !`, variant: 'success' });
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewInvoice || payAmount <= 0) return;

    const isManual = payMethod === 'CASH' || payMethod === 'BANK_TRANSFER';
    if (!isManual && !payProviderRef.trim()) {
      toast({
        title: 'Référence fournisseur requise',
        description:
          'Pour MTN MoMo, Orange Money, CinetPay, Flutterwave ou Carte, saisissez la référence de transaction à vérifier auprès de l’API.',
        variant: 'error',
      });
      return;
    }

    let resultPayment: HotelPaymentRecord | null = null;
    let updatedInv: HotelInvoiceRecord | null = null;

    if (orgId) {
      try {
        const res = await apiRequest<{
          payment: HotelPaymentRecord;
          invoice: HotelInvoiceRecord;
        }>(`/organizations/${orgId}/invoices/${previewInvoice._id}/payments`, {
          method: 'POST',
          body: {
            amount: Number(payAmount),
            method: payMethod,
            providerReference: payProviderRef.trim(),
            country: payCountry,
          },
        });
        resultPayment = res.payment;
        updatedInv = res.invoice;
      } catch {}
    }

    if (!resultPayment) {
      resultPayment = {
        _id: `pay-${Date.now()}`,
        establishmentId: previewInvoice.establishmentId,
        invoiceId: previewInvoice._id,
        guestName: previewInvoice.guestName,
        amount: Number(payAmount),
        currency: previewInvoice.currency,
        method: payMethod,
        provider: isManual ? 'MANUAL' : payMethod,
        providerReference: payProviderRef.trim(),
        country: payCountry,
        category: 'ROOM',
        status: isManual ? 'PAID' : 'PENDING_VERIFICATION',
        paidAt: new Date().toISOString(),
      };
      const newPaid = isManual
        ? previewInvoice.paidAmount + Number(payAmount)
        : previewInvoice.paidAmount;
      const newBal = Math.max(0, previewInvoice.totalAmount - newPaid);
      updatedInv = {
        ...previewInvoice,
        paidAmount: newPaid,
        balanceDue: newBal,
        status:
          newPaid >= previewInvoice.totalAmount
            ? 'PAID'
            : newPaid > 0
              ? 'PARTIAL'
              : 'UNPAID',
      };
    }

    setPayments((prev) => {
      const next = [resultPayment!, ...prev];
      writeJson(localPayKey(user?.email), next);
      return next;
    });
    if (updatedInv) {
      setInvoices((prev) => {
        const next = prev.map((i) => (i._id === updatedInv!._id ? updatedInv! : i));
        writeJson(localInvKey(user?.email), next);
        return next;
      });
      setPreviewInvoice(updatedInv);
    }

    setPayAmount(0);
    setPayProviderRef('');
    toast({
      title:
        resultPayment.status === 'PAID'
          ? 'Paiement encaissé et vérifié !'
          : 'Transaction enregistrée en attente de vérification fournisseur',
      variant: resultPayment.status === 'PAID' ? 'success' : 'info',
    });
  };

  const handleVerifyTransaction = async (paymentId: string) => {
    if (!orgId) {
      toast({
        title: 'API backend requise pour vérifier auprès du fournisseur.',
        variant: 'info',
      });
      return;
    }
    try {
      const res = await apiRequest<{ verified: boolean; reason?: string }>(
        `/organizations/${orgId}/hotel-payments/verify`,
        { method: 'POST', body: { paymentId } },
      );
      if (res.verified) {
        toast({ title: 'Transaction confirmée par le fournisseur !', variant: 'success' });
        void loadData();
      } else {
        toast({
          title: 'Transaction non encore confirmée',
          description: res.reason,
          variant: 'info',
        });
      }
    } catch (err: any) {
      toast({ title: err?.message || 'Erreur de vérification', variant: 'error' });
    }
  };

  const handleAddExtraCharge = async () => {
    if (!previewInvoice || !extraLabel.trim() || extraAmount <= 0) return;
    let updated: HotelInvoiceRecord | null = null;
    if (orgId) {
      try {
        updated = await apiRequest<HotelInvoiceRecord>(
          `/organizations/${orgId}/invoices/${previewInvoice._id}/extra-charges`,
          { method: 'POST', body: { label: extraLabel.trim(), amount: Number(extraAmount) } },
        );
      } catch {}
    }
    if (!updated) {
      const newItems = [
        ...previewInvoice.items,
        {
          label: extraLabel.trim(),
          category: 'EXTRA' as const,
          quantity: 1,
          unitPrice: Number(extraAmount),
          total: Number(extraAmount),
        },
      ];
      const sub = newItems.reduce((s, i) => s + i.total, 0);
      const tAmt = Math.round((sub * previewInvoice.taxRate) / 100);
      const tot = sub + tAmt;
      updated = {
        ...previewInvoice,
        items: newItems,
        subtotal: sub,
        taxAmount: tAmt,
        totalAmount: tot,
        balanceDue: Math.max(0, tot - previewInvoice.paidAmount),
        status: previewInvoice.paidAmount >= tot ? 'PAID' : previewInvoice.paidAmount > 0 ? 'PARTIAL' : 'UNPAID',
      };
    }
    setInvoices((prev) => {
      const next = prev.map((i) => (i._id === updated!._id ? updated! : i));
      writeJson(localInvKey(user?.email), next);
      return next;
    });
    setPreviewInvoice(updated);
    setExtraLabel('');
    setExtraAmount(0);
    toast({ title: 'Frais supplémentaire ajouté à la facture.', variant: 'success' });
  };

  const handleRefund = async () => {
    if (!previewInvoice || refundAmount <= 0) return;
    if (orgId) {
      try {
        await apiRequest(`/organizations/${orgId}/invoices/${previewInvoice._id}/refund`, {
          method: 'POST',
          body: { amount: Number(refundAmount), reason: refundReason },
        });
        void loadData();
        setRefundAmount(0);
        setRefundReason('');
        toast({ title: 'Remboursement enregistré.', variant: 'success' });
        return;
      } catch {}
    }
    const amt = Math.min(previewInvoice.paidAmount, Number(refundAmount));
    const refundPay: HotelPaymentRecord = {
      _id: `ref-${Date.now()}`,
      establishmentId: previewInvoice.establishmentId,
      invoiceId: previewInvoice._id,
      guestName: previewInvoice.guestName,
      amount: amt,
      currency: previewInvoice.currency,
      method: 'CASH',
      provider: 'REFUND',
      category: 'ROOM',
      isRefund: true,
      refundReason: refundReason || 'Remboursement client',
      status: 'REFUNDED',
      paidAt: new Date().toISOString(),
    };
    setPayments((prev) => {
      const next = [refundPay, ...prev];
      writeJson(localPayKey(user?.email), next);
      return next;
    });
    const newPaid = Math.max(0, previewInvoice.paidAmount - amt);
    const updatedInv: HotelInvoiceRecord = {
      ...previewInvoice,
      refundedAmount: (previewInvoice.refundedAmount || 0) + amt,
      paidAmount: newPaid,
      balanceDue: Math.max(0, previewInvoice.totalAmount - newPaid),
      status: newPaid === 0 ? 'REFUNDED' : 'PARTIAL',
    };
    setInvoices((prev) => {
      const next = prev.map((i) => (i._id === updatedInv._id ? updatedInv : i));
      writeJson(localInvKey(user?.email), next);
      return next;
    });
    setPreviewInvoice(updatedInv);
    setRefundAmount(0);
    setRefundReason('');
    toast({ title: 'Remboursement enregistré.', variant: 'success' });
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
                Facturation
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
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <Users className="size-4 shrink-0" />
              <span>Clients</span>
            </Link>
            <Link
              to="/hotel/checkin-out"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-blue-100/80 hover:bg-white/10 hover:text-white transition-all"
            >
              <DoorOpen className="size-4 shrink-0" />
              <span>Réception</span>
            </Link>
            <Link
              to="/hotel/billing"
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium bg-blue-600 text-white shadow-md shadow-blue-900/40"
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
              Facturation et paiements
            </h2>
            <p className="text-xs text-slate-500">
              {activeEst?.name || 'Gestion financière hôtelière'} • Taxes : {taxRate}% ({currency})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-bold"
            >
              <option value="FCFA">FCFA (XOF/XAF)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GHS">GHS</option>
              <option value="NGN">NGN</option>
            </select>

            <Button
              size="sm"
              variant="outline"
              onClick={() => setTaxModalOpen(true)}
              className="gap-1.5 text-xs font-bold rounded-xl"
            >
              <Percent className="size-3.5 text-blue-600" />
              <span>Taxes ({taxRate}%)</span>
            </Button>

            <Button
              onClick={() => {
                setSelectedResId(reservations[0]?._id || '');
                setCreateInvOpen(true);
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-blue-600/20 gap-1.5"
            >
              <Plus className="size-4" />
              <span>Nouvelle facture</span>
            </Button>
          </div>
        </header>

        <div className="p-6 space-y-6 flex-1 overflow-y-auto">
          {/* 4 Cartes Financières fidèles à l'image */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Card className="bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/70">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                  <DollarSign className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 leading-none">
                    {stats.collected.toLocaleString('fr-FR')} {currency}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Encaissements</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-rose-50/70 dark:bg-rose-950/20 border-rose-200/70">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-2xl bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0">
                  <Clock className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black text-rose-700 dark:text-rose-300 leading-none">
                    {stats.pending.toLocaleString('fr-FR')} {currency}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">En attente</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/70">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-2xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <FileText className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black text-amber-700 dark:text-amber-300 leading-none">
                    {stats.unpaid.toLocaleString('fr-FR')} {currency}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Impayées</p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-blue-50/70 dark:bg-blue-950/20 border-blue-200/70">
              <CardContent className="p-4 flex items-center gap-3.5">
                <div className="size-11 rounded-2xl bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
                  <RotateCcw className="size-5" />
                </div>
                <div>
                  <p className="text-xl font-black text-blue-700 dark:text-blue-300 leading-none">
                    {stats.refunded.toLocaleString('fr-FR')} {currency}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Remboursements</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* 4 Onglets : Transactions, Factures, Paiements, Remboursements */}
          <div className="flex flex-wrap gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
            {(
              [
                ['transactions', `Transactions (${scopedTransactions.length})`],
                ['invoices', `Factures (${scopedInvoices.length})`],
                ['payments', `Paiements (${regularPayments.length})`],
                ['refunds', `Remboursements (${refundsList.length})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-all ${
                  tab === k
                    ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm border-b-2 border-blue-600'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Tableaux selon l'onglet */}
          <Card className="overflow-hidden bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
            {loading ? (
              <div className="p-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="size-5 animate-spin text-blue-600" /> Chargement...
              </div>
            ) : tab === 'invoices' ? (
              scopedInvoices.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Aucune facture émise. Cliquez sur « + Nouvelle facture » pour facturer un séjour, restaurant ou service.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 font-bold uppercase text-[11px]">
                      <tr>
                        <th className="p-3">N° Facture</th>
                        <th className="p-3">Client</th>
                        <th className="p-3">Total TTC</th>
                        <th className="p-3">Payé</th>
                        <th className="p-3">Solde</th>
                        <th className="p-3">Statut</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {scopedInvoices.map((inv) => (
                        <tr key={inv._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-3 font-mono font-bold text-blue-600">{inv.invoiceNumber}</td>
                          <td className="p-3 font-bold">{inv.guestName}</td>
                          <td className="p-3 font-bold">{inv.totalAmount.toLocaleString('fr-FR')} {inv.currency}</td>
                          <td className="p-3 text-emerald-600 font-bold">{inv.paidAmount.toLocaleString('fr-FR')} {inv.currency}</td>
                          <td className="p-3 text-rose-600 font-bold">{inv.balanceDue.toLocaleString('fr-FR')} {inv.currency}</td>
                          <td className="p-3">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800">
                              {inv.status}
                            </span>
                          </td>
                          <td className="p-3 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setPreviewInvoice(inv);
                                setPayAmount(inv.balanceDue);
                              }}
                              className="h-7 text-xs gap-1"
                            >
                              <Eye className="size-3.5" /> Gérer / Aperçu
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              /* Transactions / Paiements / Remboursements */
              (() => {
                const list =
                  tab === 'transactions'
                    ? scopedTransactions
                    : tab === 'payments'
                      ? regularPayments
                      : refundsList;
                if (list.length === 0) {
                  return (
                    <div className="p-10 text-center text-xs text-slate-500">
                      Aucune opération financière enregistrée dans cet onglet.
                    </div>
                  );
                }
                return (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 dark:bg-slate-800 font-bold uppercase text-[11px]">
                        <tr>
                          <th className="p-3">Client / Libellé</th>
                          <th className="p-3">Moyen / Fournisseur</th>
                          <th className="p-3">Réf. Transaction</th>
                          <th className="p-3">Montant</th>
                          <th className="p-3">Date</th>
                          <th className="p-3">Statut</th>
                          <th className="p-3 text-right">Vérification</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {list.map((tx) => (
                          <tr key={tx._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold">
                              {tx.guestName}
                              {tx.refundReason && (
                                <span className="block text-[10px] text-slate-400">{tx.refundReason}</span>
                              )}
                            </td>
                            <td className="p-3">{tx.method}</td>
                            <td className="p-3 font-mono text-[11px] text-slate-500">
                              {tx.providerReference || 'MANUEL'}
                            </td>
                            <td className={`p-3 font-black ${tx.isRefund ? 'text-blue-600' : 'text-emerald-600'}`}>
                              {tx.isRefund ? '-' : '+'}
                              {tx.amount.toLocaleString('fr-FR')} {tx.currency}
                            </td>
                            <td className="p-3">{new Date(tx.paidAt).toLocaleDateString('fr-FR')}</td>
                            <td className="p-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  tx.status === 'PAID'
                                    ? 'bg-emerald-500/15 text-emerald-600'
                                    : tx.status === 'REFUNDED'
                                      ? 'bg-blue-500/15 text-blue-600'
                                      : 'bg-amber-500/15 text-amber-600'
                                }`}
                              >
                                {tx.status}
                              </span>
                            </td>
                            <td className="p-3 text-right">
                              {tx.status === 'PENDING_VERIFICATION' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleVerifyTransaction(tx._id)}
                                  className="h-7 text-[11px] gap-1"
                                >
                                  <RefreshCw className="size-3" /> Vérifier API
                                </Button>
                              )}
                              {tx.status === 'PAID' && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 font-semibold">
                                  <CheckCircle2 className="size-3.5" /> Vérifié
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()
            )}
          </Card>
        </div>
      </div>

      {/* Modal Configuration des Taxes */}
      {taxModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTaxSettings}
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl relative"
          >
            <button
              type="button"
              onClick={() => setTaxModalOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400"
            >
              <X className="size-5" />
            </button>
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <Percent className="size-5 text-blue-600" /> Configuration des taxes & devise
            </h3>
            <label className="block space-y-1 text-xs font-semibold">
              <span>Libellé de la taxe</span>
              <Input value={taxLabel} onChange={(e) => setTaxLabel(e.target.value)} />
            </label>
            <label className="block space-y-1 text-xs font-semibold">
              <span>Taux (%)</span>
              <Input
                type="number"
                min={0}
                max={100}
                value={taxRate}
                onChange={(e) => setTaxRate(Number(e.target.value))}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setTaxModalOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" className="bg-blue-600 text-white font-bold">
                Enregistrer
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Nouvelle Facture */}
      {createInvOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateInvoice}
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl relative"
          >
            <button
              type="button"
              onClick={() => setCreateInvOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400"
            >
              <X className="size-5" />
            </button>
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <Receipt className="size-5 text-blue-600" /> Générer une facture
            </h3>

            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setInvMode('RESERVATION')}
                className={`px-3 py-1.5 rounded-lg font-bold ${
                  invMode === 'RESERVATION' ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                Depuis une réservation
              </button>
              <button
                type="button"
                onClick={() => setInvMode('MANUAL')}
                className={`px-3 py-1.5 rounded-lg font-bold ${
                  invMode === 'MANUAL' ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                Facture manuelle
              </button>
            </div>

            {invMode === 'RESERVATION' ? (
              <label className="block space-y-1 text-xs font-semibold">
                <span>Réservation (inclut chambre, restaurant & services)</span>
                <select
                  value={selectedResId}
                  onChange={(e) => setSelectedResId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-semibold"
                  required
                >
                  <option value="">Sélectionner une réservation</option>
                  {reservations.map((r) => (
                    <option key={r._id} value={r._id}>
                      {r.reference || r._id} — {r.guestName} (Ch. {r.roomNumber}) • {r.totalAmount.toLocaleString('fr-FR')} {r.currency}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="space-y-3">
                <Input
                  value={manualGuestName}
                  onChange={(e) => setManualGuestName(e.target.value)}
                  placeholder="Nom du client *"
                  required
                />
                <Input
                  type="email"
                  value={manualGuestEmail}
                  onChange={(e) => setManualGuestEmail(e.target.value)}
                  placeholder="Email du client"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={manualLabel}
                    onChange={(e) => setManualLabel(e.target.value)}
                    placeholder="Désignation *"
                    required
                  />
                  <Input
                    type="number"
                    min={0}
                    value={manualAmount}
                    onChange={(e) => setManualAmount(Number(e.target.value))}
                    placeholder="Montant HT"
                    required
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateInvOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" className="bg-blue-600 text-white font-bold">
                Générer la facture
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Aperçu Professionnel de Facture + Paiement / Extras / Remboursement / PDF / Email */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-3xl w-full p-6 sm:p-8 space-y-5 shadow-2xl relative max-h-[92vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setPreviewInvoice(null)}
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>

            {/* En-tête Facture Pro */}
            <div className="flex flex-wrap justify-between items-start gap-4 border-b border-slate-200 dark:border-slate-800 pb-4 pr-8">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                  {activeEst?.name || 'KadtEstate Hôtellerie'}
                </p>
                <h3 className="text-2xl font-black">{previewInvoice.invoiceNumber}</h3>
                <p className="text-xs text-slate-500">
                  Client : <strong>{previewInvoice.guestName}</strong>{' '}
                  {previewInvoice.guestEmail ? `(${previewInvoice.guestEmail})` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {orgId && (
                  <a
                    href={`/api/v1/organizations/${orgId}/invoices/${previewInvoice._id}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold hover:bg-slate-50"
                  >
                    <Download className="size-3.5 text-blue-600" /> PDF
                  </a>
                )}
                <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5 text-xs">
                  <Printer className="size-3.5" /> Imprimer
                </Button>
                {previewInvoice.guestEmail && orgId && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await apiRequest(`/organizations/${orgId}/invoices/${previewInvoice._id}/send-email`, {
                        method: 'POST',
                        body: { email: previewInvoice.guestEmail },
                      });
                      toast({ title: `Facture envoyée à ${previewInvoice.guestEmail}`, variant: 'success' });
                    }}
                    className="gap-1.5 text-xs"
                  >
                    <Mail className="size-3.5 text-blue-600" /> Envoyer email
                  </Button>
                )}
              </div>
            </div>

            {/* Lignes Facture */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden text-xs">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-800 font-bold">
                  <tr>
                    <th className="p-2.5">Désignation</th>
                    <th className="p-2.5">Catégorie</th>
                    <th className="p-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {previewInvoice.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="p-2.5">{it.label}</td>
                      <td className="p-2.5 text-slate-500">{it.category}</td>
                      <td className="p-2.5 text-right font-bold">
                        {it.total.toLocaleString('fr-FR')} {previewInvoice.currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totaux */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl text-xs">
              <div>
                <span className="text-slate-400 block">Sous-total HT</span>
                <strong>{previewInvoice.subtotal.toLocaleString('fr-FR')} {previewInvoice.currency}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">{previewInvoice.taxLabel} ({previewInvoice.taxRate}%)</span>
                <strong>{previewInvoice.taxAmount.toLocaleString('fr-FR')} {previewInvoice.currency}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Total TTC</span>
                <strong className="text-sm">{previewInvoice.totalAmount.toLocaleString('fr-FR')} {previewInvoice.currency}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Solde restant</span>
                <strong className="text-sm text-rose-600">{previewInvoice.balanceDue.toLocaleString('fr-FR')} {previewInvoice.currency}</strong>
              </div>
            </div>

            {/* Ajouter frais supplémentaires */}
            <div className="flex flex-wrap gap-2 items-center text-xs">
              <Input
                value={extraLabel}
                onChange={(e) => setExtraLabel(e.target.value)}
                placeholder="Frais supplémentaire..."
                className="flex-1 min-w-[160px]"
              />
              <Input
                type="number"
                min={0}
                value={extraAmount}
                onChange={(e) => setExtraAmount(Number(e.target.value))}
                placeholder="Montant"
                className="w-28"
              />
              <Button type="button" size="sm" variant="outline" onClick={() => void handleAddExtraCharge()}>
                + Ajouter frais
              </Button>
            </div>

            {/* Enregistrer Paiement (Acompte / Partiel / Complet) */}
            <form
              onSubmit={handleRecordPayment}
              className="p-4 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 space-y-3 text-xs"
            >
              <span className="font-bold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                <CreditCard className="size-4" /> Enregistrer un paiement (acompte / partiel / complet)
              </span>
              <div className="grid sm:grid-cols-4 gap-2">
                <select
                  value={payCountry}
                  onChange={(e) => {
                    setPayCountry(e.target.value);
                    const first = PAYMENT_METHODS_BY_COUNTRY[e.target.value]?.[0]?.id || 'CASH';
                    setPayMethod(first);
                  }}
                  className="h-9 rounded-xl border bg-white dark:bg-slate-900 px-2 font-semibold"
                >
                  <option value="CI">Côte d’Ivoire</option>
                  <option value="CM">Cameroun</option>
                  <option value="SN">Sénégal</option>
                  <option value="INTL">International</option>
                </select>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="h-9 rounded-xl border bg-white dark:bg-slate-900 px-2 font-semibold"
                >
                  {(PAYMENT_METHODS_BY_COUNTRY[payCountry] || PAYMENT_METHODS_BY_COUNTRY.CI!).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <Input
                  type="number"
                  min={1}
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  placeholder="Montant"
                  className="h-9 bg-white dark:bg-slate-900"
                />
                <Button type="submit" size="sm" className="bg-emerald-600 text-white font-bold h-9">
                  Encaisser
                </Button>
              </div>
              {payMethod !== 'CASH' && payMethod !== 'BANK_TRANSFER' && (
                <Input
                  value={payProviderRef}
                  onChange={(e) => setPayProviderRef(e.target.value)}
                  placeholder="Référence transaction fournisseur (obligatoire pour vérification API réelle)"
                  className="h-9 bg-white dark:bg-slate-900 text-xs"
                />
              )}
            </form>

            {/* Remboursement */}
            {previewInvoice.paidAmount > 0 && (
              <div className="flex flex-wrap gap-2 items-center text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                <Input
                  type="number"
                  min={1}
                  max={previewInvoice.paidAmount}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(Number(e.target.value))}
                  placeholder="Montant remb."
                  className="w-32"
                />
                <Input
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Motif du remboursement..."
                  className="flex-1 min-w-[160px]"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleRefund()}
                  className="text-blue-600 gap-1"
                >
                  <RotateCcw className="size-3.5" /> Rembourser
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
