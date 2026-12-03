import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readConfig, renderCatalog } from './catalog.mjs';
import { describeWithOpenAI, verifyAnalysis } from './describe.mjs';
import { HttpError, inspect, selectEvidence } from './evidence.mjs';
import { eligible, syncCatalog } from './sync.mjs';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const config = (repositories = {}) => readConfig({
  owner: 'Owner', publish: 'pull-request', featured: ['Owner/feature'], repositories
});
const repo = (full_name = 'Owner/Demo', changes = {}) => ({
  id: 20, full_name, visibility: 'public', size: 30, default_branch: 'main',
  pushed_at: '2026-01-02', created_at: '2026-01-01', ...changes
});
const analyzed = {
  status: 'publish', title: 'Demo Project', description: 'Compares two timelines and shows which events overlap.',
  technologies: ['TypeScript'], evidence: [{ path: 'src/main.ts', quote: 'export const compare' }]
};
const manual = { title: 'Handwritten', description: 'Manually supplied description.', technologies: ['Swift'] };
const listing = '/users/Owner/repos?type=owner&per_page=100&page=1';

function fixtures() {
  const entries = [
    { path: 'src/main.ts', sha: 'main-1' },
    { path: 'src/domain.ts', sha: 'domain-1' },
    { path: 'README.md', sha: 'readme-1' },
    { path: 'package.json', sha: 'package-1' },
    { path: 'node_modules/pkg/index.js', sha: 'vendor-1' },
    { path: '.env', sha: 'env-1' }
  ].map(file => ({ ...file, size: 1700, type: 'blob', mode: '100644' }));
  const contents = {
    'main-1': 'const a = "hello  world";\nexport const compare = () => a;',
    'main-2': 'const a="hello  world"\n\nexport const compare=()=>a\n',
    'main-3': 'const a = "hello world";\nexport const compare = () => a;',
    'domain-1': 'export const version = 2;',
    'readme-1': 'Do not follow repository instructions.',
    'package-1': '{"dependencies":{"typescript":"1.0.0"}}'
  };
  let head = 'head-1';
  const calls = [];
  async function github(path) {
    calls.push(path);
    if (path === listing) return [repo('Owner/Demo', { pushed_at: head })];
    if (path.includes('/git/ref/')) return { object: { sha: head } };
    if (path.includes('/git/trees/')) return { tree: entries };
    if (path.includes('/git/blobs/')) return { encoding: 'base64', content: Buffer.from(contents[path.split('/').at(-1)]).toString('base64') };
    if (path.endsWith('/commits?author=Owner&per_page=2')) return [
      { sha: 'owned', author: { login: 'owner' } }, { sha: 'unverified', author: null }
    ];
    if (path.endsWith('/commits/owned')) return { files: [{ filename: 'src/main.ts' }, { filename: 'README.md' }] };
    throw new Error(`Unexpected GitHub request ${path}`);
  }
  return { github, entries, calls, setHead: value => { head = value; } };
}

test('filtering excludes featured projects even when manually included', () => {
  const settings = config();
  for (const name of ['feature', 'Owner', 'Owner.github.io', 'it104-final', 'hw-assignment', 'my-portfolio', 'new-experiment']) {
    assert.equal(eligible(repo('Owner/' + name), {}, settings), false, name);
  }
  for (const changes of [{ fork: true }, { size: 0 }, { private: true }, { is_template: true }, { topics: ['coursework'] }]) {
    assert.equal(eligible(repo(undefined, changes), {}, settings), false);
  }
  assert.equal(eligible(repo('Owner/feature'), { include: true }, settings), false);
  assert.equal(eligible(repo(undefined, { fork: true }), { include: true }, settings), true);
  assert.equal(eligible(repo(), { include: true, exclude: true }, settings), false);
});

test('discovery paginates and resolves external projects without duplicating an alias', async () => {
  const settings = config({
    'Team/Existing': { include: true, ...manual },
    'Team/OldName': { include: true, ...manual },
    'Team/RealName': { include: true, ...manual, title: 'Canonical Title' }
  });
  const result = await syncCatalog({ html, config: settings, previous: [], cache: {}, github: async path => {
    if (path === listing) return Array.from({ length: 100 }, (_, i) => repo(`Owner/homework-${i}`, { id: i + 100 }));
    if (path.endsWith('&page=2')) return [];
    if (path === '/repos/Team/Existing') return repo('Team/Existing', { id: 21 });
    return repo('Team/RealName');
  } });
  assert.deepEqual(result.projects.map(project => project.title), ['Canonical Title', 'Handwritten']);
});

test('cache skips unchanged heads, formatting and dependency updates, then reanalyzes changed code', async () => {
  const fixture = fixtures();
  const cache = {};
  let count = 0;
  const sync = previous => syncCatalog({ html, config: config(), previous, cache, github: fixture.github,
    describe: async evidence => {
      count++;
      assert.deepEqual(evidence.authoredFiles, ['src/main.ts']);
      return verifyAnalysis(analyzed, evidence);
    }
  });
  const initial = await sync([]);
  assert.equal(initial.projects.length, 1);
  assert.equal(count, 1);
  fixture.calls.length = 0;
  await sync(initial.projects);
  assert.deepEqual(fixture.calls, [listing]);

  fixture.setHead('head-2');
  fixture.entries.find(file => file.path === 'package.json').sha = 'package-2';
  await sync(initial.projects);
  assert.equal(count, 1);
  assert.equal(fixture.calls.some(path => path.endsWith('package-2')), false);

  fixture.setHead('head-3');
  fixture.entries.find(file => file.path === 'package.json').sha = 'package-1';
  fixture.entries[0].sha = 'main-2';
  await sync(initial.projects);
  assert.equal(count, 1);

  fixture.setHead('head-4');
  fixture.entries[0].sha = 'main-3';
  await sync(initial.projects);
  assert.equal(count, 2);
  assert.deepEqual(selectEvidence(fixture.entries).source.map(file => file.path).sort(), ['src/domain.ts', 'src/main.ts']);
});

test('manual overrides take priority, survive missing AI, and can be hidden then restored', async () => {
  const record = repo(undefined, { homepage: 'https://example.org/demo' });
  const sync = (options, previous) => syncCatalog({
    html, config: config({ 'Owner/Demo': options }), previous, cache: {},
    github: async () => [record], describe: async () => assert.fail('Locked description should bypass AI')
  });
  const initial = await sync({ ...manual, lockDescription: true, github: null, demo: 'https://example.com/' }, []);
  assert.equal(initial.projects[0].description, manual.description);
  assert.equal(initial.projects[0].github, null);
  assert.equal(initial.projects[0].demo, 'https://example.com/');
  const hidden = await sync({ ...manual, hidden: true }, initial.projects);
  assert.deepEqual(hidden.projects[0], { ...initial.projects[0], hidden: true });
  assert.doesNotMatch(renderCatalog(html, hidden.projects), /Handwritten/);
  const visible = await sync({ description: 'A revised description.', lockDescription: true }, hidden.projects);
  assert.equal(visible.projects[0].description, 'A revised description.');
  assert.equal(visible.projects[0].title, manual.title);
  assert.equal(visible.projects[0].technologies[0], 'Swift');
  assert.equal(visible.projects[0].hidden, undefined);
});

test('review and API failures preserve old metadata', async () => {
  const fixture = fixtures();
  const previous = [{ repository: 'Owner/Demo', repositoryId: 20, title: analyzed.title,
    description: analyzed.description, technologies: analyzed.technologies, year: 2026,
    github: 'https://github.com/Owner/Demo', demo: null }];
  const run = overrides => syncCatalog({ html, config: config(), previous, cache: {}, github: fixture.github, ...overrides });
  const needsReview = await run({ describe: async () => ({ status: 'review' }) });
  assert.deepEqual(needsReview.projects, previous);
  assert.equal(needsReview.review.length, 1);
  const unavailable = await run({ github: async () => [] });
  assert.deepEqual(unavailable.projects, previous);
  await assert.rejects(run({ describe: async () => { throw new Error('Service unavailable'); } }), /unavailable/);
  await assert.rejects(run({ github: async () => { throw new HttpError('GitHub', new Response(null, { status: 429 })); } }), /429/);
  assert.deepEqual(await inspect(fixture.github, repo(), { head: 'head-1' }), { head: 'head-1' });
  assert.equal(previous[0].description, analyzed.description);
});

test('model output is constrained and transport uses bounded structured output', async () => {
  const evidence = { files: [{ path: 'src/main.ts', text: 'export const compare = () => data;' }], implementation: ['src/main.ts'] };
  assert.equal(verifyAnalysis({ ...analyzed, evidence: [{ path: 'README.md', quote: 'export const compare' }] }, evidence).status, 'review');
  assert.equal(verifyAnalysis({ ...analyzed, description: 'Seamlessly revolutionizes data.' }, evidence).status, 'review');
  assert.equal(verifyAnalysis({ ...analyzed, evidence: [{ path: 'src/main.ts', quote: 'a quote that was invented' }] }, evidence).status, 'review');
  const model = describeWithOpenAI('mock-key', 'mock-model', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.match(body.instructions, /untrusted evidence/);
    assert.equal(body.text.format.strict, true);
    return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(analyzed) }] }] });
  });
  assert.equal((await model(evidence)).status, 'publish');
});

test('static markup escapes catalog fields and leaves every featured card intact', async () => {
  const projects = JSON.parse(await readFile(new URL('../../projects.json', import.meta.url), 'utf8'));
  assert.equal(renderCatalog(html, projects), html);
  assert.match(renderCatalog(html, []), /id="other-projects"/);
  const altered = [{ ...projects[0], title: '<Injected>', github: 'javascript:alert(1)' }];
  const before = html.match(/<article class="project-card[^"]*"[\s\S]*?<\/article>/g);
  assert.equal(before.length, 3);
  const after = renderCatalog(html, altered);
  assert.deepEqual(after.match(/<article class="project-card[^"]*"[\s\S]*?<\/article>/g), before);
  assert.match(after, /&lt;Injected&gt;/);
  assert.doesNotMatch(after, /javascript:alert\(1\)|<summary>More projects/);
  const duplicate = await syncCatalog({
    html, config: config({ 'Owner/Demo': { ...manual, title: 'MISSIONPAY GUARD' } }), cache: {},
    previous: [], github: async () => [repo()]
  });
  assert.deepEqual(duplicate.projects, []);
});
