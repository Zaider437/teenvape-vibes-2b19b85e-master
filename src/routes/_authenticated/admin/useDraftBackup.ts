import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Draft } from "./products-shared";

const DRAFT_BACKUP_KEY = "lv_admin_product_draft";

/** Автосохранение черновика товара в localStorage + восстановление после перезагрузки. */
export function useDraftBackup(
  draft: Draft | null,
  setDraft: (d: Draft | null) => void,
): { requestCloseDraft: () => void; clearDraftBackup: () => void } {
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_BACKUP_KEY);
      const saved: Draft | null = raw ? JSON.parse(raw) : null;
      if (saved) {
        setDraft(saved);
        toast.info("Восстановлен несохранённый черновик товара");
      }
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearDraftBackup = () => {
    try {
      localStorage.removeItem(DRAFT_BACKUP_KEY);
    } catch {
      // ignore
    }
  };

  const requestCloseDraft = () => {
    if (!draft) return;
    const hasInput =
      draft.name.trim() !== "" ||
      draft.brand.trim() !== "" ||
      draft.description.trim() !== "" ||
      draft.image_url !== "";
    if (
      hasInput &&
      !confirm("Закрыть без сохранения? Изменения будут потеряны (черновик сохранён локально).")
    ) {
      return;
    }
    setDraft(null);
    clearDraftBackup();
  };

  return { requestCloseDraft, clearDraftBackup };
}

export function backupDraft(d: Draft | null) {
  try {
    if (!d) {
      localStorage.removeItem(DRAFT_BACKUP_KEY);
    } else {
      localStorage.setItem(DRAFT_BACKUP_KEY, JSON.stringify(d));
    }
  } catch {
    // ignore
  }
}

/** Состояние черновика с автосохранением при каждом изменении. */
export function useDraftState() {
  const [draft, setDraftState] = useState<Draft | null>(null);
  const setDraft = (d: Draft | null) => {
    setDraftState(d);
    backupDraft(d);
  };
  return { draft, setDraft };
}
