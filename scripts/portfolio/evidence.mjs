import { createHash } from 'node:crypto';
import { repoName } from './catalog.mjs';

export class HttpError extends Error {
  constructor(service, response) {
    const reset = response.headers.get('retry-after') ?? response.headers.get('x-ratelimit-reset');
    super(`${service} returned HTTP ${response.status}${reset && [403, 429].includes(response.status) ? ` (rate limit: ${reset})` : ''}`);
    this.status = response.status;
  }
}

export function githubClient(token, fetcher = fetch) {
  const headers = { accept: 'application/vnd.github+json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return async path => {
    if (!path.startsWith('/')) throw new Error('Expected a GitHub API path');
    const request = requestHeaders => fetcher(`https://api.github.com${path}`, {
      headers: requestHeaders, signal: AbortSignal.timeout(20_000)
    });
    let response = await request(headers);
    // A repository-scoped Actions token may lack access to another public repository.
    if (token && [403, 404].includes(response.status) &&
        response.headers.get('x-ratelimit-remaining') !== '0' && !response.headers.has('retry-after')) {
      response = await request({ accept: headers.accept });
    }
    if (!response.ok) throw new HttpError('GitHub', response);
    return response.json();
  };
}

export const repoEndpoint = name => {
  if (!repoName.test(name)) throw new Error('Invalid GitHub repository name');
  return '/repos/' + name.split('/').map(encodeURIComponent).join('/');
};

const ignoredPath = /(^|\/)(?:\.[^/]+|node_modules|vendor|dist|build|coverage|migrations|fixtures?|tests?|__tests__|snapshots?|examples?|samples?|generated|security|secrets?|credentials?|data|bin)(\/|$)|(?:[._-](?:tests?|spec|generated)\.|\b(?:tokens?|secrets?|credentials?)\.)/i;
const sourceFile = /\.(?:[cm]?[jt]sx?|py|go|rs|swift|java|kt|rb|cs|c|cpp|vue|svelte|html)$/i;
const manifestFile = /(?:^|\/)(?:package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml|Package\.swift)$/i;
const readmeFile = /^readme(?:\.(?:md|rst|txt))?$/i;

export function selectEvidence(tree) {
  const files = tree.filter(file => file.type === 'blob' && ['100644', '100755'].includes(file.mode) &&
    file.size > 0 && file.size <= 160_000 && !ignoredPath.test(file.path));
  const rank = ({path}) => {
    const depth = path.split('/').length;
    const entry = /(?:^|\/)(?:main|app|index|page|cli|server)\.[^/]+$/i.test(path);
    const core = /(?:^|\/)(?:domain|engine|services?|routes?|core|api|models?)[./]/i.test(path);
    return 3 * Number(entry) + 3 * Number(core) - depth;
  };
  const source = files.filter(file => sourceFile.test(file.path) && !manifestFile.test(file.path))
    .sort((a, b) => rank(b) - rank(a) || a.path.localeCompare(b.path, 'en'));
  return {
    source: source.slice(0, 10),
    sourceCount: source.length,
    support: [
      ...files.filter(file => readmeFile.test(file.path)).slice(0, 1),
      ...files.filter(file => manifestFile.test(file.path)).slice(0, 2)
    ],
    layout: [...new Set(files.map(file => file.path.split('/').slice(0, 2).join('/')))]
      .sort().slice(0, 40).map(path => path.slice(0, 100))
  };
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function normalizeCode(path, code) {
  const lines = code.trimEnd().replace(/\r\n/g, '\n');
  if (/\.py$/i.test(path)) {
    const indents = [0];
    return lines.split('\n').filter(line => line.trim()).map(line => {
      const indent = line.match(/^\s*/)[0].replace(/\t/g, '        ').length;
      while (indents.at(-1) > indent) indents.pop();
      if (indents.at(-1) < indent) indents.push(indent);
      return [indents.length, line.trim()];
    });
  }
  if (/\.(?:html|vue|svelte|go|rb|swift)$/i.test(path)) {
    return lines.split('\n').map(line => line.trim()).filter(Boolean);
  }
  // Keep literal content and combined operators intact when ignoring formatting between code tokens.
  return lines.replace(/;[ \t]*(?=\n|$)/g, '').match(
    /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[\p{L}\p{N}_$]+|\+\+|--|===?|!==?|=>|\?\.|\?\?|&&|\|\||\*\*|\S/gu
  );
}

async function readBlob(github, base, file) {
  const blob = await github(`${base}/git/blobs/${file.sha}`);
  if (blob.encoding !== 'base64') throw new Error('Unsupported GitHub blob encoding');
  return Buffer.from(blob.content, 'base64').toString('utf8');
}

export async function inspect(github, repo, cached) {
  const base = repoEndpoint(repo.full_name);
  const ref = await github(`${base}/git/ref/heads/${repo.default_branch.split('/').map(encodeURIComponent).join('/')}`);
  const head = ref.object.sha;
  if (cached?.head === head) return { ...cached, head };
  const { tree, truncated } = await github(`${base}/git/trees/${head}?recursive=1`);
  if (truncated) return { head, reason: 'The repository tree was too large to inspect reliably.' };
  const { source, sourceCount, support, layout } = selectEvidence(tree);
  if (sourceCount < 2 || source.reduce((total, file) => total + file.size, 0) < 1600) {
    return { head, reason: 'Too little implementation evidence. Add a written override if this belongs in the portfolio.' };
  }
  const excerpts = new Map();
  const changed = [];
  const blobs = {};
  // A dependency-only commit leaves every selected source blob unchanged.
  for (const file of source) {
    const previous = cached?.blobs?.[file.path];
    if (previous?.sha === file.sha) {
      blobs[file.path] = previous;
      continue;
    }
    const code = await readBlob(github, base, file);
    excerpts.set(file.path, code);
    blobs[file.path] = { sha: file.sha, hash: hash(normalizeCode(file.path, code)) };
    if (previous && previous.hash !== blobs[file.path].hash) changed.push(file);
  }
  const fingerprint = hash(Object.entries(blobs).map(([path, file]) => [path, file.hash]));
  if (fingerprint === cached?.fingerprint) return { ...cached, head, blobs };
  const files = [];
  const selected = [...new Set([...source.slice(0, 2), ...changed, ...source])].slice(0, 5);
  for (const file of [...selected, ...support]) {
    const content = excerpts.get(file.path) ?? await readBlob(github, base, file);
    const cleaned = content
      .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?-----END [^-\n]*PRIVATE KEY-----/g, '[redacted]')
      .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b/g, '[redacted]');
    const limit = source.includes(file) ? 1600 : 1200;
    const text = cleaned.length > limit ?
      cleaned.slice(0, limit * .75) + '\n[excerpt]\n' + cleaned.slice(-limit * .25) : cleaned;
    files.push({ path: file.path, text });
  }
  return { head, fingerprint, blobs, evidence: { layout, files, implementation: selected.map(file => file.path) } };
}

export async function contributionFiles(github, repo, owner, implementation) {
  const base = repoEndpoint(repo.full_name);
  const recent = await github(`${base}/commits?author=${encodeURIComponent(owner)}&per_page=2`);
  const authored = recent.filter(commit => commit.author?.login.toLowerCase() === owner.toLowerCase());
  const details = await Promise.all(authored.map(commit => github(`${base}/commits/${commit.sha}`)));
  return [...new Set(details.flatMap(commit => (commit.files ?? []).map(file => file.filename)))]
    .filter(path => implementation.includes(path));
}
