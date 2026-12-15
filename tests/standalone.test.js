'use strict';
// The standalone app (no query string) must keep working exactly as before.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { setup, dragJoint, pngSize } = require('./helpers');

let env;
before(async () => {
  env = await setup();
});
after(async () => {
  await env.close();
});

async function open(context, init) {
  const page = await context.newPage();
  if (init) await page.addInitScript(init);
  const messages = [];
  page.on('console', (m) => messages.push(m.text()));
  // The strings below are the Japanese ones, so pin that language.
  await page.goto(env.child + '/index.html?lang=ja');
  await page.locator('#canvas').waitFor();
  return { page, frame: page.mainFrame(), messages };
}
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stickman-pose-maker-v1')));

test('layout: header, 4 pose tabs, no confirm button', async () => {
  const context = await env.browser.newContext();
  const { page } = await open(context);
  assert.equal(await page.locator('h1').textContent(), '棒人間ポーズメーカー');
  assert.equal(await page.locator('#tabs button').count(), 4);
  assert.equal(await page.locator('#confirm').count(), 0);
  assert.equal(await page.locator('#copy').textContent(), '画像をコピー');
  assert.deepEqual(await page.locator('h2').allTextContents(), ['どのポーズ？', '動かし方']);
  assert.equal(await page.locator('.tools button svg, #save svg').count(), 4);
  assert.equal(await page.locator('#save').getAttribute('aria-label'), 'pose1.png をダウンロード');
  assert.equal(await page.evaluate(() => document.body.classList.contains('embed')), false);
  await context.close();
});

test('preset thumbnails match the applied poses and icon tooltips explain the controls', async () => {
  const context = await env.browser.newContext({ viewport: { width: 390, height: 844 } });
  const { page } = await open(context);
  const canvas = await page.locator('#canvas').boundingBox();
  const save = await page.locator('#save').boundingBox();
  assert.ok(save.y >= canvas.y && save.y - canvas.y < 16);
  const rightGap = canvas.x + canvas.width - save.x - save.width;
  assert.ok(rightGap >= 0 && rightGap < 16);
  const thumbs = new Set();
  for (const name of ['気をつけ', '万歳', '両手横', '走る']) {
    const label = '「' + name + '」のポーズにする';
    const button = page.getByRole('button', { name: label });
    await button.hover();
    const tooltip = await button.evaluate((b) => {
      const style = getComputedStyle(b, '::after');
      return [style.visibility, style.content];
    });
    assert.deepEqual(tooltip, ['visible', JSON.stringify(label)]);
    const src = await button.locator('img').getAttribute('src');
    thumbs.add(src);
    await button.click();
    assert.equal(await page.locator('#tabs img').first().getAttribute('src'), src);
  }
  assert.equal(thumbs.size, 4);
  await page.keyboard.press('Tab');
  const undo = page.getByRole('button', { name: '一つ戻す' });
  assert.equal(await undo.evaluate((b) => getComputedStyle(b, '::after').visibility), 'visible');
  await page.getByRole('button', { name: '左右反転する' }).click();
  await page.getByRole('button', { name: '最初のポーズに戻す' }).click();
  assert.equal(await page.locator('#tabs img').first().getAttribute('src'), [...thumbs][0]);
  await context.close();
});

test('drag, undo (button and Ctrl+Z), mirror, tabs, and persistence after reload', async () => {
  const context = await env.browser.newContext();
  const { page, frame } = await open(context);
  await dragJoint(page, frame, 'handR', 80, -120);
  const dragged = await state(page);
  assert.notDeepEqual(dragged.poses[0].armR, [165, 0]);

  await page.locator('#undo').click();
  assert.deepEqual((await state(page)).poses[0].armR, [165, 0]);
  await page.locator('#undo').click();
  assert.equal(await page.locator('#message').textContent(), 'これ以上戻せません。');

  await dragJoint(page, frame, 'hip', -100, 0);
  const moved = (await state(page)).poses[0].x;
  assert.ok(moved < 300);
  await page.keyboard.press('Control+z');
  assert.equal((await state(page)).poses[0].x, 360);

  await dragJoint(page, frame, 'hip', -100, 0);
  const x = (await state(page)).poses[0].x;
  await page.locator('#mirror').click();
  assert.ok(Math.abs((await state(page)).poses[0].x - (720 - x)) < 1e-9);

  await page.locator('#tabs button').nth(2).click();
  assert.equal(await page.locator('#save').getAttribute('aria-label'), 'pose3.png をダウンロード');
  await page.getByRole('button', { name: '「万歳」のポーズにする' }).click();
  const saved = await state(page);
  assert.equal(saved.current, 2);
  assert.equal(saved.poses.length, 4);
  assert.deepEqual(saved.poses[2].armL, [35, 10]);

  await page.reload();
  assert.deepEqual(await state(page), saved);
  assert.equal(await page.locator('#tabs button').nth(2).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#save').getAttribute('aria-label'), 'pose3.png をダウンロード');
  await context.close();
});

test('save downloads poseN.png at 720x720', async () => {
  const context = await env.browser.newContext({ acceptDownloads: true });
  const { page } = await open(context);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
  assert.equal(download.suggestedFilename(), 'pose1.png');
  const buf = fs.readFileSync(await download.path());
  assert.deepEqual(pngSize(buf), { width: 720, height: 720 });
  assert.match(await page.locator('#message').textContent(), /pose1\.png/);
  await context.close();
});

test('filename keeps a Japanese name across slots and adds the PNG extension', async () => {
  const context = await env.browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  const query = new URLSearchParams({ filename: '決めポーズ 1＆2', lang: 'ja' });
  await page.goto(env.child + '/index.html?' + query);
  const name = '決めポーズ 1＆2.png';
  const save = page.locator('#save');
  assert.equal(await save.getAttribute('aria-label'), name + ' をダウンロード');
  await page.locator('#tabs button').nth(2).click();
  assert.equal(await save.getAttribute('aria-label'), name + ' をダウンロード');
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
  assert.equal(download.suggestedFilename(), name);
  assert.deepEqual(pngSize(fs.readFileSync(await download.path())), { width: 720, height: 720 });
  assert.ok((await page.locator('#message').textContent()).includes(name));
  await context.close();
});

test('empty or invalid filename falls back to the selected slot', async () => {
  const context = await env.browser.newContext();
  const page = await context.newPage();
  for (const filename of ['', '  ', '.png', '../a', 'a\\b', 'a:b', 'a\nb', 'NUL.png', 'あ'.repeat(90)]) {
    await page.goto(env.child + '/index.html?' + new URLSearchParams({ filename }));
    await page.locator('#tabs button').nth(1).click();
    assert.equal(await page.locator('#save').getAttribute('aria-label'), 'pose2.png をダウンロード', filename);
  }
  await context.close();
});

test('copy writes a PNG to the clipboard', async () => {
  const context = await env.browser.newContext();
  const { page } = await open(context, () => {
    window.__copied = [];
    navigator.clipboard.write = async (items) => {
      window.__copied.push(...items.map((i) => i.types));
    };
  });
  await page.locator('#copy').click();
  await page.locator('#message', { hasText: 'コピーしました' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.__copied), [['image/png']]);
  assert.equal(await page.locator('#copy-fallback').isVisible(), false);
  await context.close();
});

test('copy failure shows an alternative (image to copy manually / save)', async () => {
  const context = await env.browser.newContext();
  const { page } = await open(context, () => {
    navigator.clipboard.write = async () => {
      throw new DOMException('denied', 'NotAllowedError');
    };
  });
  await page.locator('#copy').click();
  await page.locator('#copy-fallback').waitFor();
  assert.match(await page.locator('#message').textContent(), /コピーできませんでした/);
  assert.match(await page.locator('#copy-fallback').textContent(), /右クリック/);
  const size = await page.locator('#copy-fallback-img').evaluate(async (img) => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  assert.deepEqual(size, [720, 720]);
  // Editing the pose hides the stale fallback image.
  await page.locator('#mirror').click();
  assert.equal(await page.locator('#copy-fallback').isVisible(), false);
  await context.close();
});

test('standalone page sends no postMessage even inside an iframe', async () => {
  const context = await env.browser.newContext();
  const page = await context.newPage();
  await page.goto(env.parent + '/tests/fixtures/parent.html?src=' + encodeURIComponent(env.child + '/index.html'));
  await page.frameLocator('#child').locator('#canvas').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => received.length), 0);
  await context.close();
});
