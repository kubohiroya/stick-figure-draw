'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup, dragJoint } = require('./helpers');

let env;
before(async () => {
  env = await setup();
});
after(async () => {
  await env.close();
});

const childUrl = (extra = '') =>
  env.child + '/index.html?embed=1&slots=1&ws=test-ws&parentOrigin=' + encodeURIComponent(env.parent) + extra;
const parentUrl = (origin, src, sibling) =>
  origin +
  '/tests/fixtures/parent.html?src=' +
  encodeURIComponent(src) +
  (sibling ? '&sibling=' + encodeURIComponent(sibling) : '');

async function openParent(context, origin = env.parent, src = childUrl(), sibling) {
  const page = await context.newPage();
  await page.goto(parentUrl(origin, src, sibling));
  const frame = page.frameLocator('#child');
  await frame.locator('#canvas').waitFor();
  return { page, frame };
}
const isReady = (m) => m.type === 'ready';

test('ready, 1-pose embed layout, confirm delivers a 720x720 PNG without handles, re-edit', async () => {
  const context = await env.browser.newContext();
  await context.addInitScript(() => {
    navigator.clipboard.write = async ([item]) => {
      window.copied = await item.getType('image/png');
    };
  });
  const { page, frame } = await openParent(context);
  const ready = await page.evaluate(() => waitFor((m) => m.type === 'ready'));
  assert.deepEqual(ready, {
    protocol: 'stick-figure-draw',
    version: 1,
    type: 'ready',
    payload: { slots: 1, capabilities: ['export', 'get-state', 'set-state', 'reset', 'confirm'] },
  });
  assert.equal(await frame.locator('header').isVisible(), false);
  assert.equal(await frame.locator('#tabs-section').isVisible(), false);
  assert.equal(await frame.locator('#confirm').count(), 0);
  assert.equal(await frame.locator('#save').isVisible(), true);
  assert.equal(await frame.locator('#copy').textContent(), '決定して画像をコピー');

  // Edit and confirm.
  await dragJoint(page, frame, 'handR', 60, -150);
  await frame.locator('#copy').click();
  const first = await page.evaluate(async () => {
    const m = await waitFor((x) => x.type === 'confirm');
    return { msg: { ...m, payload: { ...m.payload, png: undefined } }, stats: await analyzePng(m.payload.png) };
  });
  await frame.locator('#message', { hasText: '画像をコピーしました' }).waitFor();
  const copied = await frame.locator('#copy').evaluate(async () => {
    return [...new Uint8Array(await window.copied.arrayBuffer())];
  });
  const sent = await page.evaluate(async () => {
    const { png } = received.find((m) => m.type === 'confirm').payload;
    return [...new Uint8Array(await png.arrayBuffer())];
  });
  assert.deepEqual(copied, sent);
  assert.equal(first.msg.requestId, undefined);
  assert.equal(first.msg.payload.slot, 1);
  assert.equal(first.msg.payload.width, 720);
  assert.equal(first.msg.payload.height, 720);
  assert.equal(first.stats.type, 'image/png');
  assert.deepEqual(first.stats.signature, [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(first.stats.width, 720);
  assert.equal(first.stats.height, 720);
  assert.equal(first.stats.colored, 0, 'no colored handle pixels');
  assert.ok(first.stats.dark > 1000, 'black figure lines exist');
  assert.ok(first.stats.white > 720 * 720 * 0.8, 'white background');

  // The on-screen canvas does show handles (sanity check of the "no handles" test).
  const screenColored = await frame.locator('#canvas').evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, 720, 720).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 24) n++;
    return n;
  });
  assert.ok(screenColored > 1000);

  // Re-edit and confirm again: a new, different PNG arrives.
  await dragJoint(page, frame, 'footL', -80, -60);
  await frame.locator('#copy').click();
  const second = await page.evaluate(async () => {
    const all = () => received.filter((x) => x.type === 'confirm');
    await waitFor(() => all().length >= 2);
    return analyzePng(all()[1].payload.png);
  });
  assert.equal(second.width, 720);
  assert.equal(second.colored, 0);
  assert.notEqual(second.hash, first.stats.hash);
  await context.close();
});

test('clipboard denial still confirms once and offers manual copying', async () => {
  const context = await env.browser.newContext();
  await context.addInitScript(() => {
    navigator.clipboard.write = async () => {
      throw new DOMException('denied', 'NotAllowedError');
    };
  });
  const { page, frame } = await openParent(context);
  await frame.locator('#copy').click();
  await frame.locator('#copy-fallback').waitFor();
  assert.match(await frame.locator('#message').textContent(), /決定しました。.*コピーできませんでした/);
  const confirmations = await page.evaluate(async () => {
    await waitFor((m) => m.type === 'confirm');
    return received.filter((m) => m.type === 'confirm').map((m) => m.payload.png.type);
  });
  assert.deepEqual(confirmations, ['image/png']);
  await context.close();
});

test('confirmation does not wait for clipboard permission or show a stale image after editing', async () => {
  const context = await env.browser.newContext();
  await context.addInitScript(() => {
    navigator.clipboard.write = () => new Promise((_, reject) => {
      window.denyCopy = () => reject(new DOMException('denied', 'NotAllowedError'));
    });
  });
  const { page, frame } = await openParent(context);
  await frame.locator('#copy').click();
  await page.evaluate(() => waitFor((m) => m.type === 'confirm'));
  await frame.getByRole('button', { name: '「万歳」のポーズにする' }).click();
  await frame.locator('#copy').evaluate(() => window.denyCopy());
  assert.equal(await frame.locator('#copy-fallback').isVisible(), false);
  assert.equal(await frame.locator('#message').textContent(), '');
  await context.close();
});

test('export / get-state / set-state / reset with requestId', async () => {
  const context = await env.browser.newContext();
  const { page } = await openParent(context);
  await page.evaluate(() => waitFor((m) => m.type === 'ready'));

  const st = await page.evaluate(() => request('get-state'));
  assert.equal(st.type, 'state');
  assert.match(st.requestId, /^req-/);
  assert.equal(st.payload.state.current, 1);
  assert.equal(st.payload.state.poses.length, 1);

  const pose = { x: 300, y: 420, spine: -80, head: 10, armL: [40, 20], armR: [-40, -20], legL: [110, 10], legR: [70, -10] };
  const set = await page.evaluate((p) => request('set-state', { state: { poses: [p] } }), pose);
  assert.equal(set.type, 'state');
  assert.deepEqual(set.payload.state.poses[0], pose);

  const exp = await page.evaluate(async () => {
    const m = await request('export', { slot: 1 });
    return { type: m.type, slot: m.payload.slot, w: m.payload.width, stats: await analyzePng(m.payload.png) };
  });
  assert.equal(exp.type, 'exported');
  assert.equal(exp.slot, 1);
  assert.equal(exp.stats.width, 720);
  assert.equal(exp.stats.height, 720);
  assert.equal(exp.stats.colored, 0);

  const reset = await page.evaluate(() => request('reset'));
  assert.equal(reset.type, 'state');
  assert.equal(reset.payload.state.poses[0].x, 360);
  await context.close();
});

test('invalid input is rejected with error messages', async () => {
  const context = await env.browser.newContext();
  const { page } = await openParent(context);
  await page.evaluate(() => waitFor((m) => m.type === 'ready'));
  const before = await page.evaluate(() => request('get-state'));

  const r = await page.evaluate(async () => {
    const out = {};
    out.unknown = await request('nope');
    out.badSlot = await request('export', { slot: 2 });
    out.badPose = await request('set-state', { state: { poses: [{ x: 'a' }] } });
    out.tooMany = await request('set-state', { state: { poses: [{}, {}] } });
    out.outside = await request('set-state', {
      state: { poses: [{ x: 9999, y: 0, spine: 0, head: 0, armL: [0, 0], armR: [0, 0], legL: [0, 0], legR: [0, 0] }] },
    });
    out.badPayload = await request('export', 'x');
    send({ protocol: 'stick-figure-draw', version: 1, type: 'get-state' }); // no requestId
    send({ protocol: 'stick-figure-draw', version: 2, type: 'get-state', requestId: 'v2' });
    send('hello');
    out.noId = await waitFor((m) => m.type === 'error' && m.requestId === undefined);
    out.v2 = await waitFor((m) => m.requestId === 'v2');
    await new Promise((res) => setTimeout(res, 200));
    out.errorsWithoutId = received.filter((m) => m.type === 'error' && m.requestId === undefined).length;
    return out;
  });
  assert.equal(r.unknown.type, 'error');
  assert.equal(r.unknown.payload.code, 'invalid-message');
  assert.equal(r.badSlot.payload.code, 'invalid-slot');
  assert.equal(r.badPose.payload.code, 'invalid-state');
  assert.equal(r.tooMany.payload.code, 'invalid-state');
  assert.equal(r.outside.payload.code, 'invalid-state');
  assert.equal(r.badPayload.payload.code, 'invalid-message');
  assert.equal(r.noId.payload.code, 'invalid-message');
  assert.equal(r.v2.type, 'error');
  assert.equal(r.v2.payload.code, 'invalid-message');
  assert.equal(r.errorsWithoutId, 2);

  const afterState = await page.evaluate(() => request('get-state'));
  assert.deepEqual(afterState.payload.state, before.payload.state, 'state unchanged by invalid input');
  await context.close();
});

test('messages from a wrong origin are dropped, and nothing is sent to it', async () => {
  const context = await env.browser.newContext();
  // Same child URL (parentOrigin = the legitimate parent), but hosted by another origin.
  const { page } = await openParent(context, env.rogue);
  await page.waitForTimeout(300);
  const r = await page.evaluate(async () => {
    const res = await request('get-state', undefined, 800).then(
      () => 'answered',
      () => 'dropped',
    );
    send({ protocol: 'stick-figure-draw', version: 1, type: 'reset', requestId: 'x' });
    await new Promise((ok) => setTimeout(ok, 300));
    return { res, received: received.length };
  });
  assert.equal(r.res, 'dropped');
  assert.equal(r.received, 0, 'ready/error are not delivered to a non-parent origin');
  await context.close();
});

test('messages from a non-parent window are dropped even with the right origin', async () => {
  const context = await env.browser.newContext();
  const { page } = await openParent(context, env.parent, childUrl(), env.parent + '/tests/fixtures/sibling.html');
  await page.evaluate(() => waitFor((m) => m.type === 'ready'));
  await page.frameLocator('#sibling').locator('body').waitFor();
  const sibling = page.frames().find((f) => f.url().startsWith(env.parent + '/tests/fixtures/sibling.html'));
  assert.ok(sibling && sibling !== page.mainFrame());
  await sibling.evaluate((origin) => {
    parent.frames[0].postMessage({ protocol: 'stick-figure-draw', version: 1, type: 'reset', requestId: 'from-sibling' }, origin);
    parent.frames[0].postMessage('garbage', origin);
  }, env.child);
  await page.waitForTimeout(400);
  const got = await page.evaluate(() => received.filter((m) => m.type !== 'ready'));
  assert.deepEqual(got, []);
  // Control: the real parent is still answered.
  assert.equal((await page.evaluate(() => request('get-state'))).type, 'state');
  await context.close();
});

test('parentOrigin "*" or garbage disables messaging', async () => {
  const context = await env.browser.newContext();
  for (const bad of ['*', 'javascript:alert(1)', 'not a url']) {
    const src = env.child + '/index.html?embed=1&slots=1&parentOrigin=' + encodeURIComponent(bad);
    const { page, frame } = await openParent(context, env.parent, src);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => received.length), 0);
    assert.equal(await frame.locator('#copy').textContent(), '画像をコピー');
    assert.match(await frame.locator('#message').textContent(), /parentOrigin/);
    await page.close();
  }
  await context.close();
});

test('state is restored after reload, per workshop key, and PNG is identical', async () => {
  const context = await env.browser.newContext();
  const { page, frame } = await openParent(context);
  await page.evaluate(() => waitFor((m) => m.type === 'ready'));
  await dragJoint(page, frame, 'elbowL', 50, -90);
  const before = await page.evaluate(async () => {
    const st = await request('get-state');
    const ex = await request('export');
    return { state: st.payload.state, stats: await analyzePng(ex.payload.png) };
  });
  assert.notEqual(before.state.poses[0].armL[0], 195, 'drag changed the pose');

  await page.reload();
  await page.frameLocator('#child').locator('#canvas').waitFor();
  const afterReload = await page.evaluate(async () => {
    await waitFor((m) => m.type === 'ready');
    const st = await request('get-state');
    const ex = await request('export');
    return { state: st.payload.state, stats: await analyzePng(ex.payload.png) };
  });
  assert.deepEqual(afterReload.state, before.state);
  assert.equal(afterReload.stats.hash, before.stats.hash);

  const keys = await page
    .frameLocator('#child')
    .locator('body')
    .evaluate(() => Object.keys(localStorage).sort());
  assert.deepEqual(keys, ['stick-figure-draw:test-ws:state']);

  // Another workshop id starts from the default pose.
  const other = await openParent(context, env.parent, childUrl().replace('ws=test-ws', 'ws=other-ws'));
  const otherState = await other.page.evaluate(async () => {
    await waitFor((m) => m.type === 'ready');
    return (await request('get-state')).payload.state;
  });
  assert.equal(otherState.poses[0].armL[0], 195);
  await context.close();
});

test('invalid ws is reported and never persisted', async () => {
  const context = await env.browser.newContext();
  const { page, frame } = await openParent(context, env.parent, childUrl().replace('ws=test-ws', 'ws=' + encodeURIComponent('a b/../c')));
  const err = await page.evaluate(() => waitFor((m) => m.type === 'error'));
  assert.equal(err.payload.code, 'invalid-ws');
  await dragJoint(page, frame, 'handL', 40, 40);
  const keys = await frame.locator('body').evaluate(() => Object.keys(localStorage));
  assert.deepEqual(keys, []);
  await context.close();
});

test('embedded download uses filename without duplicating the PNG extension', async () => {
  const context = await env.browser.newContext({ acceptDownloads: true });
  const name = '手児奈 & 太郎.png';
  const { page, frame } = await openParent(context, env.parent, childUrl('&filename=' + encodeURIComponent(name)));
  const [download] = await Promise.all([page.waitForEvent('download'), frame.locator('#save').click()]);
  assert.equal(download.suggestedFilename(), name);
  assert.ok((await frame.locator('#message').textContent()).includes(name));
  await context.close();
});

test('slots=2 shows two pose tabs and exports each slot', async () => {
  const context = await env.browser.newContext();
  const src = childUrl().replace('slots=1', 'slots=2');
  const { page, frame } = await openParent(context, env.parent, src);
  const ready = await page.evaluate(() => waitFor((m) => m.type === 'ready'));
  assert.equal(ready.payload.slots, 2);
  assert.equal(await frame.locator('#tabs button').count(), 2);
  const r = await page.evaluate(async () => [(await request('export', { slot: 2 })).payload.slot, (await request('export', { slot: 3 })).payload.code]);
  assert.deepEqual(r, [2, 'invalid-slot']);
  await context.close();
});

test('embed without ws uses its own key and leaves standalone data alone', async () => {
  const context = await env.browser.newContext();
  const { page, frame } = await openParent(context, env.parent, childUrl().replace('&ws=test-ws', ''));
  await page.evaluate(() => waitFor((m) => m.type === 'ready'));
  await frame.locator('body').evaluate(() => localStorage.setItem('stickman-pose-maker-v1', 'standalone'));
  await dragJoint(page, frame, 'elbowL', 50, -90);
  await page.evaluate(() => request('reset'));
  const store = await frame.locator('body').evaluate(() => ({
    keys: Object.keys(localStorage).sort(),
    standalone: localStorage.getItem('stickman-pose-maker-v1'),
  }));
  assert.deepEqual(store.keys, ['stick-figure-draw:default:state', 'stickman-pose-maker-v1']);
  assert.equal(store.standalone, 'standalone');
  await context.close();
});

test('the canvas stays square in a narrow, short embed', async () => {
  const context = await env.browser.newContext({ viewport: { width: 700, height: 500 } });
  const page = await context.newPage();
  await page.goto(childUrl());
  const box = await page.locator('#canvas').boundingBox();
  assert.ok(Math.abs(box.width - box.height) < 1, `canvas is ${box.width}x${box.height}`);
  await context.close();
});

test('setup warnings stay visible after the view refreshes', async () => {
  const context = await env.browser.newContext();
  const page = await context.newPage();
  await page.goto(env.child + '/index.html?embed=1&slots=2&parentOrigin=*');
  const msg = page.locator('#message');
  assert.match(await msg.textContent(), /parentOrigin/);
  await page.locator('#tabs button').nth(1).click();
  assert.match(await msg.textContent(), /parentOrigin/);
  await context.close();
});
