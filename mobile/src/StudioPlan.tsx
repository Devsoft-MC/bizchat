import { createElement, useState } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';
import { promotionOptions, type ReviewPlan } from './api';
import { useTheme } from './theme';
import { campaignCountries } from './campaign-countries';

export const organicPlan: ReviewPlan = {mode:'organic', scheduledAt:null};
export function planProblem(plan: ReviewPlan, reel: boolean) {
  if (plan.scheduledAt !== null && !(Date.parse(plan.scheduledAt)>Date.now())) return 'Choose a future time or publish now.';
  if (plan.mode !== 'organic' && !reel) return 'Paid delivery requires an Instagram MP4.';
  if (plan.mode !== 'organic' && (!plan.location || !plan.page || !plan.budgetMinor)) return 'Choose a Meta location and linked Page.';
}
export const budget = (p:ReviewPlan) => p.currency + ' ' + ((p.budgetMinor ?? 0)/100).toFixed(2);
const localTime = (date:Date) => new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);

export default function StudioPlan({token,accountId,reel,plan,change,disabled}: {
  token:string; accountId:string; reel:boolean; plan:ReviewPlan; change:(plan:ReviewPlan)=>void; disabled:boolean;
}) {
  const {theme}=useTheme();
  const [country,setCountry]=useState(plan.location?.countryCode ?? 'IN');
  const [query,setQuery]=useState(plan.query ?? '');
  const [options,setOptions]=useState<Awaited<ReturnType<typeof promotionOptions>>>();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const locked=disabled||pending;
  const paid=plan.mode!=='organic';
  const scheduled=plan.scheduledAt!==null;
  const input={color:theme.text,backgroundColor:theme.surfaceAlt,borderRadius:8,padding:12,fontSize:16};
  function button(label:string,fn:()=>void,selected=false) {
    return <Pressable accessibilityRole="button" key={label} disabled={locked} accessibilityState={{selected}}
      style={{padding:10,borderWidth:1,borderRadius:8,borderColor:selected?theme.accent:theme.muted}} onPress={fn}>
      <Text style={{color:selected?theme.accent:theme.text}}>{selected?'✓ ':''}{label}</Text></Pressable>;
  }
  function clear() {
    setOptions(undefined); setError('');
    change({mode:plan.mode,scheduledAt:plan.scheduledAt});
  }
  async function search(){
    setPending(true);setError('');
    try {
      const data=await promotionOptions(token,accountId,country,query.trim());
      setOptions(data);
      if (!data.locations.length) setError('No matching city or region. Try another name.');
    } catch(e){setError(e instanceof Error?e.message:'Unable to load Meta locations.');}
    finally {setPending(false);}
  }
  function time(value:string) {
    const date=new Date(value);
    change({...plan,scheduledAt:Number.isFinite(date.getTime())?date.toISOString():''});
  }
  return <View style={{gap:10}}>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
      {button('Organic',()=>change({...organicPlan,scheduledAt:plan.scheduledAt}),!paid)}
      {reel && button('Paid',()=>change({...plan,mode:'paid'}),plan.mode==='paid')}
      {reel && button('Both',()=>change({...plan,mode:'both'}),plan.mode==='both')}
    </View>
    {paid && <>
      <Text style={{color:theme.text}}>{plan.mode==='both'?'Publish the Reel first, then run a separate ad.':'Run an ad only.'} Instagram Reels · Awareness · 24 hours</Text>
      {Platform.OS==='web'?createElement('select',{'aria-label':'Country',value:country,disabled:locked,style:input,
        onChange:(e:any)=>{setCountry(e.target.value); clear();}}, campaignCountries.map(c=>createElement('option',{key:c.value,value:c.value},c.label))):
        <TextInput style={input} editable={!locked} value={country} maxLength={2} onChangeText={v=>{setCountry(v.toUpperCase());clear();}} />}
      <TextInput accessibilityLabel="City or region" style={input} editable={!locked} value={query} placeholder="City or region"
        onChangeText={v=>{setQuery(v);clear();}}/>
      {query.trim().length>=2 && !plan.location && button(pending?'Searching…':'Find location',()=>void search())}
      {!plan.location && options?.locations.map(location=>button([location.name,location.region,location.type,location.key].filter(Boolean).join(' · '),
        ()=>change({...plan,query:query.trim(),location,account:options.account,currency:options.currency,budgetMinor:options.budgetMinor,
          page:options.pages.length===1?options.pages[0].id:undefined})))}
      {plan.location && <>
        <Text style={{color:theme.text,fontWeight:'600'}}>{[plan.location.name,plan.location.region,plan.location.countryName].filter(Boolean).join(', ')} · {budget(plan)} total</Text>
        <Text style={{color:theme.muted}}>Meta minimum for 24 hours · Ad account {plan.account}</Text>
        {options && options.pages.length>1 && options.pages.map(p=>button(p.name,()=>change({...plan,page:p.id}),plan.page===p.id))}
        {button('Change target or refresh budget',clear)}
      </>}
      {!!error && <Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
    </>}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
      {button('On approval',()=>change({...plan,scheduledAt:null}),!scheduled)}
      {button('Schedule',()=>change({...plan,scheduledAt:plan.scheduledAt||new Date(Math.ceil(Date.now()/60000)*60000+3600000).toISOString()}),scheduled)}
    </View>
    {scheduled && <>
      <Text style={{color:theme.muted}}>Start · {Intl.DateTimeFormat().resolvedOptions().timeZone}</Text>
      {Platform.OS==='web'?createElement('input',{type:'datetime-local',style:input,'aria-label':'Start time',disabled:locked,
        value:plan.scheduledAt?localTime(new Date(plan.scheduledAt)):'',onChange:(e:any)=>time(e.target.value)}):
        <TextInput style={input} defaultValue={plan.scheduledAt?localTime(new Date(plan.scheduledAt)):''} onEndEditing={e=>time(e.nativeEvent.text)} />}
      {paid && plan.scheduledAt ? <Text style={{color:theme.muted}}>Ends {new Date(Date.parse(plan.scheduledAt)+86400000).toLocaleString()}</Text>:null}
    </>}
  </View>;
}
