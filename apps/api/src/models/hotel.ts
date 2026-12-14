import mongoose, { Schema, model, type InferSchemaType, type Model, type Types } from 'mongoose';

const models = mongoose.models;

export const HOTEL_ESTABLISHMENT_TYPES = [
  'HOTEL',
  'MOTEL',
  'HOSTEL',
  'RESIDENCE',
  'FURNISHED_APARTMENT',
] as const;

export type HotelEstablishmentType = (typeof HOTEL_ESTABLISHMENT_TYPES)[number];

export const HOTEL_ESTABLISHMENT_STATUSES = [
  'ACTIVE',
  'MAINTENANCE',
  'INACTIVE',
  'ARCHIVED',
] as const;

export type HotelEstablishmentStatus = (typeof HOTEL_ESTABLISHMENT_STATUSES)[number];

const photoSubSchema = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: false },
);

const hotelEstablishmentSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    type: {
      type: String,
      enum: HOTEL_ESTABLISHMENT_TYPES,
      default: 'HOTEL',
      required: true,
    },
    stars: { type: Number, min: 1, max: 5, default: 3 },
    description: { type: String, trim: true, maxlength: 3000, default: '' },
    address: { type: String, required: true, trim: true, maxlength: 240 },
    city: { type: String, required: true, trim: true, maxlength: 120 },
    country: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 40, default: '' },
    email: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
    latitude: { type: Number },
    longitude: { type: Number },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number],
        default: undefined,
      },
    },
    photos: { type: [photoSubSchema], default: [] },
    amenities: { type: [String], default: [] },
    status: {
      type: String,
      enum: HOTEL_ESTABLISHMENT_STATUSES,
      default: 'ACTIVE',
      index: true,
    },
    totalRooms: { type: Number, min: 0, default: 0 },
    occupiedRooms: { type: Number, min: 0, default: 0 },
    estimatedMonthlyRevenue: { type: Number, min: 0, default: 0 },
    currency: { type: String, trim: true, maxlength: 12, default: 'FCFA' },
  },
  { timestamps: true },
);

hotelEstablishmentSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
hotelEstablishmentSchema.index({ organizationId: 1, ownerId: 1 });
hotelEstablishmentSchema.index({ location: '2dsphere' });

export type HotelEstablishmentDocument = InferSchemaType<typeof hotelEstablishmentSchema> & {
  _id: Types.ObjectId;
};

export const HotelEstablishment =
  (models.HotelEstablishment as Model<HotelEstablishmentDocument>) ??
  model<HotelEstablishmentDocument>('HotelEstablishment', hotelEstablishmentSchema);

// ============================================================================
// Connected Hotel Operational Models (Rooms, Reservations, Payments, Restaurant, Services, Activity)
// ============================================================================

const hotelRoomCategorySchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    basePrice: { type: Number, min: 0, default: 0 },
    defaultBedsCount: { type: Number, min: 1, default: 1 },
    defaultMaxCapacity: { type: Number, min: 1, default: 2 },
    currency: { type: String, default: 'FCFA' },
  },
  { timestamps: true },
);

export type HotelRoomCategoryDocument = InferSchemaType<typeof hotelRoomCategorySchema> & {
  _id: Types.ObjectId;
};
export const HotelRoomCategory =
  (models.HotelRoomCategory as Model<HotelRoomCategoryDocument>) ??
  model<HotelRoomCategoryDocument>('HotelRoomCategory', hotelRoomCategorySchema);

const hotelRoomSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    roomNumber: { type: String, required: true, trim: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'HotelRoomCategory' },
    categoryName: { type: String, default: 'Standard', trim: true },
    floor: { type: Number, default: 1 },
    bedsCount: { type: Number, min: 1, default: 1 },
    maxCapacity: { type: Number, min: 1, default: 2 },
    pricePerNight: { type: Number, min: 0, default: 0 },
    currency: { type: String, default: 'FCFA' },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    photos: { type: [photoSubSchema], default: [] },
    status: {
      type: String,
      enum: ['AVAILABLE', 'OCCUPIED', 'RESERVED', 'CLEANING', 'MAINTENANCE'],
      default: 'AVAILABLE',
      index: true,
    },
    amenities: { type: [String], default: [] },
  },
  { timestamps: true },
);

hotelRoomSchema.index({ establishmentId: 1, roomNumber: 1 }, { unique: true });

export type HotelRoomDocument = InferSchemaType<typeof hotelRoomSchema> & { _id: Types.ObjectId };
export const HotelRoom =
  (models.HotelRoom as Model<HotelRoomDocument>) ??
  model<HotelRoomDocument>('HotelRoom', hotelRoomSchema);

const guestNoteSubSchema = new Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    authorName: { type: String, default: 'Staff' },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: true },
);

const hotelGuestSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    firstName: { type: String, trim: true, maxlength: 80, default: '' },
    lastName: { type: String, trim: true, maxlength: 80, default: '' },
    fullName: { type: String, required: true, trim: true, maxlength: 140 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
    phone: { type: String, trim: true, maxlength: 40, default: '' },
    country: { type: String, trim: true, maxlength: 80, default: '' },
    city: { type: String, trim: true, maxlength: 80, default: '' },
    idType: { type: String, trim: true, maxlength: 60, default: '' },
    idNumber: { type: String, trim: true, maxlength: 80, default: '' },
    nationality: { type: String, trim: true, maxlength: 80, default: '' },
    photoUrl: { type: String, default: '' },
    photoPublicId: { type: String, default: '' },
    vip: { type: Boolean, default: false },
    isAnonymized: { type: Boolean, default: false },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    internalNotes: { type: [guestNoteSubSchema], default: [] },
  },
  { timestamps: true },
);

export type HotelGuestDocument = InferSchemaType<typeof hotelGuestSchema> & { _id: Types.ObjectId };
export const HotelGuest =
  (models.HotelGuest as Model<HotelGuestDocument>) ??
  model<HotelGuestDocument>('HotelGuest', hotelGuestSchema);

const reservationServiceSubSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    price: { type: Number, min: 0, required: true },
    quantity: { type: Number, min: 1, default: 1 },
  },
  { _id: false },
);

const reservationHistorySubSchema = new Schema(
  {
    action: { type: String, required: true },
    details: { type: String, default: '' },
    actorName: { type: String, default: 'Système' },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

const hotelReservationSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    reference: { type: String, trim: true, index: true },
    roomId: { type: Schema.Types.ObjectId, ref: 'HotelRoom' },
    roomNumber: { type: String, trim: true },
    guestId: { type: Schema.Types.ObjectId, ref: 'HotelGuest' },
    guestName: { type: String, required: true, trim: true },
    guestEmail: { type: String, trim: true, lowercase: true },
    guestPhone: { type: String, trim: true },
    source: {
      type: String,
      enum: ['DIRECT', 'OTA', 'CORPORATE', 'WALK_IN'],
      default: 'DIRECT',
    },
    checkInDate: { type: Date, required: true, index: true },
    checkOutDate: { type: Date, required: true, index: true },
    nights: { type: Number, min: 1, default: 1 },
    roomSubtotal: { type: Number, min: 0, default: 0 },
    services: { type: [reservationServiceSubSchema], default: [] },
    servicesTotal: { type: Number, min: 0, default: 0 },
    discountAmount: { type: Number, min: 0, default: 0 },
    discountReason: { type: String, trim: true, default: '' },
    totalAmount: { type: Number, min: 0, default: 0 },
    depositAmount: { type: Number, min: 0, default: 0 },
    paidAmount: { type: Number, min: 0, default: 0 },
    balanceDue: { type: Number, min: 0, default: 0 },
    currency: { type: String, default: 'FCFA' },
    notes: { type: String, trim: true, maxlength: 2000, default: '' },
    identityVerified: { type: Boolean, default: false },
    actualCheckInAt: { type: Date },
    actualCheckOutAt: { type: Date },
    checkInObservations: { type: String, trim: true, maxlength: 1000, default: '' },
    extraCharges: {
      type: [
        new Schema(
          {
            label: { type: String, required: true, trim: true },
            amount: { type: Number, min: 0, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    extraChargesTotal: { type: Number, min: 0, default: 0 },
    invoiceNumber: { type: String, trim: true, default: '' },
    confirmationEmailSentAt: { type: Date },
    history: { type: [reservationHistorySubSchema], default: [] },
    status: {
      type: String,
      enum: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED'],
      default: 'CONFIRMED',
      index: true,
    },
  },
  { timestamps: true },
);

export type HotelReservationDocument = InferSchemaType<typeof hotelReservationSchema> & {
  _id: Types.ObjectId;
};
export const HotelReservation =
  (models.HotelReservation as Model<HotelReservationDocument>) ??
  model<HotelReservationDocument>('HotelReservation', hotelReservationSchema);

const hotelHousekeepingTaskSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    roomId: { type: Schema.Types.ObjectId, ref: 'HotelRoom', required: true, index: true },
    roomNumber: { type: String, trim: true, required: true },
    floor: { type: String, trim: true, default: '' },
    reservationId: { type: Schema.Types.ObjectId, ref: 'HotelReservation' },
    taskType: {
      type: String,
      enum: ['CHECKOUT_CLEANING', 'DAILY_CLEANING', 'DEEP_CLEANING', 'MAINTENANCE'],
      default: 'CHECKOUT_CLEANING',
    },
    priority: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'],
      default: 'HIGH',
    },
    status: {
      type: String,
      enum: ['PENDING', 'IN_PROGRESS', 'INSPECTION', 'DONE'],
      default: 'PENDING',
      index: true,
    },
    assignedTo: { type: String, trim: true, default: '' },
    dueDate: { type: Date },
    checklistProgress: { type: Number, min: 0, max: 100, default: 0 },
    notes: { type: String, trim: true, default: '' },
    observations: { type: String, trim: true, default: '' },
    damagedEquipment: {
      type: [
        new Schema(
          {
            item: { type: String, required: true, trim: true },
            description: { type: String, trim: true, default: '' },
            reportedAt: { type: Date, default: () => new Date() },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    lostAndFound: {
      type: [
        new Schema(
          {
            item: { type: String, required: true, trim: true },
            location: { type: String, trim: true, default: '' },
            foundAt: { type: Date, default: () => new Date() },
            claimed: { type: Boolean, default: false },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    maintenanceRequested: { type: Boolean, default: false },
    maintenanceDetails: { type: String, trim: true, default: '' },
    maintenanceResolved: { type: Boolean, default: false },
    managerNotified: { type: Boolean, default: false },
    managerNotifiedAt: { type: Date },
    inspectedBy: { type: String, trim: true, default: '' },
    inspectedAt: { type: Date },
    completedAt: { type: Date },
    history: {
      type: [
        new Schema(
          {
            action: { type: String, required: true, trim: true },
            actor: { type: String, trim: true, default: 'Système' },
            note: { type: String, trim: true, default: '' },
            at: { type: Date, default: () => new Date() },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

export type HotelHousekeepingTaskDocument = InferSchemaType<typeof hotelHousekeepingTaskSchema> & {
  _id: Types.ObjectId;
};
export const HotelHousekeepingTask =
  (models.HotelHousekeepingTask as Model<HotelHousekeepingTaskDocument>) ??
  model<HotelHousekeepingTaskDocument>('HotelHousekeepingTask', hotelHousekeepingTaskSchema);

const hotelInvoiceItemSubSchema = new Schema(
  {
    label: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ['ROOM', 'RESTAURANT', 'SERVICE', 'EXTRA'],
      default: 'ROOM',
    },
    quantity: { type: Number, min: 1, default: 1 },
    unitPrice: { type: Number, min: 0, required: true },
    total: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const hotelInvoiceSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    reservationId: { type: Schema.Types.ObjectId, ref: 'HotelReservation', index: true },
    guestId: { type: Schema.Types.ObjectId, ref: 'HotelGuest' },
    guestName: { type: String, required: true, trim: true },
    guestEmail: { type: String, trim: true, lowercase: true, default: '' },
    invoiceNumber: { type: String, required: true, trim: true, index: true },
    items: { type: [hotelInvoiceItemSubSchema], default: [] },
    subtotal: { type: Number, min: 0, default: 0 },
    taxRate: { type: Number, min: 0, max: 100, default: 0 },
    taxLabel: { type: String, trim: true, default: 'TVA' },
    taxAmount: { type: Number, min: 0, default: 0 },
    extraChargesTotal: { type: Number, min: 0, default: 0 },
    totalAmount: { type: Number, min: 0, default: 0 },
    paidAmount: { type: Number, min: 0, default: 0 },
    balanceDue: { type: Number, min: 0, default: 0 },
    refundedAmount: { type: Number, min: 0, default: 0 },
    currency: { type: String, default: 'FCFA' },
    status: {
      type: String,
      enum: ['UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'],
      default: 'UNPAID',
      index: true,
    },
    emailSentAt: { type: Date },
  },
  { timestamps: true },
);

export type HotelInvoiceDocument = InferSchemaType<typeof hotelInvoiceSchema> & {
  _id: Types.ObjectId;
};
export const HotelInvoice =
  (models.HotelInvoice as Model<HotelInvoiceDocument>) ??
  model<HotelInvoiceDocument>('HotelInvoice', hotelInvoiceSchema);

const hotelTaxSettingsSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    taxLabel: { type: String, default: 'TVA / Taxe de séjour', trim: true },
    taxRate: { type: Number, min: 0, max: 100, default: 18 },
    defaultCurrency: { type: String, default: 'FCFA', trim: true },
  },
  { timestamps: true },
);

export type HotelTaxSettingsDocument = InferSchemaType<typeof hotelTaxSettingsSchema> & {
  _id: Types.ObjectId;
};
export const HotelTaxSettings =
  (models.HotelTaxSettings as Model<HotelTaxSettingsDocument>) ??
  model<HotelTaxSettingsDocument>('HotelTaxSettings', hotelTaxSettingsSchema);

const hotelPaymentSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    reservationId: { type: Schema.Types.ObjectId, ref: 'HotelReservation' },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'HotelInvoice', index: true },
    guestName: { type: String, trim: true, default: 'Client' },
    amount: { type: Number, min: 0, required: true },
    currency: { type: String, default: 'FCFA' },
    method: {
      type: String,
      enum: [
        'CASH',
        'CARD',
        'MOBILE_MONEY',
        'BANK_TRANSFER',
        'MTN_MOMO',
        'ORANGE_MONEY',
        'CINETPAY',
        'FLUTTERWAVE',
      ],
      default: 'MOBILE_MONEY',
    },
    provider: { type: String, trim: true, default: 'MANUAL' },
    providerReference: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: 'CI' },
    verifiedAt: { type: Date },
    category: {
      type: String,
      enum: ['ROOM', 'RESTAURANT', 'SERVICE', 'EXTRA'],
      default: 'ROOM',
    },
    isRefund: { type: Boolean, default: false },
    refundReason: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['PAID', 'PENDING', 'PENDING_VERIFICATION', 'FAILED', 'REFUNDED'],
      default: 'PAID',
      index: true,
    },
    paidAt: { type: Date, default: () => new Date(), index: true },
  },
  { timestamps: true },
);

export type HotelPaymentDocument = InferSchemaType<typeof hotelPaymentSchema> & {
  _id: Types.ObjectId;
};
export const HotelPayment =
  (models.HotelPayment as Model<HotelPaymentDocument>) ??
  model<HotelPaymentDocument>('HotelPayment', hotelPaymentSchema);

const hotelStockItemSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true, default: '' },
    category: { type: String, default: 'FOOD', trim: true },
    unit: { type: String, default: 'unité', trim: true },
    quantity: { type: Number, min: 0, default: 0 },
    minThreshold: { type: Number, min: 0, default: 5 },
    unitCost: { type: Number, min: 0, default: 0 },
    currency: { type: String, default: 'FCFA' },
    supplierId: { type: Schema.Types.ObjectId, ref: 'HotelSupplier' },
    supplierName: { type: String, trim: true, default: '' },
    location: { type: String, trim: true, default: 'Magasin principal' },
  },
  { timestamps: true },
);

export type HotelStockItemDocument = InferSchemaType<typeof hotelStockItemSchema> & {
  _id: Types.ObjectId;
};
export const HotelStockItem =
  (models.HotelStockItem as Model<HotelStockItemDocument>) ??
  model<HotelStockItemDocument>('HotelStockItem', hotelStockItemSchema);

const hotelStockCategorySchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    name: { type: String, required: true, trim: true },
    kind: {
      type: String,
      enum: ['FOOD', 'BEVERAGE', 'CLEANING', 'CONSUMABLE', 'MAINTENANCE', 'OTHER'],
      default: 'FOOD',
    },
  },
  { timestamps: true },
);

export type HotelStockCategoryDocument = InferSchemaType<typeof hotelStockCategorySchema> & {
  _id: Types.ObjectId;
};
export const HotelStockCategory =
  (models.HotelStockCategory as Model<HotelStockCategoryDocument>) ??
  model<HotelStockCategoryDocument>('HotelStockCategory', hotelStockCategorySchema);

const hotelSupplierSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    name: { type: String, required: true, trim: true },
    contactName: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    category: { type: String, trim: true, default: 'Alimentaire' },
    address: { type: String, trim: true, default: '' },
  },
  { timestamps: true },
);

export type HotelSupplierDocument = InferSchemaType<typeof hotelSupplierSchema> & {
  _id: Types.ObjectId;
};
export const HotelSupplier =
  (models.HotelSupplier as Model<HotelSupplierDocument>) ??
  model<HotelSupplierDocument>('HotelSupplier', hotelSupplierSchema);

const hotelStockMovementSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    stockItemId: { type: Schema.Types.ObjectId, ref: 'HotelStockItem', required: true, index: true },
    stockItemName: { type: String, required: true, trim: true },
    movementType: {
      type: String,
      enum: ['IN', 'OUT', 'LOSS', 'RESTAURANT_AUTO', 'PO_RECEIPT'],
      required: true,
    },
    quantity: { type: Number, min: 0.01, required: true },
    previousQty: { type: Number, min: 0, default: 0 },
    newQty: { type: Number, min: 0, default: 0 },
    reason: { type: String, trim: true, default: '' },
    reference: { type: String, trim: true, default: '' },
    actorName: { type: String, trim: true, default: 'Système' },
  },
  { timestamps: true },
);

export type HotelStockMovementDocument = InferSchemaType<typeof hotelStockMovementSchema> & {
  _id: Types.ObjectId;
};
export const HotelStockMovement =
  (models.HotelStockMovement as Model<HotelStockMovementDocument>) ??
  model<HotelStockMovementDocument>('HotelStockMovement', hotelStockMovementSchema);

const purchaseOrderItemSubSchema = new Schema(
  {
    stockItemId: { type: Schema.Types.ObjectId, ref: 'HotelStockItem', required: true },
    itemName: { type: String, required: true, trim: true },
    quantity: { type: Number, min: 0.01, required: true },
    unitCost: { type: Number, min: 0, default: 0 },
    total: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const hotelPurchaseOrderSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    orderNumber: { type: String, required: true, trim: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'HotelSupplier' },
    supplierName: { type: String, trim: true, default: 'Fournisseur' },
    items: { type: [purchaseOrderItemSubSchema], default: [] },
    totalAmount: { type: Number, min: 0, default: 0 },
    expectedDeliveryDate: { type: Date },
    deliveredAt: { type: Date },
    notes: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['DRAFT', 'ORDERED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
      default: 'ORDERED',
      index: true,
    },
  },
  { timestamps: true },
);

export type HotelPurchaseOrderDocument = InferSchemaType<typeof hotelPurchaseOrderSchema> & {
  _id: Types.ObjectId;
};
export const HotelPurchaseOrder =
  (models.HotelPurchaseOrder as Model<HotelPurchaseOrderDocument>) ??
  model<HotelPurchaseOrderDocument>('HotelPurchaseOrder', hotelPurchaseOrderSchema);

const hotelMenuCategorySchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    kind: { type: String, enum: ['FOOD', 'DRINK'], default: 'FOOD' },
  },
  { timestamps: true },
);

export type HotelMenuCategoryDocument = InferSchemaType<typeof hotelMenuCategorySchema> & {
  _id: Types.ObjectId;
};
export const HotelMenuCategory =
  (models.HotelMenuCategory as Model<HotelMenuCategoryDocument>) ??
  model<HotelMenuCategoryDocument>('HotelMenuCategory', hotelMenuCategorySchema);

const menuIngredientSubSchema = new Schema(
  {
    stockItemId: { type: Schema.Types.ObjectId, ref: 'HotelStockItem', required: true },
    stockItemName: { type: String, default: '' },
    quantityUsed: { type: Number, min: 0.01, default: 1 },
  },
  { _id: false },
);

const hotelMenuItemSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'HotelMenuCategory' },
    categoryName: { type: String, default: 'Plats', trim: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    kind: { type: String, enum: ['DISH', 'DRINK'], default: 'DISH' },
    price: { type: Number, min: 0, required: true },
    currency: { type: String, default: 'FCFA' },
    photoUrl: { type: String, default: '' },
    photoPublicId: { type: String, default: '' },
    available: { type: Boolean, default: true },
    ingredients: { type: [menuIngredientSubSchema], default: [] },
  },
  { timestamps: true },
);

export type HotelMenuItemDocument = InferSchemaType<typeof hotelMenuItemSchema> & {
  _id: Types.ObjectId;
};
export const HotelMenuItem =
  (models.HotelMenuItem as Model<HotelMenuItemDocument>) ??
  model<HotelMenuItemDocument>('HotelMenuItem', hotelMenuItemSchema);

const hotelRestaurantTableSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    tableNumber: { type: String, required: true, trim: true },
    capacity: { type: Number, min: 1, default: 4 },
    zone: { type: String, default: 'Salle principale', trim: true },
    status: {
      type: String,
      enum: ['FREE', 'OCCUPIED', 'RESERVED'],
      default: 'FREE',
    },
  },
  { timestamps: true },
);

export type HotelRestaurantTableDocument = InferSchemaType<typeof hotelRestaurantTableSchema> & {
  _id: Types.ObjectId;
};
export const HotelRestaurantTable =
  (models.HotelRestaurantTable as Model<HotelRestaurantTableDocument>) ??
  model<HotelRestaurantTableDocument>('HotelRestaurantTable', hotelRestaurantTableSchema);

const restaurantOrderItemSubSchema = new Schema(
  {
    menuItemId: { type: Schema.Types.ObjectId, ref: 'HotelMenuItem' },
    name: { type: String, required: true, trim: true },
    quantity: { type: Number, min: 1, default: 1 },
    unitPrice: { type: Number, min: 0, required: true },
    total: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const hotelRestaurantOrderSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    orderNumber: { type: String, trim: true, index: true },
    orderType: {
      type: String,
      enum: ['DINE_IN', 'ROOM_SERVICE', 'TAKEAWAY'],
      default: 'DINE_IN',
    },
    reservationId: { type: Schema.Types.ObjectId, ref: 'HotelReservation' },
    roomNumber: { type: String, trim: true },
    tableId: { type: Schema.Types.ObjectId, ref: 'HotelRestaurantTable' },
    tableNumber: { type: String, trim: true },
    externalCustomerName: { type: String, trim: true, default: '' },
    externalCustomerPhone: { type: String, trim: true, default: '' },
    items: { type: [restaurantOrderItemSubSchema], default: [] },
    label: { type: String, trim: true, default: 'Commande Restaurant' },
    totalAmount: { type: Number, min: 0, default: 0 },
    currency: { type: String, default: 'FCFA' },
    chargedToRoomInvoice: { type: Boolean, default: false },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'HotelInvoice' },
    notes: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['PENDING', 'PREPARING', 'SERVED', 'PAID'],
      default: 'PENDING',
      index: true,
    },
    orderedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true },
);

export type HotelRestaurantOrderDocument = InferSchemaType<typeof hotelRestaurantOrderSchema> & {
  _id: Types.ObjectId;
};
export const HotelRestaurantOrder =
  (models.HotelRestaurantOrder as Model<HotelRestaurantOrderDocument>) ??
  model<HotelRestaurantOrderDocument>('HotelRestaurantOrder', hotelRestaurantOrderSchema);

const hotelServiceItemSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    category: {
      type: String,
      enum: [
        'SPA',
        'LAUNDRY',
        'POOL',
        'TRANSPORT',
        'AIRPORT_SHUTTLE',
        'GYM',
        'ROOM_SERVICE',
        'BREAKFAST',
        'CONFERENCE',
        'OTHER',
      ],
      default: 'OTHER',
      index: true,
    },
    price: { type: Number, min: 0, required: true, default: 0 },
    currency: { type: String, default: 'FCFA' },
    durationMinutes: { type: Number, min: 5, default: 60 },
    schedule: { type: String, trim: true, default: '08:00 - 20:00' },
    available: { type: Boolean, default: true },
    photoUrl: { type: String, default: '' },
    photoPublicId: { type: String, default: '' },
  },
  { timestamps: true },
);

export type HotelServiceItemDocument = InferSchemaType<typeof hotelServiceItemSchema> & {
  _id: Types.ObjectId;
};
export const HotelServiceItem =
  (models.HotelServiceItem as Model<HotelServiceItemDocument>) ??
  model<HotelServiceItemDocument>('HotelServiceItem', hotelServiceItemSchema);

const hotelExtraServiceOrderSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    serviceId: { type: Schema.Types.ObjectId, ref: 'HotelServiceItem' },
    reservationId: { type: Schema.Types.ObjectId, ref: 'HotelReservation' },
    guestId: { type: Schema.Types.ObjectId, ref: 'HotelGuest' },
    guestName: { type: String, trim: true, default: '' },
    roomNumber: { type: String, trim: true, default: '' },
    serviceName: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: [
        'SPA',
        'LAUNDRY',
        'POOL',
        'TRANSPORT',
        'AIRPORT_SHUTTLE',
        'GYM',
        'ROOM_SERVICE',
        'BREAKFAST',
        'CONFERENCE',
        'SHUTTLE',
        'PARKING',
        'OTHER',
      ],
      default: 'OTHER',
    },
    quantity: { type: Number, min: 1, default: 1 },
    unitPrice: { type: Number, min: 0, default: 0 },
    amount: { type: Number, min: 0, default: 0 },
    currency: { type: String, default: 'FCFA' },
    bookingDate: { type: Date, default: () => new Date() },
    bookingTime: { type: String, trim: true, default: '' },
    chargedToRoomInvoice: { type: Boolean, default: false },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'HotelInvoice' },
    notes: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['PENDING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'PAID', 'CANCELLED'],
      default: 'PENDING',
    },
  },
  { timestamps: true },
);

export type HotelExtraServiceOrderDocument = InferSchemaType<typeof hotelExtraServiceOrderSchema> & {
  _id: Types.ObjectId;
};
export const HotelExtraServiceOrder =
  (models.HotelExtraServiceOrder as Model<HotelExtraServiceOrderDocument>) ??
  model<HotelExtraServiceOrderDocument>('HotelExtraServiceOrder', hotelExtraServiceOrderSchema);

const hotelActivityLogSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    type: { type: String, trim: true, default: 'SYSTEM' },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    actorName: { type: String, trim: true, default: 'Système' },
    severity: {
      type: String,
      enum: ['INFO', 'WARNING', 'ALERT'],
      default: 'INFO',
    },
  },
  { timestamps: true },
);

export type HotelActivityLogDocument = InferSchemaType<typeof hotelActivityLogSchema> & {
  _id: Types.ObjectId;
};
export const HotelActivityLog =
  (models.HotelActivityLog as Model<HotelActivityLogDocument>) ??
  model<HotelActivityLogDocument>('HotelActivityLog', hotelActivityLogSchema);

const employeeShiftSubSchema = new Schema(
  {
    day: {
      type: String,
      enum: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
      required: true,
    },
    shiftStart: { type: String, default: '08:00' },
    shiftEnd: { type: String, default: '17:00' },
    isOff: { type: Boolean, default: false },
  },
  { _id: false },
);

const hotelEmployeeSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    establishmentIds: [{ type: Schema.Types.ObjectId, ref: 'HotelEstablishment' }],
    firstName: { type: String, required: true, trim: true, maxlength: 80 },
    lastName: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, trim: true, lowercase: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    photoUrl: { type: String, default: '' },
    photoPublicId: { type: String, default: '' },
    position: { type: String, trim: true, default: 'Employé' },
    department: {
      type: String,
      enum: ['DIRECTION', 'RECEPTION', 'HOUSEKEEPING', 'RESTAURANT', 'FINANCE', 'MAINTENANCE', 'RESERVATIONS'],
      default: 'RECEPTION',
    },
    role: {
      type: String,
      enum: [
        'OWNER',
        'DIRECTOR',
        'RECEPTIONIST',
        'ACCOUNTANT',
        'RESERVATIONS_MANAGER',
        'HOUSEKEEPER',
        'RESTAURANT_MANAGER',
        'WAITER',
        'CHEF',
        'TECHNICIAN',
      ],
      default: 'RECEPTIONIST',
      index: true,
    },
    permissions: { type: [String], default: [] },
    userAccountEmail: { type: String, trim: true, lowercase: true, default: '' },
    weeklySchedule: { type: [employeeShiftSubSchema], default: [] },
    salary: { type: Number, min: 0, default: 0 },
    hireDate: { type: Date, default: () => new Date() },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'ON_LEAVE'],
      default: 'ACTIVE',
      index: true,
    },
    activityLog: {
      type: [
        new Schema(
          {
            action: { type: String, required: true, trim: true },
            details: { type: String, trim: true, default: '' },
            at: { type: Date, default: () => new Date() },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

export type HotelEmployeeDocument = InferSchemaType<typeof hotelEmployeeSchema> & {
  _id: Types.ObjectId;
};
export const HotelEmployee =
  (models.HotelEmployee as Model<HotelEmployeeDocument>) ??
  model<HotelEmployeeDocument>('HotelEmployee', hotelEmployeeSchema);

const hotelAttendanceSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    employeeId: { type: Schema.Types.ObjectId, ref: 'HotelEmployee', required: true, index: true },
    employeeName: { type: String, required: true, trim: true },
    date: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ['PRESENT', 'ABSENT', 'LATE', 'LEAVE'],
      default: 'PRESENT',
    },
    checkInTime: { type: String, trim: true, default: '' },
    checkOutTime: { type: String, trim: true, default: '' },
    absenceReason: { type: String, trim: true, default: '' },
  },
  { timestamps: true },
);

hotelAttendanceSchema.index({ employeeId: 1, date: 1 }, { unique: true });

export type HotelAttendanceDocument = InferSchemaType<typeof hotelAttendanceSchema> & {
  _id: Types.ObjectId;
};
export const HotelAttendance =
  (models.HotelAttendance as Model<HotelAttendanceDocument>) ??
  model<HotelAttendanceDocument>('HotelAttendance', hotelAttendanceSchema);

const hotelExpenseCategorySchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    kind: {
      type: String,
      enum: ['FIXED', 'VARIABLE', 'SUPPLIER', 'TAX', 'OTHER'],
      default: 'VARIABLE',
    },
  },
  { timestamps: true },
);

export type HotelExpenseCategoryDocument = InferSchemaType<typeof hotelExpenseCategorySchema> & {
  _id: Types.ObjectId;
};
export const HotelExpenseCategory =
  (models.HotelExpenseCategory as Model<HotelExpenseCategoryDocument>) ??
  model<HotelExpenseCategoryDocument>('HotelExpenseCategory', hotelExpenseCategorySchema);

const hotelExpenseSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    establishmentId: { type: Schema.Types.ObjectId, ref: 'HotelEstablishment', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    categoryName: { type: String, default: 'Charges générales', trim: true },
    expenseType: {
      type: String,
      enum: ['OPERATIONAL', 'FIXED_CHARGE', 'SUPPLIER_INVOICE'],
      default: 'OPERATIONAL',
      index: true,
    },
    amount: { type: Number, min: 0, required: true },
    currency: { type: String, default: 'FCFA' },
    expenseDate: { type: Date, default: () => new Date(), index: true },
    supplierName: { type: String, trim: true, default: '' },
    invoiceRef: { type: String, trim: true, default: '' },
    paymentStatus: {
      type: String,
      enum: ['PAID', 'PENDING'],
      default: 'PAID',
    },
    notes: { type: String, trim: true, default: '' },
  },
  { timestamps: true },
);

export type HotelExpenseDocument = InferSchemaType<typeof hotelExpenseSchema> & {
  _id: Types.ObjectId;
};
export const HotelExpense =
  (models.HotelExpense as Model<HotelExpenseDocument>) ??
  model<HotelExpenseDocument>('HotelExpense', hotelExpenseSchema);
