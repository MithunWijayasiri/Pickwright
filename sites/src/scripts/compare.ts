function must<T extends Element>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Compare markup is missing ${selector}`);
  return el;
}

const form = must<HTMLFormElement>('#login > form');
const signIn = must<HTMLButtonElement>('[data-act="signin"]', form);
const sso = must<HTMLButtonElement>('[data-act="sso"]', form);
const row = must<HTMLElement>('.check', must<HTMLTemplateElement>('#cmp-row').content);
const rememberBtn = must<HTMLButtonElement>('#cmp-remember');
const swapBtn = must<HTMLButtonElement>('#cmp-swap');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// Both columns run against the real page above, so the result is never scripted.
const finders = {
  devtools: () => document.querySelector<HTMLElement>('#login > form > button:nth-child(4)'),
  pickwright: () => [...form.querySelectorAll('button')].find((b) => b.textContent === 'Sign in') ?? null,
};

function check() {
  for (const [name, find] of Object.entries(finders)) {
    const found = find();
    for (const button of [signIn, sso]) button.toggleAttribute(`data-${name}`, button === found);
    const result = must<HTMLElement>(`#cmp-${name}`);
    result.dataset.ok = String(found === signIn);
    must('.found', result).textContent = found === signIn ? 'Finds Sign in' : found ? `Clicks the wrong button: ${found.textContent}` : 'Finds nothing';
  }
}

/** Applies a layout change, then slides every element from its old place to its new one. */
function change(mutate: () => void) {
  const before = new Map([...form.children].map((el) => [el, el.getBoundingClientRect().top]));
  mutate();
  check();
  if (reducedMotion.matches) return;
  for (const el of form.children) {
    const from = before.get(el);
    const start = from === undefined ? { opacity: 0 } : { transform: `translateY(${from - el.getBoundingClientRect().top}px)` };
    el.animate([start, {}], { duration: 380, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
  }
}

function toggle(button: HTMLButtonElement): boolean {
  const on = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(on));
  return on;
}

rememberBtn.addEventListener('click', () => {
  const on = toggle(rememberBtn);
  change(() => (on ? form.children[2].after(row) : row.remove()));
});
swapBtn.addEventListener('click', () => {
  const on = toggle(swapBtn);
  change(() => (on ? sso.after(signIn) : signIn.after(sso)));
});

check();
