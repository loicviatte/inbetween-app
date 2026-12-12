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

// "UK Open: the plan starts Tue 12 Jan." — 19 Jan 2027 less the days.
function planStart(days) {
  const d = new Date(2027, 0, 19 - days);
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]}`;
}

export function CoachStudentCompetitionsScreen({ navigation, route }) {
  const st = DEMO_COACH_STUDENT;
  const [days, setDays] = useState(st.prepDays);
  const [draft, setDraft] = useState(route?.params?.prep ? st.prepDays : null);
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <CpHeader
          title="Competitions"
          sub={`${st.name} · ${st.sub}`}
          onBack={() => navigation?.goBack?.()}
          right={<HeaderInitials initials={st.initials} />}
        />
        <ArcFigure value={st.next.daysLeft} unit="days" caption={`to the ${st.next.name}`} />
        <CpSection top={20} title="Coming up" right={st.upcoming.length} />
        <CpCard>
          {st.upcoming.map((c, i) => (
            <React.Fragment key={c.id}>
              {i > 0 ? <Divider /> : null}
              <Row item={c} solid={c.first} onPress={() => (c.action ? navigation?.navigate?.('CoachCompetitionPlan') : null)} />
            </React.Fragment>
          ))}
          <Divider />
          <TouchableOpacity style={s.add} onPress={() => navigation?.navigate?.('CoachCompetitionAdd')} activeOpacity={0.7} accessibilityRole="button">
            <PlusIcon />
            <Text style={s.addTxt} numberOfLines={2}>{`Add a competition for ${st.first}`}</Text>
          </TouchableOpacity>
        </CpCard>
        <CpCard style={{ marginTop: 14 }} contentStyle={s.prep} onPress={() => setDraft(days)} accessibilityLabel={`Preparation. ${st.pronoun} plan starts ${days} days before each competition. Change`}>
          <View style={s.text}>
            <Text style={s.prepTitle}>Preparation</Text>
            <Text style={s.meta}>{`${st.pronoun} plan starts ${days} days before each competition`}</Text>
          </View>
          <View style={s.change}>
            <Text style={s.changeTxt}>Change</Text>
            <ChevronRightIcon color={Dome.link} />
          </View>
        </CpCard>
        <CpSection title="Results" right={`${st.results.length} competitions`} />
        <CpCard>
          {st.results.map((c, i) => (
            <React.Fragment key={c.id}>
              {i > 0 ? <Divider /> : null}
              <Row item={c} onPress={() => navigation?.navigate?.('CoachCompetitionDebrief')} trailing={<GoChip />} />
            </React.Fragment>
          ))}
        </CpCard>
      </ScrollView>

      <CpSheet visible={draft != null} onClose={() => setDraft(null)}>
        {draft != null ? (
          <View style={s.sheet}>
            <Lead top={4} title={`Preparation for ${st.first}`} body="Her competition plan starts this many days before each competition. 7 days by default." />
            <View style={s.stepper}>
              <GlassIconButton iconNode={<MinusIcon />} size={48} label="One day less" onPress={() => setDraft(Math.max(1, draft - 1))} disabled={draft <= 1} />
              <View style={s.stepVal} accessible accessibilityLabel={`${draft} days`}>
                <Text style={s.stepNum} allowFontScaling={false}>{draft}</Text>
                <Text style={s.stepUnit}>{draft === 1 ? 'day' : 'days'}</Text>
              </View>
              <GlassIconButton iconNode={<PlusIcon size={20} />} size={48} label="One day more" onPress={() => setDraft(Math.min(21, draft + 1))} disabled={draft >= 21} />
            </View>
            <Text style={s.stepNote}>{`${st.next.name}: the plan starts ${planStart(draft)}.`}</Text>
            <View style={s.sheetBtns}>
              <GoldButton full height={52} label="Save" onPress={() => { setDays(draft); setDraft(null); }} />
              <TextAction label="Cancel" onPress={() => setDraft(null)} />
            </View>
          </View>
        ) : null}
      </CpSheet>
    </DomeScreen>
  );
}

export function CoachCompetitionsScreen({ navigation, route }) {
  const empty = !!route?.params?.empty;
  const add = () => navigation?.navigate?.('CoachCompetitionAdd');
  if (empty) {
    return (
      <DomeScreen>
        <CpHeader title="Competitions" sub="All your students" onBack={() => navigation?.goBack?.()} />
        <ScrollView contentContainerStyle={s.emptyScroll}>
          <View style={s.emptyIcon}><TrophyIcon size={36} /></View>
          <Lead top={24} title="Nobody is competing yet" body="Your students add their own competitions. You can also add one for them, and they confirm." />
        </ScrollView>
        <BottomBar>
          <GoldButton full height={52} label="Add a competition for a student" icon={<PlusIcon color={Dome.onGold} />} onPress={add} />
        </BottomBar>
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
          right={<GlassIconButton iconNode={<PlusIcon size={20} />} onPress={add} label="Add a competition for a student" />}
        />
        {DEMO_COACH_LIST.map((g, gi) => (
          <React.Fragment key={g.month}>
            <CpSection top={gi === 0 ? 20 : 26} title={g.month} right={g.rows.length} />
            <CpCard>
              {g.rows.map((r, i) => (
                <React.Fragment key={r.id}>
                  {i > 0 ? <Divider /> : null}
                  <Row item={r} solid={r.solid} onPress={() => (r.action ? navigation?.navigate?.('CoachCompetitionPlan') : navigation?.navigate?.('CoachStudentCompetitions'))} />
                </React.Fragment>
              ))}
            </CpCard>
          </React.Fragment>
        ))}
        <CpSection title="Latest results" right={DEMO_COACH_RESULTS.length} />
        <CpCard>
          {DEMO_COACH_RESULTS.map((r) => (
            <Row key={r.id} item={r} onPress={() => navigation?.navigate?.('CoachCompetitionDebrief')} trailing={<GoChip />} />
          ))}
        </CpCard>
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
