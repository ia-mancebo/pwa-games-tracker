/**
 * [DEBUG-tagloop] Bucle de feedback: «no se puede añadir etiqueta propia desde
 * el móvil, imposible pulsar Enter».
 *
 * Arranca vite, emula móvil (360×740 táctil, UA Android Pixel 7), pasa la
 * puerta de bienvenida, da de alta un juego manual, abre la Ficha y reproduce
 * el flujo real del editor de etiquetas: TOQUE en [data-tag-add] (eventos
 * touch), tecleo con eventos reales y Enter con eventos reales (los mismos
 * keydown que envía el teclado virtual: key='Enter', keyCode 13).
 *
 * RED si: el toque no enfoca el campo, el tecleo no llega al campo, o el chip
 * #<tag> no aparece tras el Enter. GREEN si la etiqueta se añade.
 *
 * Instrumentación: listener en window captura los eventos de teclado/input en
 * window.__taglog para diagnosticar qué llegó y qué no.
 *
 * Uso: node .scratch/tag-enter-movil/repro.mjs
 * Variante IME: GT_TAG_IME=1 envía el Enter como lo hacen algunos teclados
 * Android (key='Unidentified', keyCode=229) para reproducir el fallo real.
 * Variante BOTÓN: GT_TAG_BTN=1 confirma pulsando el botón visible
 * [data-tag-add-confirm] con toque real en lugar de la tecla Enter.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GT_TAG_PORT) || 5197;
const APP_URL = `http://127.0.0.1:${PORT}/pwa-games-tracker/`;

const TAG = 'prueba-movil';

const UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

function spawnVite() {
  const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d));
  child.stderr.on('data', (d) => (logs += d));
  return { child, logs };
}

async function waitForServer(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      /* aún arrancando */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function clickSel(page, selector) {
  const ok = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    el.click();
    return true;
  }, selector);
  if (!ok) throw new Error(`[harness] selector no encontrado: ${selector}`);
}

const server = spawnVite();
if (!(await waitForServer(APP_URL, 30000))) {
  console.error('RED: vite no arrancó\n' + server.logs);
  server.child.kill();
  process.exit(1);
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'shell',
  args: ['--no-first-run', '--disable-extensions', '--disable-gpu'],
});

let verdict = 'RED';
try {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', (err) => console.error('[pageerror]', err.message));
  await page.emulate({
    viewport: { width: 360, height: 740, isMobile: true, deviceScaleFactor: 2, hasTouch: true },
    userAgent: UA,
  });

  // Puerta de bienvenida → biblioteca nueva → alta manual.
  await page.goto(APP_URL, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('[data-action="new"]', { timeout: 15000 });
  await clickSel(page, '[data-action="new"]');
  await page.waitForSelector('[data-add-game]', { timeout: 10000 });
  await clickSel(page, '[data-add-game]');
  await page.waitForSelector('[data-manual-pane]', { timeout: 5000 });
  await page.$eval(
    'input[name="title"]',
    (el) => {
      el.value = 'Hades';
    }
  );
  await clickSel(page, '.status-chip[data-status="playing"]');
  await clickSel(page, '[data-save-add]');
  await page.waitForFunction(() => !document.querySelector('.add-layer'), { timeout: 5000 });

  // Abrir la Ficha.
  await page.evaluate(() => {
    const card = [...document.querySelectorAll('.card[data-game-id]')].find(
      (c) => c.getAttribute('title') === 'Hades'
    );
    if (!card) throw new Error('tarjeta de Hades no encontrada');
    card.click();
  });
  await page.waitForSelector('.ficha', { timeout: 5000 });
  await page.waitForSelector('[data-tag-add]', { timeout: 5000 });

  // [DEBUG-tagloop] captura de eventos de teclado/input alrededor del campo.
  await page.evaluate(() => {
    window.__taglog = [];
    const log = (type) => (e) => {
      const t = e.target instanceof Element ? e.target.tagName.toLowerCase() : String(e.target);
      window.__taglog.push(
        `${type} key=${e.key ?? '-'} trusted=${e.isTrusted} target=${t}`
      );
    };
    for (const type of ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'change', 'submit']) {
      window.addEventListener(type, log(type), true);
    }
  });

  // 1) TOQUE real en el campo (touchstart/touchend → focus).
  const input = await page.$('[data-tag-add]');
  if (!input) throw new Error('[harness] [data-tag-add] no está en el DOM');
  await input.tap();

  const afterTap = await page.evaluate(() => {
    const a = document.activeElement;
    return {
      active: a instanceof Element ? a.tagName.toLowerCase() : String(a),
      isTagAdd: a instanceof Element && a.matches('[data-tag-add]'),
    };
  });

  // 2) Tecleo real.
  await page.keyboard.type(TAG, { delay: 40 });
  const typed = await page.$eval('[data-tag-add]', (el) => el.value);

  // 3) Confirmación: por defecto, Enter real (los mismos eventos que el
  //    teclado virtual envía al campo enfocado: keydown key='Enter', keyCode
  //    13). GT_TAG_IME=1 lo envía como algunos IME Android: key='Unidentified',
  //    keyCode=229. GT_TAG_BTN=1 confirma con el botón visible (toque real).
  if (process.env.GT_TAG_IME === '1') {
    const client = await page.createCDPSession();
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Unidentified',
      code: '',
      windowsVirtualKeyCode: 229,
      nativeVirtualKeyCode: 229,
    });
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Unidentified',
      code: '',
      windowsVirtualKeyCode: 229,
      nativeVirtualKeyCode: 229,
    });
  } else if (process.env.GT_TAG_BTN === '1') {
    const btn = await page.$('[data-tag-add-confirm]');
    if (!btn) throw new Error('[harness] botón [data-tag-add-confirm] no está en el DOM');
    await btn.tap();
  } else {
    await page.keyboard.press('Enter');
  }

  // 4) Señal: ¿aparece el chip #<TAG> en la sección de etiquetas?
  let chipAppeared = false;
  try {
    await page.waitForFunction(
      (tag) => {
        const sec = document.querySelector('[data-sec="tags"]');
        return !!sec && !!sec.querySelector(`[data-tag-remove="${tag}"]`);
      },
      { timeout: 3000 },
      TAG
    );
    chipAppeared = true;
  } catch {
    chipAppeared = false;
  }

  const afterEnter = await page.evaluate(() => ({
    value: document.querySelector('[data-tag-add]')?.value ?? null,
    log: window.__taglog,
  }));

  const inputCleared = afterEnter.value === '';
  const ok = afterTap.isTagAdd && typed === TAG && chipAppeared && inputCleared;
  verdict = ok ? 'GREEN' : 'RED';

  console.log(`\n${verdict} · etiqueta "${TAG}" desde móvil emulado`);
  console.log(`  toque enfoca [data-tag-add]: ${afterTap.isTagAdd} (activeElement=${afterTap.active})`);
  console.log(`  tecleo llegó al campo: value="${typed}"`);
  console.log(`  chip #${TAG} tras Enter: ${chipAppeared}`);
  console.log(`  campo limpiado tras Enter: ${inputCleared} (value="${afterEnter.value}")`);
  console.log('  eventos capturados (window.__taglog):');
  for (const line of afterEnter.log) console.log(`    ${line}`);
  if (!ok) process.exitCode = 1;
} catch (err) {
  console.error(`RED: ${err?.message ?? err}`);
  console.error(err?.stack);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.child.kill();
}
console.log(`\n[DEBUG-tagloop] veredicto: ${verdict}`);
