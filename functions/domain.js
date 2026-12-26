import { createHmac, timingSafeEqual } from 'node:crypto';

export const COURSE_DEFAULTS = Object.freeze([
  { id: 'lenguaje', name: 'Lenguaje', description: 'Curso anual de preparación PAES de Lenguaje.', annualPrice: 700000, active: true, order: 1, academicYear: null },
  { id: 'matematicas-m1', name: 'Matemáticas M1', description: 'Curso anual de preparación PAES de Matemáticas M1.', annualPrice: 550000, active: true, order: 2, academicYear: null },
  { id: 'matematicas-m2', name: 'Matemáticas M2', description: 'Curso anual de preparación PAES de Matemáticas M2.', annualPrice: 550000, active: true, order: 3, academicYear: null },
]);

export const ENROLLMENT_DEFAULTS = Object.freeze({ amount: 100000, active: true, name: 'Matrícula anual' });
export const PLAN_DEFAULTS = Object.freeze([
  { id: 'plan-semestral-legado', name: 'Plan legado semestral', durationMonths: 6, installments: 5, active: false, enrollmentAmount: null, monthlyAmount: null, startDate: null },
  { id: 'plan-anual-legado', name: 'Plan legado anual', durationMonths: 11, installments: 10, active: false, enrollmentAmount: null, monthlyAmount: null, startDate: null },
]);

export function normalizeRut(value = '') {
  return String(value).replace(/[^0-9kK]/g, '').toUpperCase();
}

export function isValidRut(value = '') {
  const rut = normalizeRut(value);
  if (!/^\d{7,8}[0-9K]$/.test(rut)) return false;
  const body = rut.slice(0, -1);
  let sum = 0;
  let multiplier = 2;
  for (let index = body.length - 1; index >= 0; index -= 1) {
    sum += Number(body[index]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }
  const remainder = 11 - (sum % 11);
  const expected = remainder === 11 ? '0' : remainder === 10 ? 'K' : String(remainder);
  return expected === rut.at(-1);
}

export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateCourse(course) {
  return Boolean(course && typeof course.id === 'string' && typeof course.name === 'string' && course.name.trim() &&
    typeof course.description === 'string' && Number.isSafeInteger(course.annualPrice) && course.annualPrice > 0 &&
    typeof course.active === 'boolean' && Number.isInteger(course.order));
}

export function uniqueCourseIds(courseIds) {
  return Array.isArray(courseIds) && courseIds.length > 0 && courseIds.length === new Set(courseIds).size;
}

export function calculateAnnualPurchase({ courses, enrollmentAmount, enrollmentRequired = true, enrollmentExempt = false, discountAmount = 0, discountPercent = 0 }) {
  if (!Array.isArray(courses) || courses.length === 0) throw new TypeError('Debes seleccionar al menos un curso.');
  const courseSnapshot = courses.map((course) => ({ id: course.id, name: course.name, annualPrice: course.annualPrice }));
  if (courseSnapshot.some((course) => !Number.isSafeInteger(course.annualPrice) || course.annualPrice <= 0)) throw new TypeError('Precio anual inválido.');
  if (courseSnapshot.some((course, index) => courseSnapshot.findIndex((candidate) => candidate.id === course.id) !== index)) throw new TypeError('No se permiten cursos duplicados.');
  const subtotal = courseSnapshot.reduce((sum, course) => sum + course.annualPrice, 0);
  if (!Number.isSafeInteger(enrollmentAmount) || enrollmentAmount < 0) throw new TypeError('Monto de matrícula inválido.');
  if (!Number.isSafeInteger(discountAmount) || discountAmount < 0) throw new TypeError('Descuento fijo inválido.');
  if (!Number.isSafeInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) throw new TypeError('Porcentaje de descuento inválido.');
  const appliedEnrollment = enrollmentRequired && !enrollmentExempt ? enrollmentAmount : 0;
  const percentDiscount = Math.floor((subtotal * discountPercent) / 100);
  const discount = Math.min(subtotal + appliedEnrollment, percentDiscount + discountAmount);
  const total = subtotal + appliedEnrollment - discount;
  return {
    courses: courseSnapshot,
    subtotal,
    enrollmentAmount: appliedEnrollment,
    enrollmentExemption: enrollmentRequired && enrollmentExempt,
    discount,
    percentDiscount,
    fixedDiscount: discountAmount,
    discountPercent,
    total,
  };
}

export function validatePromoCode(promo, now = new Date()) {
  if (!promo || promo.active !== true) return { valid: false, reason: 'inactive' };
  const today = now.toISOString().slice(0, 10);
  if (promo.validFrom && today < promo.validFrom) return { valid: false, reason: 'not_started' };
  if (promo.validUntil && today > promo.validUntil) return { valid: false, reason: 'expired' };
  if (Number.isSafeInteger(promo.maxUses) && promo.maxUses <= (promo.usedCount || 0)) return { valid: false, reason: 'exhausted' };
  if (promo.type === 'percent' && (!Number.isSafeInteger(promo.value) || promo.value < 1 || promo.value > 100)) return { valid: false, reason: 'invalid' };
  if (promo.type === 'fixed' && (!Number.isSafeInteger(promo.value) || promo.value < 1)) return { valid: false, reason: 'invalid' };
  if (promo.combineWithOthers === false && (promo.scope && promo.scope.length > 0)) return { valid: true, reason: 'ok' };
  return { valid: true, reason: 'ok' };
}

export function paymentStatusFromOrder(order) {
  if (order?.status === 'processed' && order?.status_detail === 'accredited') return 'paid';
  if (order?.status === 'failed') return 'rejected';
  if (order?.status === 'expired' || order?.status === 'canceled' || order?.status === 'cancelled') return 'cancelled';
  if (order?.status === 'refunded') return 'refunded';
  return 'processing';
}

export function demoPaymentStatus(result) {
  return ['approved', 'pending', 'rejected'].includes(result) ? result : 'rejected';
}

export function verifyMercadoPagoSignature({ signature, requestId, dataId, secret }) {
  if (!signature || !requestId || !dataId || !secret) return false;
  const parts = Object.fromEntries(signature.split(',').map((part) => {
    const index = part.indexOf('=');
    return index === -1 ? ['', ''] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  }));
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${String(dataId).toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  const expected = createHmac('sha256', secret).update(manifest).digest();
  let received;
  try { received = Buffer.from(parts.v1, 'hex'); } catch { return false; }
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function buildReceiptPdf({ receiptId, studentName, guardianName, academicYear, courseLines, arancel, enrollmentAmount, discounts, total, paidAt, transactionId, paymentType, paymentMethod, status }) {
  const printable = (value) => String(value ?? '—').replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7E]/g, '?');
  const lines = [
    'PREUC C - COMPROBANTE INTERNO DE PAGO',
    `Comprobante: ${receiptId}`,
    `Fecha: ${paidAt}`,
    `Responsable: ${guardianName}`,
    `Alumno: ${studentName}`,
    `Año académico: ${academicYear}`,
    ...courseLines.map((line) => `Curso: ${line.name} - CLP ${line.price}`),
    `Arancel: CLP ${arancel}`,
    `Matricula: CLP ${enrollmentAmount}`,
    `Descuentos: CLP ${discounts}`,
    `Total: CLP ${total}`,
    `Medio: ${paymentMethod}`,
    `Tipo: ${paymentType}`,
    `Referencia: ${transactionId}`,
    `Estado: ${status}`,
    'Documento interno; no es boleta ni factura del SII.',
  ];
  const stream = `BT /F1 11 Tf 50 790 Td 16 TL ${lines.map((line, index) => `${index ? 'T* ' : ''}(${printable(line)}) Tj`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf).toString('base64');
}

export function buildInstallmentSchedule({ enrollmentAmount, monthlyAmount, count, dueDates }) {
  if (!Number.isSafeInteger(enrollmentAmount) || enrollmentAmount <= 0) throw new TypeError('Monto de matrícula inválido.');
  if (!Number.isSafeInteger(monthlyAmount) || monthlyAmount <= 0) throw new TypeError('Monto mensual inválido.');
  if (!Number.isSafeInteger(count) || count < 1 || count > 36) throw new TypeError('Cantidad inválida.');
  if (!Array.isArray(dueDates) || dueDates.length !== count || dueDates.some((date, index) => !isValidDate(date) || (index > 0 && date <= dueDates[index - 1]))) throw new TypeError('Vencimientos inválidos.');
  return [{ kind: 'enrollment', installmentNumber: 0, amount: enrollmentAmount, dueDate: dueDates[0], status: 'pending' }, ...dueDates.map((dueDate, index) => ({ kind: 'monthly', installmentNumber: index + 1, amount: monthlyAmount, dueDate, status: 'pending' }))];
}
