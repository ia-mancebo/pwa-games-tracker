/**
 * Picker FSA y `startIn`: cada app recuerda SU último .json para que Chrome
 * no abra el «último directorio del origen», compartido con otra PWA servida
 * en la misma GitHub Pages.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { pickJsonText } from '../src/services/fsa.js';

/**
 * Handle mínimo: getFile devuelve el texto indicado.
 * @param {string} [text]
 * @returns {any}
 */
function makeHandle(text = '{}') {
  return {
    name: 'game-tracker.json',
    async getFile() {
      return new File([text], 'game-tracker.json', { type: 'application/json' });
    },
  };
}

/** Opciones recibidas por el último stub del picker. @type {any[]} */
let seen = [];

/**
 * Stub del picker que CAPTURA las opciones recibidas.
 * @param {any} handle
 */
function stubPicker(handle) {
  seen = [];
  /** @type {any} */ (self).showOpenFilePicker = async (/** @type {any} */ opts) => {
    seen.push(opts);
    return [handle];
  };
}

afterEach(() => {
  delete (/** @type {any} */ (self).showOpenFilePicker);
});

describe('pickJsonText y startIn propio', () => {
  it('con startIn lo pasa al picker sin tocar types ni multiple', async () => {
    const previous = makeHandle();
    stubPicker(makeHandle('{"ok":true}'));

    const res = await pickJsonText({ startIn: previous });

    expect(res.name).toBe('game-tracker.json');
    expect(res.text).toBe('{"ok":true}');
    expect(seen).toHaveLength(1);
    expect(seen[0].startIn).toBe(previous);
    expect(seen[0].multiple).toBe(false);
    expect(seen[0].types).toHaveLength(1);
    expect(seen[0].types[0].accept['application/json']).toEqual(['.json']);
  });

  it('sin options (o con startIn null) no añade la clave startIn', async () => {
    stubPicker(makeHandle());

    await pickJsonText();
    await pickJsonText({ startIn: null });

    expect(seen).toHaveLength(2);
    expect('startIn' in seen[0]).toBe(false);
    // Chrome lanza TypeError si recibe startIn: null.
    expect('startIn' in seen[1]).toBe(false);
  });
});
