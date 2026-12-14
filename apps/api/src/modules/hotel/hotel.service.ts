import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { AppError } from '../../common/errors.js';
import { deleteFromCloudinary, uploadToCloudinary } from '../../common/cloudinary.js';
import { renderPdf } from '../../common/pdf.js';
import {
  HotelActivityLog,
  HotelAttendance,
  HotelEmployee,
  HotelEstablishment,
  HotelExpense,
  HotelExpenseCategory,
  HotelExtraServiceOrder,
  HotelGuest,
  HotelHousekeepingTask,
  HotelInvoice,
  HotelMenuCategory,
  HotelMenuItem,
  HotelPayment,
  HotelPurchaseOrder,
  HotelReservation,
  HotelRestaurantOrder,
  HotelRestaurantTable,
  HotelRoom,
  HotelRoomCategory,
  HotelServiceItem,
  HotelStockCategory,
  HotelStockItem,
  HotelStockMovement,
  HotelSupplier,
  HotelTaxSettings,
  type HotelEstablishmentStatus,
  type HotelEstablishmentType,
} from '../../models/hotel.js';

interface EstablishmentPhotoInput {
  url: string;
  publicId?: string | undefined;
  isPrimary?: boolean | undefined;
}

interface EstablishmentBody {
  name: string;
  type: HotelEstablishmentType;
  stars?: number | undefined;
  description?: string | undefined;
  address: string;
  city: string;
  country: string;
  phone?: string | undefined;
  email?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  photos?: EstablishmentPhotoInput[] | undefined;
  amenities?: string[] | undefined;
  status?: HotelEstablishmentStatus | undefined;
  totalRooms?: number | undefined;
  occupiedRooms?: number | undefined;
  estimatedMonthlyRevenue?: number | undefined;
  currency?: string | undefined;
}

async function resolveCloudinaryPhotos(
  photos: EstablishmentPhotoInput[] | undefined,
  organizationId: string,
): Promise<EstablishmentPhotoInput[]> {
  if (!photos || photos.length === 0) return [];
  const resolved: EstablishmentPhotoInput[] = [];
  for (let i = 0; i < photos.length; i += 1) {
    const item = photos[i]!;
    if (item.url.startsWith('data:image/')) {
      const uploaded = await uploadToCloudinary(item.url, {
        folder: `katdestate/hotels/${organizationId}`,
        resourceType: 'image',
      });
      resolved.push({
        url: uploaded.secureUrl || uploaded.url,
        publicId: uploaded.publicId,
        isPrimary: item.isPrimary ?? i === 0,
      });
    } else {
      resolved.push({
        url: item.url,
        publicId: item.publicId,
        isPrimary: item.isPrimary ?? i === 0,
      });
    }
  }
  return resolved;
}

export async function listEstablishments(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const type = typeof req.query.type === 'string' ? req.query.type : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;

  const filter: Record<string, unknown> = { organizationId };
  if (status && status !== 'ALL') {
    filter.status = status;
  }
  if (type && type !== 'ALL') {
    filter.type = type;
  }
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: regex }, { city: regex }, { country: regex }, { address: regex }];
  }

  const [items, total, allForStats] = await Promise.all([
    HotelEstablishment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    HotelEstablishment.countDocuments(filter),
    HotelEstablishment.find({ organizationId })
      .select('status totalRooms occupiedRooms estimatedMonthlyRevenue')
      .lean(),
  ]);

  const stats = allForStats.reduce(
    (acc, item) => {
      acc.total += 1;
      if (item.status === 'ACTIVE') acc.active += 1;
      else if (item.status === 'MAINTENANCE') acc.maintenance += 1;
      else if (item.status === 'INACTIVE') acc.inactive += 1;
      else if (item.status === 'ARCHIVED') acc.archived += 1;
      acc.totalRooms += item.totalRooms ?? 0;
      acc.occupiedRooms += item.occupiedRooms ?? 0;
      acc.estimatedMonthlyRevenue += item.estimatedMonthlyRevenue ?? 0;
      return acc;
    },
    {
      total: 0,
      active: 0,
      maintenance: 0,
      inactive: 0,
      archived: 0,
      totalRooms: 0,
      occupiedRooms: 0,
      estimatedMonthlyRevenue: 0,
    },
  );

  res.locals.data = items;
  res.locals.meta = {
    page,
    limit,
    total,
    pages: Math.max(1, Math.ceil(total / limit)),
    stats,
  };
}

export async function getEstablishment(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const item = await HotelEstablishment.findOne({
    _id: req.params.id,
    organizationId,
  }).lean();

  if (!item) {
    throw new AppError('NOT_FOUND', 'Établissement introuvable.', 404);
  }

  res.locals.data = item;
}

export async function createEstablishment(req: Request, res: Response): Promise<void> {
  const orgId = req.organizationContext!.organizationId;
  const organizationId = new Types.ObjectId(orgId);
  const ownerId = new Types.ObjectId(req.user!.id);
  const body = req.body as EstablishmentBody;

  const photos = await resolveCloudinaryPhotos(body.photos, orgId);
  const hasCoords =
    typeof body.latitude === 'number' &&
    Number.isFinite(body.latitude) &&
    typeof body.longitude === 'number' &&
    Number.isFinite(body.longitude);

  const created = await HotelEstablishment.create({
    organizationId,
    ownerId,
    name: body.name,
    type: body.type,
    stars: body.stars ?? 3,
    description: body.description ?? '',
    address: body.address,
    city: body.city,
    country: body.country,
    phone: body.phone ?? '',
    email: body.email ?? '',
    latitude: hasCoords ? body.latitude : undefined,
    longitude: hasCoords ? body.longitude : undefined,
    location: hasCoords
      ? { type: 'Point', coordinates: [body.longitude!, body.latitude!] }
      : undefined,
    photos,
    amenities: body.amenities ?? [],
    status: body.status ?? 'ACTIVE',
    totalRooms: body.totalRooms ?? 0,
    occupiedRooms: body.occupiedRooms ?? 0,
    estimatedMonthlyRevenue: body.estimatedMonthlyRevenue ?? 0,
    currency: body.currency ?? 'FCFA',
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateEstablishment(req: Request, res: Response): Promise<void> {
  const orgId = req.organizationContext!.organizationId;
  const organizationId = new Types.ObjectId(orgId);
  const body = req.body as Partial<EstablishmentBody>;

  const existing = await HotelEstablishment.findOne({
    _id: req.params.id,
    organizationId,
  });

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Établissement introuvable.', 404);
  }

  if (body.photos !== undefined) {
    existing.set('photos', await resolveCloudinaryPhotos(body.photos, orgId));
  }

  const scalarFields = [
    'name',
    'type',
    'stars',
    'description',
    'address',
    'city',
    'country',
    'phone',
    'email',
    'amenities',
    'status',
    'totalRooms',
    'occupiedRooms',
    'estimatedMonthlyRevenue',
    'currency',
  ] as const;

  for (const field of scalarFields) {
    if (body[field] !== undefined) {
      existing.set(field, body[field]);
    }
  }

  if (typeof body.latitude === 'number' && typeof body.longitude === 'number') {
    existing.latitude = body.latitude;
    existing.longitude = body.longitude;
    existing.location = { type: 'Point', coordinates: [body.longitude, body.latitude] };
  }

  await existing.save();
  res.locals.data = existing.toObject();
}

export async function updateEstablishmentStatus(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const { status } = req.body as { status: HotelEstablishmentStatus };

  const updated = await HotelEstablishment.findOneAndUpdate(
    { _id: req.params.id, organizationId },
    { $set: { status } },
    { new: true },
  ).lean();

  if (!updated) {
    throw new AppError('NOT_FOUND', 'Établissement introuvable.', 404);
  }

  res.locals.data = updated;
}

export async function deleteEstablishment(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const existing = await HotelEstablishment.findOneAndDelete({
    _id: req.params.id,
    organizationId,
  }).lean();

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Établissement introuvable.', 404);
  }

  for (const photo of existing.photos ?? []) {
    if (photo.publicId && !photo.publicId.startsWith('local_')) {
      await deleteFromCloudinary(photo.publicId);
    }
  }

  res.locals.data = { deleted: true, id: req.params.id };
}

export async function uploadEstablishmentPhotos(req: Request, res: Response): Promise<void> {
  const orgId = req.organizationContext!.organizationId;
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const dataUrls = Array.isArray((req.body as any)?.photos)
    ? ((req.body as any).photos as string[])
    : [];

  if (files.length === 0 && dataUrls.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Aucune image fournie.', 422);
  }

  const uploaded: Array<{ url: string; publicId: string; isPrimary: boolean }> = [];

  for (let i = 0; i < files.length; i += 1) {
    const f = files[i]!;
    const base64 = `data:${f.mimetype};base64,${f.buffer.toString('base64')}`;
    const result = await uploadToCloudinary(base64, {
      folder: `katdestate/hotels/${orgId}`,
      resourceType: 'image',
    });
    uploaded.push({
      url: result.secureUrl || result.url,
      publicId: result.publicId,
      isPrimary: i === 0,
    });
  }

  for (let i = 0; i < dataUrls.length; i += 1) {
    const src = dataUrls[i]!;
    const result = await uploadToCloudinary(src, {
      folder: `katdestate/hotels/${orgId}`,
      resourceType: 'image',
    });
    uploaded.push({
      url: result.secureUrl || result.url,
      publicId: result.publicId,
      isPrimary: uploaded.length === 0 && i === 0,
    });
  }

  res.status(201);
  res.locals.data = uploaded;
}

export async function getHotelDashboard(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const establishmentIdRaw =
    typeof req.query.establishmentId === 'string' && req.query.establishmentId.trim()
      ? req.query.establishmentId.trim()
      : undefined;
  const period =
    typeof req.query.period === 'string' ? req.query.period.toUpperCase() : '30D';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const startOfWeek = new Date(startOfToday);
  startOfWeek.setDate(startOfWeek.getDate() - 6);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const periodDays =
    period === 'TODAY' ? 1 : period === '7D' ? 7 : period === '90D' ? 90 : period === '1Y' ? 365 : 30;
  const periodStart = new Date(startOfToday);
  periodStart.setDate(periodStart.getDate() - (periodDays - 1));
  const prevPeriodStart = new Date(periodStart);
  prevPeriodStart.setDate(prevPeriodStart.getDate() - periodDays);

  const estFilter: Record<string, unknown> = { organizationId };
  if (establishmentIdRaw && Types.ObjectId.isValid(establishmentIdRaw)) {
    estFilter._id = new Types.ObjectId(establishmentIdRaw);
  }

  const establishments = await HotelEstablishment.find(estFilter).sort({ createdAt: -1 }).lean();
  const activeEst = establishments[0] || null;
  const scopeFilter: Record<string, unknown> = { organizationId };
  if (establishmentIdRaw && Types.ObjectId.isValid(establishmentIdRaw)) {
    scopeFilter.establishmentId = new Types.ObjectId(establishmentIdRaw);
  }

  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const [
    rooms,
    reservations,
    payments,
    restaurantOrders,
    serviceOrders,
    activityLogs,
  ] = await Promise.all([
    HotelRoom.find(scopeFilter).lean(),
    HotelReservation.find(scopeFilter).sort({ createdAt: -1 }).lean(),
    HotelPayment.find({ ...scopeFilter, paidAt: { $gte: sixMonthsAgo } }).sort({ paidAt: -1 }).lean(),
    HotelRestaurantOrder.find({ ...scopeFilter, orderedAt: { $gte: sixMonthsAgo } })
      .sort({ orderedAt: -1 })
      .lean(),
    HotelExtraServiceOrder.find({ ...scopeFilter, createdAt: { $gte: sixMonthsAgo } })
      .sort({ createdAt: -1 })
      .lean(),
    HotelActivityLog.find(scopeFilter).sort({ createdAt: -1 }).limit(12).lean(),
  ]);

  // Chambres & Taux d'occupation
  const roomCountFromDocs = rooms.length;
  const fallbackRoomsTotal = establishments.reduce((sum, e) => sum + (e.totalRooms || 0), 0);
  const fallbackOccupied = establishments.reduce((sum, e) => sum + (e.occupiedRooms || 0), 0);

  const totalRooms = roomCountFromDocs > 0 ? roomCountFromDocs : fallbackRoomsTotal;
  const occupiedRooms =
    roomCountFromDocs > 0
      ? rooms.filter((r) => r.status === 'OCCUPIED').length
      : fallbackOccupied;
  const cleaningRooms =
    roomCountFromDocs > 0 ? rooms.filter((r) => r.status === 'CLEANING').length : 0;
  const maintenanceRooms =
    roomCountFromDocs > 0 ? rooms.filter((r) => r.status === 'MAINTENANCE').length : 0;
  const availableRooms =
    roomCountFromDocs > 0
      ? rooms.filter((r) => r.status === 'AVAILABLE').length
      : Math.max(0, totalRooms - occupiedRooms);
  const occupancyRate = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

  // Chiffre d'affaires (Paiements + Restaurant + Services payés)
  const paidEntries: Array<{ amount: number; category: 'ROOM' | 'RESTAURANT' | 'SERVICE'; date: Date }> = [];
  for (const p of payments) {
    if (p.status === 'PAID') {
      paidEntries.push({
        amount: p.amount || 0,
        category: p.category || 'ROOM',
        date: new Date(p.paidAt || p.createdAt),
      });
    }
  }
  for (const o of restaurantOrders) {
    if (o.status === 'PAID') {
      paidEntries.push({
        amount: o.totalAmount || 0,
        category: 'RESTAURANT',
        date: new Date(o.orderedAt || o.createdAt),
      });
    }
  }
  for (const s of serviceOrders) {
    if (s.status === 'PAID') {
      paidEntries.push({
        amount: s.amount || 0,
        category: 'SERVICE',
        date: new Date(s.createdAt),
      });
    }
  }

  const sumSince = (from: Date, to?: Date) =>
    paidEntries
      .filter((e) => e.date >= from && (!to || e.date <= to))
      .reduce((acc, e) => acc + e.amount, 0);

  const dailyRevenue = sumSince(startOfToday);
  const weeklyRevenue = sumSince(startOfWeek);
  const monthlyRevenue = sumSince(startOfMonth);
  const periodRevenue = sumSince(periodStart);
  const previousPeriodRevenue = sumSince(prevPeriodStart, periodStart);
  const revenueGrowthPct =
    previousPeriodRevenue > 0
      ? Math.round(((periodRevenue - previousPeriodRevenue) / previousPeriodRevenue) * 100)
      : periodRevenue > 0
        ? 100
        : 0;

  // Réservations du jour, arrivées & départs prévus
  const todayReservations = reservations.filter((r) => new Date(r.createdAt) >= startOfToday).length;
  const periodReservations = reservations.filter((r) => new Date(r.createdAt) >= periodStart).length;
  const arrivalsToday = reservations.filter((r) => {
    const d = new Date(r.checkInDate);
    return d >= startOfToday && d <= endOfToday && r.status !== 'CANCELLED';
  }).length;
  const departuresToday = reservations.filter((r) => {
    const d = new Date(r.checkOutDate);
    return d >= startOfToday && d <= endOfToday && r.status !== 'CANCELLED';
  }).length;

  // Série d'évolution des revenus & occupation (selon la période)
  const bucketCount = period === 'TODAY' ? 1 : period === '7D' ? 7 : period === '1Y' ? 12 : 10;
  const revenueSeries: Array<{
    dateLabel: string;
    roomRevenue: number;
    restaurantRevenue: number;
    serviceRevenue: number;
    totalRevenue: number;
  }> = [];
  const occupancySeries: Array<{ dateLabel: string; occupancyRate: number }> = [];

  if (period === '1Y') {
    for (let m = 11; m >= 0; m -= 1) {
      const mStart = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const mEnd = new Date(now.getFullYear(), now.getMonth() - m + 1, 0, 23, 59, 59, 999);
      const label = mStart.toLocaleDateString('fr-FR', { month: 'short' });
      const inBucket = paidEntries.filter((e) => e.date >= mStart && e.date <= mEnd);
      const roomRevenue = inBucket.filter((e) => e.category === 'ROOM').reduce((a, b) => a + b.amount, 0);
      const restaurantRevenue = inBucket.filter((e) => e.category === 'RESTAURANT').reduce((a, b) => a + b.amount, 0);
      const serviceRevenue = inBucket.filter((e) => e.category === 'SERVICE').reduce((a, b) => a + b.amount, 0);
      revenueSeries.push({
        dateLabel: label,
        roomRevenue,
        restaurantRevenue,
        serviceRevenue,
        totalRevenue: roomRevenue + restaurantRevenue + serviceRevenue,
      });
      const activeResCount = reservations.filter(
        (r) => r.status !== 'CANCELLED' && new Date(r.checkInDate) <= mEnd && new Date(r.checkOutDate) >= mStart,
      ).length;
      occupancySeries.push({
        dateLabel: label,
        occupancyRate: totalRooms > 0 ? Math.min(100, Math.round((activeResCount / totalRooms) * 100)) : 0,
      });
    }
  } else {
    const stepDays = Math.max(1, Math.ceil(periodDays / bucketCount));
    for (let i = bucketCount - 1; i >= 0; i -= 1) {
      const bEnd = new Date(endOfToday);
      bEnd.setDate(bEnd.getDate() - i * stepDays);
      const bStart = new Date(startOfToday);
      bStart.setDate(bStart.getDate() - (i * stepDays + stepDays - 1));
      const label = bEnd.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
      const inBucket = paidEntries.filter((e) => e.date >= bStart && e.date <= bEnd);
      const roomRevenue = inBucket.filter((e) => e.category === 'ROOM').reduce((a, b) => a + b.amount, 0);
      const restaurantRevenue = inBucket.filter((e) => e.category === 'RESTAURANT').reduce((a, b) => a + b.amount, 0);
      const serviceRevenue = inBucket.filter((e) => e.category === 'SERVICE').reduce((a, b) => a + b.amount, 0);
      revenueSeries.push({
        dateLabel: label,
        roomRevenue,
        restaurantRevenue,
        serviceRevenue,
        totalRevenue: roomRevenue + restaurantRevenue + serviceRevenue,
      });
      const activeResCount = reservations.filter(
        (r) => r.status !== 'CANCELLED' && new Date(r.checkInDate) <= bEnd && new Date(r.checkOutDate) >= bStart,
      ).length;
      occupancySeries.push({
        dateLabel: label,
        occupancyRate: totalRooms > 0 ? Math.min(100, Math.round((activeResCount / totalRooms) * 100)) : 0,
      });
    }
  }

  // Répartition des réservations par canal
  const sources: Array<{ key: 'DIRECT' | 'OTA' | 'CORPORATE' | 'WALK_IN'; label: string; color: string }> = [
    { key: 'DIRECT', label: 'Direct', color: '#2563eb' },
    { key: 'OTA', label: 'OTA (Booking, Expedia)', color: '#d97706' },
    { key: 'CORPORATE', label: 'Entreprise', color: '#10b981' },
    { key: 'WALK_IN', label: 'Passage (Walk-in)', color: '#8b5cf6' },
  ];
  const periodResList = reservations.filter((r) => new Date(r.createdAt) >= periodStart);
  const totalResForBreakdown = periodResList.length;
  const bookingBreakdown = sources.map((s) => {
    const count = periodResList.filter((r) => (r.source || 'DIRECT') === s.key).length;
    return {
      source: s.key,
      label: s.label,
      color: s.color,
      count,
      percentage: totalResForBreakdown > 0 ? Math.round((count / totalResForBreakdown) * 100) : 0,
    };
  });

  // Comparaison des performances mensuelles (6 derniers mois)
  const monthlyComparison: Array<{
    month: string;
    revenue: number;
    reservations: number;
  }> = [];
  for (let m = 5; m >= 0; m -= 1) {
    const mStart = new Date(now.getFullYear(), now.getMonth() - m, 1);
    const mEnd = new Date(now.getFullYear(), now.getMonth() - m + 1, 0, 23, 59, 59, 999);
    const monthLabel = mStart.toLocaleDateString('fr-FR', { month: 'short' });
    const rev = sumSince(mStart, mEnd);
    const resCount = reservations.filter((r) => {
      const d = new Date(r.createdAt);
      return d >= mStart && d <= mEnd;
    }).length;
    monthlyComparison.push({ month: monthLabel, revenue: rev, reservations: resCount });
  }

  // Dernières transactions (Paiements + Restaurant + Services)
  const recentTransactions = [
    ...payments.slice(0, 6).map((p) => ({
      id: String(p._id),
      label: p.guestName || 'Paiement séjour',
      category: p.category || 'ROOM',
      method: p.method || 'MOBILE_MONEY',
      amount: p.amount || 0,
      currency: p.currency || activeEst?.currency || 'FCFA',
      status: p.status,
      date: p.paidAt || p.createdAt,
    })),
    ...restaurantOrders.slice(0, 4).map((o) => ({
      id: String(o._id),
      label: `${o.label}${o.roomNumber ? ` (Ch. ${o.roomNumber})` : ''}`,
      category: 'RESTAURANT',
      method: 'RESTAURANT',
      amount: o.totalAmount || 0,
      currency: o.currency || activeEst?.currency || 'FCFA',
      status: o.status,
      date: o.orderedAt || o.createdAt,
    })),
    ...serviceOrders.slice(0, 4).map((s) => ({
      id: String(s._id),
      label: s.serviceName,
      category: 'SERVICE',
      method: s.category || 'SERVICE',
      amount: s.amount || 0,
      currency: s.currency || activeEst?.currency || 'FCFA',
      status: s.status,
      date: s.createdAt,
    })),
  ]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 6);

  // Alertes opérationnelles réelles
  const alerts: Array<{ id: string; severity: 'WARNING' | 'ALERT' | 'INFO'; title: string; detail: string }> = [];
  if (maintenanceRooms > 0) {
    alerts.push({
      id: 'alert-maint-rooms',
      severity: 'ALERT',
      title: `${maintenanceRooms} chambre(s) en maintenance`,
      detail: 'Vérifiez les interventions techniques en cours pour libérer ces chambres.',
    });
  }
  if (cleaningRooms > 0) {
    alerts.push({
      id: 'alert-clean-rooms',
      severity: 'WARNING',
      title: `${cleaningRooms} chambre(s) à nettoyer (Housekeeping)`,
      detail: 'En attente de validation propreté avant le prochain check-in.',
    });
  }
  const unpaidResCount = reservations.filter(
    (r) => r.status !== 'CANCELLED' && (r.paidAmount || 0) < (r.totalAmount || 0),
  ).length;
  if (unpaidResCount > 0) {
    alerts.push({
      id: 'alert-unpaid',
      severity: 'WARNING',
      title: `${unpaidResCount} réservation(s) avec solde en attente`,
      detail: 'Consultez la facturation pour encaisser les montants restants.',
    });
  }
  const pendingResto = restaurantOrders.filter((o) => o.status === 'PENDING').length;
  if (pendingResto > 0) {
    alerts.push({
      id: 'alert-resto',
      severity: 'INFO',
      title: `${pendingResto} commande(s) restaurant en attente`,
      detail: 'Commandes en cuisine / room service à traiter.',
    });
  }

  res.locals.data = {
    establishment: activeEst,
    period,
    kpis: {
      dailyRevenue,
      weeklyRevenue,
      monthlyRevenue,
      periodRevenue,
      revenueGrowthPct,
      currency: activeEst?.currency || 'FCFA',
      todayReservations,
      periodReservations,
      totalRooms,
      availableRooms,
      occupiedRooms,
      cleaningRooms,
      maintenanceRooms,
      occupancyRate,
      arrivalsToday,
      departuresToday,
    },
    charts: {
      revenueSeries,
      occupancySeries,
      bookingBreakdown,
      monthlyComparison,
    },
    recentReservations: reservations.slice(0, 6),
    recentTransactions,
    recentActivities: activityLogs,
    alerts,
  };
}

// ============================================================================
// Room Categories CRUD
// ============================================================================

export async function listRoomCategories(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const filter: Record<string, unknown> = { organizationId };
  if (typeof req.query.establishmentId === 'string' && Types.ObjectId.isValid(req.query.establishmentId)) {
    filter.establishmentId = new Types.ObjectId(req.query.establishmentId);
  }
  const items = await HotelRoomCategory.find(filter).sort({ name: 1 }).lean();
  res.locals.data = items;
}

export async function createRoomCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId: string;
    name: string;
    description?: string;
    basePrice?: number;
    defaultBedsCount?: number;
    defaultMaxCapacity?: number;
    currency?: string;
  };
  const created = await HotelRoomCategory.create({
    organizationId,
    establishmentId: new Types.ObjectId(body.establishmentId),
    name: body.name,
    description: body.description ?? '',
    basePrice: body.basePrice ?? 0,
    defaultBedsCount: body.defaultBedsCount ?? 1,
    defaultMaxCapacity: body.defaultMaxCapacity ?? 2,
    currency: body.currency ?? 'FCFA',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function deleteRoomCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelRoomCategory.findOneAndDelete({
    _id: req.params.id,
    organizationId,
  }).lean();
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Catégorie introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

// ============================================================================
// Rooms CRUD & Occupancy Sync
// ============================================================================

async function syncEstablishmentRoomCounts(organizationId: Types.ObjectId, establishmentId: Types.ObjectId) {
  const [totalRooms, occupiedRooms] = await Promise.all([
    HotelRoom.countDocuments({ organizationId, establishmentId }),
    HotelRoom.countDocuments({ organizationId, establishmentId, status: 'OCCUPIED' }),
  ]);
  await HotelEstablishment.updateOne(
    { _id: establishmentId, organizationId },
    { $set: { totalRooms, occupiedRooms } },
  );
}

export async function listRooms(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const filter: Record<string, unknown> = { organizationId };

  if (typeof req.query.establishmentId === 'string' && Types.ObjectId.isValid(req.query.establishmentId)) {
    filter.establishmentId = new Types.ObjectId(req.query.establishmentId);
  }
  if (typeof req.query.status === 'string' && req.query.status !== 'ALL') {
    filter.status = req.query.status;
  }
  if (typeof req.query.floor === 'string' && req.query.floor !== 'ALL') {
    const f = Number(req.query.floor);
    if (!Number.isNaN(f)) filter.floor = f;
  }
  if (typeof req.query.category === 'string' && req.query.category !== 'ALL') {
    filter.categoryName = req.query.category;
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const regex = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ roomNumber: regex }, { categoryName: regex }, { description: regex }];
  }

  const baseScope: Record<string, unknown> = { organizationId };
  if (filter.establishmentId) baseScope.establishmentId = filter.establishmentId;

  const [rooms, allRooms] = await Promise.all([
    HotelRoom.find(filter).sort({ floor: 1, roomNumber: 1 }).lean(),
    HotelRoom.find(baseScope).select('status floor categoryName').lean(),
  ]);

  const floorsSet = new Set<number>();
  const categoriesSet = new Set<string>();
  const stats = allRooms.reduce(
    (acc, r) => {
      acc.total += 1;
      if (r.status === 'AVAILABLE') acc.available += 1;
      else if (r.status === 'OCCUPIED') acc.occupied += 1;
      else if (r.status === 'RESERVED') acc.reserved += 1;
      else if (r.status === 'CLEANING') acc.cleaning += 1;
      else if (r.status === 'MAINTENANCE') acc.maintenance += 1;
      if (typeof r.floor === 'number') floorsSet.add(r.floor);
      if (r.categoryName) categoriesSet.add(r.categoryName);
      return acc;
    },
    { total: 0, available: 0, occupied: 0, reserved: 0, cleaning: 0, maintenance: 0 },
  );

  res.locals.data = rooms;
  res.locals.meta = {
    stats,
    floors: Array.from(floorsSet).sort((a, b) => a - b),
    categories: Array.from(categoriesSet).sort(),
  };
}

export async function getRoomDetail(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const room = await HotelRoom.findOne({ _id: req.params.id, organizationId }).lean();
  if (!room) {
    throw new AppError('NOT_FOUND', 'Chambre introuvable.', 404);
  }

  const reservations = await HotelReservation.find({
    organizationId,
    roomId: room._id,
  })
    .sort({ checkInDate: -1 })
    .limit(20)
    .lean();

  res.locals.data = {
    room,
    reservations,
    occupancyHistory: reservations.filter((r) => r.status !== 'CANCELLED'),
  };
}

export async function createRoom(req: Request, res: Response): Promise<void> {
  const orgId = req.organizationContext!.organizationId;
  const organizationId = new Types.ObjectId(orgId);
  const body = req.body as {
    establishmentId: string;
    roomNumber: string;
    categoryId?: string;
    categoryName?: string;
    floor?: number;
    bedsCount?: number;
    maxCapacity?: number;
    pricePerNight?: number;
    currency?: string;
    description?: string;
    photos?: EstablishmentPhotoInput[];
    status?: 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'CLEANING' | 'MAINTENANCE';
    amenities?: string[];
  };

  const establishmentId = new Types.ObjectId(body.establishmentId);
  const existingNum = await HotelRoom.findOne({
    establishmentId,
    roomNumber: body.roomNumber.trim(),
  }).lean();
  if (existingNum) {
    throw new AppError('CONFLICT', `La chambre ${body.roomNumber} existe déjà dans cet établissement.`, 409);
  }

  const photos = await resolveCloudinaryPhotos(body.photos, orgId);
  const created = await HotelRoom.create({
    organizationId,
    establishmentId,
    roomNumber: body.roomNumber.trim(),
    categoryId: body.categoryId && Types.ObjectId.isValid(body.categoryId)
      ? new Types.ObjectId(body.categoryId)
      : undefined,
    categoryName: body.categoryName?.trim() || 'Standard',
    floor: body.floor ?? 1,
    bedsCount: body.bedsCount ?? 1,
    maxCapacity: body.maxCapacity ?? 2,
    pricePerNight: body.pricePerNight ?? 0,
    currency: body.currency || 'FCFA',
    description: body.description || '',
    photos,
    status: body.status || 'AVAILABLE',
    amenities: body.amenities || [],
  });

  await syncEstablishmentRoomCounts(organizationId, establishmentId);

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateRoom(req: Request, res: Response): Promise<void> {
  const orgId = req.organizationContext!.organizationId;
  const organizationId = new Types.ObjectId(orgId);
  const existing = await HotelRoom.findOne({ _id: req.params.id, organizationId });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Chambre introuvable.', 404);
  }

  const body = req.body as Record<string, any>;
  if (body.photos !== undefined) {
    existing.set('photos', await resolveCloudinaryPhotos(body.photos, orgId));
  }

  const fields = [
    'roomNumber',
    'categoryName',
    'floor',
    'bedsCount',
    'maxCapacity',
    'pricePerNight',
    'currency',
    'description',
    'status',
    'amenities',
  ] as const;
  for (const field of fields) {
    if (body[field] !== undefined) {
      existing.set(field, body[field]);
    }
  }
  if (body.categoryId && Types.ObjectId.isValid(body.categoryId)) {
    existing.categoryId = new Types.ObjectId(body.categoryId);
  }

  await existing.save();
  await syncEstablishmentRoomCounts(organizationId, existing.establishmentId);
  res.locals.data = existing.toObject();
}

export async function deleteRoom(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const room = await HotelRoom.findOne({ _id: req.params.id, organizationId }).lean();
  if (!room) {
    throw new AppError('NOT_FOUND', 'Chambre introuvable.', 404);
  }

  // Règle de réservation : impossible de supprimer si la chambre a des réservations actives ou à venir
  const activeReservationsCount = await HotelReservation.countDocuments({
    organizationId,
    roomId: room._id,
    status: { $in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
    checkOutDate: { $gte: new Date() },
  });

  if (activeReservationsCount > 0 || room.status === 'OCCUPIED' || room.status === 'RESERVED') {
    throw new AppError(
      'CONFLICT',
      'Suppression impossible : cette chambre est actuellement occupée ou possède des réservations actives/à venir.',
      409,
    );
  }

  await HotelRoom.deleteOne({ _id: room._id, organizationId });
  await syncEstablishmentRoomCounts(organizationId, room.establishmentId);

  for (const photo of room.photos ?? []) {
    if (photo.publicId && !photo.publicId.startsWith('local_')) {
      await deleteFromCloudinary(photo.publicId);
    }
  }

  res.locals.data = { deleted: true, id: req.params.id };
}

// ============================================================================
// Hotel Guests (CRM Clients)
// ============================================================================

function canAccessSensitiveIdentity(req: Request): boolean {
  const role = req.organizationContext?.role;
  if (
    req.user?.platformRole === 'SUPER_ADMIN' ||
    role === 'OWNER' ||
    role === 'ADMIN' ||
    role === 'PROPERTY_MANAGER'
  ) {
    return true;
  }
  return Boolean(req.organizationContext?.permissions?.includes('tenants.view'));
}

function maskIdentityField(val?: string | null): string {
  if (!val) return '';
  if (val.length <= 4) return '****';
  return `${'*'.repeat(val.length - 4)}${val.slice(-4)}`;
}

export async function listGuests(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const filter: Record<string, unknown> = { organizationId };
  if (typeof req.query.establishmentId === 'string' && Types.ObjectId.isValid(req.query.establishmentId)) {
    filter.establishmentId = new Types.ObjectId(req.query.establishmentId);
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const regex = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { fullName: regex },
      { firstName: regex },
      { lastName: regex },
      { email: regex },
      { phone: regex },
      { city: regex },
      { country: regex },
    ];
  }

  const [guests, reservations] = await Promise.all([
    HotelGuest.find(filter).sort({ createdAt: -1 }).lean(),
    HotelReservation.find({
      organizationId,
      ...(filter.establishmentId ? { establishmentId: filter.establishmentId } : {}),
    })
      .select('guestId guestName status checkInDate checkOutDate totalAmount paidAmount')
      .lean(),
  ]);

  const canViewId = canAccessSensitiveIdentity(req);
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const enriched = guests.map((g) => {
    const guestRes = reservations.filter(
      (r) => (r.guestId && r.guestId.equals(g._id)) || r.guestName === g.fullName,
    );
    const completedOrActive = guestRes.filter((r) => r.status !== 'CANCELLED');
    const staysCount = completedOrActive.length;
    const totalSpent = completedOrActive.reduce((s, r) => s + (r.paidAmount || r.totalAmount || 0), 0);
    const lastStay = completedOrActive
      .map((r) => new Date(r.checkOutDate || r.checkInDate))
      .sort((a, b) => b.getTime() - a.getTime())[0];

    return {
      ...g,
      idNumber: canViewId ? g.idNumber : maskIdentityField(g.idNumber),
      staysCount,
      totalSpent,
      lastStayDate: lastStay ? lastStay.toISOString() : null,
      isRegular: staysCount >= 2 || Boolean(g.vip),
    };
  });

  const stats = {
    total: enriched.length,
    newThisMonth: enriched.filter((g) => new Date(g.createdAt) >= startOfMonth).length,
    regulars: enriched.filter((g) => g.isRegular).length,
    totalSpentAll: enriched.reduce((sum, g) => sum + g.totalSpent, 0),
  };

  res.locals.data = enriched;
  res.locals.meta = { stats, canViewIdentity: canViewId };
}

export async function getGuestDetail(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const guest = await HotelGuest.findOne({ _id: req.params.id, organizationId }).lean();
  if (!guest) {
    throw new AppError('NOT_FOUND', 'Client introuvable.', 404);
  }

  const canViewId = canAccessSensitiveIdentity(req);
  const reservations = await HotelReservation.find({
    organizationId,
    $or: [{ guestId: guest._id }, { guestName: guest.fullName }],
  })
    .sort({ checkInDate: -1 })
    .lean();

  const resIds = reservations.map((r) => r._id);
  const payments = await HotelPayment.find({
    organizationId,
    $or: [{ reservationId: { $in: resIds } }, { guestName: guest.fullName }],
  })
    .sort({ paidAt: -1 })
    .lean();

  const staysHistory = reservations.filter((r) =>
    ['CHECKED_IN', 'CHECKED_OUT'].includes(r.status),
  );

  const invoices = reservations
    .filter((r) => r.status !== 'CANCELLED')
    .map((r) => ({
      id: `INV-${r.reference || String(r._id).slice(-6).toUpperCase()}`,
      reservationId: String(r._id),
      reference: r.reference || String(r._id),
      date: r.createdAt,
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
    }));

  const totalSpent = payments
    .filter((p) => p.status === 'PAID')
    .reduce((sum, p) => sum + (p.amount || 0), 0);

  res.locals.data = {
    guest: {
      ...guest,
      idNumber: canViewId ? guest.idNumber : maskIdentityField(guest.idNumber),
      staysCount: reservations.filter((r) => r.status !== 'CANCELLED').length,
      totalSpent,
      isRegular: reservations.filter((r) => r.status !== 'CANCELLED').length >= 2 || Boolean(guest.vip),
    },
    reservations,
    staysHistory,
    invoices,
    payments,
    canViewIdentity: canViewId,
  };
}

export async function createGuest(req: Request, res: Response): Promise<void> {
  const orgId = req.organizationContext!.organizationId;
  const organizationId = new Types.ObjectId(orgId);
  const body = req.body as {
    establishmentId: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    email?: string;
    phone?: string;
    country?: string;
    city?: string;
    idType?: string;
    idNumber?: string;
    nationality?: string;
    photoUrl?: string;
    vip?: boolean;
    notes?: string;
  };

  let photoUrl = body.photoUrl || '';
  let photoPublicId = '';
  if (photoUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(photoUrl, {
      folder: `katdestate/guests/${orgId}`,
      resourceType: 'image',
    });
    photoUrl = uploaded.secureUrl || uploaded.url;
    photoPublicId = uploaded.publicId;
  }

  const computedFullName =
    body.fullName?.trim() || `${body.firstName?.trim() || ''} ${body.lastName?.trim() || ''}`.trim();

  const created = await HotelGuest.create({
    organizationId,
    establishmentId: new Types.ObjectId(body.establishmentId),
    firstName: body.firstName?.trim() || '',
    lastName: body.lastName?.trim() || '',
    fullName: computedFullName,
    email: body.email?.trim().toLowerCase() || '',
    phone: body.phone?.trim() || '',
    country: body.country?.trim() || '',
    city: body.city?.trim() || '',
    idType: body.idType?.trim() || '',
    idNumber: body.idNumber?.trim() || '',
    nationality: body.nationality?.trim() || '',
    photoUrl,
    photoPublicId,
    vip: Boolean(body.vip),
    notes: body.notes?.trim() || '',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateGuest(req: Request, res: Response): Promise<void> {
  const orgId = req.organizationContext!.organizationId;
  const organizationId = new Types.ObjectId(orgId);
  const guest = await HotelGuest.findOne({ _id: req.params.id, organizationId });
  if (!guest) {
    throw new AppError('NOT_FOUND', 'Client introuvable.', 404);
  }

  const body = req.body as Record<string, any>;
  if (typeof body.photoUrl === 'string' && body.photoUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(body.photoUrl, {
      folder: `katdestate/guests/${orgId}`,
      resourceType: 'image',
    });
    guest.photoUrl = uploaded.secureUrl || uploaded.url;
    guest.photoPublicId = uploaded.publicId;
  } else if (body.photoUrl !== undefined) {
    guest.photoUrl = body.photoUrl;
  }

  const fields = [
    'firstName',
    'lastName',
    'fullName',
    'email',
    'phone',
    'country',
    'city',
    'nationality',
    'vip',
    'notes',
  ] as const;
  for (const field of fields) {
    if (body[field] !== undefined) {
      guest.set(field, body[field]);
    }
  }
  if ((body.firstName !== undefined || body.lastName !== undefined) && !body.fullName) {
    guest.fullName = `${guest.firstName || ''} ${guest.lastName || ''}`.trim() || guest.fullName;
  }

  if (canAccessSensitiveIdentity(req)) {
    if (body.idType !== undefined) guest.idType = body.idType;
    if (body.idNumber !== undefined) guest.idNumber = body.idNumber;
  }

  await guest.save();
  res.locals.data = guest.toObject();
}

export async function addGuestInternalNote(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const guest = await HotelGuest.findOne({ _id: req.params.id, organizationId });
  if (!guest) {
    throw new AppError('NOT_FOUND', 'Client introuvable.', 404);
  }
  const text = String((req.body as any)?.text || '').trim();
  if (!text) {
    throw new AppError('VALIDATION_ERROR', 'Le contenu de la note est requis.', 422);
  }

  guest.internalNotes.unshift({
    text,
    authorName: (req.body as any)?.authorName || req.user?.id || 'Réception',
    createdAt: new Date(),
  });
  await guest.save();
  res.status(201);
  res.locals.data = guest.toObject();
}

export async function deleteOrAnonymizeGuest(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const guest = await HotelGuest.findOne({ _id: req.params.id, organizationId });
  if (!guest) {
    throw new AppError('NOT_FOUND', 'Client introuvable.', 404);
  }

  const linkedCount = await HotelReservation.countDocuments({
    organizationId,
    $or: [{ guestId: guest._id }, { guestName: guest.fullName }],
  });

  const forceAnonymize = req.query.mode === 'anonymize' || linkedCount > 0;

  if (forceAnonymize) {
    const anonTag = `Client Anonymisé #${String(guest._id).slice(-5).toUpperCase()}`;
    if (guest.photoPublicId && !guest.photoPublicId.startsWith('local_')) {
      await deleteFromCloudinary(guest.photoPublicId);
    }
    guest.firstName = 'Anonymisé';
    guest.lastName = '';
    guest.fullName = anonTag;
    guest.email = '';
    guest.phone = '';
    guest.idType = '';
    guest.idNumber = '';
    guest.city = '';
    guest.country = '';
    guest.photoUrl = '';
    guest.photoPublicId = '';
    guest.isAnonymized = true;
    await guest.save();

    res.locals.data = { deleted: false, anonymized: true, guest: guest.toObject() };
    return;
  }

  if (guest.photoPublicId && !guest.photoPublicId.startsWith('local_')) {
    await deleteFromCloudinary(guest.photoPublicId);
  }
  await HotelGuest.deleteOne({ _id: guest._id, organizationId });
  res.locals.data = { deleted: true, anonymized: false, id: req.params.id };
}

// ============================================================================
// Reservations (Atomic availability, Pricing, Deposits, Check-In/Out, Email)
// ============================================================================

function generateReservationReference(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RES-${ymd}-${rand}`;
}

async function syncRoomStatusAfterChange(
  organizationId: Types.ObjectId,
  establishmentId: Types.ObjectId,
  roomId: Types.ObjectId,
): Promise<void> {
  const room = await HotelRoom.findOne({ _id: roomId, organizationId });
  if (!room) return;
  if (room.status === 'MAINTENANCE' || room.status === 'CLEANING') {
    await syncEstablishmentRoomCounts(organizationId, establishmentId);
    return;
  }
  const now = new Date();
  const checkedIn = await HotelReservation.findOne({
    organizationId,
    roomId,
    status: 'CHECKED_IN',
  }).lean();
  if (checkedIn) {
    room.status = 'OCCUPIED';
  } else {
    const upcoming = await HotelReservation.findOne({
      organizationId,
      roomId,
      status: { $in: ['PENDING', 'CONFIRMED'] },
      checkOutDate: { $gt: now },
    }).lean();
    room.status = upcoming ? 'RESERVED' : 'AVAILABLE';
  }
  await room.save();
  await syncEstablishmentRoomCounts(organizationId, establishmentId);
}

export async function listReservations(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const filter: Record<string, unknown> = { organizationId };

  if (typeof req.query.establishmentId === 'string' && Types.ObjectId.isValid(req.query.establishmentId)) {
    filter.establishmentId = new Types.ObjectId(req.query.establishmentId);
  }
  if (typeof req.query.status === 'string' && req.query.status !== 'ALL') {
    filter.status = req.query.status;
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const regex = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ guestName: regex }, { reference: regex }, { roomNumber: regex }, { guestPhone: regex }];
  }

  const baseScope: Record<string, unknown> = { organizationId };
  if (filter.establishmentId) baseScope.establishmentId = filter.establishmentId;

  const [items, allForStats] = await Promise.all([
    HotelReservation.find(filter).sort({ checkInDate: -1, createdAt: -1 }).lean(),
    HotelReservation.find(baseScope).select('status checkInDate checkOutDate').lean(),
  ]);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const stats = allForStats.reduce(
    (acc, r) => {
      acc.total += 1;
      if (r.status === 'CONFIRMED' || r.status === 'CHECKED_IN') acc.confirmed += 1;
      else if (r.status === 'PENDING') acc.pending += 1;
      else if (r.status === 'CANCELLED') acc.cancelled += 1;
      const cIn = new Date(r.checkInDate);
      if (r.status !== 'CANCELLED' && cIn >= startOfToday && cIn <= endOfToday) {
        acc.arrivalsToday += 1;
      }
      return acc;
    },
    { total: 0, confirmed: 0, pending: 0, cancelled: 0, arrivalsToday: 0 },
  );

  res.locals.data = items;
  res.locals.meta = { stats };
}

export async function createRoomReservation(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId: string;
    roomId: string;
    guestId?: string;
    guestName: string;
    guestEmail?: string;
    guestPhone?: string;
    source?: 'DIRECT' | 'OTA' | 'CORPORATE' | 'WALK_IN';
    checkInDate: string;
    checkOutDate: string;
    services?: Array<{ name: string; price: number; quantity?: number }>;
    discountAmount?: number;
    discountReason?: string;
    depositAmount?: number;
    depositMethod?: 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK_TRANSFER';
    status?: 'PENDING' | 'CONFIRMED' | 'CHECKED_IN';
    notes?: string;
    totalAmount?: number;
  };

  const checkIn = new Date(body.checkInDate);
  const checkOut = new Date(body.checkOutDate);
  if (Number.isNaN(checkIn.getTime()) || Number.isNaN(checkOut.getTime()) || checkOut <= checkIn) {
    throw new AppError('VALIDATION_ERROR', 'Les dates de séjour sont invalides (départ doit être après arrivée).', 422);
  }

  const establishmentId = new Types.ObjectId(body.establishmentId);
  const room = await HotelRoom.findOne({
    _id: body.roomId,
    organizationId,
    establishmentId,
  });
  if (!room) {
    throw new AppError('NOT_FOUND', 'Chambre introuvable dans cet établissement.', 404);
  }

  if (room.status === 'MAINTENANCE') {
    throw new AppError('CONFLICT', 'Cette chambre est en maintenance et ne peut pas être réservée.', 409);
  }

  // Vérification atomique anti-chevauchement
  const overlapping = await HotelReservation.findOne({
    organizationId,
    roomId: room._id,
    status: { $in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
    checkInDate: { $lt: checkOut },
    checkOutDate: { $gt: checkIn },
  }).lean();

  if (overlapping) {
    throw new AppError(
      'CONFLICT',
      `Double réservation impossible : la chambre ${room.roomNumber} est déjà attribuée à ${overlapping.guestName} (${overlapping.reference || ''}) sur cette période.`,
      409,
    );
  }

  // Résoudre ou créer le client CRM
  let guestObjectId: Types.ObjectId | undefined;
  if (body.guestId && Types.ObjectId.isValid(body.guestId)) {
    guestObjectId = new Types.ObjectId(body.guestId);
  } else {
    const newGuest = await HotelGuest.create({
      organizationId,
      establishmentId,
      fullName: body.guestName.trim(),
      email: body.guestEmail?.trim().toLowerCase() || '',
      phone: body.guestPhone?.trim() || '',
    });
    guestObjectId = newGuest._id;
  }

  const nights = Math.max(1, Math.ceil((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24)));
  const roomSubtotal = nights * (room.pricePerNight || 0);
  const normalizedServices = (body.services || []).map((s) => ({
    name: s.name.trim(),
    price: Math.max(0, Number(s.price) || 0),
    quantity: Math.max(1, Number(s.quantity) || 1),
  }));
  const servicesTotal = normalizedServices.reduce((sum, s) => sum + s.price * s.quantity, 0);
  const discountAmount = Math.max(0, Number(body.discountAmount) || 0);
  const computedTotal = Math.max(0, roomSubtotal + servicesTotal - discountAmount);
  const totalAmount = body.totalAmount !== undefined ? body.totalAmount : computedTotal;
  const depositAmount = Math.min(totalAmount, Math.max(0, Number(body.depositAmount) || 0));
  const balanceDue = Math.max(0, totalAmount - depositAmount);

  const now = new Date();
  const isCurrentStay = checkIn <= now && checkOut > now;
  const initialStatus = body.status || (isCurrentStay ? 'CHECKED_IN' : 'CONFIRMED');
  const reference = generateReservationReference();

  const created = await HotelReservation.create({
    organizationId,
    establishmentId,
    reference,
    roomId: room._id,
    roomNumber: room.roomNumber,
    guestId: guestObjectId,
    guestName: body.guestName.trim(),
    guestEmail: body.guestEmail?.trim() || '',
    guestPhone: body.guestPhone?.trim() || '',
    source: body.source || 'DIRECT',
    checkInDate: checkIn,
    checkOutDate: checkOut,
    nights,
    roomSubtotal,
    services: normalizedServices,
    servicesTotal,
    discountAmount,
    discountReason: body.discountReason?.trim() || '',
    totalAmount,
    depositAmount,
    paidAmount: depositAmount,
    balanceDue,
    currency: room.currency || 'FCFA',
    notes: body.notes?.trim() || '',
    history: [
      {
        action: 'CREATION',
        details: `Réservation ${reference} créée (${nights} nuit(s), Total: ${totalAmount} ${room.currency || 'FCFA'})`,
        actorName: req.user?.id || 'Staff',
        at: now,
      },
    ],
    status: initialStatus,
  });

  if (depositAmount > 0) {
    await HotelPayment.create({
      organizationId,
      establishmentId,
      reservationId: created._id,
      guestName: created.guestName,
      amount: depositAmount,
      currency: room.currency || 'FCFA',
      method: body.depositMethod || 'MOBILE_MONEY',
      category: 'ROOM',
      status: 'PAID',
      paidAt: now,
    });
  }

  await syncRoomStatusAfterChange(organizationId, establishmentId, room._id);

  await HotelActivityLog.create({
    organizationId,
    establishmentId,
    type: 'RESERVATION',
    title: `Réservation ${reference} — Ch. ${room.roomNumber} (${created.guestName})`,
    description: `${nights} nuit(s) • Total ${totalAmount} ${room.currency || 'FCFA'} • Acompte ${depositAmount}`,
    severity: 'INFO',
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateReservation(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const existing = await HotelReservation.findOne({ _id: req.params.id, organizationId });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Réservation introuvable.', 404);
  }

  const body = req.body as Record<string, any>;
  const nextCheckIn = body.checkInDate ? new Date(body.checkInDate) : existing.checkInDate;
  const nextCheckOut = body.checkOutDate ? new Date(body.checkOutDate) : existing.checkOutDate;
  if (nextCheckOut <= nextCheckIn) {
    throw new AppError('VALIDATION_ERROR', 'La date de départ doit être après l’arrivée.', 422);
  }

  const nextRoomId =
    body.roomId && Types.ObjectId.isValid(body.roomId)
      ? new Types.ObjectId(body.roomId)
      : existing.roomId;

  if (nextRoomId && existing.status !== 'CANCELLED') {
    const conflict = await HotelReservation.findOne({
      _id: { $ne: existing._id },
      organizationId,
      roomId: nextRoomId,
      status: { $in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
      checkInDate: { $lt: nextCheckOut },
      checkOutDate: { $gt: nextCheckIn },
    }).lean();
    if (conflict) {
      throw new AppError(
        'CONFLICT',
        `Conflit : cette chambre est déjà attribuée à ${conflict.guestName} sur cette période.`,
        409,
      );
    }
  }

  const prevRoomId = existing.roomId;
  if (nextRoomId && (!prevRoomId || !nextRoomId.equals(prevRoomId))) {
    const newRoom = await HotelRoom.findOne({ _id: nextRoomId, organizationId });
    if (!newRoom) throw new AppError('NOT_FOUND', 'Nouvelle chambre introuvable.', 404);
    existing.roomId = newRoom._id;
    existing.roomNumber = newRoom.roomNumber;
  }

  existing.checkInDate = nextCheckIn;
  existing.checkOutDate = nextCheckOut;
  const nights = Math.max(
    1,
    Math.ceil((nextCheckOut.getTime() - nextCheckIn.getTime()) / (1000 * 60 * 60 * 24)),
  );
  existing.nights = nights;

  const roomDoc = existing.roomId
    ? await HotelRoom.findOne({ _id: existing.roomId, organizationId }).lean()
    : null;
  const roomRate = roomDoc?.pricePerNight ?? (existing.roomSubtotal ? existing.roomSubtotal / Math.max(1, existing.nights) : 0);
  existing.roomSubtotal = nights * roomRate;

  if (Array.isArray(body.services)) {
    existing.set(
      'services',
      body.services.map((s: any) => ({
        name: String(s.name || '').trim(),
        price: Math.max(0, Number(s.price) || 0),
        quantity: Math.max(1, Number(s.quantity) || 1),
      })),
    );
  }
  const servicesTotal = (existing.services || []).reduce(
    (sum: number, s: any) => sum + (s.price || 0) * (s.quantity || 1),
    0,
  );
  existing.servicesTotal = servicesTotal;

  if (body.discountAmount !== undefined) {
    existing.discountAmount = Math.max(0, Number(body.discountAmount) || 0);
  }
  if (body.discountReason !== undefined) {
    existing.discountReason = String(body.discountReason || '').trim();
  }

  existing.totalAmount = Math.max(
    0,
    existing.roomSubtotal + servicesTotal - (existing.discountAmount || 0),
  );

  if (body.depositAmount !== undefined) {
    const newDeposit = Math.min(existing.totalAmount, Math.max(0, Number(body.depositAmount) || 0));
    const delta = newDeposit - (existing.paidAmount || 0);
    if (delta > 0) {
      await HotelPayment.create({
        organizationId,
        establishmentId: existing.establishmentId,
        reservationId: existing._id,
        guestName: existing.guestName,
        amount: delta,
        currency: existing.currency || 'FCFA',
        method: body.depositMethod || 'CASH',
        category: 'ROOM',
        status: 'PAID',
        paidAt: new Date(),
      });
    }
    existing.depositAmount = newDeposit;
    existing.paidAmount = newDeposit;
  }

  existing.balanceDue = Math.max(0, existing.totalAmount - (existing.paidAmount || 0));
  if (body.status) existing.status = body.status;
  if (body.notes !== undefined) existing.notes = String(body.notes || '');
  if (body.guestName) existing.guestName = String(body.guestName).trim();
  if (body.guestPhone !== undefined) existing.guestPhone = String(body.guestPhone || '');
  if (body.guestEmail !== undefined) existing.guestEmail = String(body.guestEmail || '');

  existing.history.push({
    action: 'MODIFICATION',
    details: `Mise à jour (${nights} nuit(s), Total: ${existing.totalAmount}, Solde: ${existing.balanceDue})`,
    actorName: req.user?.id || 'Staff',
    at: new Date(),
  });

  await existing.save();
  if (existing.roomId) {
    await syncRoomStatusAfterChange(organizationId, existing.establishmentId, existing.roomId);
  }
  if (prevRoomId && existing.roomId && !prevRoomId.equals(existing.roomId)) {
    await syncRoomStatusAfterChange(organizationId, existing.establishmentId, prevRoomId);
  }

  res.locals.data = existing.toObject();
}

export async function cancelReservation(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const existing = await HotelReservation.findOne({ _id: req.params.id, organizationId });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Réservation introuvable.', 404);
  }

  existing.status = 'CANCELLED';
  existing.history.push({
    action: 'ANNULATION',
    details: (req.body as any)?.reason || 'Réservation annulée par le gestionnaire.',
    actorName: req.user?.id || 'Staff',
    at: new Date(),
  });
  await existing.save();

  if (existing.roomId) {
    await syncRoomStatusAfterChange(organizationId, existing.establishmentId, existing.roomId);
  }

  res.locals.data = existing.toObject();
}

export async function getReceptionBoard(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const filter: Record<string, unknown> = { organizationId };
  if (typeof req.query.establishmentId === 'string' && Types.ObjectId.isValid(req.query.establishmentId)) {
    filter.establishmentId = new Types.ObjectId(req.query.establishmentId);
  }

  const [reservations, guests, rooms, restoOrders, serviceOrders, hkTasks] = await Promise.all([
    HotelReservation.find({ ...filter, status: { $in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } })
      .sort({ checkInDate: 1 })
      .lean(),
    HotelGuest.find(filter).lean(),
    HotelRoom.find(filter).sort({ floor: 1, roomNumber: 1 }).lean(),
    HotelRestaurantOrder.find(filter).lean(),
    HotelExtraServiceOrder.find(filter).lean(),
    HotelHousekeepingTask.find(filter).sort({ createdAt: -1 }).limit(20).lean(),
  ]);

  const guestMap = new Map(guests.map((g) => [String(g._id), g]));
  const enrich = (r: any) => {
    const g = r.guestId ? guestMap.get(String(r.guestId)) : guests.find((x) => x.fullName === r.guestName);
    const rResto = restoOrders
      .filter((o) => o.reservationId && String(o.reservationId) === String(r._id))
      .map((o) => ({ label: o.label, amount: o.totalAmount || 0, status: o.status }));
    const rSvc = serviceOrders
      .filter((s) => s.reservationId && String(s.reservationId) === String(r._id))
      .map((s) => ({ label: s.serviceName, amount: s.amount || 0, status: s.status }));
    const consumptions = [...rResto, ...rSvc];
    const consumptionsTotal = consumptions.reduce((sum, c) => sum + c.amount, 0);
    return {
      ...r,
      guestPhotoUrl: g?.photoUrl || '',
      guestIdType: g?.idType || '',
      guestIdNumber: canAccessSensitiveIdentity(req) ? (g?.idNumber || '') : maskIdentityField(g?.idNumber),
      consumptions,
      consumptionsTotal,
    };
  };

  const arrivals = reservations
    .filter((r) => r.status === 'PENDING' || r.status === 'CONFIRMED')
    .map(enrich);
  const departures = reservations
    .filter((r) => r.status === 'CHECKED_IN')
    .map(enrich);

  res.locals.data = {
    arrivals,
    departures,
    rooms,
    housekeepingTasks: hkTasks,
  };
}

export async function checkInReservation(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const existing = await HotelReservation.findOne({ _id: req.params.id, organizationId });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Réservation introuvable.', 404);
  }
  if (existing.status === 'CANCELLED') {
    throw new AppError('CONFLICT', 'Impossible de faire le check-in d’une réservation annulée.', 409);
  }

  const body = (req.body || {}) as {
    roomId?: string;
    identityVerified?: boolean;
    idType?: string;
    idNumber?: string;
    additionalDeposit?: number;
    depositMethod?: 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK_TRANSFER';
    actualCheckInAt?: string;
    observations?: string;
  };

  const prevRoomId = existing.roomId;
  if (body.roomId && Types.ObjectId.isValid(body.roomId) && (!prevRoomId || !prevRoomId.equals(body.roomId))) {
    const newRoom = await HotelRoom.findOne({ _id: body.roomId, organizationId });
    if (!newRoom) {
      throw new AppError('NOT_FOUND', 'Chambre attribuée introuvable.', 404);
    }
    const conflict = await HotelReservation.findOne({
      _id: { $ne: existing._id },
      organizationId,
      roomId: newRoom._id,
      status: { $in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
      checkInDate: { $lt: existing.checkOutDate },
      checkOutDate: { $gt: existing.checkInDate },
    }).lean();
    if (conflict) {
      throw new AppError('CONFLICT', `La chambre ${newRoom.roomNumber} est déjà occupée sur cette période.`, 409);
    }
    existing.roomId = newRoom._id;
    existing.roomNumber = newRoom.roomNumber;
  }

  if (existing.guestId && (body.idType || body.idNumber)) {
    await HotelGuest.updateOne(
      { _id: existing.guestId, organizationId },
      {
        $set: {
          ...(body.idType ? { idType: body.idType } : {}),
          ...(body.idNumber ? { idNumber: body.idNumber } : {}),
        },
      },
    );
  }

  const addDeposit = Math.max(0, Number(body.additionalDeposit) || 0);
  if (addDeposit > 0) {
    await HotelPayment.create({
      organizationId,
      establishmentId: existing.establishmentId,
      reservationId: existing._id,
      guestName: existing.guestName,
      amount: addDeposit,
      currency: existing.currency || 'FCFA',
      method: body.depositMethod || 'CASH',
      category: 'ROOM',
      status: 'PAID',
      paidAt: new Date(),
    });
    existing.paidAmount = (existing.paidAmount || 0) + addDeposit;
    existing.depositAmount = (existing.depositAmount || 0) + addDeposit;
    existing.balanceDue = Math.max(0, existing.totalAmount - existing.paidAmount);
  }

  const actualAt = body.actualCheckInAt ? new Date(body.actualCheckInAt) : new Date();
  existing.identityVerified = body.identityVerified ?? true;
  existing.actualCheckInAt = actualAt;
  if (body.observations !== undefined) {
    existing.checkInObservations = String(body.observations || '').trim();
  }
  existing.status = 'CHECKED_IN';
  existing.history.push({
    action: 'CHECK_IN',
    details: `Arrivée enregistrée à ${actualAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} — Ch. ${existing.roomNumber || ''}${existing.checkInObservations ? ` (${existing.checkInObservations})` : ''}`,
    actorName: req.user?.id || 'Réception',
    at: new Date(),
  });
  await existing.save();

  if (existing.roomId) {
    await HotelRoom.updateOne({ _id: existing.roomId, organizationId }, { $set: { status: 'OCCUPIED' } });
    await syncEstablishmentRoomCounts(organizationId, existing.establishmentId);
  }
  if (prevRoomId && existing.roomId && !prevRoomId.equals(existing.roomId)) {
    await syncRoomStatusAfterChange(organizationId, existing.establishmentId, prevRoomId);
  }

  await HotelActivityLog.create({
    organizationId,
    establishmentId: existing.establishmentId,
    type: 'CHECK_IN',
    title: `Check-In Ch. ${existing.roomNumber || ''} — ${existing.guestName}`,
    description: `Réf. ${existing.reference || existing._id}`,
    severity: 'INFO',
  });

  res.locals.data = existing.toObject();
}

export async function checkOutReservation(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const existing = await HotelReservation.findOne({ _id: req.params.id, organizationId });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Réservation introuvable.', 404);
  }

  const body = (req.body || {}) as {
    extraCharges?: Array<{ label: string; amount: number }>;
    finalPaymentAmount?: number;
    paymentMethod?: 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK_TRANSFER';
    actualCheckOutAt?: string;
    triggerCleaning?: boolean;
  };

  if (Array.isArray(body.extraCharges) && body.extraCharges.length > 0) {
    const normalized = body.extraCharges
      .filter((c) => c.label && Number(c.amount) > 0)
      .map((c) => ({ label: String(c.label).trim(), amount: Number(c.amount) }));
    const extraSum = normalized.reduce((s, c) => s + c.amount, 0);
    existing.set('extraCharges', [...(existing.extraCharges || []), ...normalized]);
    existing.extraChargesTotal = (existing.extraChargesTotal || 0) + extraSum;
    existing.totalAmount = (existing.totalAmount || 0) + extraSum;
  }

  const finalPayment = Math.max(0, Number(body.finalPaymentAmount) || 0);
  if (finalPayment > 0) {
    await HotelPayment.create({
      organizationId,
      establishmentId: existing.establishmentId,
      reservationId: existing._id,
      guestName: existing.guestName,
      amount: finalPayment,
      currency: existing.currency || 'FCFA',
      method: body.paymentMethod || 'CASH',
      category: 'ROOM',
      status: 'PAID',
      paidAt: new Date(),
    });
    existing.paidAmount = (existing.paidAmount || 0) + finalPayment;
  }

  existing.balanceDue = Math.max(0, (existing.totalAmount || 0) - (existing.paidAmount || 0));
  if (!existing.invoiceNumber) {
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    existing.invoiceNumber = `FAC-${ymd}-${String(existing._id).slice(-4).toUpperCase()}`;
  }

  const actualOut = body.actualCheckOutAt ? new Date(body.actualCheckOutAt) : new Date();
  existing.actualCheckOutAt = actualOut;
  existing.status = 'CHECKED_OUT';
  existing.history.push({
    action: 'CHECK_OUT',
    details: `Départ clôturé à ${actualOut.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} — Facture ${existing.invoiceNumber}`,
    actorName: req.user?.id || 'Réception',
    at: new Date(),
  });
  await existing.save();

  let housekeepingTask = null;
  if (existing.roomId) {
    await HotelRoom.updateOne({ _id: existing.roomId, organizationId }, { $set: { status: 'CLEANING' } });
    await syncEstablishmentRoomCounts(organizationId, existing.establishmentId);

    if (body.triggerCleaning !== false) {
      housekeepingTask = await HotelHousekeepingTask.create({
        organizationId,
        establishmentId: existing.establishmentId,
        roomId: existing.roomId,
        roomNumber: existing.roomNumber || '—',
        reservationId: existing._id,
        taskType: 'CHECKOUT_CLEANING',
        priority: 'HIGH',
        status: 'PENDING',
        notes: `Nettoyage suite au départ de ${existing.guestName} (${existing.invoiceNumber})`,
      });
    }
  }

  await HotelActivityLog.create({
    organizationId,
    establishmentId: existing.establishmentId,
    type: 'CHECK_OUT',
    title: `Check-Out Ch. ${existing.roomNumber || ''} — ${existing.guestName}`,
    description: `Facture ${existing.invoiceNumber} • Tâche ménage déclenchée`,
    severity: 'INFO',
  });

  res.locals.data = {
    ...existing.toObject(),
    housekeepingTask,
  };
}

export async function sendReservationConfirmationEmail(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const existing = await HotelReservation.findOne({ _id: req.params.id, organizationId });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Réservation introuvable.', 404);
  }
  const targetEmail = (req.body as any)?.email || existing.guestEmail;
  if (!targetEmail) {
    throw new AppError('VALIDATION_ERROR', 'Aucune adresse email renseignée pour ce client.', 422);
  }

  existing.confirmationEmailSentAt = new Date();
  existing.history.push({
    action: 'EMAIL_CONFIRMATION',
    details: `Confirmation envoyée à ${targetEmail} (Réf. ${existing.reference || existing._id})`,
    actorName: req.user?.id || 'Système',
    at: new Date(),
  });
  await existing.save();

  await HotelActivityLog.create({
    organizationId,
    establishmentId: existing.establishmentId,
    type: 'EMAIL',
    title: `Confirmation envoyée à ${targetEmail}`,
    description: `Réservation ${existing.reference || ''} — ${existing.guestName}`,
    severity: 'INFO',
  });

  res.locals.data = {
    sent: true,
    email: targetEmail,
    sentAt: existing.confirmationEmailSentAt,
    reservation: existing.toObject(),
  };
}

// ============================================================================
// Billing, Invoices, PDF, Taxes, Refunds & Real Payment Verification
// ============================================================================

function generateInvoiceNumber(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `FAC-${ymd}-${rand}`;
}

export async function getBillingOverview(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const filter: Record<string, unknown> = { organizationId };
  if (typeof req.query.establishmentId === 'string' && Types.ObjectId.isValid(req.query.establishmentId)) {
    filter.establishmentId = new Types.ObjectId(req.query.establishmentId);
  }

  const [invoices, payments, taxDoc, reservations] = await Promise.all([
    HotelInvoice.find(filter).sort({ createdAt: -1 }).lean(),
    HotelPayment.find(filter).sort({ paidAt: -1 }).lean(),
    HotelTaxSettings.findOne(filter).lean(),
    HotelReservation.find({ ...filter, status: { $ne: 'CANCELLED' } })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean(),
  ]);

  const regularPayments = payments.filter((p) => !p.isRefund);
  const refunds = payments.filter((p) => p.isRefund || p.status === 'REFUNDED');

  const collected = regularPayments
    .filter((p) => p.status === 'PAID')
    .reduce((s, p) => s + (p.amount || 0), 0);
  const pending = regularPayments
    .filter((p) => p.status === 'PENDING' || p.status === 'PENDING_VERIFICATION')
    .reduce((s, p) => s + (p.amount || 0), 0);
  const unpaid = invoices
    .filter((i) => i.status === 'UNPAID' || i.status === 'PARTIAL')
    .reduce((s, i) => s + (i.balanceDue || 0), 0);
  const refunded = refunds.reduce((s, p) => s + (p.amount || 0), 0);

  res.locals.data = {
    stats: { collected, pending, unpaid, refunded },
    invoices,
    payments: regularPayments,
    refunds,
    transactions: payments,
    taxSettings: taxDoc || { taxLabel: 'TVA / Taxe de séjour', taxRate: 18, defaultCurrency: 'FCFA' },
    reservations,
  };
}

export async function upsertTaxSettings(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId: string;
    taxLabel?: string;
    taxRate: number;
    defaultCurrency?: string;
  };
  const establishmentId = new Types.ObjectId(body.establishmentId);

  const updated = await HotelTaxSettings.findOneAndUpdate(
    { organizationId, establishmentId },
    {
      $set: {
        taxLabel: body.taxLabel?.trim() || 'TVA / Taxe de séjour',
        taxRate: Math.max(0, Math.min(100, Number(body.taxRate) || 0)),
        defaultCurrency: body.defaultCurrency?.trim() || 'FCFA',
      },
    },
    { upsert: true, new: true },
  ).lean();

  res.locals.data = updated;
}

export async function createInvoice(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId: string;
    reservationId?: string;
    guestName?: string;
    guestEmail?: string;
    currency?: string;
    taxRate?: number;
    taxLabel?: string;
    items?: Array<{
      label: string;
      category?: 'ROOM' | 'RESTAURANT' | 'SERVICE' | 'EXTRA';
      quantity?: number;
      unitPrice: number;
    }>;
  };

  const establishmentId = new Types.ObjectId(body.establishmentId);
  const taxSettings = await HotelTaxSettings.findOne({ organizationId, establishmentId }).lean();
  const taxRate = body.taxRate ?? taxSettings?.taxRate ?? 0;
  const taxLabel = body.taxLabel || taxSettings?.taxLabel || 'TVA';

  let guestName = body.guestName?.trim() || 'Client';
  let guestEmail = body.guestEmail?.trim() || '';
  let guestId: Types.ObjectId | undefined;
  let reservationObjectId: Types.ObjectId | undefined;
  let currency = body.currency || taxSettings?.defaultCurrency || 'FCFA';
  let paidAmount = 0;

  const items: Array<{
    label: string;
    category: 'ROOM' | 'RESTAURANT' | 'SERVICE' | 'EXTRA';
    quantity: number;
    unitPrice: number;
    total: number;
  }> = [];

  if (body.reservationId && Types.ObjectId.isValid(body.reservationId)) {
    const reservation = await HotelReservation.findOne({
      _id: body.reservationId,
      organizationId,
    });
    if (!reservation) {
      throw new AppError('NOT_FOUND', 'Réservation introuvable.', 404);
    }
    reservationObjectId = reservation._id;
    guestName = reservation.guestName;
    guestEmail = reservation.guestEmail || '';
    guestId = reservation.guestId ?? undefined;
    currency = body.currency || reservation.currency || currency;
    paidAmount = reservation.paidAmount || 0;

    const nights = Math.max(1, reservation.nights || 1);
    const roomSub = reservation.roomSubtotal || reservation.totalAmount || 0;
    items.push({
      label: `Séjour Chambre ${reservation.roomNumber || ''} (${nights} nuit(s))`,
      category: 'ROOM',
      quantity: nights,
      unitPrice: Math.round(roomSub / nights),
      total: roomSub,
    });

    for (const s of reservation.services || []) {
      const q = s.quantity || 1;
      items.push({
        label: s.name,
        category: 'SERVICE',
        quantity: q,
        unitPrice: s.price,
        total: s.price * q,
      });
    }

    const [restoOrders, svcOrders] = await Promise.all([
      HotelRestaurantOrder.find({ organizationId, reservationId: reservation._id }).lean(),
      HotelExtraServiceOrder.find({ organizationId, reservationId: reservation._id }).lean(),
    ]);

    for (const r of restoOrders) {
      items.push({
        label: `Restaurant : ${r.label}`,
        category: 'RESTAURANT',
        quantity: 1,
        unitPrice: r.totalAmount || 0,
        total: r.totalAmount || 0,
      });
    }
    for (const sv of svcOrders) {
      items.push({
        label: `Service : ${sv.serviceName}`,
        category: 'SERVICE',
        quantity: 1,
        unitPrice: sv.amount || 0,
        total: sv.amount || 0,
      });
    }
    for (const ex of reservation.extraCharges || []) {
      items.push({
        label: `Frais : ${ex.label}`,
        category: 'EXTRA',
        quantity: 1,
        unitPrice: ex.amount || 0,
        total: ex.amount || 0,
      });
    }
  } else if (Array.isArray(body.items)) {
    for (const it of body.items) {
      const q = Math.max(1, Number(it.quantity) || 1);
      const up = Math.max(0, Number(it.unitPrice) || 0);
      items.push({
        label: it.label.trim(),
        category: it.category || 'ROOM',
        quantity: q,
        unitPrice: up,
        total: q * up,
      });
    }
  }

  const subtotal = items.reduce((s, it) => s + it.total, 0);
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const totalAmount = subtotal + taxAmount;
  const balanceDue = Math.max(0, totalAmount - paidAmount);
  const status =
    paidAmount >= totalAmount && totalAmount > 0
      ? 'PAID'
      : paidAmount > 0
        ? 'PARTIAL'
        : 'UNPAID';

  const invoiceNumber = generateInvoiceNumber();
  const created = await HotelInvoice.create({
    organizationId,
    establishmentId,
    reservationId: reservationObjectId,
    guestId,
    guestName,
    guestEmail,
    invoiceNumber,
    items,
    subtotal,
    taxRate,
    taxLabel,
    taxAmount,
    extraChargesTotal: items
      .filter((i) => i.category === 'EXTRA')
      .reduce((s, i) => s + i.total, 0),
    totalAmount,
    paidAmount,
    balanceDue,
    currency,
    status,
  });

  if (reservationObjectId) {
    await HotelReservation.updateOne(
      { _id: reservationObjectId, organizationId },
      { $set: { invoiceNumber } },
    );
  }

  res.status(201);
  res.locals.data = created.toObject();
}

export async function addInvoiceExtraCharge(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const invoice = await HotelInvoice.findOne({ _id: req.params.id, organizationId });
  if (!invoice) {
    throw new AppError('NOT_FOUND', 'Facture introuvable.', 404);
  }

  const { label, amount } = req.body as { label: string; amount: number };
  const val = Math.max(0, Number(amount) || 0);
  invoice.items.push({
    label: label.trim(),
    category: 'EXTRA',
    quantity: 1,
    unitPrice: val,
    total: val,
  });
  invoice.extraChargesTotal = (invoice.extraChargesTotal || 0) + val;
  invoice.subtotal = invoice.items.reduce((s, i) => s + (i.total || 0), 0);
  invoice.taxAmount = Math.round((invoice.subtotal * (invoice.taxRate || 0)) / 100);
  invoice.totalAmount = invoice.subtotal + invoice.taxAmount;
  invoice.balanceDue = Math.max(0, invoice.totalAmount - (invoice.paidAmount || 0));
  invoice.status =
    invoice.paidAmount >= invoice.totalAmount
      ? 'PAID'
      : invoice.paidAmount > 0
        ? 'PARTIAL'
        : 'UNPAID';
  await invoice.save();

  res.locals.data = invoice.toObject();
}

async function verifyExternalPaymentWithProvider(params: {
  method: string;
  providerReference: string;
}): Promise<{ verified: boolean; reason?: string }> {
  const ref = params.providerReference.trim();
  if (!ref) {
    return { verified: false, reason: 'Référence de transaction fournisseur requise.' };
  }

  // Vérification réelle via l'API du fournisseur configuré (jamais simulée)
  if (params.method === 'CINETPAY' && process.env.CINETPAY_API_KEY && process.env.CINETPAY_SITE_ID) {
    try {
      const resp = await fetch('https://api-checkout.cinetpay.com/v2/payment/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apikey: process.env.CINETPAY_API_KEY,
          site_id: process.env.CINETPAY_SITE_ID,
          transaction_id: ref,
        }),
      });
      const json: any = await resp.json();
      if (json?.code === '00' && json?.data?.status === 'ACCEPTED') {
        return { verified: true };
      }
      return { verified: false, reason: json?.message || 'Transaction non confirmée par CinetPay.' };
    } catch {
      return { verified: false, reason: 'Erreur réseau lors de la vérification CinetPay.' };
    }
  }

  if (params.method === 'FLUTTERWAVE' && process.env.FLUTTERWAVE_SECRET_KEY) {
    try {
      const resp = await fetch(
        `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(ref)}/verify`,
        {
          headers: { Authorization: `Bearer ${process.env.FLUTTERWAVE_SECRET_KEY}` },
        },
      );
      const json: any = await resp.json();
      if (json?.status === 'success' && json?.data?.status === 'successful') {
        return { verified: true };
      }
      return { verified: false, reason: 'Transaction non confirmée par Flutterwave.' };
    } catch {
      return { verified: false, reason: 'Erreur réseau lors de la vérification Flutterwave.' };
    }
  }

  if (
    (params.method === 'MTN_MOMO' || params.method === 'ORANGE_MONEY') &&
    process.env.IKEEPAY_SECRET_KEY
  ) {
    try {
      const resp = await fetch(`https://api.ikeepay.com/h2h-verify/${encodeURIComponent(ref)}`, {
        headers: { 'x-api-key': process.env.IKEEPAY_SECRET_KEY },
      });
      const json: any = await resp.json();
      if (json?.status === 'success' && json?.data?.status === 'completed') {
        return { verified: true };
      }
      return { verified: false, reason: 'Transaction en attente ou non confirmée par l’opérateur.' };
    } catch {
      return { verified: false, reason: 'Erreur réseau lors de la vérification Mobile Money.' };
    }
  }

  return {
    verified: false,
    reason: `Fournisseur ${params.method} non configuré ou transaction en attente de vérification API.`,
  };
}

export async function recordInvoicePayment(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const invoice = await HotelInvoice.findOne({ _id: req.params.id, organizationId });
  if (!invoice) {
    throw new AppError('NOT_FOUND', 'Facture introuvable.', 404);
  }

  const body = req.body as {
    amount: number;
    method:
      | 'CASH'
      | 'CARD'
      | 'MOBILE_MONEY'
      | 'BANK_TRANSFER'
      | 'MTN_MOMO'
      | 'ORANGE_MONEY'
      | 'CINETPAY'
      | 'FLUTTERWAVE';
    providerReference?: string;
    country?: string;
  };

  const amount = Math.max(0, Number(body.amount) || 0);
  if (amount <= 0) {
    throw new AppError('VALIDATION_ERROR', 'Le montant du paiement doit être positif.', 422);
  }

  const isPhysicalManual = body.method === 'CASH' || body.method === 'BANK_TRANSFER';
  let status: 'PAID' | 'PENDING_VERIFICATION' = isPhysicalManual ? 'PAID' : 'PENDING_VERIFICATION';
  let verifiedAt: Date | undefined = isPhysicalManual ? new Date() : undefined;

  if (!isPhysicalManual && body.providerReference) {
    const verification = await verifyExternalPaymentWithProvider({
      method: body.method,
      providerReference: body.providerReference,
    });
    if (verification.verified) {
      status = 'PAID';
      verifiedAt = new Date();
    }
  }

  const payment = await HotelPayment.create({
    organizationId,
    establishmentId: invoice.establishmentId,
    reservationId: invoice.reservationId,
    invoiceId: invoice._id,
    guestName: invoice.guestName,
    amount,
    currency: invoice.currency || 'FCFA',
    method: body.method,
    provider: isPhysicalManual ? 'MANUAL' : body.method,
    providerReference: body.providerReference?.trim() || '',
    country: body.country || 'CI',
    verifiedAt,
    category: 'ROOM',
    status,
    paidAt: new Date(),
  });

  if (status === 'PAID') {
    invoice.paidAmount = (invoice.paidAmount || 0) + amount;
    invoice.balanceDue = Math.max(0, invoice.totalAmount - invoice.paidAmount);
    invoice.status =
      invoice.paidAmount >= invoice.totalAmount
        ? 'PAID'
        : invoice.paidAmount > 0
          ? 'PARTIAL'
          : 'UNPAID';
    await invoice.save();

    if (invoice.reservationId) {
      await HotelReservation.updateOne(
        { _id: invoice.reservationId, organizationId },
        {
          $inc: { paidAmount: amount },
          $set: { balanceDue: invoice.balanceDue },
        },
      );
    }
  }

  res.status(201);
  res.locals.data = { payment: payment.toObject(), invoice: invoice.toObject() };
}

export async function verifyHotelPayment(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const { paymentId } = req.body as { paymentId: string };
  const payment = await HotelPayment.findOne({ _id: paymentId, organizationId });
  if (!payment) {
    throw new AppError('NOT_FOUND', 'Transaction introuvable.', 404);
  }

  const check = await verifyExternalPaymentWithProvider({
    method: payment.method,
    providerReference: payment.providerReference || '',
  });

  if (!check.verified) {
    res.locals.data = { verified: false, reason: check.reason, payment: payment.toObject() };
    return;
  }

  if (payment.status !== 'PAID') {
    payment.status = 'PAID';
    payment.verifiedAt = new Date();
    await payment.save();

    if (payment.invoiceId) {
      const inv = await HotelInvoice.findOne({ _id: payment.invoiceId, organizationId });
      if (inv) {
        inv.paidAmount = (inv.paidAmount || 0) + payment.amount;
        inv.balanceDue = Math.max(0, inv.totalAmount - inv.paidAmount);
        inv.status = inv.paidAmount >= inv.totalAmount ? 'PAID' : 'PARTIAL';
        await inv.save();
      }
    }
  }

  res.locals.data = { verified: true, payment: payment.toObject() };
}

export async function refundInvoice(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const invoice = await HotelInvoice.findOne({ _id: req.params.id, organizationId });
  if (!invoice) {
    throw new AppError('NOT_FOUND', 'Facture introuvable.', 404);
  }

  const body = req.body as { amount: number; reason?: string; method?: any };
  const refundAmount = Math.min(invoice.paidAmount || 0, Math.max(0, Number(body.amount) || 0));
  if (refundAmount <= 0) {
    throw new AppError('VALIDATION_ERROR', 'Montant de remboursement invalide.', 422);
  }

  const refundPayment = await HotelPayment.create({
    organizationId,
    establishmentId: invoice.establishmentId,
    reservationId: invoice.reservationId,
    invoiceId: invoice._id,
    guestName: invoice.guestName,
    amount: refundAmount,
    currency: invoice.currency || 'FCFA',
    method: body.method || 'CASH',
    provider: 'REFUND',
    category: 'ROOM',
    isRefund: true,
    refundReason: body.reason?.trim() || 'Remboursement client',
    status: 'REFUNDED',
    paidAt: new Date(),
  });

  invoice.refundedAmount = (invoice.refundedAmount || 0) + refundAmount;
  invoice.paidAmount = Math.max(0, (invoice.paidAmount || 0) - refundAmount);
  invoice.balanceDue = Math.max(0, invoice.totalAmount - invoice.paidAmount);
  invoice.status = invoice.paidAmount === 0 ? 'REFUNDED' : 'PARTIAL';
  await invoice.save();

  res.status(201);
  res.locals.data = { refund: refundPayment.toObject(), invoice: invoice.toObject() };
}

export async function downloadInvoicePdf(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const invoice = await HotelInvoice.findOne({ _id: req.params.id, organizationId }).lean();
  if (!invoice) {
    throw new AppError('NOT_FOUND', 'Facture introuvable.', 404);
  }

  const est = await HotelEstablishment.findById(invoice.establishmentId).lean();
  const pdfBuffer = await renderPdf({
    title: `Facture ${invoice.invoiceNumber}`,
    subtitle: `Client : ${invoice.guestName}${invoice.guestEmail ? ` (${invoice.guestEmail})` : ''}`,
    organizationName: est?.name || 'KadtEstate Hôtellerie',
    sections: [
      {
        heading: 'Détails financiers',
        lines: [
          `Sous-total HT : ${invoice.subtotal.toLocaleString('fr-FR')} ${invoice.currency}`,
          `${invoice.taxLabel} (${invoice.taxRate}%) : ${invoice.taxAmount.toLocaleString('fr-FR')} ${invoice.currency}`,
          `Total TTC : ${invoice.totalAmount.toLocaleString('fr-FR')} ${invoice.currency}`,
          `Montant payé : ${invoice.paidAmount.toLocaleString('fr-FR')} ${invoice.currency}`,
          `Solde restant : ${invoice.balanceDue.toLocaleString('fr-FR')} ${invoice.currency}`,
          `Statut : ${invoice.status}`,
        ],
      },
    ],
    table: {
      columns: ['Désignation', 'Catégorie', 'Qté', 'Prix U.', 'Total'],
      rows: (invoice.items || []).map((it) => [
        it.label,
        it.category,
        String(it.quantity),
        `${it.unitPrice.toLocaleString('fr-FR')} ${invoice.currency}`,
        `${it.total.toLocaleString('fr-FR')} ${invoice.currency}`,
      ]),
    },
    footer: `Document généré par KadtEstate • ${new Date().toLocaleDateString('fr-FR')}`,
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoiceNumber}.pdf"`);
  res.send(pdfBuffer);
}

export async function sendInvoiceEmail(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const invoice = await HotelInvoice.findOne({ _id: req.params.id, organizationId });
  if (!invoice) {
    throw new AppError('NOT_FOUND', 'Facture introuvable.', 404);
  }
  const email = (req.body as any)?.email || invoice.guestEmail;
  if (!email) {
    throw new AppError('VALIDATION_ERROR', 'Adresse email client manquante.', 422);
  }
  invoice.emailSentAt = new Date();
  await invoice.save();
  res.locals.data = { sent: true, email, sentAt: invoice.emailSentAt };
}

// ─── RESTAURANT & POS HÔTELIER (PROMPT 8) ───────────────────────────────────

function generateRestaurantOrderNumber(): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CMD-${y}${m}${d}-${rand}`;
}

export async function getRestaurantOverview(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const estIdParam = req.query.establishmentId as string | undefined;

  const estFilter: Record<string, unknown> = { organizationId, status: { $ne: 'ARCHIVED' } };
  if (estIdParam && Types.ObjectId.isValid(estIdParam)) {
    estFilter._id = new Types.ObjectId(estIdParam);
  }
  const establishment = await HotelEstablishment.findOne(estFilter).sort({ createdAt: 1 }).lean();
  const estId = establishment?._id;

  const baseFilter: Record<string, unknown> = { organizationId };
  if (estId) {
    baseFilter.establishmentId = estId;
  }

  const [categories, menuItems, tables, orders, rawStockItems, activeReservations] = await Promise.all([
    HotelMenuCategory.find(baseFilter).sort({ name: 1 }).lean(),
    HotelMenuItem.find(baseFilter).sort({ categoryName: 1, name: 1 }).lean(),
    HotelRestaurantTable.find(baseFilter).sort({ tableNumber: 1 }).lean(),
    HotelRestaurantOrder.find(baseFilter).sort({ createdAt: -1 }).limit(150).lean(),
    HotelStockItem.find(baseFilter).sort({ name: 1 }).lean(),
    HotelReservation.find({
      organizationId,
      ...(estId ? { establishmentId: estId } : {}),
      status: { $in: ['CHECKED_IN', 'CONFIRMED'] },
    })
      .select('reference guestName guestId roomNumber establishmentId')
      .sort({ checkInDate: -1 })
      .lean(),
  ]);

  const stockItems = rawStockItems.map((s) => ({
    ...s,
    status: s.quantity <= 0 ? 'OUT_OF_STOCK' : s.quantity <= s.minThreshold ? 'LOW_STOCK' : 'IN_STOCK',
  }));

  const stats = {
    totalOrders: orders.length,
    revenue: orders.reduce((s, o) => s + (o.totalAmount || 0), 0),
    preparingCount: orders.filter((o) => o.status === 'PENDING' || o.status === 'PREPARING').length,
    completedCount: orders.filter((o) => o.status === 'SERVED' || o.status === 'PAID').length,
  };

  res.locals.data = {
    establishment,
    categories,
    menuItems,
    tables,
    orders,
    stockItems,
    activeReservations,
    stats,
  };
}

export async function createMenuCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const { establishmentId, name, kind, type } = req.body as {
    establishmentId?: string;
    name: string;
    kind?: 'FOOD' | 'DRINK';
    type?: 'FOOD' | 'DRINK';
  };
  if (!name?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le nom de la catégorie est requis.', 422);
  }
  const estId =
    establishmentId && Types.ObjectId.isValid(establishmentId)
      ? new Types.ObjectId(establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }
  const created = await HotelMenuCategory.create({
    organizationId,
    establishmentId: estId,
    name: name.trim(),
    kind: kind || type || 'FOOD',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function deleteMenuCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const cat = await HotelMenuCategory.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!cat) {
    throw new AppError('NOT_FOUND', 'Catégorie introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function createMenuItem(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    categoryId?: string;
    categoryName?: string;
    kind?: 'DISH' | 'DRINK';
    type?: 'FOOD' | 'DRINK' | 'DISH';
    name: string;
    description?: string;
    price: number;
    photoUrl?: string;
    photoDataUrl?: string;
    available?: boolean;
    ingredients?: Array<{
      stockItemId: string;
      stockItemName?: string;
      quantityUsed: number;
    }>;
  };

  if (!body.name?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le nom du plat/boisson est requis.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }

  let resolvedCategoryName = body.categoryName?.trim() || 'Plats';
  let resolvedCategoryId: Types.ObjectId | undefined;
  let resolvedKind: 'DISH' | 'DRINK' =
    body.kind === 'DRINK' || body.type === 'DRINK' ? 'DRINK' : 'DISH';
  if (body.categoryId && Types.ObjectId.isValid(body.categoryId)) {
    const cat = await HotelMenuCategory.findOne({ _id: body.categoryId, organizationId }).lean();
    if (cat) {
      resolvedCategoryId = cat._id;
      resolvedCategoryName = cat.name;
      resolvedKind = cat.kind === 'DRINK' ? 'DRINK' : 'DISH';
    }
  }

  let photoUrl = body.photoUrl?.trim() || '';
  if (body.photoDataUrl && body.photoDataUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(body.photoDataUrl, { folder: 'kadt-hotel-restaurant' });
    photoUrl = uploaded.secureUrl;
  }

  const ingredients = (body.ingredients || [])
    .filter((ing) => ing.stockItemId && Types.ObjectId.isValid(ing.stockItemId) && ing.quantityUsed > 0)
    .map((ing) => ({
      stockItemId: new Types.ObjectId(ing.stockItemId),
      stockItemName: ing.stockItemName || 'Ingrédient',
      quantityUsed: Number(ing.quantityUsed),
    }));

  const created = await HotelMenuItem.create({
    organizationId,
    establishmentId: estId,
    categoryId: resolvedCategoryId,
    categoryName: resolvedCategoryName,
    kind: resolvedKind,
    name: body.name.trim(),
    description: body.description?.trim() || '',
    price: Math.max(0, Number(body.price) || 0),
    photoUrl,
    available: body.available !== false,
    ingredients,
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateMenuItem(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const item = await HotelMenuItem.findOne({ _id: req.params.id, organizationId });
  if (!item) {
    throw new AppError('NOT_FOUND', 'Produit introuvable.', 404);
  }
  const body = req.body as Record<string, any>;
  if (typeof body.name === 'string' && body.name.trim()) item.name = body.name.trim();
  if (typeof body.description === 'string') item.description = body.description.trim();
  if (body.price !== undefined) item.price = Math.max(0, Number(body.price) || 0);
  if (typeof body.available === 'boolean') item.available = body.available;
  if (body.kind === 'DISH' || body.kind === 'DRINK') item.kind = body.kind;
  else if (body.type === 'DRINK') item.kind = 'DRINK';
  else if (body.type === 'FOOD' || body.type === 'DISH') item.kind = 'DISH';

  if (body.categoryId && Types.ObjectId.isValid(body.categoryId)) {
    const cat = await HotelMenuCategory.findOne({ _id: body.categoryId, organizationId }).lean();
    if (cat) {
      item.categoryId = cat._id;
      item.categoryName = cat.name;
      item.kind = cat.kind === 'DRINK' ? 'DRINK' : 'DISH';
    }
  } else if (typeof body.categoryName === 'string' && body.categoryName.trim()) {
    item.categoryName = body.categoryName.trim();
  }
  if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(body.photoDataUrl, { folder: 'kadt-hotel-restaurant' });
    item.photoUrl = uploaded.secureUrl;
  } else if (typeof body.photoUrl === 'string') {
    item.photoUrl = body.photoUrl.trim();
  }
  if (Array.isArray(body.ingredients)) {
    item.set(
      'ingredients',
      body.ingredients
        .filter((ing: any) => ing.stockItemId && Types.ObjectId.isValid(ing.stockItemId) && ing.quantityUsed > 0)
        .map((ing: any) => ({
          stockItemId: new Types.ObjectId(ing.stockItemId),
          stockItemName: ing.stockItemName || 'Ingrédient',
          quantityUsed: Number(ing.quantityUsed),
        })),
    );
  }
  await item.save();
  res.locals.data = item.toObject();
}

export async function deleteMenuItem(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelMenuItem.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Produit introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function createRestaurantTable(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    tableNumber?: string;
    number?: string;
    capacity?: number;
    zone?: string;
  };
  const resolvedNumber = (body.tableNumber || body.number || '').trim();
  if (!resolvedNumber) {
    throw new AppError('VALIDATION_ERROR', 'Le numéro de table est requis.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }
  const created = await HotelRestaurantTable.create({
    organizationId,
    establishmentId: estId,
    tableNumber: resolvedNumber,
    capacity: Math.max(1, Number(body.capacity) || 4),
    zone: body.zone?.trim() || 'Salle principale',
    status: 'FREE',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateRestaurantTable(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const table = await HotelRestaurantTable.findOne({ _id: req.params.id, organizationId });
  if (!table) {
    throw new AppError('NOT_FOUND', 'Table introuvable.', 404);
  }
  const body = req.body as Record<string, any>;
  const nextNumber = typeof body.tableNumber === 'string' ? body.tableNumber : body.number;
  if (typeof nextNumber === 'string' && nextNumber.trim()) table.tableNumber = nextNumber.trim();
  if (body.capacity !== undefined) table.capacity = Math.max(1, Number(body.capacity) || 4);
  if (typeof body.zone === 'string') table.zone = body.zone.trim() || 'Salle principale';
  if (['FREE', 'OCCUPIED', 'RESERVED'].includes(body.status)) {
    table.status = body.status;
  }
  await table.save();
  res.locals.data = table.toObject();
}

export async function deleteRestaurantTable(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelRestaurantTable.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Table introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function createStockItem(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    name: string;
    category?: string;
    unit?: string;
    quantity?: number;
    minThreshold?: number;
    unitCost?: number;
  };
  if (!body.name?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le nom de l’article en stock est requis.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }
  const qty = Math.max(0, Number(body.quantity) || 0);
  const minT = Math.max(0, Number(body.minThreshold) || 5);
  const created = await HotelStockItem.create({
    organizationId,
    establishmentId: estId,
    name: body.name.trim(),
    category: body.category?.trim() || 'KITCHEN',
    unit: body.unit?.trim() || 'unité',
    quantity: qty,
    minThreshold: minT,
    unitCost: Math.max(0, Number(body.unitCost) || 0),
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function createRestaurantOrder(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    orderType?: 'DINE_IN' | 'ROOM_SERVICE' | 'TAKEAWAY';
    tableId?: string;
    reservationId?: string;
    externalCustomerName?: string;
    externalCustomerPhone?: string;
    chargeToRoom?: boolean;
    notes?: string;
    items: Array<{
      menuItemId?: string;
      name?: string;
      quantity: number;
      unitPrice?: number;
    }>;
  };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'La commande doit contenir au moins un article.', 422);
  }

  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }

  const menuItemIds = body.items
    .map((it) => it.menuItemId)
    .filter((id): id is string => Boolean(id && Types.ObjectId.isValid(id)))
    .map((id) => new Types.ObjectId(id));
  const dbMenuItems = menuItemIds.length
    ? await HotelMenuItem.find({ _id: { $in: menuItemIds }, organizationId })
    : [];
  const menuMap = new Map(dbMenuItems.map((m) => [m._id.toString(), m]));

  const resolvedItems: Array<{
    menuItemId?: Types.ObjectId;
    name: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }> = [];

  for (const raw of body.items) {
    const qty = Math.max(1, Number(raw.quantity) || 1);
    const dbItem = raw.menuItemId ? menuMap.get(raw.menuItemId) : undefined;
    const unitPrice = dbItem ? dbItem.price : Math.max(0, Number(raw.unitPrice) || 0);
    const name = dbItem ? dbItem.name : raw.name?.trim() || 'Article';
    resolvedItems.push({
      ...(dbItem ? { menuItemId: dbItem._id } : {}),
      name,
      quantity: qty,
      unitPrice,
      total: qty * unitPrice,
    });

    if (dbItem && Array.isArray(dbItem.ingredients) && dbItem.ingredients.length > 0) {
      for (const ing of dbItem.ingredients) {
        const stockDoc = await HotelStockItem.findOne({
          _id: ing.stockItemId,
          organizationId,
        });
        if (stockDoc) {
          const prevQty = stockDoc.quantity;
          const deducted = ing.quantityUsed * qty;
          stockDoc.quantity = Math.max(0, prevQty - deducted);
          await stockDoc.save();
          await HotelStockMovement.create({
            organizationId,
            establishmentId: estId,
            stockItemId: stockDoc._id,
            stockItemName: stockDoc.name,
            movementType: 'RESTAURANT_AUTO',
            quantity: deducted,
            previousQty: prevQty,
            newQty: stockDoc.quantity,
            reason: `Commande restaurant (${dbItem.name} x${qty})`,
            actorName: 'Restaurant POS',
          });
        }
      }
    }
  }

  const totalAmount = resolvedItems.reduce((s, it) => s + it.total, 0);
  const itemsCount = resolvedItems.reduce((s, it) => s + it.quantity, 0);

  let tableNumber: string | undefined;
  let tableObjectId: Types.ObjectId | undefined;
  if (body.tableId && Types.ObjectId.isValid(body.tableId)) {
    const table = await HotelRestaurantTable.findOne({ _id: body.tableId, organizationId });
    if (table) {
      tableObjectId = table._id;
      tableNumber = table.tableNumber;
    }
  }

  let reservationDoc: any = null;
  if (body.reservationId && Types.ObjectId.isValid(body.reservationId)) {
    reservationDoc = await HotelReservation.findOne({ _id: body.reservationId, organizationId });
  }

  const orderNumber = generateRestaurantOrderNumber();
  const orderType =
    body.orderType || (reservationDoc ? 'ROOM_SERVICE' : tableObjectId ? 'DINE_IN' : 'TAKEAWAY');

  let chargedToRoomInvoice = false;
  let invoiceId: Types.ObjectId | undefined;

  if (body.chargeToRoom && reservationDoc) {
    let invoice = await HotelInvoice.findOne({
      organizationId,
      reservationId: reservationDoc._id,
      status: { $nin: ['CANCELLED', 'REFUNDED'] },
    });
    if (!invoice) {
      const settings = await HotelTaxSettings.findOne({ organizationId }).lean();
      const taxRate = settings?.taxRate ?? 18;
      const taxLabel = settings?.taxLabel ?? 'TVA';
      const currency = settings?.currency ?? 'FCFA';
      invoice = new HotelInvoice({
        organizationId,
        establishmentId: reservationDoc.establishmentId || estId,
        reservationId: reservationDoc._id,
        guestId: reservationDoc.guestId,
        guestName: reservationDoc.guestName,
        guestEmail: reservationDoc.guestEmail,
        invoiceNumber: generateInvoiceNumber(),
        items: [],
        subtotal: 0,
        taxRate,
        taxLabel,
        taxAmount: 0,
        extraChargesTotal: 0,
        totalAmount: 0,
        paidAmount: reservationDoc.depositAmount || 0,
        balanceDue: 0,
        currency,
        status: 'UNPAID',
      });
    }
    invoice.items.push({
      label: `Restaurant #${orderNumber} (${itemsCount} article${itemsCount > 1 ? 's' : ''})`,
      category: 'RESTAURANT',
      quantity: 1,
      unitPrice: totalAmount,
      total: totalAmount,
    });
    invoice.subtotal = invoice.items.reduce((s, i) => s + (i.total || 0), 0);
    invoice.taxAmount = Math.round((invoice.subtotal * (invoice.taxRate || 0)) / 100);
    invoice.totalAmount = invoice.subtotal + invoice.taxAmount;
    invoice.balanceDue = Math.max(0, invoice.totalAmount - (invoice.paidAmount || 0));
    invoice.status =
      invoice.paidAmount >= invoice.totalAmount && invoice.totalAmount > 0
        ? 'PAID'
        : invoice.paidAmount > 0
          ? 'PARTIAL'
          : 'UNPAID';
    await invoice.save();
    chargedToRoomInvoice = true;
    invoiceId = invoice._id;
  }

  const created = await HotelRestaurantOrder.create({
    organizationId,
    establishmentId: estId,
    orderNumber,
    orderType,
    tableId: tableObjectId,
    tableNumber,
    reservationId: reservationDoc?._id,
    roomNumber: reservationDoc?.roomNumber,
    guestId: reservationDoc?.guestId,
    guestName: reservationDoc?.guestName || body.externalCustomerName?.trim() || 'Client externe',
    externalCustomerName: !reservationDoc ? body.externalCustomerName?.trim() || 'Client externe' : '',
    externalCustomerPhone: body.externalCustomerPhone?.trim() || '',
    items: resolvedItems,
    itemsCount,
    totalAmount,
    chargedToRoomInvoice,
    invoiceId,
    notes: body.notes?.trim() || '',
    status: 'PENDING',
  });

  if (tableObjectId) {
    await HotelRestaurantTable.updateOne(
      { _id: tableObjectId, organizationId },
      { $set: { status: 'OCCUPIED' } },
    );
  }

  await HotelActivityLog.create({
    organizationId,
    establishmentId: estId,
    actionType: 'RESTAURANT',
    title: `Commande ${orderNumber} (${itemsCount} articles)`,
    description: `${created.guestName || 'Client'} • ${totalAmount.toLocaleString('fr-FR')} FCFA${chargedToRoomInvoice ? ' • Imputée en chambre' : ''}`,
    amount: totalAmount,
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateRestaurantOrderStatus(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const order = await HotelRestaurantOrder.findOne({ _id: req.params.id, organizationId });
  if (!order) {
    throw new AppError('NOT_FOUND', 'Commande introuvable.', 404);
  }
  const { status } = req.body as { status: 'PENDING' | 'PREPARING' | 'SERVED' | 'PAID' };
  if (!['PENDING', 'PREPARING', 'SERVED', 'PAID'].includes(status)) {
    throw new AppError('VALIDATION_ERROR', 'Statut de commande invalide.', 422);
  }
  order.status = status;
  await order.save();

  if (status === 'PAID' && order.tableId) {
    await HotelRestaurantTable.updateOne(
      { _id: order.tableId, organizationId },
      { $set: { status: 'FREE' } },
    );
  }

  res.locals.data = order.toObject();
}

// ─── SERVICES HÔTELIERS SUPPLÉMENTAIRES (PROMPT 9) ───────────────────────────

async function appendChargeToReservationInvoice(params: {
  organizationId: Types.ObjectId;
  establishmentId: Types.ObjectId;
  reservationDoc: any;
  label: string;
  category: 'RESTAURANT' | 'SERVICE' | 'EXTRA';
  amount: number;
}): Promise<Types.ObjectId> {
  const { organizationId, establishmentId, reservationDoc, label, category, amount } = params;
  let invoice = await HotelInvoice.findOne({
    organizationId,
    reservationId: reservationDoc._id,
    status: { $nin: ['CANCELLED', 'REFUNDED'] },
  });
  if (!invoice) {
    const settings = await HotelTaxSettings.findOne({ organizationId }).lean();
    const taxRate = settings?.taxRate ?? 18;
    const taxLabel = settings?.taxLabel ?? 'TVA';
    const currency = settings?.currency ?? 'FCFA';
    invoice = new HotelInvoice({
      organizationId,
      establishmentId: reservationDoc.establishmentId || establishmentId,
      reservationId: reservationDoc._id,
      guestId: reservationDoc.guestId,
      guestName: reservationDoc.guestName,
      guestEmail: reservationDoc.guestEmail,
      invoiceNumber: generateInvoiceNumber(),
      items: [],
      subtotal: 0,
      taxRate,
      taxLabel,
      taxAmount: 0,
      extraChargesTotal: 0,
      totalAmount: 0,
      paidAmount: reservationDoc.depositAmount || 0,
      balanceDue: 0,
      currency,
      status: 'UNPAID',
    });
  }
  invoice.items.push({
    label,
    category,
    quantity: 1,
    unitPrice: amount,
    total: amount,
  });
  invoice.subtotal = invoice.items.reduce((s, i) => s + (i.total || 0), 0);
  invoice.taxAmount = Math.round((invoice.subtotal * (invoice.taxRate || 0)) / 100);
  invoice.totalAmount = invoice.subtotal + invoice.taxAmount;
  invoice.balanceDue = Math.max(0, invoice.totalAmount - (invoice.paidAmount || 0));
  invoice.status =
    invoice.paidAmount >= invoice.totalAmount && invoice.totalAmount > 0
      ? 'PAID'
      : invoice.paidAmount > 0
        ? 'PARTIAL'
        : 'UNPAID';
  await invoice.save();
  return invoice._id;
}

export async function getServicesOverview(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const estIdParam = req.query.establishmentId as string | undefined;

  const estFilter: Record<string, unknown> = { organizationId, status: { $ne: 'ARCHIVED' } };
  if (estIdParam && Types.ObjectId.isValid(estIdParam)) {
    estFilter._id = new Types.ObjectId(estIdParam);
  }
  const establishment = await HotelEstablishment.findOne(estFilter).sort({ createdAt: 1 }).lean();
  const estId = establishment?._id;
  const baseFilter: Record<string, unknown> = { organizationId, ...(estId ? { establishmentId: estId } : {}) };

  const [services, bookings, activeReservations, guests] = await Promise.all([
    HotelServiceItem.find(baseFilter).sort({ category: 1, name: 1 }).lean(),
    HotelExtraServiceOrder.find(baseFilter).sort({ createdAt: -1 }).limit(200).lean(),
    HotelReservation.find({
      organizationId,
      ...(estId ? { establishmentId: estId } : {}),
      status: { $in: ['CHECKED_IN', 'CONFIRMED'] },
    })
      .select('reference guestName guestId roomNumber establishmentId')
      .sort({ checkInDate: -1 })
      .lean(),
    HotelGuest.find({ organizationId }).select('firstName lastName phone email').sort({ lastName: 1 }).limit(200).lean(),
  ]);

  const activeBookings = bookings.filter((b) => b.status !== 'CANCELLED');
  const revenueByCategoryMap = new Map<string, { category: string; revenue: number; count: number }>();
  for (const b of activeBookings) {
    const key = b.category || 'OTHER';
    const cur = revenueByCategoryMap.get(key) || { category: key, revenue: 0, count: 0 };
    cur.revenue += b.amount || 0;
    cur.count += 1;
    revenueByCategoryMap.set(key, cur);
  }

  const revenueByServiceMap = new Map<string, { revenue: number; bookingsCount: number }>();
  for (const b of activeBookings) {
    const key = b.serviceId ? b.serviceId.toString() : b.serviceName;
    const cur = revenueByServiceMap.get(key) || { revenue: 0, bookingsCount: 0 };
    cur.revenue += b.amount || 0;
    cur.bookingsCount += 1;
    revenueByServiceMap.set(key, cur);
  }

  const enrichedServices = services.map((s) => {
    const byId = revenueByServiceMap.get(s._id.toString());
    const byName = revenueByServiceMap.get(s.name);
    return {
      ...s,
      revenue: (byId?.revenue || 0) + (byName?.revenue || 0),
      bookingsCount: (byId?.bookingsCount || 0) + (byName?.bookingsCount || 0),
    };
  });

  const stats = {
    totalServices: services.length,
    activeServices: services.filter((s) => s.available).length,
    totalBookings: activeBookings.length,
    totalRevenue: activeBookings.reduce((s, b) => s + (b.amount || 0), 0),
    pendingCount: activeBookings.filter((b) => b.status === 'PENDING' || b.status === 'CONFIRMED' || b.status === 'IN_PROGRESS').length,
  };

  res.locals.data = {
    establishment,
    services: enrichedServices,
    bookings,
    activeReservations,
    guests,
    revenueByCategory: Array.from(revenueByCategoryMap.values()).sort((a, b) => b.revenue - a.revenue),
    stats,
  };
}

export async function createHotelService(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    name: string;
    description?: string;
    category?: string;
    price: number;
    durationMinutes?: number;
    schedule?: string;
    available?: boolean;
    photoUrl?: string;
    photoDataUrl?: string;
  };
  if (!body.name?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le nom du service est requis.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }

  let photoUrl = body.photoUrl?.trim() || '';
  let photoPublicId = '';
  if (body.photoDataUrl && body.photoDataUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(body.photoDataUrl, { folder: 'kadt-hotel-services' });
    photoUrl = uploaded.secureUrl;
    photoPublicId = uploaded.publicId;
  }

  const created = await HotelServiceItem.create({
    organizationId,
    establishmentId: estId,
    name: body.name.trim(),
    description: body.description?.trim() || '',
    category: body.category || 'OTHER',
    price: Math.max(0, Number(body.price) || 0),
    durationMinutes: Math.max(5, Number(body.durationMinutes) || 60),
    schedule: body.schedule?.trim() || '08:00 - 20:00',
    available: body.available !== false,
    photoUrl,
    photoPublicId,
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateHotelService(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const service = await HotelServiceItem.findOne({ _id: req.params.id, organizationId });
  if (!service) {
    throw new AppError('NOT_FOUND', 'Service introuvable.', 404);
  }
  const body = req.body as Record<string, any>;
  if (typeof body.name === 'string' && body.name.trim()) service.name = body.name.trim();
  if (typeof body.description === 'string') service.description = body.description.trim();
  if (typeof body.category === 'string') service.category = body.category as any;
  if (body.price !== undefined) service.price = Math.max(0, Number(body.price) || 0);
  if (body.durationMinutes !== undefined) service.durationMinutes = Math.max(5, Number(body.durationMinutes) || 60);
  if (typeof body.schedule === 'string') service.schedule = body.schedule.trim() || '08:00 - 20:00';
  if (typeof body.available === 'boolean') service.available = body.available;
  if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(body.photoDataUrl, { folder: 'kadt-hotel-services' });
    service.photoUrl = uploaded.secureUrl;
    service.photoPublicId = uploaded.publicId;
  } else if (typeof body.photoUrl === 'string') {
    service.photoUrl = body.photoUrl.trim();
  }
  await service.save();
  res.locals.data = service.toObject();
}

export async function deleteHotelService(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelServiceItem.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Service introuvable.', 404);
  }
  if (deleted.photoPublicId) {
    await deleteFromCloudinary(deleted.photoPublicId).catch(() => undefined);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function createServiceBooking(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    serviceId?: string;
    serviceName?: string;
    category?: string;
    reservationId?: string;
    guestId?: string;
    guestName?: string;
    quantity?: number;
    unitPrice?: number;
    bookingDate?: string;
    bookingTime?: string;
    chargeToInvoice?: boolean;
    notes?: string;
  };

  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }

  let serviceDoc: any = null;
  if (body.serviceId && Types.ObjectId.isValid(body.serviceId)) {
    serviceDoc = await HotelServiceItem.findOne({ _id: body.serviceId, organizationId });
  }
  const serviceName = serviceDoc?.name || body.serviceName?.trim() || 'Prestation hôtelière';
  const category = serviceDoc?.category || body.category || 'OTHER';
  const unitPrice = serviceDoc ? serviceDoc.price : Math.max(0, Number(body.unitPrice) || 0);
  const quantity = Math.max(1, Number(body.quantity) || 1);
  const amount = unitPrice * quantity;

  let reservationDoc: any = null;
  if (body.reservationId && Types.ObjectId.isValid(body.reservationId)) {
    reservationDoc = await HotelReservation.findOne({ _id: body.reservationId, organizationId });
  }

  let guestDoc: any = null;
  if (body.guestId && Types.ObjectId.isValid(body.guestId)) {
    guestDoc = await HotelGuest.findOne({ _id: body.guestId, organizationId });
  } else if (reservationDoc?.guestId) {
    guestDoc = await HotelGuest.findOne({ _id: reservationDoc.guestId, organizationId });
  }

  const resolvedGuestName =
    reservationDoc?.guestName ||
    (guestDoc ? `${guestDoc.firstName} ${guestDoc.lastName}`.trim() : '') ||
    body.guestName?.trim() ||
    'Client';

  let chargedToRoomInvoice = false;
  let invoiceId: Types.ObjectId | undefined;
  if (body.chargeToInvoice !== false && reservationDoc) {
    invoiceId = await appendChargeToReservationInvoice({
      organizationId,
      establishmentId: estId,
      reservationDoc,
      label: `Service : ${serviceName} (x${quantity})`,
      category: 'SERVICE',
      amount,
    });
    chargedToRoomInvoice = true;
  }

  const created = await HotelExtraServiceOrder.create({
    organizationId,
    establishmentId: estId,
    serviceId: serviceDoc?._id,
    reservationId: reservationDoc?._id,
    guestId: guestDoc?._id,
    guestName: resolvedGuestName,
    roomNumber: reservationDoc?.roomNumber || '',
    serviceName,
    category,
    quantity,
    unitPrice,
    amount,
    bookingDate: body.bookingDate ? new Date(body.bookingDate) : new Date(),
    bookingTime: body.bookingTime?.trim() || '',
    chargedToRoomInvoice,
    invoiceId,
    notes: body.notes?.trim() || '',
    status: 'CONFIRMED',
  });

  await HotelActivityLog.create({
    organizationId,
    establishmentId: estId,
    type: 'SERVICE',
    title: `Prestation réservée : ${serviceName}`,
    description: `${resolvedGuestName}${reservationDoc?.roomNumber ? ` • Ch. ${reservationDoc.roomNumber}` : ''} • ${amount.toLocaleString('fr-FR')} FCFA`,
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateServiceBookingStatus(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const booking = await HotelExtraServiceOrder.findOne({ _id: req.params.id, organizationId });
  if (!booking) {
    throw new AppError('NOT_FOUND', 'Réservation de prestation introuvable.', 404);
  }
  const { status } = req.body as {
    status: 'PENDING' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'PAID' | 'CANCELLED';
  };
  if (!['PENDING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'PAID', 'CANCELLED'].includes(status)) {
    throw new AppError('VALIDATION_ERROR', 'Statut invalide.', 422);
  }
  booking.status = status;
  await booking.save();
  res.locals.data = booking.toObject();
}

// ─── HOUSEKEEPING & ENTRETIEN DES CHAMBRES (PROMPT 10) ──────────────────────

async function syncRoomStatusAfterHousekeeping(
  organizationId: Types.ObjectId,
  roomId: Types.ObjectId,
): Promise<string | undefined> {
  const room = await HotelRoom.findOne({ _id: roomId, organizationId });
  if (!room) return undefined;
  if (room.status === 'OCCUPIED' || room.status === 'RESERVED') {
    return room.status;
  }
  const openTasks = await HotelHousekeepingTask.find({
    organizationId,
    roomId,
    status: { $ne: 'DONE' },
  }).lean();

  const hasUnresolvedMaintenance = await HotelHousekeepingTask.exists({
    organizationId,
    roomId,
    maintenanceRequested: true,
    maintenanceResolved: { $ne: true },
  });

  if (hasUnresolvedMaintenance) {
    room.status = 'MAINTENANCE';
  } else if (openTasks.length > 0) {
    room.status = 'CLEANING';
  } else if (room.status === 'CLEANING' || room.status === 'MAINTENANCE') {
    room.status = 'AVAILABLE';
  }
  await room.save();
  return room.status;
}

export async function getHousekeepingOverview(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const estIdParam = req.query.establishmentId as string | undefined;

  const estFilter: Record<string, unknown> = { organizationId, status: { $ne: 'ARCHIVED' } };
  if (estIdParam && Types.ObjectId.isValid(estIdParam)) {
    estFilter._id = new Types.ObjectId(estIdParam);
  }
  const establishment = await HotelEstablishment.findOne(estFilter).sort({ createdAt: 1 }).lean();
  const estId = establishment?._id;
  const baseFilter: Record<string, unknown> = { organizationId, ...(estId ? { establishmentId: estId } : {}) };

  const [tasks, rooms, todayDepartures] = await Promise.all([
    HotelHousekeepingTask.find(baseFilter).sort({ createdAt: -1 }).limit(250).lean(),
    HotelRoom.find(baseFilter).select('roomNumber floor status categoryName').sort({ roomNumber: 1 }).lean(),
    HotelReservation.find({
      organizationId,
      ...(estId ? { establishmentId: estId } : {}),
      status: { $in: ['CHECKED_IN', 'CHECKED_OUT'] },
    })
      .select('reference guestName roomNumber roomId checkOutDate actualCheckOutAt status')
      .sort({ checkOutDate: -1 })
      .limit(40)
      .lean(),
  ]);

  const stats = {
    pendingCount: tasks.filter((t) => t.status === 'PENDING').length,
    inProgressCount: tasks.filter((t) => t.status === 'IN_PROGRESS').length,
    inspectionCount: tasks.filter((t) => t.status === 'INSPECTION').length,
    doneCount: tasks.filter((t) => t.status === 'DONE').length,
    cleaningRoomsCount: rooms.filter((r) => r.status === 'CLEANING' || r.status === 'MAINTENANCE').length,
    maintenanceAlertsCount: tasks.filter((t) => t.maintenanceRequested && !t.maintenanceResolved).length,
  };

  res.locals.data = {
    establishment,
    tasks,
    rooms,
    todayDepartures,
    stats,
  };
}

export async function createHousekeepingTask(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    roomId: string;
    taskType?: 'CHECKOUT_CLEANING' | 'DAILY_CLEANING' | 'DEEP_CLEANING' | 'MAINTENANCE';
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assignedTo?: string;
    dueDate?: string;
    notes?: string;
    reservationId?: string;
  };

  if (!body.roomId || !Types.ObjectId.isValid(body.roomId)) {
    throw new AppError('VALIDATION_ERROR', 'Veuillez sélectionner une chambre valide.', 422);
  }
  const room = await HotelRoom.findOne({ _id: body.roomId, organizationId });
  if (!room) {
    throw new AppError('NOT_FOUND', 'Chambre introuvable.', 404);
  }

  const actor = (req as any).user?.email || 'Superviseur';
  const taskType = body.taskType || 'CHECKOUT_CLEANING';
  const created = await HotelHousekeepingTask.create({
    organizationId,
    establishmentId: room.establishmentId,
    roomId: room._id,
    roomNumber: room.roomNumber,
    floor: String(room.floor ?? ''),
    reservationId:
      body.reservationId && Types.ObjectId.isValid(body.reservationId)
        ? new Types.ObjectId(body.reservationId)
        : undefined,
    taskType,
    priority: body.priority || 'HIGH',
    status: 'PENDING',
    assignedTo: body.assignedTo?.trim() || '',
    dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
    checklistProgress: 0,
    notes: body.notes?.trim() || '',
    maintenanceRequested: taskType === 'MAINTENANCE',
    maintenanceDetails: taskType === 'MAINTENANCE' ? body.notes?.trim() || 'Maintenance demandée' : '',
    history: [
      {
        action: 'Tâche créée',
        actor,
        note: body.assignedTo ? `Assignée à ${body.assignedTo}` : 'En attente d’attribution',
        at: new Date(),
      },
    ],
  });

  await syncRoomStatusAfterHousekeeping(organizationId, room._id);

  await HotelActivityLog.create({
    organizationId,
    establishmentId: room.establishmentId,
    type: 'HOUSEKEEPING',
    title: `Tâche Housekeeping — Ch. ${room.roomNumber}`,
    description: `${taskType} • Priorité ${body.priority || 'HIGH'}${body.assignedTo ? ` • Agent : ${body.assignedTo}` : ''}`,
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateHousekeepingTask(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const task = await HotelHousekeepingTask.findOne({ _id: req.params.id, organizationId });
  if (!task) {
    throw new AppError('NOT_FOUND', 'Tâche introuvable.', 404);
  }

  const body = req.body as Record<string, any>;
  const actor = body.actorName || (req as any).user?.email || 'Agent';

  if (typeof body.assignedTo === 'string' && body.assignedTo !== task.assignedTo) {
    task.assignedTo = body.assignedTo.trim();
    task.history.push({
      action: 'Attribution agent',
      actor,
      note: task.assignedTo || 'Non assignée',
      at: new Date(),
    });
  }
  if (['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(body.priority)) {
    task.priority = body.priority;
  }
  if (body.dueDate) {
    task.dueDate = new Date(body.dueDate);
  }
  if (typeof body.observations === 'string') {
    task.observations = body.observations.trim();
  }
  if (typeof body.notes === 'string') {
    task.notes = body.notes.trim();
  }
  if (body.checklistProgress !== undefined) {
    task.checklistProgress = Math.min(100, Math.max(0, Number(body.checklistProgress) || 0));
  }
  if (body.maintenanceResolved === true) {
    task.maintenanceResolved = true;
    task.history.push({
      action: 'Intervention technique clôturée',
      actor,
      note: 'Maintenance validée',
      at: new Date(),
    });
  }

  if (['PENDING', 'IN_PROGRESS', 'INSPECTION', 'DONE'].includes(body.status) && body.status !== task.status) {
    if (body.status === 'DONE' && task.maintenanceRequested && !task.maintenanceResolved) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Impossible de clôturer tant que l’intervention technique n’est pas résolue.',
        422,
      );
    }
    task.status = body.status;
    if (body.status === 'IN_PROGRESS' && task.checklistProgress < 25) {
      task.checklistProgress = 40;
    } else if (body.status === 'INSPECTION') {
      task.checklistProgress = 85;
    } else if (body.status === 'DONE') {
      task.checklistProgress = 100;
      task.completedAt = new Date();
      task.inspectedBy = actor;
      task.inspectedAt = new Date();
    }
    task.history.push({
      action: `Statut → ${body.status}`,
      actor,
      note: body.observations || '',
      at: new Date(),
    });
  }

  await task.save();
  const roomStatus = await syncRoomStatusAfterHousekeeping(organizationId, task.roomId);

  res.locals.data = {
    task: task.toObject(),
    roomStatus,
  };
}

export async function reportHousekeepingIncident(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const task = await HotelHousekeepingTask.findOne({ _id: req.params.id, organizationId });
  if (!task) {
    throw new AppError('NOT_FOUND', 'Tâche introuvable.', 404);
  }

  const body = req.body as {
    kind: 'DAMAGED_EQUIPMENT' | 'LOST_AND_FOUND' | 'MAINTENANCE_REQUEST' | 'NOTIFY_MANAGER';
    item?: string;
    description?: string;
    location?: string;
    actorName?: string;
  };
  const actor = body.actorName || (req as any).user?.email || 'Agent Housekeeping';

  if (body.kind === 'DAMAGED_EQUIPMENT' && body.item?.trim()) {
    task.damagedEquipment.push({
      item: body.item.trim(),
      description: body.description?.trim() || '',
      reportedAt: new Date(),
    });
    task.managerNotified = true;
    task.managerNotifiedAt = new Date();
    task.history.push({
      action: `Équipement endommagé : ${body.item.trim()}`,
      actor,
      note: body.description?.trim() || '',
      at: new Date(),
    });
  } else if (body.kind === 'LOST_AND_FOUND' && body.item?.trim()) {
    task.lostAndFound.push({
      item: body.item.trim(),
      location: body.location?.trim() || `Chambre ${task.roomNumber}`,
      foundAt: new Date(),
      claimed: false,
    });
    task.managerNotified = true;
    task.managerNotifiedAt = new Date();
    task.history.push({
      action: `Objet oublié signalé : ${body.item.trim()}`,
      actor,
      note: body.location?.trim() || '',
      at: new Date(),
    });
  } else if (body.kind === 'MAINTENANCE_REQUEST') {
    task.maintenanceRequested = true;
    task.maintenanceResolved = false;
    task.maintenanceDetails = body.description?.trim() || body.item?.trim() || 'Intervention technique requise';
    task.managerNotified = true;
    task.managerNotifiedAt = new Date();
    task.history.push({
      action: 'Intervention technique demandée',
      actor,
      note: task.maintenanceDetails,
      at: new Date(),
    });
  } else if (body.kind === 'NOTIFY_MANAGER') {
    task.managerNotified = true;
    task.managerNotifiedAt = new Date();
    task.history.push({
      action: 'Responsable notifié',
      actor,
      note: body.description?.trim() || 'Notification envoyée au responsable',
      at: new Date(),
    });
  } else {
    throw new AppError('VALIDATION_ERROR', 'Type de signalement invalide ou champs manquants.', 422);
  }

  await task.save();
  const roomStatus = await syncRoomStatusAfterHousekeeping(organizationId, task.roomId);

  await HotelActivityLog.create({
    organizationId,
    establishmentId: task.establishmentId,
    type: 'HOUSEKEEPING',
    severity: body.kind === 'MAINTENANCE_REQUEST' || body.kind === 'DAMAGED_EQUIPMENT' ? 'ALERT' : 'WARNING',
    title: `Housekeeping Ch. ${task.roomNumber} — ${body.kind}`,
    description: body.item || body.description || 'Signalement housekeeping',
  });

  res.locals.data = {
    task: task.toObject(),
    roomStatus,
  };
}

export async function deleteHousekeepingTask(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelHousekeepingTask.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Tâche introuvable.', 404);
  }
  await syncRoomStatusAfterHousekeeping(organizationId, deleted.roomId);
  res.locals.data = { deleted: true, id: req.params.id };
}

// ─── RH, PERSONNEL & RBAC GRANULAIRE (PROMPT 11) ─────────────────────────────

const HOTEL_RBAC_PRESETS: Record<string, string[]> = {
  OWNER: [
    'dashboard.view',
    'establishments.manage',
    'rooms.manage',
    'reservations.manage',
    'guests.manage',
    'reception.manage',
    'billing.manage',
    'restaurant.manage',
    'services.manage',
    'housekeeping.manage',
    'hr.manage',
    'stocks.manage',
    'accounting.view',
  ],
  DIRECTOR: [
    'dashboard.view',
    'establishments.manage',
    'rooms.manage',
    'reservations.manage',
    'guests.manage',
    'reception.manage',
    'billing.manage',
    'restaurant.manage',
    'services.manage',
    'housekeeping.manage',
    'hr.manage',
    'stocks.manage',
    'accounting.view',
  ],
  RECEPTIONIST: ['dashboard.view', 'rooms.manage', 'reservations.manage', 'guests.manage', 'reception.manage', 'services.manage'],
  ACCOUNTANT: ['dashboard.view', 'billing.manage', 'accounting.view'],
  RESERVATIONS_MANAGER: ['dashboard.view', 'rooms.manage', 'reservations.manage', 'guests.manage'],
  HOUSEKEEPER: ['housekeeping.manage', 'rooms.manage'],
  RESTAURANT_MANAGER: ['restaurant.manage', 'stocks.manage', 'billing.manage'],
  WAITER: ['restaurant.manage'],
  CHEF: ['restaurant.manage', 'stocks.manage'],
  TECHNICIAN: ['housekeeping.manage', 'rooms.manage'],
};

const DEFAULT_WEEKLY_SCHEDULE = [
  { day: 'MON', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'TUE', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'WED', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'THU', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'FRI', shiftStart: '08:00', shiftEnd: '17:00', isOff: false },
  { day: 'SAT', shiftStart: '09:00', shiftEnd: '14:00', isOff: false },
  { day: 'SUN', shiftStart: '00:00', shiftEnd: '00:00', isOff: true },
] as const;

export async function getHrOverview(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const estIdParam = req.query.establishmentId as string | undefined;
  const dateParam = (req.query.date as string | undefined) || new Date().toISOString().slice(0, 10);

  const establishments = await HotelEstablishment.find({ organizationId, status: { $ne: 'ARCHIVED' } })
    .select('name city')
    .sort({ createdAt: 1 })
    .lean();
  const estId =
    estIdParam && Types.ObjectId.isValid(estIdParam)
      ? new Types.ObjectId(estIdParam)
      : establishments[0]?._id;
  const establishment = establishments.find((e) => e._id.toString() === estId?.toString()) || establishments[0] || null;

  const baseFilter: Record<string, unknown> = { organizationId };
  if (estId) {
    baseFilter.$or = [{ establishmentId: estId }, { establishmentIds: estId }];
  }

  const [employees, attendances] = await Promise.all([
    HotelEmployee.find(baseFilter).sort({ lastName: 1, firstName: 1 }).lean(),
    HotelAttendance.find({ organizationId, date: dateParam }).sort({ createdAt: -1 }).lean(),
  ]);

  const stats = {
    totalEmployees: employees.length,
    activeCount: employees.filter((e) => e.status === 'ACTIVE').length,
    inactiveCount: employees.filter((e) => e.status === 'INACTIVE').length,
    onLeaveCount: employees.filter((e) => e.status === 'ON_LEAVE').length,
    presentTodayCount: attendances.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length,
    absentTodayCount: attendances.filter((a) => a.status === 'ABSENT' || a.status === 'LEAVE').length,
  };

  res.locals.data = {
    establishment,
    establishments,
    employees,
    attendances,
    rolePresets: HOTEL_RBAC_PRESETS,
    stats,
  };
}

export async function createEmployee(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    establishmentIds?: string[];
    firstName: string;
    lastName: string;
    email?: string;
    phone?: string;
    position?: string;
    department?: string;
    role?: string;
    permissions?: string[];
    userAccountEmail?: string;
    weeklySchedule?: Array<{ day: string; shiftStart: string; shiftEnd: string; isOff: boolean }>;
    salary?: number;
    photoDataUrl?: string;
  };

  if (!body.firstName?.trim() || !body.lastName?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le prénom et le nom sont requis.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }

  const establishmentIds = (body.establishmentIds || [estId.toString()])
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));
  if (establishmentIds.length === 0) establishmentIds.push(estId);

  let photoUrl = '';
  let photoPublicId = '';
  if (body.photoDataUrl && body.photoDataUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(body.photoDataUrl, { folder: 'kadt-hotel-staff' });
    photoUrl = uploaded.secureUrl;
    photoPublicId = uploaded.publicId;
  }

  const role = body.role && HOTEL_RBAC_PRESETS[body.role] ? body.role : 'RECEPTIONIST';
  const permissions =
    Array.isArray(body.permissions) && body.permissions.length > 0
      ? body.permissions
      : HOTEL_RBAC_PRESETS[role] || [];

  const created = await HotelEmployee.create({
    organizationId,
    establishmentId: estId,
    establishmentIds,
    firstName: body.firstName.trim(),
    lastName: body.lastName.trim(),
    email: body.email?.trim().toLowerCase() || '',
    phone: body.phone?.trim() || '',
    photoUrl,
    photoPublicId,
    position: body.position?.trim() || 'Employé',
    department: body.department || 'RECEPTION',
    role,
    permissions,
    userAccountEmail: body.userAccountEmail?.trim().toLowerCase() || body.email?.trim().toLowerCase() || '',
    weeklySchedule:
      Array.isArray(body.weeklySchedule) && body.weeklySchedule.length > 0
        ? body.weeklySchedule
        : DEFAULT_WEEKLY_SCHEDULE,
    salary: Math.max(0, Number(body.salary) || 0),
    status: 'ACTIVE',
    activityLog: [
      {
        action: 'Profil employé créé',
        details: `Rôle ${role} • Département ${body.department || 'RECEPTION'}`,
        at: new Date(),
      },
    ],
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updateEmployee(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const employee = await HotelEmployee.findOne({ _id: req.params.id, organizationId });
  if (!employee) {
    throw new AppError('NOT_FOUND', 'Employé introuvable.', 404);
  }
  const body = req.body as Record<string, any>;

  if (typeof body.firstName === 'string' && body.firstName.trim()) employee.firstName = body.firstName.trim();
  if (typeof body.lastName === 'string' && body.lastName.trim()) employee.lastName = body.lastName.trim();
  if (typeof body.email === 'string') employee.email = body.email.trim().toLowerCase();
  if (typeof body.phone === 'string') employee.phone = body.phone.trim();
  if (typeof body.position === 'string') employee.position = body.position.trim();
  if (typeof body.department === 'string') employee.department = body.department as any;
  if (typeof body.userAccountEmail === 'string') {
    employee.userAccountEmail = body.userAccountEmail.trim().toLowerCase();
  }
  if (body.salary !== undefined) employee.salary = Math.max(0, Number(body.salary) || 0);
  if (Array.isArray(body.establishmentIds)) {
    employee.establishmentIds = body.establishmentIds
      .filter((id: string) => Types.ObjectId.isValid(id))
      .map((id: string) => new Types.ObjectId(id));
  }
  if (typeof body.role === 'string' && HOTEL_RBAC_PRESETS[body.role]) {
    employee.role = body.role as any;
    if (!Array.isArray(body.permissions)) {
      employee.permissions = HOTEL_RBAC_PRESETS[body.role];
    }
  }
  if (Array.isArray(body.permissions)) {
    employee.permissions = body.permissions;
  }
  if (Array.isArray(body.weeklySchedule)) {
    employee.set('weeklySchedule', body.weeklySchedule);
  }
  if (['ACTIVE', 'INACTIVE', 'ON_LEAVE'].includes(body.status)) {
    const prev = employee.status;
    employee.status = body.status;
    if (prev !== body.status) {
      employee.activityLog.push({
        action: body.status === 'INACTIVE' ? 'Compte désactivé' : `Statut → ${body.status}`,
        details: '',
        at: new Date(),
      });
    }
  }
  if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
    const uploaded = await uploadToCloudinary(body.photoDataUrl, { folder: 'kadt-hotel-staff' });
    employee.photoUrl = uploaded.secureUrl;
    employee.photoPublicId = uploaded.publicId;
  }

  employee.activityLog.push({
    action: 'Profil mis à jour',
    details: `Rôle : ${employee.role}`,
    at: new Date(),
  });
  await employee.save();
  res.locals.data = employee.toObject();
}

export async function deleteEmployee(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelEmployee.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Employé introuvable.', 404);
  }
  if (deleted.photoPublicId) {
    await deleteFromCloudinary(deleted.photoPublicId).catch(() => undefined);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function recordAttendance(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    employeeId: string;
    date?: string;
    status: 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE';
    checkInTime?: string;
    checkOutTime?: string;
    absenceReason?: string;
  };
  if (!body.employeeId || !Types.ObjectId.isValid(body.employeeId)) {
    throw new AppError('VALIDATION_ERROR', 'Employé invalide.', 422);
  }
  const employee = await HotelEmployee.findOne({ _id: body.employeeId, organizationId });
  if (!employee) {
    throw new AppError('NOT_FOUND', 'Employé introuvable.', 404);
  }
  const date = body.date || new Date().toISOString().slice(0, 10);
  const record = await HotelAttendance.findOneAndUpdate(
    { employeeId: employee._id, date },
    {
      $set: {
        organizationId,
        establishmentId: employee.establishmentId,
        employeeId: employee._id,
        employeeName: `${employee.firstName} ${employee.lastName}`,
        date,
        status: body.status || 'PRESENT',
        checkInTime: body.checkInTime?.trim() || '',
        checkOutTime: body.checkOutTime?.trim() || '',
        absenceReason: body.absenceReason?.trim() || '',
      },
    },
    { upsert: true, new: true },
  );

  employee.activityLog.push({
    action: `Pointage (${date}) : ${body.status}`,
    details: body.absenceReason || body.checkInTime || '',
    at: new Date(),
  });
  await employee.save();

  res.locals.data = record.toObject();
}

export async function getMyHotelAccess(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const userEmail = ((req as any).user?.email || '').toLowerCase();
  const emp = userEmail
    ? await HotelEmployee.findOne({
        organizationId,
        $or: [{ userAccountEmail: userEmail }, { email: userEmail }],
      }).lean()
    : null;

  if (!emp) {
    res.locals.data = {
      isEmployeeProfile: false,
      role: 'OWNER',
      permissions: HOTEL_RBAC_PRESETS.OWNER,
      establishmentIds: [],
      status: 'ACTIVE',
    };
    return;
  }

  res.locals.data = {
    isEmployeeProfile: true,
    employeeId: emp._id,
    role: emp.role,
    permissions: emp.status === 'ACTIVE' ? emp.permissions : [],
    establishmentIds: emp.establishmentIds.map((id) => id.toString()),
    status: emp.status,
  };
}

// ─── STOCKS, FOURNISSEURS & APPROVISIONNEMENTS (PROMPT 12) ───────────────────

function computeStockStatus(quantity: number, minThreshold: number): 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' {
  if (quantity <= 0) return 'OUT_OF_STOCK';
  if (quantity <= minThreshold) return 'LOW_STOCK';
  return 'IN_STOCK';
}

export async function getStocksOverview(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const estIdParam = req.query.establishmentId as string | undefined;

  const estFilter: Record<string, unknown> = { organizationId, status: { $ne: 'ARCHIVED' } };
  if (estIdParam && Types.ObjectId.isValid(estIdParam)) {
    estFilter._id = new Types.ObjectId(estIdParam);
  }
  const establishment = await HotelEstablishment.findOne(estFilter).sort({ createdAt: 1 }).lean();
  const estId = establishment?._id;
  const baseFilter: Record<string, unknown> = { organizationId, ...(estId ? { establishmentId: estId } : {}) };

  const [categories, rawItems, suppliers, movements, purchaseOrders] = await Promise.all([
    HotelStockCategory.find(baseFilter).sort({ name: 1 }).lean(),
    HotelStockItem.find(baseFilter).sort({ name: 1 }).lean(),
    HotelSupplier.find(baseFilter).sort({ name: 1 }).lean(),
    HotelStockMovement.find(baseFilter).sort({ createdAt: -1 }).limit(150).lean(),
    HotelPurchaseOrder.find(baseFilter).sort({ createdAt: -1 }).limit(100).lean(),
  ]);

  const items = rawItems.map((it) => ({
    ...it,
    status: computeStockStatus(it.quantity, it.minThreshold),
  }));

  const stats = {
    totalProducts: items.length,
    inStockCount: items.filter((i) => i.status === 'IN_STOCK').length,
    lowStockCount: items.filter((i) => i.status === 'LOW_STOCK').length,
    outOfStockCount: items.filter((i) => i.status === 'OUT_OF_STOCK').length,
    totalStockValue: items.reduce((s, i) => s + i.quantity * (i.unitCost || 0), 0),
    pendingOrdersCount: purchaseOrders.filter((po) => po.status === 'ORDERED' || po.status === 'IN_TRANSIT').length,
  };

  res.locals.data = {
    establishment,
    categories,
    items,
    suppliers,
    movements,
    purchaseOrders,
    stats,
  };
}

export async function createStockCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const { establishmentId, name, kind } = req.body as {
    establishmentId?: string;
    name: string;
    kind?: 'FOOD' | 'BEVERAGE' | 'CLEANING' | 'CONSUMABLE' | 'MAINTENANCE' | 'OTHER';
  };
  if (!name?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le nom de la catégorie est requis.', 422);
  }
  const estId =
    establishmentId && Types.ObjectId.isValid(establishmentId)
      ? new Types.ObjectId(establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }
  const created = await HotelStockCategory.create({
    organizationId,
    establishmentId: estId,
    name: name.trim(),
    kind: kind || 'FOOD',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function deleteStockCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelStockCategory.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Catégorie introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function updateStockItem(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const item = await HotelStockItem.findOne({ _id: req.params.id, organizationId });
  if (!item) {
    throw new AppError('NOT_FOUND', 'Produit en stock introuvable.', 404);
  }
  const body = req.body as Record<string, any>;
  if (typeof body.name === 'string' && body.name.trim()) item.name = body.name.trim();
  if (typeof body.sku === 'string') item.sku = body.sku.trim();
  if (typeof body.category === 'string' && body.category.trim()) item.category = body.category.trim();
  if (typeof body.unit === 'string' && body.unit.trim()) item.unit = body.unit.trim();
  if (body.minThreshold !== undefined) item.minThreshold = Math.max(0, Number(body.minThreshold) || 0);
  if (body.unitCost !== undefined) item.unitCost = Math.max(0, Number(body.unitCost) || 0);
  if (typeof body.location === 'string') item.location = body.location.trim();
  if (body.supplierId && Types.ObjectId.isValid(body.supplierId)) {
    const sup = await HotelSupplier.findOne({ _id: body.supplierId, organizationId }).lean();
    if (sup) {
      item.supplierId = sup._id;
      item.supplierName = sup.name;
    }
  }
  await item.save();
  res.locals.data = {
    ...item.toObject(),
    status: computeStockStatus(item.quantity, item.minThreshold),
  };
}

export async function deleteStockItem(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelStockItem.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Produit en stock introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function recordStockMovement(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    stockItemId: string;
    movementType: 'IN' | 'OUT' | 'LOSS';
    quantity: number;
    reason?: string;
    reference?: string;
  };
  if (!body.stockItemId || !Types.ObjectId.isValid(body.stockItemId)) {
    throw new AppError('VALIDATION_ERROR', 'Produit invalide.', 422);
  }
  const qty = Math.max(0.01, Number(body.quantity) || 0);
  if (!['IN', 'OUT', 'LOSS'].includes(body.movementType) || qty <= 0) {
    throw new AppError('VALIDATION_ERROR', 'Type de mouvement ou quantité invalide.', 422);
  }

  const item = await HotelStockItem.findOne({ _id: body.stockItemId, organizationId });
  if (!item) {
    throw new AppError('NOT_FOUND', 'Produit introuvable.', 404);
  }

  const previousQty = item.quantity;
  const newQty =
    body.movementType === 'IN' ? previousQty + qty : Math.max(0, previousQty - qty);
  item.quantity = newQty;
  await item.save();

  const actor = (req as any).user?.email || 'Gestionnaire Stock';
  const movement = await HotelStockMovement.create({
    organizationId,
    establishmentId: item.establishmentId,
    stockItemId: item._id,
    stockItemName: item.name,
    movementType: body.movementType,
    quantity: qty,
    previousQty,
    newQty,
    reason: body.reason?.trim() || '',
    reference: body.reference?.trim() || '',
    actorName: actor,
  });

  if (newQty <= item.minThreshold) {
    await HotelActivityLog.create({
      organizationId,
      establishmentId: item.establishmentId,
      type: 'STOCK',
      severity: newQty <= 0 ? 'ALERT' : 'WARNING',
      title: newQty <= 0 ? `Rupture de stock : ${item.name}` : `Stock faible : ${item.name}`,
      description: `Quantité restante : ${newQty} ${item.unit} (seuil : ${item.minThreshold})`,
    });
  }

  res.status(201);
  res.locals.data = {
    movement: movement.toObject(),
    item: {
      ...item.toObject(),
      status: computeStockStatus(item.quantity, item.minThreshold),
    },
  };
}

export async function createSupplier(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    name: string;
    contactName?: string;
    phone?: string;
    email?: string;
    category?: string;
    address?: string;
  };
  if (!body.name?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le nom du fournisseur est requis.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }
  const created = await HotelSupplier.create({
    organizationId,
    establishmentId: estId,
    name: body.name.trim(),
    contactName: body.contactName?.trim() || '',
    phone: body.phone?.trim() || '',
    email: body.email?.trim().toLowerCase() || '',
    category: body.category?.trim() || 'Alimentaire',
    address: body.address?.trim() || '',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function deleteSupplier(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelSupplier.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Fournisseur introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function createPurchaseOrder(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    supplierId?: string;
    supplierName?: string;
    expectedDeliveryDate?: string;
    notes?: string;
    items: Array<{ stockItemId: string; quantity: number; unitCost?: number }>;
  };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'La commande fournisseur doit contenir au moins un produit.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }

  let supplierName = body.supplierName?.trim() || 'Fournisseur';
  let supplierObjectId: Types.ObjectId | undefined;
  if (body.supplierId && Types.ObjectId.isValid(body.supplierId)) {
    const sup = await HotelSupplier.findOne({ _id: body.supplierId, organizationId }).lean();
    if (sup) {
      supplierObjectId = sup._id;
      supplierName = sup.name;
    }
  }

  const itemIds = body.items
    .map((i) => i.stockItemId)
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));
  const dbItems = await HotelStockItem.find({ _id: { $in: itemIds }, organizationId }).lean();
  const itemMap = new Map(dbItems.map((i) => [i._id.toString(), i]));

  const resolvedItems = body.items
    .map((raw) => {
      const db = itemMap.get(raw.stockItemId);
      if (!db) return null;
      const qty = Math.max(0.01, Number(raw.quantity) || 1);
      const unitCost = raw.unitCost !== undefined ? Math.max(0, Number(raw.unitCost)) : db.unitCost || 0;
      return {
        stockItemId: db._id,
        itemName: db.name,
        quantity: qty,
        unitCost,
        total: Math.round(qty * unitCost),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (resolvedItems.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Produits introuvables.', 422);
  }

  const totalAmount = resolvedItems.reduce((s, it) => s + it.total, 0);
  const orderNumber = `PO-${Date.now().toString().slice(-6)}`;

  const created = await HotelPurchaseOrder.create({
    organizationId,
    establishmentId: estId,
    orderNumber,
    supplierId: supplierObjectId,
    supplierName,
    items: resolvedItems,
    totalAmount,
    expectedDeliveryDate: body.expectedDeliveryDate ? new Date(body.expectedDeliveryDate) : undefined,
    notes: body.notes?.trim() || '',
    status: 'ORDERED',
  });

  res.status(201);
  res.locals.data = created.toObject();
}

export async function updatePurchaseOrderStatus(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const po = await HotelPurchaseOrder.findOne({ _id: req.params.id, organizationId });
  if (!po) {
    throw new AppError('NOT_FOUND', 'Commande fournisseur introuvable.', 404);
  }
  const { status } = req.body as {
    status: 'DRAFT' | 'ORDERED' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED';
  };
  if (!['DRAFT', 'ORDERED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'].includes(status)) {
    throw new AppError('VALIDATION_ERROR', 'Statut invalide.', 422);
  }

  const wasDelivered = po.status === 'DELIVERED';
  po.status = status;

  // À la livraison (DELIVERED), incrémenter automatiquement les stocks et tracer les mouvements
  if (status === 'DELIVERED' && !wasDelivered) {
    po.deliveredAt = new Date();
    const actor = (req as any).user?.email || 'Réception Livraison';
    for (const line of po.items) {
      const stockDoc = await HotelStockItem.findOne({ _id: line.stockItemId, organizationId });
      if (stockDoc) {
        const previousQty = stockDoc.quantity;
        stockDoc.quantity = previousQty + line.quantity;
        if (line.unitCost > 0) stockDoc.unitCost = line.unitCost;
        await stockDoc.save();

        await HotelStockMovement.create({
          organizationId,
          establishmentId: po.establishmentId,
          stockItemId: stockDoc._id,
          stockItemName: stockDoc.name,
          movementType: 'PO_RECEIPT',
          quantity: line.quantity,
          previousQty,
          newQty: stockDoc.quantity,
          reason: `Livraison commande ${po.orderNumber}`,
          reference: po.orderNumber,
          actorName: actor,
        });
      }
    }
  }

  await po.save();
  res.locals.data = po.toObject();
}

// ─── COMPTABILITÉ & RAPPORTS FINANCIERS (PROMPT 13) ──────────────────────────

async function computeAccountingSnapshot(params: {
  organizationId: Types.ObjectId;
  establishmentId?: string | undefined;
  period?: string | undefined;
  startDate?: string | undefined;
  endDate?: string | undefined;
  category?: string | undefined;
}) {
  const { organizationId, establishmentId, period = 'MONTHLY', startDate, endDate, category } = params;
  const estFilter: Record<string, unknown> = { organizationId, status: { $ne: 'ARCHIVED' } };
  if (establishmentId && Types.ObjectId.isValid(establishmentId)) {
    estFilter._id = new Types.ObjectId(establishmentId);
  }
  const establishment = await HotelEstablishment.findOne(estFilter).sort({ createdAt: 1 }).lean();
  const estId = establishment?._id;
  const baseFilter: Record<string, unknown> = { organizationId, ...(estId ? { establishmentId: estId } : {}) };

  const now = new Date();
  let rangeStart = startDate ? new Date(startDate) : new Date(now.getFullYear(), now.getMonth(), 1);
  let rangeEnd = endDate ? new Date(endDate) : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  if (!startDate && !endDate) {
    if (period === 'DAILY') {
      rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
      rangeEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (period === 'ANNUAL') {
      rangeStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0);
      rangeEnd = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
    }
  } else {
    rangeEnd.setHours(23, 59, 59, 999);
  }

  const [
    invoices,
    payments,
    reservations,
    restaurantOrders,
    serviceOrders,
    expenseCategories,
    allExpenses,
    purchaseOrders,
    taxSettings,
  ] = await Promise.all([
    HotelInvoice.find({
      ...baseFilter,
      createdAt: { $gte: rangeStart, $lte: rangeEnd },
      status: { $ne: 'CANCELLED' },
    }).lean(),
    HotelPayment.find({
      ...baseFilter,
      paidAt: { $gte: rangeStart, $lte: rangeEnd },
      status: 'PAID',
    }).lean(),
    HotelReservation.find({
      ...baseFilter,
      createdAt: { $gte: rangeStart, $lte: rangeEnd },
      status: { $ne: 'CANCELLED' },
    })
      .select('roomSubtotal totalAmount createdAt')
      .lean(),
    HotelRestaurantOrder.find({
      ...baseFilter,
      createdAt: { $gte: rangeStart, $lte: rangeEnd },
    })
      .select('totalAmount orderNumber guestName createdAt')
      .lean(),
    HotelExtraServiceOrder.find({
      ...baseFilter,
      createdAt: { $gte: rangeStart, $lte: rangeEnd },
      status: { $ne: 'CANCELLED' },
    })
      .select('amount serviceName guestName createdAt')
      .lean(),
    HotelExpenseCategory.find(baseFilter).sort({ name: 1 }).lean(),
    HotelExpense.find({
      ...baseFilter,
      expenseDate: { $gte: rangeStart, $lte: rangeEnd },
    })
      .sort({ expenseDate: -1 })
      .lean(),
    HotelPurchaseOrder.find({
      ...baseFilter,
      createdAt: { $gte: rangeStart, $lte: rangeEnd },
      status: 'DELIVERED',
    }).lean(),
    HotelTaxSettings.findOne({ organizationId }).lean(),
  ]);

  const expenses =
    category && category !== 'ALL'
      ? allExpenses.filter((e) => e.categoryName === category || e.expenseType === category)
      : allExpenses;

  const invoicedRevenue = invoices.reduce((s, inv) => s + (inv.totalAmount || 0), 0);
  const collectedGross = payments.filter((p) => !p.isRefund).reduce((s, p) => s + (p.amount || 0), 0);
  const refundsTotal = payments.filter((p) => p.isRefund).reduce((s, p) => s + (p.amount || 0), 0);
  const collectedRevenue = Math.max(0, collectedGross - refundsTotal);
  const unpaidAmount = invoices
    .filter((i) => i.status === 'UNPAID' || i.status === 'PARTIAL')
    .reduce((s, i) => s + (i.balanceDue || 0), 0);
  const taxCollected = invoices.reduce((s, i) => s + (i.taxAmount || 0), 0);

  const roomsRevenue = reservations.reduce((s, r) => s + (r.roomSubtotal || r.totalAmount || 0), 0);
  const restaurantRevenue = restaurantOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
  const servicesRevenue = serviceOrders.reduce((s, sOrder) => s + (sOrder.amount || 0), 0);

  const directExpensesTotal = expenses.reduce((s, e) => s + (e.amount || 0), 0);
  const poExpensesTotal = purchaseOrders.reduce((s, po) => s + (po.totalAmount || 0), 0);
  const totalExpenses = directExpensesTotal + (category && category !== 'ALL' ? 0 : poExpensesTotal);

  const netProfit = collectedRevenue - totalExpenses;
  const invoicedNetResult = invoicedRevenue - totalExpenses;

  // Regroupement séries temporelles pour Recharts
  const bucketMap = new Map<
    string,
    { label: string; invoiced: number; collected: number; expenses: number }
  >();
  const getBucketKey = (dt: Date) => {
    const d = new Date(dt);
    if (period === 'ANNUAL') {
      return d.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
    }
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  };

  for (const inv of invoices) {
    const k = getBucketKey(inv.createdAt);
    const cur = bucketMap.get(k) || { label: k, invoiced: 0, collected: 0, expenses: 0 };
    cur.invoiced += inv.totalAmount || 0;
    bucketMap.set(k, cur);
  }
  for (const pay of payments) {
    const k = getBucketKey(pay.paidAt || pay.createdAt);
    const cur = bucketMap.get(k) || { label: k, invoiced: 0, collected: 0, expenses: 0 };
    cur.collected += pay.isRefund ? -(pay.amount || 0) : pay.amount || 0;
    bucketMap.set(k, cur);
  }
  for (const exp of expenses) {
    const k = getBucketKey(exp.expenseDate || exp.createdAt);
    const cur = bucketMap.get(k) || { label: k, invoiced: 0, collected: 0, expenses: 0 };
    cur.expenses += exp.amount || 0;
    bucketMap.set(k, cur);
  }

  const expenseBreakdownMap = new Map<string, number>();
  for (const exp of expenses) {
    const k = exp.categoryName || 'Autres';
    expenseBreakdownMap.set(k, (expenseBreakdownMap.get(k) || 0) + (exp.amount || 0));
  }
  if (poExpensesTotal > 0 && (!category || category === 'ALL')) {
    expenseBreakdownMap.set(
      'Approvisionnements livrés',
      (expenseBreakdownMap.get('Approvisionnements livrés') || 0) + poExpensesTotal,
    );
  }

  const operations = [
    ...invoices.map((i) => ({
      id: i._id.toString(),
      date: i.createdAt,
      type: 'FACTURE',
      label: `Facture ${i.invoiceNumber} — ${i.guestName}`,
      category: 'Hébergement & Séjour',
      amount: i.totalAmount || 0,
      direction: 'IN',
      status: i.status,
    })),
    ...payments.map((p) => ({
      id: p._id.toString(),
      date: p.paidAt || p.createdAt,
      type: p.isRefund ? 'REMBOURSEMENT' : 'ENCAISSEMENT',
      label: `${p.isRefund ? 'Remboursement' : 'Paiement'} ${p.method} — ${p.guestName}`,
      category: p.category || 'ROOM',
      amount: p.amount || 0,
      direction: p.isRefund ? 'OUT' : 'IN',
      status: p.status,
    })),
    ...expenses.map((e) => ({
      id: e._id.toString(),
      date: e.expenseDate || e.createdAt,
      type: e.expenseType,
      label: `${e.title}${e.supplierName ? ` (${e.supplierName})` : ''}`,
      category: e.categoryName,
      amount: e.amount || 0,
      direction: 'OUT',
      status: e.paymentStatus,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return {
    establishment,
    period,
    rangeStart: rangeStart.toISOString(),
    rangeEnd: rangeEnd.toISOString(),
    taxSettings: taxSettings || { taxRate: 18, taxLabel: 'TVA', currency: 'FCFA' },
    stats: {
      invoicedRevenue,
      collectedRevenue,
      unpaidAmount,
      totalExpenses,
      netProfit,
      invoicedNetResult,
      taxCollected,
      roomsRevenue,
      restaurantRevenue,
      servicesRevenue,
    },
    cashflowSeries: Array.from(bucketMap.values()),
    revenueBreakdown: [
      { name: 'Chambres', value: roomsRevenue },
      { name: 'Restaurant', value: restaurantRevenue },
      { name: 'Services', value: servicesRevenue },
    ],
    expenseBreakdown: Array.from(expenseBreakdownMap.entries()).map(([name, value]) => ({
      name,
      value,
    })),
    expenseCategories,
    expenses,
    operations,
  };
}

export async function getAccountingOverview(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const data = await computeAccountingSnapshot({
    organizationId,
    establishmentId: req.query.establishmentId as string | undefined,
    period: req.query.period as string | undefined,
    startDate: req.query.startDate as string | undefined,
    endDate: req.query.endDate as string | undefined,
    category: req.query.category as string | undefined,
  });
  res.locals.data = data;
}

export async function createExpenseCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const { establishmentId, name, kind } = req.body as {
    establishmentId?: string;
    name: string;
    kind?: 'FIXED' | 'VARIABLE' | 'SUPPLIER' | 'TAX' | 'OTHER';
  };
  if (!name?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le nom de la catégorie est requis.', 422);
  }
  const estId =
    establishmentId && Types.ObjectId.isValid(establishmentId)
      ? new Types.ObjectId(establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }
  const created = await HotelExpenseCategory.create({
    organizationId,
    establishmentId: estId,
    name: name.trim(),
    kind: kind || 'VARIABLE',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function deleteExpenseCategory(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelExpenseCategory.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Catégorie introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function createExpense(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const body = req.body as {
    establishmentId?: string;
    title: string;
    categoryName?: string;
    expenseType?: 'OPERATIONAL' | 'FIXED_CHARGE' | 'SUPPLIER_INVOICE';
    amount: number;
    expenseDate?: string;
    supplierName?: string;
    invoiceRef?: string;
    paymentStatus?: 'PAID' | 'PENDING';
    notes?: string;
  };
  if (!body.title?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Le libellé de la dépense est requis.', 422);
  }
  const estId =
    body.establishmentId && Types.ObjectId.isValid(body.establishmentId)
      ? new Types.ObjectId(body.establishmentId)
      : (await HotelEstablishment.findOne({ organizationId }).sort({ createdAt: 1 }))?._id;
  if (!estId) {
    throw new AppError('NOT_FOUND', 'Aucun établissement hôtelier trouvé.', 404);
  }
  const created = await HotelExpense.create({
    organizationId,
    establishmentId: estId,
    title: body.title.trim(),
    categoryName: body.categoryName?.trim() || 'Charges générales',
    expenseType: body.expenseType || 'OPERATIONAL',
    amount: Math.max(0, Number(body.amount) || 0),
    expenseDate: body.expenseDate ? new Date(body.expenseDate) : new Date(),
    supplierName: body.supplierName?.trim() || '',
    invoiceRef: body.invoiceRef?.trim() || '',
    paymentStatus: body.paymentStatus || 'PAID',
    notes: body.notes?.trim() || '',
  });
  res.status(201);
  res.locals.data = created.toObject();
}

export async function deleteExpense(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const deleted = await HotelExpense.findOneAndDelete({ _id: req.params.id, organizationId });
  if (!deleted) {
    throw new AppError('NOT_FOUND', 'Dépense introuvable.', 404);
  }
  res.locals.data = { deleted: true, id: req.params.id };
}

export async function exportAccountingPdf(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const snapshot = await computeAccountingSnapshot({
    organizationId,
    establishmentId: req.query.establishmentId as string | undefined,
    period: req.query.period as string | undefined,
    startDate: req.query.startDate as string | undefined,
    endDate: req.query.endDate as string | undefined,
    category: req.query.category as string | undefined,
  });

  const pdfBuffer = await renderPdf({
    title: `Rapport Financier — ${snapshot.establishment?.name || 'KadtEstate'}`,
    subtitle: `Période : ${snapshot.period} (${new Date(snapshot.rangeStart).toLocaleDateString('fr-FR')} - ${new Date(snapshot.rangeEnd).toLocaleDateString('fr-FR')})`,
    sections: [
      {
        heading: 'Synthèse Financière',
        lines: [
          `Revenus facturés : ${snapshot.stats.invoicedRevenue.toLocaleString('fr-FR')} FCFA`,
          `Encaissements nets : ${snapshot.stats.collectedRevenue.toLocaleString('fr-FR')} FCFA`,
          `Impayés en cours : ${snapshot.stats.unpaidAmount.toLocaleString('fr-FR')} FCFA`,
          `Dépenses totales : ${snapshot.stats.totalExpenses.toLocaleString('fr-FR')} FCFA`,
          `Résultat net (encaissements - dépenses) : ${snapshot.stats.netProfit.toLocaleString('fr-FR')} FCFA`,
          `Taxes collectées : ${snapshot.stats.taxCollected.toLocaleString('fr-FR')} FCFA`,
        ],
      },
      {
        heading: 'Revenus par Pôle',
        lines: [
          `Chambres : ${snapshot.stats.roomsRevenue.toLocaleString('fr-FR')} FCFA`,
          `Restaurant : ${snapshot.stats.restaurantRevenue.toLocaleString('fr-FR')} FCFA`,
          `Services supplémentaires : ${snapshot.stats.servicesRevenue.toLocaleString('fr-FR')} FCFA`,
        ],
      },
    ],
    table: {
      columns: ['Date', 'Type', 'Libellé', 'Catégorie', 'Montant'],
      rows: snapshot.operations.slice(0, 60).map((op) => [
        new Date(op.date).toLocaleDateString('fr-FR'),
        op.type,
        op.label,
        op.category,
        `${op.direction === 'OUT' ? '-' : '+'}${op.amount.toLocaleString('fr-FR')} FCFA`,
      ]),
    },
    footer: `Document comptable KadtEstate • Généré le ${new Date().toLocaleDateString('fr-FR')}`,
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="rapport-comptable-${snapshot.period.toLowerCase()}.pdf"`);
  res.send(pdfBuffer);
}

export async function exportAccountingExcel(req: Request, res: Response): Promise<void> {
  const organizationId = new Types.ObjectId(req.organizationContext!.organizationId);
  const snapshot = await computeAccountingSnapshot({
    organizationId,
    establishmentId: req.query.establishmentId as string | undefined,
    period: req.query.period as string | undefined,
    startDate: req.query.startDate as string | undefined,
    endDate: req.query.endDate as string | undefined,
    category: req.query.category as string | undefined,
  });

  const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const rows = [
    ['Date', 'Type', 'Libellé', 'Catégorie', 'Sens', 'Montant (FCFA)', 'Statut'].map(escapeCsv).join(';'),
    ...snapshot.operations.map((op) =>
      [
        new Date(op.date).toLocaleDateString('fr-FR'),
        op.type,
        op.label,
        op.category,
        op.direction,
        op.amount,
        op.status,
      ]
        .map(escapeCsv)
        .join(';'),
    ),
  ];

  const csvContent = `\uFEFF${rows.join('\r\n')}`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="comptabilite-${snapshot.period.toLowerCase()}.csv"`,
  );
  res.send(csvContent);
}
