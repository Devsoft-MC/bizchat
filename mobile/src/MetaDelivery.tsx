import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-react-native';
import { getStudioMetaAdReview, type StudioMetaAdReview } from './api';
import AdInsights from './AdInsights';
import { useTheme } from './theme';
import { fonts, useTone } from './ui';

function deliveryLabel(data: StudioMetaAdReview, now: number) {
  const status = data.effectiveStatus;
  if (status === 'ACTIVE') {
    if (data.endsAt && Date.parse(data.endsAt) <= now) return 'Ended';
    if (data.startsAt && Date.parse(data.startsAt) > now) return 'Scheduled';
    return 'Active';
  }
  if (!status) return 'Status unavailable';
  return status[0] + status.slice(1).replaceAll('_', ' ').toLowerCase();
}

function duration(ms: number, seconds = false) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  return [h ? h+'h' : '', m || (seconds ? h : !h) ? m+'m' : '', seconds ? total%60+'s' : ''].filter(Boolean).join(' ');
}

export default function MetaDelivery({ token, id, dates }: {
  token: string; id: string; dates: Intl.DateTimeFormat;
}) {
  const { theme } = useTheme();
  const [data, setData] = useState<StudioMetaAdReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);
  const [linkFailed, setLinkFailed] = useState(false);
  const [expanded, expand] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      setLoading(true);
      try {
        const { review } = await getStudioMetaAdReview(token, id);
        if (!active) return;
        const checked = Date.parse(review.checkedAt);
        setNow(checked);
        setData(review);
        const state = deliveryLabel(review, checked);
        if (state !== 'Ended' && !['ARCHIVED','DELETED','COMPLETED'].includes(review.effectiveStatus ?? '')) {
          timer = setTimeout(update, 60000);
        }
      } catch {
        if (active) {
          setData(null);
          timer = setTimeout(update, 60000);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void update();
    return () => { active = false; clearTimeout(timer); };
  }, [token, id, revision]);

  useEffect(() => {
    if (!data?.endsAt || data.effectiveStatus !== 'ACTIVE') return;
    const checked = Date.parse(data.checkedAt);
    const end = Date.parse(data.endsAt);
    if (end <= checked) return;
    const received = Date.now();
    const timer = setInterval(() => {
      const current = checked + Date.now() - received;
      setNow(current);
      if (current >= end) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [data]);

  const label = data ? deliveryLabel(data, now) : '';
  const tone = useTone(label === 'Active' ? 'teal' : label.includes('paused') || label==='Paused' ? 'amber' : 'neutral');
  const muted = { color: theme.muted, fontSize: 13 };
  const strong = { color: theme.text, fontFamily: fonts.semibold };
  const row = {flexDirection:'row', gap:10, alignItems:'center', justifyContent:'space-between'} as const;
  const currency = data?.currency;
  const money = (amount: number | null) => amount == null || !currency ? '—'
    : new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  const major = (amount?: number | null) => amount != null && currency && ['INR','USD','EUR','GBP'].includes(currency)
    ? amount / 100 : null;
  const budget = major(data?.budgetMinor);
  const percent = budget && data?.spend != null ? Math.round(data.spend * 100 / budget) : null;
  const start = data?.startsAt ? Date.parse(data.startsAt) : null;
  const end = data?.endsAt ? Date.parse(data.endsAt) : null;
  const metric = (title: string, value: string, large=false) => <View style={{flex:1,gap:4}}>
    <Text style={muted}>{title}</Text>
    <Text selectable style={{...strong,fontSize:large ? 22 : 17}}>{value}</Text>
  </View>;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <View style={{gap:14,borderTopWidth:1,borderColor:theme.border,paddingTop:14}}>
    <View style={{...row,flexWrap:'wrap'}}>
      <Text accessibilityRole="header" style={{...strong,fontSize:18}}>Ad performance</Text>
      {data && <Text style={{...strong,color:tone.color,backgroundColor:tone.soft,paddingHorizontal:11,
        paddingVertical:5,borderRadius:15}}>{label}</Text>}
    </View>
    {data ? <>
      <View style={{gap:8}}>
        <View style={{...row,flexWrap:'wrap'}}>
          <Text style={strong}>{money(data.spend)} spent{budget ? ' of '+money(budget) : ''}</Text>
          {percent != null && <Text style={{...strong,color:theme.accent}}>{percent}%</Text>}
        </View>
        {percent != null && <View accessibilityRole="progressbar" accessibilityLabel="Ad spend against ad set budget"
          accessibilityValue={{min:0,max:100,now:Math.min(100,percent)}} style={{height:8,borderRadius:4,backgroundColor:theme.border}}>
          <View style={{height:8,borderRadius:4,width:`${Math.min(percent,100)}%`,backgroundColor:theme.accent}}/>
        </View>}
        <Text style={muted}>{money(major(data.remainingMinor))} remaining in ad set</Text>
      </View>
      <View style={{backgroundColor:theme.surfaceAlt,padding:14,borderRadius:12,gap:14}}>
        <View style={row}>
          {metric('Reach',data.reach?.toLocaleString() ?? '—',true)}
          {metric('Impressions',data.impressions?.toLocaleString() ?? '—',true)}
        </View>
        <View style={row}>
          {metric('Frequency',data.reach && data.impressions != null ? (data.impressions/data.reach).toFixed(2) : '—')}
          {metric('CPM',data.impressions && data.spend != null ? money(data.spend*1000/data.impressions) : '—')}
        </View>
        <View style={row}>
          {metric('Clicks',data.clicks?.toLocaleString() ?? '—')}
          {metric('Click-through rate',data.impressions && data.clicks != null ? (data.clicks*100/data.impressions).toFixed(2)+'%' : '—')}
        </View>
      </View>
      <View style={{gap:6}}>
        <Text style={strong}>Schedule · {dates.resolvedOptions().timeZone}</Text>
        <Text style={muted}>Start · {start != null ? dates.format(start) : 'Unavailable'}</Text>
        <Text style={muted}>End · {end != null ? dates.format(end) : 'Unavailable'}</Text>
        {start != null && end != null && end > start && <Text style={muted}>Duration · {duration(end-start)}</Text>}
        {label==='Active' && end != null && <Text style={{...strong,color:theme.accent}}>{duration(end-now,true)} remaining</Text>}
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>expand(!expanded)}
        style={{...row,minHeight:44,borderTopWidth:1,borderColor:theme.border}}>
        <Text style={{...strong,color:theme.accent}}>Detailed insights</Text>
        <Chevron size={18} color={theme.accent}/>
      </Pressable>
      {expanded && <>
        <View style={row}>{metric('Reactions',data.reactions?.toLocaleString() ?? '—')}{metric('Comments',data.comments?.toLocaleString() ?? '—')}</View>
        <View style={row}>{metric('Shares',data.shares?.toLocaleString() ?? '—')}{metric('Video views',data.videoViews?.toLocaleString() ?? '—')}</View>
        <AdInsights token={token} id={id} checkedAt={data.checkedAt}/>
        <Text style={muted}>Frequency is impressions per person reached. CPM is the cost per 1,000 impressions. Clicks include all ad clicks.</Text>
        <Text selectable style={muted}>Campaign {data.campaignId}{'\n'}Ad {data.adId}</Text>
      </>}
      <Text style={muted}>Checked {dates.format(new Date(data.checkedAt))} · Meta totals may lag. A dash means unavailable.</Text>
      {data.previewUrl && <Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(data.previewUrl!).catch(()=>setLinkFailed(true))}>
        <Text style={{color:theme.accent}}>Open Meta ad preview</Text>
      </Pressable>}
      {linkFailed && <Text style={muted}>Unable to open the preview.</Text>}
    </> : <Text accessibilityLiveRegion="polite" style={muted}>{loading ? 'Checking Meta…' :
      'Live status unavailable. Check the ad account connection or open Meta Ads Manager.'}</Text>}
    <Pressable accessibilityRole="button" disabled={loading} onPress={()=>refresh(n=>n+1)}
      style={{...row,justifyContent:'center',minHeight:46,borderRadius:10,backgroundColor:theme.accent}}>
      <RefreshCw size={16} color={theme.onAccent}/>
      <Text style={{...strong,color:theme.onAccent}}>{loading ? 'Refreshing…' : 'Refresh performance'}</Text>
    </Pressable>
  </View>;
}
