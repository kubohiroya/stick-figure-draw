'use strict';
// Language follows the link, legacy preferences and browser locale.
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
  assert.equal(await page.locator('select').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'ja');
  await context.close();

  const context3 = await env.browser.newContext();
  const en = await open(context3, '?lang=en');
  assert.equal(await en.locator('h1').textContent(), 'Stick Figure Pose Maker');
  assert.equal(await en.locator('#undo').getAttribute('aria-label'), 'Undo');
  assert.equal(await en.evaluate(() => document.documentElement.lang), 'en');
  assert.equal(await en.evaluate(() => document.title), 'Stick Figure Pose Maker');
  await context3.close();
});

// ひらがな display is used only when a link asks for it with ?lang=ja-hira.
test('?lang=ja-hira shows ひらがな, only for that link', async () => {
  const context = await env.browser.newContext();
  const hira = await open(context, '?lang=ja-hira');
  assert.equal(await hira.locator('h1').textContent(), 'ぼうにんげんポーズメーカー');
  assert.equal(await hira.locator('#save').getAttribute('aria-label'), 'pose1.png をダウンロード');
  assert.equal(await hira.getByRole('button', { name: 'ばんざい' }).count(), 1);
  assert.equal(await hira.locator('select').count(), 0);
  assert.equal(await hira.evaluate(() => document.documentElement.lang), 'ja');

  // Not saved: the same browser opened without ?lang= is not ひらがな.
  assert.equal(await hira.evaluate(() => localStorage.getItem('stick-figure-draw:lang')), null);
  const again = await open(context);
  assert.equal(await again.locator('h1').textContent(), '棒人間ポーズメーカー');

  await context.close();

  // A ja-hira saved by an older version is not used without the link.
  const context2 = await env.browser.newContext({ locale: 'en-US' });
  await context2.addInitScript(() => localStorage.setItem('stick-figure-draw:lang', 'ja-hira'));
  assert.equal(await (await open(context2)).locator('h1').textContent(), '棒人間ポーズメーカー');
  await context2.close();
});

test('setup warnings follow ?lang=ja-hira', async () => {
  const context = await env.browser.newContext();
  const page = await open(context, '?ws=bad%20id&lang=ja-hira');
  assert.match(await page.locator('#message').textContent(), /ws のしていがただしくない/);
  await context.close();
});

test('the page before scripts run has no ひらがな-only text', async () => {
  const context = await env.browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(env.child + '/index.html');
  assert.equal(await page.title(), '棒人間ポーズメーカー');
  assert.equal(await page.locator('h1').textContent(), '棒人間ポーズメーカー');
  assert.equal(await page.locator('#save').getAttribute('aria-label'), 'pose1.png をダウンロード');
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

test('old preferences still apply and a link overrides them without saving', async () => {
  const context = await env.browser.newContext();
  await context.addInitScript(() => localStorage.setItem('stick-figure-draw:lang', 'en'));
  const page = await open(context);
  assert.equal(await page.locator('h1').textContent(), 'Stick Figure Pose Maker');
  assert.equal(await page.locator('#save').getAttribute('aria-label'), 'Download pose1.png');
  assert.equal(await page.locator('#tabs button').nth(1).textContent(), 'Pose 2');
  assert.equal(await page.getByRole('button', { name: 'Switch to Hands up' }).count(), 1);
  assert.equal(await page.locator('#canvas').getAttribute('aria-label'), 'Canvas for editing the stick figure pose');

  const forced = await open(context, '?lang=ja');
  assert.equal(await forced.locator('h1').textContent(), '棒人間ポーズメーカー');
  assert.equal(await forced.evaluate(() => localStorage.getItem('stick-figure-draw:lang')), 'en');
  await context.close();
});

test('messages and presets follow the language', async () => {
  const context = await env.browser.newContext();
  const page = await open(context, '?lang=en');
  await page.locator('#undo').click();
  await page.locator('#undo').click();
  assert.equal(await page.locator('#message').textContent(), 'Nothing more to undo.');

  await page.getByRole('button', { name: 'Arms out' }).click();
  const armL = await page.evaluate(() => JSON.parse(localStorage.getItem('stickman-pose-maker-v1')).poses[0].armL);
  assert.deepEqual(armL, [90, 0]);
  await context.close();
});

test('setup warnings are shown in the current language', async () => {
  const context = await env.browser.newContext();
  const page = await open(context, '?ws=bad%20id&lang=en');
  assert.match(await page.locator('#message').textContent(), /ws value is invalid/);
  await page.goto(env.child + '/index.html?ws=bad%20id&lang=ja');
  assert.match(await page.locator('#message').textContent(), /ws の指定が正しくない/);
  await context.close();
});
