import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { CalendarDays, CircleDashed, Film, FolderOpen, House, Image, Menu, MessageSquare, Plus, Video, X, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from './ui';
import { useTheme } from './theme';

export const workspaceTabs = { Home: 'home', Plan: 'plan', 'My Content': 'content', More: 'more' } as const;
type Tab = keyof typeof workspaceTabs | 'Create' | 'Team';
export type StudioTarget = Exclude<Tab, 'Create'> | 'Video' | 'Post' | 'Story' | 'Meeting';

export default function StudioBar({ active, onChoose, unread, canCreate }: {
  active: Tab; onChoose: (target: StudioTarget) => void; unread: number; canCreate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { theme } = useTheme();
  const bottom = Math.max(6, useSafeAreaInsets().bottom);
  function tab(name: Tab, Icon: LucideIcon) {
    const selected = name === active;
    const color = selected ? theme.accent : theme.muted;
    return <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected }} aria-current={selected ? "page" : undefined}
      onPress={() => name === 'Create' ? setOpen(true) : onChoose(name)}
      style={{ flex: 1, minWidth: name === 'My Content' ? 76 : 44, alignItems: 'center', justifyContent: 'center', minHeight: 59, gap: 3 }}>
      <View style={name === 'Create' ? { padding: 6, backgroundColor: theme.accent, borderRadius: 20 } : { padding: 3 }}>
        <Icon size={21} color={name === 'Create' ? theme.onAccent : color} />
        {name === 'Team' && unread > 0 && <View style={{ position:'absolute', top:0, right:0, width:9, height:9, borderRadius:5, backgroundColor:theme.accent }}/>}
      </View>
      <Text style={{ fontFamily: selected ? fonts.semibold : fonts.medium, fontSize: 11, textAlign: 'center', color }}>{name}</Text>
    </Pressable>;
  }
  function option(name: 'Post' | 'Video' | 'Meeting' | 'Story', Icon: LucideIcon) {
    return <Pressable accessibilityRole="button" accessibilityLabel={name}
      onPress={() => { setOpen(false); onChoose(name); }}
      style={({pressed})=>({ flexDirection:'row', alignItems:'center', gap:16, minHeight:58, opacity: pressed ? 0.55 : 1 })}>
      <Icon color={theme.text} size={23} />
      <Text style={{ color:theme.text, fontFamily:fonts.medium, fontSize:17, flex:1 }}>{name}</Text>
    </Pressable>;
  }
  return <View style={{ backgroundColor:theme.surface, borderColor:theme.border, borderTopWidth:1, flexDirection:'row', paddingBottom:bottom }}>
    {tab('Home', House)}{tab('Plan', CalendarDays)}{tab('Create', Plus)}{tab('My Content', FolderOpen)}{tab('Team', MessageSquare)}{tab('More', Menu)}
    <Modal transparent visible={open} animationType="slide" onRequestClose={()=>setOpen(false)}>
      <View style={{flex:1, backgroundColor:'#10182866'}}>
        <Pressable accessibilityLabel="Dismiss" style={{flex:1}} onPress={()=>setOpen(false)}/>
        <View style={{backgroundColor:theme.surface, paddingHorizontal:24, paddingBottom:bottom+12, borderTopLeftRadius:24, borderTopRightRadius:24}}>
          <View style={{height:60, justifyContent:'center', alignItems:'center', borderColor:theme.border,borderBottomWidth:1}}>
            <Text style={{color:theme.text,fontFamily:fonts.heading,fontSize:19}}>Create</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={()=>setOpen(false)} style={{position:'absolute',right:0,padding:12}}><X size={20} color={theme.muted}/></Pressable>
          </View>
          {canCreate && <>{option('Video',Film)}{option('Post',Image)}{option('Story',CircleDashed)}</>}
          {option('Meeting',Video)}
        </View>
      </View>
    </Modal>
  </View>;
}
