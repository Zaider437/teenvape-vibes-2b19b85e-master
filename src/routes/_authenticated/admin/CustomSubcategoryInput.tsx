import { useState } from "react";

export function CustomSubcategoryInput({
  categoryId,
  categoryLabel,
  onConfirm,
}: {
  categoryId: string;
  categoryLabel: string;
  onConfirm: (sub: string) => void;
}) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    onConfirm(trimmed);
    setValue("");
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-card border border-dashed border-border hover:border-primary hover:bg-primary/5 transition-colors"
      >
        <span className="font-semibold text-[11px]">
          + Свой подкаталог для «{categoryLabel}»...
        </span>
      </button>
    );
  }

  return (
    <div className="flex gap-1.5">
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Например: VOZOL VISTA"
        className="flex-1 bg-background border-2 border-border rounded-lg px-2.5 py-1.5 text-xs"
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button
        onClick={submit}
        className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold text-xs"
      >
        Ок
      </button>
    </div>
  );
}
