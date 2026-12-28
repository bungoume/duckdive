import { cloneElement, isValidElement, toChildArray, type ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { fmtBytes } from '../cache';
import type { FieldKind } from '../fields';
import { getSettings } from '../settings';

export function Popover(props: {
  open: boolean;
  onClose: () => void;
  button: ComponentChildren;
  children: ComponentChildren;
  align?: 'left' | 'right';
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { open, onClose } = props;
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      onClose();
      // the button comes first; without this the focus is lost together with the popover
      ref.current?.querySelector<HTMLElement>('button, [role="button"]')?.focus();
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  return (
    <div class="popover-anchor" ref={ref}>
      {isValidElement(props.button) && props.button.type === 'button'
        ? cloneElement(props.button, { 'aria-expanded': open })
        : props.button}
      {props.open && (
        <div
          class={'popover' + (props.align === 'right' ? ' right' : '')}
          style={props.width ? { width: `${props.width}px` } : undefined}
        >
          {props.children}
        </div>
      )}
    </div>
  );
}

/**
 * A form row: the label is linked to the control through a generated id. The control is the
 * first child; anything after it (hints, validation messages) is rendered below.
 */
export function FormField(props: { label: string; children: ComponentChildren; class?: string; style?: string }) {
  const id = useId();
  const [control, ...rest] = toChildArray(props.children);
  return (
    <div class={props.class ? `field-row ${props.class}` : 'field-row'} style={props.style}>
      <label for={id}>{props.label}</label>
      {isValidElement(control) ? cloneElement(control, { id }) : control}
      {rest}
    </div>
  );
}

/**
 * A number field. Until it loses the focus it shows what was typed, so that it can be emptied to
 * type another number; `onChange` gets only numbers, moved into the limits. An emptied field
 * leaves the value as it is, unless `onEmpty` says what that means.
 */
export function NumberInput(props: {
  value: number | null;
  min: number;
  max?: number;
  onChange: (n: number) => void;
  onEmpty?: () => void;
  step?: 'any';
  placeholder?: string;
  class?: string;
  /** accessible name, where no FormField gives one */
  label?: string;
  /** set by FormField */
  id?: string;
}) {
  const { value, min, max = Infinity } = props;
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      class={'input' + (props.class ? ` ${props.class}` : '')}
      type="number"
      id={props.id}
      title={props.label}
      aria-label={props.label}
      placeholder={props.placeholder}
      step={props.step}
      min={min}
      max={props.max}
      value={typed ?? value ?? ''}
      onInput={(e) => {
        const text = e.currentTarget.value;
        setTyped(text);
        if (text) props.onChange(Math.min(max, Math.max(min, Number(text))));
        else props.onEmpty?.();
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

export function FieldIcon({ kind }: { kind: FieldKind }) {
  const label: Record<FieldKind, string> = {
    string: 't',
    number: '#',
    date: '◷',
    boolean: '✓',
    object: '{}',
    list: '[]',
    json: 'J',
    unknown: '?',
  };
  return (
    <span class={'ficon kind-' + kind} title={kind}>
      {label[kind]}
    </span>
  );
}

export function fmtNum(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** Compact axis label: 1234 → "1.2k", 12345 → "12k". */
export function fmtAxisNumber(d: number): string {
  return Math.abs(d) >= 1000 ? `${(d / 1000).toFixed(Math.abs(d) >= 10000 ? 0 : 1)}k` : String(d);
}

export function fmtValue(v: unknown): string {
  if (v === null || v === undefined) return '–';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** "83.9 ms", "1.23 s", "2.5 min" for a number of milliseconds. */
export function fmtDuration(ms: number): string {
  if (ms < 1000) return `${fmtNum(ms, 1)} ms`;
  if (ms < 60_000) return `${fmtNum(ms / 1000, 2)} s`;
  if (ms < 3_600_000) return `${fmtNum(ms / 60_000, 1)} min`;
  return `${fmtNum(ms / 3_600_000, 1)} h`;
}

const BYTES_NAME = /(^|[._])(bytes|size)$/i;
const MS_NAME = /_ms$/i;

/**
 * A value of the document table: numbers of fields named …bytes / …size or …_ms are shown as
 * sizes and durations when the setting says so (the raw value stays in the tooltip).
 */
export function fmtField(name: string, v: unknown): { text: string; raw?: string } {
  const text = fmtValue(v);
  if (!getSettings().formatByName) return { text };
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : null;
  if (n === null || !Number.isFinite(n)) return { text };
  if (BYTES_NAME.test(name)) return { text: fmtBytes(n), raw: text };
  if (MS_NAME.test(name)) return { text: fmtDuration(n), raw: text };
  return { text };
}
