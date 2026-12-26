import { createHash, randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import {
  buildInstallmentSchedule,
  calculateAnnualPurchase,
  COURSE_DEFAULTS,
  demoPaymentStatus,
  ENROLLMENT_DEFAULTS,
  isValidDate,
  isValidRut,
  normalizeRut,
  paymentStatusFromOrder,
  validateCourse,
  validatePromoCode,
  verifyMercadoPagoSignature,
  buildReceiptPdf,
} from './domain.js';

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: 'us-central1', maxInstances: 10, memory: '256MiB', timeoutSeconds: 60 });
const mercadoPagoAccessToken = defineSecret('MP_ACCESS_TOKEN');
const mercadoPagoWebhookSecret = defineSecret('MP_WEBHOOK_SECRET');
const publicSiteUrl = defineString('PUBLIC_SITE_URL');
const portalEnabled = defineBoolean('PORTAL_ENABLED', { default: false, label: 'Habilitar operaciones del portal', description: 'Solo activar después de aprobar legalmente los documentos y configurar todos los servicios.' });
const legalConditionsVersion = defineString('LEGAL_CONDITIONS_VERSION', { default: 'PENDIENTE_REVISION_LEGAL' });
const privacyPolicyVersion = defineString('PRIVACY_POLICY_VERSION', { default: 'PENDIENTE_REVISION_LEGAL' });
const demoPaymentsEnabled = defineBoolean('DEMO_PAYMENTS_ENABLED', { default: true, label: 'Habilitar pagos DEMO', description: 'Permite pruebas aisladas sin Mercado Pago.' });
const realPaymentsEnabled = defineBoolean('REAL_PAYMENTS_ENABLED', { default: false, label: 'Habilitar Mercado Pago real', description: 'Mantiene deshabilitado el proveedor real hasta autorización explícita.' });
const COLLECTIONS = Object.freeze({ guardians: 'guardians', students: 'students', enrollments: 'enrollments', plans: 'plans', installments: 'installments', payments: 'payments', webhookEvents: 'webhookEvents', rutIndex: 'studentRutIndex', courses: 'courses', promotions: 'promotions', academicPeriods: 'academicPeriods', auditLog: 'auditLog', exemptions: 'exemptions' });

function requireAuth(request, { verified = true, admin = false } = {}) {
  const user = request.auth;
  if (!user?.uid) throw new HttpsError('unauthenticated', 'Inicia sesión para continuar.');
  if (verified && user.token.email_verified !== true) throw new HttpsError('failed-precondition', 'Verifica tu correo electrónico antes de continuar.');
  if (admin && user.token.admin !== true) throw new HttpsError('permission-denied', 'Acceso reservado a administración.');
  return user;
}

function portalIsOpen() {
  const conditionsVersion = legalConditionsVersion.value().trim();
  const privacyVersion = privacyPolicyVersion.value().trim();
  return portalEnabled.value() && Boolean(conditionsVersion && privacyVersion) && !conditionsVersion.startsWith('PENDIENTE_') && !privacyVersion.startsWith('PENDIENTE_');
}

function requirePortalEnabled() {
  if (!portalIsOpen()) {
    throw new HttpsError('failed-precondition', 'El portal todavía no está habilitado con documentos legales aprobados por PREUC · C.');
  }
}

function cleanText(value, label, max = 180, required = true) {
  const text = typeof value === 'string' ? value.trim() : '';
  if ((required && !text) || text.length > max) throw new HttpsError('invalid-argument', `${label} es obligatorio y debe tener máximo ${max} caracteres.`);
  return text;
}

function isDate(value) {
  return isValidDate(value);
}

function addMonth(dateText, monthOffset) {
  const [year, month, day] = dateText.split('-').map(Number);
  const targetMonth = month - 1 + monthOffset;
  const targetYear = year + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, normalizedMonth, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

function toMillis(value) {
  return value instanceof Timestamp ? value.toMillis() : value?.toDate ? value.toDate().getTime() : Number(value || 0);
}

function publicData(id, data) {
  const clone = { id, ...data };
  return clone;
}

function validateStudentPayload(data) {
  const personal = data?.personalData || {};
  const academic = data?.academicData || {};
  const rut = normalizeRut(data?.rut || '');
  if (!isValidRut(rut)) throw new HttpsError('invalid-argument', 'El RUT del alumno no es válido.');
  const firstNames = cleanText(personal.firstNames, 'Nombres del alumno', 100);
  const lastNames = cleanText(personal.lastNames, 'Apellidos del alumno', 100);
  if (!isDate(personal.birthDate)) throw new HttpsError('invalid-argument', 'La fecha de nacimiento no es válida.');
  if (personal.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal.email)) throw new HttpsError('invalid-argument', 'El correo del alumno no es válido.');
  if (!isDate(data.startDate)) throw new HttpsError('invalid-argument', 'Configura una fecha válida de inicio.');
  return {
    rut,
    student: {
      firstNames,
      lastNames,
      fullName: `${firstNames} ${lastNames}`,
      birthDate: personal.birthDate,
      email: String(personal.email || '').trim().toLowerCase(),
      phone: String(personal.phone || '').trim(),
      address: cleanText(personal.address, 'Dirección o comuna', 180),
      academicData: {
        school: cleanText(academic.school, 'Establecimiento educacional', 140),
        grade: cleanText(academic.grade, 'Curso o nivel actual', 60),
        graduationYear: Number.isInteger(academic.graduationYear) ? academic.graduationYear : null,
        program: cleanText(academic.program, 'Programa', 120),
      },
    },
  };
}

async function getActivePlan(planId) {
  const planRef = db.collection(COLLECTIONS.plans).doc(cleanText(planId, 'Plan', 80));
  const snapshot = await planRef.get();
  if (!snapshot.exists || !validateCourse(snapshot.data())) throw new HttpsError('failed-precondition', 'Este plan no está disponible o todavía no tiene precios y fechas configurados.');
  return { id: snapshot.id, ...snapshot.data() };
}

async function callMercadoPago(path, { method = 'GET', body, token, idempotencyKey } = {}) {
  if (!token) throw new HttpsError('failed-precondition', 'Mercado Pago no está configurado todavía.');
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['X-Idempotency-Key'] = idempotencyKey;
  const response = await fetch(`https://api.mercadopago.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    logger.error('Mercado Pago API error', { status: response.status, providerCode: payload.error, providerMessage: payload.message });
    throw new HttpsError('unavailable', 'El proveedor de pagos no pudo completar la solicitud. Intenta nuevamente más tarde.');
  }
  return payload;
}

function orderItems(payment) {
  return payment.items.map((item) => ({ title: item.title, quantity: 1, unit_price: String(item.amount) }));
}

async function createProviderOrder(payment, token, siteUrl) {
  let returnOrigin;
  try {
    const parsedUrl = new URL(siteUrl);
    if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) throw new Error('URL insegura');
    returnOrigin = parsedUrl.origin;
  } catch {
    throw new HttpsError('failed-precondition', 'Configura PUBLIC_SITE_URL con el dominio HTTPS del portal.');
  }
  const order = await callMercadoPago('/v1/orders', {
    method: 'POST', token, idempotencyKey: payment.idempotencyKey,
    body: {
      type: 'online',
      processing_mode: 'manual',
      total_amount: String(payment.amount),
      external_reference: payment.externalReference,
      description: payment.concept,
      payer: { email: payment.guardianEmail },
      items: orderItems(payment),
      config: { online: { success_url: `${returnOrigin}/portal/?status=approved&payment_id=${payment.id}`, pending_url: `${returnOrigin}/portal/?status=pending&payment_id=${payment.id}`, failure_url: `${returnOrigin}/portal/?status=rejected&payment_id=${payment.id}`, auto_return: 'approved' } },
    },
  });
  if (!order.id || !order.checkout_url || order.external_reference !== payment.externalReference || Number(order.total_amount) !== payment.amount) {
    throw new HttpsError('data-loss', 'La orden de pago recibida no coincide con el cobro solicitado.');
  }
  return order;
}

async function syncOrder(paymentSnapshot, order, eventRef = null) {
  const paymentRef = paymentSnapshot.ref;
  const payment = paymentSnapshot.data();
  if (order.external_reference !== payment.externalReference || Number(order.total_amount) !== payment.amount || order.id !== payment.mercadoPagoOrderId) {
    throw new HttpsError('failed-precondition', 'La orden consultada no coincide con el registro interno.');
  }
  const status = paymentStatusFromOrder(order);
  const paidAt = status === 'paid' ? FieldValue.serverTimestamp() : null;
  await db.runTransaction(async (transaction) => {
    const freshPayment = await transaction.get(paymentRef);
    if (!freshPayment.exists) throw new HttpsError('not-found', 'Pago no encontrado.');
    const current = freshPayment.data();
    const staleRegression = (current.status === 'paid' && !['paid', 'refunded'].includes(status)) || (current.status === 'refunded' && status !== 'refunded');
    if (staleRegression) {
      if (eventRef) transaction.set(eventRef, { processedAt: FieldValue.serverTimestamp(), status: 'processed', paymentId: paymentRef.id, orderId: order.id }, { merge: true });
      return;
    }
    transaction.update(paymentRef, {
      status,
      providerStatus: order.status,
      providerStatusDetail: order.status_detail || null,
      mercadoPagoOrderId: order.id,
      transactionId: order.transactions?.payments?.[0]?.id || order.transaction_id || current.transactionId || null,
      paidAt: status === 'paid' ? (current.paidAt || paidAt) : null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    for (const installmentId of (current.installmentIds || [])) {
      const installmentRef = db.collection(COLLECTIONS.installments).doc(installmentId);
      transaction.update(installmentRef, {
        status,
        paymentId: paymentRef.id,
        paidAt: status === 'paid' ? (current.paidAt || paidAt) : null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    if (current.enrollmentId && status === 'paid') {
      transaction.update(db.collection(COLLECTIONS.enrollments).doc(current.enrollmentId), { enrollmentStatus: 'active', paidAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    }
    if (eventRef) transaction.set(eventRef, { processedAt: FieldValue.serverTimestamp(), status: 'processed', paymentId: paymentRef.id, orderId: order.id }, { merge: true });
  });
  return status;
}

export const ensureGuardian = onCall(async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request, { verified: false });
  const fullName = cleanText(request.data?.fullName, 'Nombre completo', 120);
  const rut = normalizeRut(request.data?.rut || '');
  const phone = cleanText(request.data?.phone, 'Teléfono', 30);
  if (!user.token.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.token.email)) throw new HttpsError('failed-precondition', 'Verifica que la cuenta tenga un correo válido.');
  if (!isValidRut(rut)) throw new HttpsError('invalid-argument', 'El RUT del responsable no es válido.');
  if (request.data?.acceptedTerms !== true) throw new HttpsError('failed-precondition', 'Debes aceptar las condiciones de uso y privacidad.');
  const ref = db.collection(COLLECTIONS.guardians).doc(user.uid);
  const snapshot = await ref.get();
  if (snapshot.exists) {
    if (snapshot.data().rut !== rut) throw new HttpsError('already-exists', 'La cuenta ya tiene un perfil con RUT distinto. Contacta a PREUC · C para corregirlo.');
    return { ok: true };
  }
  await ref.create({ uid: user.uid, fullName, rut, email: user.token.email.toLowerCase(), phone, role: 'guardian', termsAcceptedAt: FieldValue.serverTimestamp(), termsVersion: legalConditionsVersion.value(), privacyVersion: privacyPolicyVersion.value(), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

export const getPortalAvailability = onCall(async () => ({ enabled: portalIsOpen() }));

export const updateGuardianContact = onCall(async (request) => {
  const user = requireAuth(request);
  const phone = cleanText(request.data?.phone, 'Teléfono', 30);
  await db.collection(COLLECTIONS.guardians).doc(user.uid).update({ phone, updatedAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

export const listPlans = onCall(async (request) => {
  requireAuth(request);
  const snapshot = await db.collection(COLLECTIONS.plans).where('active', '==', true).get();
  return { plans: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter(validateCourse).map(({ id, name, description, durationMonths, installments, enrollmentAmount, monthlyAmount, startDate }) => ({ id, name, description, durationMonths, installments, enrollmentAmount, monthlyAmount, startDate })) };
});

export const createEnrollment = onCall(async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request);
  if (request.data?.acceptedTerms !== true) throw new HttpsError('failed-precondition', 'Debes aceptar las condiciones de matrícula y privacidad.');
  const { student, rut } = validateStudentPayload(request.data);
  const plan = await getActivePlan(request.data?.planId);
  if (request.data.startDate < plan.startDate) throw new HttpsError('invalid-argument', 'La fecha de inicio debe ser igual o posterior a la fecha de disponibilidad del plan.');
  const guardianRef = db.collection(COLLECTIONS.guardians).doc(user.uid);
  const guardianSnapshot = await guardianRef.get();
  if (!guardianSnapshot.exists) throw new HttpsError('failed-precondition', 'Completa primero tu perfil de responsable.');
  const guardian = guardianSnapshot.data();
  const studentIndexId = createHash('sha256').update(rut).digest('hex');
  const newStudentRef = db.collection(COLLECTIONS.students).doc();
  const enrollmentRef = db.collection(COLLECTIONS.enrollments).doc();
  const rutRef = db.collection(COLLECTIONS.rutIndex).doc(studentIndexId);
  const dueDates = request.data?.dueDates;
  if (!Array.isArray(dueDates) || dueDates.length !== plan.installments || dueDates.some((date, index) => !isDate(date) || date < request.data.startDate || (index > 0 && date <= dueDates[index - 1]))) {
    throw new HttpsError('invalid-argument', 'Configura una fecha válida, posterior al inicio y en orden para cada mensualidad.');
  }
  const schedule = buildInstallmentSchedule({ enrollmentAmount: plan.enrollmentAmount, monthlyAmount: plan.monthlyAmount, count: plan.installments, dueDates });
  const year = Number(request.data.startDate.slice(0, 4));
  const installments = schedule.map((entry) => ({ ref: db.collection(COLLECTIONS.installments).doc(), entry }));
  let studentRef = newStudentRef;
  await db.runTransaction(async (transaction) => {
    const existingRut = await transaction.get(rutRef);
    if (existingRut.exists) {
      const existingStudentRef = db.collection(COLLECTIONS.students).doc(existingRut.data().studentId);
      const existing = await transaction.get(existingStudentRef);
      if (!existing.exists) throw new HttpsError('data-loss', 'Índice de alumno inconsistente; contacta a soporte.');
      const data = existing.data();
      if (!Array.isArray(data.guardianIds) || !data.guardianIds.includes(user.uid)) throw new HttpsError('already-exists', 'Este RUT ya está registrado. Contacta a PREUC · C para verificar la autorización.');
      const duplicate = await transaction.get(db.collection(COLLECTIONS.enrollments).where('studentId', '==', existing.id).where('academicYear', '==', year).where('enrollmentStatus', 'in', ['enrollment_pending', 'active']));
      if (!duplicate.empty) throw new HttpsError('already-exists', 'Ya existe una matrícula activa o pendiente para este alumno y período.');
      studentRef = existingStudentRef;
    } else {
      transaction.create(newStudentRef, { ...student, rut, guardianIds: [user.uid], status: 'active', intranetUid: null, intranetProjectId: null, intranetLinkedAt: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      transaction.create(rutRef, { studentId: newStudentRef.id, createdAt: FieldValue.serverTimestamp() });
    }
    transaction.create(enrollmentRef, { studentId: studentRef.id, guardianId: user.uid, planId: plan.id, planName: plan.name, academicYear: year, startDate: request.data.startDate, priceSnapshot: { planName: plan.name, description: plan.description, durationMonths: plan.durationMonths, enrollmentAmount: plan.enrollmentAmount, monthlyAmount: plan.monthlyAmount, installments: plan.installments, currency: 'CLP', termsVersion: legalConditionsVersion.value(), privacyVersion: privacyPolicyVersion.value() }, enrollmentStatus: 'enrollment_pending', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    for (const { ref, entry } of installments) transaction.create(ref, { enrollmentId: enrollmentRef.id, studentId: studentRef.id, guardianId: user.uid, installmentNumber: entry.installmentNumber, kind: entry.kind, amount: entry.amount, dueDate: entry.dueDate, status: 'pending', paymentId: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  });
  return { studentId: studentRef.id, enrollmentId: enrollmentRef.id, initialInstallmentId: installments[0].ref.id, checkoutUrl: null };
});

async function createOrReusePayment({ uid, installmentId, token, forceInitialBundle = false }) {
  const installmentRef = db.collection(COLLECTIONS.installments).doc(installmentId);
  const baseSnapshot = await installmentRef.get();
  if (!baseSnapshot.exists) throw new HttpsError('not-found', 'Mensualidad no encontrada.');
  const base = baseSnapshot.data();
  if (base.guardianId !== uid) throw new HttpsError('permission-denied', 'No tienes acceso a esta mensualidad.');
  let paymentId = base.status === 'processing' ? base.paymentId : null;
  let paymentRef;
  let payment;
  if (paymentId) {
    paymentRef = db.collection(COLLECTIONS.payments).doc(paymentId);
    const existing = await paymentRef.get();
    if (!existing.exists || existing.data().guardianId !== uid || !existing.data().installmentIds.includes(installmentId)) throw new HttpsError('data-loss', 'El estado del pago requiere revisión de soporte.');
    payment = existing.data();
    if (payment.status === 'paid') throw new HttpsError('failed-precondition', 'Este pago ya fue confirmado. Actualiza el portal.');
    if (payment.checkoutUrl && payment.mercadoPagoOrderId) return { paymentId, checkoutUrl: payment.checkoutUrl };
    if (payment.status !== 'processing') throw new HttpsError('failed-precondition', 'Este pago no está disponible para reintento.');
  } else {
    if (!['pending', 'overdue', 'rejected', 'cancelled'].includes(base.status)) throw new HttpsError('failed-precondition', 'Esta cuota no está disponible para pago.');
    const enrollmentSnapshot = await db.collection(COLLECTIONS.enrollments).doc(base.enrollmentId).get();
    if (!enrollmentSnapshot.exists || enrollmentSnapshot.data().guardianId !== uid || enrollmentSnapshot.data().studentId !== base.studentId) throw new HttpsError('permission-denied', 'La matrícula no corresponde al alumno autorizado.');
    const enrollment = enrollmentSnapshot.data();
    if (base.kind === 'monthly' && base.installmentNumber === 1 && enrollment.enrollmentStatus === 'enrollment_pending') {
      throw new HttpsError('failed-precondition', 'El primer pago debe incluir matrícula y primera mensualidad. Selecciona la cuota de matrícula.');
    }
    let chargeInstallments = [baseSnapshot];
    if ((forceInitialBundle || base.kind === 'enrollment') && base.kind === 'enrollment') {
      const firstMonthly = await db.collection(COLLECTIONS.installments).where('enrollmentId', '==', base.enrollmentId).where('kind', '==', 'monthly').where('installmentNumber', '==', 1).limit(1).get();
      if (firstMonthly.empty) throw new HttpsError('data-loss', 'Falta la primera mensualidad en el calendario.');
      chargeInstallments = [baseSnapshot, firstMonthly.docs[0]];
    }
    if (chargeInstallments.some((snapshot) => snapshot.data().status === 'paid')) throw new HttpsError('failed-precondition', 'Una parte de este pago ya fue realizada. Contacta a soporte antes de reintentar.');
    paymentId = randomUUID();
    paymentRef = db.collection(COLLECTIONS.payments).doc(paymentId);
    payment = {
      enrollmentId: base.enrollmentId,
      installmentIds: chargeInstallments.map((snapshot) => snapshot.id),
      studentId: base.studentId,
      guardianId: uid,
      amount: chargeInstallments.reduce((sum, snapshot) => sum + snapshot.data().amount, 0),
      currency: 'CLP',
      concept: chargeInstallments.length === 2 ? 'Matrícula y primera mensualidad' : `Mensualidad ${base.installmentNumber}`,
      items: chargeInstallments.map((snapshot) => ({ title: snapshot.data().kind === 'enrollment' ? 'Matrícula inicial' : `Mensualidad ${snapshot.data().installmentNumber}`, amount: snapshot.data().amount })),
      status: 'processing',
      externalReference: `preuc_${paymentId}`,
      idempotencyKey: randomUUID(),
      mercadoPagoOrderId: null,
      checkoutUrl: null,
      transactionId: null,
      receiptId: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    const created = await db.runTransaction(async (transaction) => {
      const freshInstallments = await Promise.all(chargeInstallments.map(({ ref }) => transaction.get(ref)));
      const inFlight = freshInstallments.find((snapshot) => snapshot.exists && snapshot.data().status === 'processing');
      if (inFlight?.data().paymentId) return { paymentId: inFlight.data().paymentId, reused: true };
      if (freshInstallments.some((snapshot) => !snapshot.exists || snapshot.data().guardianId !== uid || !['pending', 'overdue', 'rejected', 'cancelled'].includes(snapshot.data().status))) throw new HttpsError('aborted', 'La mensualidad ya fue pagada o está siendo procesada. Actualiza el portal.');
      transaction.create(paymentRef, payment);
      for (const snapshot of freshInstallments) transaction.update(snapshot.ref, { status: 'processing', paymentId, updatedAt: FieldValue.serverTimestamp() });
      return { paymentId, reused: false };
    });
    if (created.reused) {
      paymentId = created.paymentId;
      paymentRef = db.collection(COLLECTIONS.payments).doc(paymentId);
      const existing = await paymentRef.get();
      if (!existing.exists || existing.data().guardianId !== uid || !existing.data().installmentIds.includes(installmentId)) throw new HttpsError('aborted', 'La cuota está siendo procesada. Actualiza el portal.');
      payment = existing.data();
      if (payment.checkoutUrl && payment.mercadoPagoOrderId) return { paymentId, checkoutUrl: payment.checkoutUrl };
    }
  }
  try {
    const order = await createProviderOrder({ ...payment, id: paymentId, guardianEmail: (await getAuth().getUser(uid)).email }, token, publicSiteUrl.value());
    await db.runTransaction(async (transaction) => {
      const fresh = await transaction.get(paymentRef);
      if (!fresh.exists || fresh.data().status === 'paid') return;
      transaction.update(paymentRef, { mercadoPagoOrderId: order.id, checkoutUrl: order.checkout_url, status: 'processing', updatedAt: FieldValue.serverTimestamp() });
    });
    return { paymentId, checkoutUrl: order.checkout_url };
  } catch (error) {
    await db.runTransaction(async (transaction) => {
      const fresh = await transaction.get(paymentRef);
      if (fresh.exists && fresh.data().status !== 'paid') {
        transaction.update(paymentRef, { status: 'processing', orderCreationNeedsReview: true, lastOrderAttemptAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      }
    });
    throw error;
  }
}

export const createPaymentOrder = onCall({ secrets: [mercadoPagoAccessToken] }, async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request);
  const installmentId = cleanText(request.data?.installmentId, 'Mensualidad', 140);
  const result = await createOrReusePayment({ uid: user.uid, installmentId, token: mercadoPagoAccessToken.value() });
  return { paymentId: result.paymentId, checkoutUrl: result.checkoutUrl };
});

export const getPaymentStatus = onCall({ secrets: [mercadoPagoAccessToken] }, async (request) => {
  const user = requireAuth(request);
  const paymentId = cleanText(request.data?.paymentId, 'Pago', 100);
  const ref = db.collection(COLLECTIONS.payments).doc(paymentId);
  const snapshot = await ref.get();
  if (!snapshot.exists || snapshot.data().guardianId !== user.uid) throw new HttpsError('not-found', 'Pago no encontrado.');
  const payment = snapshot.data();
  if (payment.provider === 'demo') {
    return { paymentId, status: payment.status, amount: payment.amount, concept: payment.concept, transactionId: payment.id, paymentType: 'demo', demo: true };
  }
  if (payment.provider === 'manual') {
    return { paymentId, status: payment.status, amount: payment.amount, concept: payment.concept, transactionId: payment.manualReference || paymentId, paymentType: 'manual', manual: true };
  }
  if (realPaymentsEnabled.value() && payment.mercadoPagoOrderId && payment.status !== 'paid') {
    try {
      const order = await callMercadoPago(`/v1/orders/${encodeURIComponent(payment.mercadoPagoOrderId)}`, { token: mercadoPagoAccessToken.value() });
      await syncOrder(snapshot, order);
      const updated = await ref.get();
      return { paymentId, status: updated.data().status, amount: updated.data().amount, concept: updated.data().concept, transactionId: updated.data().transactionId, paymentType: 'mercado_pago', demo: false };
    } catch (error) {
      logger.warn('Order status lookup failed; preserving stored state', { paymentId, code: error.code });
    }
  }
  return { paymentId, status: payment.status, amount: payment.amount, concept: payment.concept, transactionId: payment.transactionId || null, paymentType: payment.paymentType || 'pending', demo: false };
});

export const downloadReceipt = onCall(async (request) => {
  const user = requireAuth(request);
  const paymentId = cleanText(request.data?.paymentId, 'Pago', 100);
  const snapshot = await db.collection(COLLECTIONS.payments).doc(paymentId).get();
  if (!snapshot.exists || (snapshot.data().guardianId !== user.uid && user.token.admin !== true)) throw new HttpsError('not-found', 'Comprobante no encontrado.');
  const payment = snapshot.data();
  if (payment.status !== 'paid') throw new HttpsError('failed-precondition', 'El comprobante estará disponible después de confirmar el pago.');
  const [studentSnapshot, guardianSnapshot, enrollmentSnapshot] = await Promise.all([
    db.collection(COLLECTIONS.students).doc(payment.studentId).get(),
    db.collection(COLLECTIONS.guardians).doc(payment.guardianId).get(),
    db.collection(COLLECTIONS.enrollments).doc(payment.enrollmentId).get(),
  ]);
  if (!studentSnapshot.exists || !guardianSnapshot.exists || !enrollmentSnapshot.exists) throw new HttpsError('data-loss', 'Información del comprobante incompleta.');
  const receiptId = payment.receiptId || `PREUC-${paymentId.slice(0, 10).toUpperCase()}`;
  if (!payment.receiptId) await snapshot.ref.update({ receiptId, updatedAt: FieldValue.serverTimestamp() });
  const enrollment = enrollmentSnapshot.data();
  const snapshotData = payment.priceSnapshot || enrollment.priceSnapshot || {};
  const courseLines = (snapshotData.courseLines || snapshotData.courses || []).map((course) => ({ name: course.name, price: course.annualPrice ?? course.price ?? 0 }));
  const pdfBase64 = buildReceiptPdf({
    receiptId,
    studentName: studentSnapshot.data().fullName,
    guardianName: guardianSnapshot.data().fullName,
    academicYear: payment.academicYear || enrollment.academicYear,
    courseLines,
    arancel: snapshotData.subtotal || 0,
    enrollmentAmount: snapshotData.enrollmentAmount || 0,
    discounts: snapshotData.discounts || 0,
    total: payment.amount,
    paidAt: payment.paidAt?.toDate?.().toLocaleString('es-CL') || payment.manualPaidAt || new Date().toLocaleString('es-CL'),
    transactionId: payment.manualReference || payment.transactionId || payment.mercadoPagoOrderId || paymentId,
    paymentType: payment.paymentType || payment.provider || 'pendiente',
    paymentMethod: payment.paymentMethod || (payment.provider === 'demo' ? 'Pago DEMO' : payment.provider === 'manual' ? 'Pago manual' : 'Mercado Pago'),
    status: 'Pagado',
  });
  return { receiptId, pdfBase64 };
});

export const getPortalData = onCall(async (request) => {
  const user = requireAuth(request);
  const uid = user.uid;
  const guardianSnapshot = await db.collection(COLLECTIONS.guardians).doc(uid).get();
  if (!guardianSnapshot.exists) throw new HttpsError('failed-precondition', 'Completa primero tu perfil de responsable.');
  const [studentsSnapshot, enrollmentsSnapshot, installmentsSnapshot, paymentsSnapshot] = await Promise.all([
    db.collection(COLLECTIONS.students).where('guardianIds', 'array-contains', uid).get(),
    db.collection(COLLECTIONS.enrollments).where('guardianId', '==', uid).get(),
    db.collection(COLLECTIONS.installments).where('guardianId', '==', uid).get(),
    db.collection(COLLECTIONS.payments).where('guardianId', '==', uid).orderBy('createdAt', 'desc').limit(100).get(),
  ]);
  const students = studentsSnapshot.docs.map((doc) => publicData(doc.id, doc.data()));
  const result = {
    guardian: guardianSnapshot.data(),
    students,
    enrollments: enrollmentsSnapshot.docs.map((doc) => publicData(doc.id, doc.data())),
    installments: installmentsSnapshot.docs.map((doc) => publicData(doc.id, doc.data())),
    payments: paymentsSnapshot.docs.map((doc) => publicData(doc.id, doc.data())),
    isAdmin: user.token.admin === true,
  };
  if (result.isAdmin) result.admin = await adminOverview();
  return result;
});

async function adminOverview() {
  const [guardians, students, enrollments, payments, courses, promotions, exemptions] = await Promise.all([
    db.collection(COLLECTIONS.guardians).limit(200).get(),
    db.collection(COLLECTIONS.students).limit(300).get(),
    db.collection(COLLECTIONS.enrollments).limit(300).get(),
    db.collection(COLLECTIONS.payments).orderBy('createdAt', 'desc').limit(300).get(),
    db.collection(COLLECTIONS.courses).limit(100).get(),
    db.collection(COLLECTIONS.promotions).limit(100).get(),
    db.collection(COLLECTIONS.exemptions).limit(100).get(),
  ]);
  return {
    guardians: guardians.docs.map((doc) => publicData(doc.id, doc.data())),
    students: students.docs.map((doc) => publicData(doc.id, doc.data())),
    enrollments: enrollments.docs.map((doc) => publicData(doc.id, doc.data())),
    payments: payments.docs.map((doc) => publicData(doc.id, doc.data())),
    courses: courses.docs.map((doc) => publicData(doc.id, doc.data())),
    promotions: promotions.docs.map((doc) => publicData(doc.id, doc.data())),
    exemptions: exemptions.docs.map((doc) => publicData(doc.id, doc.data())),
  };
}

export const adminUpsertPlan = onCall(async (request) => {
  requireAuth(request, { admin: true });
  const id = cleanText(request.data?.planId, 'ID del plan', 80);
  const name = cleanText(request.data?.name, 'Nombre del plan', 100);
  const description = cleanText(request.data?.description, 'Descripción', 400);
  const enrollmentAmount = request.data?.enrollmentAmount;
  const monthlyAmount = request.data?.monthlyAmount;
  const startDate = request.data?.startDate;
  if (!Number.isSafeInteger(enrollmentAmount) || enrollmentAmount <= 0 || !Number.isSafeInteger(monthlyAmount) || monthlyAmount <= 0 || !isDate(startDate)) throw new HttpsError('invalid-argument', 'Define montos enteros positivos en CLP y fecha de inicio válida.');
  const ref = db.collection(COLLECTIONS.plans).doc(id);
  const previous = await ref.get();
  const defaults = PLAN_DEFAULTS.find((plan) => plan.id === id);
  const installments = previous.exists ? previous.data().installments : defaults?.installments;
  if (!installments) throw new HttpsError('invalid-argument', 'Para un nuevo plan, el equipo debe configurar el número de mensualidades desde una función administrativa revisada.');
  const plan = { name, description, durationMonths: previous.data()?.durationMonths || defaults?.durationMonths || installments + 1, enrollmentAmount, monthlyAmount, installments, active: request.data?.active === true, startDate, currency: 'CLP', updatedAt: FieldValue.serverTimestamp(), ...(previous.exists ? {} : { createdAt: FieldValue.serverTimestamp(), dueDays: [] }) };
  await ref.set(plan, { merge: true });
  return { planId: id };
});

export const adminSearch = onCall(async (request) => {
  requireAuth(request, { admin: true });
  const query = cleanText(request.data?.query, 'Búsqueda', 100);
  const collection = request.data?.collection;
  if (!['guardians', 'students'].includes(collection)) throw new HttpsError('invalid-argument', 'Colección de búsqueda inválida.');
  const snapshot = await db.collection(collection).limit(200).get();
  const normalized = query.toLowerCase();
  const records = snapshot.docs.map((doc) => publicData(doc.id, doc.data())).filter((item) => `${item.fullName || ''} ${item.firstNames || ''} ${item.lastNames || ''} ${item.rut || ''}`.toLowerCase().includes(normalized)).slice(0, 50);
  return { records };
});

export const mercadoPagoWebhook = onRequest({ secrets: [mercadoPagoAccessToken, mercadoPagoWebhookSecret], cors: false }, async (request, response) => {
  if (request.method !== 'POST') { response.set('Allow', 'POST').status(405).send('Method not allowed'); return; }
  const dataId = String(request.query['data.id'] || request.query.id || request.body?.data?.id || '').trim();
  const requestId = request.get('x-request-id');
  const signature = request.get('x-signature');
  const secret = mercadoPagoWebhookSecret.value();
  if (!verifyMercadoPagoSignature({ signature, requestId, dataId, secret })) { response.status(401).send('Invalid signature'); return; }
  if (!dataId || dataId.length > 120 || request.body?.type && !['order', 'orders', 'orders_v2'].includes(request.body.type)) { response.status(400).send('Invalid notification'); return; }
  const eventKey = createHash('sha256').update(`${requestId}:${dataId}`).digest('hex');
  const eventRef = db.collection(COLLECTIONS.webhookEvents).doc(eventKey);
  try {
    const event = await eventRef.get();
    if (event.exists && event.data().status === 'processed') { response.status(200).send('ok'); return; }
    await eventRef.set({ status: 'processing', receivedAt: FieldValue.serverTimestamp(), resourceId: dataId }, { merge: true });
    const order = await callMercadoPago(`/v1/orders/${encodeURIComponent(dataId)}`, { token: mercadoPagoAccessToken.value() });
    if (!order.external_reference || !/^preuc_[0-9a-f-]{36}$/i.test(order.external_reference)) {
      await eventRef.set({ status: 'ignored', processedAt: FieldValue.serverTimestamp() }, { merge: true });
      response.status(200).send('ignored');
      return;
    }
    const paymentId = order.external_reference.slice('preuc_'.length);
    const paymentSnapshot = await db.collection(COLLECTIONS.payments).doc(paymentId).get();
    if (!paymentSnapshot.exists) {
      await eventRef.set({ status: 'ignored', processedAt: FieldValue.serverTimestamp() }, { merge: true });
      response.status(200).send('ignored');
      return;
    }
    await syncOrder(paymentSnapshot, order, eventRef);
    response.status(200).send('ok');
  } catch (error) {
    logger.error('Mercado Pago webhook could not be processed', { code: error.code, requestId, dataId });
    response.status(500).send('Retry later');
  }
});

export const markOverdueInstallments = onSchedule({ schedule: 'every day 03:00', timeZone: 'America/Santiago' }, async () => {
  const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const today = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
  let cursor = null;
  let updatedCount = 0;
  while (true) {
    let query = db.collection(COLLECTIONS.installments)
      .where('status', '==', 'pending')
      .where('dueDate', '<', today)
      .orderBy('dueDate', 'asc')
      .limit(450);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    if (snapshot.empty) break;
    const batch = db.batch();
    snapshot.docs.forEach((document) => batch.update(document.ref, { status: 'overdue', updatedAt: FieldValue.serverTimestamp() }));
    await batch.commit();
    updatedCount += snapshot.size;
    cursor = snapshot.docs.at(-1);
    if (snapshot.size < 450) break;
  }
  logger.info('Overdue installments updated', { count: updatedCount, asOfDate: today });
});

// --- Flujo comercial anual (modelo único de compra) ---
async function getCatalogCourses() {
  const snapshot = await db.collection(COLLECTIONS.courses).get();
  const configured = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const merged = COURSE_DEFAULTS.map((fallback) => {
    const override = configured.find((course) => course.id === fallback.id);
    return override && validateCourse({ ...override, id: fallback.id }) ? { ...fallback, ...override } : fallback;
  });
  for (const course of configured) {
    if (!merged.some((item) => item.id === course.id) && validateCourse(course)) merged.push(course);
  }
  return merged;
}

async function getEnrollmentSettings() {
  const snapshot = await db.collection(COLLECTIONS.exemptions).doc('settings').get();
  if (!snapshot.exists) return { ...ENROLLMENT_DEFAULTS };
  const data = snapshot.data();
  return { amount: Number.isSafeInteger(data.amount) && data.amount >= 0 ? data.amount : ENROLLMENT_DEFAULTS.amount, active: data.active !== false, name: data.name || ENROLLMENT_DEFAULTS.name };
}

async function auditAdmin(user, action, targetId, before, after) {
  await db.collection(COLLECTIONS.auditLog).add({
    adminUid: user.uid,
    action,
    targetId,
    before: before || null,
    after: after || null,
    createdAt: FieldValue.serverTimestamp(),
  });
}

async function resolveAnnualQuote({ uid, studentId, academicYear, courseIds, promoCode }) {
  if (!Number.isInteger(academicYear) || academicYear < 2026 || academicYear > 2100) throw new HttpsError('invalid-argument', 'Año académico inválido.');
  if (!Array.isArray(courseIds) || courseIds.length === 0 || new Set(courseIds).size !== courseIds.length) throw new HttpsError('invalid-argument', 'Selecciona uno o varios cursos sin duplicados.');
  const studentSnapshot = await db.collection(COLLECTIONS.students).doc(studentId).get();
  if (!studentSnapshot.exists || !studentSnapshot.data().guardianIds?.includes(uid)) throw new HttpsError('permission-denied', 'El estudiante no pertenece a esta cuenta.');
  const courses = await getCatalogCourses();
  const activeCourses = courses.filter((course) => course.active);
  const selected = courseIds.map((id) => activeCourses.find((course) => course.id === id)).filter(Boolean);
  if (selected.length !== courseIds.length) throw new HttpsError('invalid-argument', 'Uno de los cursos no está disponible.');
  const existingSnapshot = await db.collection(COLLECTIONS.enrollments).where('studentId', '==', studentId).where('academicYear', '==', academicYear).limit(1).get();
  const existing = existingSnapshot.empty ? null : { id: existingSnapshot.docs[0].id, ...existingSnapshot.docs[0].data() };
  const existingCourseIds = existing?.courseIds || existing?.priceSnapshot?.courseIds || [];
  const newCourseIds = courseIds.filter((id) => !existingCourseIds.includes(id));
  if (existing && newCourseIds.length === 0) throw new HttpsError('failed-precondition', 'El estudiante ya tiene estos cursos contratados para el año académico seleccionado.');
  const selectedForCharge = existing ? selected.filter((course) => newCourseIds.includes(course.id)) : selected;
  const enrollmentSettings = await getEnrollmentSettings();
  const enrollmentRequired = enrollmentSettings.active && !existing?.enrollmentPaid && !existing?.enrollmentExempt;
  let discountAmount = 0;
  let discountPercent = 0;
  let promo = null;
  if (promoCode) {
    const code = String(promoCode).trim().toUpperCase();
    const promoSnapshot = await db.collection(COLLECTIONS.promotions).where('code', '==', code).limit(1).get();
    if (promoSnapshot.empty) throw new HttpsError('failed-precondition', 'El código promocional no existe.');
    promo = { id: promoSnapshot.docs[0].id, ...promoSnapshot.docs[0].data() };
    const validation = validatePromoCode(promo);
    if (!validation.valid) throw new HttpsError('failed-precondition', `Código no disponible: ${validation.reason}.`);
    if (promo.academicYears?.length && !promo.academicYears.includes(academicYear)) throw new HttpsError('failed-precondition', 'El código no corresponde a este año académico.');
    if (promo.courseIds?.length && selectedForCharge.some((course) => !promo.courseIds.includes(course.id))) throw new HttpsError('failed-precondition', 'El código no corresponde a los cursos seleccionados.');
    if (promo.applyTo === 'enrollment' && enrollmentRequired) {
      if (promo.type === 'percent') discountPercent = promo.value;
      if (promo.type === 'fixed') discountAmount = promo.value;
    } else if (promo.applyTo === 'courses' || promo.applyTo === 'both') {
      if (promo.type === 'percent') discountPercent = promo.value;
      if (promo.type === 'fixed') discountAmount = promo.value;
    }
  }
  const quoted = calculateAnnualPurchase({
    courses: selectedForCharge,
    enrollmentAmount: enrollmentRequired ? enrollmentSettings.amount : 0,
    enrollmentRequired,
    enrollmentExempt: false,
    discountAmount,
    discountPercent,
  });
  return {
    student: { id: studentSnapshot.id, fullName: studentSnapshot.data().fullName, rut: studentSnapshot.data().rut },
    academicYear,
    existingEnrollmentId: existing?.id || null,
    enrollmentRequired,
    enrollmentExempt: Boolean(existing?.enrollmentExempt),
    enrollmentAmountSnapshot: enrollmentRequired ? enrollmentSettings.amount : 0,
    ...quoted,
    promo: promo ? { id: promo.id, code: promo.code, type: promo.type, value: promo.value, applyTo: promo.applyTo } : null,
  };
}

export const getAnnualCatalog = onCall(async (request) => {
  requireAuth(request);
  const courses = (await getCatalogCourses()).filter((course) => course.active).sort((a, b) => a.order - b.order);
  const enrollment = await getEnrollmentSettings();
  return { courses, enrollment, demoPaymentsEnabled: demoPaymentsEnabled.value(), realPaymentsEnabled: realPaymentsEnabled.value() };
});

export const quoteAnnualPurchase = onCall(async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request);
  const data = request.data || {};
  return resolveAnnualQuote({ uid: user.uid, studentId: cleanText(data.studentId, 'Estudiante', 140), academicYear: Number(data.academicYear), courseIds: data.courseIds, promoCode: data.promoCode || '' });
});

export const createAnnualPurchase = onCall(async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request);
  if (request.data?.acceptedTerms !== true) throw new HttpsError('failed-precondition', 'Debes aceptar las condiciones de compra.');
  const quote = await resolveAnnualQuote({ uid: user.uid, studentId: cleanText(request.data?.studentId, 'Estudiante', 140), academicYear: Number(request.data?.academicYear), courseIds: request.data?.courseIds, promoCode: request.data?.promoCode || '' });
  const idempotencyKey = typeof request.data?.idempotencyKey === 'string' && request.data.idempotencyKey.length >= 16 && request.data.idempotencyKey.length <= 100 ? request.data.idempotencyKey : randomUUID();
  const existingPaymentSnapshot = await db.collection(COLLECTIONS.payments).where('guardianId', '==', user.uid).where('idempotencyKey', '==', idempotencyKey).limit(1).get();
  if (!existingPaymentSnapshot.empty) return { paymentId: existingPaymentSnapshot.docs[0].id, quote };
  const paymentId = randomUUID();
  const paymentRef = db.collection(COLLECTIONS.payments).doc(paymentId);
  const enrollmentRef = quote.existingEnrollmentId ? db.collection(COLLECTIONS.enrollments).doc(quote.existingEnrollmentId) : db.collection(COLLECTIONS.enrollments).doc();
  await db.runTransaction(async (transaction) => {
    const enrollmentSnapshot = quote.existingEnrollmentId ? await transaction.get(enrollmentRef) : null;
    if (enrollmentSnapshot?.exists && enrollmentSnapshot.data().guardianId !== user.uid) throw new HttpsError('permission-denied', 'Acceso denegado a la inscripción.');
    const courseIds = quote.existingEnrollmentId ? [...new Set([...(enrollmentSnapshot?.data().courseIds || []), ...quote.courses.map((course) => course.id)])] : quote.courses.map((course) => course.id);
    const priceSnapshot = {
      courseIds,
      courseLines: quote.courses.map((course) => ({ id: course.id, name: course.name, annualPrice: course.annualPrice })),
      subtotal: quote.subtotal,
      enrollmentAmount: quote.enrollmentAmount,
      discounts: quote.discount,
      total: quote.total,
      currency: 'CLP',
      promo: quote.promo,
      academicYear: quote.academicYear,
      createdAtSnapshot: FieldValue.serverTimestamp(),
    };
    if (quote.existingEnrollmentId) {
      transaction.update(enrollmentRef, { courseIds, priceSnapshot, status: 'pending_addition', updatedAt: FieldValue.serverTimestamp(), modificationHistory: FieldValue.arrayUnion({ type: 'additional_courses', courseIds: quote.courses.map((course) => course.id), total: quote.total, byUid: user.uid, at: FieldValue.serverTimestamp() }) });
    } else {
      transaction.create(enrollmentRef, { studentId: quote.student.id, guardianId: user.uid, academicYear: quote.academicYear, courseIds: quote.courses.map((course) => course.id), status: 'pending', enrollmentStatus: 'pending', enrollmentPaid: false, enrollmentExempt: quote.enrollmentExempt, priceSnapshot, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), modificationHistory: [{ type: 'initial_purchase', byUid: user.uid, at: FieldValue.serverTimestamp(), total: quote.total }] });
    }
    transaction.create(paymentRef, { enrollmentId: enrollmentRef.id, studentId: quote.student.id, guardianId: user.uid, academicYear: quote.academicYear, amount: quote.total, currency: 'CLP', status: 'pending', paymentType: 'pending', paymentMethod: null, provider: 'none', concept: 'Inscripción anual', items: quote.courses.map((course) => ({ title: course.name, amount: course.annualPrice })), priceSnapshot, idempotencyKey, receiptId: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  });
  return { paymentId, enrollmentId: enrollmentRef.id, quote };
});

export const createDemoPayment = onCall(async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request);
  if (!demoPaymentsEnabled.value()) throw new HttpsError('failed-precondition', 'Los pagos DEMO no están habilitados.');
  if (realPaymentsEnabled.value()) throw new HttpsError('failed-precondition', 'El entorno real está habilitado; no usar DEMO en esta configuración.');
  const paymentId = cleanText(request.data?.paymentId, 'Pago', 100);
  const result = demoPaymentStatus(request.data?.result);
  const ref = db.collection(COLLECTIONS.payments).doc(paymentId);
  const snapshot = await ref.get();
  if (!snapshot.exists || snapshot.data().guardianId !== user.uid) throw new HttpsError('not-found', 'Pago DEMO no encontrado.');
  if (snapshot.data().provider !== 'none') throw new HttpsError('failed-precondition', 'Esta operación no pertenece al proveedor DEMO.');
  if (snapshot.data().status === 'paid') return { status: 'paid', demo: true };
  const status = result === 'approved' ? 'paid' : result === 'pending' ? 'pending' : 'rejected';
  await db.runTransaction(async (transaction) => {
    const fresh = await transaction.get(ref);
    if (!fresh.exists) throw new HttpsError('not-found', 'Pago DEMO no encontrado.');
    transaction.update(ref, { status, paymentType: 'demo', paymentMethod: 'Pago DEMO', provider: 'demo', providerStatus: result, paidAt: status === 'paid' ? FieldValue.serverTimestamp() : null, updatedAt: FieldValue.serverTimestamp(), demo: true });
    if (status === 'paid') {
      transaction.update(db.collection(COLLECTIONS.enrollments).doc(fresh.data().enrollmentId), { status: 'active', enrollmentStatus: 'active', enrollmentPaid: true, paidAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    }
  });
  if (status === 'paid') {
    const promo = snapshot.data().priceSnapshot?.promo;
    if (promo?.id) await db.collection(COLLECTIONS.promotions).doc(promo.id).update({ usedCount: FieldValue.increment(1) });
  }
  return { status, demo: true };
});

export const registerManualPayment = onCall(async (request) => {
  const user = requireAuth(request, { admin: true });
  const paymentId = cleanText(request.data?.paymentId, 'Pago', 100);
  const amount = request.data?.amount;
  const paidAt = request.data?.paidAt;
  const method = cleanText(request.data?.method, 'Medio de pago', 80);
  const reference = cleanText(request.data?.reference, 'Referencia', 160, false);
  const observations = cleanText(request.data?.observations, 'Observaciones', 500, false);
  if (!Number.isSafeInteger(amount) || amount < 0 || !isValidDate(paidAt)) throw new HttpsError('invalid-argument', 'Monto o fecha de pago inválidos.');
  const ref = db.collection(COLLECTIONS.payments).doc(paymentId);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new HttpsError('not-found', 'Pago no encontrado.');
  await db.runTransaction(async (transaction) => {
    transaction.update(ref, { status: 'paid', paymentType: 'manual', paymentMethod: method, manualReference: reference || null, observations: observations || null, manualPaidAt: paidAt, paidAt: FieldValue.serverTimestamp(), manualRegisteredBy: user.uid, updatedAt: FieldValue.serverTimestamp() });
    transaction.update(db.collection(COLLECTIONS.enrollments).doc(snapshot.data().enrollmentId), { status: 'active', enrollmentStatus: 'active', enrollmentPaid: true, paidAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  });
  await auditAdmin(user, 'register_manual_payment', paymentId, { status: snapshot.data().status }, { status: 'paid', amount, method, reference, paidAt });
  return { paymentId, status: 'paid', manual: true };
});

export const adminUpsertCourse = onCall(async (request) => {
  const user = requireAuth(request, { admin: true });
  const id = cleanText(request.data?.id, 'Identificador', 80).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const course = { id, name: cleanText(request.data?.name, 'Nombre', 100), description: cleanText(request.data?.description, 'Descripción', 400), annualPrice: request.data?.annualPrice, active: request.data?.active === true, order: Number(request.data?.order), academicYear: request.data?.academicYear ? Number(request.data.academicYear) : null };
  if (!validateCourse(course) || !Number.isInteger(course.academicYear ?? 2027) && course.academicYear !== null) throw new HttpsError('invalid-argument', 'Datos de curso inválidos.');
  const ref = db.collection(COLLECTIONS.courses).doc(id);
  const previous = await ref.get();
  await ref.set({ ...course, updatedAt: FieldValue.serverTimestamp(), ...(previous.exists ? {} : { createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
  await auditAdmin(user, 'upsert_course', id, previous.exists ? previous.data() : null, course);
  return { id };
});

export const adminUpsertPromotion = onCall(async (request) => {
  const user = requireAuth(request, { admin: true });
  const code = cleanText(request.data?.code, 'Código', 40).toUpperCase();
  const promo = { code, active: request.data?.active === true, type: request.data?.type, value: Number(request.data?.value), applyTo: request.data?.applyTo || 'courses', validFrom: request.data?.validFrom || null, validUntil: request.data?.validUntil || null, maxUses: request.data?.maxUses ? Number(request.data.maxUses) : null, usedCount: 0, courseIds: Array.isArray(request.data?.courseIds) ? request.data.courseIds : [], academicYears: Array.isArray(request.data?.academicYears) ? request.data.academicYears.map(Number).filter(Number.isInteger) : [], combineWithOthers: request.data?.combineWithOthers === true };
  const ref = db.collection(COLLECTIONS.promotions).doc(code);
  const previous = await ref.get();
  if (!['percent', 'fixed'].includes(promo.type) || !Number.isSafeInteger(promo.value) || promo.value < 1) throw new HttpsError('invalid-argument', 'Tipo o valor de promoción inválido.');
  if (promo.type === 'percent' && promo.value > 100) throw new HttpsError('invalid-argument', 'El porcentaje no puede superar 100%.');
  if (promo.validFrom && !isValidDate(promo.validFrom)) throw new HttpsError('invalid-argument', 'Fecha de inicio inválida.');
  if (promo.validUntil && !isValidDate(promo.validUntil)) throw new HttpsError('invalid-argument', 'Fecha de término inválida.');
  await ref.set({ ...promo, usedCount: previous.exists ? previous.data().usedCount || 0 : 0, updatedAt: FieldValue.serverTimestamp(), ...(previous.exists ? {} : { createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
  await auditAdmin(user, 'upsert_promotion', code, previous.exists ? previous.data() : null, promo);
  return { code };
});

export const adminExemptEnrollment = onCall(async (request) => {
  const user = requireAuth(request, { admin: true });
  const enrollmentId = cleanText(request.data?.enrollmentId, 'Matrícula', 100);
  const reason = cleanText(request.data?.reason, 'Motivo', 500);
  const ref = db.collection(COLLECTIONS.enrollments).doc(enrollmentId);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new HttpsError('not-found', 'Matrícula no encontrada.');
  await db.runTransaction(async (transaction) => {
    transaction.update(ref, { enrollmentExempt: true, enrollmentExemptionReason: reason, enrollmentExemptedBy: user.uid, enrollmentExemptedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    transaction.create(db.collection(COLLECTIONS.exemptions).doc(), { enrollmentId, studentId: snapshot.data().studentId, guardianId: snapshot.data().guardianId, academicYear: snapshot.data().academicYear, reason, adminUid: user.uid, createdAt: FieldValue.serverTimestamp() });
  });
  await auditAdmin(user, 'exempt_enrollment', enrollmentId, { enrollmentExempt: snapshot.data().enrollmentExempt || false }, { enrollmentExempt: true, reason });
  return { enrollmentId, exempt: true };
});

export const createAnnualMercadoPagoPayment = onCall({ secrets: [mercadoPagoAccessToken] }, async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request);
  if (!realPaymentsEnabled.value()) throw new HttpsError('failed-precondition', 'Mercado Pago real está deshabilitado. Usa el modo DEMO hasta autorización expresa.');
  if (demoPaymentsEnabled.value()) throw new HttpsError('failed-precondition', 'No mezcles DEMO y pagos reales; desactiva DEMO antes de habilitar Mercado Pago.');
  const paymentId = cleanText(request.data?.paymentId, 'Pago', 100);
  const ref = db.collection(COLLECTIONS.payments).doc(paymentId);
  const snapshot = await ref.get();
  if (!snapshot.exists || snapshot.data().guardianId !== user.uid) throw new HttpsError('not-found', 'Pago no encontrado.');
  const payment = snapshot.data();
  if (payment.status === 'paid') throw new HttpsError('failed-precondition', 'Este pago ya fue confirmado.');
  if (payment.provider === 'demo') throw new HttpsError('failed-precondition', 'No convertir una operación DEMO en pago real.');
  if (payment.mercadoPagoOrderId && payment.checkoutUrl) return { paymentId, checkoutUrl: payment.checkoutUrl };
  const guardian = await db.collection(COLLECTIONS.guardians).doc(user.uid).get();
  if (!guardian.exists) throw new HttpsError('failed-precondition', 'Completa primero tu perfil de responsable.');
  const paymentForProvider = { id: paymentId, amount: payment.amount, externalReference: `preuc_${paymentId}`, concept: payment.concept, guardianEmail: guardian.data().email, items: (payment.priceSnapshot?.courseLines || []).map((course) => ({ title: course.name, amount: course.annualPrice })) };
  if (!paymentForProvider.items.length) paymentForProvider.items = [{ title: 'Inscripción anual PREUC · C', amount: payment.amount }];
  const order = await createProviderOrder(paymentForProvider, mercadoPagoAccessToken.value(), publicSiteUrl.value());
  await ref.update({ provider: 'mercado_pago', paymentType: 'mercado_pago', mercadoPagoOrderId: order.id, checkoutUrl: order.checkout_url, status: 'processing', updatedAt: FieldValue.serverTimestamp() });
  return { paymentId, checkoutUrl: order.checkout_url };
});

export const createAnnualStudent = onCall(async (request) => {
  requirePortalEnabled();
  const user = requireAuth(request);
  const data = request.data || {};
  const rut = normalizeRut(data.rut || '');
  if (!isValidRut(rut)) throw new HttpsError('invalid-argument', 'El RUT del alumno no es válido.');
  const firstNames = cleanText(data.firstNames, 'Nombres', 100);
  const lastNames = cleanText(data.lastNames, 'Apellidos', 100);
  const birthDate = data.birthDate;
  if (birthDate && !isValidDate(birthDate)) throw new HttpsError('invalid-argument', 'Fecha de nacimiento inválida.');
  const guardianSnapshot = await db.collection(COLLECTIONS.guardians).doc(user.uid).get();
  if (!guardianSnapshot.exists) throw new HttpsError('failed-precondition', 'Completa primero tu perfil de responsable.');
  const rutHash = createHash('sha256').update(rut).digest('hex');
  const rutRef = db.collection(COLLECTIONS.rutIndex).doc(rutHash);
  let studentId;
  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(rutRef);
    if (existing.exists) {
      studentId = existing.data().studentId;
      const studentRef = db.collection(COLLECTIONS.students).doc(studentId);
      const student = await transaction.get(studentRef);
      if (!student.exists) throw new HttpsError('data-loss', 'Índice de estudiante inconsistente.');
      if (!student.data().guardianIds?.includes(user.uid)) throw new HttpsError('already-exists', 'Este RUT ya está asociado a otro apoderado.');
      return;
    }
    const studentRef = db.collection(COLLECTIONS.students).doc();
    studentId = studentRef.id;
    transaction.create(rutRef, { studentId, createdAt: FieldValue.serverTimestamp() });
    transaction.create(studentRef, { rut, firstNames, lastNames, fullName: `${firstNames} ${lastNames}`, birthDate: birthDate || null, email: typeof data.email === 'string' ? data.email.trim().toLowerCase() : '', phone: typeof data.phone === 'string' ? data.phone.trim() : '', address: typeof data.address === 'string' ? data.address.trim() : '', academicData: { school: data.school ? String(data.school).trim() : '', grade: data.grade ? String(data.grade).trim() : '', graduationYear: Number.isInteger(Number(data.graduationYear)) ? Number(data.graduationYear) : null, program: data.program ? String(data.program).trim() : '' }, guardianIds: [user.uid], status: 'active', intranetUid: null, intranetProjectId: null, intranetLinkedAt: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  });
  return { studentId };
});
