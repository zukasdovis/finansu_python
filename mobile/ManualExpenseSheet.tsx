import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { createIncome, createManualExpense, Income, Receipt } from './api';
import { parseAmount } from './summary';
import { categoryStyle, colors, incomeStyle } from './theme';

// Šių kategorijų išlaidos pagal nutylėjimą laikomos nereikalingomis (kaip AI taisyklėse)
const UNNECESSARY_BY_DEFAULT = new Set([
  'Saldumynai ir užkandžiai',
  'Alkoholis ir tabakas',
  'Restoranai ir kavinės',
  'Pramogos',
]);

// vietinė data YYYY-MM-DD (toISOString duotų UTC datą, po vidurnakčio būtų vakarykštė)
function localDate(daysAgo: number) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export type Saved = { kind: 'expense'; receipt: Receipt } | { kind: 'income'; income: Income };

export function ManualExpenseSheet({
  visible,
  categories,
  incomeCategories,
  onClose,
  onSaved,
}: {
  visible: boolean;
  categories: string[];
  incomeCategories: string[];
  onClose: () => void;
  onSaved: (saved: Saved) => void;
}) {
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [necessary, setNecessary] = useState(true);
  const [daysAgo, setDaysAgo] = useState(0);
  const [saving, setSaving] = useState(false);

  const parsed = parseAmount(amount);
  const canSave = parsed !== null && category !== null && !saving;

  function reset() {
    setAmount('');
    setCategory(null);
    setNote('');
    setNecessary(true);
    setDaysAgo(0);
    setKind('expense');
  }

  function chooseKind(value: 'expense' | 'income') {
    setKind(value);
    setCategory(null);
  }

  function chooseCategory(value: string) {
    setCategory(value);
    setNecessary(!UNNECESSARY_BY_DEFAULT.has(value));
  }

  async function save() {
    if (!parsed || !category) return;
    setSaving(true);
    try {
      if (kind === 'income') {
        const income = await createIncome({
          amount: parsed,
          category,
          note: note.trim(),
          received_date: localDate(daysAgo),
        });
        onSaved({ kind: 'income', income });
      } else {
        const receipt = await createManualExpense({
          amount: parsed,
          category,
          note: note.trim(),
          is_necessary: necessary,
          purchase_date: localDate(daysAgo),
        });
        onSaved({ kind: 'expense', receipt });
      }
      reset();
    } catch (e) {
      Alert.alert('Nepavyko išsaugoti', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.sheet}>
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={styles.cancel}>Atšaukti</Text>
          </Pressable>
          <Text style={styles.title}>Naujas įrašas</Text>
          <Pressable onPress={save} disabled={!canSave} hitSlop={12}>
            {saving ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <Text style={[styles.save, !canSave && styles.disabled]}>Išsaugoti</Text>
            )}
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.segmented}>
            {(
              [
                ['expense', 'Išlaida'],
                ['income', 'Pajamos'],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                style={[styles.segment, kind === key && styles.segmentActive]}
                onPress={() => chooseKind(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: kind === key }}
              >
                <Text style={[styles.segmentText, kind === key && styles.segmentTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.amountRow}>
            <Text style={[styles.currency, { color: kind === 'income' ? colors.good : colors.muted }]}>
              {kind === 'income' ? '+' : '−'}
            </Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0,00"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              autoFocus
              style={styles.amountInput}
              accessibilityLabel="Suma eurais"
            />
            <Text style={styles.currency}>€</Text>
          </View>
          {amount !== '' && parsed === null && <Text style={styles.error}>Įvesk sumą, pvz. 12,50</Text>}

          <Text style={styles.label}>Kategorija</Text>
          <View style={styles.chips}>
            {(kind === 'income' ? incomeCategories : categories).map((c) => {
              const style = kind === 'income' ? incomeStyle(c) : categoryStyle(c);
              const selected = c === category;
              return (
                <Pressable
                  key={c}
                  onPress={() => chooseCategory(c)}
                  style={[styles.chip, selected && { borderColor: colors.accent, backgroundColor: colors.cardRaised }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Ionicons name={style.icon} size={16} color={style.color} />
                  <Text style={styles.chipText}>{c}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Aprašymas (nebūtina)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder={kind === 'income' ? 'pvz. Lapkričio alga' : 'pvz. Pietūs su draugais'}
            placeholderTextColor={colors.muted}
            maxLength={200}
            style={styles.input}
          />

          <Text style={styles.label}>Data</Text>
          <View style={styles.segmented}>
            {['Šiandien', 'Vakar'].map((label, i) => (
              <Pressable
                key={label}
                style={[styles.segment, daysAgo === i && styles.segmentActive]}
                onPress={() => setDaysAgo(i)}
                accessibilityRole="button"
                accessibilityState={{ selected: daysAgo === i }}
              >
                <Text style={[styles.segmentText, daysAgo === i && styles.segmentTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          {kind === 'expense' && (
          <View style={styles.switchRow}>
            <View style={styles.fill}>
              <Text style={styles.text}>Reikalinga išlaida</Text>
              <Text style={[styles.small, { color: necessary ? colors.good : colors.bad }]}>
                {necessary ? 'Reikalinga' : 'Nereikalinga'}
              </Text>
            </View>
            <Switch
              value={necessary}
              onValueChange={setNecessary}
              trackColor={{ true: colors.good, false: colors.cardRaised }}
              accessibilityLabel="Reikalinga išlaida"
            />
          </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.bg },
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  cancel: { color: colors.muted, fontSize: 17 },
  save: { color: colors.accent, fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.35 },
  body: { padding: 20, paddingBottom: 48 },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginVertical: 16 },
  amountInput: { color: colors.text, fontSize: 56, fontWeight: '800', minWidth: 120, textAlign: 'right' },
  currency: { color: colors.muted, fontSize: 40, fontWeight: '700' },
  error: { color: colors.bad, textAlign: 'center' },
  label: { color: colors.muted, fontSize: 15, marginTop: 24, marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.card,
  },
  chipText: { color: colors.text, fontSize: 14 },
  input: {
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.card,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  segmented: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 24, padding: 4 },
  segment: { flex: 1, paddingVertical: 10, borderRadius: 20, alignItems: 'center' },
  segmentActive: { backgroundColor: colors.text },
  segmentText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  segmentTextActive: { color: colors.bg },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 24,
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 16,
  },
  text: { color: colors.text, fontSize: 16 },
  small: { fontSize: 13, marginTop: 2 },
});
