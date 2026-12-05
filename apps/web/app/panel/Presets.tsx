'use client';

interface Option {
  label: string;
  hint: string;
  kg: number;
  liters: number;
}

/** Hazır boyut seçenekleri: dokununca ağırlık ve hacim alanlarını doldurur. */
export default function Presets({ options, kg, liters }: { options: Record<string, Option>; kg: string; liters: string }) {
  function fill(button: HTMLButtonElement, o: Option) {
    const form = button.form;
    for (const [name, value] of [
      [kg, o.kg],
      [liters, o.liters],
    ] as const) {
      const input = form?.elements.namedItem(name);
      if (input instanceof HTMLInputElement) input.value = String(value);
    }
  }
  return (
    <div className="presets" role="group" aria-label="Hazır boyutlar">
      {Object.entries(options).map(([key, o]) => (
        <button key={key} type="button" className="preset" onClick={(e) => fill(e.currentTarget, o)}>
          <strong>{o.label}</strong>
          <small>{o.hint}</small>
        </button>
      ))}
    </div>
  );
}
