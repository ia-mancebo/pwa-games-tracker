# Aislamiento entre PWAs del mismo origen (Game Tracker ↔ TVTime)

## Síntomas reportados

1. Las apps «reconectan al fichero .json de la otra» (en PWA instalada y en pestaña).
2. Al intentar instalar una teniendo la otra instalada, Chrome dice «ya está instalada».

Escenario: esta app en `https://ia-mancebo.github.io/pwa-games-tracker/`; TVTime
(app independiente, series) en `https://ia-mancebo.github.io/pwa-series-tracker/`.
Mismo origen; rutas distintas.

## Causas verificadas

- **Almacenamiento de código: descartado.** Inventarios comparados del código
  desplegado de ambas: BDs IDB (`game-tracker` vs `tvtime-store`/`tvtime-cache`),
  cachés SW (`workbox-precache-*`/`covers-v1` vs `tvtime-shell-*`/`tvtime-images-v1`),
  OPFS (patrones `backup-N.json` vs `tvtime-data.*.bak` disjuntos), sin
  localStorage ni Web Locks en TVTime. Sin colisión.
- **Memoria del picker compartida por origen (causa del pick cruzado).** Ninguna
  de las dos apps pasa `startIn` al picker → Chrome abre el «último directorio
  del origen» → los dos `.json` con nombres parecidos aparecen juntos. En esta
  app el pick cruzado no se persiste (validateDoc exige `schema`); en TVTime
  `adoptResult` persiste el handle ANTES de validar y «Abrir fichero» reabre en
  silencio el handle guardado; su `initialize(handle)` puede sobrescribir un
  fichero ajeno con un doc vacío de TVTime (riesgo de datos, su repo).
- **Identidad PWA derivada del start_url (riesgo «ya está instalada»).** Ambos
  manifests sin `id` explícito; el BASE de esta app ya cambió una vez
  (`/game-tracker/` → `/pwa-games-tracker/`). Los iconos instalados del usuario
  abren las apps correctas; el estado sucio histórico del navegador explica el
  resto.

## Fix aplicado (este repo)

- `vite.config.js`: `manifest.id: '/pwa-games-tracker/'` — identidad explícita
  que iguala el id implícito actual (instalaciones existentes quedan ligadas).
- `src/services/fsa.js` + `src/data/filelink.js` + `src/views/welcome.js`:
  `pickJsonText({ startIn })`; los pickers de esta app abren a partir del
  handle guardado de ESTA app (memoria propia, no del origen).
- Tests: `tests/fsa.test.js` (nuevo), `tests/filelinkRestore.test.js` y
  `tests/pwa.test.js` (extendidos). Suite completa verde (701 tests).

## Chequeo de despliegue

`node .scratch/pwa-aislamiento/check-manifests.mjs` verifica los manifests EN
VIVO de las dos apps: id explícito, ids únicos por origen, scopes no solapados.
Queda en ROJO hasta desplegar; tras el deploy debe dar VERDE.

## Pendiente (repo de TVTime, fuera de este alcance)

1. Persistir el handle solo tras validar el fichero (`adoptResult`).
2. `initialize()` no debe escribir nunca en un handle cuyo contenido no validó
   como fichero propio (o exigir confirmación destructiva explícita).
3. `manifest.id: '/pwa-series-tracker/'` + `startIn` con su handle guardado.
