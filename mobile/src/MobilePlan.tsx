import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { getMeetings, studioAccountLabel, type StudioPostDestination } from './api';
import type { Meeting } from './types';
import { useTheme } from './theme';
import { fonts, Panel, PanelHeader, SoftButton } from './ui';
import { upcomingItems } from './MobileDashboard';

export default function MobilePlan({ token, userId, posts, timezone, onPost, onMeetings, reload }: {
  token: string; userId: string; posts: StudioPostDestination[]; timezone: string;
  onPost: (id: string) => void; onMeetings: () => void; reload: () => void;
}) {
  const { theme } = useTheme();
  const [meetings, setMeetings] = useState<Meeting[]>();
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [filter, setFilter] = useState<'All' | 'Posts' | 'Stories' | 'Meetings'>('All');
  useEffect(() => {
    let active = true;
    const update = () => getMeetings(token).then(rows => {
      if (active) { setMeetings(rows); setFailed(false); }
    }).catch(() => { if (active) setFailed(true); });
    void update();
    const timer = setInterval(() => { setNow(Date.now()); reload(); void update(); }, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [token]);
  const date = new Intl.DateTimeFormat(undefined, { timeZone: timezone, weekday: 'short', month:'short', day:'numeric', year:'numeric' });
  const time = new Intl.DateTimeFormat(undefined, { timeZone: timezone, hour:'numeric', minute:'2-digit' });
  const groups = new Map<string, ReturnType<typeof upcomingItems>>();
  for (const event of upcomingItems(posts, meetings ?? [], userId, now)) {
    const category = !event.post ? 'Meetings' : event.post.review_plan?.storyId ? 'Stories' : 'Posts';
    if (filter !== 'All' && filter !== category) continue;
    const key = date.format(new Date(event.time));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(event);
  }
  return <View style={{gap:14}}>
    <View style={{flexDirection:'row', borderRadius:12, padding:4, backgroundColor:theme.surfaceAlt}}>
      {(['All','Posts','Stories','Meetings'] as const).map(label => <Pressable key={label} accessibilityRole="tab"
        accessibilityState={{selected:filter===label}} onPress={()=>setFilter(label)}
        style={{flex:1, alignItems:'center', justifyContent:'center', minHeight:42, backgroundColor:filter===label?theme.surface:'transparent',borderRadius:9}}>
        <Text style={{fontFamily:fonts.medium,color:filter===label?theme.text:theme.muted}}>{label}</Text>
      </Pressable>)}
    </View>
    {failed && <Text accessibilityRole="alert" style={{color:theme.muted}}>Meetings could not be refreshed.</Text>}
    {meetings && !groups.size && !failed && <Text style={{color:theme.muted}}>{filter === 'All' ? 'Nothing planned yet.' : 'No upcoming ' + filter.toLowerCase() + '.'}</Text>}
    {[...groups].map(([day, events]) => <Panel key={day}>
      <PanelHeader title={date.format(now)===day ? 'Today · '+day : day}/>
      {events.map(({post,id,title,time:starts,detail})=><Pressable key={id} accessibilityRole="button"
        onPress={()=>post ? onPost(id) : onMeetings()}
        style={{borderTopWidth:1,borderColor:theme.border,paddingVertical:14,flexDirection:'row',alignItems:'center',gap:10}}>
        <Text style={{color:theme.text,fontFamily:fonts.semibold,fontSize:13,width:76}}>{time.format(new Date(starts))}</Text>
        <View style={{flex:1,gap:4}}>
          <Text style={{color:theme.text,fontFamily:fonts.semibold}}>{title}</Text>
          {post && !post.review_plan?.storyId && <Text numberOfLines={2} style={{color:theme.muted}}>{post.caption || post.media_name}</Text>}
          {post && !post.review_plan?.storyId && <Text style={{color:theme.muted,fontSize:12}}>{studioAccountLabel(post)}</Text>}
          <Text style={{color:theme.muted,fontSize:12}}>{detail}</Text>
        </View>
        <ChevronRight color={theme.muted} size={16}/>
      </Pressable>)}
    </Panel>)}
    <SoftButton label="Manage meetings" onPress={onMeetings}/>
  </View>;
}
