export type DialogField = { name: string; label: string; type?: 'text' | 'textarea' | 'select' | 'decimal'; value?: string; options?: { value: string; label: string }[]; maxlength?: number; help?: string };
export type DialogSpec = {
  title: string; message?: string; image?: string; fields?: DialogField[];
  /** When set, the dialog is a list of actions and resolves to the chosen key. */
  options?: { key: string; label: string; hint?: string; icon?: string; danger?: boolean }[];
  confirmLabel?: string; cancelLabel?: string; danger?: boolean; hideConfirm?: boolean;
};
let settle: ((value: any) => void) | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** One dialog and one toast for the whole member area (rendered by <AppDialogs>). */
export function useUi() {
  const dialog = useState<DialogSpec | null>('ui-dialog', () => null);
  const toast = useState<{ text: string; error: boolean } | null>('ui-toast', () => null);

  function open<T>(spec: DialogSpec): Promise<T | null> {
    settle?.(null);
    dialog.value = spec;
    return new Promise(resolve => { settle = resolve; });
  }
  function close(value: unknown) {
    dialog.value = null;
    settle?.(value);
    settle = null;
  }
  function notify(text: string, error = false) {
    clearTimeout(toastTimer);
    toast.value = { text, error };
    toastTimer = setTimeout(() => { toast.value = null; }, error ? 6000 : 3500);
  }
  const fail = (e: unknown) => notify(e instanceof Error ? e.message : String(e), true);
  return {
    dialog, toast, close, notify, fail,
    /** Resolves to the field values, or null when cancelled. */
    ask: (spec: DialogSpec) => open<Record<string, string>>(spec),
    choose: (spec: DialogSpec) => open<string>(spec),
  };
}
