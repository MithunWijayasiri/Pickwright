import { createTabs } from '@starwind-ui/runtime/tabs';
import { getElement, winnerOf } from '../data/demo';
import { buildSpec } from './spec';

function must<T extends Element>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Demo markup is missing ${selector}`);
  return el;
}

const demo = must<HTMLElement>('#demo');
const page = must<HTMLElement>('#demo-page');
const hl = must<HTMLElement>('#demo-hl');
const tip = must<HTMLElement>('#demo-tip');
const tipTag = must<HTMLElement>('#demo-tip-tag');
const tipLoc = must<HTMLElement>('#demo-tip-loc');
const cursor = must<SVGElement>('#demo-cursor');
const playBtn = must<HTMLButtonElement>('#demo-play');
const pickables = page.querySelectorAll<HTMLElement>('[data-key]');

const outText = must<HTMLElement>('#demo-out-text');
const outPill = must<HTMLElement>('#demo-pill');
const outTag = must<HTMLElement>('#demo-tag');
const outLoc = must<HTMLElement>('#demo-out-loc');
const outMethod = must<HTMLElement>('#demo-method');
const outArgs = must<HTMLElement>('#demo-args');
const copyBtn = must<HTMLButtonElement>('#demo-copy');
const copyLabel = must<HTMLElement>('#demo-copy-label');
const specCode = must<HTMLElement>('#spec-code');

// Same instance the Tabs component creates.
const rankTabs = createTabs(must<HTMLElement>('#rank-tabs'));
// The tab indicator is measured before the web font changes the tab widths.
void document.fonts.ready.then(() => rankTabs.refresh());
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let selected = 'signin';
let copiedTimer = 0;

function setCopied(copied: boolean) {
  clearTimeout(copiedTimer);
  copyBtn.toggleAttribute('data-copied', copied);
  copyLabel.textContent = copied ? 'Copied' : 'Copy';
}

function render() {
  const el = getElement(selected);
  const win = winnerOf(el);

  pickables.forEach((p) => p.classList.toggle('picked', p.dataset.key === selected));

  const paren = win.locator.indexOf('(');
  outPill.textContent = win.tier.pill;
  outTag.textContent = `<${el.tag}>`;
  outMethod.textContent = win.locator.slice(0, paren);
  outArgs.textContent = win.locator.slice(paren);
  specCode.innerHTML = buildSpec(selected);
  rankTabs.setValue(selected, { emit: false });
}

function pick(key: string) {
  if (key === selected) return;
  selected = key;
  setCopied(false);
  render();
  if (!reducedMotion.matches) {
    outLoc.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }
}

// Highlight for the hovered, keyboard-focused or self-played element
let hovered: HTMLElement | null = null;
let focused: HTMLElement | null = null;
let played: HTMLElement | null = null;

function updateHighlight() {
  const target = hovered ?? focused ?? played;
  if (!target) {
    hl.removeAttribute('data-on');
    return;
  }
  const el = getElement(target.dataset.key ?? '');
  const p = page.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  const top = r.top - p.top;
  const left = r.left - p.left;

  if (!hl.hasAttribute('data-on')) hl.style.transitionProperty = 'opacity';
  hl.style.top = `${top}px`;
  hl.style.left = `${left}px`;
  hl.style.width = `${r.width}px`;
  hl.style.height = `${r.height}px`;
  tipTag.textContent = el.tag;
  const loc = winnerOf(el).locator;
  tipLoc.textContent = loc.length > 40 ? `${loc.slice(0, 39)}…` : loc;
  tip.toggleAttribute('data-below', top < 34);
  tip.toggleAttribute('data-end', left + tip.offsetWidth > page.clientWidth);
  hl.setAttribute('data-on', '');
  void hl.offsetWidth;
  hl.style.transitionProperty = '';
}

// Self-playing tour: runs while the demo is on screen, until the visitor takes over.
const TOUR = ['email', 'password', 'signin', 'sso', 'forgot', 'heading'];
let autoplay = !reducedMotion.matches;
let onScreen = false;
let tourStep = 0;
// Changes whenever the tour starts or stops, which ends the run holding the old number.
let run = 0;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function moveCursor(target: HTMLElement) {
  const p = page.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  cursor.style.translate = `${r.left - p.left + r.width * 0.68}px ${r.top - p.top + r.height * 0.5}px`;
}

async function playTour() {
  const id = ++run;
  while (true) {
    const key = TOUR[tourStep];
    const target = must<HTMLElement>(`[data-key="${key}"]`, page);
    moveCursor(target);
    await wait(650);
    if (id !== run) return;
    played = target;
    updateHighlight();
    await wait(550);
    if (id !== run) return;
    cursor.setAttribute('data-press', '');
    pick(key);
    await wait(150);
    cursor.removeAttribute('data-press');
    await wait(2200);
    if (id !== run) return;
    tourStep = (tourStep + 1) % TOUR.length;
  }
}

function syncTour() {
  const playing = autoplay && onScreen;
  // Announcing every self-played pick would flood a screen reader.
  outText.setAttribute('aria-live', autoplay ? 'off' : 'polite');
  playBtn.setAttribute('aria-label', autoplay ? 'Pause demo' : 'Play demo');
  if (playing === demo.hasAttribute('data-playing')) return;
  demo.toggleAttribute('data-playing', playing);
  if (playing) {
    void playTour();
    return;
  }
  run++;
  played = null;
  updateHighlight();
}

function setAutoplay(on: boolean) {
  autoplay = on;
  syncTour();
}

playBtn.addEventListener('click', () => setAutoplay(!autoplay));
new IntersectionObserver(
  ([entry]) => {
    onScreen = entry.isIntersecting;
    syncTour();
  },
  { threshold: 0.35 },
).observe(page);

const pickableFrom = (t: EventTarget | null) => (t as Element | null)?.closest<HTMLElement>('[data-key]') ?? null;

// Mouse only: a finger scrolling past the demo also enters it.
page.addEventListener('pointerenter', (e) => {
  if (e.pointerType === 'mouse') setAutoplay(false);
});
page.addEventListener('mouseover', (e) => {
  hovered = pickableFrom(e.target);
  updateHighlight();
});
page.addEventListener('mouseleave', () => {
  hovered = null;
  updateHighlight();
});
page.addEventListener('focusin', (e) => {
  const t = pickableFrom(e.target);
  focused = t?.matches(':focus-visible') ? t : null;
  if (focused) setAutoplay(false);
  updateHighlight();
});
page.addEventListener('focusout', () => {
  focused = null;
  updateHighlight();
});
window.addEventListener('resize', updateHighlight);

page.addEventListener('click', (e) => {
  const key = pickableFrom(e.target)?.dataset.key;
  if (!key) return;
  setAutoplay(false);
  pick(key);
});
page.addEventListener('keydown', (e) => {
  // Real buttons already turn Enter and Space into a click.
  if ((e.key !== 'Enter' && e.key !== ' ') || (e.target as Element).tagName === 'BUTTON') return;
  const key = pickableFrom(e.target)?.dataset.key;
  if (!key) return;
  e.preventDefault();
  pick(key);
});

rankTabs.subscribe('valueChange', ({ value }) => {
  if (value === null) return;
  setAutoplay(false);
  pick(value);
});

copyBtn.addEventListener('click', async () => {
  setAutoplay(false);
  await navigator.clipboard.writeText(winnerOf(getElement(selected)).locator);
  setCopied(true);
  copiedTimer = window.setTimeout(() => setCopied(false), 1500);
});

render();
