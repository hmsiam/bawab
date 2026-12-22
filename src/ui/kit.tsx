import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type TextProps, type ViewStyle } from 'react-native';
import { C, F } from './theme';

export const isArabic = (s: string) => /[\u0600-\u06ff]/.test(s);

export function T({ style, ...p }: TextProps) {
  return <Text {...p} style={[k.body, style]} />;
}
export function H({ style, ...p }: TextProps) {
  return <Text accessibilityRole="header" {...p} style={[k.h, style]} />;
}

export function Button({
  label, onPress, kind = 'quiet', disabled, style,
}: { label: string; onPress: () => void; kind?: 'loud' | 'quiet' | 'danger'; disabled?: boolean; style?: ViewStyle }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [k.btn, kind === 'loud' && k.loud, (pressed || disabled) && { opacity: 0.55 }, style]}
    >
      <Text style={[k.btnText, kind === 'loud' && { color: C.ink }, kind === 'danger' && { color: C.red }]}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[k.chip, on && k.chipOn]}>
      <Text style={[k.chipText, on && { color: C.ink }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, ...p }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <T style={{ fontFamily: F.strong }}>{label}</T>
      <TextInput accessibilityLabel={label} placeholderTextColor="#8D8478" selectionColor={C.orange} {...p} style={k.input} />
      {hint ? <T style={k.hint}>{hint}</T> : null}
    </View>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={k.section}>
      <H style={{ fontSize: 26, lineHeight: 30 }}>{title}</H>
      {children}
    </View>
  );
}

export const k = StyleSheet.create({
  body: { color: C.bone, fontFamily: F.body, fontSize: 16, lineHeight: 25 },
  h: { color: C.bone, fontFamily: F.title, fontSize: 40, lineHeight: 44 },
  hint: { color: C.chrome, fontSize: 14, lineHeight: 22 },
  btn: { minHeight: 48, paddingHorizontal: 16, borderRadius: 8, backgroundColor: C.seam, alignItems: 'center', justifyContent: 'center' },
  loud: { backgroundColor: C.orange },
  btnText: { color: C.bone, fontFamily: F.strong, fontSize: 15 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: '#4A443C', justifyContent: 'center' },
  chipOn: { backgroundColor: C.orange, borderColor: C.orange },
  chipText: { color: C.bone, fontFamily: F.strong, fontSize: 14 },
  input: {
    minHeight: 50, borderRadius: 8, borderWidth: 1, borderColor: '#4A443C', backgroundColor: C.engine,
    color: C.bone, paddingHorizontal: 14, paddingVertical: 10, fontFamily: F.body, fontSize: 16,
  },
  section: { gap: 12, paddingTop: 24, borderTopWidth: 1, borderTopColor: C.seam },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  page: { padding: 20, paddingBottom: 40, gap: 24, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
