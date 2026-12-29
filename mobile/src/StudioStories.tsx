import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';
import { decideStories, getStudioSocialAccounts, saveStories, studioPlatformLabels,
  type StudioPostDestination, type StudioSocialAccount, type StoryAction } from './api';
import { useTheme } from './theme';
import { fonts } from './ui';

function Button({label,press,selected=false,disabled=false}:{
  label:string; press:()=>void; selected?:boolean; disabled?:boolean;
}) {
  const {theme}=useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled}
    onPress={press} style={{borderRadius:12,borderWidth:1,borderColor:selected?theme.accent:theme.border,
      backgroundColor:selected?theme.accent:theme.surface,opacity:disabled?.5:1,paddingHorizontal:12,
      minHeight:44,alignItems:'center',justifyContent:'center'}}>
    <Text style={{fontFamily:fonts.semibold,color:selected?theme.onAccent:theme.text}}>{label}</Text>
  </Pressable>;
}

const row = {flexDirection:'row',flexWrap:'wrap',gap:8} as const;
function localTime(iso?:string|null) {
  if(!iso) return '';
  const date=new Date(iso);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

function useTiming(initial:string[]) {
  const {theme}=useTheme();
  const [mode,setMode]=useState(new Set(initial).size>1?'Individual':initial[0]?'Together':'On approval');
  const [times,setTimes]=useState(initial);
  const individual=mode==='Individual';
  function values(count:number) {
    let previous=Date.now();
    return Array.from({length:count},(_,i)=>{
      if(mode==='On approval') return null;
      const time=new Date(times[individual?i:0]||'').getTime();
      if(!Number.isFinite(time)||time<=Date.now()) throw Error('Choose a future time for each Story.');
      if(time<previous) throw Error('Schedule Stories in the order shown.');
      previous=time;
      return new Date(time).toISOString();
    });
  }
  function controls(count:number) {
    return <View style={{gap:10}}>
      <Text style={{fontFamily:fonts.semibold,fontSize:17,color:theme.text}}>When to publish</Text>
      <View style={row}>{['On approval','Together',...(count>1?['Individual']:[])].map(option=>
        <Button key={option} label={option} selected={mode===option} press={()=>setMode(option)}/>)}</View>
      <Text style={{color:theme.muted}}>{mode==='On approval'?'Publish in order as soon as approved.':
        (individual?'One time per Story':'One time for all')+' · '+Intl.DateTimeFormat().resolvedOptions().timeZone}</Text>
      {mode!=='On approval' && Array.from({length:individual?count:1},(_,i)=>
        <View key={i} style={{gap:4}}>
          {individual && <Text style={{color:theme.text}}>Story {i+1}</Text>}
          {createElement('input',{type:'datetime-local','aria-label':'Story time '+(i+1),value:times[i]||'',
            onChange:e=>{const next=[...times];next[i]=e.currentTarget.value;setTimes(next);},
            style:{border:'1px solid '+theme.border,borderRadius:10,background:theme.surface,color:theme.text,
              minHeight:44,minWidth:0,padding:'0 10px',fontSize:16}})}
        </View>)}
    </View>;
  }
  function removeSlot(index:number, remaining:number) {
    if (individual) {
      setTimes(current=>{
        const next=[...current];
        next.splice(index,1);
        return next;
      });
      if (remaining<2) setMode(remaining?'Together':'On approval');
    } else if (remaining) {
      setTimes(current=>current.slice(0,1));
    } else {
      setTimes([]);
      setMode('On approval');
    }
  }
  return {values,controls,mode,removeSlot};
}

function Thumbnail({file}:{file:File}) {
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const link=URL.createObjectURL(file);
    setUrl(link);
    return ()=>URL.revokeObjectURL(link);
  },[file]);
  if(!url) return null;
  const style={width:76,height:135,objectFit:'contain',background:'#141414',borderRadius:10} as const;
  return file.type.startsWith('video/')?createElement('video',{src:url,controls:true,playsInline:true,style}):
    createElement('img',{src:url,alt:file.name,style});
}

export function StoryComposer({token,userId,admin,onDone}:{
  token:string;userId:string;admin:boolean;onDone:(draft:boolean)=>void;
}) {
  const {theme}=useTheme();
  const input=useRef<HTMLInputElement>(null);
  const [accounts,setAccounts]=useState<StudioSocialAccount[]>();
  const [selected,setSelected]=useState<string[]>([]);
  const [files,setFiles]=useState<File[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const timing=useTiming([]);
  const [attempt,retry]=useState(0);
  const [loadFailed,setLoadFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    setLoadFailed(false);
    getStudioSocialAccounts(token).then(data=>{
      if(active) setAccounts(data.accounts.filter(a=>['instagram','facebook'].includes(a.platform)
        && (admin || a.grants.some(g=>g.userId===userId && g.role==='editor'))));
    }).catch(()=>{if(active)setLoadFailed(true);});
    return ()=>{active=false;};
  },[token,userId,admin,attempt]);
  function move(i:number,offset:number) {
    const next=[...files];
    const [file]=next.splice(i,1);
    if(offset) next.splice(i+offset,0,file);
    else timing.removeSlot(i,next.length);
    setFiles(next);
  }
  async function save(draft:boolean) {
    setBusy(true);setError('');
    try {
      await saveStories(token,files,selected,timing.values(files.length),draft);
      onDone(draft);
    } catch(e) {setError((e as Error).message);setBusy(false);}
  }
  const disconnected=accounts?.some(a=>selected.includes(a.id) && a.connection_status!=='connected');
  const disabled=busy || !files.length || !selected.length;
  return <View style={{gap:16,backgroundColor:theme.surface,borderRadius:16,padding:16}}>
    <Text style={{color:theme.text,fontFamily:fonts.semibold,fontSize:17}}>Share to</Text>
    {loadFailed && <Button label="Retry loading accounts" press={()=>retry(attempt+1)}/>}
    {!loadFailed && !accounts?.length && <Text style={{color:theme.muted}}>{accounts?'Connect an Instagram Business account or Facebook Page and check your posting permissions.':'Loading accounts…'}</Text>}
    {accounts?.map(a=><Button key={a.id} label={studioPlatformLabels[a.platform]+' · '+a.display_name+
      (a.connection_status==='connected'?'':' · Disconnected')} selected={selected.includes(a.id)} disabled={busy}
      press={()=>setSelected(selected.includes(a.id)?selected.filter(id=>id!==a.id):[...selected,a.id])}/>)}
    <Text style={{color:theme.muted}}>Instagram Business and Facebook Pages · Organic Stories only</Text>
    {disconnected && <Text accessibilityRole="alert" style={{color:theme.text}}>Reconnect the selected account before submitting. You can still save a draft.</Text>}
    <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
      <Text style={{color:theme.text,fontFamily:fonts.semibold,fontSize:17}}>Story sequence</Text>
      <Text style={{color:theme.muted}}>{files.length} / 10</Text>
    </View>
    {createElement('input',{type:'file',ref:input,multiple:true,accept:'image/jpeg,image/png,video/mp4',style:{display:'none'},
      onChange:e=>{
        const next=files.concat(Array.from(e.currentTarget.files||[]));
        e.currentTarget.value='';
        if(next.length>10 || next.reduce((sum,f)=>sum+f.size,0)>25*1024*1024) return setError('Choose up to 10 files and 25 MB total.');
        setError('');setFiles(next);
      }})}
    <Button label="Add photos or videos" press={()=>input.current?.click()} disabled={busy || files.length>=10}/>
    <Text style={{color:theme.muted}}>Up to 10 items · 25 MB total · Vertical 9:16 recommended. JPEG, PNG or H.264 MP4 (3–60 seconds).</Text>
    {files.map((file,i)=><View key={i} style={{flexDirection:'row',gap:12,alignItems:'center'}}>
      <Thumbnail file={file}/>
      <View style={{flex:1,gap:8}}>
        <Text numberOfLines={1} style={{color:theme.text}}>{i+1}. {file.name}</Text>
        <View style={row}>
          {i>0 && <Button label="Up" disabled={busy} press={()=>move(i,-1)}/>}
          {i<files.length-1 && <Button label="Down" disabled={busy} press={()=>move(i,1)}/>}
          <Button label="Remove" disabled={busy} press={()=>move(i,0)}/>
        </View>
      </View>
    </View>)}
    {files.length>0 && timing.controls(files.length)}
    {files.length>1 && timing.mode==='Individual' && <Text style={{color:theme.muted}}>Moving media keeps the time slots in order.</Text>}
    <Text style={{color:theme.muted}}>Each account gets one review for the whole set.</Text>
    {!!error && <Text accessibilityRole="alert" style={{color:theme.accent}}>{error}</Text>}
    <Button label={busy?'Saving…':'Submit for review'} disabled={disabled || disconnected} selected press={()=>save(false)}/>
    <Button label="Save draft" disabled={disabled} press={()=>save(true)}/>
  </View>;
}

export function StoryReview({items,token,canEdit,canReview,onUpdated,preview}:{
  items:StudioPostDestination[];token:string;canEdit:boolean;canReview:boolean;onUpdated:()=>void;
  preview:(item:StudioPostDestination)=>ReactNode;
}) {
  const {theme}=useTheme();
  const first=items[0];
  const timing=useTiming(items.map(i=>localTime(i.review_plan?.scheduledAt)));
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const editable=canEdit && ['draft','changes_requested'].includes(first.status);
  const reviewing=canReview && first.status==='in_review';
  const cancel=canReview && items.every(i=>i.status==='approved' && i.publish_state!=='processing' && !i.publish_sent);
  async function decide(action:StoryAction) {
    setBusy(true);setError('');
    try {
      const times=action==='changes'||action==='cancel'?items.map(i=>i.review_plan?.scheduledAt??null):timing.values(items.length);
      await decideStories(token,items,action,times,note);
      onUpdated();
    } catch(e) {setError((e as Error).message);setBusy(false);}
  }
  return <View style={{gap:14,padding:14,borderRadius:14,backgroundColor:theme.surface}}>
    <Text style={{color:theme.text,fontFamily:fonts.semibold}}>{studioPlatformLabels[first.platform]} · {first.display_name}</Text>
    {!!first.review_note && <Text style={{color:theme.text}}>{first.review_note}</Text>}
    {items.map(item=>{
      const at=item.published_at || item.scheduled_at || item.review_plan?.scheduledAt;
      return <View key={item.id} style={{gap:6}}>
        <Text style={{color:theme.text}}>{item.caption} · {item.publish_state || item.status.replaceAll('_',' ')}</Text>
        <Text style={{color:theme.muted}}>{at?new Date(at).toLocaleString():'On approval'}</Text>
        {!!item.publish_error && <Text style={{color:theme.accent}}>{item.publish_error}</Text>}
        {Platform.OS==='web' && preview(item)}
      </View>;
    })}
    {Platform.OS==='web' && <>
      {(editable||reviewing) && timing.controls(items.length)}
      {!!error && <Text accessibilityRole="alert" style={{color:theme.accent}}>{error}</Text>}
      {editable && <Button label="Submit for review" selected disabled={busy} press={()=>decide('submit')}/>}
      {reviewing && <>
        <Button label={timing.mode==='On approval'?'Approve and publish':'Approve and schedule'} selected disabled={busy} press={()=>decide('approve')}/>
        <TextInput accessibilityLabel="Review note" placeholder="What needs to change?" value={note} onChangeText={setNote}
          style={{color:theme.text,borderColor:theme.border,borderWidth:1,borderRadius:10,padding:12}}/>
        <Button label="Request changes" disabled={busy||!note.trim()} press={()=>decide('changes')}/>
      </>}
      {cancel && <Button label="Return to review" disabled={busy} press={()=>decide('cancel')}/>}
    </>}
  </View>;
}
