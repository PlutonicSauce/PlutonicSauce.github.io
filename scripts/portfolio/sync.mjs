import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble, featureTitles, readConfig, renderCatalog, slug, sortCatalog, writeIfChanged } from './catalog.mjs';
import { contributionFiles, githubClient, HttpError, inspect, repoEndpoint } from './evidence.mjs';
import { describeWithOpenAI } from './describe.mjs';

const autoExcluded = /(?:^|[\W_])(?:portfolio|personal[-_ ]?(?:site|website)|coursework|homework|assignments?|labs?|tutorials?|practice|sandbox|experiments?|test|starter|templates?)(?:$|[\W_])|\.github\.io$/i;
const courseNumber = /^(?:cs|it|cds|swe|math|ece)[-_ ]?\d{3}(?:$|[\W_])/i;
const maxAnalyses = 3;

export function eligible(repo, options, config) {
  const name = slug(repo.full_name);
  const handle = slug(config.owner);
  if (repo.private || repo.visibility !== 'public' || config.featured.has(name) || options.exclude ||
      name === `${handle}/${handle}` || name === `${handle}/${handle}.github.io` || !repo.size) return false;
  if (options.include) return true;
  return !repo.fork && !repo.archived && !repo.is_template &&
    !autoExcluded.test(basename(name)) && !courseNumber.test(basename(name)) &&
    !(repo.topics ?? []).some(topic => autoExcluded.test(topic));
}

async function discover(github, config) {
  const repos = new Map();
  let page = 1;
  let batch;
  do {
    batch = await github(`/users/${config.owner}/repos?type=owner&per_page=100&page=${page++}`);
    for (const repo of batch) repos.set(slug(repo.full_name), { repo, options: config.options.get(slug(repo.full_name)) ?? {} });
  } while (batch.length === 100);
  const extra = [...config.options].filter(([name, options]) =>
    options.include && !options.exclude && !options.hidden && !config.featured.has(name) && !repos.has(name));
  for (const [name, options] of extra) {
    let repo;
    try {
      repo = await github(repoEndpoint(options.name));
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) continue;
      throw error;
    }
    const key = slug(repo.full_name);
    // A name in the configuration may be an old alias for a discovered repository.
    const canonical = config.options.get(key);
    if (!canonical) config.options.set(key, options);
    repos.set(key, { repo, options: canonical ?? options });
  }
  return repos;
}

export async function syncCatalog({ github, describe, html, config, previous, cache }) {
  const repos = await discover(github, config);
  const oldById = new Map(previous.map(project => [project.repositoryId, project]));
  const candidates = [...repos.values()].sort((a, b) =>
    Number(oldById.has(b.repo.id)) - Number(oldById.has(a.repo.id)) ||
    Number(Boolean(b.options.include)) - Number(Boolean(a.options.include)) ||
    (b.repo.pushed_at ?? '').localeCompare(a.repo.pushed_at ?? ''));
  const projects = [];
  const review = [];
  const processed = new Set();
  const featuredIds = new Set([...repos].filter(([name]) => config.featured.has(name)).map(([, {repo}]) => repo.id));
  const style = [...html.matchAll(/<div class="project-info">[^\n]*?<h3>.*?<\/h3><p>(.*?)<\/p>/g)]
    .map(([, description]) => description);
  let analyses = 0;

  for (const { repo, options } of candidates) {
    const name = slug(repo.full_name);
    // GitHub may return both a renamed repository and a configured alias for it.
    if (processed.has(repo.id)) continue;
    processed.add(repo.id);
    if (featuredIds.has(repo.id) || config.featured.has(name) || options.exclude) continue;
    const old = oldById.get(repo.id);
    if (options.hidden) {
      if (old) projects.push({ ...old, hidden: true });
      continue;
    }
    if (!eligible(repo, options, config)) continue;
    const manual = options.description &&
      (options.title ?? (options.lockDescription && old?.title)) &&
      (options.technologies ?? (options.lockDescription && old?.technologies));
    let result = cache[repo.id];
    let reason;
    const metadata = JSON.stringify([repo.default_branch, repo.pushed_at]);
    if (!manual && describe && result?.metadata !== metadata) {
      if (analyses < maxAnalyses) {
        const { evidence, ...observed } = await inspect(github, repo, result);
        if (evidence) {
          analyses++;
          const authoredFiles = await contributionFiles(github, repo, config.owner, evidence.implementation);
          observed.analysis = await describe({
            repository: repo.full_name, explicitlyIncluded: Boolean(options.include), style, authoredFiles, ...evidence
          });
        }
        result = cache[repo.id] = { ...observed, metadata };
      } else {
        reason = 'Deferred to the next run (analysis limit reached).';
      }
    }
    if (!manual && !describe && result?.metadata !== metadata) reason = 'Set OPENAI_API_KEY or add written overrides.';
    const analysis = manual ? null : result?.analysis;
    if (!manual && !reason) {
      if (result?.reason) reason = result.reason;
      if (analysis?.status === 'review') reason = 'Model could not verify a description from implementation evidence.';
      if (analysis?.status === 'exclude' && (options.include || old)) reason = 'Model flagged this as outside the catalog scope.';
    }
    if (reason) review.push([repo.full_name, reason]);
    const project = assemble(repo, options, analysis?.status === 'publish' ? analysis : null, old);
    if (project) projects.push(project);
  }
  for (const old of previous) {
    const name = slug(old.repository);
    const options = config.options.get(name) ?? {};
    if (processed.has(old.repositoryId) || options.exclude || config.featured.has(name)) continue;
    if (options.hidden) {
      projects.push({ ...old, hidden: true });
    } else {
      // A missing repository may have been renamed or temporarily made unavailable.
      projects.push(old);
      review.push([old.repository, 'Repository was unavailable. Set exclude to remove it from the catalog.']);
    }
  }
  for (const [name, options] of config.options) {
    if (!repos.has(name) && options.include && !options.exclude && !options.hidden &&
        !config.featured.has(name) && !previous.some(project => slug(project.repository) === name)) {
      review.push([options.name, 'Configured repository was unavailable.']);
    }
  }
  return { projects: sortCatalog(projects, config, featureTitles(html)), review, analyses };
}

async function loadCache(path) {
  try {
    const saved = JSON.parse(await readFile(path, 'utf8'));
    return saved.version === 1 ? saved.repositories : {};
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return {};
    throw error;
  }
}

async function main() {
  const html = await readFile('index.html', 'utf8');
  const previous = JSON.parse(await readFile('projects.json', 'utf8'));
  if (process.argv.includes('--check')) {
    if (renderCatalog(html, previous) !== html) throw new Error('Run the catalog renderer to update index.html');
    return;
  }
  if (process.argv.includes('--render')) {
    await writeIfChanged('index.html', renderCatalog(html, previous));
    return;
  }
  const config = readConfig(JSON.parse(await readFile('projects.config.json', 'utf8')));
  const cachePath = process.env.PORTFOLIO_CACHE_FILE ?? '.portfolio-cache/repositories.json';
  const cache = await loadCache(cachePath);
  const github = githubClient(process.env.GH_TOKEN);
  const describe = describeWithOpenAI(process.env.OPENAI_API_KEY, process.env.OPENAI_MODEL || 'gpt-5.4-mini');
  let result;
  try {
    result = await syncCatalog({ github, describe, html, config, previous, cache });
  } finally {
    await mkdir(dirname(cachePath), { recursive: true });
    const data = JSON.stringify({ version: 1, repositories: cache }) + '\n';
    if (await readFile(cachePath, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
    }) !== data) await writeFile(cachePath, data);
  }
  const next = renderCatalog(html, result.projects);
  if (next !== html || JSON.stringify(result.projects) !== JSON.stringify(previous)) {
    await writeIfChanged('projects.json', JSON.stringify(result.projects, null, 2) + '\n');
    await writeIfChanged('index.html', next);
  }
  const summary = [
    `### Portfolio synchronization\n\n${result.projects.filter(project => !project.hidden).length} visible projects · ${result.analyses} model calls.`,
    ...(result.review.length ? ['\n#### Needs review\n', ...result.review.map(([name, reason]) => `- \`${name}\` — ${reason}`)] : [])
  ].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
