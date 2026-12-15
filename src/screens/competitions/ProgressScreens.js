// Progress and lesson ideas (spec v4).
//   StudentProgressScreen  "My progress" (CP-S-Progress): one true sentence under
//                          the arc (never negative), the journey, the level's
//                          markers. Latin and Ballroom always apart. With trends
//                          switched on (CP-S-Progress-Trends): a rising dance under
//                          the arc and the dances in three groups — never a ranking.
//   CoachProgressScreen    the coach's view (CP-C-Progress): the same, plus what only
//                          the coach sees (to watch, a judge apart, lesson ideas)
//   LessonIdeasScreen      lesson ideas from one competition's marks (CP-C-Ideas):
//                          the finding with its figures, the linked focus points,
//                          the idea; never presented as a trend
// Trends, arrows and dance groups stay off until COMPETITION_TRENDS_ENABLED
// (services/featureFlags) is switched on; the dev preview can force them.
// The sentence under the arc follows spec rule 46 once the data is wired; here
// it is the demo's. Demonstration data, nothing is saved.
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeScreen, CoupleTone, Segmented, GhostButton, Initials } from '../../components/dome';
import { CpHeader, CpSection, CpCard, Divider, DateBadge, Pill, IconLine, TextAction, HeaderInitials } from '../../components/competitions/parts';
import { ArcFigure } from '../../components/competitions/CountdownArc';
import { JourneyChart, Markers, DancesCard } from '../../components/competitions/progress';
import { ChevronRightIcon, ClockIcon, InfoIcon, SparkleIcon, ArrowUpRightIcon, PlusIcon } from '../../components/competitions/icons';
import { DEMO_PROGRESS, DEMO_COACH_PROGRESS, DEMO_IDEAS, DEMO_PARTNER } from '../../components/competitions/demo';
import { useLiveLoad, usePeople, competitionsChanged } from '../../components/competitions/data';
import { fetchProgress, fetchIdeas, answerIdea } from '../../components/competitions/live';
import { supabase } from '../../services/supabase/client';

const STYLE_KEY = { Latin: 'latin', Ballroom: 'standard' };
const initialsOf = (name) => (name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
import { COMPETITION_TRENDS_ENABLED } from '../../services/featureFlags';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

const trendsOn = (route) => COMPETITION_TRENDS_ENABLED || (__DEV__ && !!route?.params?.trends);

export function StudentProgressScreen({ navigation, route }) {
  const trends = trendsOn(route);
  const [picked, setStyle] = useState('Latin');
  // A dancer of one style (her profile) sees that style only, no Latin/Ballroom switch.
  const myStyles = usePeople().styles || ['Latin', 'Ballroom'];
  const only = myStyles.length === 1 ? myStyles[0] : null;
  const style = only || picked;
  const { mode, data, loading } = useLiveLoad(async () => {
    const { data: u } = await supabase.auth.getUser();
    return fetchProgress(u?.user?.id, STYLE_KEY[style], 'student');
  }, [style]);
  const isLive = mode === 'live';
  const d = isLive ? data : DEMO_PROGRESS[style];
  const partnerFirst = isLive ? (data?.partnerName || '').split(' ')[0] : DEMO_PARTNER.first;
  if (isLive && !d) {
    return <DomeScreen><CpHeader title="My progress" sub={loading ? 'Loading…' : 'Nothing to show yet'} onBack={() => navigation?.goBack?.()} /></DomeScreen>;
  }
  const fig = trends ? d.trendFigure : d.figure;
  return (
    <CoupleTone on>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <CpHeader title="My progress" sub={partnerFirst ? `With ${partnerFirst}` : style} onBack={() => navigation?.goBack?.()} />
          {only ? null : (
            <Segmented
              style={p.seg}
              options={[{ key: 'Latin', label: 'Latin' }, { key: 'Ballroom', label: 'Ballroom' }]}
              value={style}
              onChange={setStyle}
            />
          )}
          <ArcFigure value={fig.value} unit={fig.unit} caption={fig.caption} />
          <CpSection top={20} title="Journey" right="stage reached, place in a final" />
          <JourneyChart data={d} />
          <CpSection title="Markers" right={d.level} />
          <Markers m={d.markers} />
          {!trends && d.toSee ? (
            <IconLine small icon={<ClockIcon />} style={p.note}>{`${d.toSee} more competitions to see your progress.`}</IconLine>
          ) : null}
          {trends ? (
            <>
              <CpSection title="Dances" right="last 4 months" />
              <DancesCard d={d.dances} />
            </>
          ) : null}
          <CpSection title="Competitions" right={d.total} />
          <CpCard>
            {d.competitions.map((c, i) => (
              <React.Fragment key={c.id}>
                {i > 0 ? <Divider /> : null}
                <TouchableOpacity style={p.row} onPress={() => navigation?.navigate?.('CompetitionMarks', { id: c.id })} activeOpacity={0.7} accessibilityRole="button">
                  <DateBadge day={c.badge.day} month={c.badge.month} />
                  <View style={p.text}>
                    <Text style={p.name} numberOfLines={2}>{c.name}</Text>
                    <Text style={p.meta} numberOfLines={2}>{c.meta}</Text>
                  </View>
                </TouchableOpacity>
              </React.Fragment>
            ))}
            <Divider />
            <TouchableOpacity style={p.all} onPress={() => navigation?.navigate?.('Competitions')} activeOpacity={0.7} accessibilityRole="button">
              <Text style={p.allTxt}>{`See all ${d.total}`}</Text>
              <ChevronRightIcon />
            </TouchableOpacity>
          </CpCard>
        </ScrollView>
      </DomeScreen>
    </CoupleTone>
  );
}

export function CoachProgressScreen({ navigation, route }) {
  const trends = trendsOn(route);
  const params = route?.params || {};
  const { mode, data } = useLiveLoad(() => fetchProgress(params.studentId, params.style || 'latin', 'coach'), [params.studentId, params.style]);
  const isLive = mode === 'live';
  const d = isLive
    ? (data ? {
      ...data, who: data.who || params.studentName || '', initials: initialsOf(data.who || params.studentName), style: data.styleLabel,
      toWatch: data.coach?.toWatch, judgeApart: data.coach?.judgeApart, ideas: data.coach?.ideas || { count: 0 },
    } : null)
    : DEMO_COACH_PROGRESS;
  if (!d) return <DomeScreen><CpHeader title="Progress" onBack={() => navigation?.goBack?.()} /></DomeScreen>;
  const items = [
    trends && d.toWatch ? { key: 'watch', icon: <InfoIcon size={20} color={Dome.fg1} />, title: 'To watch', sub: d.toWatch } : null,
    d.judgeApart ? { key: 'judge', icon: <InfoIcon size={20} color={Dome.fg1} />, title: '1 judge apart', sub: d.judgeApart } : null,
    d.ideas?.count ? { key: 'ideas', icon: <SparkleIcon size={20} color={Dome.fg1} />, title: `${d.ideas.count} lesson ${d.ideas.count === 1 ? 'idea' : 'ideas'}`, sub: d.ideas.from, go: true } : null,
  ].filter(Boolean);
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <CpHeader title="Progress" sub={`${d.who} · ${d.style}`} onBack={() => navigation?.goBack?.()} right={<HeaderInitials initials={d.initials} />} />
        <ArcFigure value={d.figure.value} unit={d.figure.unit} caption={d.figure.caption} />
        <CpSection top={20} title="Journey" right={`${d.level} · ${d.style}`} />
        <JourneyChart data={d} />
        <CpSection title="Markers" right={d.level} />
        <Markers m={d.markers} />
        {trends ? (
          <>
            <CpSection title="Dances" right="last 4 months" />
            <DancesCard d={d.dances} />
          </>
        ) : null}
        {items.length ? (
          <>
        <CpSection title="Only you see this" right={items.length} />
        <CpCard>
          {items.map((it, i) => (
            <React.Fragment key={it.key}>
              {i > 0 ? <Divider /> : null}
              <TouchableOpacity
                style={p.watch}
                disabled={!it.go}
                onPress={() => navigation?.navigate?.('CoachLessonIdeas')}
                activeOpacity={0.7}
                accessibilityRole={it.go ? 'button' : undefined}
              >
                <View style={p.watchIcon}>{it.icon}</View>
                <View style={p.text}>
                  <Text style={p.name}>{it.title}</Text>
                  <Text style={p.meta}>{it.sub}</Text>
                </View>
                {it.go ? <View style={p.go}><ArrowUpRightIcon /></View> : null}
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </CpCard>
          </>
        ) : null}
      </ScrollView>
    </DomeScreen>
  );
}

export function LessonIdeasScreen({ navigation }) {
  const { mode, data } = useLiveLoad(() => fetchIdeas(), []);
  const isLive = mode === 'live';
  const [demoIdeas, setIdeas] = useState(DEMO_IDEAS);
  const [gone, setGone] = useState({});
  const ideas = (isLive ? data || [] : demoIdeas).filter((it) => !gone[it.id]);
  const [added, setAdded] = useState({});
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <CpHeader title="Lesson ideas" sub="From competition marks" onBack={() => navigation?.goBack?.()} />
        <IconLine small icon={<SparkleIcon />} style={[p.note, { paddingTop: 12 }]}>
          Each idea comes from one competition only. It is not a trend.
        </IconLine>
        <View style={p.stack}>
          {ideas.map((it) => (
            <CpCard key={it.id} style={{ marginHorizontal: 0 }} contentStyle={p.idea}>
              <View style={p.ideaHead}>
                <Initials initials={it.initials} size={40} />
                <View style={p.text}>
                  <Text style={p.name}>{it.who}</Text>
                  <Text style={p.meta}>{it.from}</Text>
                </View>
              </View>
              <Text style={p.finding}>{it.finding}</Text>
              <View style={p.pills}>
                {it.linked.map((f, k) => <Pill key={f} label={k === 0 ? `Linked to: ${f}` : f} />)}
              </View>
              <Text style={p.ideaTxt}>{it.idea}</Text>
              <GhostButton
                full
                height={48}
                label={added[it.id] ? 'Added to the next lesson' : 'Add to the next lesson'}
                icon={added[it.id] ? null : <PlusIcon />}
                disabled={!!added[it.id]}
                onPress={() => {
                  setAdded({ ...added, [it.id]: true });
                  if (isLive) answerIdea(it.id, 'added').then(competitionsChanged).catch(() => setAdded((a) => ({ ...a, [it.id]: false })));
                }}
              />
              <View style={p.ideaActions}>
                <TextAction label="Edit" onPress={() => {}} />
                <TextAction
                  label="Ignore"
                  onPress={() => {
                    if (isLive) { setGone((g) => ({ ...g, [it.id]: true })); answerIdea(it.id, 'ignored').then(competitionsChanged).catch(() => {}); }
                    else setIdeas(demoIdeas.filter((x) => x.id !== it.id));
                  }}
                />
              </View>
            </CpCard>
          ))}
        </View>
      </ScrollView>
    </DomeScreen>
  );
}

const p = StyleSheet.create({
  seg: { marginTop: 18, marginHorizontal: Dome.side },
  note: { paddingTop: 16, paddingHorizontal: Dome.textSide, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, minHeight: 44 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  all: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 20 },
  allTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  watch: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16, paddingLeft: 20, paddingRight: 16, minHeight: 44 },
  watchIcon: { width: 24, alignItems: 'center' },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  stack: { paddingTop: 16, paddingHorizontal: Dome.side, gap: 12 },
  idea: { padding: 20, gap: 14 },
  ideaHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  finding: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.link },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  ideaTxt: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 24, color: Dome.fg1 },
  ideaActions: { flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: -6 },
});
