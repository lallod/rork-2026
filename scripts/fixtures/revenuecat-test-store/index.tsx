import React, { useRef, useState } from 'react';
import { registerRootComponent } from 'expo';
import * as Application from 'expo-application';
import { Alert, Button, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Purchases, { LOG_LEVEL, type PurchasesPackage } from 'react-native-purchases';
import { MAX_ACTIONS, summarizeCustomer, summarizeError, validateCatalog, validateProbeConfiguration } from './probe';

function App() {
  const [key, setKey] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [records, setRecords] = useState<string[]>([]);
  const identity = useRef(`h07-sdk-20261019-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const locked = useRef(false);
  const configured = useRef(false);
  const actionCount = useRef(0);
  const halted = useRef(false);

  function record(action: string, result: unknown) {
    const entry = JSON.stringify({ action, result, attempt: actionCount.current });
    setRecords(previous => [...previous.slice(-19), entry]);
    console.info(`H07_TEST_STORE ${entry}`);
  }

  async function run(action: string, work: () => Promise<unknown>) {
    if (locked.current || halted.current) return;
    if (actionCount.current >= MAX_ACTIONS) {
      halted.current = true;
      setStopped(true);
      record(action, 'ACTION_LIMIT_REACHED');
      return;
    }
    locked.current = true;
    actionCount.current += 1;
    setBusy(true);
    try {
      if (configured.current && await Purchases.getAppUserID() !== identity.current) {
        throw new Error('IDENTITY_CHANGED_STOP');
      }
      record(action, await work());
    } catch (error) {
      const result = summarizeError(error);
      record(action, result);
      if (result !== 'CANCELLED' && result !== 'SDK_ERROR') {
        halted.current = true;
        setStopped(true);
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function connect() {
    await run('connect', async () => {
      const testKey = validateProbeConfiguration(Application.applicationId, key);
      if (await Purchases.isConfigured()) throw new Error('RESTART_REQUIRED');
      Purchases.setLogLevel(LOG_LEVEL.ERROR);
      Purchases.configure({ apiKey: testKey, appUserID: identity.current });
      configured.current = true;
      setKey('');
      if (await Purchases.getAppUserID() !== identity.current) throw new Error('IDENTITY_CHANGED_STOP');
      const catalog = validateCatalog(await Purchases.getOfferings());
      setPackages(catalog);
      setReady(true);
      return { offering: 'default', products: catalog.map(item => ({
        id: item.product.identifier, packageId: item.identifier,
        period: item.product.subscriptionPeriod, price: item.product.priceString,
        currency: item.product.currencyCode,
      })) };
    });
  }

  function purchase(selected: PurchasesPackage) {
    Alert.alert('Test Store only', `${selected.product.identifier}: ${selected.product.priceString}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open test dialog', onPress: () => { void run(`purchase:${selected.product.identifier}`, async () => {
        const fresh = validateCatalog(await Purchases.getOfferings());
        const current = fresh.find(item => item.identifier === selected.identifier);
        if (!current || current.product.identifier !== selected.product.identifier
          || current.product.price !== selected.product.price
          || current.product.priceString !== selected.product.priceString
          || current.product.currencyCode !== selected.product.currencyCode) {
          throw new Error('INVALID_TEST_PRODUCT');
        }
        return summarizeCustomer((await Purchases.purchasePackage(current)).customerInfo);
      }); } },
    ]);
  }

  const disabled = busy || stopped;
  return <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>KurdLove Payment Test</Text>
    <Text style={styles.status}>{stopped ? 'STOPPED' : ready ? 'TEST STORE CONNECTED' : 'NOT CONNECTED'}</Text>
    <Text selectable style={styles.identity}>{identity.current}</Text>
    {!ready && <>
      <TextInput accessibilityLabel="Test Store public SDK key" placeholder="test_..."
        autoCapitalize="none" autoCorrect={false} secureTextEntry
        value={key} onChangeText={setKey} editable={!disabled && !configured.current}
        style={styles.input} />
      <Button title="Connect Test Store" disabled={disabled || !key.trim() || configured.current} onPress={() => { void connect(); }} />
    </>}
    {ready && <>
      {packages.map(item => <View key={item.identifier} style={styles.row}>
        <Text style={styles.product}>{item.product.identifier}</Text>
        <Button title={item.product.priceString} disabled={disabled} onPress={() => purchase(item)} />
      </View>)}
      <Button title="Read status" disabled={disabled}
        onPress={() => { void run('status', async () => summarizeCustomer(await Purchases.getCustomerInfo())); }} />
      <Button title="Restore test purchases" disabled={disabled}
        onPress={() => { void run('restore', async () => summarizeCustomer(await Purchases.restorePurchases())); }} />
    </>}
    <Text style={styles.status}>{busy ? 'RUNNING' : `${actionCount.current}/${MAX_ACTIONS}`}</Text>
    {records.map((entry, index) => <Text key={index} selectable style={styles.record}>{entry}</Text>)}
  </ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f5f6f7' },
  content: { padding: 20, gap: 16, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: '700', color: '#17251e' },
  status: { fontSize: 13, fontWeight: '600', color: '#355b46' },
  identity: { fontSize: 12, color: '#5a6068' },
  input: { borderWidth: 1, borderColor: '#a0a9af', borderRadius: 6, minHeight: 48, padding: 12, backgroundColor: '#ffffff', color: '#17251e' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 },
  product: { flex: 1, fontSize: 16, color: '#17251e' },
  record: { fontSize: 12, color: '#263238', lineHeight: 18 },
});

registerRootComponent(App);
