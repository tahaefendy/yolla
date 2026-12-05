import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { CORRIDOR } from '../../../packages/core/src/corridor.ts';

/** Web ile aynı açık tema: beyaz zemin, açık nane yüzey, yeşil vurgu. */
export const colors = {
  bg: '#ffffff',
  surface: '#eef7f1',
  card: '#ffffff',
  text: '#0f1712',
  muted: '#4d5a53',
  accent: '#08753f',
  onAccent: '#ffffff',
  line: '#dbe4de',
  field: '#8a9890',
  disabled: '#a9b3ad',
  warn: '#fff6da',
  warnLine: '#e9cf7a',
  error: '#a3261b',
};

export const useColors = () => colors;

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function T({ children, muted, title, error }: { children: ReactNode; muted?: boolean; title?: boolean; error?: boolean }) {
  const c = useColors();
  return (
    <Text
      accessibilityRole={title ? 'header' : error ? 'alert' : undefined}
      style={[{ color: error ? c.error : muted ? c.muted : c.text, fontSize: title ? 20 : muted ? 13 : 15, lineHeight: title ? 26 : muted ? 18 : 22 }, title && styles.bold]}
    >
      {children}
    </Text>
  );
}

export function Card({ children, warn }: { children: ReactNode; warn?: boolean }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: warn ? c.warn : c.card, borderColor: warn ? c.warnLine : c.line }]}>{children}</View>;
}

export function Button({ label, onPress, secondary, disabled }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, { borderColor: c.accent, backgroundColor: secondary ? 'transparent' : c.accent, opacity: disabled ? 0.6 : 1 }]}
    >
      <Text style={[styles.bold, { color: secondary ? c.accent : c.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

/** Geri etkisi olan işlemler iki dokunuşla onaylanır. */
export function Confirm({ label, effect, onConfirm, disabled }: { label: string; effect: string; onConfirm: () => void; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Button secondary label={label} disabled={disabled} onPress={() => setAsking(true)} />;
  return (
    <View style={styles.gap}>
      <T>{effect}</T>
      <Button
        label="Onayla"
        disabled={disabled}
        onPress={() => {
          setAsking(false);
          onConfirm();
        }}
      />
      <Button secondary label="Vazgeç" onPress={() => setAsking(false)} />
    </View>
  );
}

export function Input({ label, ...props }: TextInputProps & { label: string }) {
  const c = useColors();
  return (
    <View style={styles.field}>
      <T muted>{label}</T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.muted}
        autoCapitalize="none"
        {...props}
        style={[styles.input, { color: c.text }]}
      />
    </View>
  );
}

export function Chip({ label, sub, on, onPress, solid }: { label: string; sub?: string; on: boolean; onPress: () => void; solid?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, sub ? styles.chipTall : null, { borderColor: on ? c.accent : c.field, borderWidth: on ? 2 : 1, backgroundColor: on ? (solid ? c.accent : c.surface) : c.bg }]}
    >
      <Text style={{ color: on && solid ? c.onAccent : c.text, fontWeight: on ? '700' : '400', textAlign: sub ? 'center' : 'auto' }}>{label}</Text>
      {sub ? <Text style={{ color: on && solid ? c.onAccent : c.muted, fontSize: 12, textAlign: 'center' }}>{sub}</Text> : null}
    </Pressable>
  );
}

export function CityPicker({ label, value, onChange, optional }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  return (
    <View style={styles.field}>
      <T muted>{label}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {optional && <Chip label="Yok" on={!value} onPress={() => onChange('')} />}
        {CORRIDOR.map((city) => (
          <Chip key={city.label} label={city.label} on={value === city.label} onPress={() => onChange(city.label)} />
        ))}
      </ScrollView>
    </View>
  );
}

/** Soru işaretine dokununca sapmanın ne olduğunu anlatır. */
export function DetourHelp() {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <Pressable accessibilityRole="button" accessibilityLabel="Sapma ne demek?" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.helpRow}>
        <T muted>En fazla ne kadar sapabilirsiniz?</T>
        <View style={[styles.helpButton, open && { backgroundColor: colors.accent }]}>
          <Text style={[styles.bold, { color: open ? colors.onAccent : colors.accent }]}>?</Text>
        </View>
      </Pressable>
      {open && (
        <View style={styles.helpText}>
          <T>Sapma, paketi almak ve bırakmak için normal yolunuzun ne kadar uzadığıdır.</T>
          <T>Örnek: Yolunuz normalde 450 km. Alım ve teslim noktalarına uğrayınca 462 km oluyorsa sapma 12 km’dir.</T>
          <T>Seçtiğiniz sınırı aşan gönderiler size önerilmez.</T>
        </View>
      )}
    </View>
  );
}

export function cityPoint(label: string, field: string) {
  const found = CORRIDOR.find((c) => c.label === label);
  if (!found) throw new Error(`${field} seçin.`);
  return found;
}

export const styles = StyleSheet.create({
  bold: { fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 8 },
  button: { borderWidth: 2, borderRadius: 999, minHeight: 48, paddingVertical: 8, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 4 },
  input: { borderWidth: 1, borderColor: colors.field, borderRadius: 12, backgroundColor: colors.bg, minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, justifyContent: 'center', fontSize: 15 },
  chip: { borderRadius: 999, minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  row: { gap: 8, flexDirection: 'row' },
  chipTall: { flexGrow: 1, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 8, alignItems: 'center' },
  pairs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pair: { flexBasis: '45%', flexGrow: 1 },
  gap: { gap: 16 },
  page: { paddingHorizontal: '5%', paddingVertical: 16, gap: 16, paddingBottom: 48 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 16, height: 16, borderRadius: 8, borderWidth: 4, borderColor: colors.accent },
  brand: { fontSize: 24, fontWeight: '800', color: colors.text },
  helpRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  helpButton: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  helpText: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, gap: 8 },
});
