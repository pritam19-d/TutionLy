import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { useTheme } from '../state/AppContext';
import { compactMoney } from '../utils/format';

export interface Series {
  label: string;
  values: number[];
  color: string;
}

/** Grouped bar chart (pure Views). Only rendered by financial screens after unlock. */
export function BarChart({ labels, series, height = 140 }: { labels: string[]; series: Series[]; height?: number }) {
  const t = useTheme();
  const max = Math.max(1, ...series.flatMap(s => s.values));
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height, gap: 6 }}>
        {labels.map((l, i) => (
          <View key={l + i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: height - 16 }}>
              {series.map(s => (
                <View key={s.label} style={{ width: Math.max(5, 18 / series.length + 2), height: Math.max(2, ((s.values[i] || 0) / max) * (height - 16)), backgroundColor: s.color, borderRadius: 4 }} />
              ))}
            </View>
            <Text style={{ color: t.muted, fontSize: 9, marginTop: 4 }}>{l}</Text>
          </View>
        ))}
      </View>
      <Legend series={series} />
    </View>
  );
}

/** Line chart for trends (react-native-svg). */
export function LineChart({ labels, series, height = 130, width = 300 }: { labels: string[]; series: Series[]; height?: number; width?: number }) {
  const t = useTheme();
  const max = Math.max(1, ...series.flatMap(s => s.values));
  const n = Math.max(1, labels.length - 1);
  const pad = 10;
  const x = (i: number) => pad + (i * (width - 2 * pad)) / n;
  const y = (v: number) => pad + (1 - v / max) * (height - 2 * pad);
  return (
    <View>
      <Text style={{ color: t.muted, fontSize: 9, marginBottom: 4 }}>max {compactMoney(max)}</Text>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        {[0.25, 0.5, 0.75].map(g => (
          <Line key={g} x1={0} x2={width} y1={pad + g * (height - 2 * pad)} y2={pad + g * (height - 2 * pad)} stroke={t.border} strokeWidth={1} />
        ))}
        {series.map(s => (
          <React.Fragment key={s.label}>
            <Polyline points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" />
            {s.values.map((v, i) => <Circle key={i} cx={x(i)} cy={y(v)} r={3} fill={s.color} />)}
          </React.Fragment>
        ))}
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        {labels.map((l, i) => <Text key={l + i} style={{ color: t.muted, fontSize: 9 }}>{l}</Text>)}
      </View>
      <Legend series={series} />
    </View>
  );
}

function Legend({ series }: { series: Series[] }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
      {series.map(s => (
        <View key={s.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: s.color }} />
          <Text style={{ color: t.muted, fontSize: 10 }}>{s.label}</Text>
        </View>
      ))}
    </View>
  );
}
