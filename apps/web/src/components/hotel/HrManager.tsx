import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  Building2,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  Eye,
  LayoutDashboard,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api-client';

type HrTab = 'directory' | 'schedule' | 'attendance' | 'rbac';
type EmployeeRole =
  | 'OWNER'
  | 'DIRECTOR'
  | 'RECEPTIONIST'
  | 'ACCOUNTANT'
  | 'RESERVATIONS_MANAGER'
  | 'HOUSEKEEPER'
  | 'RESTAURANT_MANAGER'
  | 'WAITER'
  | 'CHEF'
  | 'TECHNICIAN';

interface ShiftSlot {
  day: 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';
  shiftStart: string;
  shiftEnd: string;
  isOff: boolean;
}

interface EmployeeActivity {
  action: string;
  details: string;
  at: string;
}

interface EmployeeRecord {
  _id: string;
  establishmentId: string;
  establishmentIds: string[];
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  photoUrl?: string | undefined;
  position: string;
  department: string;
  role: EmployeeRole;
  permissions: string[];
  userAccountEmail: string;
  weeklySchedule: ShiftSlot[];
  salary: number;
  status: 'ACTIVE' | 'INACTIVE' | 'ON_LEAVE';
  activityLog: EmployeeActivity[];
}

interface AttendanceRecord {
  _id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE';
  checkInTime?: string | undefined;
  absenceReason?: string | undefined;
}

interface EstablishmentOption {
  _id: string;
  name: string;
  city?: string | undefined;
}

interface HrOverviewData {
  establishment: EstablishmentOption | null;
  establishments: EstablishmentOption[];
  employees: EmployeeRecord[];
  attendances: AttendanceRecord[];
  rolePresets: Record<string, string[]>;
  stats: {
    totalEmployees: number;
    activeCount: number;
    inactiveCount: number;
    onLeaveCount: number;
    presentTodayCount: number;
    absentTodayCount: number;
  };
}

const ROLE_OPTIONS: Array<{ code: EmployeeRole; label: string }> = [
  { code: 'OWNER', label: 'Propriétaire' },
  { code: 'DIRECTOR', label: 'Directeur' },
  { code: 'RECEPTIONIST', label: 'Réceptionniste' },
  { code: 'ACCOUNTANT', label: 'Comptable' },
  { code: 'RESERVATIONS_MANAGER', label: 'Responsable des réservations' },
  { code: 'HOUSEKEEPER', label: "Agent d'entretien" },
  { code: 'RESTAURANT_MANAGER', label: 'Responsable restaurant' },
  { code: 'WAITER', label: 'Serveur' },
  { code: 'CHEF', label: 'Cuisinier' },
  { code: 'TECHNICIAN', label: 'Technicien' },
];

const ROLE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  ROLE_OPTIONS.map((r) => [r.code, r.label]),
);

const DEPARTMENTS = [
  { code: 'DIRECTION', label: 'Direction' },
  { code: 'RECEPTION', label: 'Réception' },
  { code: 'RESERVATIONS', label: 'Réservations' },
  { code: 'HOUSEKEEPING', label: 'Housekeeping' },
  { code: 'RESTAURANT', label: 'Restaurant & Cuisine' },
  { code: 'FINANCE', label: 'Comptabilité & Finance' },
  { code: 'MAINTENANCE', label: 'Maintenance technique' },
];

const ALL_PERMISSIONS = [
  { code: 'dashboard.view', label: 'Tableau de bord' },
  { code: 'establishments.manage', label: 'Établissements' },
  { code: 'rooms.manage', label: 'Chambres' },
  { code: 'reservations.manage', label: 'Réservations' },
  { code: 'guests.manage', label: 'Clients CRM' },
  { code: 'reception.manage', label: 'Check-in / Check-out' },
  { code: 'billing.manage', label: 'Facturation & Paiements' },
  { code: 'restaurant.manage', label: 'Restaurant & POS' },
  { code: 'services.manage', label: 'Services hôteliers' },
  { code: 'housekeeping.manage', label: 'Housekeeping' },
  { code: 'hr.manage', label: 'RH & Personnel' },
  { code: 'stocks.manage', label: 'Stocks' },
  { code: 'accounting.view', label: 'Comptabilité & Rapports' },
];

const DAYS_FR: Record<ShiftSlot['day'], string> = {
  MON: 'Lun',
  TUE: 'Mar',
  WED: 'Mer',
  THU: 'Jeu',
  FRI: 'Ven',
  SAT: 'Sam',
  SUN: 'Dim',
};

const DEFAULT_SHIFTS: ShiftSlot[] = [
  { day: 'MON', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'TUE', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'WED', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'THU', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'FRI', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'SAT', shiftStart: '09:00', shiftEnd: '14:00', isOff: false },
  { day: 'SUN', shiftStart: '00:00', shiftEnd: '00:00', isOff: true },
];

export function HrManager() {
  const [tab, setTab] = useState<HrTab>('directory');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [establishment, setEstablishment] = useState<EstablishmentOption | null>(null);
  const [establishments, setEstablishments] = useState<EstablishmentOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [attendances, setAttendances] = useState<AttendanceRecord[]>([]);
  const [rolePresets, setRolePresets] = useState<Record<string, string[]>>({});
  const [stats, setStats] = useState({
    totalEmployees: 0,
    activeCount: 0,
    inactiveCount: 0,
    onLeaveCount: 0,
    presentTodayCount: 0,
    absentTodayCount: 0,
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [attendanceDate, setAttendanceDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Employee Form Modal
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [position, setPosition] = useState('');
  const [department, setDepartment] = useState('RECEPTION');
  const [role, setRole] = useState<EmployeeRole>('RECEPTIONIST');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [assignedEstIds, setAssignedEstIds] = useState<string[]>([]);
  const [userAccountEmail, setUserAccountEmail] = useState('');
  const [salary, setSalary] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [photoPreview, setPhotoPreview] = useState<string | undefined>(undefined);
  const [savingEmp, setSavingEmp] = useState(false);

  // Employee Detail Modal
  const [detailEmp, setDetailEmp] = useState<EmployeeRecord | null>(null);
  const [detailTab, setDetailTab] = useState<'profile' | 'schedule' | 'activity'>('profile');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<HrOverviewData>('/hotel/hr/overview', {
        query: { date: attendanceDate },
      });
      setEstablishment(data.establishment);
      setEstablishments(data.establishments || []);
      setEmployees(data.employees || []);
      setAttendances(data.attendances || []);
      setRolePresets(data.rolePresets || {});
      setStats(
        data.stats || {
          totalEmployees: 0,
          activeCount: 0,
          inactiveCount: 0,
          onLeaveCount: 0,
          presentTodayCount: 0,
          absentTodayCount: 0,
        },
      );
      if (detailEmp) {
        const updated = (data.employees || []).find((e) => e._id === detailEmp._id);
        if (updated) setDetailEmp(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement RH.');
    } finally {
      setLoading(false);
    }
  }, [attendanceDate, detailEmp?._id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const filteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      const matchesDept = deptFilter === 'ALL' || e.department === deptFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        `${e.firstName} ${e.lastName}`.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q);
      return matchesDept && matchesSearch;
    });
  }, [employees, deptFilter, searchQuery]);

  const attendanceMap = useMemo(() => {
    return new Map(attendances.map((a) => [a.employeeId, a]));
  }, [attendances]);

  const openCreateEmployee = () => {
    setEditingEmp(null);
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setPosition('Réceptionniste');
    setDepartment('RECEPTION');
    setRole('RECEPTIONIST');
    setPermissions(rolePresets.RECEPTIONIST || []);
    setAssignedEstIds(establishment ? [establishment._id] : []);
    setUserAccountEmail('');
    setSalary('');
    setPhotoDataUrl(undefined);
    setPhotoPreview(undefined);
    setShowEmpModal(true);
  };

  const openEditEmployee = (emp: EmployeeRecord) => {
    setEditingEmp(emp);
    setFirstName(emp.firstName);
    setLastName(emp.lastName);
    setEmail(emp.email || '');
    setPhone(emp.phone || '');
    setPosition(emp.position);
    setDepartment(emp.department);
    setRole(emp.role);
    setPermissions(emp.permissions || []);
    setAssignedEstIds(emp.establishmentIds || []);
    setUserAccountEmail(emp.userAccountEmail || '');
    setSalary(String(emp.salary || ''));
    setPhotoDataUrl(undefined);
    setPhotoPreview(emp.photoUrl);
    setShowEmpModal(true);
  };

  const handleRoleChange = (nextRole: EmployeeRole) => {
    setRole(nextRole);
    if (rolePresets[nextRole]) {
      setPermissions(rolePresets[nextRole]);
    }
  };

  const togglePermission = (code: string) => {
    setPermissions((prev) =>
      prev.includes(code) ? prev.filter((p) => p !== code) : [...prev, code],
    );
  };

  const toggleEstAssignment = (id: string) => {
    setAssignedEstIds((prev) =>
      prev.includes(id) ? prev.filter((e) => e !== id) : [...prev, id],
    );
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDataUrl(reader.result);
        setPhotoPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) return;
    setSavingEmp(true);
    try {
      const body = {
        establishmentId: establishment?._id,
        establishmentIds: assignedEstIds,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        position: position.trim(),
        department,
        role,
        permissions,
        userAccountEmail: userAccountEmail.trim(),
        salary: Number(salary) || 0,
        photoDataUrl,
      };
      if (editingEmp) {
        await apiRequest(`/hotel/hr/employees/${editingEmp._id}`, {
          method: 'PATCH',
          body,
        });
        showToast('Profil employé mis à jour.');
      } else {
        await apiRequest('/hotel/hr/employees', {
          method: 'POST',
          body,
        });
        showToast('Employé ajouté avec permissions RBAC.');
      }
      setShowEmpModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur sauvegarde employé.');
    } finally {
      setSavingEmp(false);
    }
  };

  const handleToggleStatus = async (emp: EmployeeRecord) => {
    const nextStatus = emp.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiRequest(`/hotel/hr/employees/${emp._id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      showToast(nextStatus === 'ACTIVE' ? 'Compte réactivé.' : 'Compte désactivé.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur changement statut.');
    }
  };

  const handleDeleteEmployee = async (id: string) => {
    try {
      await apiRequest(`/hotel/hr/employees/${id}`, { method: 'DELETE' });
      if (detailEmp?._id === id) setDetailEmp(null);
      showToast('Employé supprimé.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression employé.');
    }
  };

  const handleRecordAttendance = async (
    employeeId: string,
    status: 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE',
  ) => {
    try {
      await apiRequest('/hotel/hr/attendance', {
        method: 'POST',
        body: {
          employeeId,
          date: attendanceDate,
          status,
          checkInTime:
            status === 'PRESENT' || status === 'LATE'
              ? new Date().toTimeString().slice(0, 5)
              : '',
        },
      });
      showToast('Présence enregistrée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement présence.');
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
            <p className="text-[11px] text-blue-200">RH &amp; Personnel</p>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300/70">
            Vues RH
          </p>
          <button
            type="button"
            onClick={() => setTab('directory')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'directory'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Users className="w-4 h-4" />
            Équipe &amp; Annuaire
          </button>
          <button
            type="button"
            onClick={() => setTab('schedule')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'schedule'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Calendar className="w-4 h-4" />
            Horaires hebdomadaires
          </button>
          <button
            type="button"
            onClick={() => setTab('attendance')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'attendance'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Clock className="w-4 h-4" />
            Présences &amp; Absences
          </button>
          <button
            type="button"
            onClick={() => setTab('rbac')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              tab === 'rbac'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Rôles &amp; Permissions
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
            to="/hotel/billing"
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-blue-100/75 hover:bg-white/10"
          >
            <CreditCard className="w-4 h-4" />
            Facturation
          </Link>
        </nav>
      </aside>

      {/* Main */}
      <main className="flex-1 p-5 lg:p-8 overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A]">
              RH &amp; Personnel — {establishment?.name || 'KadtEstate'}
            </h1>
            <p className="text-sm text-slate-500">
              Gestion des employés, horaires, présences et contrôle d&apos;accès RBAC
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateEmployee}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Ajouter un employé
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
            <p className="text-2xl font-bold text-[#0F172A]">{stats.totalEmployees}</p>
            <p className="text-xs font-medium text-blue-700 mt-1">Effectif total</p>
          </div>
          <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-4">
            <p className="text-2xl font-bold text-emerald-700">{stats.activeCount}</p>
            <p className="text-xs font-medium text-emerald-700 mt-1">Comptes actifs</p>
          </div>
          <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 p-4">
            <p className="text-2xl font-bold text-indigo-700">{stats.presentTodayCount}</p>
            <p className="text-xs font-medium text-indigo-700 mt-1">Présents aujourd&apos;hui</p>
          </div>
          <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-4">
            <p className="text-2xl font-bold text-amber-700">{stats.absentTodayCount}</p>
            <p className="text-xs font-medium text-amber-700 mt-1">Absents / Congés</p>
          </div>
        </div>

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
            Chargement du personnel...
          </div>
        ) : tab === 'directory' ? (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un employé, poste..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
              >
                <option value="ALL">Tous les départements</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {filteredEmployees.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
                <Users className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <p className="font-semibold text-slate-700">Aucun employé enregistré</p>
                <p className="text-sm text-slate-500 mt-1">
                  Ajoutez vos collaborateurs et définissez leurs rôles RBAC.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredEmployees.map((emp) => (
                  <div
                    key={emp._id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between space-y-4"
                  >
                    <div className="flex items-start gap-3.5">
                      {emp.photoUrl ? (
                        <img
                          src={emp.photoUrl}
                          alt={`${emp.firstName} ${emp.lastName}`}
                          className="w-14 h-14 rounded-2xl object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-lg shrink-0">
                          {emp.firstName[0]}
                          {emp.lastName[0]}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-bold text-slate-900 text-base truncate">
                            {emp.firstName} {emp.lastName}
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              emp.status === 'ACTIVE'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {emp.status === 'ACTIVE' ? 'Actif' : 'Désactivé'}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-blue-600 mt-0.5">
                          {ROLE_LABEL_MAP[emp.role] || emp.role}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {emp.position} • {emp.department}
                        </p>
                        {emp.userAccountEmail && (
                          <p className="text-[11px] text-slate-400 truncate mt-1">
                            Compte : {emp.userAccountEmail}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailEmp(emp);
                          setDetailTab('profile');
                        }}
                        className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Fiche
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditEmployee(emp)}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                        title="Modifier"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(emp)}
                        className={`p-2 rounded-xl ${
                          emp.status === 'ACTIVE'
                            ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                            : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        }`}
                        title={emp.status === 'ACTIVE' ? 'Désactiver le compte' : 'Réactiver'}
                      >
                        {emp.status === 'ACTIVE' ? (
                          <UserX className="w-4 h-4" />
                        ) : (
                          <UserCheck className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteEmployee(emp._id)}
                        className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100"
                        title="Supprimer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : tab === 'schedule' ? (
          /* ─── PLANNING HEBDOMADAIRE DES HORAIRES ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                Calendrier hebdomadaire des horaires
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Employé</th>
                    {(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const).map((d) => (
                      <th key={d} className="px-3 py-3 text-center">
                        {DAYS_FR[d]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((emp) => {
                    const shifts = emp.weeklySchedule?.length ? emp.weeklySchedule : DEFAULT_SHIFTS;
                    return (
                      <tr key={emp._id}>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {emp.firstName} {emp.lastName}
                          <div className="text-[11px] font-normal text-slate-500">
                            {ROLE_LABEL_MAP[emp.role] || emp.role}
                          </div>
                        </td>
                        {(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const).map((d) => {
                          const slot = shifts.find((s) => s.day === d);
                          return (
                            <td key={d} className="px-2 py-3 text-center">
                              {!slot || slot.isOff ? (
                                <span className="px-2 py-1 rounded bg-slate-100 text-slate-400">
                                  Repos
                                </span>
                              ) : (
                                <span className="px-2 py-1 rounded bg-blue-50 text-blue-700 font-semibold whitespace-nowrap">
                                  {slot.shiftStart}-{slot.shiftEnd}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === 'attendance' ? (
          /* ─── PRÉSENCES & ABSENCES ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">
                Feuille de présence — {attendanceDate}
              </h2>
              <input
                type="date"
                value={attendanceDate}
                onChange={(e) => setAttendanceDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="divide-y divide-slate-100">
              {employees.map((emp) => {
                const att = attendanceMap.get(emp._id);
                return (
                  <div
                    key={emp._id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 text-sm">
                        {emp.firstName} {emp.lastName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {ROLE_LABEL_MAP[emp.role] || emp.role} •{' '}
                        {att ? `Statut : ${att.status} ${att.checkInTime || ''}` : 'Non pointé'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { status: 'PRESENT', label: 'Présent', cls: 'bg-emerald-600 text-white' },
                          { status: 'LATE', label: 'Retard', cls: 'bg-amber-500 text-white' },
                          { status: 'ABSENT', label: 'Absent', cls: 'bg-rose-600 text-white' },
                          { status: 'LEAVE', label: 'Congé', cls: 'bg-blue-600 text-white' },
                        ] as const
                      ).map((btn) => (
                        <button
                          key={btn.status}
                          type="button"
                          onClick={() => void handleRecordAttendance(emp._id, btn.status)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                            att?.status === btn.status
                              ? btn.cls
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* ─── RÔLES & PERMISSIONS RBAC GRANULAIRES ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                Matrice RBAC — Rôles hôteliers et permissions granulaires
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Rôle</th>
                    <th className="px-4 py-3">Permissions accordées par défaut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ROLE_OPTIONS.map((r) => {
                    const perms = rolePresets[r.code] || [];
                    return (
                      <tr key={r.code}>
                        <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                          {r.label}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {perms.map((p) => (
                              <span
                                key={p}
                                className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-medium"
                              >
                                {ALL_PERMISSIONS.find((ap) => ap.code === p)?.label || p}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Modal Ajouter / Modifier Employé */}
      {showEmpModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEmployee}
            className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingEmp ? 'Modifier le collaborateur' : 'Ajouter un employé'}
              </h3>
              <button type="button" onClick={() => setShowEmpModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Prénom"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Nom"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email professionnel"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Téléphone"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <input
                type="text"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Poste exact"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.label}
                  </option>
                ))}
              </select>
              <select
                value={role}
                onChange={(e) => handleRoleChange(e.target.value as EmployeeRole)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    Rôle : {r.label}
                  </option>
                ))}
              </select>
              <input
                type="email"
                value={userAccountEmail}
                onChange={(e) => setUserAccountEmail(e.target.value)}
                placeholder="Email du compte utilisateur attribué"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Photo (upload Cloudinary)
                </label>
                <input type="file" accept="image/*" onChange={handlePhotoChange} className="text-xs" />
                {photoPreview && (
                  <img src={photoPreview} alt="Aperçu" className="mt-2 w-16 h-16 rounded-xl object-cover" />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Établissements affectés
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {establishments.map((est) => (
                    <button
                      key={est._id}
                      type="button"
                      onClick={() => toggleEstAssignment(est._id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                        assignedEstIds.includes(est._id)
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {est.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-slate-700 mb-1.5">
                Permissions granulaires RBAC
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {ALL_PERMISSIONS.map((perm) => (
                  <label
                    key={perm.code}
                    className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-lg cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={permissions.includes(perm.code)}
                      onChange={() => togglePermission(perm.code)}
                    />
                    {perm.label}
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingEmp}
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
            >
              {savingEmp ? 'Enregistrement...' : 'Enregistrer le collaborateur'}
            </button>
          </form>
        </div>
      )}

      {/* Fiche Individuelle Employé */}
      {detailEmp && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl my-8">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                {detailEmp.photoUrl ? (
                  <img
                    src={detailEmp.photoUrl}
                    alt={detailEmp.firstName}
                    className="w-12 h-12 rounded-xl object-cover"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                    {detailEmp.firstName[0]}
                    {detailEmp.lastName[0]}
                  </div>
                )}
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {detailEmp.firstName} {detailEmp.lastName}
                  </h3>
                  <p className="text-xs text-blue-600 font-semibold">
                    {ROLE_LABEL_MAP[detailEmp.role] || detailEmp.role} • {detailEmp.department}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setDetailEmp(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-slate-100 pb-2">
              {(
                [
                  { id: 'profile', label: 'Profil & Accès' },
                  { id: 'schedule', label: 'Horaires' },
                  { id: 'activity', label: 'Activités' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    detailTab === t.id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailTab === 'profile' ? (
              <div className="space-y-3 text-xs text-slate-700">
                <p>
                  <strong>Email :</strong> {detailEmp.email || '—'}
                </p>
                <p>
                  <strong>Téléphone :</strong> {detailEmp.phone || '—'}
                </p>
                <p>
                  <strong>Compte attribué :</strong> {detailEmp.userAccountEmail || 'Aucun'}
                </p>
                <div>
                  <strong>Permissions ({detailEmp.permissions.length}) :</strong>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {detailEmp.permissions.map((p) => (
                      <span key={p} className="px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                        {ALL_PERMISSIONS.find((ap) => ap.code === p)?.label || p}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : detailTab === 'schedule' ? (
              <div className="space-y-1.5 text-xs">
                {(detailEmp.weeklySchedule?.length ? detailEmp.weeklySchedule : DEFAULT_SHIFTS).map(
                  (s) => (
                    <div
                      key={s.day}
                      className="flex justify-between p-2 rounded-lg bg-slate-50 border border-slate-100"
                    >
                      <span className="font-semibold">{DAYS_FR[s.day]}</span>
                      <span>{s.isOff ? 'Repos' : `${s.shiftStart} - ${s.shiftEnd}`}</span>
                    </div>
                  ),
                )}
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                {(detailEmp.activityLog || []).slice().reverse().map((act, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <p className="font-semibold text-slate-900">{act.action}</p>
                    {act.details && <p className="text-slate-500">{act.details}</p>}
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {new Date(act.at).toLocaleString('fr-FR')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
