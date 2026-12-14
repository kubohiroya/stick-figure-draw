'use strict';
const { chromium } = require('playwright');
const { startServer } = require('./server');

// Three origins: the child app, the legitimate parent, and an unrelated origin.
async function setup() {
  const servers = await Promise.all([startServer(), startServer(), startServer()]);
  const browser = await chromium.launch();
  // Tests run as a Japanese browser unless a test asks otherwise (the page follows the browser language).
  const newContext = browser.newContext.bind(browser);
  browser.newContext = (options = {}) => newContext({ locale: 'ja-JP', ...options });
  return {
    browser,
    child: servers[0].origin,
    parent: servers[1].origin,
    rogue: servers[2].origin,
    async close() {
      await browser.close();
      await Promise.all(servers.map((s) => new Promise((r) => s.server.close(r))));
    },
  };
}

// Drag a joint of the current pose by (dx, dy) canvas pixels.
async function dragJoint(page, frame, joint, dx, dy) {
  const pt = await frame.locator('#canvas').evaluate((_, name) => solve(pose())[name], joint);
  const box = await frame.locator('#canvas').boundingBox();
  const k = box.width / 720;
  const x = box.x + pt.x * k;
  const y = box.y + pt.y * k;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx * k, y + dy * k, { steps: 8 });
  await page.mouse.up();
}

// Width and height from a PNG's IHDR chunk.
function pngSize(buf) {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

module.exports = { setup, dragJoint, pngSize };
