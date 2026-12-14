// A parent of a minor (CP-P-Parent): the child's competitions, results and
// words, read only. The child adds them herself; the studio sees places and
// rounds only, never her words (12 December decisions).
// Demonstration data (components/competitions/demo). No entry point yet: where
// a parent opens this screen is not designed.
import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { DomeScreen } from '../../components/dome';
import { CpHeader, CpSection, CpCard, Divider, DateBadge, Pill, IconLine, HeaderInitials } from '../../components/competitions/parts';
import CountdownArc from '../../components/competitions/CountdownArc';
import { ChevronRightIcon, InfoIcon } from '../../components/competitions/icons';
import { DEMO_PARENT } from '../../components/competitions/demo';
import { useLiveLoad } from '../../components/competitions/data';
import { fetchCompetitions, fetchFeelings, ordinal } from '../../components/competitions/live';
import { supabase } from '../../services/supabase/client';

// Live: the child's competitions and words (the parent of a minor reads both, rule 24).
async function loadChild(childId) {
  const { data: u } = await supabase.from('users').select('name, dance_style, latin_coach_id, ballroom_coach_id').eq('id', childId).maybeSingle();
  const coachId = u?.latin_coach_id || u?.ballroom_coach_id;
  const { data: c } = coachId ? await supabase.from('users').select('name').eq('id', coachId).maybeSingle() : { data: null };
  const data = await fetchCompetitions(childId);
  const all = Object.values(data.byId);
  const feelings = await fetchFeelings(all.flatMap((x) => x.categories.map((k) => k.id)), childId);
  const first = (n) => (n || '').trim().split(/\s+/)[0] || '';
  const upcoming = data.list.upcoming.map((id) => data.byId[id]);
  const next = upcoming.find((x) => !x.pending);
  return {
    child: first(u?.name), initials: (u?.name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
    style: u?.dance_style ? (String(u.dance_style).toLowerCase().includes('ball') ? 'Ballroom' : 'Latin') : 'Latin',
    coach: first(c?.name) || 'her coach',
    countdown: next ? { days: next.daysLeft, caption: `to the ${next.name}` } : null,
    upcoming: upcoming.map((x) => ({ id: x.id, name: x.name, badge: x.badge, meta: [x.firstDay, x.categories[0]?.name, x.categories[0]?.dancing === 'solo' ? 'solo' : null].filter(Boolean).join(' · '), confirmed: !x.pending })),
    results: data.list.past.map((id) => data.byId[id]).flatMap((x) => x.categories.filter((k) => k.debrief).map((k) => ({
      id: k.id, name: x.name, badge: x.badge,
      meta: `${k.name} · ${k.debrief.withdrew ? 'Withdrew' : k.debrief.round}`,
      place: k.result?.final_place ? `${k.result.final_place_tied ? '=' : ''}${ordinal(Math.floor(k.result.final_place))}` : k.debrief.place ? `${k.debrief.tied ? '=' : ''}${ordinal(k.debrief.place)}${k.debrief.nCouples ? ` of ${k.debrief.nCouples}` : ''}` : '',
      words: feelings[k.id]?.words || null,
    }))),
  };
}
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

function ComingRow({ comp, first, child }) {
  return (
    <View style={p.row} accessible accessibilityLabel={`${comp.name}, ${comp.meta}${comp.confirmed ? `. Confirmed by ${child}` : ''}`}>
      <DateBadge day={comp.badge.day} month={comp.badge.month} solid={first} />
      <View style={p.text}>
        <Text style={p.name} numberOfLines={3} maxFontSizeMultiplier={1.5}>{comp.name}</Text>
        <Text style={p.meta} maxFontSizeMultiplier={1.5}>{comp.meta}</Text>
        {comp.confirmed ? <View style={p.pills}><Pill label={`Confirmed by ${child}`} /></View> : null}
      </View>
      <ChevronRightIcon />
    </View>
  );
}

function ResultRow({ comp }) {
  return (
    <View style={p.row} accessible accessibilityLabel={`${comp.name}, ${comp.meta}, ${comp.place}${comp.words ? `. In her words: ${comp.words}` : ''}`}>
      <DateBadge day={comp.badge.day} month={comp.badge.month} />
      <View style={p.text}>
        <Text style={p.name} numberOfLines={3} maxFontSizeMultiplier={1.5}>{comp.name}</Text>
        <Text style={p.meta} maxFontSizeMultiplier={1.5}>{comp.meta}</Text>
        {comp.words ? <Text style={p.words} maxFontSizeMultiplier={1.5}>{`“${comp.words}”`}</Text> : null}
      </View>
      <Text style={p.place} maxFontSizeMultiplier={1.4}>{comp.place}</Text>
    </View>
  );
}

export default function ParentCompetitionsScreen({ navigation, route }) {
  const childId = route?.params?.childId;
  const { mode, data } = useLiveLoad(() => (childId ? loadChild(childId) : Promise.resolve(null)), [childId]);
  const d = mode === 'live' ? data : DEMO_PARENT;
  if (!d) return <DomeScreen><CpHeader title="Competitions" sub="Your child" onBack={() => navigation?.goBack?.()} /></DomeScreen>;
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={p.scroll} showsVerticalScrollIndicator={false}>
        <CpHeader
          title={`${d.child}’s competitions`}
          sub={`Your child · ${d.style}`}
          onBack={() => navigation?.goBack?.()}
          right={<HeaderInitials initials={d.initials} />}
        />
        {d.countdown ? <CountdownArc days={d.countdown.days} caption={d.countdown.caption} /> : null}

        {d.upcoming.length ? <CpSection title="Coming up" right={d.upcoming.length} /> : null}
        {d.upcoming.length ? <CpCard>
          {d.upcoming.map((comp, i) => (
            <React.Fragment key={comp.id}>
              {i > 0 ? <Divider /> : null}
              <ComingRow comp={comp} first={i === 0} child={d.child} />
            </React.Fragment>
          ))}
        </CpCard> : null}

        {d.results.length ? <CpSection title="Results" right="with her own words" /> : null}
        {d.results.length ? <CpCard>
          {d.results.map((comp, i) => (
            <React.Fragment key={comp.id}>
              {i > 0 ? <Divider /> : null}
              <ResultRow comp={comp} />
            </React.Fragment>
          ))}
        </CpCard> : null}

        <IconLine icon={<InfoIcon />} style={p.note}>
          {`${d.child} adds her competitions and results herself. She knows that you and ${d.coach} read her words. Her studio sees places and rounds only.`}
        </IconLine>
      </ScrollView>
    </DomeScreen>
  );
}

const p = StyleSheet.create({
  scroll: { paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, minHeight: 44 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  words: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 20, color: Dome.fg1, marginTop: 8 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  place: { fontFamily: Fonts.regular, fontSize: 18, color: Dome.fg1, flexShrink: 0 },
  note: { marginTop: 18, marginHorizontal: Dome.textSide },
});
