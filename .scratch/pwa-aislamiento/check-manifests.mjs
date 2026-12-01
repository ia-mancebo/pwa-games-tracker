/**
 * Chequeo de aislamiento entre PWAs del mismo origen (diagnóstico solape).
 *
 * Descarga los manifests desplegados de las dos apps del usuario y verifica:
 *   1. Cada manifest define `id` EXPLÍCITO (identidad estable ante cambios de
 *      ruta; sin id, Chrome deriva la identidad del start_url y un cambio de
 *      BASE rompe/re-liga las instalaciones ya hechas).
 *   2. No hay dos apps con el MISMO id derivado/explícito en el mismo origen
 *      (Chrome diría "ya está instalada" al instalar la segunda).
 *   3. start_url y scope resueltos quedan dentro de rutas distintas.
 *
 * Rojo = al menos una regla falla. Uso: node .scratch/pwa-aislamiento/check-manifests.mjs
 */

const APPS = [
  {
    name: 'Game Tracker (juegos)',
    origin: 'https://ia-mancebo.github.io',
    manifest: '/pwa-games-tracker/manifest.webmanifest',
  },
  {
    name: 'TVTime (series)',
    origin: 'https://ia-mancebo.github.io',
    manifest: '/pwa-series-tracker/manifest.webmanifest',
  },
];

/** Resuelve una URL relativa del manifest contra la URL del propio manifest. */
function resolveAgainst(manifestUrl, value) {
  if (typeof value !== 'string' || value === '') return null;
  return new URL(value, manifestUrl).href;
}

let failures = 0;
const ids = [];

for (const app of APPS) {
  const manifestUrl = app.origin + app.manifest;
  const res = await fetch(manifestUrl);
  if (!res.ok) {
    console.log(`✗ ${app.name}: manifest ${manifestUrl} → HTTP ${res.status}`);
    failures += 1;
    continue;
  }
  const manifest = await res.json();
  const startUrl = resolveAgainst(manifestUrl, manifest.start_url ?? '.');
  const scope = resolveAgainst(manifestUrl, manifest.scope ?? './');
  // Chrome: sin `id` explícito, la identidad de la PWA es el start_url resuelto.
  const id = typeof manifest.id === 'string' && manifest.id !== '' ? resolveAgainst(manifestUrl, manifest.id) : startUrl;
  const explicit = typeof manifest.id === 'string' && manifest.id !== '';

  const line = `${app.name}: id=${id}${explicit ? ' (explícito)' : ' (IMPLÍCITO = start_url)'}, start_url=${startUrl}, scope=${scope}`;
  if (!explicit) {
    console.log(`✗ ${line}  ← sin id explícito: la identidad cambia si la app se mueve de ruta`);
    failures += 1;
  } else {
    console.log(`✓ ${line}`);
  }
  ids.push({ name: app.name, id, scope });
}

// Regla 2: ids únicos por origen.
const byId = new Map();
for (const { name, id } of ids) {
  const prev = byId.get(id);
  if (prev) {
    console.log(`✗ Identidad duplicada: "${prev}" y "${name}" comparten id ${id} → Chrome trata la segunda instalación como "ya instalada"`);
    failures += 1;
  } else {
    byId.set(id, name);
  }
}

// Regla 3: scopes que no se solapen.
for (let i = 0; i < ids.length; i += 1) {
  for (let j = i + 1; j < ids.length; j += 1) {
    const a = ids[i];
    const b = ids[j];
    if (!a.scope || !b.scope) continue;
    if (a.scope.startsWith(b.scope) || b.scope.startsWith(a.scope)) {
      console.log(`✗ Scopes solapados: ${a.name} (${a.scope}) y ${b.name} (${b.scope})`);
      failures += 1;
    }
  }
}

if (failures > 0) {
  console.log(`\nROJO: ${failures} problema(s) de aislamiento de PWA.`);
  process.exit(1);
}
console.log('\nVERDE: manifests aislados correctamente.');
