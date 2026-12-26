import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import {
  calculateAnnualPurchase,
  COURSE_DEFAULTS,
  demoPaymentStatus,
  ENROLLMENT_DEFAULTS,
  buildReceiptPdf,
  isValidDate,
  isValidRut,
  normalizeRut,
  paymentStatusFromOrder,
  uniqueCourseIds,
  validateCourse,
  validatePromoCode,
  verifyMercadoPagoSignature,
} from './domain.js';

test('validates Chilean RUT and normalization', () => {
  assert.equal(isValidRut('12.345.678-5'), true);
  assert.equal(isValidRut('12.345.678-4'), false);
  assert.equal(normalizeRut('1.234-k'), '1234K');
});

test('defines the three definitive annual courses and enrollment', () => {
  assert.deepEqual(COURSE_DEFAULTS.map((course) => [course.id, course.annualPrice]), [
    ['lenguaje', 700000], ['matematicas-m1', 550000], ['matematicas-m2', 550000],
  ]);
  assert.equal(ENROLLMENT_DEFAULTS.amount, 100000);
  assert.equal(COURSE_DEFAULTS.every(validateCourse), true);
});

test('sums all course combinations and applies one annual enrollment', () => {
  const leng = COURSE_DEFAULTS[0];
  const m1 = COURSE_DEFAULTS[1];
  const m2 = COURSE_DEFAULTS[2];
  assert.equal(calculateAnnualPurchase({ courses: [leng, m1], enrollmentAmount: 100000 }).total, 1350000);
  assert.equal(calculateAnnualPurchase({ courses: [leng, m2], enrollmentAmount: 100000 }).total, 1350000);
  assert.equal(calculateAnnualPurchase({ courses: [leng, m1, m2], enrollmentAmount: 100000 }).total, 1900000);
  assert.equal(calculateAnnualPurchase({ courses: [m1, m2], enrollmentAmount: 100000 }).total, 1200000);
  assert.equal(calculateAnnualPurchase({ courses: [leng], enrollmentAmount: 100000 }).subtotal, 700000);
});

test('exempts one enrollment but never duplicates courses or discounts below zero', () => {
  const purchase = calculateAnnualPurchase({ courses: [COURSE_DEFAULTS[0], COURSE_DEFAULTS[1]], enrollmentAmount: 100000, enrollmentExempt: true });
  assert.equal(purchase.enrollmentAmount, 0);
  assert.equal(purchase.total, 1250000);
  assert.equal(uniqueCourseIds(['lenguaje', 'matematicas-m1']), true);
  assert.equal(uniqueCourseIds(['lenguaje', 'lenguaje']), false);
  assert.throws(() => calculateAnnualPurchase({ courses: [COURSE_DEFAULTS[0], COURSE_DEFAULTS[0]], enrollmentAmount: 100000 }));
  const capped = calculateAnnualPurchase({ courses: [COURSE_DEFAULTS[0]], enrollmentAmount: 100000, discountAmount: 990000 });
  assert.equal(capped.total, 0);
});

test('validates and classifies promotional codes', () => {
  const active = { active: true, type: 'percent', value: 10, validFrom: '2026-01-01', validUntil: '2027-12-31', maxUses: 5, usedCount: 2 };
  assert.equal(validatePromoCode(active, new Date('2026-12-19T12:00:00Z')).valid, true);
  assert.equal(validatePromoCode({ ...active, validUntil: '2026-01-01' }, new Date('2026-12-19T12:00:00Z')).reason, 'expired');
  assert.equal(validatePromoCode({ ...active, maxUses: 2, usedCount: 2 }, new Date('2026-12-19T12:00:00Z')).reason, 'exhausted');
  assert.equal(validatePromoCode({ ...active, active: false }, new Date('2026-12-19T12:00:00Z')).reason, 'inactive');
});

test('accepts only real ISO calendar dates', () => {
  assert.equal(isValidDate('2027-02-28'), true);
  assert.equal(isValidDate('2027-02-29'), false);
  assert.equal(isValidDate('2028-02-29'), true);
});

test('maps Mercado Pago order states only to confirmed internal states', () => {
  assert.equal(paymentStatusFromOrder({ status: 'processed', status_detail: 'accredited' }), 'paid');
  assert.equal(paymentStatusFromOrder({ status: 'processed', status_detail: 'partially_refunded' }), 'processing');
  assert.equal(paymentStatusFromOrder({ status: 'failed' }), 'rejected');
  assert.equal(paymentStatusFromOrder({ status: 'canceled' }), 'cancelled');
  assert.equal(paymentStatusFromOrder({ status: 'refunded' }), 'refunded');
});

test('demo and real operations use separate explicit states', () => {
  assert.equal(demoPaymentStatus('approved'), 'approved');
  assert.equal(demoPaymentStatus('pending'), 'pending');
  assert.equal(demoPaymentStatus('rejected'), 'rejected');
  assert.equal(demoPaymentStatus('paid'), 'rejected');
});

test('verifies Mercado Pago webhook HMAC using request id and resource id', () => {
  const secret = 'test-secret';
  const requestId = randomUUID();
  const dataId = 'abc123';
  const ts = '1704908010';
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac('sha256', secret).update(manifest).digest('hex');
  assert.equal(verifyMercadoPagoSignature({ signature: `ts=${ts},v1=${v1}`, requestId, dataId, secret }), true);
  assert.equal(verifyMercadoPagoSignature({ signature: `ts=${ts},v1=${v1}`, requestId, dataId: 'other', secret }), false);
});

test('generates an internal PDF containing annual purchase and payment details', () => {
  const encoded = buildReceiptPdf({ receiptId: 'PREUC-TEST', studentName: 'Alumno Test', guardianName: 'Responsable Test', academicYear: 2027, courseLines: [{ name: 'Lenguaje', price: 700000 }], arancel: 700000, enrollmentAmount: 100000, discounts: 0, total: 800000, paidAt: '2026-12-19', transactionId: 'demo-123', paymentType: 'demo', paymentMethod: 'Demo', status: 'paid' });
  const pdf = Buffer.from(encoded, 'base64').toString('utf8');
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /COMPROBANTE INTERNO DE PAGO/);
  assert.match(pdf, /A\?o acad\?mico: 2027/);
  assert.match(pdf, /no es boleta ni factura del SII/);
});
