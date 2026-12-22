import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { BarlowCondensed_800ExtraBold_Italic } from '@expo-google-fonts/barlow-condensed/800ExtraBold_Italic';
import { Cairo_500Medium } from '@expo-google-fonts/cairo/500Medium';
import { Cairo_700Bold } from '@expo-google-fonts/cairo/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Expecting } from './src/screens/Expecting';
import { Ledger } from './src/screens/Ledger';
import { Setup } from './src/screens/Setup';
import { TestCall } from './src/screens/TestCall';
import { StoreProvider, useStore } from './src/store';
import { C, F } from './src/ui/theme';

const TABS = ['Ledger', 'Deliveries', 'Test call', 'Setup'] as const;
type Tab = (typeof TABS)[number];

function Shell() {
  const [tab, setTab] = useState<Tab>('Ledger');
  const { ready } = useStore();
  const inset = useSafeAreaInsets();
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.road }} />;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.road }}>
      <StatusBar style="light" />
      <View style={{ paddingTop: inset.top, backgroundColor: C.road }} />
      <ScrollView key={tab} style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
        {tab === 'Ledger' ? <Ledger onTry={() => setTab('Test call')} /> : null}
        {tab === 'Deliveries' ? <Expecting onSetup={() => setTab('Setup')} /> : null}
        {tab === 'Test call' ? <TestCall onLedger={() => setTab('Ledger')} /> : null}
        {tab === 'Setup' ? <Setup /> : null}
      </ScrollView>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', borderTopWidth: 1, borderTopColor: C.seam, paddingBottom: inset.bottom }}>
        {TABS.map((t) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: t === tab }} onPress={() => setTab(t)}
            style={{ flex: 1, maxWidth: 160, minHeight: 58, alignItems: 'center', justifyContent: 'center', borderTopWidth: 3, borderTopColor: t === tab ? C.orange : 'transparent' }}>
            <Text style={{ fontFamily: F.title, fontSize: 18, color: t === tab ? C.orange : C.chrome }}>{t}</Text>
          </Pressable>
        ))}
      </View>
    </KeyboardAvoidingView>
  );
}

export default function App() {
  const [loaded, fontError] = useFonts({ BarlowCondensed_700Bold, BarlowCondensed_800ExtraBold_Italic, Cairo_500Medium, Cairo_700Bold });
  if (!loaded && !fontError) return <View style={{ flex: 1, backgroundColor: C.road }} />;
  return (
    <SafeAreaProvider>
      <StoreProvider><Shell /></StoreProvider>
    </SafeAreaProvider>
  );
}
