const root = document.documentElement;
const route = file => new URL(file, document.baseURI).href;

export function mountInterface(motion) {
  const theme = document.querySelector('[data-theme-toggle]');
  if (theme) {
    const reflect = () => theme.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
    reflect();
    theme.hidden = false;
    theme.addEventListener('click', event => {
      const apply = () => {
        root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        reflect();
        try { localStorage.setItem('portfolio-theme', root.dataset.theme); } catch {}
      };
      if (!document.startViewTransition || motion.matches) {
        apply();
        return;
      }
      root.classList.add('theme-changing');
      root.style.setProperty('--theme-x', (event.clientX || innerWidth / 2) + 'px');
      root.style.setProperty('--theme-y', (event.clientY || 30) + 'px');
      const transition = document.startViewTransition(apply);
      const done = () => root.classList.remove('theme-changing');
      transition.ready.catch(() => {});
      transition.finished.then(done, done);
    });
  }

  const share = event => {
    const transition = event.viewTransition;
    if (!transition) return;
    transition.ready.catch(() => {});
    if (motion.matches) transition.skipTransition();
  };
  addEventListener('pageswap', share);
  addEventListener('pagereveal', share);
  mountPalette();
  mountBlueprint();
  mountSkills();

  const garage = document.querySelector('#garage');
  if (garage) {
    const openGarage = () => {
      if (['#garage', '#project-lap'].includes(location.hash)) garage.open = true;
    };
    openGarage();
    addEventListener('hashchange', openGarage);
  }
}

const commands = [
  ['Home', './index.html#home', 'intro start'],
  ['Selected work', './index.html#projects', 'portfolio projects'],
  ['Clayzer', './clayzer.html', 'aerial evaluation github'],
  ['Not An Insider (Just Lucky)', './not-an-insider.html', 'trade market'],
  ['MissionPay Guard', './missionpay.html', 'payments case'],
  ['Engineering blueprint', './index.html#about', 'background about identity'],
  ['Workbench', './index.html#skills', 'skills languages tools'],
  ['GitHub activity', './index.html#activity', 'recent code'],
  ['Project archive', './index.html#other-projects', 'catalog'],
  ['Playground', './playground.html', 'flow fluid experiments'],
  ['Résumé', './resume.html', 'cv resume'],
  ['Contact', './index.html#contact', 'email']
];

function mountPalette() {
  const trigger = document.querySelector('[data-palette-open]');
  if (!trigger || !HTMLDialogElement.prototype.showModal) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'command-palette';
  dialog.setAttribute('aria-label', 'Quick navigation');
  dialog.innerHTML = `
    <div class="command-top">
      <label for="command-search">Find a page</label>
      <button type="button" aria-label="Close quick navigation" data-close>Close</button>
    </div>
    <input id="command-search" type="search" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="command-options" autofocus placeholder="Projects, skills, contact…">
    <ul id="command-options" role="listbox" data-native-scroll></ul>
    <p role="status" class="command-empty" hidden>No matching pages.</p>`;
  document.body.append(dialog);
  const search = dialog.querySelector('input');
  const results = dialog.querySelector('ul');
  const empty = dialog.querySelector('.command-empty');
  let options = [];
  let selected = 0;
  let before;

  function highlight(index) {
    if (!options.length) {
      search.removeAttribute('aria-activedescendant');
      return;
    }
    selected = (index + options.length) % options.length;
    options.forEach((option, i) => option.setAttribute('aria-selected', String(i === selected)));
    search.setAttribute('aria-activedescendant', options[selected].id);
    options[selected].scrollIntoView({block: 'nearest', behavior: 'instant'});
  }

  function filter() {
    const words = search.value.trim().toLowerCase().split(/\s+/);
    options = commands.flatMap(([label, href, keys], index) => {
      if (!words.every(word => (label + ' ' + keys).toLowerCase().includes(word))) return [];
      const item = document.createElement('li');
      const link = document.createElement('a');
      item.id = 'command-result-' + index;
      item.setAttribute('role', 'option');
      link.textContent = label;
      link.href = route(href);
      link.tabIndex = -1;
      item.append(link);
      return [item];
    });
    results.replaceChildren(...options);
    empty.hidden = options.length > 0;
    highlight(0);
  }

  function toggle() {
    if (dialog.open) {
      dialog.close();
      return;
    }
    before = document.activeElement;
    search.value = '';
    dialog.showModal();
    search.focus();
    filter();
  }

  trigger.hidden = false;
  trigger.addEventListener('click', toggle);
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  results.addEventListener('click', event => {
    if (event.target.closest('a')) dialog.close();
  });
  search.addEventListener('input', filter);
  search.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      highlight(selected + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter' && options[selected]) {
      event.preventDefault();
      options[selected].querySelector('a').click();
    }
  });
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      toggle();
    }
  });
  dialog.addEventListener('close', () => before?.focus({preventScroll: true}));
}

function mountBlueprint() {
  const blueprint = document.querySelector('[data-blueprint]');
  if (!blueprint) return;
  const links = [...blueprint.querySelectorAll('.blueprint-node')];
  const readouts = links.map(link => document.getElementById(link.getAttribute('aria-controls')));
  function select(index) {
    links.forEach((link, i) => {
      if (index === i) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
      readouts[i].hidden = index !== i;
    });
  }
  links.forEach((link, i) => link.addEventListener('click', event => {
    event.preventDefault();
    select(i);
  }));
  const fromHash = links.findIndex(link => link.hash === location.hash);
  select(Math.max(0, fromHash));
}

function mountSkills() {
  const list = document.querySelector('[data-skills]');
  if (!list) return;
  const original = [...list.children];
  const reset = document.querySelector('[data-skills-reset]');
  const status = document.querySelector('[data-skills-status]');
  let drag = null;

  function reorder(item, target) {
    if (item === target) return;
    const items = [...list.children];
    target[items.indexOf(item) < items.indexOf(target) ? 'after' : 'before'](item);
    const index = [...list.children].indexOf(item);
    status.textContent = `${item.querySelector('button').lastChild.textContent.trim()} moved to position ${index + 1} of ${original.length}.`;
  }

  list.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const item = event.target.closest('li');
    if (!item) return;
    event.preventDefault();
    const cols = getComputedStyle(list).gridTemplateColumns.split(' ').length;
    const steps = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols};
    const index = [...list.children].indexOf(item) + steps[event.key];
    const target = index >= 0 ? list.children[index] : null;
    if (target) {
      reorder(item, target);
      event.target.focus({preventScroll: true});
    }
  });

  list.addEventListener('pointerdown', event => {
    const button = event.target.closest('button');
    if (!button || event.button !== 0) return;
    drag = {button, item: button.closest('li'), id: event.pointerId, x: event.clientX, y: event.clientY, active: false};
    button.setPointerCapture(event.pointerId);
  });
  list.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    drag.active = true;
    drag.item.classList.add('is-dragging');
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-skills] li');
    list.querySelector('.is-drop-target')?.classList.remove('is-drop-target');
    if (hit && hit !== drag.item) hit.classList.add('is-drop-target');
  });
  function end(event) {
    if (drag?.id !== event.pointerId) return;
    const drop = list.querySelector('.is-drop-target');
    if (drop && drag.active && event.type === 'pointerup') reorder(drag.item, drop);
    drag.item.classList.remove('is-dragging');
    drop?.classList.remove('is-drop-target');
    drag = null;
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) list.addEventListener(event, end);
  reset.hidden = false;
  reset.addEventListener('click', () => {
    list.append(...original);
    status.textContent = 'Original layout restored.';
  });
}
