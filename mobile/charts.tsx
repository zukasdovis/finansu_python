import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { formatEur } from './summary';
import { colors } from './theme';

const DAY = 86_400_000;
const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);

type Point = { date: string; cumulative: number };

// Sukauptų išlaidų kreivė. Laikant pirštą rodoma tos dienos suma.
export function SpendingLine({
  series,
  from,
  today,
  height = 170,
}: {
  series: Point[];
  from: string | null;
  today: string;
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<Point | null>(null);

  if (series.length === 0) {
    return <Text style={[styles.muted, { height, textAlignVertical: 'center' }]}>Šiuo laikotarpiu išlaidų nėra.</Text>;
  }

  const last = series[series.length - 1];
  const start = from ?? series[0].date;
  const end = today > last.date ? today : last.date;
  // kreivė prasideda nuo 0 laikotarpio pradžioje ir tęsiasi iki šiandien
  const points: Point[] = [{ date: start, cumulative: 0 }, ...series, { date: end, cumulative: last.cumulative }];

  const labelWidth = 44;
  const plotWidth = Math.max(width - labelWidth, 1);
  const top = 8;
  const dateRow = 20;
  const plotHeight = height - top - dateRow;
  const t0 = toTime(start);
  const span = Math.max(toTime(end) - t0, DAY);
  const max = niceMax(last.cumulative);

  const x = (date: string) => labelWidth + ((toTime(date) - t0) / span) * plotWidth;
  const y = (value: number) => top + plotHeight - (value / max) * plotHeight;

  // laiptai: suma lieka plokščia iki čekio dienos ir tą dieną šokteli
  const line = points
    .map((p, i) =>
      i ? `H${x(p.date).toFixed(1)} V${y(p.cumulative).toFixed(1)}` : `M${x(p.date).toFixed(1)},${y(p.cumulative).toFixed(1)}`,
    )
    .join(' ');
  const area = `${line} L${x(end).toFixed(1)},${y(0)} L${labelWidth},${y(0)} Z`;
  const grid = [0, max / 2, max];

  function pick(touchX: number) {
    let nearest = series[0];
    for (const p of series) {
      if (Math.abs(x(p.date) - touchX) < Math.abs(x(nearest.date) - touchX)) nearest = p;
    }
    setActive(nearest);
  }

  return (
    <View
      style={{ height }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
      onResponderMove={(e) => pick(e.nativeEvent.locationX)}
      onResponderRelease={() => setActive(null)}
      onResponderTerminate={() => setActive(null)}
      accessible
      accessibilityLabel={`Išlaidų kreivė: nuo ${start} iki ${end} išleista ${formatEur(last.cumulative)}`}
    >
      {width > 0 && (
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.accent} stopOpacity={0.35} />
              <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {grid.map((v) => (
            <Line key={v} x1={labelWidth} x2={width} y1={y(v)} y2={y(v)} stroke={colors.border} strokeWidth={1} />
          ))}
          <Path d={area} fill="url(#fill)" />
          <Path d={line} stroke={colors.accent} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {active && (
            <>
              <Line x1={x(active.date)} x2={x(active.date)} y1={top} y2={y(0)} stroke={colors.muted} strokeWidth={1} />
              <Circle cx={x(active.date)} cy={y(active.cumulative)} r={5} fill={colors.accent} stroke={colors.bg} strokeWidth={2} />
            </>
          )}
        </Svg>
      )}
      {grid.map((v) => (
        <Text key={v} style={[styles.axisLabel, { top: y(v) - 8 }]}>
          {Math.round(v)} €
        </Text>
      ))}
      <Text style={[styles.axisLabel, styles.dateLabel, { left: labelWidth }]}>{shortDate(start)}</Text>
      <Text style={[styles.axisLabel, styles.dateLabel, { left: undefined, right: 0 }]}>{shortDate(end)}</Text>
      {active && (
        <View style={styles.tooltip} pointerEvents="none">
          <Text style={styles.tooltipValue}>{formatEur(active.cumulative)}</Text>
          <Text style={styles.muted}>iki {shortDate(active.date)}</Text>
        </View>
      )}
    </View>
  );
}

const MONTH_NAMES = ['saus.', 'vas.', 'kov.', 'bal.', 'geg.', 'birž.', 'liep.', 'rugp.', 'rugs.', 'spal.', 'lapkr.', 'gruod.'];

// "2026-11-25" -> "lapkr. 25"
function shortDate(date: string) {
  const [, month, day] = date.split('-').map(Number);
  return `${MONTH_NAMES[month - 1]} ${day}`;
}

function niceMax(value: number) {
  if (value <= 0) return 10;
  const step = 10 ** Math.floor(Math.log10(value));
  return Math.ceil((value * 1.1) / step) * step;
}

// Kategorijų „spurga“. Segmentai eina fiksuota tvarka, tarp jų 2 px tarpas.
export function Donut({
  segments,
  centerValue,
  centerLabel,
  size = 140,
  stroke = 16,
}: {
  segments: { label: string; value: number; color: string }[];
  centerValue: string;
  centerLabel: string;
  size?: number;
  stroke?: number;
}) {
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const gap = segments.length > 1 ? 2 : 0;
  let offset = 0;

  return (
    <View style={{ width: size, height: size }} accessible accessibilityLabel={`${centerLabel}: ${centerValue}`}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.cardRaised} strokeWidth={stroke} fill="none" />
        {total > 0 &&
          segments.map((s) => {
            const length = (s.value / total) * circumference;
            const dash = Math.max(length - gap, 0.5);
            const element = (
              <Circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                stroke={s.color}
                strokeWidth={stroke}
                fill="none"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
              />
            );
            offset += length;
            return element;
          })}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.donutCenter]}>
        <Text style={styles.donutValue}>{centerValue}</Text>
        <Text style={styles.muted}>{centerLabel}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  muted: { color: colors.muted, fontSize: 13 },
  axisLabel: { position: 'absolute', left: 0, color: colors.muted, fontSize: 11 },
  dateLabel: { top: undefined, bottom: 0 },
  tooltip: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: colors.cardRaised,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'flex-end',
  },
  tooltipValue: { color: colors.text, fontWeight: '700', fontSize: 15 },
  donutCenter: { alignItems: 'center', justifyContent: 'center' },
  donutValue: { color: colors.text, fontSize: 18, fontWeight: '700' },
});
