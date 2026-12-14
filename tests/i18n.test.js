'use strict';
// Language switching: ?lang= query, the in-page select, and the saved choice.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let env;
before(async () => {
  env = await setup();
});
after(async () => {
  await env.close();
});

async function open(context, query = '') {
  const page = await context.newPage();
  await page.goto(env.child + '/index.html' + query);
  await page.locator('#canvas').waitFor();
  return page;
}

test('Japanese browser: default is Japanese (漢字かな混じり); ?lang=en selects English', async () => {
  const context = await env.browser.newContext();
  const page = await open(context);
  assert.equal(await page.locator('h1').textContent(), '棒人間ポーズメーカー');
  assert.equal(await page.locator('#lang').inputValue(), 'ja');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'ja');
  await context.close();

  const context3 = await env.browser.newContext();
  const en = await open(context3, '?lang=en');
  assert.equal(await en.locator('h1').textContent(), 'Stick Figure Pose Maker');
  assert.equal(await en.locator('#undo').textContent(), 'Undo');
  assert.equal(await en.evaluate(() => document.documentElement.lang), 'en');
  assert.equal(await en.evaluate(() => document.title), 'Stick Figure Pose Maker');
  await context3.close();
});

// The ひらがな-only display was withdrawn: it is not offered, and old links or
// old saved choices that ask for it get the normal Japanese display.
test('ひらがな display is not offered; old ja-hira links and saved choices show Japanese', async () => {
  const context = await env.browser.newContext();
  const page = await open(context);
  assert.deepEqual(await page.locator('#lang option').evaluateAll((os) => os.map((o) => o.value)), ['ja', 'en']);

  const old = await open(context, '?lang=ja-hira');
  assert.equal(await old.locator('h1').textContent(), '棒人間ポーズメーカー');
  assert.equal(await old.locator('#save').textContent(), 'pose1.png で保存');
  assert.equal(await old.locator('#lang').inputValue(), 'ja');
  await context.close();

  const context2 = await env.browser.newContext({ locale: 'en-US' });
  await context2.addInitScript(() => localStorage.setItem('stick-figure-draw:lang', 'ja-hira'));
  const saved = await open(context2);
  assert.equal(await saved.locator('h1').textContent(), '棒人間ポーズメーカー');
  await context2.close();
});

test('the page before scripts run has no ひらがな-only text', async () => {
  const context = await env.browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(env.child + '/index.html');
  assert.equal(await page.title(), '棒人間ポーズメーカー');
  assert.equal(await page.locator('h1').textContent(), '棒人間ポーズメーカー');
  assert.equal(await page.locator('#save').textContent(), 'pose1.png で保存');
  await context.close();
});

test('without a saved choice or ?lang=, the browser language decides', async () => {
  const ja = await env.browser.newContext({ locale: 'ja-JP' });
  assert.equal(await (await open(ja)).locator('h1').textContent(), '棒人間ポーズメーカー');
  await ja.close();

  const en = await env.browser.newContext({ locale: 'en-US' });
  assert.equal(await (await open(en)).locator('h1').textContent(), 'Stick Figure Pose Maker');
  await en.close();

  const fr = await env.browser.newContext({ locale: 'fr-FR' });
  assert.equal(await (await open(fr)).locator('h1').textContent(), 'Stick Figure Pose Maker');
  await fr.close();
});

test('an unknown ?lang= falls back to the browser language', async () => {
  const context = await env.browser.newContext();
  const page = await open(context, '?lang=fr');
  assert.equal(await page.locator('h1').textContent(), '棒人間ポーズメーカー');
  await context.close();
});

test('switching in the page changes all text, and the choice is kept after reload', async () => {
  const context = await env.browser.newContext();
  const page = await open(context);
  await page.locator('#lang').selectOption('en');
  assert.equal(await page.locator('h1').textContent(), 'Stick Figure Pose Maker');
  assert.equal(await page.locator('#save').textContent(), 'Save pose1.png');
  assert.equal(await page.locator('#tabs button').nth(1).textContent(), 'Pose 2');
  assert.equal(await page.locator('#presets button', { hasText: 'Hands up' }).count(), 1);
  assert.equal(await page.locator('#canvas').getAttribute('aria-label'), 'Canvas for editing the stick figure pose');

  await page.reload();
  assert.equal(await page.locator('#lang').inputValue(), 'en');
  assert.equal(await page.locator('h1').textContent(), 'Stick Figure Pose Maker');

  await page.locator('#lang').selectOption('ja');
  assert.equal(await page.locator('h1').textContent(), '棒人間ポーズメーカー');
  assert.equal(await page.locator('#presets button', { hasText: '万歳' }).count(), 1);

  // An explicit ?lang= still wins over the saved choice.
  const forced = await open(context, '?lang=en');
  assert.equal(await forced.locator('h1').textContent(), 'Stick Figure Pose Maker');
  await context.close();
});

test('messages and presets follow the language', async () => {
  const context = await env.browser.newContext();
  const page = await open(context, '?lang=en');
  await page.locator('#undo').click();
  await page.locator('#undo').click();
  assert.equal(await page.locator('#message').textContent(), 'Nothing more to undo.');

  await page.locator('#presets button', { hasText: 'Arms out' }).click();
  const armL = await page.evaluate(() => JSON.parse(localStorage.getItem('stickman-pose-maker-v1')).poses[0].armL);
  assert.deepEqual(armL, [90, 0]);
  await context.close();
});

test('setup warnings are shown in the current language', async () => {
  const context = await env.browser.newContext();
  const page = await open(context, '?ws=bad%20id&lang=en');
  assert.match(await page.locator('#message').textContent(), /ws value is invalid/);
  await page.locator('#lang').selectOption('ja');
  assert.match(await page.locator('#message').textContent(), /ws の指定が正しくない/);
  await context.close();
});
