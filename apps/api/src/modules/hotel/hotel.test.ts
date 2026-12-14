import { describe, expect, it } from 'vitest';
import { authed, api, createActor, useTestDatabase } from '../../test/fixtures.js';

useTestDatabase();

const establishmentPayload = {
  name: 'Hôtel Kadt Luxury',
  type: 'HOTEL',
  stars: 5,
  description: 'Établissement hôtelier 5 étoiles avec piscine et spa.',
  address: 'Boulevard Lagunaire, Cocody',
  city: 'Abidjan',
  country: 'Côte d’Ivoire',
  phone: '+225 07 00 00 00 00',
  email: 'contact@kadtluxury.com',
  latitude: 5.3489,
  longitude: -3.9921,
  amenities: ['Wi-Fi Fibre', 'Piscine', 'Parking', 'Climatisation', 'Restaurant'],
  totalRooms: 42,
  occupiedRooms: 28,
  estimatedMonthlyRevenue: 12500,
  currency: 'USD',
  photos: [
    { url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg', isPrimary: true },
  ],
};

describe('Gestion des établissements hôteliers', () => {
  it('crée, liste avec statistiques, modifie, change le statut et supprime un établissement', async () => {
    const owner = await createActor('OWNER');
    const base = `/api/v1/organizations/${owner.organizationId}`;

    // 1. Création
    const created = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send(establishmentPayload);
    expect(created.status).toBe(201);
    expect(created.body.data.name).toBe('Hôtel Kadt Luxury');
    expect(created.body.data.status).toBe('ACTIVE');
    expect(created.body.data.amenities).toContain('Piscine');
    const id = created.body.data._id as string;

    // 2. Liste + statistiques
    const list = await api().get(`${base}/establishments`).set(authed(owner));
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.stats.total).toBe(1);
    expect(list.body.meta.stats.active).toBe(1);
    expect(list.body.meta.stats.totalRooms).toBe(42);
    expect(list.body.meta.stats.estimatedMonthlyRevenue).toBe(12500);

    // 3. Modification
    const updated = await api()
      .patch(`${base}/establishments/${id}`)
      .set(authed(owner))
      .send({ city: 'Dakar', country: 'Sénégal', totalRooms: 50 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.city).toBe('Dakar');
    expect(updated.body.data.totalRooms).toBe(50);

    // 4. Changement de statut (Maintenance -> Désactivé -> Archivé -> Actif)
    for (const nextStatus of ['MAINTENANCE', 'INACTIVE', 'ARCHIVED', 'ACTIVE']) {
      const statusRes = await api()
        .patch(`${base}/establishments/${id}/status`)
        .set(authed(owner))
        .send({ status: nextStatus });
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.status).toBe(nextStatus);
    }

    // 5. Suppression
    const removed = await api().delete(`${base}/establishments/${id}`).set(authed(owner));
    expect(removed.status).toBe(200);
    expect(removed.body.data.deleted).toBe(true);

    const after = await api().get(`${base}/establishments/${id}`).set(authed(owner));
    expect(after.status).toBe(404);
  });

  it('supporte les différents types (motel, auberge, résidence, appartement meublé) et les photos Cloudinary', async () => {
    const owner = await createActor('OWNER');
    const base = `/api/v1/organizations/${owner.organizationId}`;

    const photoUpload = await api()
      .post(`${base}/establishments/upload-photos`)
      .set(authed(owner))
      .send({ photos: ['data:image/png;base64,iVBORw0KGgo='] });
    expect(photoUpload.status).toBe(201);
    expect(photoUpload.body.data).toHaveLength(1);

    for (const type of ['MOTEL', 'HOSTEL', 'RESIDENCE', 'FURNISHED_APARTMENT'] as const) {
      const res = await api()
        .post(`${base}/establishments`)
        .set(authed(owner))
        .send({
          ...establishmentPayload,
          name: `Établissement ${type}`,
          type,
        });
      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe(type);
    }

    const list = await api().get(`${base}/establishments`).set(authed(owner));
    expect(list.body.meta.stats.total).toBe(4);
  });

  it('rejette un établissement invalide (422)', async () => {
    const owner = await createActor('OWNER');
    const res = await api()
      .post(`/api/v1/organizations/${owner.organizationId}/establishments`)
      .set(authed(owner))
      .send({ name: '' });
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
  });

  it('respecte l’isolation multi-tenant entre organisations', async () => {
    const owner = await createActor('OWNER');
    const intruder = await createActor('OWNER');

    const created = await api()
      .post(`/api/v1/organizations/${owner.organizationId}/establishments`)
      .set(authed(owner))
      .send(establishmentPayload);
    const id = created.body.data._id as string;

    const readAttempt = await api()
      .get(`/api/v1/organizations/${intruder.organizationId}/establishments/${id}`)
      .set(authed(intruder));
    expect(readAttempt.status).toBe(404);

    const deleteAttempt = await api()
      .delete(`/api/v1/organizations/${intruder.organizationId}/establishments/${id}`)
      .set(authed(intruder));
    expect(deleteAttempt.status).toBe(404);
  });

  it('calcule les statistiques réelles du dashboard hôtelier depuis MongoDB', async () => {
    const owner = await createActor('OWNER');
    const base = `/api/v1/organizations/${owner.organizationId}`;

    const created = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send({ ...establishmentPayload, totalRooms: 10, occupiedRooms: 4 });
    expect(created.status).toBe(201);
    const estId = created.body.data._id as string;

    const dash = await api()
      .get(`${base}/hotel-dashboard?establishmentId=${estId}&period=30D`)
      .set(authed(owner));
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpis.totalRooms).toBe(10);
    expect(dash.body.data.kpis.occupiedRooms).toBe(4);
    expect(dash.body.data.kpis.occupancyRate).toBe(40);
    expect(Array.isArray(dash.body.data.charts.revenueSeries)).toBe(true);
    expect(Array.isArray(dash.body.data.charts.bookingBreakdown)).toBe(true);
    expect(Array.isArray(dash.body.data.charts.monthlyComparison)).toBe(true);
  });

  it('gère les catégories et chambres, empêche le chevauchement et protège la suppression', async () => {
    const owner = await createActor('OWNER');
    const base = `/api/v1/organizations/${owner.organizationId}`;

    const est = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send(establishmentPayload);
    const estId = est.body.data._id as string;

    // 1. Catégorie
    const cat = await api()
      .post(`${base}/room-categories`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        name: 'Suite Royale',
        basePrice: 85000,
        defaultBedsCount: 2,
        defaultMaxCapacity: 4,
      });
    expect(cat.status).toBe(201);

    // 2. Chambre
    const room = await api()
      .post(`${base}/rooms`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        roomNumber: '101',
        categoryId: cat.body.data._id,
        categoryName: 'Suite Royale',
        floor: 1,
        bedsCount: 2,
        maxCapacity: 4,
        pricePerNight: 85000,
      });
    expect(room.status).toBe(201);
    const roomId = room.body.data._id as string;

    // 3. Réservation future
    const checkIn1 = new Date(Date.now() + 86400000 * 2).toISOString();
    const checkOut1 = new Date(Date.now() + 86400000 * 5).toISOString();
    const res1 = await api()
      .post(`${base}/reservations`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        roomId,
        guestName: 'M. Kouassi',
        checkInDate: checkIn1,
        checkOutDate: checkOut1,
      });
    expect(res1.status).toBe(201);

    // 4. Chevauchement refusé (409)
    const overlapCheckIn = new Date(Date.now() + 86400000 * 3).toISOString();
    const overlapCheckOut = new Date(Date.now() + 86400000 * 6).toISOString();
    const resOverlap = await api()
      .post(`${base}/reservations`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        roomId,
        guestName: 'Mme Traoré',
        checkInDate: overlapCheckIn,
        checkOutDate: overlapCheckOut,
      });
    expect(resOverlap.status).toBe(409);

    // 5. Suppression bloquée tant qu'une réservation est active (409)
    const deleteBlocked = await api().delete(`${base}/rooms/${roomId}`).set(authed(owner));
    expect(deleteBlocked.status).toBe(409);
  });

  it('gère le cycle complet des réservations (client, services, réduction, acompte, solde, email, check-in/out, annulation)', async () => {
    const owner = await createActor('OWNER');
    const base = `/api/v1/organizations/${owner.organizationId}`;

    const est = await api().post(`${base}/establishments`).set(authed(owner)).send(establishmentPayload);
    const estId = est.body.data._id as string;

    const room = await api().post(`${base}/rooms`).set(authed(owner)).send({
      establishmentId: estId,
      roomNumber: '205',
      floor: 2,
      pricePerNight: 50000,
    });
    const roomId = room.body.data._id as string;

    const guest = await api().post(`${base}/guests`).set(authed(owner)).send({
      establishmentId: estId,
      fullName: 'Jean-Marc Konan',
      email: 'jm.konan@example.com',
      phone: '+225 07 11 22 33 44',
    });
    expect(guest.status).toBe(201);

    const checkIn = new Date(Date.now() + 86400000 * 1).toISOString();
    const checkOut = new Date(Date.now() + 86400000 * 4).toISOString(); // 3 nuits = 150 000
    const res = await api().post(`${base}/reservations`).set(authed(owner)).send({
      establishmentId: estId,
      roomId,
      guestId: guest.body.data._id,
      guestName: 'Jean-Marc Konan',
      guestEmail: 'jm.konan@example.com',
      checkInDate: checkIn,
      checkOutDate: checkOut,
      services: [{ name: 'Petit-déjeuner', price: 10000, quantity: 1 }],
      discountAmount: 10000,
      discountReason: 'Client VIP',
      depositAmount: 50000,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.reference).toMatch(/^RES-/);
    expect(res.body.data.nights).toBe(3);
    expect(res.body.data.totalAmount).toBe(150000);
    expect(res.body.data.balanceDue).toBe(100000);
    const resId = res.body.data._id as string;

    // Envoi confirmation email
    const emailRes = await api().post(`${base}/reservations/${resId}/send-confirmation`).set(authed(owner)).send({});
    expect(emailRes.status).toBe(200);
    expect(emailRes.body.data.sent).toBe(true);

    // Check-In enrichi -> Check-Out avec frais extra + facture + tâche nettoyage
    const receptionBefore = await api().get(`${base}/reception?establishmentId=${estId}`).set(authed(owner));
    expect(receptionBefore.status).toBe(200);
    expect(receptionBefore.body.data.arrivals.length).toBeGreaterThanOrEqual(1);

    const ci = await api()
      .post(`${base}/reservations/${resId}/check-in`)
      .set(authed(owner))
      .send({
        identityVerified: true,
        idType: 'CNI',
        idNumber: 'CI-998877',
        observations: 'Client VIP arrivé à 14h15',
      });
    expect(ci.body.data.status).toBe('CHECKED_IN');
    expect(ci.body.data.identityVerified).toBe(true);

    const co = await api()
      .post(`${base}/reservations/${resId}/check-out`)
      .set(authed(owner))
      .send({
        extraCharges: [{ label: 'Mini-bar', amount: 5000 }],
        finalPaymentAmount: 105000,
        paymentMethod: 'CASH',
        triggerCleaning: true,
      });
    expect(co.body.data.status).toBe('CHECKED_OUT');
    expect(co.body.data.invoiceNumber).toMatch(/^FAC-/);
    expect(co.body.data.housekeepingTask?.taskType).toBe('CHECKOUT_CLEANING');

    // CRM Client : fiche détaillée (réservations, séjours, factures, paiements), note interne et anonymisation
    const guestId = guest.body.data._id as string;
    const noteRes = await api()
      .post(`${base}/guests/${guestId}/notes`)
      .set(authed(owner))
      .send({ text: 'Préfère chambre calme en étage élevé' });
    expect(noteRes.status).toBe(201);

    const detail = await api().get(`${base}/guests/${guestId}`).set(authed(owner));
    expect(detail.status).toBe(200);
    expect(detail.body.data.invoices.length).toBeGreaterThanOrEqual(1);
    expect(detail.body.data.payments.length).toBeGreaterThanOrEqual(1);
    expect(detail.body.data.staysHistory.length).toBeGreaterThanOrEqual(1);

    const anon = await api().delete(`${base}/guests/${guestId}`).set(authed(owner));
    expect(anon.status).toBe(200);
    expect(anon.body.data.anonymized).toBe(true);
  });

  it('gère la facturation, taxes, paiements partiels, remboursement, PDF et vérification fournisseur non simulée', async () => {
    const owner = await createActor('OWNER');
    const base = `/api/v1/organizations/${owner.organizationId}`;

    const est = await api().post(`${base}/establishments`).set(authed(owner)).send(establishmentPayload);
    const estId = est.body.data._id as string;

    const tax = await api()
      .put(`${base}/tax-settings`)
      .set(authed(owner))
      .send({ establishmentId: estId, taxLabel: 'TVA', taxRate: 18, defaultCurrency: 'FCFA' });
    expect(tax.status).toBe(200);
    expect(tax.body.data.taxRate).toBe(18);

    const inv = await api()
      .post(`${base}/invoices`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        guestName: 'Client Facture',
        guestEmail: 'client@example.com',
        items: [{ label: 'Suite 2 nuits', unitPrice: 100000, quantity: 1 }],
      });
    expect(inv.status).toBe(201);
    expect(inv.body.data.invoiceNumber).toMatch(/^FAC-/);
    expect(inv.body.data.totalAmount).toBe(118000);
    const invId = inv.body.data._id as string;

    // Paiement partiel espèces
    const pay1 = await api()
      .post(`${base}/invoices/${invId}/payments`)
      .set(authed(owner))
      .send({ amount: 50000, method: 'CASH' });
    expect(pay1.status).toBe(201);
    expect(pay1.body.data.invoice.status).toBe('PARTIAL');

    // Paiement Mobile Money non simulé -> PENDING_VERIFICATION
    const pay2 = await api()
      .post(`${base}/invoices/${invId}/payments`)
      .set(authed(owner))
      .send({ amount: 68000, method: 'MTN_MOMO', providerReference: 'MOMO-REF-123' });
    expect(pay2.status).toBe(201);
    expect(pay2.body.data.payment.status).toBe('PENDING_VERIFICATION');

    // Remboursement partiel
    const ref = await api()
      .post(`${base}/invoices/${invId}/refund`)
      .set(authed(owner))
      .send({ amount: 20000, reason: 'Geste commercial' });
    expect(ref.status).toBe(201);
    expect(ref.body.data.invoice.refundedAmount).toBe(20000);

    // PDF
    const pdf = await api().get(`${base}/invoices/${invId}/pdf`).set(authed(owner));
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
  });

  it('gère le POS restaurant, les tables, la cuisine, la déduction de stock et la facture chambre', async () => {
    const owner = await registerHotelOwner('restaurant-owner@kadt.test');

    const estRes = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send({ name: 'Hôtel Le Gourmet', type: 'HOTEL', city: 'Abidjan', country: 'CI' });
    expect(estRes.status).toBe(201);
    const estId = estRes.body.data._id;

    // Stock ingrédient + catégorie + plat lié
    const stockRes = await api()
      .post(`${base}/restaurant/stock-items`)
      .set(authed(owner))
      .send({ establishmentId: estId, name: 'Poulet frais', unit: 'kg', quantity: 10, minThreshold: 2 });
    expect(stockRes.status).toBe(201);
    const stockId = stockRes.body.data._id;

    const catRes = await api()
      .post(`${base}/restaurant/categories`)
      .set(authed(owner))
      .send({ establishmentId: estId, name: 'Grillades', type: 'FOOD' });
    expect(catRes.status).toBe(201);

    const itemRes = await api()
      .post(`${base}/restaurant/menu-items`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        categoryId: catRes.body.data._id,
        name: 'Poulet Braisé',
        price: 8500,
        ingredients: [{ stockItemId: stockId, stockItemName: 'Poulet frais', quantityUsed: 0.5, unit: 'kg' }],
      });
    expect(itemRes.status).toBe(201);

    const tableRes = await api()
      .post(`${base}/restaurant/tables`)
      .set(authed(owner))
      .send({ establishmentId: estId, number: 'T1', capacity: 4, zone: 'Terrasse' });
    expect(tableRes.status).toBe(201);

    // Commande sur table + déduction stock
    const orderRes = await api()
      .post(`${base}/restaurant/orders`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        orderType: 'DINE_IN',
        tableId: tableRes.body.data._id,
        externalCustomerName: 'Client Externe',
        items: [{ menuItemId: itemRes.body.data._id, quantity: 2 }],
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.totalAmount).toBe(17000);

    // Vérifier statut cuisine + stock déduit
    const overview = await api().get(`${base}/restaurant/overview?establishmentId=${estId}`).set(authed(owner));
    expect(overview.status).toBe(200);
    expect(overview.body.data.stockItems[0].quantity).toBe(9);
    expect(overview.body.data.tables[0].status).toBe('OCCUPIED');

    const kdsRes = await api()
      .patch(`${base}/restaurant/orders/${orderRes.body.data._id}/status`)
      .set(authed(owner))
      .send({ status: 'PAID' });
    expect(kdsRes.status).toBe(200);
    expect(kdsRes.body.data.status).toBe('PAID');
  });

  it('gère le catalogue des services hôteliers, réservations, revenus et facturation', async () => {
    const owner = await registerHotelOwner('services-owner@kadt.test');

    const estRes = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send({ name: 'Hôtel Spa Prestige', type: 'HOTEL', city: 'Abidjan', country: 'CI' });
    expect(estRes.status).toBe(201);
    const estId = estRes.body.data._id;

    const srvRes = await api()
      .post(`${base}/services/catalog`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        name: 'Massage Relaxant 60min',
        category: 'SPA',
        price: 25000,
        durationMinutes: 60,
        schedule: '09:00 - 21:00',
      });
    expect(srvRes.status).toBe(201);

    const bookRes = await api()
      .post(`${base}/services/bookings`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        serviceId: srvRes.body.data._id,
        guestName: 'Awa Koné',
        quantity: 2,
      });
    expect(bookRes.status).toBe(201);
    expect(bookRes.body.data.amount).toBe(50000);

    const overview = await api().get(`${base}/services/overview?establishmentId=${estId}`).set(authed(owner));
    expect(overview.status).toBe(200);
    expect(overview.body.data.stats.totalRevenue).toBe(50000);
  });

  it('gère le Kanban housekeeping, les signalements et la libération de chambre après validation', async () => {
    const owner = await registerHotelOwner('hk-owner@kadt.test');

    const estRes = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send({ name: 'Hôtel Émeraude', type: 'HOTEL', city: 'Abidjan', country: 'CI' });
    expect(estRes.status).toBe(201);
    const estId = estRes.body.data._id;

    const roomRes = await api()
      .post(`${base}/rooms`)
      .set(authed(owner))
      .send({ establishmentId: estId, roomNumber: '305', floor: 3, pricePerNight: 45000 });
    expect(roomRes.status).toBe(201);
    const roomId = roomRes.body.data._id;

    const taskRes = await api()
      .post(`${base}/housekeeping/tasks`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        roomId,
        taskType: 'CHECKOUT_CLEANING',
        priority: 'URGENT',
        assignedTo: 'Mariam',
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.data._id;

    // Signalement maintenance bloque la libération
    const incRes = await api()
      .post(`${base}/housekeeping/tasks/${taskId}/incidents`)
      .set(authed(owner))
      .send({ kind: 'MAINTENANCE_REQUEST', item: 'Climatiseur', description: 'Fuite eau' });
    expect(incRes.status).toBe(200);
    expect(incRes.body.data.roomStatus).toBe('MAINTENANCE');

    // Résolution maintenance + validation finale -> chambre AVAILABLE
    const doneRes = await api()
      .patch(`${base}/housekeeping/tasks/${taskId}`)
      .set(authed(owner))
      .send({ maintenanceResolved: true, status: 'DONE' });
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.data.roomStatus).toBe('AVAILABLE');
  });

  it('gère les employés RH, les rôles RBAC, les présences et la désactivation de compte', async () => {
    const owner = await registerHotelOwner('hr-owner@kadt.test');

    const estRes = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send({ name: 'Hôtel Azur', type: 'HOTEL', city: 'Abidjan', country: 'CI' });
    expect(estRes.status).toBe(201);
    const estId = estRes.body.data._id;

    const empRes = await api()
      .post(`${base}/hr/employees`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        firstName: 'Kouassi',
        lastName: 'Yao',
        email: 'kouassi@azur.test',
        position: 'Chef de réception',
        department: 'RECEPTION',
        role: 'RECEPTIONIST',
      });
    expect(empRes.status).toBe(201);
    const empId = empRes.body.data._id;
    expect(empRes.body.data.permissions).toContain('reception.manage');

    const attRes = await api()
      .post(`${base}/hr/attendance`)
      .set(authed(owner))
      .send({ employeeId: empId, status: 'PRESENT', checkInTime: '08:00' });
    expect(attRes.status).toBe(200);
    expect(attRes.body.data.status).toBe('PRESENT');

    const disableRes = await api()
      .patch(`${base}/hr/employees/${empId}`)
      .set(authed(owner))
      .send({ status: 'INACTIVE' });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.data.status).toBe('INACTIVE');
  });

  it('gère les stocks, mouvements (entrée/sortie/perte), fournisseurs et livraison commande', async () => {
    const owner = await registerHotelOwner('stocks-owner@kadt.test');

    const estRes = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send({ name: 'Hôtel Horizon', type: 'HOTEL', city: 'Abidjan', country: 'CI' });
    expect(estRes.status).toBe(201);
    const estId = estRes.body.data._id;

    const itemRes = await api()
      .post(`${base}/restaurant/stock-items`)
      .set(authed(owner))
      .send({ establishmentId: estId, name: 'Huile végétale', category: 'FOOD', unit: 'L', quantity: 5, minThreshold: 3, unitCost: 1500 });
    expect(itemRes.status).toBe(201);
    const itemId = itemRes.body.data._id;

    const lossRes = await api()
      .post(`${base}/stocks/movements`)
      .set(authed(owner))
      .send({ stockItemId: itemId, movementType: 'LOSS', quantity: 3, reason: 'Bidon percé' });
    expect(lossRes.status).toBe(201);
    expect(lossRes.body.data.item.quantity).toBe(2);
    expect(lossRes.body.data.item.status).toBe('LOW_STOCK');

    const supRes = await api()
      .post(`${base}/stocks/suppliers`)
      .set(authed(owner))
      .send({ establishmentId: estId, name: 'Distri Abidjan', category: 'Alimentaire' });
    expect(supRes.status).toBe(201);

    const poRes = await api()
      .post(`${base}/stocks/purchase-orders`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        supplierId: supRes.body.data._id,
        items: [{ stockItemId: itemId, quantity: 10, unitCost: 1400 }],
      });
    expect(poRes.status).toBe(201);

    const delRes = await api()
      .patch(`${base}/stocks/purchase-orders/${poRes.body.data._id}/status`)
      .set(authed(owner))
      .send({ status: 'DELIVERED' });
    expect(delRes.status).toBe(200);

    const overview = await api().get(`${base}/stocks/overview?establishmentId=${estId}`).set(authed(owner));
    expect(overview.status).toBe(200);
    expect(overview.body.data.items[0].quantity).toBe(12);
    expect(overview.body.data.items[0].status).toBe('IN_STOCK');
  });

  it('gère la comptabilité, dépenses, charges fixes, résultat net et exports PDF/Excel', async () => {
    const owner = await registerHotelOwner('accounting-owner@kadt.test');

    const estRes = await api()
      .post(`${base}/establishments`)
      .set(authed(owner))
      .send({ name: 'Hôtel Finance', type: 'HOTEL', city: 'Abidjan', country: 'CI' });
    expect(estRes.status).toBe(201);
    const estId = estRes.body.data._id;

    const catRes = await api()
      .post(`${base}/accounting/expense-categories`)
      .set(authed(owner))
      .send({ establishmentId: estId, name: 'Énergie & Eau', kind: 'FIXED' });
    expect(catRes.status).toBe(201);

    const expRes = await api()
      .post(`${base}/accounting/expenses`)
      .set(authed(owner))
      .send({
        establishmentId: estId,
        title: 'Facture Électricité',
        categoryName: 'Énergie & Eau',
        expenseType: 'FIXED_CHARGE',
        amount: 120000,
      });
    expect(expRes.status).toBe(201);

    const overview = await api()
      .get(`${base}/accounting/overview?establishmentId=${estId}&period=MONTHLY`)
      .set(authed(owner));
    expect(overview.status).toBe(200);
    expect(overview.body.data.stats.totalExpenses).toBe(120000);

    const pdf = await api()
      .get(`${base}/accounting/export/pdf?establishmentId=${estId}&period=MONTHLY`)
      .set(authed(owner));
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    const csv = await api()
      .get(`${base}/accounting/export/excel?establishmentId=${estId}&period=MONTHLY`)
      .set(authed(owner));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
  });
});
