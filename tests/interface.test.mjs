import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const STATIC = new URL('../static/', import.meta.url);
const read = (name) => readFileSync(new URL(name, STATIC), 'utf8');
globalThis.location = { search: '?lang=es', pathname: '/', hash: '' };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { documentElement: {} };
globalThis.window = globalThis;
globalThis.customElements = { whenDefined: () => new Promise(() => {}) };
const modules = readdirSync(STATIC).filter((f) => f.endsWith('.js') && f !== 'theme.js');
const ui = await import(new URL('ui.js', STATIC));

test('every module takes from the others only what they export, and the server hands out each one', () => {
  const server = readFileSync(new URL('../mercator.py', import.meta.url), 'utf8');
  const exported = Object.fromEntries(modules.map((file) => [file, new Set([...read(file).matchAll(/export (?:async )?(?:function|const|class) (\w+)/g)].map((m) => m[1]))]));
  for (const file of modules) {
    assert.ok(server.includes(`"${file.slice(0, -3)}"`), file);
    for (const [, names, from] of read(file).matchAll(/import \{([^}]+)\} from '\.\/([\w.]+)'/g)) {
      for (const name of names.split(',').map((x) => x.trim()).filter(Boolean)) assert.ok(exported[from].has(name), `${file}: ${name} from ${from}`);
    }
  }
});

test('figures, dates and sizes read as a person writes them', () => {
  assert.equal(ui.num(17972), '17.972');
  assert.equal(ui.money('4.5', 'EUR').replace(/\s/g, ' '), '4,50 €');
  assert.equal(ui.money('', 'EUR'), '');
  assert.equal(ui.hour('2026-12-23T19:30:00'), '19:30');
  assert.equal(ui.hour('2026-12-23'), '');
  assert.equal(ui.size(120000), '120 kB');
  assert.equal(ui.plural(1, 'venta', 'ventas', 'sale', 'sales'), '1 venta');
  assert.equal(ui.far(ui.dayKey(new Date())), 'hoy');
});

test('another post from this one keeps its content and leaves identity, dates and results behind', async () => {
  const { copyOf } = await import(new URL('posts.js', STATIC));
  const source = { platform: 'youtube', title: 'Source', caption: 'Edited here', hashtags: '#qa', media_ref: 'hoard://lumiere/render/fake', notes: 'Note', status: 'published', scheduled_at: '2026-10-20', published_at: '2026-10-21', url: 'https://example.com/old' };
  const before = structuredClone(source);
  assert.deepEqual(copyOf(source), { platform: 'youtube', title: 'Source', caption: 'Edited here', hashtags: '#qa', media_ref: 'hoard://lumiere/render/fake', notes: 'Note' });
  assert.deepEqual(source, before);
});

test('a saved price is shown without idle zeros and with the comma of the language', async () => {
  const { comma } = await import(new URL('launches.js', STATIC));
  assert.deepEqual(['4.50', '120.0', '6.00', '', '0'].map(comma), ['4,50', '120', '6', '', '']);
});

test('a CSV heading is split whatever its separator and quotes', async () => {
  const { header } = await import(new URL('sales.js', STATIC));
  assert.deepEqual(header('\uFEFFFecha;"Producto; pieza";Importe\n1;2;3'), ['Fecha', 'Producto; pieza', 'Importe']);
  assert.deepEqual(header('date,"a ""b""",amount'), ['date', 'a "b"', 'amount']);
});

test('how long a print takes and what a series is doing read at a glance', async () => {
  const { lasts, step } = await import(new URL('series.js', STATIC));
  assert.deepEqual([20, 710, 7284, 36000].map(lasts), ['1 min', '12 min', '2 h 01 min', '10 h 00 min']);
  assert.deepEqual(['photos 3/10', 'listing', ''].map(step), ['Fotos, 3 de 10', 'Ficha', 'Empezando']);
});
