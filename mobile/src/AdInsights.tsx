import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { getAdReport, type AdDimension, type AdReport } from './api';
import { useTheme } from './theme';
import { fonts } from './ui';

const dimensions = { daily: 'Daily', age: 'Age', gender: 'Gender', region: 'Region' } as const;

export default function AdInsights({ token, id, checkedAt }: { token: string; id: string; checkedAt: string }) {
  const { theme } = useTheme();
  const [dimension, select] = useState<AdDimension>('daily');
  const [report, setReport] = useState<AdReport | null>();
  const [retry, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setReport(undefined);
    getAdReport(token, id, dimension).then(({ report }) => {
      if (active) setReport(report?.dimension === dimension ? report : null);
    }).catch(() => { if (active) setReport(null); });
    return () => { active = false; };
  }, [token, id, dimension, checkedAt, retry]);

  const peak = Math.max(1, ...(report?.rows ?? []).map(row => row.impressions ?? 0));
  const muted = { fontSize: 12, color: theme.muted };
  return <View style={{ gap:12 }}>
    <View style={{ flexDirection:'row', flexWrap:'wrap', gap:4 }}>
      {(Object.keys(dimensions) as AdDimension[]).map(key => <Pressable key={key} accessibilityRole="tab"
        accessibilityState={{selected:dimension===key}} onPress={()=>select(key)}
        style={{ minHeight:42, paddingHorizontal:8, justifyContent:'center', alignItems:'center', flexGrow:1,
          backgroundColor:dimension===key ? theme.accent : theme.surfaceAlt, borderRadius:10 }}>
        <Text style={{fontFamily:fonts.medium, fontSize:13, color:dimension===key ? theme.onAccent : theme.text}}>{dimensions[key]}</Text>
      </Pressable>)}
    </View>
    {report === null ? <Pressable accessibilityRole="button" onPress={()=>refresh(n=>n+1)} style={{paddingVertical:12}}>
      <Text style={{color:theme.accent}}>Report unavailable · Retry</Text>
    </Pressable> : report?.dimension !== dimension ? <Text style={muted}>Loading report…</Text>
      : !report.rows.length ? <Text style={muted}>Meta has no breakdown for this ad yet.</Text> : <>
        <Text style={muted}>Bars compare impressions.{dimension==='daily' ? ' Dates follow the ad account time zone.' : ''}</Text>
        <View style={{flexDirection:'row', gap:6}}>
          <Text style={{...muted,flex:1}}>{dimension==='daily' ? 'Date' : dimensions[dimension]}</Text>
          <Text style={{...muted,width:64,textAlign:'right'}}>Reach</Text>
          <Text style={{...muted,width:82,textAlign:'right'}}>Impressions</Text>
        </View>
        {report.rows.map(({ label, impressions, reach }, index) => <View key={label+index} style={{gap:6}}>
          <View style={{flexDirection:'row', gap:6, alignItems:'center'}}>
            <Text style={{flex:1, color:theme.text, fontFamily:fonts.medium}}>{label}</Text>
            <Text style={{...muted,width:64,textAlign:'right'}}>{reach?.toLocaleString() ?? '—'}</Text>
            <Text style={{color:theme.text, fontFamily:fonts.semibold,width:82,textAlign:'right'}}>{impressions?.toLocaleString() ?? '—'}</Text>
          </View>
          <View style={{height:6, borderRadius:3, backgroundColor:theme.border}}>
            <View style={{height:6, borderRadius:3, backgroundColor:theme.accent,width:`${100*(impressions ?? 0)/peak}%`}}/>
          </View>
        </View>)}
        {report.partial && <Text style={muted}>Showing the first {report.rows.length} results returned by Meta.</Text>}
      </>}
  </View>;
}
