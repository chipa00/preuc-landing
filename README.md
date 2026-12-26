# PREUC · C — Landing Page

Landing estática de PREUC · C, preuniversitario PAES presencial en La Serena. El sitio se publica con Firebase Hosting y se prueba localmente con Vite, sin transformar ni empaquetar el HTML.

> **Regla fundamental:** `public/index.html` debe conservar exactamente el contenido del archivo HTML original. No debe modificarse, reformatearse, minificarse ni reemplazarse mediante código generado por Vite.

## Estado del proyecto

- Proyecto Firebase: `preuc-c-landing`
- Host público: `public/`
- Entrada de la landing: `public/index.html`
- Servidor local: Vite
- Puerto local habitual: `http://localhost:5173`
- Publicación: Firebase Hosting
- Servicios externos no configurados en esta etapa: Firestore funcional, Authentication y Storage

El HTML conserva el formulario con placeholders de Firestore. Su integración real no forma parte de este proyecto de publicación.

## Tecnologías

- HTML, CSS y JavaScript existentes dentro de `public/index.html`
- Node.js y npm
- Vite para servir archivos estáticos en desarrollo y vista previa
- Firebase CLI para autenticación y despliegue de Hosting
- Git y GitHub para control de versiones

No se utiliza un compilador para el HTML ni existe una carpeta `src/`.

## Estructura del proyecto

```text
PREUC C/
├── public/
│   └── index.html       # HTML original copiado exactamente
├── .gitignore
├── .firebaserc          # Proyecto Firebase predeterminado
├── firebase.json        # Configuración de Firebase Hosting
├── package.json
├── package-lock.json
├── vite.config.js
├── Pagina Preu.html     # Archivo fuente original conservado
└── README.md
```

El archivo `Pagina Preu.html` se conserva como respaldo del HTML original. Firebase publica únicamente el directorio `public/`.

## Requisitos previos

Instala:

- Node.js con npm
- Git
- Firebase CLI, disponible localmente mediante las dependencias del proyecto

Comprueba las versiones desde PowerShell:

```powershell
node --version
npm --version
git --version
npx firebase --version
```

Las carpetas `node_modules/` y `.firebase/` no deben incluirse en Git.

## Obtención del proyecto

```powershell
git clone <URL_DEL_REPOSITORIO>
cd "PREUC C"
```

Para una copia ya disponible localmente, abre una terminal dentro de la carpeta raíz del proyecto.

## Instalación de dependencias

Las dependencias ya deben quedar reflejadas en `package.json` y `package-lock.json`.

```powershell
npm install
```

No es necesario volver a instalar las dependencias después de iniciar o desplegar el sitio.

## Scripts npm disponibles

| Comando                  | Acción                                                     |
| ------------------------ | ---------------------------------------------------------- |
| `npm run dev`            | Inicia Vite para desarrollo local                          |
| `npm run preview`        | Inicia la vista previa local de Vite                       |
| `npm run deploy`         | Despliega solo Firebase Hosting                            |
| `npm run firebase:login` | Abre el inicio de sesión interactivo de Firebase           |
| `npm run firebase:init`  | Inicia manualmente la configuración interactiva de Hosting |

## Desarrollo local

Inicia el servidor:

```powershell
npm run dev
```

Abre la dirección entregada por Vite. Habitualmente:

- http://localhost:5173

Para detener el servidor, presiona `Ctrl+C` en la terminal.

Vite está configurado con:

- Raíz: `public/`
- `publicDir: false`, para evitar copiar o transformar nuevamente el HTML
- Puerto de desarrollo: `5173`

## Vista previa local

La vista previa permite comprobar los archivos como una versión estática antes del despliegue:

```powershell
npm run preview
```

Dirección habitual:

- http://localhost:4173

## Verificación del HTML original

Antes de desplegar, puede comprobarse que la copia pública sigue siendo exactamente igual al archivo original:

```powershell
Get-FileHash -LiteralPath '.\Pagina Preu.html' -Algorithm SHA256
Get-FileHash -LiteralPath '.\public\index.html' -Algorithm SHA256
```

Los valores de `Hash` deben coincidir.

## Configuración de Firebase

El proyecto predeterminado está definido en `.firebaserc`:

```json
{
  "projects": {
    "default": "preuc-c-landing"
  }
}
```

Firebase Hosting está configurado en `firebase.json`:

```json
{
  "hosting": {
    "public": "public",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [
      {
        "source": "**",
        "destination": "/index.html"
      }
    ]
  }
}
```

El rewrite permite que la entrada principal y las rutas futuras sean resueltas por Hosting. No configura ni crea Firebase Functions, Firestore, Authentication ni Storage.

### Inicio de sesión

El inicio de sesión se realiza manualmente por motivos de seguridad:

```powershell
npm run firebase:login
```

No uses `firebase init` ni cambies el proyecto predeterminado sin necesidad.

Puedes comprobar la sesión y el proyecto activo con:

```powershell
npx firebase login:list
npx firebase use
```

El proyecto activo debe ser:

```text
preuc-c-landing
```

## Despliegue a Firebase Hosting

Después de comprobar el sitio localmente y confirmar que `public/index.html` no fue modificado:

```powershell
npm run deploy
```

Este script ejecuta internamente:

```powershell
firebase deploy --only hosting
```

Firebase devolverá las URLs de Hosting al finalizar el despliegue. Las URLs habituales de Firebase Hosting son:

- `https://preuc-c-landing.web.app`
- `https://preuc-c-landing.firebaseapp.com`

No consideres una URL como publicada hasta que Firebase confirme el despliegue y puedas abrirla correctamente.

## Actualización de la publicación

Para publicar cambios futuros:

1. Modifica únicamente el contenido solicitado y conserva el HTML original salvo cambios explícitamente aprobados.
2. Verifica el resultado con `npm run dev`.
3. Comprueba que no haya cambios accidentales en `public/index.html`.
4. Ejecuta `npm run deploy`.

## Rollback

Firebase permite restaurar una versión anterior de Hosting:

```powershell
firebase hosting:rollback
```

Antes de confirmar el rollback, revisa la lista de versiones presentada por Firebase y selecciona la versión que deseas restaurar.

También puedes trabajar desde Firebase Console:

- Hosting
- Versiones o Releases
- Selecciona la versión anterior
- Realiza el rollback

## Futuras landing pages

La estructura actual está preparada para crecer dentro de `public/` sin modificar Firebase Hosting:

```text
public/
├── index.html
└── areas/
    ├── cientifica/
    │   └── index.html
    ├── humanista/
    │   └── index.html
    └── matematicas/
        └── index.html
```

Esta fase no crea esos directorios ni archivos. Cuando se soliciten, podrán agregarse sin rehacer la configuración principal.

Ejemplos de URLs futuras:

- `/areas/cientifica/`
- `/areas/humanista/`
- `/areas/matematicas/`

## Publicación en GitHub

Antes de crear el repositorio, confirma el estado:

```powershell
git status
```

Inicializa Git si todavía no existe:

```powershell
git init
git add .
git status
git commit -m "Preparar landing PREUC C para Firebase Hosting"
```

Luego agrega el remoto y crea la rama principal:

```powershell
git branch -M main
git remote add origin <URL_DEL_REPOSITORIO_GITHUB>
git push -u origin main
```

No subas:

- `node_modules/`
- `.firebase/`
- `.env` o archivos de variables reales
- Archivos temporales o cachés locales

El `.gitignore` ya excluye estos elementos.

## Consideraciones sobre secretos

Las credenciales públicas del SDK web de Firebase pueden aparecer en aplicaciones web, pero no deben añadirse innecesariamente al HTML en esta etapa.

No publiques credenciales privadas, archivos de cuenta de servicio o tokens de autenticación en GitHub.

## Formulario de Firestore

El formulario existente mantiene placeholders y muestra una configuración pendiente. Sigue sin estar activado ni conectado deliberadamente.

Su implementación requiere una tarea independiente que incluya:

- Configuración real del SDK web
- Creación o revisión de reglas de Firestore
- Validación del formulario
- Prueba de permisos y seguridad
- Tratamiento de datos personales y consentimiento

No instalar ni configurar servicios adicionales forma parte de la publicación estática actual.

## Portal privado de apoderados y matrícula

El portal nuevo vive en `/portal/`; `public/index.html` y la landing existente no se modifican. El sistema está implementado de forma local, pero no se encuentra habilitado para usuarios: la configuración del SDK web conserva placeholders, los planes parten inactivos y no hay credenciales de Mercado Pago.

### Componentes

- `public/portal/`: autenticación de apoderados, perfil, inscripción guiada, fichas de alumnos, mensualidades, historial y comprobantes.
- `functions/`: Firebase Cloud Functions de segunda generación (Node.js 22), Firebase Admin y la integración de pagos.
- `firestore.rules`: deniega el acceso directo del SDK web; las operaciones pasan por funciones verificadas.
- `firestore.indexes.json`: índices requeridos por las consultas de matrículas, mensualidades e historial.
- `firebase.json`: configura Hosting, Functions, reglas/índices y la ruta del webhook.

Las cuentas de apoderados usan Firebase Authentication. Cada alumno se registra como ficha independiente con `studentId` permanente, sin cuenta ni sesión de Authentication. Los campos `intranetUid`, `intranetProjectId` e `intranetLinkedAt` quedan reservados para una futura vinculación controlada con la Intranet independiente.

### Datos y protección

Las colecciones gestionadas por el backend son `guardians` (UID de Auth), `students`, `studentRutIndex`, `enrollments`, `plans`, `installments`, `payments` y `webhookEvents`. Las matrículas guardan una copia de precios en `priceSnapshot`, por lo que cambiar un plan no altera matrículas anteriores. El calendario individual exige una fecha válida y estrictamente creciente para cada mensualidad.

Las Functions exigen usuario autenticado y correo verificado para matrícula y cobros. El UID del apoderado se comprueba en cada acceso; las funciones administrativas exigen el custom claim `admin: true`. No se almacenan tarjetas ni credenciales de pago en el navegador; cada cuota requiere un checkout manual.

### Configuración necesaria antes de habilitar

1. Confirma en Firebase Console el proyecto que se usará. El alias local actual es `preuc-c-landing`; confirma que sea el proyecto correcto antes de cualquier despliegue.
2. Registra o confirma una aplicación web Firebase en ese proyecto. Copia sus valores reales (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` y `appId`) a `FIREBASE_CONFIG` en `public/portal/portal.js`. La configuración web no es una credencial privada, pero debe corresponder al proyecto elegido.
3. Habilita Authentication con correo/contraseña y configura los dominios autorizados y el envío de verificación/recuperación de correo.
4. Crea/activa Cloud Firestore en la región elegida y confirma que la aplicación cumpla los requisitos de facturación y APIs de Cloud Functions de segunda generación.
5. Obtén aprobación comercial de nombre, duración, montos de matrícula y mensualidad, fechas, condiciones y moneda. No se incluye ningún precio predeterminado. Un administrador puede configurar los planes predefinidos `plan-semestral` (5 mensualidades) y `plan-anual` (10) desde el panel; se habilitan cuando se guardan importes positivos y una fecha de inicio.
6. Revisa y aprueba legalmente `public/portal/condiciones.html` y `public/portal/privacidad.html`, especialmente el tratamiento de datos de menores, retención, derechos y responsables. No abras registros antes de esta aprobación.
7. Solicita credenciales de **prueba** y configura la notificación de órdenes en Mercado Pago. Al preparar el entorno autorizado, guarda exclusivamente en Secret Manager:

- `MP_ACCESS_TOKEN`: token privado de Mercado Pago del ambiente elegido.
- `MP_WEBHOOK_SECRET`: clave secreta de firma de webhooks entregada/configurada para esa aplicación.

Define también `PUBLIC_SITE_URL` como parámetro de Functions, con el origen HTTPS real del sitio (sin rutas ni credenciales). No se proporciona aquí un dominio porque debe confirmarse con PREUC · C.

8. Asigna el rol administrativo únicamente a una cuenta verificada que haya sido comprobada por el responsable del proyecto; revisa primero la UID y el proyecto activo.
9. Ejecuta las pruebas/emuladores y una revisión de seguridad en un entorno de prueba antes de desplegar. No se ha realizado ningún despliegue, cobro ni prueba contra Mercado Pago en esta implementación.
10. Solo después de validar los puntos anteriores, configura `functions/.env.<ID_PROYECTO_CONFIRMADO>` con `PORTAL_ENABLED=true`, `PUBLIC_SITE_URL=<ORIGEN_HTTPS_CONFIRMADO>`, `LEGAL_CONDITIONS_VERSION=<VERSION_APROBADA>` y `PRIVACY_POLICY_VERSION=<VERSION_APROBADA>`. Sustituye también los borradores por los textos aprobados y cambia `PORTAL_ENABLED` a `true` en `public/portal/portal.js`. Ambos bloqueos están en modo cerrado por defecto; el backend rechaza además los valores de versión que comienzan con `PENDIENTE_`. Protege ese archivo local, no lo subas al repositorio y no incluyas secretos de Mercado Pago en él.

### Pruebas locales del backend

Desde la carpeta del proyecto:

```powershell
Set-Location .\functions
npm ci
npm run lint
npm test
```

La instalación de Functions tiene su propio `functions/package-lock.json`. El runtime configurado es Node.js 22; usa una versión local compatible para reproducir despliegues. Las pruebas actuales validan RUT, planes inactivos, fechas reales/calendarios, estados de órdenes, HMAC y generación PDF. No requieren credenciales.

No se ejecuta Vite para probar estas funciones y no hay un script de build de backend separado. La landing original es estática; no se ha alterado para incluir el portal.

### Configuración del administrador

Después de configurar el acceso administrativo seguro a Firebase, define la variable local `GOOGLE_APPLICATION_CREDENTIALS` con una credencial temporal autorizada de servicio (no la guardes en el repositorio) y confirma el proyecto objetivo. Ejecuta el script desde la raíz:

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = 'RUTA_LOCAL_SEGURA_A_CREDENCIAL'
node .\functions\scripts\set-admin.mjs UID_VERIFICADA
```

El script rechaza usuarios sin correo verificado y conserva otros custom claims. La persona deberá volver a iniciar sesión para recibir el claim actualizado. Protege y elimina la credencial local al terminar.

### Checkout Orders y límites actuales

El servidor crea órdenes en Mercado Pago con `X-Idempotency-Key`; la misma cuota reutiliza el pago persistido durante un reintento. Al confirmar la matrícula, el portal abre el checkout de matrícula + mensualidad 1 como un único primer pago. Si el proveedor no está configurado o falla, conserva la matrícula y permite reintentar desde la cuota inicial. El retorno del checkout no confirma el pago: `getPaymentStatus` consulta la orden y el webhook valida `x-signature` antes de obtenerla desde Mercado Pago. Solo `processed` + `accredited` se registra como pago confirmado. Las demás mensualidades son individuales.

El webhook espera `POST /api/mercado-pago/webhook`, publicado por Firebase Hosting hacia `mercadoPagoWebhook`. Una tarea diaria marca como vencidas las cuotas pendientes cuyo vencimiento pasó; no realiza cobros automáticos. Los estados quedan pendientes/revisables si falta configuración externa. Los PDF se identifican claramente como comprobantes internos, no boletas ni facturas del SII. La revisión de estados fuera de las consultas/webhooks, conciliación contable y emisión tributaria no están automatizadas.

### Habilitación futura / despliegue

Secuencia exacta para quien tenga autorización de administrar el proyecto:

1. Confirma la ID real del proyecto y dominio HTTPS en Firebase Console; revisa que coincidan con el proyecto objetivo de Mercado Pago.
2. Completa `FIREBASE_CONFIG`, los textos legales aprobados y los números de versión en el backend. Conserva `PORTAL_ENABLED=false` durante esta configuración.
3. En una terminal autorizada, selecciona el proyecto confirmado, inicia sesión en Firebase CLI y crea los secretos de **prueba** con los prompts de la CLI (no escribas valores en archivos o comandos):

```powershell
npx firebase use ID_PROYECTO_CONFIRMADO
npx firebase login
npx firebase functions:secrets:set MP_ACCESS_TOKEN
npx firebase functions:secrets:set MP_WEBHOOK_SECRET
```

4. Crea `functions/.env.ID_PROYECTO_CONFIRMADO` localmente con `PUBLIC_SITE_URL`, `LEGAL_CONDITIONS_VERSION`, `PRIVACY_POLICY_VERSION` y `PORTAL_ENABLED=false`. No incluyas tokens ni claves privadas en este archivo; está cubierto por `.gitignore`.
5. Ejecuta las pruebas indicadas arriba, valida sintaxis/configuración y revisa Firestore, Authentication, legal y seguridad en un proyecto de prueba.
6. Después de autorización expresa, despliega juntos los recursos necesarios:

```powershell
npx firebase deploy --only functions,firestore,hosting
```

7. Asigna el claim administrativo mediante el procedimiento anterior. Inicia sesión con esa cuenta verificada, define precios y fechas comerciales aprobadas para `plan-semestral` y/o `plan-anual`, y comprueba que las matrículas de prueba crean fechas correctas y el paquete inicial incluye matrícula + mensualidad 1.
8. Configura en el panel de Mercado Pago el webhook `https://DOMINIO_CONFIRMADO/api/mercado-pago/webhook` para eventos de órdenes y confirma que usa la misma clave guardada como `MP_WEBHOOK_SECRET`. El dominio es un dato que debe confirmar PREUC · C.
9. Solo después de que legal, pruebas y credenciales estén listas, establece `PORTAL_ENABLED=true` en `functions/.env.ID_PROYECTO_CONFIRMADO` y en `public/portal/portal.js`, y vuelve a desplegar los recursos afectados. Primero valida únicamente con cuentas y credenciales de prueba; producción requiere autorización y configuración de producción independiente.
10. Verifica los correos de Auth, el webhook firmado, el reintento idempotente, estados acreditados/no acreditados, comprobante PDF y permisos entre dos cuentas distintas antes de anunciar el portal.

No publiques solo el frontend si Functions y las reglas aún no están listos. La landing debe verificarse por separado y conservarse intacta. Esta tarea no ha desplegado servicios ni publicado cambios.

## Modelo comercial anual implementado

> Esta sección sustituye cualquier referencia anterior a planes semestrales o mensualidades de PREUC · C. El sistema activo usa una sola compra anual por operación y una matrícula anual por estudiante y año académico.

### Catálogo definitivo

- Lenguaje: $700.000 CLP anuales.
- Matemáticas M1: $550.000 CLP anuales.
- Matemáticas M2: $550.000 CLP anuales.
- Matrícula anual: $100.000 CLP por estudiante y año académico.

Las combinaciones se calculan sumando los precios individuales. La matrícula corresponde una sola vez por estudiante y año académico. Agregar cursos en el mismo año cobra únicamente los cursos adicionales. Estos precios viven en el backend como catálogo predeterminado y pueden administrarse desde Firestore mediante funciones protegidas.

### Colecciones nuevas

- `courses`: catálogo anual administrable.
- `promotions`: códigos porcentuales o fijos, vigencia, alcance y usos.
- `exemptions`: exenciones administrativas y registro de auditoría.
- `academicPeriods`: período académico configurable cuando se habilite por administración.
- `auditLog`: acciones administrativas con UID, registro afectado y valores anteriores/nuevos.
- `enrollments`: conserva `priceSnapshot`, cursos, matrícula, descuentos, exenciones y año académico.
- `payments`: conserva tipo `demo`, `mercado_pago` o `manual`, estado, monto y trazabilidad.

### Flujo actual implementado

1. La cuenta se registra e inicia sesión con Firebase Authentication.
2. El correo debe estar verificado para cotizar o comprar.
3. El apoderado selecciona un estudiante existente o registra una ficha nueva sin crear una cuenta Firebase para el alumno.
4. Selecciona año académico y uno o varios cursos activos.
5. El backend consulta el catálogo vigente y recalcula el total.
6. El backend identifica si corresponde cobrar matrícula y si el estudiante ya contrató cursos en ese año.
7. Se valida un código opcional según vigencia, usos, cursos y año académico.
8. Se crea una única operación pendiente con clave de idempotencia.
9. En modo DEMO puede simularse aprobado, pendiente o rechazado.
10. Solo un pago aprobado puede activar la inscripción; el comprobante PDF puede descargarse inmediatamente.

### Separación DEMO / real

Los parámetros backend `DEMO_PAYMENTS_ENABLED` y `REAL_PAYMENTS_ENABLED` están separados y por defecto permiten DEMO. El frontend debe mostrar el modo DEMO de forma visible. Las operaciones DEMO usan `provider: demo`, nunca generan órdenes ni consultas a Mercado Pago y no pueden convertirse en operaciones reales. El proveedor real permanece deshabilitado hasta tener credenciales de prueba, parámetros autorizados y validación completa.

### Administración disponible

El panel administrativo actual puede:

- Buscar apoderados y estudiantes.
- Crear o modificar cursos anuales con precio, descripción, estado y orden.
- Crear o modificar códigos promocionales por porcentaje o monto fijo.
- Registrar pagos manuales con monto, fecha, medio, referencia y observaciones.
- Confirmar manualmente una inscripción conservando el registro original.
- Descargar comprobantes internos de pagos confirmados.

Las funciones administrativas exigen custom claim `admin: true`, asignado exclusivamente desde backend. Las acciones críticas dejan trazabilidad en `auditLog`.

### Estado real de esta etapa

- Implementado localmente: catálogo anual, cálculo backend, matrícula por estudiante/año, cuotas del emisor no confusas con mensualidades PREUC · C, códigos, exenciones administrativas básicas, pago DEMO, pago manual y comprobante interno.
- Probado localmente: 10 pruebas unitarias de RUT, catálogo, combinaciones, matrícula, exenciones, promociones, estados DEMO/reales, HMAC y PDF.
- Pendiente de despliegue/configuración: Firebase SDK real, Firestore en producción, Authentication, reglas e índices, credenciales Mercado Pago, secretos, documentos legales aprobados y portal habilitado.
- No se han realizado despliegues, pagos reales, pruebas manuales en navegador ni ejecución de Vite por el agente.
