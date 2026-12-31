import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type KeyboardEvent } from 'react';

export function Dialog({ title, heading = title, subtitle, className, id, headerAction, close, closeButton = close, children }: {
  title: string; heading?: ReactNode; subtitle?: string; className?: string; id?: string; headerAction?: ReactNode;
  close: () => void; closeButton?: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-focus]')?.focus({ preventScroll: true });
    return () => { dialog.close(); };
  }, []);
  return <dialog ref={ref} id={id} className={className} aria-label={title} onCancel={event => {
    event.preventDefault(); event.stopPropagation(); close();
  }} onClick={event => {
    if (event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }
  }}>
    <header className="dialog-heading">{subtitle ? <div><h2>{heading}</h2><small>{subtitle}</small></div> : <h2>{heading}</h2>}
      {headerAction}
      <button type="button" onClick={closeButton} aria-label="Close dialog">×</button></header>
    {children}
  </dialog>;
}

export function shortcuts(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }
}

function subscribeOnline(update: () => void) {
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return () => {
    window.removeEventListener('online', update);
    window.removeEventListener('offline', update);
  };
}

export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}

export function useViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = document.documentElement;
    const touch = matchMedia('(pointer: coarse)');
    const sizes = new Map<string, number>();
    let keyboard = false;
    let frame = 0;
    const update = () => {
      const height = viewport?.height ?? innerHeight;
      const width = viewport?.width ?? innerWidth;
      const focus = document.activeElement;
      const editing = focus instanceof HTMLTextAreaElement || (focus instanceof HTMLInputElement && !['button', 'checkbox', 'range'].includes(focus.type));
      const orientation = screen.orientation?.type ?? (screen.width > screen.height ? 'landscape' : 'portrait');
      const geometry = `${orientation}/${Math.round(width / 8)}`;
      const previous = sizes.get(geometry) ?? height;
      // Focus can leave the editor before the keyboard finishes closing.
      keyboard = touch.matches && (editing || keyboard) && (viewport?.scale ?? 1) < 1.1 && Math.max(previous, innerHeight) - height > 115;
      if (!keyboard && (!editing || height > previous)) sizes.set(geometry, Math.max(previous, height));
      root.dataset.keyboard = keyboard ? 'open' : 'closed';
      if (keyboard) {
        // Mobile browsers can pan the visual viewport while keeping the layout viewport fixed.
        root.style.setProperty('--available-height', `${height}px`);
        root.style.setProperty('--available-top', `${viewport?.offsetTop ?? 0}px`);
        const scroller = editing && focus.closest<HTMLElement>(
          '.guide-content, .background-sheet-body, .connection-fields, .new-source-dialog, .passage-dialog');
        if (scroller) {
          const field = focus.getBoundingClientRect();
          const visible = scroller.getBoundingClientRect();
          if (field.bottom > visible.bottom - 8) scroller.scrollTop += field.bottom - visible.bottom + 8;
          else if (field.top < visible.top + 8) scroller.scrollTop += field.top - visible.top - 8;
        }
      } else {
        root.style.removeProperty('--available-height');
        root.style.removeProperty('--available-top');
      }
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      delete root.dataset.keyboard;
      root.style.removeProperty('--available-height');
      root.style.removeProperty('--available-top');
    };
  }, []);
}

export function download(name: string, contents: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
