'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { dateText, localDate } from './draft';

const DAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const monthText = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
const at = (date: string) => new Date(`${date}T12:00`);
const shift = (date: string, days: number) => localDate(days, at(date));

function shiftMonth(date: string, months: number) {
  const d = at(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return localDate(0, d);
}

export function CalendarIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4m8-4v4" />
    </svg>
  );
}

interface Props {
  label: string;
  value: string;
  onChange: (date: string) => void;
  min?: string;
  max?: string;
}

/** Sitenin kendi takvimi. Klavye: oklar gün, Page Up/Down ay, Enter seçer, Esc kapatır. */
export function DatePicker({ label, value, onChange, min = localDate(), max = localDate(365) }: Props) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(min);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const focusDay = useRef(false);
  const id = useId();
  const clamp = (d: string) => (d < min ? min : d > max ? max : d);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useEffect(() => {
    if (open && focusDay.current) grid.current?.querySelector<HTMLButtonElement>(`[data-date="${cursor}"]`)?.focus();
    focusDay.current = false;
  }, [open, cursor]);

  function toggle() {
    if (!open) {
      setCursor(clamp(value || localDate()));
      focusDay.current = true;
    }
    setOpen(!open);
  }

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function move(date: string) {
    focusDay.current = true;
    setCursor(clamp(date));
  }

  function keys(e: KeyboardEvent) {
    const steps: Record<string, () => string> = {
      ArrowLeft: () => shift(cursor, -1),
      ArrowRight: () => shift(cursor, 1),
      ArrowUp: () => shift(cursor, -7),
      ArrowDown: () => shift(cursor, 7),
      PageUp: () => shiftMonth(cursor, -1),
      PageDown: () => shiftMonth(cursor, 1),
    };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    move(step());
  }

  const month = cursor.slice(0, 7);
  const first = `${month}-01`;
  const lead = (at(first).getDay() + 6) % 7;
  const count = new Date(at(first).getFullYear(), at(first).getMonth() + 1, 0).getDate();

  return (
    <div
      className="picker"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) close();
      }}
    >
      <span className="fieldlabel" id={id}>
        {label}
      </span>
      <button ref={trigger} type="button" className="picker-trigger" aria-haspopup="dialog" aria-expanded={open} aria-describedby={id} onClick={toggle}>
        <span className={value ? '' : 'placeholder'}>{value ? dateText(value) : 'Tarih seçin'}</span>
        <CalendarIcon />
      </button>
      {open && (
        <div className="calendar" role="dialog" aria-label={label}>
          <div className="calendar-head">
            <button type="button" aria-label="Önceki ay" disabled={month <= min.slice(0, 7)} onClick={() => setCursor(clamp(shiftMonth(cursor, -1)))}>
              ‹
            </button>
            <strong aria-live="polite">{monthText.format(at(first))}</strong>
            <button type="button" aria-label="Sonraki ay" disabled={month >= max.slice(0, 7)} onClick={() => setCursor(clamp(shiftMonth(cursor, 1)))}>
              ›
            </button>
          </div>
          <div className="calendar-grid" ref={grid} onKeyDown={keys}>
            {DAYS.map((d) => (
              <span key={d} className="weekday" aria-hidden="true">
                {d}
              </span>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <span key={`empty-${i}`} />
            ))}
            {Array.from({ length: count }, (_, i) => {
              const date = `${month}-${String(i + 1).padStart(2, '0')}`;
              const classes = ['day', date === value && 'selected', date === localDate() && 'today'].filter(Boolean).join(' ');
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  className={classes}
                  disabled={date < min || date > max}
                  tabIndex={date === cursor ? 0 : -1}
                  aria-pressed={date === value}
                  aria-label={dateText(date)}
                  onClick={() => {
                    onChange(date);
                    close();
                  }}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

export function TimeSelect({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  const options = value && !HALF_HOURS.includes(value) ? [...HALF_HOURS, value].sort() : HALF_HOURS;
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>
          Saat seçin
        </option>
        {options.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
    </label>
  );
}

/** Form alanı: değeri "YYYY-AA-GGTSS:DD" olarak gönderir; eksikse boş kalır. */
export function DateTimeField({ name, label, initial = '' }: { name: string; label: string; initial?: string }) {
  const [date, setDate] = useState(initial.slice(0, 10));
  const [time, setTime] = useState(initial.slice(11, 16));
  return (
    <div className="datetime">
      <DatePicker label={label} value={date} onChange={setDate} />
      <TimeSelect label="Saat" value={time} onChange={setTime} />
      <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ''} />
    </div>
  );
}
