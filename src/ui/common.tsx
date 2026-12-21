import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cls, gradientFor } from './util';
import { useApp } from '../core/store';
import { IChevronR } from './Icons';

// ---------------- artwork ----------------
export function Artwork({ src, seed, size, radius, className, alt = '' }: { src?: string; seed: string; size?: number; radius?: number; className?: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [src]);
  const style = { width: size, height: size, borderRadius: radius, background: gradientFor(seed) };
  return (
    <div className={cls('art', className)} style={style}>
      {src && !failed && (
        <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" className={cls(loaded && 'loaded')} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} draggable={false} />
      )}
    </div>
  );
}

export function Avatar({ src, name, size = 36, ring }: { src?: string; name: string; size?: number; ring?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="avatar" style={{ width: size, height: size, background: gradientFor(name), boxShadow: ring ? `0 0 0 2px var(--bg-solid), 0 0 0 4px ${ring}` : undefined }} title={name}>
      {src && !failed ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <span style={{ fontSize: size * 0.4 }}>{name.slice(0, 1).toUpperCase()}</span>}
    </div>
  );
}

// ---------------- skeleton ----------------
export function Skeleton({ w = '100%', h = 14, r = 8, style }: { w?: number | string; h?: number | string; r?: number; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

export function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="rows-skeleton" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row-skel" style={{ animationDelay: `${i * 60}ms` }}>
          <Skeleton w={40} h={40} r={10} />
          <div style={{ flex: 1, display: 'grid', gap: 6 }}>
            <Skeleton w={`${55 + ((i * 17) % 30)}%`} />
            <Skeleton w={`${25 + ((i * 11) % 20)}%`} h={11} />
          </div>
          <Skeleton w={36} h={11} />
        </div>
      ))}
    </div>
  );
}

// ---------------- section heading ----------------
export function SectionHead({ kicker, title, action, onAction }: { kicker?: string; title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="section-head">
      <div>
        {kicker && <div className="kicker">{kicker}</div>}
        <h2>{title}</h2>
      </div>
      {action && (
        <button className="link-btn" onClick={onAction}>
          {action} <IChevronR size={14} />
        </button>
      )}
    </div>
  );
}

export function Empty({ icon, title, body, children }: { icon?: ReactNode; title: string; body?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty glass-soft">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {children && <div className="empty-actions">{children}</div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cls('toggle-row', disabled && 'disabled')}>
      <span>
        <span className="toggle-label">{label}</span>
        {hint && <span className="toggle-hint">{hint}</span>}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={cls('switch', checked && 'on')} onClick={() => onChange(!checked)}>
        <span />
      </button>
    </label>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'ok' | 'warn' | 'bad' | 'neutral' | 'accent'; children: ReactNode }) {
  return <span className={cls('badge', `badge-${tone}`)}>{children}</span>;
}

// ---------------- context menu ----------------
export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  submenu?: MenuItem[];
  divider?: boolean;
}
interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
}
let menu: MenuState | null = null;
const menuListeners = new Set<() => void>();
const setMenu = (m: MenuState | null) => {
  menu = m;
  menuListeners.forEach((l) => l());
};
export function openMenu(e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void }, items: MenuItem[]) {
  e.preventDefault?.();
  e.stopPropagation?.();
  setMenu({ x: e.clientX, y: e.clientY, items });
}
export function openMenuAt(el: HTMLElement, items: MenuItem[]) {
  const r = el.getBoundingClientRect();
  setMenu({ x: r.right - 4, y: r.bottom + 4, items });
}

export function ContextMenuHost() {
  const m = useSyncExternalStore(
    (l) => {
      menuListeners.add(l);
      return () => {
        menuListeners.delete(l);
      };
    },
    () => menu,
  );
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [sub, setSub] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!m || !ref.current) return;
    setSub(null);
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(m.x, window.innerWidth - r.width - 8), y: Math.min(m.y, window.innerHeight - r.height - 8) });
    ref.current.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, [m]);
  useEffect(() => {
    if (!m) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>('.menu > button:not([disabled])') ?? [])];
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', key);
    };
  }, [m]);
  if (!m) return null;
  const subItems = sub !== null ? m.items[sub]?.submenu : null;
  return (
    <div ref={ref} className="menu-wrap" style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()} role="menu">
      <div className="menu glass">
        {m.items.map((it, i) =>
          it.divider ? (
            <div key={i} className="menu-div" />
          ) : (
            <button
              key={i}
              role="menuitem"
              disabled={it.disabled}
              className={cls(it.danger && 'danger', sub === i && 'active')}
              onMouseEnter={() => setSub(it.submenu ? i : null)}
              onClick={() => {
                if (it.submenu) return setSub(sub === i ? null : i);
                setMenu(null);
                it.onSelect?.();
              }}
            >
              {it.icon && <span className="mi">{it.icon}</span>}
              <span>{it.label}</span>
              {it.submenu && <IChevronR size={14} className="sub-chevron" />}
            </button>
          ),
        )}
      </div>
      {subItems && (
        <div className="menu glass submenu">
          {subItems.length === 0 && <div className="menu-note">No playlists yet</div>}
          {subItems.map((it, i) => (
            <button key={i} role="menuitem" disabled={it.disabled} onClick={() => (setMenu(null), it.onSelect?.())}>
              {it.icon && <span className="mi">{it.icon}</span>}
              <span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- toasts ----------------
export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cls('toast glass', `toast-${t.kind}`)} role={t.kind === 'error' ? 'alert' : 'status'}>
          {t.art ? <Artwork src={t.art} seed={t.title} size={38} radius={9} /> : <span className="toast-dot" />}
          <div>
            <div className="toast-title">{t.title}</div>
            {t.body && <div className="toast-body">{t.body}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------- modal ----------------
export function Modal({ title, onClose, children, width = 440 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // Rendered at the top of the page so it always covers the whole window.
  return createPortal(
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal glass" style={{ width }} role="dialog" aria-modal="true" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** "1 song", "2 songs", "1,204 songs". */
export const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
