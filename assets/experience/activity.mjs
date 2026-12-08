const endpoint = 'https://api.github.com/users/PlutonicSauce/events/public?per_page=25';
const labels = {
  PushEvent: 'Pushed code',
  PullRequestEvent: 'Worked on a pull request',
  IssuesEvent: 'Updated an issue',
  ReleaseEvent: 'Published a release',
  CreateEvent: 'Created a ref',
  IssueCommentEvent: 'Commented on an issue'
};
const MINIMUM_REFRESH = 8 * 60_000;
const cacheKey = 'portfolio-github-activity-v1';

function clean(events) {
  const seen = new Set();
  if (!Array.isArray(events)) return [];
  return events.flatMap(event => {
    const repo = event?.repo?.name;
    const type = event?.type;
    const date = Date.parse(event?.created_at);
    if (!repo || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo) ||
        repo.split('/').some(part => part === '.' || part === '..') ||
        !Object.hasOwn(labels, type) || !Number.isFinite(date)) return [];
    const key = repo + type + new Date(date).toISOString().slice(0, 10);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{repo, type, date}];
  }).slice(0, 6);
}

export function mountActivity(root) {
  const list = root.querySelector('[data-activity-items]');
  const status = root.querySelector('[data-activity-status]');
  const format = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric'});
  let events = [];
  let lastFetch = 0;
  let interval = MINIMUM_REFRESH;
  let checking = false;
  let shown = false;
  let signature = '';
  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey));
    if (cached && Date.now() - cached.time < MINIMUM_REFRESH) {
      events = cached.events;
      lastFetch = cached.time;
    }
  } catch {}

  function render() {
    status.textContent = events.length ? 'Recent public activity' : 'No recent public events to show.';
    const next = JSON.stringify(events);
    if (next === signature) return;
    signature = next;
    list.replaceChildren(...events.map(({repo, type, date}, index) => {
      const row = document.createElement('li');
      const link = document.createElement('a');
      const time = document.createElement('time');
      const label = document.createElement('span');
      link.href = 'https://github.com/' + repo;
      link.textContent = repo.split('/').at(-1);
      label.textContent = labels[type];
      time.dateTime = new Date(date).toISOString();
      time.textContent = format.format(date);
      row.style.setProperty('--row', index);
      row.append(link, label, time);
      return row;
    }));
  }

  async function refresh() {
    if (!shown || document.hidden || checking || Date.now() - lastFetch < interval) return;
    checking = true;
    lastFetch = Date.now();
    list.setAttribute('aria-busy','true');
    try {
      const response = await fetch(endpoint, {signal: AbortSignal.timeout(8000)});
      interval = Math.max(MINIMUM_REFRESH, Number(response.headers.get('X-Poll-Interval') || 0) * 1000);
      if (!response.ok) throw new Error('GitHub activity unavailable');
      events = clean(await response.json());
      render();
      try { sessionStorage.setItem(cacheKey, JSON.stringify({time:lastFetch,events})); } catch {}
    } catch {
      status.textContent = events.length ? 'Showing the last available public activity.' : 'The GitHub feed is temporarily unavailable.';
    } finally {
      checking = false;
      list.setAttribute('aria-busy','false');
    }
  }

  if (events.length || lastFetch) render();
  const visibility = new IntersectionObserver(([entry]) => {
    shown = entry.isIntersecting;
    refresh();
  });
  visibility.observe(root);
  setInterval(refresh, MINIMUM_REFRESH);
  document.addEventListener('visibilitychange', refresh);
}
