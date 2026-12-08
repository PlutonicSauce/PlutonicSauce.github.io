const demos = {
  trade: {
    valid: [
      ['Signature and nonce', 'Passed'],
      ['Identity and affiliation', 'Passed'],
      ['Balance and timing', 'Passed'],
      ['Audit entry', 'Cleared']
    ],
    restricted: [
      ['Signature and nonce', 'Passed'],
      ['Identity and affiliation', 'Blocked by declared affiliation'],
      ['Balance and timing', 'Skipped'],
      ['Audit entry', 'Blocked']
    ],
    timing: [
      ['Signature and nonce', 'Passed'],
      ['Identity and affiliation', 'Passed'],
      ['Balance and timing', 'Flagged near a material event'],
      ['Audit entry', 'Flagged']
    ]
  },
  payment: {
    matched: [
      ['Extraction', 'Invoice total matches the case record'],
      ['Risk review', 'No discrepancy in the sample'],
      ['Decision', 'Ready for approval']
    ],
    mismatch: [
      ['Extraction', 'Invoice total differs from the case record'],
      ['Risk review', 'Discrepancy requires review'],
      ['Decision', 'Held for a reviewer']
    ],
    missing: [
      ['Extraction', 'Supporting document missing'],
      ['Risk review', 'Evidence is incomplete'],
      ['Decision', 'Returned for more information']
    ]
  }
};

export function mountDemos() {
  document.querySelectorAll('[data-demo]').forEach(demo => {
    const scenarios = demos[demo.dataset.demo];
    const form = demo.querySelector('form');
    const output = demo.querySelector('[data-demo-result]');
    const status = demo.querySelector('[role="status"]');
    if (!scenarios) return;
    form.hidden = false;
    form.addEventListener('submit', event => {
      event.preventDefault();
      const rows = scenarios[form.elements.scenario.value];
      if (!rows) return;
      output.replaceChildren(...rows.map(([key, value], index) => {
        const row = document.createElement('div');
        const term = document.createElement('dt');
        const result = document.createElement('dd');
        term.textContent = key;
        result.textContent = value;
        row.style.setProperty('--row', index);
        row.append(term, result);
        return row;
      }));
      status.textContent = rows.at(-1).join('. ') + '.';
    });
  });
}
