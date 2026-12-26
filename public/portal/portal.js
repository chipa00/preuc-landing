const FIREBASE_CONFIG = {
  apiKey: 'CONFIGURAR_DESDE_FIREBASE_CONSOLE',
  authDomain: 'preuc-c-landing.firebaseapp.com',
  projectId: 'preuc-c-landing',
  storageBucket: 'preuc-c-landing.firebasestorage.app',
  messagingSenderId: 'CONFIGURAR_DESDE_FIREBASE_CONSOLE',
  appId: 'CONFIGURAR_DESDE_FIREBASE_CONSOLE',
};
const PORTAL_ENABLED = false;
const REGION = 'us-central1';
const appRoot = document.querySelector('#app');
const signOutButton = document.querySelector('#sign-out');
const toast = document.querySelector('#toast');
let auth;
let functions;
let signedInUser;
let portalData;
let busy = false;

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const clp = (value) => Number(value || 0).toLocaleString('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const dateText = (value) => {
  if (!value) return '—';
  const date = value.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('es-CL', { dateStyle: 'medium' }).format(date);
};
const call = async (name, data = {}) => {
  const { httpsCallable } = await import('https://www.gstatic.com/firebasejs/12.6.0/firebase-functions.js');
  return (await httpsCallable(functions, name)(data)).data;
};
const showToast = (message) => {
  toast.textContent = message;
  toast.classList.add('show');
  window.setTimeout(() => toast.classList.remove('show'), 3200);
};
const formatError = (error) => ({
  'auth/email-already-in-use': 'Este correo ya tiene una cuenta. Inicia sesión o recupera tu contraseña.',
  'auth/invalid-email': 'Ingresa un correo electrónico válido.',
  'auth/weak-password': 'La contraseña debe tener al menos 8 caracteres.',
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/user-not-found': 'No encontramos una cuenta con ese correo.',
  'auth/too-many-requests': 'Demasiados intentos. Espera un momento antes de volver a intentarlo.',
  'functions/failed-precondition': error.message || 'Completa los requisitos antes de continuar.',
  'functions/permission-denied': 'No tienes permiso para realizar esta acción.',
  'functions/not-found': 'No encontramos la información solicitada.',
}[error.code] || error.message || 'Ocurrió un error inesperado. Inténtalo nuevamente.');
const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const cleanRut = (rut) => String(rut).replace(/[^0-9kK]/g, '').toUpperCase();
const validRut = (value) => {
  const rut = cleanRut(value);
  if (rut.length < 2) return false;
  const body = rut.slice(0, -1);
  let sum = 0;
  let multiplier = 2;
  for (let index = body.length - 1; index >= 0; index -= 1) {
    sum += Number(body[index]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }
  const remainder = 11 - (sum % 11);
  const checkDigit = remainder === 11 ? '0' : remainder === 10 ? 'K' : String(remainder);
  return checkDigit === rut.at(-1);
};
const fullName = (student) => `${student.firstNames || ''} ${student.lastNames || ''}`.trim();
const statusLabel = (status) => ({ pending: 'Pendiente', processing: 'En proceso', paid: 'Pagada', overdue: 'Vencida', rejected: 'Rechazada', cancelled: 'Cancelada', refunded: 'Reembolsada', draft: 'Borrador', active: 'Activa', enrollment_pending: 'Pago inicial pendiente' }[status] || status || '—');
const statusClass = (status) => status === 'paid' ? 'paid' : ['rejected', 'cancelled', 'refunded'].includes(status) ? 'rejected' : 'pending';

function renderAuth(mode = 'login', error = '') {
  signOutButton.hidden = true;
  const isRegister = mode === 'register';
  appRoot.innerHTML = `
    <div class="auth-layout">
      <section class="auth-aside"><span class="eyebrow">Comunidad PREUC · C</span><h1>Tu familia,<br>en buenas manos.</h1><p>Un espacio seguro para administrar matrículas y pagos, manteniendo separada la vida académica del estudiante.</p><ul><li>Alumnos bajo una misma cuenta</li><li>Compra anual única</li><li>Comprobantes descargables</li><li>Intranet académica independiente</li></ul></section>
      <section class="auth-card"><h2>${isRegister ? 'Crea tu cuenta' : 'Bienvenido/a'}</h2><p class="muted">${isRegister ? 'Registra la cuenta del apoderado o responsable de pago.' : 'Ingresa al portal privado de apoderados.'}</p>
        <div class="tabs"><button class="tab ${!isRegister ? 'active' : ''}" data-mode="login">Iniciar sesión</button><button class="tab ${isRegister ? 'active' : ''}" data-mode="register">Crear cuenta</button></div>
        ${error ? `<div class="notice error" role="alert">${escapeHtml(error)}</div>` : ''}
        <form id="auth-form"><div class="form-grid">
          ${isRegister ? `<div class="field full"><label for="guardian-name">Nombre completo</label><input id="guardian-name" name="fullName" autocomplete="name" minlength="3" required></div><div class="field full"><label for="guardian-rut">RUT del responsable</label><input id="guardian-rut" name="rut" autocomplete="off" placeholder="12.345.678-5" required></div><div class="field full"><label for="guardian-phone">Teléfono</label><input id="guardian-phone" name="phone" type="tel" autocomplete="tel" placeholder="+56 9 1234 5678" required></div>` : ''}
          <div class="field full"><label for="guardian-email">Correo electrónico</label><input id="guardian-email" name="email" type="email" autocomplete="email" required></div>
          <div class="field ${isRegister ? '' : 'full'}"><label for="guardian-password">Contraseña</label><input id="guardian-password" name="password" type="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" minlength="8" required></div>
          ${isRegister ? `<div class="field"><label for="confirm-password">Confirmar contraseña</label><input id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></div><div class="field full"><label class="consent"><input name="terms" type="checkbox" required><span>Acepto las <a href="/portal/condiciones.html" target="_blank" rel="noopener">condiciones de uso</a> y la <a href="/portal/privacidad.html" target="_blank" rel="noopener">política de privacidad</a> de PREUC · C. Los textos deben revisarse antes de publicar.</span></label></div>` : ''}
        </div><button class="button button-primary button-wide" type="submit">${isRegister ? 'Crear cuenta segura' : 'Ingresar al portal'}</button></form>
        ${!isRegister ? '<button id="forgot-password" class="text-button">¿Olvidaste tu contraseña?</button>' : ''}
        <div id="auth-note" aria-live="polite"></div>
      </section>
    </div>`;
  appRoot.querySelectorAll('[data-mode]').forEach((button) => button.addEventListener('click', () => renderAuth(button.dataset.mode)));
  appRoot.querySelector('#auth-form').addEventListener('submit', (event) => submitAuth(event, mode));
  appRoot.querySelector('#forgot-password')?.addEventListener('click', resetPassword);
}

async function submitAuth(event, mode) {
  event.preventDefault();
  if (busy) return;
  const form = event.currentTarget;
  const formData = new FormData(form);
  const email = String(formData.get('email')).trim().toLowerCase();
  const password = String(formData.get('password'));
  const note = document.querySelector('#auth-note');
  const submit = form.querySelector('[type="submit"]');
  if (!validEmail(email)) { note.innerHTML = '<div class="notice error">Ingresa un correo válido.</div>'; return; }
  submit.disabled = true;
  try {
    if (mode === 'register') {
      const rut = String(formData.get('rut')).trim();
      if (!validRut(rut)) throw new Error('El RUT ingresado no es válido.');
      if (password !== formData.get('confirmPassword')) throw new Error('Las contraseñas no coinciden.');
      if (password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
      const { createUserWithEmailAndPassword, updateProfile, sendEmailVerification } = await import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js');
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName: String(formData.get('fullName')).trim() });
      await call('ensureGuardian', { fullName: String(formData.get('fullName')).trim(), rut, phone: String(formData.get('phone')).trim(), acceptedTerms: true });
      await sendEmailVerification(credential.user);
      note.innerHTML = '<div class="notice success">Cuenta creada. Revisa tu correo y confirma la dirección antes de iniciar una matrícula.</div>';
    } else {
      const { signInWithEmailAndPassword } = await import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js');
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    note.innerHTML = `<div class="notice error" role="alert">${escapeHtml(formatError(error))}</div>`;
    submit.disabled = false;
  }
}

async function resetPassword() {
  const email = appRoot.querySelector('[name="email"]')?.value.trim().toLowerCase();
  const note = document.querySelector('#auth-note');
  if (!validEmail(email || '')) { note.innerHTML = '<div class="notice error">Escribe primero el correo de tu cuenta.</div>'; return; }
  try {
    const { sendPasswordResetEmail } = await import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js');
    await sendPasswordResetEmail(auth, email);
    note.innerHTML = '<div class="notice success">Si existe una cuenta asociada, recibirás un correo con los pasos para recuperar el acceso.</div>';
  } catch (error) { note.innerHTML = `<div class="notice error">${escapeHtml(formatError(error))}</div>`; }
}

function renderDashboard() {
  const guardian = portalData.guardian || {};
  const students = portalData.students || [];
  const installments = portalData.installments || [];
  const payments = portalData.payments || [];
  const pending = installments.filter((item) => ['pending', 'overdue', 'rejected', 'cancelled'].includes(item.status));
  signOutButton.hidden = false;
  appRoot.innerHTML = `
    <header class="dashboard-head"><div><span class="eyebrow dark">Portal privado</span><h1>Hola, ${escapeHtml(guardian.fullName || signedInUser.displayName || 'apoderado/a')}</h1><p>Administra aquí las matrículas y pagos de tus estudiantes.</p></div><button class="button button-primary" id="new-enrollment">+ Inscribir un alumno</button></header>
    ${!signedInUser.emailVerified ? '<div class="notice" role="status">Tu correo está pendiente de verificación. Confírmalo para inscribir alumnos o iniciar pagos. <button id="resend-verification" class="text-button">Reenviar correo</button> <button id="refresh-verification" class="text-button">Ya verifiqué, actualizar estado</button></div>' : ''}
    <section class="stats-grid"><div class="summary-card"><span>Alumnos asociados</span><strong>${students.length}</strong></div><div class="summary-card"><span>Compras pendientes</span><strong>${payments.filter((item) => ['pending', 'processing'].includes(item.status)).length}</strong></div><div class="summary-card"><span>Saldo pendiente</span><strong>${clp(payments.filter((item) => ['pending', 'processing'].includes(item.status)).reduce((sum, item) => sum + Number(item.amount || 0), 0))}</strong></div></section>
    <section class="panel"><div class="panel-head"><div><h2>Mis alumnos</h2><p class="muted">Cada alumno tiene una ficha propia asociada a tu cuenta responsable.</p></div></div>${students.length ? `<div class="student-list">${students.map((student) => studentCard(student, installments.filter((item) => item.studentId === student.id), portalData.enrollments || [])).join('')}</div>` : '<div class="empty-state">Aún no tienes alumnos asociados. Cuando los precios y fechas comerciales estén configurados, podrás iniciar una matrícula desde el botón superior.</div>'}</section>
    <section class="panel"><div class="panel-head"><div><h2>Historial de pagos</h2><p class="muted">Los pagos se confirman exclusivamente desde el backend.</p></div></div>${payments.length ? payments.map(paymentRow).join('') : '<div class="empty-state">Todavía no hay transacciones registradas.</div>'}</section>
    <section class="panel"><div class="panel-head"><div><h2>Perfil de responsable</h2><p class="muted">${escapeHtml(guardian.email || signedInUser.email || '')} · ${escapeHtml(guardian.phone || 'Teléfono no informado')}</p></div><button id="edit-phone" class="button button-quiet">Actualizar teléfono</button></div><p class="muted" style="font-size:12px">Para tu seguridad, el RUT y correo de acceso no se pueden editar desde este portal. La futura cuenta del alumno para la intranet será independiente.</p></section>
    ${portalData.isAdmin ? renderAdmin(portalData.admin || {}) : ''}`;
  document.querySelector('#new-enrollment').addEventListener('click', () => renderAnnualEnrollment());
  document.querySelector('#resend-verification')?.addEventListener('click', resendVerification);
  document.querySelector('#refresh-verification')?.addEventListener('click', refreshVerification);
  document.querySelector('#edit-phone').addEventListener('click', editPhone);
  appRoot.querySelectorAll('[data-pay]').forEach((button) => button.addEventListener('click', () => startPayment(button.dataset.pay)));
  appRoot.querySelectorAll('[data-receipt]').forEach((button) => button.addEventListener('click', () => downloadReceipt(button.dataset.receipt)));
  appRoot.querySelectorAll('[data-refresh-payment]').forEach((button) => button.addEventListener('click', () => refreshPayment(button.dataset.refreshPayment)));
  appRoot.querySelector('#edit-plans')?.addEventListener('click', editAnnualCourse);
  appRoot.querySelector('#edit-promotion')?.addEventListener('click', editAnnualPromotion);
  appRoot.querySelector('#manual-payment')?.addEventListener('click', registerManualPayment);
}

function studentCard(student, studentInstallments, enrollments) {
  const enrollment = enrollments.find((item) => item.studentId === student.id);
  const priceSnapshot = enrollment?.priceSnapshot || {};
  const courseNames = (enrollment?.courseIds || priceSnapshot.courseIds || []).map((id) => ({ lenguaje: 'Lenguaje', 'matematicas-m1': 'Matemáticas M1', 'matematicas-m2': 'Matemáticas M2' }[id] || id));
  return `<article class="student-card"><div class="student-head"><div><h3>${escapeHtml(fullName(student) || 'Alumno/a')}</h3><div class="student-meta"><span>RUT ${escapeHtml(student.rut || '—')}</span><span>Año ${escapeHtml(enrollment?.academicYear || 'sin inscripción')}</span><span>Ficha ${escapeHtml(student.id)}</span></div></div><span class="badge ${statusClass(enrollment?.status)}">${statusLabel(enrollment?.status || student.status)}</span></div>${enrollment ? `<p class="student-meta">Matrícula ${enrollment.enrollmentExempt ? 'exenta' : clp(priceSnapshot.enrollmentAmount || 0)} · Cursos: ${courseNames.map(escapeHtml).join(', ') || '—'} · Total ${clp(priceSnapshot.total || 0)}</p>` : '<p class="muted">Sin inscripción anual todavía.</p>'}</article>`;
}

function paymentRow(payment) {
  const student = (portalData.students || []).find((item) => item.id === payment.studentId);
  return `<div class="history-row"><div><strong>${escapeHtml(payment.concept || 'Pago')}</strong><div class="muted">${escapeHtml(fullName(student || {}))} · ${dateText(payment.createdAt)}</div><span class="badge ${statusClass(payment.status)}">${statusLabel(payment.status)}</span></div><div style="text-align:right"><strong>${clp(payment.amount)}</strong><br>${payment.status === 'paid' ? `<button class="button button-quiet pay-button" data-receipt="${escapeHtml(payment.id)}">Descargar comprobante</button>` : `<button class="button button-quiet pay-button" data-refresh-payment="${escapeHtml(payment.id)}">Consultar estado</button>`}</div></div>`;
}

function renderEnrollment() {
  if (!signedInUser.emailVerified) { showToast('Verifica tu correo antes de iniciar una matrícula.'); return; }
  appRoot.innerHTML = `<section class="panel"><div class="panel-head"><div><span class="eyebrow dark" id="enrollment-kicker">Inscripción guiada · paso 1 de 5</span><h2 id="enrollment-title">Datos personales del alumno</h2><p class="muted">La ficha académica es independiente de tu cuenta de apoderado.</p></div><button class="button button-quiet" id="back-dashboard">Volver al portal</button></div><div class="steps-line">${Array.from({ length: 5 }, (_, index) => `<span class="step-chip ${index === 0 ? 'active' : ''}" data-chip="${index}"></span>`).join('')}</div><form id="enrollment-form" novalidate>
    <div class="enrollment-stage" data-stage="0"><div class="form-grid"><div class="field"><label>Nombres</label><input name="firstNames" autocomplete="given-name" required maxlength="100"></div><div class="field"><label>Apellidos</label><input name="lastNames" autocomplete="family-name" required maxlength="100"></div><div class="field"><label>RUT del alumno</label><input name="rut" required maxlength="12" placeholder="12.345.678-5"></div><div class="field"><label>Fecha de nacimiento</label><input name="birthDate" type="date" required></div><div class="field"><label>Correo propio (opcional)</label><input name="email" type="email" placeholder="alumno@ejemplo.cl"></div><div class="field"><label>Teléfono (opcional)</label><input name="phone" type="tel"></div><div class="field full"><label>Dirección o comuna</label><input name="address" required maxlength="180" autocomplete="street-address"></div></div></div>
    <div class="enrollment-stage" data-stage="1" hidden><div class="form-grid"><div class="field full"><label>Establecimiento educacional</label><input name="school" required maxlength="140"></div><div class="field"><label>Curso o nivel actual</label><select name="grade" required><option value="">Selecciona…</option><option>1° medio</option><option>2° medio</option><option>3° medio</option><option>4° medio</option><option>Egresado/a</option><option>Otro</option></select></div><div class="field"><label>Año de egreso (si corresponde)</label><input name="graduationYear" type="number" min="2000" max="2100"></div><div class="field full"><label>Programa o modalidad</label><input name="program" required maxlength="120" placeholder="Por definir por PREUC · C"></div></div></div>
    <div class="enrollment-stage" data-stage="2" hidden><h3>Responsable de pago</h3><p class="muted">Estos datos se obtienen de tu cuenta y no se comparten con el acceso académico futuro del alumno.</p><div class="review-box" id="guardian-summary"></div></div>
    <div class="enrollment-stage" data-stage="3" hidden><div class="form-grid"><div class="field full"><label>Plan disponible</label><select name="planId" id="plan-select" required><option value="">Consultando planes…</option></select></div><div class="field full"><label>Fecha de inicio solicitada</label><input name="startDate" type="date" required></div><div id="installment-dates" class="form-grid full"></div></div><div id="plan-summary" class="notice">Los planes se habilitarán cuando PREUC · C defina precios y fechas.</div></div>
    <div class="enrollment-stage" data-stage="4" hidden><h3>Revisa antes de confirmar</h3><div id="enrollment-review" class="review-box" style="margin-top:14px"></div><div class="terms-box" style="margin-top:16px"><strong>Condiciones de matrícula (pendientes de revisión legal)</strong><br>El calendario se define por matrícula. No hay cobros automáticos; cada mensualidad se paga manualmente. El primer pago incluye matrícula y primera mensualidad. El estado se confirma desde el backend después de recibir confirmación válida del proveedor.</div><label class="consent" style="margin-top:14px"><input name="enrollmentTerms" type="checkbox" required><span>Declaro que los datos son correctos y acepto las condiciones de matrícula y tratamiento de datos presentadas.</span></label></div>
    <div style="display:flex;justify-content:space-between;gap:10px;margin-top:24px"><button type="button" class="button button-quiet" id="stage-back" hidden>Anterior</button><button type="button" class="button button-primary" id="stage-next">Continuar</button><button type="submit" class="button button-primary" id="stage-submit" hidden>Crear matrícula y continuar al pago</button></div></form></section>`;
  appRoot.querySelector('#back-dashboard').addEventListener('click', () => renderDashboard());
  loadPlans();
  const form = appRoot.querySelector('#enrollment-form');
  let currentStage = 0;
  const titles = ['Datos personales del alumno', 'Datos académicos', 'Datos del responsable', 'Selección del plan', 'Resumen y aceptación'];
  const showStage = (nextStage) => {
    currentStage = nextStage;
    form.querySelectorAll('[data-stage]').forEach((section) => { section.hidden = Number(section.dataset.stage) !== currentStage; });
    form.querySelectorAll('[data-chip]').forEach((chip) => chip.classList.toggle('active', Number(chip.dataset.chip) <= currentStage));
    document.querySelector('#enrollment-title').textContent = titles[currentStage];
    document.querySelector('#enrollment-kicker').textContent = `Inscripción guiada · paso ${currentStage + 1} de 5`;
    document.querySelector('#stage-back').hidden = currentStage === 0;
    document.querySelector('#stage-next').hidden = currentStage === 4;
    document.querySelector('#stage-submit').hidden = currentStage !== 4;
    if (currentStage === 2) {
      const guardian = portalData.guardian || {};
      document.querySelector('#guardian-summary').innerHTML = `<strong>${escapeHtml(guardian.fullName || '')}</strong><br>RUT ${escapeHtml(guardian.rut || '—')}<br>${escapeHtml(guardian.email || signedInUser.email || '')}<br>${escapeHtml(guardian.phone || '—')}`;
    }
    if (currentStage === 4) {
      const values = Object.fromEntries(new FormData(form).entries());
      const plan = (portalData.availablePlans || []).find((item) => item.id === values.planId);
      const dueDates = Object.entries(values).filter(([key]) => /^dueDate-\d+$/.test(key)).sort(([first], [second]) => Number(first.split('-')[1]) - Number(second.split('-')[1])).map(([, value]) => value);
      document.querySelector('#enrollment-review').innerHTML = `<strong>Alumno/a</strong><br>${escapeHtml(`${values.firstNames} ${values.lastNames}`)} · RUT ${escapeHtml(values.rut)}<br>${escapeHtml(values.school)} · ${escapeHtml(values.grade)} · ${escapeHtml(values.program)}<br><br><strong>Plan</strong><br>${escapeHtml(plan?.name || '—')} · Matrícula ${clp(plan?.enrollmentAmount)} + primera mensualidad ${clp(plan?.monthlyAmount)} = ${clp((plan?.enrollmentAmount || 0) + (plan?.monthlyAmount || 0))}<br>${plan?.installments || 0} mensualidades · Inicio ${escapeHtml(values.startDate || '—')}<br><strong>Vencimientos:</strong> ${dueDates.map((date, index) => `${index + 1}: ${escapeHtml(date || '—')}`).join(' · ') || '—'}`;
    }
  };
  document.querySelector('#stage-next').addEventListener('click', () => {
    const active = form.querySelector(`[data-stage="${currentStage}"]`);
    const invalid = [...active.querySelectorAll('input,select')].find((field) => !field.checkValidity());
    if (invalid) { invalid.reportValidity(); return; }
    if (currentStage === 0 && !validRut(form.elements.rut.value)) { form.elements.rut.setCustomValidity('El RUT del alumno no es válido.'); form.elements.rut.reportValidity(); form.elements.rut.setCustomValidity(''); return; }
    if (currentStage === 3 && !form.elements.planId.value) { showToast('Elige un plan disponible para continuar.'); return; }
    if (currentStage === 3) {
      const dates = [...form.querySelectorAll('#installment-dates input')].map((field) => field.value);
      if (dates.some((date, index) => !date || date < form.elements.startDate.value || (index > 0 && date <= dates[index - 1]))) {
        showToast('Configura cada vencimiento desde la fecha de inicio y en orden cronológico.');
        return;
      }
    }
    showStage(Math.min(4, currentStage + 1));
  });
  document.querySelector('#stage-back').addEventListener('click', () => showStage(Math.max(0, currentStage - 1)));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.elements.enrollmentTerms.checked) { showToast('Acepta las condiciones para continuar.'); return; }
    submitEnrollment(event);
  });
}

function renderInstallmentDates(plan) {
  const target = document.querySelector('#installment-dates');
  if (!target) return;
  if (!plan) { target.innerHTML = ''; return; }
  target.innerHTML = `<div class="field full"><strong>Fechas de vencimiento</strong><p class="muted" style="font-size:12px">Configura una fecha independiente para cada mensualidad.</p></div>${Array.from({ length: plan.installments }, (_, index) => `<div class="field"><label>Mensualidad ${index + 1}</label><input name="dueDate-${index + 1}" type="date" required></div>`).join('')}`;
  const first = target.querySelector('[name="dueDate-1"]');
  const firstDate = new Date();
  firstDate.setDate(1);
  firstDate.setMonth(firstDate.getMonth() + 1);
  const fallback = `${firstDate.getFullYear()}-${String(firstDate.getMonth() + 1).padStart(2, '0')}-${String(firstDate.getDate()).padStart(2, '0')}`;
  first.value = fallback;
  first.min = document.querySelector('#enrollment-form [name="startDate"]').value || '';
  for (let index = 2; index <= plan.installments; index += 1) {
    const previous = new Date(`${target.querySelector(`[name="dueDate-${index - 1}"]`).value}T00:00:00`);
    const day = previous.getDate();
    previous.setDate(1);
    previous.setMonth(previous.getMonth() + 1);
    const lastDay = new Date(previous.getFullYear(), previous.getMonth() + 1, 0).getDate();
    previous.setDate(Math.min(day, lastDay));
    const next = target.querySelector(`[name="dueDate-${index}"]`);
    next.value = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}-${String(previous.getDate()).padStart(2, '0')}`;
    next.min = document.querySelector('#enrollment-form [name="startDate"]').value || '';
  }
  target.querySelectorAll('input').forEach((input) => input.addEventListener('change', constrainInstallmentDates));
  constrainInstallmentDates();
}

function constrainInstallmentDates() {
  const form = document.querySelector('#enrollment-form');
  const dates = [...document.querySelectorAll('#installment-dates input')];
  let minimum = form?.elements.startDate.value || '';
  dates.forEach((input) => {
    input.min = minimum;
    if (input.value) minimum = input.value;
  });
}

async function loadPlans() {
  const select = document.querySelector('#plan-select');
  try {
    const result = await call('listPlans');
    const plans = result.plans || [];
    portalData.availablePlans = plans;
    select.innerHTML = plans.length ? '<option value="">Selecciona un plan…</option>' + plans.map((plan) => `<option value="${escapeHtml(plan.id)}">${escapeHtml(plan.name)} · ${clp(plan.monthlyAmount)}/mes · ${plan.installments} mensualidades</option>`).join('') : '<option value="">No hay planes disponibles todavía</option>';
    select.disabled = plans.length === 0;
    select.addEventListener('change', () => {
      const plan = plans.find((item) => item.id === select.value);
      const startDate = document.querySelector('#enrollment-form [name="startDate"]');
      startDate.min = plan?.startDate || '';
      document.querySelector('#plan-summary').textContent = plan ? `Matrícula: ${clp(plan.enrollmentAmount)} + primera mensualidad: ${clp(plan.monthlyAmount)} = pago inicial ${clp(plan.enrollmentAmount + plan.monthlyAmount)}. Luego ${plan.installments - 1} mensualidades individuales de ${clp(plan.monthlyAmount)}. Inicio y vencimientos se definen en esta matrícula.` : 'Selecciona un plan disponible.';
      renderInstallmentDates(plan);
    });
    document.querySelector('#enrollment-form [name="startDate"]').addEventListener('change', constrainInstallmentDates);
  } catch (error) {
    select.innerHTML = '<option value="">Planes no disponibles</option>';
    select.disabled = true;
    showToast(formatError(error));
  }
}

async function submitEnrollment(event) {
  event.preventDefault();
  if (busy) return;
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  data.dueDates = Object.entries(data).filter(([key]) => /^dueDate-\d+$/.test(key)).sort(([first], [second]) => Number(first.split('-')[1]) - Number(second.split('-')[1])).map(([, value]) => value);
  Object.keys(data).filter((key) => /^dueDate-\d+$/.test(key)).forEach((key) => delete data[key]);
  if (!validRut(data.rut)) { showToast('El RUT del alumno no es válido.'); return; }
  if (data.email && !validEmail(data.email)) { showToast('El correo del alumno no es válido.'); return; }
  data.rut = cleanRut(data.rut);
  data.acceptedTerms = data.enrollmentTerms === 'on';
  data.academicData = { school: data.school.trim(), grade: data.grade, graduationYear: data.graduationYear ? Number(data.graduationYear) : null, program: data.program.trim() };
  data.personalData = { firstNames: data.firstNames.trim(), lastNames: data.lastNames.trim(), birthDate: data.birthDate, email: data.email.trim().toLowerCase(), phone: data.phone.trim(), address: data.address.trim() };
  delete data.firstNames; delete data.lastNames; delete data.birthDate; delete data.email; delete data.phone; delete data.address; delete data.school; delete data.grade; delete data.graduationYear; delete data.program; delete data.enrollmentTerms;
  try {
    busy = true;
    const result = await call('createEnrollment', data);
    if (result.initialInstallmentId) {
      try {
        const payment = await call('createPaymentOrder', { installmentId: result.initialInstallmentId });
        if (payment.checkoutUrl) { window.location.assign(payment.checkoutUrl); return; }
      } catch (paymentError) {
        showToast(`Matrícula creada; no se inició el pago: ${formatError(paymentError)}. Puedes reintentarlo desde el portal.`);
      }
    }
    await loadPortal();
  } catch (error) { showToast(formatError(error)); }
  finally { busy = false; }
}

async function startPayment(installmentId) {
  if (!signedInUser.emailVerified) { showToast('Verifica tu correo antes de pagar.'); return; }
  if (busy || !installmentId) return;
  try {
    busy = true;
    const result = await call('createPaymentOrder', { installmentId });
    if (!result.checkoutUrl) throw new Error('Mercado Pago no devolvió una URL de pago.');
    window.location.assign(result.checkoutUrl);
  } catch (error) { showToast(formatError(error)); busy = false; }
}

async function refreshPayment(paymentId) {
  if (!paymentId) { await loadPortal(); return; }
  try {
    const result = await call('getPaymentStatus', { paymentId });
    if (result.status === 'paid') showToast('Pago confirmado. Ya puedes descargar el comprobante.');
    else showToast('Estamos verificando tu pago. Esto puede tardar unos instantes. No necesitas volver a pagar.');
    await loadPortal();
  } catch (error) { showToast(formatError(error)); }
}

async function downloadReceipt(paymentId) {
  try {
    const result = await call('downloadReceipt', { paymentId });
    const link = document.createElement('a');
    link.href = `data:application/pdf;base64,${result.pdfBase64}`;
    link.download = `PREUC-C-comprobante-${escapeHtml(result.receiptId)}.pdf`;
    link.click();
  } catch (error) { showToast(formatError(error)); }
}

async function resendVerification() {
  try {
    const { sendEmailVerification } = await import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js');
    await sendEmailVerification(signedInUser);
    showToast('Enviamos un nuevo correo de verificación.');
  } catch (error) { showToast(formatError(error)); }
}

function renderVerificationPending() {
  signOutButton.hidden = false;
  appRoot.innerHTML = `<section class="panel"><span class="eyebrow dark">Verificación requerida</span><h1>Confirma tu correo para continuar</h1><p class="muted">Enviamos un enlace a ${escapeHtml(signedInUser.email || 'tu correo')}. La matrícula y los pagos estarán disponibles después de verificar la dirección.</p><button id="resend-verification" class="button button-primary">Reenviar correo</button> <button id="refresh-verification" class="button button-quiet">Ya verifiqué</button><div id="verification-message" class="notice" role="status"></div></section>`;
  appRoot.querySelector('#resend-verification').addEventListener('click', resendVerification);
  appRoot.querySelector('#refresh-verification').addEventListener('click', refreshVerification);
}

function renderGuardianSetup() {
  signOutButton.hidden = false;
  appRoot.innerHTML = `<section class="panel"><span class="eyebrow dark">Completa tu perfil</span><h1>Datos del responsable de pago</h1><p class="muted">La cuenta de acceso pertenece al apoderado. Este perfil administrativo no crea una cuenta académica para el alumno.</p><form id="guardian-setup-form"><div class="form-grid"><div class="field full"><label>Nombre completo</label><input name="fullName" autocomplete="name" minlength="3" required value="${escapeHtml(signedInUser.displayName || '')}"></div><div class="field"><label>RUT del responsable</label><input name="rut" required maxlength="12" placeholder="12.345.678-5"></div><div class="field"><label>Teléfono</label><input name="phone" type="tel" autocomplete="tel" required maxlength="30"></div><div class="field full"><label class="consent"><input name="terms" type="checkbox" required><span>Acepto las <a href="/portal/condiciones.html" target="_blank" rel="noopener">condiciones</a> y la <a href="/portal/privacidad.html" target="_blank" rel="noopener">política de privacidad</a> vigentes.</span></label></div></div><button class="button button-primary" type="submit">Guardar perfil</button></form></section>`;
  appRoot.querySelector('#guardian-setup-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (!validRut(data.rut)) { showToast('El RUT del responsable no es válido.'); return; }
    try {
      await call('ensureGuardian', { fullName: data.fullName.trim(), rut: cleanRut(data.rut), phone: data.phone.trim(), acceptedTerms: data.terms === 'on' });
      await loadPortal();
    } catch (error) { showToast(formatError(error)); }
  });
}

async function refreshVerification() {
  try {
    const { reload } = await import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js');
    await reload(signedInUser);
    signedInUser = auth.currentUser;
    if (signedInUser.emailVerified) { showToast('Correo verificado.'); await loadPortal(); }
    else showToast('Aún no encontramos la verificación. Abre el enlace enviado a tu correo y vuelve a intentar.');
  } catch (error) { showToast(formatError(error)); }
}

async function editPhone() {
  const phone = window.prompt('Ingresa el nuevo teléfono de contacto:');
  if (!phone?.trim()) return;
  try { await call('updateGuardianContact', { phone: phone.trim() }); showToast('Teléfono actualizado.'); await loadPortal(); }
  catch (error) { showToast(formatError(error)); }
}

function renderAdmin(admin) {
  const guardians = admin.guardians || [];
  const students = admin.students || [];
  const enrollments = admin.enrollments || [];
  const payments = admin.payments || [];
  return `<section class="panel" id="admin-panel"><div class="panel-head"><div><span class="eyebrow dark">Administración</span><h2>Panel de gestión anual</h2><p class="muted">Acceso protegido por custom claims y auditado en el backend.</p></div><div style="display:flex;flex-wrap:wrap;gap:8px"><button class="button button-primary" id="edit-plans">Administrar cursos</button><button class="button button-quiet" id="edit-promotion">Códigos promocionales</button><button class="button button-quiet" id="manual-payment">Registrar pago manual</button></div></div><div class="table-wrap"><table class="admin-table"><thead><tr><th>Apoderados</th><th>Alumnos</th><th>Matrículas</th><th>Pagos</th><th>Pagos DEMO</th></tr></thead><tbody><tr><td>${guardians.length}</td><td>${students.length}</td><td>${enrollments.length}</td><td>${payments.length}</td><td>${payments.filter((payment) => payment.provider === 'demo').length}</td></tr></tbody></table></div><form id="admin-search" class="form-grid" style="margin:20px 0"><div class="field"><label>Buscar por nombre o RUT</label><input name="query" minlength="2" required></div><div class="field"><label>Tipo de registro</label><select name="collection"><option value="students">Alumnos</option><option value="guardians">Apoderados</option></select></div><div class="field full"><button class="button button-primary" type="submit">Buscar registros</button></div></form><div id="admin-search-results"></div><h3 style="margin-top:24px">Transacciones recientes</h3>${payments.map((payment) => `<div class="history-row"><span>${escapeHtml(payment.concept)} · ${escapeHtml(payment.id)}</span><span>${clp(payment.amount)} · ${statusLabel(payment.status)} · ${escapeHtml(payment.paymentType || payment.provider || 'pendiente')} ${payment.status === 'paid' ? `<button class="button button-quiet pay-button" data-admin-receipt="${escapeHtml(payment.id)}">Comprobante</button>` : ''}</span></div>`).join('')}</section>`;
}

async function editAnnualCourse() {
  const id = window.prompt('Identificador permanente del curso (lenguaje, matematicas-m1, matematicas-m2 o nuevo):');
  if (!id) return;
  const name = window.prompt('Nombre del curso:');
  const description = window.prompt('Descripción:');
  const annualPrice = window.prompt('Precio anual en CLP (número entero):');
  const order = window.prompt('Orden de visualización:', '1');
  const active = window.confirm('¿Activar este curso para nuevas inscripciones?');
  if (!name?.trim() || !description?.trim() || !/^\d+$/.test(annualPrice || '') || !/^\d+$/.test(order || '')) { showToast('Completa nombre, descripción, precio entero y orden.'); return; }
  try {
    await call('adminUpsertCourse', { id, name, description, annualPrice: Number(annualPrice), order: Number(order), active, academicYear: null });
    showToast('Curso actualizado. Las inscripciones anteriores conservan su fotografía de precio.');
    await loadPortal();
  } catch (error) { showToast(formatError(error)); }
}

async function editAnnualPromotion() {
  const code = window.prompt('Código promocional:');
  if (!code) return;
  const type = window.prompt('Tipo: percent o fixed:', 'percent');
  const value = window.prompt('Valor (porcentaje 1-100 o monto fijo CLP):');
  const applyTo = window.prompt('Aplica a: courses, enrollment o both:', 'courses');
  const validFrom = window.prompt('Inicio AAAA-MM-DD (vacío si no aplica):') || null;
  const validUntil = window.prompt('Término AAAA-MM-DD (vacío si no aplica):') || null;
  const maxUses = window.prompt('Máximo de usos (vacío si ilimitado):') || null;
  const active = window.confirm('¿Activar el código promocional?');
  if (!['percent', 'fixed'].includes(type || '') || !/^\d+$/.test(value || '') || !['courses', 'enrollment', 'both'].includes(applyTo || '')) { showToast('Tipo, valor o ámbito inválido.'); return; }
  try {
    await call('adminUpsertPromotion', { code, type, value: Number(value), applyTo, validFrom, validUntil, maxUses: maxUses ? Number(maxUses) : null, active, courseIds: [], academicYears: [], combineWithOthers: false });
    showToast('Código promocional configurado.');
    await loadPortal();
  } catch (error) { showToast(formatError(error)); }
}

async function registerManualPayment() {
  const paymentId = window.prompt('ID de la operación/pago pendiente:');
  if (!paymentId) return;
  const amount = window.prompt('Monto recibido en CLP:');
  const paidAt = window.prompt('Fecha del pago AAAA-MM-DD:');
  const method = window.prompt('Medio: transferencia, presencial u otro autorizado:', 'transferencia');
  const reference = window.prompt('Referencia/comprobante externo (opcional):') || '';
  const observations = window.prompt('Observaciones (opcional):') || '';
  if (!/^\d+$/.test(amount || '')) { showToast('El monto debe ser un entero en CLP.'); return; }
  try {
    await call('registerManualPayment', { paymentId, amount: Number(amount), paidAt, method, reference, observations });
    showToast('Pago manual registrado y inscripción confirmada por administración.');
    await loadPortal();
  } catch (error) { showToast(formatError(error)); }
}

async function searchAdminRecords(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const result = await call('adminSearch', Object.fromEntries(new FormData(form).entries()));
    const target = document.querySelector('#admin-search-results');
    target.innerHTML = result.records.length ? `<div class="table-wrap"><table class="admin-table"><thead><tr><th>Nombre</th><th>RUT</th><th>UID / studentId</th><th>Correo o teléfono</th></tr></thead><tbody>${result.records.map((record) => `<tr><td>${escapeHtml(record.fullName || `${record.firstNames || ''} ${record.lastNames || ''}`)}</td><td>${escapeHtml(record.rut || '—')}</td><td>${escapeHtml(record.id)}</td><td>${escapeHtml(record.email || record.phone || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-state">No encontramos coincidencias.</div>';
  } catch (error) { showToast(formatError(error)); }
  finally { submit.disabled = false; }
}

function renderPaymentResult() {
  const url = new URL(window.location.href);
  const paymentId = url.searchParams.get('payment_id');
  const approved = url.searchParams.get('status') === 'approved';
  appRoot.innerHTML = `<section class="panel result-card"><div class="result-icon">${approved ? '✓' : '…'}</div><h1>${approved ? 'Estamos verificando tu pago' : 'Estamos verificando tu pago'}</h1><p>Esto puede tardar unos instantes. No necesitas volver a pagar. La URL de retorno no confirma el pago: consultaremos el estado real al backend.</p><div id="payment-result-details" class="notice">Consultando estado…</div><button id="result-refresh" class="button button-primary">Consultar nuevamente</button> <a class="button button-quiet" href="/portal/">Volver al portal</a></section>`;
  const update = async () => {
    if (!signedInUser) { document.querySelector('#payment-result-details').textContent = 'Inicia sesión para consultar el estado de este pago.'; return; }
    if (!paymentId) { document.querySelector('#payment-result-details').textContent = 'Tu cuenta podrá consultar el estado en el historial del portal.'; return; }
    try {
      const result = await call('getPaymentStatus', { paymentId });
      document.querySelector('#payment-result-details').innerHTML = result.status === 'paid' ? `Pago confirmado: ${clp(result.amount)} · ${escapeHtml(result.concept)} · Transacción ${escapeHtml(result.transactionId || 'registrada')}. <button class="button button-quiet" data-receipt="${escapeHtml(paymentId)}">Descargar comprobante</button>` : `Estado actual: ${statusLabel(result.status)}. ${result.status === 'pending' || result.status === 'processing' ? 'Estamos verificando tu pago. Esto puede tardar unos instantes. No necesitas volver a pagar.' : ''}`;
      document.querySelector('[data-receipt]')?.addEventListener('click', () => downloadReceipt(paymentId));
    } catch (error) { document.querySelector('#payment-result-details').textContent = formatError(error); }
  };
  document.querySelector('#result-refresh').addEventListener('click', update);
  update();
}

async function loadPortal() {
  const result = await call('getPortalData');
  portalData = result;
  renderDashboard();
}

async function init() {
  try {
    if (!PORTAL_ENABLED) {
      appRoot.innerHTML = '<section class="panel"><span class="eyebrow dark">Portal no habilitado</span><h1>El registro aún no está disponible.</h1><p class="muted">PREUC · C debe completar la configuración de Firebase, aprobar las condiciones y privacidad, y definir los planes antes de abrir el portal.</p><a class="button button-primary" href="/">Volver al sitio PREUC · C</a></section>';
      return;
    }
    const missingConfig = Object.values(FIREBASE_CONFIG).some((value) => value.startsWith('CONFIGURAR_'));
    if (missingConfig) throw new Error('Falta completar la configuración de la aplicación web Firebase. Revisa la guía de instalación.');
    const [{ initializeApp }, authModule, { getFunctions }] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/12.6.0/firebase-functions.js'),
    ]);
    const firebaseApp = initializeApp(FIREBASE_CONFIG);
    auth = authModule.getAuth(firebaseApp);
    functions = getFunctions(firebaseApp, REGION);
    const availability = await call('getPortalAvailability');
    if (!availability.enabled) {
      appRoot.innerHTML = '<section class="panel"><span class="eyebrow dark">Portal no habilitado</span><h1>El registro aún no está disponible.</h1><p class="muted">PREUC · C debe completar la configuración de Firebase, aprobar las condiciones y privacidad, y definir los planes antes de abrir el portal.</p><a class="button button-primary" href="/">Volver al sitio PREUC · C</a></section>';
      return;
    }
    authModule.onAuthStateChanged(auth, async (user) => {
      signedInUser = user;
      const isReturn = new URLSearchParams(location.search).has('payment_id') || new URLSearchParams(location.search).has('collection_id');
      if (user) {
        signOutButton.hidden = false;
        if (isReturn) { renderPaymentResult(); return; }
        if (!user.emailVerified) { renderVerificationPending(); return; }
        try { await loadPortal(); } catch (error) {
          if (error.code === 'functions/failed-precondition' && error.message.includes('Completa primero tu perfil')) renderGuardianSetup();
          else appRoot.innerHTML = `<div class="notice error">${escapeHtml(formatError(error))}</div>`;
        }
      } else renderAuth();
    });
  } catch (error) {
    appRoot.innerHTML = `<section class="panel"><span class="eyebrow dark">Configuración pendiente</span><h1>El portal está listo para conectar Firebase.</h1><p class="muted">${escapeHtml(error.message)} La configuración del SDK web no es un secreto; las claves privadas de pagos solo se guardan en Secret Manager.</p><p><a href="/portal/">Volver a intentar</a></p></section>`;
  }
}

signOutButton.addEventListener('click', async () => {
  const { signOut } = await import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js');
  await signOut(auth);
});

init();

async function renderAnnualEnrollment() {
  if (!signedInUser.emailVerified) { showToast('Verifica tu correo antes de iniciar una compra.'); return; }
  appRoot.innerHTML = `<section class="panel"><div class="panel-head"><div><span class="eyebrow dark">Compra anual · pago único</span><h2>Inscribir estudiante</h2><p class="muted">Cada estudiante mantiene su matrícula anual y su propio historial.</p></div><button id="annual-back" class="button button-quiet">Volver al portal</button></div><div class="notice"><strong>Modo DEMO activo:</strong> esta prueba no genera órdenes reales ni cargos. Los resultados DEMO son aislados y pueden probarse sin Mercado Pago.</div><form id="annual-form"><div class="form-grid"><div class="field full"><label>Estudiante</label><select id="annual-student" name="studentId"><option value="new">Registrar un estudiante nuevo</option>${(portalData.students || []).map((student) => `<option value="${escapeHtml(student.id)}">${escapeHtml(fullName(student))} · RUT ${escapeHtml(student.rut)}</option>`).join('')}</select></div></div><div id="new-student-fields" class="form-grid" style="margin-top:16px"><div class="field"><label>Nombres</label><input name="firstNames" maxlength="100"></div><div class="field"><label>Apellidos</label><input name="lastNames" maxlength="100"></div><div class="field"><label>RUT del alumno</label><input name="studentRut" maxlength="12" placeholder="12.345.678-5"></div><div class="field"><label>Fecha de nacimiento</label><input name="birthDate" type="date"></div><div class="field"><label>Correo (opcional)</label><input name="studentEmail" type="email"></div><div class="field"><label>Teléfono (opcional)</label><input name="studentPhone" type="tel"></div><div class="field full"><label>Establecimiento</label><input name="school" maxlength="140"></div></div><div class="form-grid" style="margin-top:16px"><div class="field"><label>Año académico</label><input name="academicYear" type="number" min="2026" max="2100" value="2027" required></div><div class="field"><label>Código promocional (opcional)</label><input name="promoCode" maxlength="40" placeholder="Sin promociones activas"></div></div><div class="field full" style="margin-top:18px"><label>Cursos anuales</label><div id="annual-courses" class="course-list"><p class="muted">Consultando catálogo…</p></div></div><div id="annual-summary" class="review-box" style="margin-top:18px">Selecciona al menos un curso.</div><label class="consent" style="margin-top:14px"><input name="acceptedTerms" type="checkbox"><span>Acepto las condiciones de compra y autorizo la inscripción del estudiante seleccionado.</span></label><div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:20px"><button type="button" id="quote-annual" class="button button-quiet">Calcular compra</button><button type="submit" class="button button-primary">Generar operación DEMO</button></div></form></section>`;
  document.querySelector('#annual-back').addEventListener('click', () => renderDashboard());
  const studentSelect = document.querySelector('#annual-student');
  const newFields = document.querySelector('#new-student-fields');
  const toggleStudentFields = () => { newFields.hidden = studentSelect.value !== 'new'; };
  studentSelect.addEventListener('change', toggleStudentFields);
  toggleStudentFields();
  let currentCatalog;
  try {
    const catalog = await call('getAnnualCatalog');
    currentCatalog = catalog;
    document.querySelector('#annual-courses').innerHTML = catalog.courses.map((course) => `<label class="course-option"><input type="checkbox" name="courseIds" value="${escapeHtml(course.id)}"><span><strong>${escapeHtml(course.name)}</strong><small>${escapeHtml(course.description)}</small></span><b>${clp(course.annualPrice)}</b></label>`).join('');
  } catch (error) { showToast(formatError(error)); }
  const form = document.querySelector('#annual-form');
  let quote;
  async function calculate() {
    if (!currentCatalog) return;
    const courseIds = [...form.querySelectorAll('[name="courseIds"]:checked')].map((input) => input.value);
    if (!courseIds.length) { document.querySelector('#annual-summary').textContent = 'Selecciona al menos un curso.'; return; }
    let studentId = form.elements.studentId.value;
    if (studentId === 'new') {
      if (!validRut(form.elements.studentRut.value)) { showToast('El RUT del alumno no es válido.'); return; }
      if (!form.elements.firstNames.value.trim() || !form.elements.lastNames.value.trim()) { showToast('Completa nombre y apellidos del alumno.'); return; }
      try {
        const created = await call('createAnnualStudent', { firstNames: form.elements.firstNames.value.trim(), lastNames: form.elements.lastNames.value.trim(), rut: form.elements.studentRut.value, birthDate: form.elements.birthDate.value, email: form.elements.studentEmail.value, phone: form.elements.studentPhone.value, school: form.elements.school.value, program: 'Plan anual PREUC · C' });
        studentId = created.studentId;
        form.elements.studentId.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(studentId)}">Alumno creado · ${escapeHtml(form.elements.firstNames.value)} ${escapeHtml(form.elements.lastNames.value)}</option>`);
        form.elements.studentId.value = studentId;
        toggleStudentFields();
      } catch (error) { showToast(formatError(error)); return; }
    }
    try {
      quote = await call('quoteAnnualPurchase', { studentId, academicYear: Number(form.elements.academicYear.value), courseIds, promoCode: form.elements.promoCode.value });
      document.querySelector('#annual-summary').innerHTML = `<strong>Cursos seleccionados</strong><br>${quote.courses.map((course) => `${escapeHtml(course.name)} · ${clp(course.annualPrice)}`).join('<br>')}<hr><strong>Subtotal arancel:</strong> ${clp(quote.subtotal)}<br><strong>Matrícula:</strong> ${quote.enrollmentExemption ? 'Exenta' : clp(quote.enrollmentAmount)}<br><strong>Descuentos:</strong> ${clp(quote.discount)}<br><strong>Total final:</strong> ${clp(quote.total)}${quote.existingEnrollmentId ? '<br><small>Ya existe matrícula para este año: no se cobra nuevamente.</small>' : ''}`;
    } catch (error) { showToast(formatError(error)); }
  }
  document.querySelector('#quote-annual').addEventListener('click', calculate);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.elements.acceptedTerms.checked) { showToast('Acepta las condiciones para continuar.'); return; }
    await calculate();
    if (!quote) return;
    try {
      const created = await call('createAnnualPurchase', { studentId: quote.student.id, academicYear: quote.academicYear, courseIds: quote.courses.map((course) => course.id), promoCode: form.elements.promoCode.value, acceptedTerms: true, idempotencyKey: `demo-${quote.student.id}-${quote.academicYear}-${quote.courses.map((course) => course.id).sort().join('-')}` });
      renderDemoPayment(created.paymentId, quote);
    } catch (error) { showToast(formatError(error)); }
  });
}

function renderDemoPayment(paymentId, quote) {
  appRoot.innerHTML = `<section class="panel result-card"><span class="eyebrow dark">Pago DEMO aislado</span><div class="result-icon">D</div><h1>Simula el resultado de la compra</h1><p>No se genera una orden real, no se consulta Mercado Pago y no se cobra. Los datos de esta operación están separados de pagos productivos.</p><div class="review-box"><strong>Alumno:</strong> ${escapeHtml(quote.student.fullName)}<br><strong>Año académico:</strong> ${quote.academicYear}<br><strong>Cursos:</strong> ${quote.courses.map((course) => escapeHtml(course.name)).join(', ')}<br><strong>Total DEMO:</strong> ${clp(quote.total)}</div><div style="display:flex;justify-content:center;flex-wrap:wrap;gap:10px;margin-top:20px"><button id="demo-approved" class="button button-primary">Aprobar DEMO</button><button id="demo-pending" class="button button-quiet">Dejar pendiente</button><button id="demo-rejected" class="button button-danger">Rechazar DEMO</button></div><a id="demo-back" class="text-button" href="/portal/">Volver al portal</a></section>`;
  const resolveDemo = async (result) => {
    try {
      const response = await call('createDemoPayment', { paymentId, result });
      if (response.status === 'paid') showToast('Compra DEMO aprobada y comprobante disponible.');
      else showToast(`Resultado DEMO: ${statusLabel(response.status)}.`);
      await loadPortal();
    } catch (error) { showToast(formatError(error)); }
  };
  document.querySelector('#demo-approved').addEventListener('click', () => resolveDemo('approved'));
  document.querySelector('#demo-pending').addEventListener('click', () => resolveDemo('pending'));
  document.querySelector('#demo-rejected').addEventListener('click', () => resolveDemo('rejected'));
}
