import { useEffect, useState } from "react";

/** Champ texte qui valide sa valeur à la perte du focus ou sur Entrée (une seule commande d'édition par saisie). */
export function Field({
  label,
  value,
  onCommit,
  multiline = false,
  placeholder,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    if (v !== value) onCommit(v);
  };
  return (
    <label className="field">
      <span>{label}</span>
      {multiline ? (
        <textarea value={v} placeholder={placeholder} rows={4} onChange={(e) => setV(e.target.value)} onBlur={commit} />
      ) : (
        <input
          value={v}
          placeholder={placeholder}
          onChange={(e) => setV(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setV(value);
          }}
        />
      )}
    </label>
  );
}
