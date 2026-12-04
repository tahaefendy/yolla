import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Chip, colors, styles, T } from './ui';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const two = (n: number) => String(n).padStart(2, '0');
const format = (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`;

/** Takvim ve saat seçimi. Değer biçimi: "GG.AA.YYYY SS:DD"; seçilmeyen parça boştur. */
export function DateTimeInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [date = '', time = ''] = value.split(' ');
  const [open, setOpen] = useState(false);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const lead = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const first = month.getTime() <= new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  const move = (step: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + step, 1));

  const arrow = (text: string, name: string, step: number, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => move(step)}
      style={[own.arrow, { opacity: disabled ? 0.35 : 1 }]}
    >
      <Text style={own.arrowText}>{text}</Text>
    </Pressable>
  );

  return (
    <View style={styles.field}>
      <T muted>{label}</T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${date || 'tarih seçin'}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.input}
      >
        <Text style={{ color: date ? colors.text : colors.muted, fontSize: 15 }}>{date || 'Tarih seçin'}</Text>
      </Pressable>
      {open && (
        <View style={own.calendar}>
          <View style={own.head}>
            {arrow('‹', 'Önceki ay', -1, first)}
            <Text style={own.month}>
              {MONTHS[month.getMonth()]} {month.getFullYear()}
            </Text>
            {arrow('›', 'Sonraki ay', 1)}
          </View>
          <View style={own.grid}>
            {DAYS.map((d) => (
              <View key={d} style={own.cell}>
                <Text style={own.weekday}>{d}</Text>
              </View>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <View key={`empty-${i}`} style={own.cell} />
            ))}
            {Array.from({ length: count }, (_, i) => {
              const day = new Date(month.getFullYear(), month.getMonth(), i + 1);
              const text = format(day);
              const past = day < today;
              const selected = text === date;
              return (
                <Pressable
                  key={text}
                  accessibilityRole="button"
                  accessibilityLabel={text}
                  accessibilityState={{ disabled: past, selected }}
                  disabled={past}
                  onPress={() => {
                    onChange(`${text} ${time}`);
                    setOpen(false);
                  }}
                  style={own.cell}
                >
                  <View style={[own.day, day.getTime() === today.getTime() && own.today, selected && own.selected]}>
                    <Text style={{ color: selected ? colors.onAccent : past ? colors.disabled : colors.text, fontWeight: past ? '400' : '600' }}>
                      {i + 1}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
      <T muted>Saat</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {TIMES.map((t) => (
          <Chip key={t} label={t} on={t === time} onPress={() => onChange(`${date} ${t}`)} />
        ))}
      </ScrollView>
    </View>
  );
}

const own = StyleSheet.create({
  calendar: { borderWidth: 1, borderColor: colors.line, borderRadius: 20, padding: 12, backgroundColor: colors.card, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  month: { fontWeight: '700', fontSize: 16, color: colors.text },
  arrow: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  arrowText: { color: colors.accent, fontSize: 24, lineHeight: 28 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.28%', minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  weekday: { fontSize: 12, fontWeight: '700', color: colors.muted },
  day: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  today: { borderColor: colors.accent },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent },
});
