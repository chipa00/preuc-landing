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

| Comando | Acción |
|---|---|
| `npm run dev` | Inicia Vite para desarrollo local |
| `npm run preview` | Inicia la vista previa local de Vite |
| `npm run deploy` | Despliega solo Firebase Hosting |
| `npm run firebase:login` | Abre el inicio de sesión interactivo de Firebase |
| `npm run firebase:init` | Inicia manualmente la configuración interactiva de Hosting |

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
    "ignore": [
      "firebase.json",
      "**/.*",
      "**/node_modules/**"
    ],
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
