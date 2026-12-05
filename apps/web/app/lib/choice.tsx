'use client';

/** İkili ızgarada tek seçimli soru; tek kalan son seçenek tam genişlik. */
export function Choice<T extends string | number>({
  name,
  label,
  value,
  options,
  onChange,
}: {
  name: string;
  label: string;
  value: T;
  options: { value: T; label: string; hint?: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend className="hidden-label">{label}</legend>
      <div className="chips pairs">
        {options.map((o) => (
          <label key={o.value} className="chip">
            <input type="radio" name={name} checked={value === o.value} disabled={o.disabled} onChange={() => onChange(o.value)} />
            <span>
              {o.label}
              {o.hint && <small>{o.hint}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
