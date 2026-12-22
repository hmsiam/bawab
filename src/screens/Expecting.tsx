import { useState } from 'react';
import { View } from 'react-native';
import { latinDigits } from '../core/phone';
import { serviceById, SERVICES } from '../core/services';
import { newId, useStore } from '../store';
import { Button, Chip, Field, H, k, Section, T } from '../ui/kit';
import { C, F } from '../ui/theme';

export function Expecting({ onSetup }: { onSetup: () => void }) {
  const { data, set } = useStore();
  const [service, setService] = useState('talabat');
  const [ref, setRef] = useState('');
  const [amount, setAmount] = useState('');
  const [pinId, setPin] = useState<string | null>(null);
  const [error, setError] = useState('');
  const pin = data.pins.find((p) => p.id === pinId) ?? data.pins[0];

  function add() {
    const digits = latinDigits(ref).replace(/\D/g, '');
    const money = latinDigits(amount).replace(/[,\s]/g, '');
    if (!digits && !money) return setError('Add the order number or the cash amount. Bawab needs one to check the driver.');
    if (ref.trim() && digits.length < 3) return setError('The order number needs at least 3 digits.');
    if (money && !(Number(money) > 0)) return setError('Enter the amount as a number, such as 245.');
    if (Number(money) > 1_000_000) return setError('That amount is too large.');
    if (!pin) return setError('Add a delivery location in Setup first.');
    set((d) => ({
      ...d,
      expected: [{ id: newId(), service, ref: ref.trim() || undefined, amount: money ? Number(money) : undefined, pin: pin.id }, ...d.expected],
    }));
    setRef(''); setAmount(''); setError('');
  }

  return (
    <View style={k.page}>
      <View style={{ gap: 8 }}>
        <H>Deliveries you expect</H>
        <T>A driver gets your location only after giving the right company and the right order number or amount.</T>
      </View>

      {data.expected.length === 0 ? <T style={{ color: C.chrome }}>Nothing expected yet.</T> : (
        <View>
          {data.expected.map((e) => (
            <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.seam }}>
              <View style={{ flex: 1 }}>
                <H accessibilityRole="text" style={{ fontSize: 24, lineHeight: 28 }}>{serviceById(e.service)?.name}</H>
                <T style={{ color: C.chrome }}>
                  {[e.ref && `Order ${e.ref}`, e.amount && `EGP ${e.amount}`, `to ${data.pins.find((p) => p.id === e.pin)?.label ?? 'a deleted location'}`].filter(Boolean).join(', ')}
                </T>
              </View>
              <Button label="Arrived" onPress={() => set((d) => ({ ...d, expected: d.expected.filter((x) => x.id !== e.id) }))} />
            </View>
          ))}
        </View>
      )}

      <Section title="Add a delivery">
        <View style={k.row}>{SERVICES.map((x) => <Chip key={x.id} label={x.name} on={x.id === service} onPress={() => setService(x.id)} />)}</View>
        <Field label="Order or tracking number" value={ref} onChangeText={setRef} placeholder="88412" maxLength={60} autoCorrect={false} />
        <Field label="Cash to collect (EGP)" value={amount} onChangeText={setAmount} placeholder="245" keyboardType="decimal-pad" />
        {data.pins.length > 0 ? (
          <>
            <T style={{ fontFamily: F.strong }}>Send the driver to</T>
            <View style={k.row}>{data.pins.map((p) => <Chip key={p.id} label={p.label} on={p.id === pin?.id} onPress={() => setPin(p.id)} />)}</View>
          </>
        ) : <Button label="Add a delivery location" onPress={onSetup} />}
        {error ? <T accessibilityRole="alert" style={{ color: C.red }}>{error}</T> : null}
        <Button kind="loud" label="Add delivery" onPress={add} />
      </Section>
    </View>
  );
}
