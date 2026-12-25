export interface DemoElement {
  tag: string;
  // What a test does with it: a visibility check, or a call chained onto the locator.
  action: 'expect' | `.${string}`;
  // What the engine returns for this element.
  locator: string;
  reason: string;
}

const ELEMENTS: Record<string, DemoElement> = {
  heading: {
    tag: 'h1',
    action: 'expect',
    locator: "getByRole('heading', { name: 'Sign in' })",
    reason: 'Found as the heading, because a button says Sign in too',
  },
  email: {
    tag: 'input',
    action: ".fill('ada@example.com')",
    locator: "getByRole('textbox', { name: 'Email' })",
    reason: 'Found by its label, the way a user finds it',
  },
  password: {
    tag: 'input',
    action: ".fill('hunter2')",
    locator: "getByRole('textbox', { name: 'Password' })",
    reason: 'Found by its label, so a new id or class cannot break it',
  },
  signin: {
    tag: 'button',
    action: '.click()',
    locator: "getByRole('button', { name: 'Sign in' })",
    reason: 'Found as the button, because the heading says Sign in too',
  },
  sso: {
    tag: 'button',
    action: '.click()',
    locator: "getByTestId('sso-btn')",
    reason: 'Has a test ID, so that comes first',
  },
  forgot: {
    tag: 'a',
    action: '.click()',
    locator: "getByRole('link', { name: 'Forgot your password?' })",
    reason: 'Found by its link text, so its URL can change',
  },
};

export function getElement(key: string): DemoElement {
  const el = ELEMENTS[key];
  if (!el) throw new Error(`Unknown demo element: ${key}`);
  return el;
}
