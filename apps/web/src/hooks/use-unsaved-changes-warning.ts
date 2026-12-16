import { useCallback, useEffect } from "react";
import { useLocation } from "react-router-dom";

const DISCARD_CHANGES = "You have unsaved changes. Discard them?";

export function confirmDiscard(isDirty: boolean, message = DISCARD_CHANGES) {
  return !isDirty || window.confirm(message);
}

export function useUnsavedChangesWarning(
  isDirty: boolean,
  message = DISCARD_CHANGES,
) {
  const location = useLocation();
  const confirmDiscardChanges = useCallback(
    () => confirmDiscard(isDirty, message),
    [isDirty, message],
  );

  useEffect(() => {
    if (!isDirty) return;

    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }

    function onLinkClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      ) {
        return;
      }

      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !link ||
        link.hasAttribute("download") ||
        (link.target && link.target.toLowerCase() !== "_self") ||
        link.origin !== window.location.origin ||
        (link.pathname === location.pathname && link.search === location.search)
      ) {
        return;
      }

      if (!confirmDiscardChanges()) event.preventDefault();
    }

    window.addEventListener("beforeunload", onBeforeUnload);
    // Capture links in the surrounding app as well as links on the edit page.
    document.addEventListener("click", onLinkClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onLinkClick, true);
    };
  }, [
    isDirty,
    confirmDiscardChanges,
    location.pathname,
    location.search,
  ]);

  return confirmDiscardChanges;
}

export function useUnsavedDialogClose(
  isDirty: boolean,
  isSaving: boolean,
  onOpenChange: (open: boolean) => void,
) {
  return useCallback(
    (open: boolean) => {
      if (!open && (isSaving || !confirmDiscard(isDirty))) {
        return;
      }
      onOpenChange(open);
    },
    [isDirty, isSaving, onOpenChange],
  );
}
