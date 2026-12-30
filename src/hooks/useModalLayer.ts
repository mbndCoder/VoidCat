import { useEffect, useRef, type RefObject } from 'react';

const modalLayerStack: symbol[] = [];

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
  });
}

/**
 * Shared LIFO Escape stack + keyboard focus trap for VoidCat overlays/modals.
 * Guarantees Escape closes ONLY the topmost open modal (e.g. PrivacyModal over SettingsModal),
 * and keeps Tab/Shift+Tab inside that dialog until closed.
 */
export function useModalLayer(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onEscape: () => void
): void {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!open) return;
    const layerId = Symbol('voidcat-modal-layer');
    modalLayerStack.push(layerId);

    const onKeyDown = (e: KeyboardEvent) => {
      if (modalLayerStack[modalLayerStack.length - 1] !== layerId) return;

      if (e.key === 'Escape') {
        e.stopPropagation();
        onEscapeRef.current();
        return;
      }

      if (e.key !== 'Tab') return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || !container.contains(active) || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || !container.contains(active) || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      const idx = modalLayerStack.lastIndexOf(layerId);
      if (idx >= 0) modalLayerStack.splice(idx, 1);
    };
  }, [open, containerRef]);
}
