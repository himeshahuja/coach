// Draggable dividers between the parts of the screen, as in VS Code.
// Each one sets a CSS variable on .app (a size in px); the grid reads it.
// Drag to resize, double-click to go back to the default, arrow keys when focused.
// Sizes are remembered in localStorage.
import { useLayoutEffect, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react';

const KEY = 'coach.layout';
type Sizes = Record<string, number>;
const load = (): Sizes => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const save = (sizes: Sizes) => localStorage.setItem(KEY, JSON.stringify(sizes));

export function useLayoutSizes(appRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    for (const [name, px] of Object.entries(load())) appRef.current?.style.setProperty(name, `${px}px`);
  }, [appRef]);
}

// measure(event, app) -> the new size; limits(app) -> [min, max].
type Point = { clientX: number; clientY: number };
interface Props {
  name: string;
  axis: 'x' | 'y';
  measure: (e: Point, app: HTMLElement) => number;
  limits: (app: HTMLElement) => [number, number];
  className: string;
  label: string;
}

export default function Sash({ name, axis, measure, limits, className, label }: Props) {
  const set = (app: HTMLElement, px: number) => {
    const [min, max] = limits(app);
    const size = Math.round(Math.max(min, Math.min(max, px)));
    app.style.setProperty(name, `${size}px`);
    return size;
  };
  const remember = (size: number) => save({ ...load(), [name]: size });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const sash = e.currentTarget;
    const app = sash.closest<HTMLElement>('.app')!;
    sash.setPointerCapture(e.pointerId);
    document.body.classList.add(axis === 'x' ? 'resizing-x' : 'resizing-y');
    sash.classList.add('active');
    let size: number | null = null;
    const move = (ev: globalThis.PointerEvent) => { size = set(app, measure(ev, app)); };
    const up = () => {
      sash.removeEventListener('pointermove', move);
      sash.removeEventListener('pointerup', up);
      sash.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-x', 'resizing-y');
      sash.classList.remove('active');
      if (size != null) remember(size);
    };
    sash.addEventListener('pointermove', move);
    sash.addEventListener('pointerup', up);
    sash.addEventListener('pointercancel', up);
  };

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    e.currentTarget.closest<HTMLElement>('.app')!.style.removeProperty(name);
    const sizes = load();
    delete sizes[name];
    save(sizes);
  };

  // Arrow keys move the divider 16px that way, as if dragged.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = axis === 'x' ? { ArrowRight: 16, ArrowLeft: -16 } : { ArrowDown: 16, ArrowUp: -16 };
    const delta = steps[e.key];
    if (!delta) return;
    e.preventDefault();
    const app = e.currentTarget.closest<HTMLElement>('.app')!;
    const r = e.currentTarget.getBoundingClientRect();
    const fake = axis === 'x'
      ? { clientX: r.left + r.width / 2 + delta, clientY: 0 }
      : { clientX: 0, clientY: r.top + r.height / 2 + delta };
    remember(set(app, measure(fake, app)));
  };

  return (
    <div
      className={`sash sash-${axis} ${className}`}
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      title="Drag to resize. Double-click to reset."
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
    />
  );
}
