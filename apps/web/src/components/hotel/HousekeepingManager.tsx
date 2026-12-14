import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BedDouble,
  Bell,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  History,
  LayoutDashboard,
  PackageSearch,
  Plus,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  UtensilsCrossed,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api-client';

type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'INSPECTION' | 'DONE';
type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
type TaskType = 'CHECKOUT_CLEANING' | 'DAILY_CLEANING' | 'DEEP_CLEANING' | 'MAINTENANCE';
type ViewMode = 'kanban' | 'mobile' | 'rooms' | 'history';

interface TaskHistoryItem {
  action: string;
  actor: string;
  note: string;
  at: string;
}

interface DamagedEquipmentItem {
  item: string;
  description: string;
  reportedAt: string;
}

interface LostAndFoundItem {
  item: string;
  location: string;
  foundAt: string;
  claimed: boolean;
}

interface HousekeepingTask {
  _id: string;
  roomId: string;
  roomNumber: string;
  floor?: string | undefined;
  taskType: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  assignedTo?: string | undefined;
  dueDate?: string | undefined;
  checklistProgress: number;
  notes?: string | undefined;
  observations?: string | undefined;
  damagedEquipment: DamagedEquipmentItem[];
  lostAndFound: LostAndFoundItem[];
  maintenanceRequested: boolean;
  maintenanceDetails?: string | undefined;
  maintenanceResolved: boolean;
  managerNotified: boolean;
  inspectedBy?: string | undefined;
  history: TaskHistoryItem[];
  createdAt: string;
}

interface RoomSummary {
  _id: string;
  roomNumber: string;
  floor?: string | number | undefined;
  status: string;
  categoryName?: string | undefined;
}

interface DepartureSummary {
  _id: string;
  reference: string;
  guestName: string;
  roomNumber?: string | undefined;
  roomId?: string | undefined;
  checkOutDate: string;
  status: string;
}

interface HousekeepingOverviewData {
  establishment: { _id: string; name: string } | null;
  tasks: HousekeepingTask[];
  rooms: RoomSummary[];
  todayDepartures: DepartureSummary[];
  stats: {
    pendingCount: number;
    inProgressCount: number;
    inspectionCount: number;
    doneCount: number;
    cleaningRoomsCount: number;
    maintenanceAlertsCount: number;
  };
}

const KANBAN_COLUMNS: Array<{ status: TaskStatus; title: string; accent: string }> = [
  { status: 'PENDING', title: 'À nettoyer', accent: 'border-t-amber-500' },
  { status: 'IN_PROGRESS', title: 'En cours', accent: 'border-t-blue-500' },
  { status: 'INSPECTION', title: 'Inspection', accent: 'border-t-indigo-500' },
  { status: 'DONE', title: 'Terminé', accent: 'border-t-emerald-500' },
];

const PRIORITY_META: Record<TaskPriority, { label: string; badge: string }> = {
  LOW: { label: 'Basse', badge: 'bg-slate-100 text-slate-700' },
  MEDIUM: { label: 'Normale', badge: 'bg-blue-100 text-blue-700' },
  HIGH: { label: 'Haute', badge: 'bg-amber-100 text-amber-800' },
  URGENT: { label: 'Urgente', badge: 'bg-rose-100 text-rose-700' },
};

const TASK_TYPE_LABELS: Record<TaskType, string> = {
  CHECKOUT_CLEANING: 'Nettoyage départ',
  DAILY_CLEANING: 'Recouche quotidienne',
  DEEP_CLEANING: 'Grand ménage',
  MAINTENANCE: 'Intervention technique',
};

export function HousekeepingManager() {
  const [viewMode, setViewMode] = useState<ViewMode>('kanban');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [establishment, setEstablishment] = useState<{ _id: string; name: string } | null>(null);
  const [tasks, setTasks] = useState<HousekeepingTask[]>([]);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [departures, setDepartures] = useState<DepartureSummary[]>([]);
  const [stats, setStats] = useState({
    pendingCount: 0,
    inProgressCount: 0,
    inspectionCount: 0,
    doneCount: 0,
    cleaningRoomsCount: 0,
    maintenanceAlertsCount: 0,
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [agentFilter, setAgentFilter] = useState<string>('ALL');

  // Create Task Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoomId, setNewRoomId] = useState('');
  const [newTaskType, setNewTaskType] = useState<TaskType>('CHECKOUT_CLEANING');
  const [newPriority, setNewPriority] = useState<TaskPriority>('HIGH');
  const [newAssignedTo, setNewAssignedTo] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  // Task Detail / Incident Modal
  const [selectedTask, setSelectedTask] = useState<HousekeepingTask | null>(null);
  const [obsInput, setObsInput] = useState('');
  const [assignInput, setAssignInput] = useState('');
  const [incidentKind, setIncidentKind] = useState<
    'DAMAGED_EQUIPMENT' | 'LOST_AND_FOUND' | 'MAINTENANCE_REQUEST'
  >('DAMAGED_EQUIPMENT');
  const [incidentItem, setIncidentItem] = useState('');
  const [incidentDesc, setIncidentDesc] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<HousekeepingOverviewData>('/hotel/housekeeping/overview');
      setEstablishment(data.establishment);
      setTasks(data.tasks || []);
      setRooms(data.rooms || []);
      setDepartures(data.todayDepartures || []);
      setStats(
        data.stats || {
          pendingCount: 0,
          inProgressCount: 0,
          inspectionCount: 0,
          doneCount: 0,
          cleaningRoomsCount: 0,
          maintenanceAlertsCount: 0,
        },
      );
      if (selectedTask) {
        const updated = (data.tasks || []).find((t) => t._id === selectedTask._id);
        if (updated) setSelectedTask(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement housekeeping.');
    } finally {
      setLoading(false);
    }
  }, [selectedTask?._id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const agentNames = useMemo(() => {
    const set = new Set<string>();
    tasks.forEach((t) => {
      if (t.assignedTo?.trim()) set.add(t.assignedTo.trim());
    });
    return Array.from(set).sort();
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      const matchesPriority = priorityFilter === 'ALL' || t.priority === priorityFilter;
      const matchesAgent = agentFilter === 'ALL' || (t.assignedTo || '') === agentFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        t.roomNumber.toLowerCase().includes(q) ||
        (t.assignedTo || '').toLowerCase().includes(q) ||
        (t.notes || '').toLowerCase().includes(q);
      return matchesPriority && matchesAgent && matchesSearch;
    });
  }, [tasks, priorityFilter, agentFilter, searchQuery]);

  const allHistoryEvents = useMemo(() => {
    return tasks
      .flatMap((t) =>
        (t.history || []).map((h) => ({
          ...h,
          roomNumber: t.roomNumber,
          taskId: t._id,
        })),
      )
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [tasks]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomId) return;
    setCreatingTask(true);
    try {
      await apiRequest('/hotel/housekeeping/tasks', {
        method: 'POST',
        body: {
          establishmentId: establishment?._id,
          roomId: newRoomId,
          taskType: newTaskType,
          priority: newPriority,
          assignedTo: newAssignedTo.trim(),
          dueDate: newDueDate || undefined,
          notes: newNotes.trim(),
        },
      });
      setShowCreateModal(false);
      setNewNotes('');
      setNewAssignedTo('');
      showToast('Tâche housekeeping créée et statut chambre synchronisé.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création tâche.');
    } finally {
      setCreatingTask(false);
    }
  };

  const handleUpdateTask = async (
    taskId: string,
    payload: Record<string, unknown>,
    successMsg?: string,
  ) => {
    try {
      await apiRequest(`/hotel/housekeeping/tasks/${taskId}`, {
        method: 'PATCH',
        body: payload,
      });
      if (successMsg) showToast(successMsg);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour tâche.');
    }
  };

  const handleReportIncident = async (
    taskId: string,
    kind: 'DAMAGED_EQUIPMENT' | 'LOST_AND_FOUND' | 'MAINTENANCE_REQUEST' | 'NOTIFY_MANAGER',
    item?: string,
    description?: string,
  ) => {
    try {
      await apiRequest(`/hotel/housekeeping/tasks/${taskId}/incidents`, {
        method: 'POST',
        body: {
          kind,
          item: item?.trim(),
          description: description?.trim(),
        },
      });
      setIncidentItem('');
      setIncidentDesc('');
      showToast('Signalement enregistré et responsable notifié.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du signalement.');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      await apiRequest(`/hotel/housekeeping/tasks/${taskId}`, { method: 'DELETE' });
      if (selectedTask?._id === taskId) setSelectedTask(null);
      showToast('Tâche supprimée.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression tâche.');
    }
  };

  const openDetailModal = (task: HousekeepingTask) => {
    setSelectedTask(task);
    setObsInput(task.observations || '');
    setAssignInput(task.assignedTo || '');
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
            <p className="text-[11px] text-blue-200">Housekeeping</p>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300/70">
            Vues Housekeeping
          </p>
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              viewMode === 'kanban'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            Tableau Kanban
          </button>
          <button
            type="button"
            onClick={() => setViewMode('mobile')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              viewMode === 'mobile'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            Espace Mobile Agent
          </button>
          <button
            type="button"
            onClick={() => setViewMode('rooms')}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              viewMode === 'rooms'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <span className="flex items-center gap-3">
              <BedDouble className="w-4 h-4" />
              Chambres &amp; Départs
            </span>
            {stats.cleaningRoomsCount > 0 && (
              <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500 text-white font-semibold">
                {stats.cleaningRoomsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              viewMode === 'history'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-100/80 hover:bg-white/10'
            }`}
          >
            <History className="w-4 h-4" />
            Historique interventions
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
              Housekeeping &amp; Entretien — {establishment?.name || 'KadtEstate'}
            </h1>
            <p className="text-sm text-slate-500">
              Suivi du ménage, inspection des chambres, incidents et synchronisation des départs
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setNewRoomId(rooms[0]?._id || '');
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Créer une tâche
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

        {/* 5 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
          <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-4">
            <p className="text-2xl font-bold text-amber-700">{stats.pendingCount}</p>
            <p className="text-xs font-medium text-amber-700 mt-1">À nettoyer</p>
          </div>
          <div className="rounded-2xl bg-blue-50/80 border border-blue-100 p-4">
            <p className="text-2xl font-bold text-blue-700">{stats.inProgressCount}</p>
            <p className="text-xs font-medium text-blue-700 mt-1">En cours</p>
          </div>
          <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 p-4">
            <p className="text-2xl font-bold text-indigo-700">{stats.inspectionCount}</p>
            <p className="text-xs font-medium text-indigo-700 mt-1">Inspection</p>
          </div>
          <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-4">
            <p className="text-2xl font-bold text-emerald-700">{stats.doneCount}</p>
            <p className="text-xs font-medium text-emerald-700 mt-1">Terminées</p>
          </div>
          <div className="rounded-2xl bg-rose-50/80 border border-rose-100 p-4">
            <p className="text-2xl font-bold text-rose-700">{stats.maintenanceAlertsCount}</p>
            <p className="text-xs font-medium text-rose-700 mt-1">Alertes techniques</p>
          </div>
        </div>

        {/* Filters bar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-6 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher chambre, agent..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
            >
              <option value="ALL">Toutes priorités</option>
              <option value="URGENT">Urgente</option>
              <option value="HIGH">Haute</option>
              <option value="MEDIUM">Normale</option>
              <option value="LOW">Basse</option>
            </select>
            <select
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
            >
              <option value="ALL">Tous les agents</option>
              {agentNames.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
            Chargement du module housekeeping...
          </div>
        ) : viewMode === 'kanban' ? (
          /* ─── VUE 1: TABLEAU KANBAN 4 COLONNES ─── */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
            {KANBAN_COLUMNS.map((col) => {
              const colTasks = filteredTasks.filter((t) => t.status === col.status);
              return (
                <div
                  key={col.status}
                  className={`bg-white rounded-2xl border border-slate-200 border-t-4 ${col.accent} p-4 space-y-3`}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-slate-900 text-sm">{col.title}</h2>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-xs font-bold text-slate-700">
                      {colTasks.length}
                    </span>
                  </div>

                  {colTasks.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">Aucune tâche</p>
                  ) : (
                    <div className="space-y-3">
                      {colTasks.map((task) => {
                        const prio = PRIORITY_META[task.priority] || PRIORITY_META.MEDIUM;
                        return (
                          <div
                            key={task._id}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 hover:border-blue-300 transition"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-bold text-slate-900 text-sm">
                                  Chambre {task.roomNumber}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {TASK_TYPE_LABELS[task.taskType] || task.taskType}
                                </p>
                              </div>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${prio.badge}`}>
                                {prio.label}
                              </span>
                            </div>

                            <div className="flex items-center justify-between text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1">
                                <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                                {task.assignedTo || 'Non assignée'}
                              </span>
                              {task.dueDate && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                  <Clock className="w-3 h-3" />
                                  {new Date(task.dueDate).toLocaleTimeString('fr-FR', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              )}
                            </div>

                            {/* Progress Bar */}
                            <div className="space-y-1">
                              <div className="flex justify-between text-[10px] text-slate-500 font-semibold">
                                <span>Progression</span>
                                <span>{task.checklistProgress}%</span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className="h-full bg-blue-600 rounded-full transition-all"
                                  style={{ width: `${task.checklistProgress}%` }}
                                />
                              </div>
                            </div>

                            {/* Badges incidents */}
                            {(task.maintenanceRequested ||
                              task.damagedEquipment.length > 0 ||
                              task.lostAndFound.length > 0 ||
                              task.managerNotified) && (
                              <div className="flex flex-wrap gap-1">
                                {task.maintenanceRequested && !task.maintenanceResolved && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-semibold inline-flex items-center gap-1">
                                    <Wrench className="w-3 h-3" /> Tech
                                  </span>
                                )}
                                {task.damagedEquipment.length > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold inline-flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" /> Équip. ({task.damagedEquipment.length})
                                  </span>
                                )}
                                {task.lostAndFound.length > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-semibold inline-flex items-center gap-1">
                                    <PackageSearch className="w-3 h-3" /> Objet ({task.lostAndFound.length})
                                  </span>
                                )}
                                {task.managerNotified && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-semibold inline-flex items-center gap-1">
                                    <Bell className="w-3 h-3" /> Notifié
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Action buttons */}
                            <div className="flex gap-1.5 pt-1">
                              {task.status === 'PENDING' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateTask(
                                      task._id,
                                      { status: 'IN_PROGRESS' },
                                      `Nettoyage Ch. ${task.roomNumber} démarré.`,
                                    )
                                  }
                                  className="flex-1 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold"
                                >
                                  Démarrer
                                </button>
                              )}
                              {task.status === 'IN_PROGRESS' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateTask(
                                      task._id,
                                      { status: 'INSPECTION' },
                                      `Ch. ${task.roomNumber} envoyée en inspection.`,
                                    )
                                  }
                                  className="flex-1 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold"
                                >
                                  Inspection
                                </button>
                              )}
                              {task.status === 'INSPECTION' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateTask(
                                      task._id,
                                      { status: 'DONE' },
                                      `Ch. ${task.roomNumber} validée et disponible.`,
                                    )
                                  }
                                  className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold"
                                >
                                  Valider
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openDetailModal(task)}
                                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold hover:bg-slate-100"
                              >
                                Gérer
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : viewMode === 'mobile' ? (
          /* ─── VUE 2: ESPACE MOBILE AGENT SIMPLIFIÉ ─── */
          <div className="max-w-xl mx-auto space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-blue-600" />
                <h2 className="font-bold text-slate-900 text-base">Mode Agent Mobile</h2>
              </div>
              <span className="text-xs text-slate-500">
                {filteredTasks.filter((t) => t.status !== 'DONE').length} chambre(s) active(s)
              </span>
            </div>
            {filteredTasks
              .filter((t) => t.status !== 'DONE')
              .map((task) => (
                <div
                  key={task._id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xl font-bold text-slate-900">Chambre {task.roomNumber}</h3>
                      <p className="text-xs text-slate-500">
                        {TASK_TYPE_LABELS[task.taskType]} • {task.assignedTo || 'À prendre'}
                      </p>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${PRIORITY_META[task.priority].badge}`}>
                      {PRIORITY_META[task.priority].label}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateTask(
                          task._id,
                          { status: task.status === 'PENDING' ? 'IN_PROGRESS' : 'INSPECTION' },
                          'Progression enregistrée.',
                        )
                      }
                      className="py-3 rounded-xl bg-blue-600 text-white font-bold text-sm"
                    >
                      {task.status === 'PENDING' ? 'Commencer' : 'Terminer ménage'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openDetailModal(task)}
                      className="py-3 rounded-xl bg-slate-100 text-slate-800 font-bold text-sm"
                    >
                      Signaler / Notes
                    </button>
                  </div>
                </div>
              ))}
          </div>
        ) : viewMode === 'rooms' ? (
          /* ─── VUE 3: CHAMBRES À NETTOYER & DÉPARTS ─── */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900">
                Chambres nécessitant un entretien ({stats.cleaningRoomsCount})
              </h2>
              <div className="space-y-2.5">
                {rooms
                  .filter((r) => r.status === 'CLEANING' || r.status === 'MAINTENANCE')
                  .map((r) => (
                    <div
                      key={r._id}
                      className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <div>
                        <p className="font-bold text-slate-900 text-sm">Chambre {r.roomNumber}</p>
                        <p className="text-xs text-slate-500">
                          {r.categoryName || 'Standard'} • Statut : {r.status}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setNewRoomId(r._id);
                          setNewTaskType(r.status === 'MAINTENANCE' ? 'MAINTENANCE' : 'CHECKOUT_CLEANING');
                          setShowCreateModal(true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                      >
                        + Tâche
                      </button>
                    </div>
                  ))}
                {stats.cleaningRoomsCount === 0 && (
                  <p className="text-sm text-slate-500">Toutes les chambres sont propres.</p>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900">
                Départs récents / prévus ({departures.length})
              </h2>
              <div className="space-y-2.5 max-h-96 overflow-y-auto">
                {departures.map((d) => (
                  <div
                    key={d._id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 text-sm">
                        Ch. {d.roomNumber || 'N/A'} — {d.guestName}
                      </p>
                      <p className="text-xs text-slate-500">
                        Réf {d.reference} • {d.status} • Départ{' '}
                        {new Date(d.checkOutDate).toLocaleDateString('fr-FR')}
                      </p>
                    </div>
                    {d.roomId && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewRoomId(d.roomId || '');
                          setNewTaskType('CHECKOUT_CLEANING');
                          setShowCreateModal(true);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                      >
                        Planifier
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* ─── VUE 4: HISTORIQUE DES INTERVENTIONS ─── */
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                Historique des interventions ({allHistoryEvents.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {allHistoryEvents.map((ev, idx) => (
                <div key={idx} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Chambre {ev.roomNumber} — {ev.action}
                    </p>
                    {ev.note && <p className="text-xs text-slate-500">{ev.note}</p>}
                  </div>
                  <div className="text-right text-xs text-slate-500 shrink-0">
                    <p className="font-medium text-slate-700">{ev.actor}</p>
                    <p>{new Date(ev.at).toLocaleString('fr-FR')}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Modal Créer Tâche */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTask}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Créer une tâche housekeeping</h3>
              <button type="button" onClick={() => setShowCreateModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <select
              required
              value={newRoomId}
              onChange={(e) => setNewRoomId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            >
              <option value="">-- Choisir une chambre --</option>
              {rooms.map((r) => (
                <option key={r._id} value={r._id}>
                  Chambre {r.roomNumber} ({r.status})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={newTaskType}
                onChange={(e) => setNewTaskType(e.target.value as TaskType)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="CHECKOUT_CLEANING">Nettoyage départ</option>
                <option value="DAILY_CLEANING">Recouche</option>
                <option value="DEEP_CLEANING">Grand ménage</option>
                <option value="MAINTENANCE">Maintenance</option>
              </select>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="URGENT">Urgente</option>
                <option value="HIGH">Haute</option>
                <option value="MEDIUM">Normale</option>
                <option value="LOW">Basse</option>
              </select>
            </div>
            <input
              type="text"
              value={newAssignedTo}
              onChange={(e) => setNewAssignedTo(e.target.value)}
              placeholder="Agent assigné (ex: Mariam Traoré)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Délai souhaité (optionnel)
              </label>
              <input
                type="datetime-local"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Instructions pour l'agent..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={creatingTask}
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
            >
              {creatingTask ? 'Création...' : 'Enregistrer la tâche'}
            </button>
          </form>
        </div>
      )}

      {/* Modal Détails, Incidents, Observations & Validation */}
      {selectedTask && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-5 shadow-xl my-8">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-xl font-bold text-slate-900">
                  Chambre {selectedTask.roomNumber} — {TASK_TYPE_LABELS[selectedTask.taskType]}
                </h3>
                <p className="text-xs text-slate-500">
                  Statut : {selectedTask.status} • Progression : {selectedTask.checklistProgress}%
                </p>
              </div>
              <button type="button" onClick={() => setSelectedTask(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            {/* Assignation & Observations */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Agent attribué
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={assignInput}
                    onChange={(e) => setAssignInput(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateTask(
                        selectedTask._id,
                        { assignedTo: assignInput },
                        'Agent mis à jour.',
                      )
                    }
                    className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                  >
                    OK
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Statut Kanban
                </label>
                <select
                  value={selectedTask.status}
                  onChange={(e) =>
                    void handleUpdateTask(
                      selectedTask._id,
                      { status: e.target.value },
                      'Statut mis à jour.',
                    )
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="PENDING">À nettoyer</option>
                  <option value="IN_PROGRESS">En cours</option>
                  <option value="INSPECTION">Inspection</option>
                  <option value="DONE">Terminé (libère la chambre)</option>
                </select>
              </div>
            </div>

            {/* Observations */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-600">Observations</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={obsInput}
                  onChange={(e) => setObsInput(e.target.value)}
                  placeholder="Observations de nettoyage ou d'inspection..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() =>
                    void handleUpdateTask(
                      selectedTask._id,
                      { observations: obsInput },
                      'Observations enregistrées.',
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                >
                  Enregistrer
                </button>
              </div>
            </div>

            {/* Signaler incident / objet oublié / maintenance */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <p className="text-xs font-bold text-slate-700 uppercase">
                Signalements &amp; Maintenance
              </p>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={incidentKind}
                  onChange={(e) => setIncidentKind(e.target.value as typeof incidentKind)}
                  className="col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
                >
                  <option value="DAMAGED_EQUIPMENT">Équipement endommagé</option>
                  <option value="LOST_AND_FOUND">Objet oublié par un client</option>
                  <option value="MAINTENANCE_REQUEST">Demander intervention technique</option>
                </select>
                <input
                  type="text"
                  value={incidentItem}
                  onChange={(e) => setIncidentItem(e.target.value)}
                  placeholder="Objet / Équipement (ex: Climatiseur, Montre...)"
                  className="col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={incidentDesc}
                  onChange={(e) => setIncidentDesc(e.target.value)}
                  placeholder="Détails / Emplacement..."
                  className="col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    void handleReportIncident(
                      selectedTask._id,
                      incidentKind,
                      incidentItem,
                      incidentDesc,
                    )
                  }
                  className="py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
                >
                  Signaler
                </button>
              </div>

              {selectedTask.maintenanceRequested && !selectedTask.maintenanceResolved && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between">
                  <div className="text-xs text-rose-800">
                    <strong>Maintenance requise :</strong> {selectedTask.maintenanceDetails}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateTask(
                        selectedTask._id,
                        { maintenanceResolved: true },
                        'Intervention technique clôturée.',
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Résoudre
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() =>
                  void handleReportIncident(
                    selectedTask._id,
                    'NOTIFY_MANAGER',
                    undefined,
                    'Notification manuelle depuis le tableau housekeeping',
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 text-blue-700 text-xs font-semibold"
              >
                <Bell className="w-3.5 h-3.5" />
                Notifier responsable
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleDeleteTask(selectedTask._id)}
                  className="p-2 rounded-xl bg-rose-50 text-rose-600"
                  title="Supprimer la tâche"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                {selectedTask.status !== 'DONE' && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateTask(
                        selectedTask._id,
                        { status: 'DONE' },
                        `Chambre ${selectedTask.roomNumber} validée !`,
                      )
                    }
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                  >
                    Confirmer nettoyage
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
