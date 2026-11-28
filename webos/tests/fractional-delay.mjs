// Run against the local WebOS development viewer with CuePool assembled.
// Usage: node webos/tests/fractional-delay.mjs WEBOS_ROOT CHROMIUM URL SCREENSHOT [--expect-clipping]
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const [root, executablePath, url, screenshot, mode] = process.argv.slice(2);
const expectClipping = mode === '--expect-clipping';
assert(root && executablePath && url && screenshot && (!mode || expectClipping));
const {hostname} = new URL(url);
assert(['127.0.0.1', 'localhost', '[::1]'].includes(hostname), 'Use a local WebOS viewer');
const puppeteer = createRequire(resolve(root, 'package.json'))('puppeteer-core');

const app = '.cuepool-app';
const delay = app + ' input[aria-label="Delay (hh:mm:ss)"]';
const display = '00:00:01.2500000';
const filename = 'Fractional delay.qproj';
const browser = await puppeteer.launch({executablePath, headless: true});

async function click(page, scope, label) {
  const handle = await page.waitForFunction((scope, label) =>
    [...document.querySelectorAll(scope + ' button')].find(el =>
      el.getBoundingClientRect().width && !el.disabled &&
      [el.textContent.trim(), el.getAttribute('aria-label'), el.title].includes(label)),
  {}, scope, label);
  try {
    await handle.asElement().click();
  } finally {
    await handle.dispose();
  }
}

async function status(page, message) {
  await page.waitForFunction((app, message) =>
    document.querySelector(app + ' [role=status]')?.textContent === message, {}, app, message);
}

async function launch(viewport) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(viewport);
  const username = 'qa' + randomBytes(6).toString('hex');
  const password = randomBytes(12).toString('hex');
  await page.goto(url);
  await page.locator('.account').click();
  await page.locator('[data-account-action=register]').click();
  await page.locator('.account-form [name=username]').fill(username);
  await page.locator('.account-form [name=password]').fill(password);
  await page.locator('.account-form [name=confirmation]').fill(password);
  await page.locator('.account-form [type=submit]').click();
  await page.waitForSelector('.account-form', {hidden: true});
  await page.locator('.app-menu-button').click();
  await click(page, '.menu-pane', 'Audio Tools');
  await click(page, '.menu-pane', 'CuePool');
  await status(page, 'CuePool is ready');
  return page;
}

async function measure(page) {
  const metrics = await page.$eval(delay, (input, app) => {
    const style = getComputedStyle(input);
    const canvas = document.createElement('canvas').getContext('2d');
    const editor = input.closest('.cuepool-editor');
    canvas.font = style.font;
    return {
      appWidth: input.closest(app).offsetWidth,
      value: input.value,
      visibleWidth: input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      textWidth: Number(canvas.measureText(input.value).width.toFixed(2)),
      scrollLeft: input.scrollLeft,
      focused: input === document.activeElement,
      editorOverflow: editor.scrollWidth - editor.clientWidth,
    };
  }, app);
  assert.equal(metrics.value, display);
  assert.equal(metrics.scrollLeft, 0);
  assert.equal(metrics.focused, false);
  return metrics;
}

async function enterDelay(page) {
  await click(page, app, 'Add text cue');
  await click(page, app, 'Add marker');
  const cues = app + ' .cuepool-rundown tbody';
  const textCue = page.locator(cues + ' tr:first-child button');
  await textCue.click();
  await page.locator(delay).fill('00:00:01.25');
  await page.locator(cues + ' tr:last-child button').click();
  await page.waitForFunction(delay => document.querySelector(delay)?.value === '00:00:00', {}, delay);
  await textCue.click();
  await page.waitForFunction((delay, display) => document.querySelector(delay)?.value === display,
    {}, delay, display);
}

async function resizeDesktop(page) {
  const [width, height] = await page.$eval(app, el => [el.offsetWidth, el.closest('.window').offsetHeight]);
  const grip = await page.waitForSelector('.window:has(.cuepool-app) .resize-handle');
  const box = await grip.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 684 - width, y + 700 - height, {steps: 5});
  await page.mouse.up();
}

try {
  console.log(await browser.version());
  const page = await launch({width: 1280, height: 900});
  await enterDelay(page);
  await resizeDesktop(page);
  const desktop = await measure(page);
  assert.equal(desktop.appWidth, 684);
  const clip = await (await page.$(app)).boundingBox();
  assert.equal(clip.width, 684);
  await page.screenshot({path: screenshot, clip, captureBeyondViewport: false});
  assert.deepEqual(await measure(page), desktop);
  console.log(JSON.stringify({desktop}));
  if (expectClipping) {
    assert(desktop.visibleWidth < desktop.textWidth, 'The base must clip the unfocused delay');
  } else {
    assert(desktop.visibleWidth >= desktop.textWidth, 'The full unfocused delay must fit');
  }

  await click(page, app, 'Save');
  await click(page, 'dialog.codi-file-picker[open]', 'Use this folder');
  await page.locator('dialog.codi-confirm-dialog[open] input').fill(filename);
  await click(page, 'dialog.codi-confirm-dialog[open]', 'Save');
  await status(page, 'Saved ' + filename);
  const saved = await page.evaluate(async name => {
    const {files} = await workspaceFileContext();
    const {data} = await files.read(name);
    return JSON.parse(new TextDecoder().decode(data)).cues[0].delay;
  }, filename);
  assert.equal(saved, display);
  await click(page, '.window:has(.cuepool-app) .window-controls', 'Close');
  await page.waitForSelector(app, {hidden: true});
  await page.locator('.panel button[title^="files:"]').click();
  const row = await page.waitForSelector('.webos-files-browser[aria-busy=false] ' +
    '[role=listitem][aria-label="' + filename + '"]');
  await row.focus();
  await page.keyboard.press('Enter');
  await status(page, 'Opened ' + filename);
  assert.equal(await page.$eval(delay, el => el.value), display);
  console.log(JSON.stringify({saved, milliseconds: 1250, reopenedFrom: 'My files'}));

  if (!expectClipping) {
    for (const [width, height] of [[390, 844], [768, 1024]]) {
      const mobile = await launch({width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 1});
      await enterDelay(mobile);
      const trigger = app + ' select[aria-label=Trigger]';
      const enabled = app + ' input[aria-label=Enabled]';
      assert.deepEqual(await mobile.select(trigger, 'WithLast'), ['WithLast']);
      const wasEnabled = await mobile.$eval(enabled, el => el.checked);
      await mobile.locator(enabled).click();
      assert.equal(await mobile.$eval(enabled, el => el.checked), !wasEnabled);
      const emulated = await measure(mobile);
      assert(emulated.appWidth <= width);
      assert.equal(emulated.editorOverflow, 0);
      assert(emulated.visibleWidth >= emulated.textWidth, 'The delay must fit in the emulated viewport');
      console.log(JSON.stringify({viewport: [width, height], emulated}));
    }
  }
} finally {
  await browser.close();
}
