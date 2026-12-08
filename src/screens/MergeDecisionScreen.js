// "Same idea?" — a dancer decides a duplicate their coach didn't get to
// (artboard DA-Duplicate). Opened from the "Focus point to review"
// notification (merge_request_student, data.merge_request_id). Merge keeps the
// first focus point and its practice; Keep both sends the new one back to the
// coach. Both go through the resolve_merge_as_student RPC, then land on
// All focus points.
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { supabase } from '../services/supabase/client';
import { getMyCoach, getMyCoachForCategory } from '../storage/storage';
import { LATIN_DANCES } from '../utils/danceCategory';
import { DomeBackground, DomeCard, GlassIconButton, GoldButton, GhostButton, useDomeTop } from '../components/dome';
import { ChevronLeft } from '../components/dome/icons';
import { Dome } from '../theme/dome';
import { Fonts } from '../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayLabel = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
const KIND = { group: 'Group', couple: 'Couple', private: 'Private' };

function practiceLine(p) {
  if (!p || p.count === 0) return 'Never practised';
  return `Practised ${p.count}× · ${p.minutes} min`;
}

// One focus point: lesson kind · date, title, the correction, its practice.
function FocusCard({ fp, tone, isNew }) {
  const meta = [isNew ? 'New' : null, fp.kind, fp.date].filter(Boolean).join(' · ');
  return (
    <DomeCard tone={tone} radius={26} style={st.card} contentStyle={st.cardIn}>
      <Text style={st.meta} numberOfLines={1}>{meta}</Text>
      <Text style={st.title}>{fp.name}</Text>
      {fp.line ? <Text style={st.line}>{fp.line}</Text> : null}
      <Text style={st.practice}>{practiceLine(fp.practice)}</Text>
    </DomeCard>
  );
}

export default function MergeDecisionScreen({ route, navigation }) {
  const mergeId = route?.params?.mergeRequestId;
  const top = useDomeTop();
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(null); // 'merge' | 'keep_both'

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data: mr } = await supabase
          .from('merge_requests')
          .select('id, focus_a, focus_b, status')
          .eq('id', mergeId)
          .maybeSingle();
        if (!mr) { if (alive) setState({ loading: false, gone: true }); return; }
        const ids = [mr.focus_a, mr.focus_b].filter(Boolean);
        const [{ data: fps }, { data: logs }] = await Promise.all([
          supabase.from('focus_points')
            .select('id, name, subtitle, context, dance, created_at, class_input_id, source_class_input_id')
            .in('id', ids),
          supabase.from('practice_logs')
            .select('focus_point_id, duration_minutes, completed_at')
            .in('focus_point_id', ids)
            .not('completed_at', 'is', null),
        ]);
        const classIds = [...new Set((fps || []).map((f) => f.source_class_input_id || f.class_input_id).filter(Boolean))];
        const { data: classes } = classIds.length
          ? await supabase.from('class_inputs').select('id, created_at, lesson_type').in('id', classIds)
          : { data: [] };
        const classMap = Object.fromEntries((classes || []).map((c) => [c.id, c]));
        const practice = {};
        for (const l of logs || []) {
          const p = practice[l.focus_point_id] || { count: 0, minutes: 0 };
          p.count += 1;
          p.minutes += l.duration_minutes || 0;
          practice[l.focus_point_id] = p;
        }
        const shape = (f) => {
          if (!f) return null;
          const c = classMap[f.source_class_input_id || f.class_input_id];
          return {
            ...f,
            line: f.subtitle || f.context || null,
            kind: KIND[c?.lesson_type] || (c ? 'Private' : null),
            date: dayLabel(c?.created_at || f.created_at),
            practice: practice[f.id],
          };
        };
        const a = shape((fps || []).find((f) => f.id === mr.focus_a));
        const b = shape((fps || []).find((f) => f.id === mr.focus_b));
        // The coach the "Keep both" one goes back to: the coach of that style.
        // focus_points.dance is a list (["Rumba","Cha cha"]) on most rows, text on old ones.
        const raw = (b || a)?.dance;
        const dance = (Array.isArray(raw) ? raw.join(' ') : String(raw || '')).toLowerCase();
        const cat = dance ? (LATIN_DANCES.some((d) => dance.includes(d.toLowerCase())) ? 'latin' : 'ballroom') : null;
        const coach = await (cat ? getMyCoachForCategory(cat) : getMyCoach()).catch(() => null);
        if (!alive) return;
        setState({
          loading: false,
          decided: mr.status !== 'pending_student',
          a, b,
          newerId: a && b ? (new Date(a.created_at) <= new Date(b.created_at) ? b.id : a.id) : null,
          coachFirst: (coach?.name || '').trim().split(/\s+/)[0] || 'your coach',
        });
      } catch {
        if (alive) setState({ loading: false, gone: true });
      }
    })();
    return () => { alive = false; };
  }, [mergeId]);

  async function decide(action) {
    if (busy) return;
    setBusy(action);
    const { error } = await supabase.rpc('resolve_merge_as_student', { p_merge_id: mergeId, p_action: action });
    setBusy(null);
    if (error) {
      Alert.alert('Could not save', 'Please check your connection and try again.');
      return;
    }
    navigation.replace('AllFocusPoints');
  }

  const { loading, gone, decided, a, b, newerId, coachFirst } = state;

  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <View style={{ flex: 1, paddingTop: top, paddingBottom: 44 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 22 }} showsVerticalScrollIndicator={false}>
          <View style={st.topRow}>
            <GlassIconButton label="Back to notifications" iconNode={<ChevronLeft />} onPress={() => navigation.goBack()} />
          </View>
          <View style={st.head}>
            <Text style={st.h1}>Same idea?</Text>
            <Text style={st.sub}>
              {decided ? 'You or your coach already decided this one.' : gone ? 'This review is no longer available.' : 'Two of your focus points look alike.'}
            </Text>
          </View>

          {loading ? (
            <ActivityIndicator color={Dome.gold} style={{ marginTop: 40 }} />
          ) : !gone && !decided ? (
            <>
              <View style={{ height: 22 }} />
              {a ? <FocusCard fp={a} tone="cool" isNew={a.id === newerId} /> : null}
              <Text style={st.approx} accessibilityElementsHidden>≈</Text>
              {b ? <FocusCard fp={b} tone="warm" isNew={b.id === newerId} /> : null}
              <Text style={st.explain}>
                Merge keeps the first one and your practice history. Keep both sends the new one to {coachFirst} to check.
              </Text>
            </>
          ) : null}
        </ScrollView>

        {!loading && !gone && !decided ? (
          <View style={st.actions}>
            <GoldButton
              label={busy === 'merge' ? 'Merging…' : 'Merge'}
              onPress={() => decide('merge')}
              disabled={!!busy}
              height={58}
              full
              textStyle={st.goldT}
            />
            <View style={{ height: 4 }} />
            <GhostButton
              label={busy === 'keep_both' ? 'Sending…' : 'Keep both'}
              onPress={() => decide('keep_both')}
              disabled={!!busy}
              height={56}
              full
              style={st.ghost}
              textStyle={st.ghostT}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  topRow: { height: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  head: { paddingTop: 26, paddingHorizontal: 22 },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.4, color: Dome.fg1 },
  sub: { marginTop: 10, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2 },
  // Cards (margin 0 16, radius 26, padding 16 20 16 22 +1 for the rim)
  card: { marginHorizontal: 16 },
  cardIn: { paddingTop: 17, paddingRight: 21, paddingBottom: 17, paddingLeft: 23 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  title: { marginTop: 3, fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  line: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 20, color: Dome.fg2 },
  practice: { marginTop: 10, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.link },
  approx: { alignSelf: 'center', height: 34, lineHeight: 34, fontFamily: Fonts.regular, fontSize: 20, color: Dome.fg2 },
  explain: { marginTop: 14, marginHorizontal: 22, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },
  // Merge (58, gold) · Keep both (56, outline 0.42)
  actions: { paddingHorizontal: 16 },
  goldT: { fontSize: 18 },
  ghost: { borderColor: 'rgba(255,255,255,0.42)', justifyContent: 'center', paddingLeft: 0, paddingRight: 0 },
  ghostT: { fontSize: 16 },
});
