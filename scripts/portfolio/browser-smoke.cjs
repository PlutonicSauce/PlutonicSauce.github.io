const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const site = new URL(process.argv[2] || 'http://127.0.0.1:8794/');
const ids = ['clayzer', 'not-an-insider', 'missionpay'];

async function dimensions(page) {
  const viewport = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.equal(viewport[0], viewport[1], 'page has horizontal overflow');
}

const go = (page, path) => page.goto(new URL(path, site).href);

async function checkOpening(page) {
  const opening = page.locator('.opening-story');
  const links = opening.locator('.work-index').getByRole('link');
  assert.deepEqual(await links.evaluateAll(items => items.map(item => new URL(item.href).pathname.split('/').at(-1))), ids.map(id => id + '.html'));
  if (await page.evaluate(() => CSS.supports('animation-timeline: view()'))) {
    await page.waitForFunction(() => document.documentElement.dataset.effects === 'on');
    await opening.evaluate(section => {
      const top = scrollY + section.getBoundingClientRect().top;
      scrollTo({top: top + (section.offsetHeight - innerHeight) * .72, behavior: 'instant'});
    });
    await page.waitForFunction(() => {
      const camera = document.querySelector('.opening-camera');
      const zoom = new DOMMatrixReadOnly(getComputedStyle(camera.querySelector('img')).transform).a;
      return camera.getBoundingClientRect().top < 2 && zoom > 1.1;
    });
    await page.evaluate(() => scrollTo({top:0,behavior:'instant'}));
  }
}

async function checkWorkbench(page) {
  const bench = page.locator('[data-skills]');
  await bench.scrollIntoViewIfNeeded();
  const first = bench.getByRole('button', {name:'Python'});
  await first.press('ArrowRight');
  assert.match(await bench.locator('li').first().innerText(), /TypeScript/);
  const second = bench.getByRole('button', {name:'React'});
  const from = await first.boundingBox();
  const to = await second.boundingBox();
  await page.mouse.move(from.x + 40, from.y + 25);
  await page.mouse.down();
  await page.mouse.move(to.x + 45, to.y + 25, {steps:12});
  await page.mouse.up();
  assert.match(await bench.locator('li').nth(2).innerText(), /Python/);
  await page.getByRole('button',{name:'Reset layout'}).click();
  assert.match(await bench.locator('li').first().innerText(), /Python/);
}

async function checkDemo(page, file, option, result) {
  await go(page, file);
  const demo = page.locator('[data-demo]');
  await demo.locator('select').selectOption(option);
  await demo.getByRole('button', {name:'Run example'}).click();
  assert.ok(await demo.locator('[data-demo-result]').getByText(result, {exact:true}).isVisible());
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
    assert.deepEqual(await page.locator('.edition-case').evaluateAll(cards => cards.map(card => card.id)), ids);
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
      await page.route('https://api.github.com/users/PlutonicSauce/events/public?*', async route => route.fulfill({
        json: [{type:'PushEvent', repo:{name:'PlutonicSauce/Clayzer'}, created_at:'2026-11-24T12:00:00Z'}]
      }));
      await checkOpening(page);
      await page.waitForFunction(() => document.querySelector('.opening-camera img').naturalWidth > 0);
      await page.mouse.move(840, 540);
      await page.mouse.move(1010, 440, {steps:12});
      await page.locator('[data-fluid-background][data-flow="ready"]').waitFor();
      assert.ok(await page.locator('.ink-cursor.is-visible').count());
      await page.mouse.wheel(0, 500);
      await page.waitForFunction(() => scrollY > 350);
      const firstProject = page.locator('.work-index a').first();
      await firstProject.scrollIntoViewIfNeeded();
      await firstProject.hover();
      await page.locator('.floating-preview.is-visible').waitFor();
      await page.getByRole('link', {name:/Race control/}).click();
      assert.ok(await page.getByRole('heading', {name:'Virtu Motorsport'}).isVisible());
      await checkWorkbench(page);
      await page.locator('#activity').scrollIntoViewIfNeeded();
      await page.locator('[data-activity-items]').getByRole('link', {name:'Clayzer'}).waitFor();
      await page.getByRole('button', {name:'Dark theme'}).click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      await page.reload();
      assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
      await page.keyboard.press('Control+k');
      const palette = page.getByRole('dialog', {name:'Quick navigation'});
      await palette.getByRole('combobox').fill('Clayzer');
      await palette.getByRole('combobox').press('Enter');
      await page.waitForURL(url => /\/clayzer(?:\.html)?\/?$/.test(url.pathname));
      await clayzer(page);
      await checkDemo(page,'not-an-insider.html','restricted','Blocked by declared affiliation');
      await checkDemo(page,'missionpay.html','mismatch','Held for a reviewer');
      await go(page,'playground.html');
      assert.equal(await page.locator('#garage').getAttribute('open'), null);
      await openStudy(page);
      await page.locator('[data-scene][data-flow="ready"]').waitFor();
      await buttons(page);
      await page.getByRole('button',{name:'Start flow'}).click();
      await page.getByRole('button',{name:'Pause flow'}).click();
      await page.getByRole('link',{name:'Check the unmarked bay'}).click();
      await checkLap(page);
      await go(page,'resume.html');
      assert.ok(await page.getByRole('heading', { name: 'Seshankkumar Mallireddigari' }).isVisible());
      assert.ok(await page.getByRole('button', { name: 'Print or save as PDF' }).isVisible());
    });

    await withPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, async page => {
      await checkOpening(page);
      await page.locator('.mobile-nav summary').press('Enter');
      await page.locator('.mobile-nav').getByRole('link', { name: 'Work' }).waitFor();
      await page.locator('.mobile-nav summary').press('Escape');
      assert.equal(await page.locator('.mobile-nav').getAttribute('open'), null);
      await archive(page);
      await go(page,'clayzer.html');
      await clayzer(page, true);
      await go(page,'playground.html#garage');
      const game = page.locator('#project-lap');
      await game.getByRole('button', { name: 'Start lap' }).tap();
      const drive = game.getByRole('button', { name: 'Drive', exact: true });
      await drive.tap();
      assert.equal(await drive.getAttribute('aria-pressed'), 'true');
      await game.getByRole('button', { name: 'Pause' }).tap();
      assert.equal(await drive.getAttribute('aria-pressed'), 'false');
    });

    await withPage(browser, { viewport: { width: 320, height: 740 }, reducedMotion: 'reduce' }, async page => {
      assert.equal(await page.locator('.opening-camera').evaluate(camera => getComputedStyle(camera).position), 'absolute');
      assert.equal(await page.locator('html').getAttribute('data-effects'), 'off');
      await go(page,'clayzer.html');
      assert.equal(await page.locator('.field-still:visible').count(), 2);
      await go(page,'playground.html');
      await openStudy(page);
      assert.equal(await page.locator('[data-flow="ready"]').count(), 0);
      await buttons(page);
      assert.equal(await page.getByRole('button',{name:'Start flow'}).isDisabled(), true);
    });

    await withPage(browser, { javaScriptEnabled: false }, async page => {
      assert.equal(await page.locator('.work-index').getByRole('link').count(), 3);
      assert.equal(await page.locator('.blueprint-readout section:visible').count(), 4);
      await archive(page);
      await go(page,'clayzer.html');
      assert.equal(await page.locator('[data-clayzer-panel]:visible').count(), 3);
      await go(page,'playground.html');
      await openStudy(page);
      assert.ok(await page.locator('.surface-plate').isVisible());
    });
  } finally {
    await browser.close();
  }
  console.log('Passed desktop, touch, reduced-motion, and JavaScript-disabled browser smoke tests.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
