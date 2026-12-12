// Coach screens for competitions.
//   CoachStudentCompetitionsScreen  one student's competitions (CP-C-Student-Comps):
//                                   the next one under the arc, coming up, the
//                                   preparation length (CP-C-Prep, a sheet), results
//   CoachCompetitionsScreen         all students' competitions by month, then the
//                                   latest results (CP-C-List); none yet (CP-C-List-Empty)
// Lot 3: demonstration data, nothing is saved.
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeScreen, GoldButton, GlassIconButton, Initials } from '../../../components/dome';
import {
  CpHeader, CpSection, CpCard, Divider, DateBadge, Pill, TextAction, CpSheet, Lead, BottomBar, HeaderInitials } from '../../../components/competitions/parts';
import { ArcFigure } from '../../../components/competitions/CountdownArc';
import { PlusIcon, MinusIcon, ChevronRightIcon, ArrowUpRightIcon, TrophyIcon } from '../../../components/competitions/icons';
import { DEMO_COACH_STUDENT, DEMO_COACH_LIST, DEMO_COACH_RESULTS } from '../../../components/competitions/demo';
import { useCompetitionsMode, useMyCompetitions, useLiveLoad, useCoachCompetitions, competitionsChanged } from '../../../components/competitions/data';
import { fetchPrepDays, setPrepDays, fetchCoachPlans } from '../../../components/competitions/live';
import { Dome, DomeType } from '../../../theme/dome';
import { Fonts } from '../../../theme';

function Row({ item, solid, onPress, trailing }) {
  return (
    <TouchableOpacity style={s.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${item.name}. ${item.meta}. ${item.pill || ''}`}>
      <DateBadge day={item.badge.day} month={item.badge.month} solid={solid} />
      <View style={s.text}>
        <Text style={s.name} numberOfLines={2}>{item.name}</Text>
        <Text style={s.meta} numberOfLines={2}>{item.meta}</Text>
        {item.pill ? <View style={s.pills}><Pill kind={item.action ? 'action' : 'info'} label={item.pill} /></View> : null}
      </View>
      {trailing || <ChevronRightIcon />}
    </TouchableOpacity>
  );
}

const GoChip = () => <View style={s.go}><ArrowUpRightIcon /></View>;

// "UK Open: the plan starts Tue 12 Jan." — the competition's first day less the days.
function planStart(days, firstIso) {
  const base = firstIso ? new Date(`${firstIso}T12:00:00`) : new Date(2027, 0, 19);
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - days);
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]}`;
}

const initialsOf = (name) => (name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

// Live: the student's competitions, prep days and waiting plan, in the demo's shape.
function useCoachStudent(studentId, studentName) {
  const mode = useCompetitionsMode();
  const { data } = useMyCompetitions(mode === 'live' ? studentId : undefined);
  const { data: extra } = useLiveLoad(async () => {
    const [prep, plans] = await Promise.all([fetchPrepDays(studentId), fetchCoachPlans('waiting')]);
    return { prep, plan: plans.find((x) => x.studentId === studentId) || null };
  }, [studentId]);
  if (mode !== 'live') return { mode, st: DEMO_COACH_STUDENT };
  const upcomingComps = data.list.upcoming.map((id) => data.byId[id]);
  const pastComps = data.list.past.map((id) => data.byId[id]);
  const plan = extra?.plan;
  const next = upcomingComps[0];
  const st = {
    name: studentName || '', first: (studentName || '').split(' ')[0] || 'your student', initials: initialsOf(studentName),
    sub: `${upcomingComps.length} coming up`, pronoun: 'The', prepDays: extra?.prep || 7,
    next: next ? { name: next.name, daysLeft: next.daysLeft, firstIso: next.firstIso } : null,
    upcoming: upcomingComps.map((c, i) => ({
      id: c.id, name: c.name, badge: c.badge, first: i === 0,
      meta: [c.town, c.days > 1 ? `${c.days} days` : null, `${c.categoryCount} ${c.categoryCount === 1 ? 'category' : 'categories'}`].filter(Boolean).join(' · '),
      pill: c.pending ? 'Waiting for confirmation' : plan && plan.competitionId === c.id ? 'Plan waiting for you' : null,
      action: !!(plan && plan.competitionId === c.id), planId: plan && plan.competitionId === c.id ? plan.id : null,
    })),
    results: pastComps.map((c) => ({
      id: c.id, name: c.name, badge: c.badge,
      meta: [c.best, c.bestRound].filter(Boolean).join(' · ') || 'No result yet',
    })),
  };
  return { mode, st };
}

export function CoachStudentCompetitionsScreen({ navigation, route }) {
  const studentId = route?.params?.studentId;
  const { mode, st } = useCoachStudent(studentId, route?.params?.studentName);
  const isLive = mode === 'live';
  const [days, setDays] = useState(null);
  const shownDays = days ?? st.prepDays;
  const [draft, setDraft] = useState(route?.params?.prep ? st.prepDays : null);
  const savePrep = async () => {
    const v = draft;
    setDraft(null);
    setDays(v);
    if (isLive) { try { await setPrepDays(studentId, v); competitionsChanged(); } catch (e) { setDays(null); } }
  };
  const forStudent = isLive ? { id: studentId, name: st.name, first: st.first, initials: st.initials, sub: st.sub } : true;
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <CpHeader
          title="Competitions"
          sub={`${st.name} · ${st.sub}`}
          onBack={() => navigation?.goBack?.()}
          right={<HeaderInitials initials={st.initials} />}
        />
        {st.next ? <ArcFigure value={st.next.daysLeft} unit="days" caption={`to the ${st.next.name}`} /> : null}
        <CpSection top={20} title="Coming up" right={st.upcoming.length || null} />
        <CpCard>
          {st.upcoming.map((c, i) => (
            <React.Fragment key={c.id}>
              {i > 0 ? <Divider /> : null}
              <Row item={c} solid={c.first} onPress={() => (c.action ? navigation?.navigate?.('CoachCompetitionPlan', c.planId ? { planId: c.planId } : undefined) : null)} />
            </React.Fragment>
          ))}
          {st.upcoming.length ? <Divider /> : null}
          <TouchableOpacity style={s.add} onPress={() => navigation?.navigate?.('CoachCompetitionAdd', { forStudent })} activeOpacity={0.7} accessibilityRole="button">
            <PlusIcon />
            <Text style={s.addTxt} numberOfLines={2}>{`Add a competition for ${st.first}`}</Text>
          </TouchableOpacity>
        </CpCard>
        <CpCard style={{ marginTop: 14 }} contentStyle={s.prep} onPress={() => setDraft(shownDays)} accessibilityLabel={`Preparation. ${st.pronoun} plan starts ${shownDays} days before each competition. Change`}>
          <View style={s.text}>
            <Text style={s.prepTitle}>Preparation</Text>
            <Text style={s.meta}>{`${st.pronoun} plan starts ${shownDays} days before each competition`}</Text>
          </View>
          <View style={s.change}>
            <Text style={s.changeTxt}>Change</Text>
            <ChevronRightIcon color={Dome.link} />
          </View>
        </CpCard>
        {st.results.length ? <CpSection title="Results" right={`${st.results.length} ${st.results.length === 1 ? 'competition' : 'competitions'}`} /> : null}
        {st.results.length ? (
          <CpCard>
            {st.results.map((c, i) => (
              <React.Fragment key={c.id}>
                {i > 0 ? <Divider /> : null}
                <Row item={c} onPress={() => navigation?.navigate?.('CoachCompetitionDebrief', isLive ? { id: c.id, studentId, coach: true } : undefined)} trailing={<GoChip />} />
              </React.Fragment>
            ))}
          </CpCard>
        ) : null}
      </ScrollView>

      <CpSheet visible={draft != null} onClose={() => setDraft(null)}>
        {draft != null ? (
          <View style={s.sheet}>
            <Lead top={4} title={`Preparation for ${st.first}`} body={`${isLive ? 'The' : 'Her'} competition plan starts this many days before each competition. 7 days by default.`} />
            <View style={s.stepper}>
              <GlassIconButton iconNode={<MinusIcon />} size={48} label="One day less" onPress={() => setDraft(Math.max(1, draft - 1))} disabled={draft <= 1} />
              <View style={s.stepVal} accessible accessibilityLabel={`${draft} days`}>
                <Text style={s.stepNum} allowFontScaling={false}>{draft}</Text>
                <Text style={s.stepUnit}>{draft === 1 ? 'day' : 'days'}</Text>
              </View>
              <GlassIconButton iconNode={<PlusIcon size={20} />} size={48} label="One day more" onPress={() => setDraft(Math.min(21, draft + 1))} disabled={draft >= 21} />
            </View>
            {st.next ? <Text style={s.stepNote}>{`${st.next.name}: the plan starts ${planStart(draft, st.next.firstIso)}.`}</Text> : null}
            <View style={s.sheetBtns}>
              <GoldButton full height={52} label="Save" onPress={savePrep} />
              <TextAction label="Cancel" onPress={() => setDraft(null)} />
            </View>
          </View>
        ) : null}
      </CpSheet>
    </DomeScreen>
  );
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function CoachCompetitionsScreen({ navigation, route }) {
  const mode = useCompetitionsMode();
  const isLive = mode === 'live';
  const liveComps = useCoachCompetitions();
  // Live: upcoming by month, then the latest results; demo: the mockup's lists.
  let groups = DEMO_COACH_LIST;
  let results = DEMO_COACH_RESULTS;
  if (isLive) {
    const upcoming = liveComps.filter((c) => !c.past).sort((a, b) => (a.start < b.start ? -1 : 1));
    const byMonth = {};
    upcoming.forEach((c, i) => {
      const dt = new Date(`${c.start}T12:00:00`);
      const key = `${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
      (byMonth[key] = byMonth[key] || []).push({ ...c, solid: i === 0 });
    });
    groups = Object.entries(byMonth).map(([month, rows]) => ({ month, rows }));
    results = liveComps.filter((c) => c.past).sort((a, b) => (a.start > b.start ? -1 : 1)).slice(0, 10);
  }
  const empty = !!route?.params?.empty || (isLive && groups.length === 0 && results.length === 0);
  // Adding from here needs a student picker (not designed): live adds from a student's page.
  const add = isLive ? null : () => navigation?.navigate?.('CoachCompetitionAdd');
  if (empty) {
    return (
      <DomeScreen>
        <CpHeader title="Competitions" sub="All your students" onBack={() => navigation?.goBack?.()} />
        <ScrollView contentContainerStyle={s.emptyScroll}>
          <View style={s.emptyIcon}><TrophyIcon size={36} /></View>
          <Lead top={24} title="Nobody is competing yet" body="Your students add their own competitions. You can also add one for them, and they confirm." />
        </ScrollView>
        {add ? (
          <BottomBar>
            <GoldButton full height={52} label="Add a competition for a student" icon={<PlusIcon color={Dome.onGold} />} onPress={add} />
          </BottomBar>
        ) : null}
      </DomeScreen>
    );
  }
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <CpHeader
          title="Competitions"
          sub="All your students"
          onBack={() => navigation?.goBack?.()}
          right={add ? <GlassIconButton iconNode={<PlusIcon size={20} />} onPress={add} label="Add a competition for a student" /> : null}
        />
        {groups.map((g, gi) => (
          <React.Fragment key={g.month}>
            <CpSection top={gi === 0 ? 20 : 26} title={g.month} right={g.rows.length} />
            <CpCard>
              {g.rows.map((r, i) => (
                <React.Fragment key={r.id}>
                  {i > 0 ? <Divider /> : null}
                  <Row item={r} solid={r.solid} onPress={() => (r.action ? navigation?.navigate?.('CoachCompetitionPlan') : navigation?.navigate?.('CoachStudentCompetitions', isLive ? { studentId: r.studentId, studentName: r.studentName } : undefined))} />
                </React.Fragment>
              ))}
            </CpCard>
          </React.Fragment>
        ))}
        {results.length ? <CpSection title="Latest results" right={results.length} /> : null}
        {results.length ? (
          <CpCard>
            {results.map((r) => (
              <Row key={r.id} item={r} onPress={() => navigation?.navigate?.('CoachCompetitionDebrief', isLive ? { id: r.id, studentId: r.studentId, coach: true } : undefined)} trailing={<GoChip />} />
            ))}
          </CpCard>
        ) : null}
      </ScrollView>
    </DomeScreen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, minHeight: 44 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 20 },
  addTxt: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  prep: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 18, paddingLeft: 20, paddingRight: 18 },
  prepTitle: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  changeTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },
  sheet: { paddingBottom: 4 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28, paddingTop: 22 },
  stepVal: { flexDirection: 'row', alignItems: 'baseline', gap: 8, minWidth: 110, justifyContent: 'center' },
  stepNum: { fontFamily: DomeType.numeric, fontSize: 52, lineHeight: 60, letterSpacing: -2, color: Dome.fg1 },
  stepUnit: { fontFamily: Fonts.regular, fontSize: 18, color: Dome.link },
  stepNote: { marginTop: 14, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 15, color: Dome.link, paddingHorizontal: Dome.textSide },
  sheetBtns: { paddingTop: 22, paddingHorizontal: Dome.side, gap: 8 },
  emptyScroll: { paddingTop: 150, paddingBottom: 160 },
  emptyIcon: { alignSelf: 'center', width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.glassBottom, borderWidth: 1, borderColor: Dome.border },
});
