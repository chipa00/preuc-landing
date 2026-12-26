import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const uid = process.argv[2];
if (!uid || !/^[A-Za-z0-9:_-]{1,128}$/.test(uid)) {
  console.error('Uso: node functions/scripts/set-admin.mjs <firebase-auth-uid>');
  process.exit(2);
}

initializeApp({ credential: applicationDefault(), projectId: process.env.GCLOUD_PROJECT || 'preuc-c-landing' });
const auth = getAuth();
const user = await auth.getUser(uid);
if (!user.emailVerified) {
  console.error('No se asigna el rol: primero verifica el correo del usuario.');
  process.exit(1);
}
await auth.setCustomUserClaims(uid, { ...user.customClaims, admin: true });
console.log(`Rol administrativo asignado al UID ${uid}. El usuario debe volver a iniciar sesión para renovar sus claims.`);
