import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { getStudioMetaAdReview, type StudioMetaAdReview } from './api';
import { useTheme } from './theme';
import { fonts, useTone } from './ui';

function deliveryLabel(data: StudioMetaAdReview) {
  const status = data.effectiveStatus;
  const now = Date.parse(data.checkedAt);
  if (status === 'ACTIVE') {
    if (data.endsAt && Date.parse(data.endsAt) <= now) return 'Ended';
    if (data.startsAt && Date.parse(data.startsAt) > now) return 'Scheduled';
    return 'Active';
  }
  if (!status) return 'Status unavailable';
  return status[0] + status.slice(1).replaceAll('_', ' ').toLowerCase();
}

export default function MetaDelivery({ token, id, dates }: {
  token: string; id: string; dates: Intl.DateTimeFormat;
}) {
  const { theme } = useTheme();
  const [data, setData] = useState<StudioMetaAdReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);
  const [linkFailed, setLinkFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      setLoading(true);
      try {
        const { review } = await getStudioMetaAdReview(token, id);
        if (active) setData(review);
      } catch {
        if (active) setData(null);
      } finally {
        if (active) {
          setLoading(false);
          timer = setTimeout(update, 60000);
        }
      }
    }
    void update();
    return () => { active = false; clearTimeout(timer); };
  }, [token, id, revision]);

  const label = data ? deliveryLabel(data) : '';
  const tone = useTone(label === 'Active' ? 'teal' : 'neutral');
  const muted = { color: theme.muted, fontSize: 13 };
  const strong = { color: theme.text, fontFamily: fonts.semibold };
  const currency = data?.currency;
  const money = (amount: number | null) => amount == null || !currency ? '—'
    : new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  const minor = (amount: number | null) => amount != null && currency && ['INR','USD','EUR','GBP'].includes(currency)
    ? money(amount / 100) : '—';
  const minutes = data?.endsAt ? Math.ceil((Date.parse(data.endsAt) - Date.parse(data.checkedAt))/60000) : 0;
  const metric = (title: string, value: string) => <View style={{flex:1, gap:3}}>
    <Text style={muted}>{title}</Text>
    <Text style={{...strong, fontSize:17}}>{value}</Text>
  </View>;
  return <View style={{gap:12, borderTopWidth:1, borderColor:theme.border, paddingTop:12}}>
    <View style={{flexDirection:'row', alignItems:'center', flexWrap:'wrap', gap:8, justifyContent:'space-between'}}>
      <Text style={strong}>Meta ad delivery</Text>
      {data && <Text style={{...strong, color:tone.color, backgroundColor:tone.soft, paddingHorizontal:10,
        paddingVertical:5, borderRadius:12}}>{label}</Text>}
    </View>
    {data ? <>
      <View style={{backgroundColor:theme.surfaceAlt, padding:12, borderRadius:12, gap:14}}>
        <View style={{flexDirection:'row',gap:10}}>
          {metric('Spent',money(data.spend))}
          {metric('Remaining',minor(data.remainingMinor))}
        </View>
        <View style={{flexDirection:'row',gap:10}}>
          {metric('Reach',data.reach?.toLocaleString() ?? '—')}
          {metric('Impressions',data.impressions?.toLocaleString() ?? '—')}
        </View>
        <Text style={muted}>Ad set budget · {minor(data.budgetMinor)}</Text>
      </View>
      <View style={{gap:5}}>
        <Text style={strong}>Schedule · {dates.resolvedOptions().timeZone}</Text>
        <Text style={muted}>Start · {data.startsAt ? dates.format(new Date(data.startsAt)) : 'Unavailable'}</Text>
        <Text style={muted}>End · {data.endsAt ? dates.format(new Date(data.endsAt)) : 'Unavailable'}</Text>
        {label === 'Active' && minutes > 0 && <Text style={strong}>{Math.floor(minutes/60)}h {minutes%60}m remaining</Text>}
      </View>
      <Text selectable style={muted}>Campaign {data.campaignId}{'\n'}Ad {data.adId}</Text>
      <Text style={muted}>Checked {dates.format(new Date(data.checkedAt))} · Ad totals may lag. A dash means unavailable.</Text>
      {data.previewUrl && <Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(data.previewUrl!).catch(()=>setLinkFailed(true))}>
        <Text style={{color:theme.accent}}>Open Meta ad preview</Text>
      </Pressable>}
      {linkFailed && <Text style={muted}>Unable to open the preview.</Text>}
    </> : <Text accessibilityLiveRegion="polite" style={muted}>{loading ? 'Checking Meta…' :
      'Live status unavailable. Check the ad account connection or open Meta Ads Manager.'}</Text>}
    <Pressable accessibilityRole="button" disabled={loading} onPress={()=>refresh(n=>n+1)}
      style={{alignItems:'center', justifyContent:'center', minHeight:44, borderRadius:10, borderWidth:1, borderColor:theme.border}}>
      <Text style={{...strong,color:theme.accent}}>{loading ? 'Refreshing…' : 'Refresh delivery'}</Text>
    </Pressable>
  </View>;
}
