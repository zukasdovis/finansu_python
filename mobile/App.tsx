import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import {
  deleteIncome,
  deleteReceipt,
  getCategories,
  getIncomeCategories,
  getIncomes,
  getReceipts,
  Income,
  Receipt,
  ReceiptItem,
  scanReceipt,
  updateItem,
} from './api';
import { Donut, SpendingLine } from './charts';
import { ManualExpenseSheet } from './ManualExpenseSheet';
import {
  EntryFilter,
  formatEur,
  matchedAmount,
  Period,
  periodStart,
  receiptDate,
  summarize,
  sumIncome,
} from './summary';
import {
  CATEGORY_STYLE,
  CHART_CATEGORIES,
  CHART_OTHER,
  categoryStyle,
  colors,
  INCOME_ICONS,
  incomeStyle,
} from './theme';

type Tab = 'home' | 'receipts';
type ItemChanges = { category?: string; is_necessary?: boolean };
// Bendras sąrašo įrašas: čekis / rankinė išlaida arba pajamos
type Entry =
  | { kind: 'expense'; key: string; date: string; receipt: Receipt }
  | { kind: 'income'; key: string; date: string; income: Income };

const PERIODS: { key: Period; label: string }[] = [
  { key: '1M', label: '1 mėn.' },
  { key: '3M', label: '3 mėn.' },
  { key: '6M', label: '6 mėn.' },
  { key: '1Y', label: 'Metai' },
  { key: 'ALL', label: 'Viskas' },
];

// Paskutiniai serverio duomenys telefone: rodom iškart, kol serveris bunda
const cacheFile = new File(Paths.document, 'cache.json');
type Cache = { receipts: Receipt[]; incomes: Income[] };
function readCache(): Cache {
  try {
    if (cacheFile.exists) return JSON.parse(cacheFile.textSync());
  } catch {}
  return { receipts: [], incomes: [] };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [cache] = useState(readCache);
  const [receipts, setReceipts] = useState<Receipt[]>(cache.receipts);
  const [categories, setCategories] = useState<string[]>(Object.keys(CATEGORY_STYLE));
  const [openReceiptId, setOpenReceiptId] = useState<number | null>(null);
  const [scanning, setScanning] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [incomes, setIncomes] = useState<Income[]>(cache.incomes);
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('all');
  const [incomeCategories, setIncomeCategories] = useState<string[]>(Object.keys(INCOME_ICONS));

  const reload = useCallback(async () => {
    try {
      const [loadedReceipts, loadedIncomes] = await Promise.all([getReceipts(), getIncomes()]);
      setReceipts(loadedReceipts);
      setIncomes(loadedIncomes);
    } catch (e) {
      Alert.alert('Nepavyko įkelti duomenų', errorText(e));
    }
  }, []);

  useEffect(() => {
    cacheFile.write(JSON.stringify({ receipts, incomes })).catch(() => {});
  }, [receipts, incomes]);

  useEffect(() => {
    reload();
    getCategories().then(setCategories).catch(() => {});
    getIncomeCategories().then(setIncomeCategories).catch(() => {});
  }, [reload]);

  function chooseSource() {
    Alert.alert('Naujas įrašas', undefined, [
      { text: 'Fotografuoti', onPress: () => pickAndScan('camera') },
      { text: 'Pasirinkti iš nuotraukų', onPress: () => pickAndScan('library') },
      { text: 'Įvesti ranka', onPress: () => setManualOpen(true) },
      { text: 'Atšaukti', style: 'cancel' },
    ]);
  }

  async function pickAndScan(source: 'camera' | 'library') {
    const permission =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Reikia leidimo', 'Leisk programėlei naudoti kamerą arba nuotraukas nustatymuose.');
      return;
    }

    // quality < 1 priverčia iPhone grąžinti JPEG ir sumažina failą iki backendo 5 MB ribos
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled) return;

    setScanning(true);
    try {
      const receipt = await scanReceipt(result.assets[0].uri);
      setReceipts((current) => [receipt, ...current]);
      setOpenReceiptId(receipt.id);
      setTab('receipts');
    } catch (e) {
      Alert.alert('Nepavyko nuskaityti čekio', errorText(e));
    } finally {
      setScanning(false);
    }
  }

  async function changeItem(item: ReceiptItem, changes: ItemChanges) {
    try {
      const updated = await updateItem(item.id, changes);
      setReceipts((current) =>
        current.map((r) => ({ ...r, items: r.items.map((i) => (i.id === updated.id ? updated : i)) })),
      );
    } catch (e) {
      Alert.alert('Nepavyko išsaugoti', errorText(e));
    }
  }

  function confirmDelete(receipt: Receipt) {
    Alert.alert('Ištrinti čekį?', `${receipt.store_name}, ${formatEur(receipt.total)}`, [
      { text: 'Atšaukti', style: 'cancel' },
      {
        text: 'Ištrinti',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteReceipt(receipt.id);
            setOpenReceiptId(null);
            setReceipts((current) => current.filter((r) => r.id !== receipt.id));
          } catch (e) {
            Alert.alert('Nepavyko ištrinti', errorText(e));
          }
        },
      },
    ]);
  }

  function confirmDeleteIncome(income: Income) {
    Alert.alert(
      income.note || income.category,
      `+${formatEur(income.amount)}, ${income.received_date}`,
      [
        { text: 'Uždaryti', style: 'cancel' },
        {
          text: 'Ištrinti',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteIncome(income.id);
              setIncomes((current) => current.filter((i) => i.id !== income.id));
            } catch (e) {
              Alert.alert('Nepavyko ištrinti', errorText(e));
            }
          },
        },
      ],
    );
  }

  function openEntry(entry: Entry) {
    if (entry.kind === 'income') confirmDeleteIncome(entry.income);
    else openReceipt(entry.receipt.id);
  }

  function openReceipt(id: number) {
    setOpenReceiptId(id);
    setTab('receipts');
  }

  const opened = receipts.find((r) => r.id === openReceiptId);
  // naujausias pirkimas viršuje; tos pačios dienos čekiai pagal įkėlimo tvarką
  const newestFirst = [...receipts].sort(
    (a, b) => receiptDate(b).localeCompare(receiptDate(a)) || b.id - a.id,
  );
  const entries: Entry[] = [
    ...newestFirst.map((r): Entry => ({ kind: 'expense', key: `r${r.id}`, date: receiptDate(r), receipt: r })),
    ...incomes.map((i): Entry => ({ kind: 'income', key: `i${i.id}`, date: i.received_date, income: i })),
  ].sort((a, b) => b.date.localeCompare(a.date)); // sort stabilus: tos pačios dienos tvarka išlieka

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <StatusBar style="light" />
        <View style={styles.fill}>
          {tab === 'home' && (
            <HomeScreen
              receipts={newestFirst}
              incomes={incomes}
              entries={entries}
              onRefresh={reload}
              onOpen={openEntry}
              onSeeAll={() => setTab('receipts')}
            />
          )}
          {tab === 'receipts' &&
            (opened ? (
              <ReceiptScreen
                receipt={opened}
                categories={categories}
                onBack={() => setOpenReceiptId(null)}
                onChange={changeItem}
                onDelete={() => confirmDelete(opened)}
              />
            ) : (
              <EntriesScreen
                entries={entries}
                filter={entryFilter}
                onFilter={setEntryFilter}
                onOpen={openEntry}
                onRefresh={reload}
              />
            ))}
        </View>

        <SafeAreaView edges={['bottom']} style={styles.tabBar}>
          <TabButton icon="home" label="Pradžia" active={tab === 'home'} onPress={() => setTab('home')} />
          <Pressable style={styles.scanButton} onPress={chooseSource} accessibilityRole="button" accessibilityLabel="Skenuoti čekį">
            <Ionicons name="add" size={34} color={colors.accentText} />
          </Pressable>
          <TabButton
            icon="receipt"
            label="Įrašai"
            active={tab === 'receipts'}
            onPress={() => {
              setTab('receipts');
              setOpenReceiptId(null);
            }}
          />
        </SafeAreaView>
      </SafeAreaView>

      <ManualExpenseSheet
        visible={manualOpen}
        categories={categories}
        incomeCategories={incomeCategories}
        onClose={() => setManualOpen(false)}
        onSaved={(saved) => {
          if (saved.kind === 'income') setIncomes((current) => [saved.income, ...current]);
          else setReceipts((current) => [saved.receipt, ...current]);
          setManualOpen(false);
        }}
      />

      <Modal visible={scanning} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.overlayCard}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={styles.text}>AI skaito čekį...</Text>
          </View>
        </View>
      </Modal>
    </SafeAreaProvider>
  );
}

function TabButton({
  icon,
  label,
  active,
  onPress,
}: {
  icon: 'home' | 'receipt';
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.tab} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <Ionicons name={active ? icon : `${icon}-outline`} size={24} color={active ? colors.accent : colors.muted} />
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
      <View style={[styles.tabUnderline, active && styles.tabUnderlineActive]} />
    </Pressable>
  );
}

function HomeScreen({
  receipts,
  incomes,
  entries,
  onRefresh,
  onOpen,
  onSeeAll,
}: {
  receipts: Receipt[];
  incomes: Income[];
  entries: Entry[];
  onRefresh: () => Promise<void>;
  onOpen: (entry: Entry) => void;
  onSeeAll: () => void;
}) {
  const [period, setPeriod] = useState<Period>('1M');
  const [refreshing, setRefreshing] = useState(false);
  const today = new Date();
  const from = periodStart(period, today);
  const summary = summarize(receipts, from);
  const income = sumIncome(incomes, from);
  const balance = Math.round((income - summary.total) * 100) / 100;
  const unnecessaryShare = summary.total > 0 ? Math.round((summary.unnecessary / summary.total) * 100) : 0;

  const byCategory = new Map(summary.byCategory.map((c) => [c.category, c.total]));
  const otherTotal = summary.byCategory
    .filter((c) => !CHART_CATEGORIES.includes(c.category))
    .reduce((sum, c) => sum + c.total, 0);
  const segments = [
    ...CHART_CATEGORIES.filter((c) => byCategory.has(c)).map((c) => ({
      label: c,
      value: byCategory.get(c)!,
      color: CATEGORY_STYLE[c].color,
    })),
    ...(otherTotal > 0 ? [{ label: CHART_OTHER.label, value: otherTotal, color: CHART_OTHER.color }] : []),
  ];

  const recent = entries.filter((e) => !from || e.date >= from).slice(0, 3);

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      refreshControl={
        <RefreshControl
          tintColor={colors.muted}
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await onRefresh();
            setRefreshing(false);
          }}
        />
      }
    >
      <Text style={styles.hero}>Finansai</Text>

      <View style={styles.segmented}>
        {PERIODS.map((p) => (
          <Pressable
            key={p.key}
            style={[styles.segment, period === p.key && styles.segmentActive]}
            onPress={() => setPeriod(p.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: period === p.key }}
          >
            <Text style={[styles.segmentText, period === p.key && styles.segmentTextActive]}>{p.label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>Likutis</Text>
      <Text style={[styles.bigNumber, balance < 0 && { color: colors.bad }]}>
        {balance < 0 ? '−' : ''}
        {formatEur(Math.abs(balance))}
      </Text>
      <View style={styles.flowRow}>
        <View style={styles.flowCard}>
          <View style={styles.splitItem}>
            <Ionicons name="trending-up" size={16} color={colors.good} />
            <Text style={styles.muted}>Pajamos</Text>
          </View>
          <Text style={styles.flowValue}>+{formatEur(income)}</Text>
        </View>
        <View style={styles.flowCard}>
          <View style={styles.splitItem}>
            <Ionicons name="trending-down" size={16} color={colors.bad} />
            <Text style={styles.muted}>Išlaidos</Text>
          </View>
          <Text style={styles.flowValue}>−{formatEur(summary.total)}</Text>
        </View>
      </View>
      <View style={styles.splitRow}>
        <View style={styles.splitItem}>
          <Ionicons name="checkmark-circle" size={16} color={colors.good} />
          <Text style={styles.text}>Reikalinga {formatEur(summary.necessary)}</Text>
        </View>
        <View style={styles.splitItem}>
          <Ionicons name="close-circle" size={16} color={colors.bad} />
          <Text style={styles.text}>
            Nereikalinga {formatEur(summary.unnecessary)} ({unnecessaryShare}%)
          </Text>
        </View>
      </View>

      <Text style={[styles.muted, styles.chartTitle]}>Išlaidos per laikotarpį</Text>
      <View style={styles.chartBox}>
        <SpendingLine series={summary.series} from={from} today={today.toISOString().slice(0, 10)} />
      </View>

      <Text style={styles.sectionTitle}>Apžvalga</Text>
      <View style={[styles.card, styles.overview]}>
        <Donut segments={segments} centerValue={formatEur(summary.total)} centerLabel="Išlaidos" size={180} stroke={18} />
        <View style={styles.legend}>
          {segments.length === 0 && <Text style={styles.muted}>Duomenų nėra</Text>}
          {segments.map((s) => (
            <View key={s.label} style={styles.legendRow}>
              <View style={[styles.dot, { backgroundColor: s.color }]} />
              <Text style={[styles.text, styles.fill]} numberOfLines={2}>
                {s.label}
              </Text>
              <Text style={[styles.muted, styles.percent]}>{Math.round((s.value / summary.total) * 100)}%</Text>
              <Text style={[styles.textStrong, styles.amount]}>{formatEur(s.value)}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Paskutiniai įrašai</Text>
        <Pressable onPress={onSeeAll} hitSlop={12} style={styles.seeAll}>
          <Text style={styles.muted}>Visi</Text>
          <Ionicons name="arrow-forward" size={16} color={colors.muted} />
        </Pressable>
      </View>
      <View style={styles.card}>
        {recent.length === 0 && <Text style={[styles.muted, styles.cardPadding]}>Įrašų nėra. Spausk + apačioje.</Text>}
        {recent.map((e, i) => (
          <EntryRow key={e.key} entry={e} onPress={() => onOpen(e)} last={i === recent.length - 1} />
        ))}
      </View>
    </ScrollView>
  );
}

function mainCategory(receipt: Receipt) {
  const totals = new Map<string, number>();
  for (const item of receipt.items) totals.set(item.category, (totals.get(item.category) ?? 0) + item.total_price);
  return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Kita';
}

function CategoryIcon({ category, size = 44 }: { category: string; size?: number }) {
  const style = categoryStyle(category);
  return (
    <View style={[styles.iconBox, { width: size, height: size, backgroundColor: `${style.color}26` }]}>
      <Ionicons name={style.icon} size={size * 0.5} color={style.color} />
    </View>
  );
}

function EntryRow({
  entry,
  onPress,
  last,
  amount,
}: {
  entry: Entry;
  onPress: () => void;
  last?: boolean;
  amount?: number;
}) {
  if (entry.kind === 'expense')
    return <ReceiptRow receipt={entry.receipt} onPress={onPress} last={last} amount={amount} />;

  const { income } = entry;
  const style = incomeStyle(income.category);
  return (
    <Pressable style={[styles.row, !last && styles.rowBorder]} onPress={onPress}>
      <View style={[styles.iconBox, { width: 44, height: 44, backgroundColor: `${style.color}26` }]}>
        <Ionicons name={style.icon} size={22} color={style.color} />
      </View>
      <View style={styles.fill}>
        <Text style={styles.textStrong}>{income.note || income.category}</Text>
        <Text style={styles.muted}>{income.category} · pajamos</Text>
      </View>
      <View style={styles.alignEnd}>
        <Text style={[styles.textStrong, { color: colors.good }]}>+{formatEur(income.amount)}</Text>
        <Text style={styles.muted}>{income.received_date}</Text>
      </View>
    </Pressable>
  );
}

function ReceiptRow({
  receipt,
  onPress,
  last,
  amount,
}: {
  receipt: Receipt;
  onPress: () => void;
  last?: boolean;
  amount?: number; // filtruojant: tik tinkančių prekių suma
}) {
  const category = mainCategory(receipt);
  const partial = amount !== undefined && amount !== receipt.total;
  return (
    <Pressable style={[styles.row, !last && styles.rowBorder]} onPress={onPress}>
      <CategoryIcon category={category} />
      <View style={styles.fill}>
        <Text style={styles.textStrong}>{receipt.store_name}</Text>
        <Text style={styles.muted}>{partial ? `iš ${formatEur(receipt.total)} čekio` : category}</Text>
      </View>
      <View style={styles.alignEnd}>
        <Text style={styles.textStrong}>−{formatEur(amount ?? receipt.total)}</Text>
        <Text style={styles.muted}>{receiptDate(receipt)}</Text>
      </View>
    </Pressable>
  );
}

const sameFilter = (a: EntryFilter, b: EntryFilter) =>
  typeof a === 'string' || typeof b === 'string' ? a === b : a.category === b.category;

function EntriesScreen({
  entries,
  filter,
  onFilter,
  onOpen,
  onRefresh,
}: {
  entries: Entry[];
  filter: EntryFilter;
  onFilter: (filter: EntryFilter) => void;
  onOpen: (entry: Entry) => void;
  onRefresh: () => Promise<void>;
}) {
  const [refreshing, setRefreshing] = useState(false);

  // kategorijos, kurios iš tikrųjų yra įrašuose, didžiausios pirmos
  const totals = new Map<string, number>();
  for (const e of entries) {
    if (e.kind !== 'expense') continue;
    for (const i of e.receipt.items) totals.set(i.category, (totals.get(i.category) ?? 0) + i.total_price);
  }
  const usedCategories = [...totals].sort((a, b) => b[1] - a[1]).map(([c]) => c);

  const chips: { label: string; value: EntryFilter }[] = [
    { label: 'Visi', value: 'all' },
    { label: 'Nereikalingos', value: 'unnecessary' },
    { label: 'Pajamos', value: 'income' },
    ...usedCategories.map((c) => ({ label: c, value: { category: c } })),
  ];

  const rows = entries
    .map((entry) => ({
      entry,
      amount: entry.kind === 'income' ? entry.income.amount : matchedAmount(entry.receipt, filter),
    }))
    .filter(({ entry, amount }) =>
      filter === 'all' ? true : filter === 'income' ? entry.kind === 'income' : entry.kind === 'expense' && amount > 0,
    );
  const filteredCents = rows.reduce((sum, r) => sum + Math.round(r.amount * 100), 0);

  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.entry.key}
      contentContainerStyle={styles.page}
      ListHeaderComponent={
        <View>
          <Text style={styles.hero}>Įrašai</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {chips.map((chip) => {
              const selected = sameFilter(chip.value, filter);
              return (
                <Pressable
                  key={chip.label}
                  onPress={() => onFilter(chip.value)}
                  style={[styles.filterChip, selected && styles.filterChipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.filterChipText, selected && styles.filterChipTextActive]}>{chip.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {filter !== 'all' && (
            <Text style={[styles.muted, styles.filterSummary]}>
              {rows.length} {rows.length === 1 ? 'įrašas' : 'įrašai'} · {filter === 'income' ? '+' : '−'}
              {formatEur(filteredCents / 100)}
            </Text>
          )}
        </View>
      }
      refreshControl={
        <RefreshControl
          tintColor={colors.muted}
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await onRefresh();
            setRefreshing(false);
          }}
        />
      }
      ListEmptyComponent={
        <Text style={styles.muted}>
          {filter === 'all' ? 'Įrašų dar nėra. Spausk + apačioje.' : 'Pagal šį filtrą įrašų nėra.'}
        </Text>
      }
      renderItem={({ item, index }) => (
        <View
          style={[
            styles.listCard,
            index === 0 && styles.listCardFirst,
            index === rows.length - 1 && styles.listCardLast,
          ]}
        >
          <EntryRow
            entry={item.entry}
            amount={filter === 'all' ? undefined : item.amount}
            onPress={() => onOpen(item.entry)}
            last={index === rows.length - 1}
          />
        </View>
      )}
    />
  );
}

function ReceiptScreen({
  receipt,
  categories,
  onBack,
  onChange,
  onDelete,
}: {
  receipt: Receipt;
  categories: string[];
  onBack: () => void;
  onChange: (item: ReceiptItem, changes: ItemChanges) => void;
  onDelete: () => void;
}) {
  const [categoryFor, setCategoryFor] = useState<ReceiptItem | null>(null);

  return (
    <View style={styles.fill}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} hitSlop={12} style={styles.roundButton} accessibilityLabel="Atgal">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Pressable onPress={onDelete} hitSlop={12} style={styles.roundButton} accessibilityLabel="Ištrinti čekį">
          <Ionicons name="trash-outline" size={20} color={colors.bad} />
        </Pressable>
      </View>

      <FlatList
        data={receipt.items}
        keyExtractor={(i) => String(i.id)}
        contentContainerStyle={styles.page}
        ListHeaderComponent={
          <View style={styles.receiptHeader}>
            <Text style={styles.hero}>{receipt.store_name}</Text>
            <Text style={styles.muted}>{receipt.purchase_date ?? 'Data nežinoma'}</Text>
            <Text style={styles.bigNumber}>{formatEur(receipt.total)}</Text>
            <Text style={styles.muted}>Bakstelk kategoriją, kad pakeistum. Jungiklis: ar išlaida reikalinga.</Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <View
            style={[
              styles.listCard,
              styles.row,
              index === 0 && styles.listCardFirst,
              index === receipt.items.length - 1 ? styles.listCardLast : styles.rowBorder,
            ]}
          >
            <CategoryIcon category={item.category} size={40} />
            <View style={styles.fill}>
              <Text style={styles.textStrong}>{item.name}</Text>
              <Pressable onPress={() => setCategoryFor(item)} hitSlop={8} style={styles.categoryChip}>
                <Text style={styles.chipText}>{item.category}</Text>
                <Ionicons name="chevron-down" size={12} color={colors.muted} />
              </Pressable>
              <Text style={styles.muted}>{item.reason}</Text>
            </View>
            <View style={styles.alignEnd}>
              <Text style={styles.textStrong}>{formatEur(item.total_price)}</Text>
              <Switch
                value={item.is_necessary}
                onValueChange={(value) => onChange(item, { is_necessary: value })}
                trackColor={{ true: colors.good, false: colors.cardRaised }}
                accessibilityLabel={`${item.name}: reikalinga išlaida`}
              />
              <Text style={[styles.small, { color: item.is_necessary ? colors.good : colors.bad }]}>
                {item.is_necessary ? 'Reikalinga' : 'Nereikalinga'}
              </Text>
            </View>
          </View>
        )}
      />

      <Modal visible={categoryFor !== null} animationType="slide" transparent>
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheet}>
            <Text style={[styles.sectionTitle, styles.cardPadding]}>Kategorija</Text>
            <ScrollView>
              {categories.map((category) => (
                <Pressable
                  key={category}
                  style={styles.row}
                  onPress={() => {
                    if (categoryFor) onChange(categoryFor, { category });
                    setCategoryFor(null);
                  }}
                >
                  <CategoryIcon category={category} size={36} />
                  <Text style={[styles.text, styles.fill]}>{category}</Text>
                  {category === categoryFor?.category && <Ionicons name="checkmark" size={20} color={colors.accent} />}
                </Pressable>
              ))}
            </ScrollView>
            <Pressable style={styles.primaryButton} onPress={() => setCategoryFor(null)}>
              <Text style={styles.primaryButtonText}>Uždaryti</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  fill: { flex: 1 },
  page: { padding: 20, paddingBottom: 32 },
  hero: { color: colors.text, fontSize: 40, fontWeight: '800', marginBottom: 16 },
  text: { color: colors.text, fontSize: 15 },
  textStrong: { color: colors.text, fontSize: 16, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
  small: { fontSize: 12 },
  label: { color: colors.muted, fontSize: 17, marginTop: 24 },
  bigNumber: { color: colors.text, fontSize: 44, fontWeight: '800', marginVertical: 4 },

  segmented: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 24, padding: 4 },
  segment: { flex: 1, paddingVertical: 10, borderRadius: 20, alignItems: 'center' },
  segmentActive: { backgroundColor: colors.text },
  segmentText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  segmentTextActive: { color: colors.bg },

  splitRow: { gap: 6, marginTop: 12 },
  flowRow: { flexDirection: 'row', gap: 12, marginTop: 12 },
  flowCard: { flex: 1, backgroundColor: colors.card, borderRadius: 16, padding: 14, gap: 6 },
  flowValue: { color: colors.text, fontSize: 20, fontWeight: '700' },
  chartTitle: { marginTop: 24 },
  splitItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chartBox: { marginTop: 8 },

  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.text, fontSize: 24, fontWeight: '700', marginTop: 28, marginBottom: 12 },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 16 },

  card: { backgroundColor: colors.card, borderRadius: 20, marginBottom: 12, overflow: 'hidden' },
  cardPadding: { padding: 16 },
  overview: { alignItems: 'center', padding: 20, gap: 20 },
  legend: { alignSelf: 'stretch', gap: 12 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  percent: { width: 40, textAlign: 'right' },
  amount: { minWidth: 84, textAlign: 'right' },

  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16 },
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  alignEnd: { alignItems: 'flex-end', gap: 4 },
  iconBox: { borderRadius: 14, alignItems: 'center', justifyContent: 'center' },

  listCard: { backgroundColor: colors.card },
  filterRow: { gap: 8, paddingBottom: 12 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.card },
  filterChipActive: { backgroundColor: colors.text },
  filterChipText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  filterChipTextActive: { color: colors.bg },
  filterSummary: { marginBottom: 12, fontSize: 15 },
  listCardFirst: { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  listCardLast: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },

  topBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 8 },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptHeader: { marginBottom: 16, gap: 2 },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: colors.cardRaised,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginVertical: 4,
  },
  chipText: { color: colors.text, fontSize: 13 },

  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 8,
  },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 4 },
  tabText: { color: colors.muted, fontSize: 12 },
  tabTextActive: { color: colors.accent, fontWeight: '600' },
  tabUnderline: { height: 3, width: 36, borderRadius: 2, marginTop: 2 },
  tabUnderlineActive: { backgroundColor: colors.accent },
  scanButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -28,
  },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  overlayCard: { backgroundColor: colors.card, borderRadius: 20, padding: 28, alignItems: 'center', gap: 14 },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    maxHeight: '80%',
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 32,
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 8,
  },
  primaryButtonText: { color: colors.accentText, fontSize: 17, fontWeight: '700' },
});
