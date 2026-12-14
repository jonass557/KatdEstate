import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  Package,
  Percent,
  PieChart as PieChartIcon,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, downloadFile } from '../../lib/api-client';

type AccountingTab = 'overview' | 'expenses' | 'ledger' | 'taxes';
type ReportPeriod = 'DAILY' | 'MONTHLY' | 'ANNUAL';

interface ExpenseCategory {
  _id: string;
  name: string;
  kind: string;
}

interface ExpenseRecord {
  _id: string;
  title: string;
  categoryName: string;
  expenseType: 'OPERATIONAL' | 'FIXED_CHARGE' | 'SUPPLIER_INVOICE';
  amount: number;
  expenseDate: string;
  supplierName?: string | undefined;
  invoiceRef?: string | undefined;
  paymentStatus: 'PAID' | 'PENDING';
}

interface OperationRow {
  id: string;
  date: string;
  type: string;
  label: string;
  category: string;
  amount: number;
  direction: 'IN' | 'OUT';
  status: string;
}

interface AccountingOverviewData {
  establishment: { _id: string; name: string } | null;
  period: ReportPeriod;
  taxSettings: { taxRate: number; taxLabel: string; currency: string };
  stats: {
    invoicedRevenue: number;
    collectedRevenue: number;
    unpaidAmount: number;
    totalExpenses: number;
    netProfit: number;
    invoicedNetResult: number;
    taxCollected: number;
    roomsRevenue: number;
    restaurantRevenue: number;
    servicesRevenue: number;
  };
  cashflowSeries: Array<{ label: string; invoiced: number; collected: number; expenses: number }>;
  revenueBreakdown: Array<{ name: string; value: number }>;
  expenseBreakdown: Array<{ name: string; value: number }>;
  expenseCategories: ExpenseCategory[];
  expenses: ExpenseRecord[];
  operations: OperationRow[];
}

const CHART_COLORS = ['#2563EB', '#10B981', '#F59E0B', '#6366F1', '#EF4444', '#14B8A6'];

const EXPENSE_TYPE_LABELS: Record<ExpenseRecord['expenseType'], string> = {
  OPERATIONAL: 'Dépense courante',
  FIXED_CHARGE: 'Charge fixe',
  SUPPLIER_INVOICE: 'Facture fournisseur',
};

export function AccountingManager() {
  const [tab, setTab] = useState<AccountingTab>('overview');
  const [period, setPeriod] = useState<ReportPeriod>('MONTHLY');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [data, setData] = useState<AccountingOverviewData | null>(null);

  // Expense modal
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('Charges générales');
  const [expType, setExpType] = useState<ExpenseRecord['expenseType']>('OPERATIONAL');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expSupplier, setExpSupplier] = useState('');
  const [expInvoiceRef, setExpInvoiceRef] = useState('');
  const [expStatus, setExpStatus] = useState<'PAID' | 'PENDING'>('PAID');

  // Category modal
  const [showCatModal, setShowCatModal] = useState(false);
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<'FIXED' | 'VARIABLE' | 'SUPPLIER' | 'TAX' | 'OTHER'>('VARIABLE');

  // Tax form
  const [taxRate, setTaxRate] = useState('18');
  const [taxLabel, setTaxLabel] = useState('TVA');
  const [currency, setCurrency] = useState('FCFA');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AccountingOverviewData>('/hotel/accounting/overview', {
        query: {
          period,
          ...(startDate ? { startDate } : {}),
          ...(endDate ? { endDate } : {}),
          ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
        },
      });
      setData(res);
      if (res.taxSettings) {
        setTaxRate(String(res.taxSettings.taxRate ?? 18));
        setTaxLabel(res.taxSettings.taxLabel ?? 'TVA');
        setCurrency(res.taxSettings.currency ?? 'FCFA');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement comptabilité.');
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate, categoryFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expTitle.trim()) return;
    try {
      await apiRequest('/hotel/accounting/expenses', {
        method: 'POST',
        body: {
          establishmentId: data?.establishment?._id,
          title: expTitle.trim(),
          categoryName: expCategory,
          expenseType: expType,
          amount: Number(expAmount) || 0,
          expenseDate: expDate,
          supplierName: expSupplier.trim(),
          invoiceRef: expInvoiceRef.trim(),
          paymentStatus: expStatus,
        },
      });
      setShowExpenseModal(false);
      setExpTitle('');
      setExpAmount('');
      setExpSupplier('');
      setExpInvoiceRef('');
      showToast('Dépense enregistrée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement dépense.');
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      await apiRequest(`/hotel/accounting/expenses/${id}`, { method: 'DELETE' });
      showToast('Dépense supprimée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression dépense.');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await apiRequest('/hotel/accounting/expense-categories', {
        method: 'POST',
        body: { establishmentId: data?.establishment?._id, name: catName.trim(), kind: catKind },
      });
      setCatName('');
      setShowCatModal(false);
      showToast('Catégorie de dépense créée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création catégorie.');
    }
  };

  const handleSaveTaxes = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/hotel/tax-settings', {
        method: 'PUT',
        body: {
          taxRate: Number(taxRate) || 0,
          taxLabel: taxLabel.trim() || 'TVA',
          currency: currency.trim() || 'FCFA',
        },
      });
      showToast('Configuration des taxes mise à jour.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde taxes.');
    }
  };

  const handleExportPdf = async () => {
    try {
      const qs = new URLSearchParams({ period });
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (categoryFilter !== 'ALL') qs.set('category', categoryFilter);
      await downloadFile(
        `/hotel/accounting/export/pdf?${qs.toString()}`,
        `rapport-comptable-${period.toLowerCase()}.pdf`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur export PDF.');
    }
  };

  const handleExportExcel = async () => {
    try {
      const qs = new URLSearchParams({ period });
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (categoryFilter !== 'ALL') qs.set('category', categoryFilter);
      await downloadFile(
        `/hotel/accounting/export/excel?${qs.toString()}`,
        `comptabilite-${period.toLowerCase()}.csv`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur export Excel.');
    }
  };

  const stats = data?.stats || {
    invoicedRevenue: 0,
    collectedRevenue: 0,
    unpaidAmount: 0,
    totalExpenses: 0,
    netProfit: 0,
    invoicedNetResult: 0,
    taxCollected: 0,
    roomsRevenue: 0,
    restaurantRevenue: 0,
    servicesRevenue: 0,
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
            <p className="text-[11px] text-blue-200">Comptabilité</p>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300/70">
            Finance &amp; Rapports
          </p>
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'overview'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <PieChartIcon className="w-4 h-4" />
            Vue financière &amp; Rapports
          </button>
          <button
            type="button"
            onClick={() => setTab('expenses')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'expenses'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <TrendingDown className="w-4 h-4" />
            Dépenses &amp; Charges fixes
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'ledger'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Grand livre opérations
          </button>
          <button
            type="button"
            onClick={() => setTab('taxes')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'taxes'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Percent className="w-4 h-4" />
            Taxes configurables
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
            to="/hotel/billing"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <CreditCard className="w-4 h-4" />
            Facturation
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
            to="/hotel/stocks"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <Package className="w-4 h-4" />
            Stocks
          </Link>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 lg:p-8 overflow-y-auto">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A]">
              Comptabilité &amp; Rapports — {data?.establishment?.name || 'KadtEstate'}
            </h1>
            <p className="text-sm text-slate-500">
              Revenus facturés, encaissements, dépenses, résultat net et exports PDF/Excel
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-rose-600" />
              Exporter PDF
            </button>
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              Exporter Excel
            </button>
            <button
              type="button"
              onClick={() => setShowCatModal(true)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              + Catégorie dépense
            </button>
            <button
              type="button"
              onClick={() => setShowExpenseModal(true)}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Enregistrer dépense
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

        {/* Filtres de période & dates */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-6 flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
            {(
              [
                { id: 'DAILY', label: 'Journalier' },
                { id: 'MONTHLY', label: 'Mensuel' },
                { id: 'ANNUAL', label: 'Annuel' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                  setPeriod(p.id);
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                  period === p.id ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
            <span className="text-xs text-slate-400">→</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            >
              <option value="ALL">Toutes catégories dépenses</option>
              <option value="OPERATIONAL">Dépenses courantes</option>
              <option value="FIXED_CHARGE">Charges fixes</option>
              <option value="SUPPLIER_INVOICE">Factures fournisseurs</option>
              {(data?.expenseCategories || []).map((c) => (
                <option key={c._id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 5 Cartes Financières distinctes */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
          <div className="rounded-2xl bg-blue-50/80 border border-blue-100 p-4">
            <div className="flex items-center justify-between text-blue-700 mb-1">
              <span className="text-xs font-semibold">Revenus facturés</span>
              <Receipt className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold text-[#0F172A]">
              {stats.invoicedRevenue.toLocaleString('fr-FR')} {currency}
            </p>
          </div>
          <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-4">
            <div className="flex items-center justify-between text-emerald-700 mb-1">
              <span className="text-xs font-semibold">Encaissements</span>
              <Wallet className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold text-emerald-700">
              {stats.collectedRevenue.toLocaleString('fr-FR')} {currency}
            </p>
          </div>
          <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-4">
            <div className="flex items-center justify-between text-amber-700 mb-1">
              <span className="text-xs font-semibold">Impayés</span>
              <TrendingDown className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold text-amber-700">
              {stats.unpaidAmount.toLocaleString('fr-FR')} {currency}
            </p>
          </div>
          <div className="rounded-2xl bg-rose-50/80 border border-rose-100 p-4">
            <div className="flex items-center justify-between text-rose-700 mb-1">
              <span className="text-xs font-semibold">Dépenses</span>
              <TrendingDown className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold text-rose-700">
              {stats.totalExpenses.toLocaleString('fr-FR')} {currency}
            </p>
          </div>
          <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 p-4">
            <div className="flex items-center justify-between text-indigo-700 mb-1">
              <span className="text-xs font-semibold">Bénéfice net</span>
              <TrendingUp className="w-4 h-4" />
            </div>
            <p className={`text-xl font-bold ${stats.netProfit >= 0 ? 'text-indigo-700' : 'text-rose-700'}`}>
              {stats.netProfit.toLocaleString('fr-FR')} {currency}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
            Calcul des états financiers...
          </div>
        ) : tab === 'overview' ? (
          <div className="space-y-6">
            {/* Revenus par pôle */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-500">Revenus Chambres</p>
                <p className="text-lg font-bold text-slate-900 mt-1">
                  {stats.roomsRevenue.toLocaleString('fr-FR')} {currency}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-500">Revenus Restaurant</p>
                <p className="text-lg font-bold text-slate-900 mt-1">
                  {stats.restaurantRevenue.toLocaleString('fr-FR')} {currency}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-500">Revenus Services</p>
                <p className="text-lg font-bold text-slate-900 mt-1">
                  {stats.servicesRevenue.toLocaleString('fr-FR')} {currency}
                </p>
              </div>
            </div>

            {/* Graphiques Recharts */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-bold text-slate-900 mb-4">
                  Évolution Revenus facturés, Encaissements &amp; Dépenses
                </h2>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data?.cashflowSeries || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="invoiced" name="Facturé" fill="#2563EB" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="collected" name="Encaissé" fill="#10B981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expenses" name="Dépenses" fill="#EF4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-bold text-slate-900 mb-4">
                  Répartition des revenus par pôle
                </h2>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data?.revenueBreakdown || []}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={90}
                        paddingAngle={4}
                      >
                        {(data?.revenueBreakdown || []).map((_, idx) => (
                          <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        ) : tab === 'expenses' ? (
          /* ─── DÉPENSES, CHARGES FIXES & FACTURES FOURNISSEURS ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Dépenses, charges fixes &amp; factures fournisseurs ({data?.expenses.length || 0})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3">Libellé</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3">Catégorie</th>
                    <th className="px-5 py-3">Montant</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.expenses || []).map((exp) => (
                    <tr key={exp._id}>
                      <td className="px-5 py-3 text-xs text-slate-600">
                        {new Date(exp.expenseDate).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{exp.title}</p>
                        {exp.supplierName && (
                          <p className="text-xs text-slate-500">
                            {exp.supplierName} {exp.invoiceRef ? `• Réf ${exp.invoiceRef}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600">
                        {EXPENSE_TYPE_LABELS[exp.expenseType]}
                      </td>
                      <td className="px-5 py-3 text-slate-700">{exp.categoryName}</td>
                      <td className="px-5 py-3 font-bold text-rose-700">
                        {exp.amount.toLocaleString('fr-FR')} {currency}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteExpense(exp._id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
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
        ) : tab === 'ledger' ? (
          /* ─── GRAND LIVRE DES OPÉRATIONS ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                Tableau des opérations ({data?.operations.length || 0})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3">Libellé</th>
                    <th className="px-5 py-3">Catégorie</th>
                    <th className="px-5 py-3">Montant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.operations || []).map((op) => (
                    <tr key={op.id}>
                      <td className="px-5 py-3 text-xs text-slate-600">
                        {new Date(op.date).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="px-5 py-3 text-xs font-semibold text-slate-700">{op.type}</td>
                      <td className="px-5 py-3 text-slate-900">{op.label}</td>
                      <td className="px-5 py-3 text-xs text-slate-500">{op.category}</td>
                      <td
                        className={`px-5 py-3 font-bold ${
                          op.direction === 'OUT' ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {op.direction === 'OUT' ? '-' : '+'}
                        {op.amount.toLocaleString('fr-FR')} {currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* ─── TAXES CONFIGURABLES ─── */
          <form
            onSubmit={handleSaveTaxes}
            className="bg-white rounded-2xl border border-slate-200 p-6 max-w-md space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900">Configuration fiscale &amp; Taxes</h2>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Libellé taxe</label>
              <input
                type="text"
                value={taxLabel}
                onChange={(e) => setTaxLabel(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Taux (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Devise</label>
              <input
                type="text"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Enregistrer les taxes
            </button>
          </form>
        )}
      </main>

      {/* Modal Dépense */}
      {showExpenseModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveExpense} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Enregistrer une dépense</h3>
              <button type="button" onClick={() => setShowExpenseModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Libellé (ex: Facture CIE, Loyer, Achat linge...)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={expType}
                onChange={(e) => setExpType(e.target.value as ExpenseRecord['expenseType'])}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="OPERATIONAL">Dépense courante</option>
                <option value="FIXED_CHARGE">Charge fixe</option>
                <option value="SUPPLIER_INVOICE">Facture fournisseur</option>
              </select>
              <input
                type="text"
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                placeholder="Catégorie"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="number"
                required
                min={0}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="Montant (FCFA)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={expSupplier}
                onChange={(e) => setExpSupplier(e.target.value)}
                placeholder="Fournisseur (optionnel)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={expInvoiceRef}
                onChange={(e) => setExpInvoiceRef(e.target.value)}
                placeholder="N° Facture (optionnel)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <select
              value={expStatus}
              onChange={(e) => setExpStatus(e.target.value as 'PAID' | 'PENDING')}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="PAID">Payée</option>
              <option value="PENDING">À payer</option>
            </select>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Enregistrer
            </button>
          </form>
        </div>
      )}

      {/* Modal Catégorie Dépense */}
      {showCatModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateCategory} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Catégorie de dépense</h3>
              <button type="button" onClick={() => setShowCatModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Ex: Électricité & Eau, Salaires, Marketing..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <select
              value={catKind}
              onChange={(e) => setCatKind(e.target.value as typeof catKind)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="VARIABLE">Variable</option>
              <option value="FIXED">Charge fixe</option>
              <option value="SUPPLIER">Fournisseur</option>
              <option value="TAX">Taxe</option>
            </select>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">
              Créer
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
