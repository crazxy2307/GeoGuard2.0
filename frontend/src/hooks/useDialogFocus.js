import { useEffect } from 'react';
export default function useDialogFocus(open, id) {
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const timer = requestAnimationFrame(() => document.getElementById(id)?.querySelector('button, input, [tabindex="0"]')?.focus());
    const trap = event => {
      const dialog = document.getElementById(id);
      if (event.key !== 'Tab' || !dialog) return;
      const top = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter(element => element.getClientRects().length).at(-1);
      if (top !== dialog) return;
      const controls = [...dialog.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]')].filter(element => element.getClientRects().length);
      if (!controls.length) return;
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', trap);
    return () => { cancelAnimationFrame(timer); document.removeEventListener('keydown', trap); if (previous?.isConnected) previous.focus(); };
  }, [open, id]);
}
