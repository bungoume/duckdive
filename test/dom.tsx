// A page to render components into, and the few user actions the component tests need.
// Test files using it start with `// @vitest-environment happy-dom`.
import { render, type ComponentChild } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach } from 'vitest';
import type { Field } from '../src/fields';

const root = document.body.appendChild(document.createElement('div'));
afterEach(() => act(() => render(null, root)));

/** Do something, run the effects it causes, and let the promises those start resolve and render. */
async function settled(action: () => void) {
  await act(action);
  for (let i = 0; i < 3; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

/** Render, or render again with new props. */
export const show = (ui: ComponentChild) => settled(() => render(ui, root));
/** For what a test does outside of the page, such as resolving a promise it held back. */
export const after = settled;

export const all = <T extends HTMLElement = HTMLElement>(selector: string) => [...root.querySelectorAll<T>(selector)];

export function get<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`nothing matches ${selector} in ${root.innerHTML.slice(0, 2000)}`);
  return found;
}

export const text = (selector: string) => get(selector).textContent.trim();
export const texts = (selector: string) => all(selector).map((el) => el.textContent.trim());

/** The first button with this visible text or accessible name. */
export function button(name: string, within = 'div'): HTMLElement {
  const found = all(`${within} button, ${within} [role="button"]`).find(
    (el) => el.textContent.trim() === name || el.getAttribute('aria-label') === name,
  );
  if (!found) throw new Error(`no button "${name}" within ${within}`);
  return found;
}

export const fire = (el: EventTarget, event: Event) => settled(() => el.dispatchEvent(event));

export const click = (el: HTMLElement) => fire(el, new MouseEvent('click', { bubbles: true }));
export const press = (el: HTMLElement, key: string) =>
  fire(el, new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

export function type(el: HTMLElement, value: string) {
  (el as HTMLInputElement).value = value;
  return fire(el, new Event('input', { bubbles: true }));
}
export function select(el: HTMLElement, value: string) {
  (el as HTMLSelectElement).value = value;
  return fire(el, new Event('change', { bubbles: true }));
}
export function drop(el: HTMLElement, field: string) {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  return fire(el, Object.assign(event, { dataTransfer: { getData: () => field } }));
}

export const field = (name: string, kind: Field['kind']): Field => ({
  name,
  expr: `"${name}"`,
  kind,
  duckType: kind.toUpperCase(),
  column: name,
  searchable: kind === 'string',
});
/** one field of each kind the pages treat differently */
export const FIELDS = [field('ts', 'date'), field('level', 'string'), field('ms', 'number'), field('http', 'object')];
