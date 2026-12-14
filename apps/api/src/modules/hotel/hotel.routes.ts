import { Router } from 'express';
import { objectIdSchema } from '@rentflow/shared';
import { z } from 'zod';
import type { AppConfig } from '../../config/index.js';
import { sendSuccess } from '../../common/http.js';
import { createAuthenticate } from '../../middleware/authenticate.js';
import { requireOrganizationMembership } from '../../middleware/organization.js';
import { requirePermission } from '../../middleware/permissions.js';
import { validateRequest } from '../../middleware/validate-request.js';
import { upload } from '../files/files.service.js';
import {
  HOTEL_ESTABLISHMENT_STATUSES,
  HOTEL_ESTABLISHMENT_TYPES,
} from '../../models/hotel.js';
import * as service from './hotel.service.js';

const idParams = z.object({ id: objectIdSchema });

const photoSchema = z.object({
  url: z.string().min(1),
  publicId: z.string().optional(),
  isPrimary: z.boolean().optional(),
});

const createEstablishmentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  type: z.enum(HOTEL_ESTABLISHMENT_TYPES).default('HOTEL'),
  stars: z.coerce.number().int().min(1).max(5).optional(),
  description: z.string().max(3000).optional(),
  address: z.string().trim().min(2).max(240),
  city: z.string().trim().min(1).max(120),
  country: z.string().trim().min(2).max(120),
  phone: z.string().max(40).optional(),
  email: z.string().email().optional().or(z.literal('')),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  photos: z.array(photoSchema).max(20).optional(),
  amenities: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  status: z.enum(HOTEL_ESTABLISHMENT_STATUSES).optional(),
  totalRooms: z.coerce.number().int().min(0).optional(),
  occupiedRooms: z.coerce.number().int().min(0).optional(),
  estimatedMonthlyRevenue: z.coerce.number().min(0).optional(),
  currency: z.string().trim().min(1).max(12).optional(),
});

const updateEstablishmentSchema = createEstablishmentSchema.partial();

const statusSchema = z.object({
  status: z.enum(HOTEL_ESTABLISHMENT_STATUSES),
});

const roomStatusEnum = z.enum(['AVAILABLE', 'OCCUPIED', 'RESERVED', 'CLEANING', 'MAINTENANCE']);

const createRoomCategorySchema = z.object({
  establishmentId: objectIdSchema,
  name: z.string().trim().min(2).max(100),
  description: z.string().max(500).optional(),
  basePrice: z.coerce.number().min(0).optional(),
  defaultBedsCount: z.coerce.number().int().min(1).optional(),
  defaultMaxCapacity: z.coerce.number().int().min(1).optional(),
  currency: z.string().trim().min(1).max(12).optional(),
});

const createRoomSchema = z.object({
  establishmentId: objectIdSchema,
  roomNumber: z.string().trim().min(1).max(40),
  categoryId: objectIdSchema.optional(),
  categoryName: z.string().trim().min(1).max(100).optional(),
  floor: z.coerce.number().int().min(-5).max(200).optional(),
  bedsCount: z.coerce.number().int().min(1).max(30).optional(),
  maxCapacity: z.coerce.number().int().min(1).max(50).optional(),
  pricePerNight: z.coerce.number().min(0).optional(),
  currency: z.string().trim().min(1).max(12).optional(),
  description: z.string().max(2000).optional(),
  photos: z.array(photoSchema).max(20).optional(),
  status: roomStatusEnum.optional(),
  amenities: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
});

const updateRoomSchema = createRoomSchema.partial();

const createGuestSchema = z.object({
  establishmentId: objectIdSchema,
  firstName: z.string().max(80).optional(),
  lastName: z.string().max(80).optional(),
  fullName: z.string().trim().min(2).max(140),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(40).optional(),
  country: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  idType: z.string().max(60).optional(),
  idNumber: z.string().max(80).optional(),
  nationality: z.string().max(80).optional(),
  photoUrl: z.string().optional(),
  vip: z.boolean().optional(),
  notes: z.string().max(1000).optional(),
});

const updateGuestSchema = createGuestSchema.omit({ establishmentId: true }).partial();

const reservationServiceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  price: z.coerce.number().min(0),
  quantity: z.coerce.number().int().min(1).optional(),
});

const createReservationSchema = z.object({
  establishmentId: objectIdSchema,
  roomId: objectIdSchema,
  guestId: objectIdSchema.optional(),
  guestName: z.string().trim().min(2).max(140),
  guestEmail: z.string().email().optional().or(z.literal('')),
  guestPhone: z.string().max(40).optional(),
  source: z.enum(['DIRECT', 'OTA', 'CORPORATE', 'WALK_IN']).optional(),
  checkInDate: z.string().min(1),
  checkOutDate: z.string().min(1),
  services: z.array(reservationServiceSchema).max(30).optional(),
  discountAmount: z.coerce.number().min(0).optional(),
  discountReason: z.string().max(240).optional(),
  depositAmount: z.coerce.number().min(0).optional(),
  depositMethod: z.enum(['CASH', 'CARD', 'MOBILE_MONEY', 'BANK_TRANSFER']).optional(),
  status: z.enum(['PENDING', 'CONFIRMED', 'CHECKED_IN']).optional(),
  notes: z.string().max(2000).optional(),
  totalAmount: z.coerce.number().min(0).optional(),
});

const updateReservationSchema = createReservationSchema
  .omit({ establishmentId: true })
  .partial()
  .extend({
    status: z.enum(['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED']).optional(),
  });

function respond(
  handler: (
    req: Parameters<typeof service.listEstablishments>[0],
    res: Parameters<typeof service.listEstablishments>[1],
  ) => Promise<void>,
) {
  return (
    req: Parameters<typeof handler>[0],
    res: Parameters<typeof handler>[1],
    next: (error: unknown) => void,
  ) => {
    handler(req, res)
      .then(() => {
        if (!res.headersSent) {
          sendSuccess(res, res.locals.data, {
            statusCode: res.statusCode === 200 ? 200 : res.statusCode,
            meta: res.locals.meta,
          });
        }
      })
      .catch(next);
  };
}

export function createHotelRouter(config: AppConfig) {
  const router = Router({ mergeParams: true });
  router.use(createAuthenticate(config), requireOrganizationMembership);

  router.get(
    '/hotel-dashboard',
    requirePermission('properties.view'),
    respond(service.getHotelDashboard),
  );

  router.get(
    '/establishments',
    requirePermission('properties.view'),
    respond(service.listEstablishments),
  );

  router.post(
    '/establishments',
    requirePermission('properties.create'),
    validateRequest(createEstablishmentSchema),
    respond(service.createEstablishment),
  );

  router.post(
    '/establishments/upload-photos',
    requirePermission('properties.create'),
    upload.array('files', 10),
    respond(service.uploadEstablishmentPhotos),
  );

  router.get(
    '/establishments/:id',
    requirePermission('properties.view'),
    validateRequest(idParams, 'params'),
    respond(service.getEstablishment),
  );

  router.patch(
    '/establishments/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    validateRequest(updateEstablishmentSchema),
    respond(service.updateEstablishment),
  );

  router.patch(
    '/establishments/:id/status',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    validateRequest(statusSchema),
    respond(service.updateEstablishmentStatus),
  );

  router.delete(
    '/establishments/:id',
    requirePermission('properties.delete'),
    validateRequest(idParams, 'params'),
    respond(service.deleteEstablishment),
  );

  // Room Categories
  router.get(
    '/room-categories',
    requirePermission('properties.view'),
    respond(service.listRoomCategories),
  );
  router.post(
    '/room-categories',
    requirePermission('properties.create'),
    validateRequest(createRoomCategorySchema),
    respond(service.createRoomCategory),
  );
  router.delete(
    '/room-categories/:id',
    requirePermission('properties.delete'),
    validateRequest(idParams, 'params'),
    respond(service.deleteRoomCategory),
  );

  // Rooms
  router.get(
    '/rooms',
    requirePermission('properties.view'),
    respond(service.listRooms),
  );
  router.post(
    '/rooms',
    requirePermission('properties.create'),
    validateRequest(createRoomSchema),
    respond(service.createRoom),
  );
  router.get(
    '/rooms/:id',
    requirePermission('properties.view'),
    validateRequest(idParams, 'params'),
    respond(service.getRoomDetail),
  );
  router.patch(
    '/rooms/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    validateRequest(updateRoomSchema),
    respond(service.updateRoom),
  );
  router.delete(
    '/rooms/:id',
    requirePermission('properties.delete'),
    validateRequest(idParams, 'params'),
    respond(service.deleteRoom),
  );

  // Guests (CRM Clients)
  router.get(
    '/guests',
    requirePermission('properties.view'),
    respond(service.listGuests),
  );
  router.post(
    '/guests',
    requirePermission('properties.create'),
    validateRequest(createGuestSchema),
    respond(service.createGuest),
  );
  router.get(
    '/guests/:id',
    requirePermission('properties.view'),
    validateRequest(idParams, 'params'),
    respond(service.getGuestDetail),
  );
  router.patch(
    '/guests/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    validateRequest(updateGuestSchema),
    respond(service.updateGuest),
  );
  router.post(
    '/guests/:id/notes',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.addGuestInternalNote),
  );
  router.delete(
    '/guests/:id',
    requirePermission('properties.delete'),
    validateRequest(idParams, 'params'),
    respond(service.deleteOrAnonymizeGuest),
  );

  // Reception (Arrivées / Départs / Housekeeping sync)
  router.get(
    '/reception',
    requirePermission('properties.view'),
    respond(service.getReceptionBoard),
  );

  // Billing, Invoices, PDF, Taxes, Refunds & Provider Verification
  router.get(
    '/billing',
    requirePermission('properties.view'),
    respond(service.getBillingOverview),
  );
  router.put(
    '/tax-settings',
    requirePermission('properties.update'),
    respond(service.upsertTaxSettings),
  );
  router.post(
    '/invoices',
    requirePermission('properties.create'),
    respond(service.createInvoice),
  );
  router.post(
    '/invoices/:id/extra-charges',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.addInvoiceExtraCharge),
  );
  router.post(
    '/invoices/:id/payments',
    requirePermission('properties.create'),
    validateRequest(idParams, 'params'),
    respond(service.recordInvoicePayment),
  );
  router.post(
    '/hotel-payments/verify',
    requirePermission('properties.update'),
    respond(service.verifyHotelPayment),
  );
  router.post(
    '/invoices/:id/refund',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.refundInvoice),
  );
  router.get(
    '/invoices/:id/pdf',
    requirePermission('properties.view'),
    validateRequest(idParams, 'params'),
    respond(service.downloadInvoicePdf),
  );
  router.post(
    '/invoices/:id/send-email',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.sendInvoiceEmail),
  );

  // Reservations (with strict anti-overlap check & room status sync)
  router.get(
    '/reservations',
    requirePermission('properties.view'),
    respond(service.listReservations),
  );
  router.post(
    '/reservations',
    requirePermission('properties.create'),
    validateRequest(createReservationSchema),
    respond(service.createRoomReservation),
  );
  router.patch(
    '/reservations/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    validateRequest(updateReservationSchema),
    respond(service.updateReservation),
  );
  router.post(
    '/reservations/:id/cancel',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.cancelReservation),
  );
  router.post(
    '/reservations/:id/check-in',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.checkInReservation),
  );
  router.post(
    '/reservations/:id/check-out',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.checkOutReservation),
  );
  router.post(
    '/reservations/:id/send-confirmation',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.sendReservationConfirmationEmail),
  );

  // ── Restaurant & POS Routes (PROMPT 8) ─────────────────────────
  router.get(
    '/restaurant/overview',
    requirePermission('properties.view'),
    respond(service.getRestaurantOverview),
  );
  router.post(
    '/restaurant/categories',
    requirePermission('properties.update'),
    respond(service.createMenuCategory),
  );
  router.delete(
    '/restaurant/categories/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteMenuCategory),
  );
  router.post(
    '/restaurant/menu-items',
    requirePermission('properties.update'),
    respond(service.createMenuItem),
  );
  router.patch(
    '/restaurant/menu-items/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateMenuItem),
  );
  router.delete(
    '/restaurant/menu-items/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteMenuItem),
  );
  router.post(
    '/restaurant/tables',
    requirePermission('properties.update'),
    respond(service.createRestaurantTable),
  );
  router.patch(
    '/restaurant/tables/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateRestaurantTable),
  );
  router.delete(
    '/restaurant/tables/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteRestaurantTable),
  );
  router.post(
    '/restaurant/stock-items',
    requirePermission('properties.update'),
    respond(service.createStockItem),
  );
  router.post(
    '/restaurant/orders',
    requirePermission('properties.create'),
    respond(service.createRestaurantOrder),
  );
  router.patch(
    '/restaurant/orders/:id/status',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateRestaurantOrderStatus),
  );

  // ── Services Hôteliers Routes (PROMPT 9) ──────────────────────
  router.get(
    '/services/overview',
    requirePermission('properties.view'),
    respond(service.getServicesOverview),
  );
  router.post(
    '/services/catalog',
    requirePermission('properties.update'),
    respond(service.createHotelService),
  );
  router.patch(
    '/services/catalog/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateHotelService),
  );
  router.delete(
    '/services/catalog/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteHotelService),
  );
  router.post(
    '/services/bookings',
    requirePermission('properties.create'),
    respond(service.createServiceBooking),
  );
  router.patch(
    '/services/bookings/:id/status',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateServiceBookingStatus),
  );

  // ── Housekeeping Routes (PROMPT 10) ───────────────────────────
  router.get(
    '/housekeeping/overview',
    requirePermission('properties.view'),
    respond(service.getHousekeepingOverview),
  );
  router.post(
    '/housekeeping/tasks',
    requirePermission('properties.create'),
    respond(service.createHousekeepingTask),
  );
  router.patch(
    '/housekeeping/tasks/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateHousekeepingTask),
  );
  router.post(
    '/housekeeping/tasks/:id/incidents',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.reportHousekeepingIncident),
  );
  router.delete(
    '/housekeeping/tasks/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteHousekeepingTask),
  );

  // ── RH, Personnel & RBAC Routes (PROMPT 11) ──────────────────
  router.get(
    '/hr/overview',
    requirePermission('properties.view'),
    respond(service.getHrOverview),
  );
  router.get(
    '/hr/my-access',
    requirePermission('properties.view'),
    respond(service.getMyHotelAccess),
  );
  router.post(
    '/hr/employees',
    requirePermission('properties.create'),
    respond(service.createEmployee),
  );
  router.patch(
    '/hr/employees/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateEmployee),
  );
  router.delete(
    '/hr/employees/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteEmployee),
  );
  router.post(
    '/hr/attendance',
    requirePermission('properties.update'),
    respond(service.recordAttendance),
  );

  // ── Stocks, Fournisseurs & Approvisionnements (PROMPT 12) ─────
  router.get(
    '/stocks/overview',
    requirePermission('properties.view'),
    respond(service.getStocksOverview),
  );
  router.post(
    '/stocks/categories',
    requirePermission('properties.update'),
    respond(service.createStockCategory),
  );
  router.delete(
    '/stocks/categories/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteStockCategory),
  );
  router.patch(
    '/stocks/items/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updateStockItem),
  );
  router.delete(
    '/stocks/items/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteStockItem),
  );
  router.post(
    '/stocks/movements',
    requirePermission('properties.update'),
    respond(service.recordStockMovement),
  );
  router.post(
    '/stocks/suppliers',
    requirePermission('properties.update'),
    respond(service.createSupplier),
  );
  router.delete(
    '/stocks/suppliers/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteSupplier),
  );
  router.post(
    '/stocks/purchase-orders',
    requirePermission('properties.create'),
    respond(service.createPurchaseOrder),
  );
  router.patch(
    '/stocks/purchase-orders/:id/status',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.updatePurchaseOrderStatus),
  );

  // ── Comptabilité & Rapports Financiers (PROMPT 13) ────────────
  router.get(
    '/accounting/overview',
    requirePermission('properties.view'),
    respond(service.getAccountingOverview),
  );
  router.post(
    '/accounting/expense-categories',
    requirePermission('properties.update'),
    respond(service.createExpenseCategory),
  );
  router.delete(
    '/accounting/expense-categories/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteExpenseCategory),
  );
  router.post(
    '/accounting/expenses',
    requirePermission('properties.create'),
    respond(service.createExpense),
  );
  router.delete(
    '/accounting/expenses/:id',
    requirePermission('properties.update'),
    validateRequest(idParams, 'params'),
    respond(service.deleteExpense),
  );
  router.get(
    '/accounting/export/pdf',
    requirePermission('properties.view'),
    service.exportAccountingPdf,
  );
  router.get(
    '/accounting/export/excel',
    requirePermission('properties.view'),
    service.exportAccountingExcel,
  );

  return router;
}
