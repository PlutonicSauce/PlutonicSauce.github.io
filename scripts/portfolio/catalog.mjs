import { readFile, writeFile } from 'node:fs/promises';

export const slug = value => value.toLowerCase();
const titleKey = value => slug(value).replace(/[^a-z0-9]/g, '');
export const repoName = /^[a-z\d-]+\/(?!\.{1,2}$)[a-z\d_.-]+$/i;
const firstRows = 3;

export function httpsUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function readConfig(config) {
  if (!/^[a-z\d-]+$/i.test(config.owner) || !['pull-request', 'automatic'].includes(config.publish)) {
    throw new Error('Set a GitHub owner and choose pull-request or automatic publishing');
  }
  const featured = new Set(config.featured.map(slug));
  const options = new Map();
  for (const [name, project] of Object.entries(config.repositories)) {
    const key = slug(name);
    if (!repoName.test(name) || options.has(key)) throw new Error(`Invalid or duplicate repository: ${name}`);
    for (const field of ['github', 'demo']) {
      if (Object.hasOwn(project, field) && project[field] !== null && !httpsUrl(project[field])) {
        throw new Error(`${name}: ${field} must be an HTTPS URL or null`);
      }
    }
    if (project.lockDescription && !project.description?.trim()) {
      throw new Error(`${name}: lockDescription needs a written description`);
    }
    if ((project.title !== undefined && !project.title.trim()) ||
        (project.description !== undefined && !project.description.trim()) ||
        (project.technologies !== undefined && (!Array.isArray(project.technologies) ||
          !project.technologies.length || project.technologies.some(tech => !tech.trim()))) ||
        (project.order !== undefined && !Number.isFinite(project.order))) {
      throw new Error(`${name}: invalid title, description, technologies or order`);
    }
    options.set(key, { ...project, name });
  }
  return { ...config, featured, options };
}

export function featureTitles(html) {
  return new Set([...html.matchAll(/<article class="project-card[^"]*"[^>]*>[\s\S]*?<h3(?: [^>]*)?>(.*?)<\/h3>/g)]
    .map(([, title]) => titleKey(title.replace(/<[^>]+>/g, ''))));
}

export function assemble(repo, options, analysis, previous) {
  const description = options.description ?? analysis?.description ?? previous?.description;
  const title = options.title ?? analysis?.title ?? previous?.title;
  const technologies = options.technologies ?? analysis?.technologies ?? previous?.technologies;
  if (!description || !title || !technologies?.length) return null;
  return {
    repository: repo.full_name,
    repositoryId: repo.id,
    title,
    description,
    technologies,
    year: Number(repo.created_at.slice(0, 4)),
    github: Object.hasOwn(options, 'github') ? options.github : `https://github.com/${repo.full_name}`,
    demo: Object.hasOwn(options, 'demo') ? options.demo : httpsUrl(repo.homepage)
  };
}

export function sortCatalog(projects, config, titles) {
  const sorted = [...projects].sort((a, b) => {
    const order = project => config.options.get(slug(project.repository))?.order ?? Infinity;
    return order(a) - order(b) || b.year - a.year || a.title.localeCompare(b.title, 'en');
  });
  const used = new Set(titles);
  const ids = new Set();
  return sorted.filter(project => {
    const title = titleKey(project.title);
    if (config.featured.has(slug(project.repository)) || ids.has(project.repositoryId) || used.has(title)) return false;
    ids.add(project.repositoryId);
    if (!project.hidden) used.add(title);
    return true;
  });
}

const escape = value => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function projectRow(project) {
  const title = escape(project.title);
  const links = [['GitHub', project.github], ['Live demo', project.demo]].flatMap(([label, url]) => {
    const href = httpsUrl(url);
    return href ? [`<a href="${escape(href)}" aria-label="${label} for ${title}" target="_blank" rel="noopener noreferrer">${label} <span aria-hidden="true">↗</span></a>`] : [];
  });
  return [
    '          <li>',
    `            <h3>${title}</h3>`,
    `            <p>${escape(project.description)}</p>`,
    `            <p class="other-meta">${escape([project.year, ...project.technologies].join(' · '))}</p>`,
    ...(links.length ? [`            <div class="other-links">${links.join('')}</div>`] : []),
    '          </li>'
  ].join('\n');
}

export function renderCatalog(html, projects) {
  const visible = projects.filter(project => !project.hidden);
  const rows = visible.slice(0, firstRows).map(projectRow);
  const extra = visible.slice(firstRows).map(projectRow);
  const section = [
    '      <section class="other-projects frame" id="other-projects" aria-labelledby="other-projects-title">',
    '        <div class="section-heading">',
    '          <h2 id="other-projects-title">Project archive<span class="accent">.</span></h2>',
    '          <p>More builds and experiments from my GitHub.</p>',
    '        </div>',
    ...(rows.length ? [
      '        <ol aria-label="Other projects" role="list">',
      ...rows,
      '        </ol>'
    ] : []),
    ...(extra.length ? [
      '        <details>',
      '          <summary>More projects</summary>',
      `          <ol start="${firstRows + 1}" aria-label="More projects" role="list">`,
      ...extra,
      '          </ol>',
      '        </details>'
    ] : []),
    '        <a class="archive-all" href="https://github.com/PlutonicSauce?tab=repositories">All GitHub repositories <span aria-hidden="true">↗</span></a>',
    '      </section>'
  ];
  const marker = / {6}<!-- other-projects:start -->[\s\S]*? {6}<!-- other-projects:end -->/g;
  if ([...html.matchAll(marker)].length !== 1) throw new Error('Expected one generated catalog block in index.html');
  return html.replace(marker, () => ['      <!-- other-projects:start -->', ...section, '      <!-- other-projects:end -->'].join('\n'));
}

export async function writeIfChanged(path, value) {
  if (await readFile(path, 'utf8') === value) return;
  await writeFile(path, value);
}
