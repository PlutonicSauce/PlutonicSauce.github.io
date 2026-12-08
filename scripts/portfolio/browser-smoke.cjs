const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const site = new URL(process.argv[2] || 'http://127.0.0.1:8794/');
const ids = ['clayzer', 'not-an-insider', 'missionpay'];

async function dimensions(page) {
  const viewport = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.equal(viewport[0], viewport[1], 'page has horizontal overflow');
}

async function checkScrollScenes(page) {
  const opening = page.locator('.opening-story');
  const story = page.locator('[data-clayzer-story]');
  const index = opening.locator('.work-index');
  assert.deepEqual(await index.getByRole('link').evaluateAll(links => links.map(link => link.hash)), ids.map(id => '#' + id));
  assert.equal(await opening.getByRole('heading', { name: 'They’re greenhouses.' }).count(), 0);
  assert.ok(await story.getByRole('heading', { name: 'They’re greenhouses.' }).isVisible());

  const support = await page.evaluate(() => CSS.supports('animation-timeline: view()'));
  if (!support) {
    assert.ok(await story.locator('.field-still').first().isVisible());
    return;
  }

  await page.waitForFunction(() => document.documentElement.dataset.effects === 'on');
  const progressTo = (scene, progress) => scene.evaluate((section, fraction) => {
    const top = window.scrollY + section.getBoundingClientRect().top;
    window.scrollTo({ top: top + (section.offsetHeight - window.innerHeight) * fraction, behavior: 'instant' });
  }, progress);
  const visibleAt = (selector, opacity) => page.waitForFunction(
    ([element, expected]) => Number(getComputedStyle(document.querySelector(element)).opacity) >= expected,
    [selector, opacity]
  );

  await progressTo(opening, .72);
  await page.waitForFunction(() => {
    const camera = document.querySelector('.opening-camera');
    const zoom = new DOMMatrixReadOnly(getComputedStyle(camera.querySelector('img')).transform).a;
    return camera.getBoundingClientRect().top < 2 && zoom > 1.1;
  });

  if (await page.evaluate(() => innerWidth <= 760)) {
    assert.equal(await story.locator('.field-still:visible').count(), 2);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    return;
  }

  await progressTo(story, .37);
  await visibleAt('.field-sample', .95);
  assert.equal(await story.locator('.field-camera').evaluate(camera => getComputedStyle(camera).position), 'sticky');
  await progressTo(story, .97);
  await visibleAt('.field-report', .95);
  await progressTo(story, .37);
  await visibleAt('.field-sample', .95);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

async function checkLap(page) {
  const game = page.locator('#project-lap');
  const start = game.getByRole('button', { name: 'Start lap' });
  await start.click();
  assert.equal(await game.getAttribute('data-lap-state'), 'driving');
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => parseFloat(document.querySelector('[data-lap-time]').textContent) > 0);
  await page.keyboard.press('Escape');
  await page.keyboard.up('ArrowUp');
  assert.equal(await game.getAttribute('data-lap-state'), 'paused');
  await game.getByRole('button', { name: 'Reset', exact: true }).click();
  assert.equal(await game.locator('[data-lap-time]').innerText(), '0.00 s');
}

async function openStudy(page) {
  const study = page.locator('#wake-study');
  assert.equal(await study.getAttribute('open'), null);
  assert.equal(await page.locator('[data-flow="ready"]').count(), 0);
  await study.locator('summary').press('Enter');
  await study.locator('.plate-stack').scrollIntoViewIfNeeded();
}

async function buttons(page) {
  const toggle = page.getByRole('button', { name: 'Thermal view' });
  await toggle.press('Enter');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-scene]').getAttribute('data-view'), 'thermal');
  await toggle.press('Space');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
}

async function clayzer(page, touch = false) {
  const walkthrough = page.locator('#clayzer-product');
  const first = walkthrough.getByRole('tab', { name: 'Case & caption' });
  const claims = walkthrough.getByRole('tab', { name: 'Claim review' });
  const compare = walkthrough.getByRole('tab', { name: 'Batch comparison' });
  if (touch) await claims.tap();
  else await first.press('ArrowRight');
  assert.equal(await claims.getAttribute('aria-selected'), 'true');
  assert.ok(await walkthrough.getByRole('tabpanel').getByText('Contradicted').isVisible());
  assert.equal(await walkthrough.getByRole('tabpanel').count(), 1);
  if (touch) await compare.tap();
  else await claims.press('End');
  assert.equal(await compare.getAttribute('aria-selected'), 'true');
  assert.ok(await walkthrough.getByText('0.60 → 0.35').isVisible());
  await compare.press('Home');
  assert.equal(await first.getAttribute('aria-selected'), 'true');
  for (const tab of [first, claims, compare]) {
    await tab.click();
    const picture = walkthrough.getByRole('tabpanel').locator('img');
    await picture.scrollIntoViewIfNeeded();
    await picture.evaluate(image => image.decode());
  }
}

async function archive(page) {
  const section = page.locator('#other-projects');
  assert.ok(await section.getByRole('heading', { name: 'Project archive' }).isVisible());
  const more = section.locator('summary');
  if (await more.count()) {
    await more.press('Enter');
    assert.equal(await section.locator('details').getAttribute('open'), '');
    await more.press('Enter');
    assert.equal(await section.locator('details').getAttribute('open'), null);
  }
}

async function withPage(browser, settings, exercise) {
  const page = await browser.newPage(settings);
  const errors = [];
  const responses = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && new URL(response.url()).origin === site.origin) {
      responses.push([response.status(), response.url()]);
    }
  });
  try {
    await page.goto(site.href);
    assert.deepEqual(await page.locator('.project-card').evaluateAll(cards => cards.map(card => card.id)), ids);
    await dimensions(page);
    await exercise(page);
    assert.deepEqual(errors, []);
    assert.deepEqual(responses, []);
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
    args: ['--enable-unsafe-swiftshader']
  });
  try {
    await withPage(browser, { viewport: { width: 1440, height: 900 } }, async page => {
      await checkScrollScenes(page);
      await checkLap(page);
      await openStudy(page);
      await page.locator('[data-flow="ready"]').waitFor();
      const box = await page.locator('.plate-stack').boundingBox();
      await page.mouse.move(box.x + box.width * .6, box.y + box.height * .4);
      await page.mouse.move(box.x + box.width * .77, box.y + box.height * .6, { steps: 12 });
      await buttons(page);
      await clayzer(page);
      await archive(page);
      await page.goto(new URL('resume.html', site).href);
      assert.ok(await page.getByRole('heading', { name: 'Seshankkumar Mallireddigari' }).isVisible());
      assert.ok(await page.getByRole('button', { name: 'Print or save as PDF' }).isVisible());
    });
    await withPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, async page => {
      await checkScrollScenes(page);
      const game = page.locator('#project-lap');
      await game.getByRole('button', { name: 'Start lap' }).tap();
      const drive = game.getByRole('button', { name: 'Drive', exact: true });
      await drive.tap();
      assert.equal(await drive.getAttribute('aria-pressed'), 'true');
      await game.getByRole('button', { name: 'Pause' }).tap();
      assert.equal(await drive.getAttribute('aria-pressed'), 'false');
      await openStudy(page);
      await page.locator('[data-flow="ready"]').waitFor();
      const area = await page.locator('.plate-stack').boundingBox();
      await page.touchscreen.tap(area.x + area.width * .7, area.y + area.height * .5);
      await page.locator('.mobile-nav summary').press('Enter');
      await page.locator('.mobile-nav').getByRole('link', { name: 'Work' }).waitFor();
      await page.locator('.mobile-nav summary').press('Escape');
      assert.equal(await page.locator('.mobile-nav').getAttribute('open'), null);
      await clayzer(page, true);
      await archive(page);
    });
    await withPage(browser, { viewport: { width: 320, height: 740 }, reducedMotion: 'reduce' }, async page => {
      assert.ok(await page.locator('.field-still').first().isVisible());
      assert.equal(await page.locator('.opening-camera').evaluate(camera => getComputedStyle(camera).position), 'absolute');
      assert.equal(await page.locator('.field-camera').isVisible(), false);
      await openStudy(page);
      assert.equal(await page.locator('[data-flow="ready"]').count(), 0);
      assert.equal(await page.locator('.scene-guide').isVisible(), false);
      await buttons(page);
    });
    await withPage(browser, { javaScriptEnabled: false }, async page => {
      assert.equal(await page.locator('.field-still:visible').count(), 2);
      assert.equal(await page.getByRole('list', { name: 'Project checkpoints' }).getByRole('link').count(), 3);
      await openStudy(page);
      assert.ok(await page.locator('.surface-plate').isVisible());
      assert.ok(await page.locator('.project-card').first().getByRole('link', { name: 'Project repository' }).isVisible());
      assert.equal(await page.locator('[data-clayzer-panel]:visible').count(), 3);
      await archive(page);
      assert.ok(await page.getByRole('link', { name: 'Résumé', exact: true }).first().isVisible());
    });
  } finally {
    await browser.close();
  }
  console.log('Passed desktop, touch, reduced-motion, and JavaScript-disabled browser smoke tests.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
