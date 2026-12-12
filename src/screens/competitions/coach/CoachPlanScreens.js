// The coach's answer to a preparation plan.
//   CoachPlanScreen   one plan (CP-C-Plan): who suggested it, its focus points
//                     (reorder, remove, add), what accepting does, accept or say no
//   CoachPlansScreen  several plans for one competition (CP-C-Plans): read them
//                     on one screen, accept one by one or all at once
// Decisions 2026-12-12: the dancer sees nothing until the coach accepts; with
// no answer the plan is not used and nothing changes for her; accepted, new
// focus points wait (kept) until after the last category.
// Lot 3: demonstration data, nothing is saved. Reordering and "Add a focus
// point" are drawn but not wired yet.
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeScreen, GoldButton, GhostButton, Initials } from '../../../components/dome';
import {
  CpHeader, CpSection, CpCard, Divider, Pill, IconLine, BottomBar, BAR_SPACE, HeaderInitials, CpSheet } from '../../../components/competitions/parts';
import { useLiveLoad, useCompetitionsMode, competitionsChanged } from '../../../components/competitions/data';
import { fetchCoachPlans, answerPlan, fetchStudentFocusPoints } from '../../../components/competitions/live';
import { ArcFigure } from '../../../components/competitions/CountdownArc';
import { SparkleIcon, HandleIcon, PlusIcon, ClockIcon, CheckIcon } from '../../../components/competitions/icons';
import { DEMO_COACH_STUDENT, DEMO_PLAN_POINTS, DEMO_PLAN_META, DEMO_PLANS } from '../../../components/competitions/demo';
import { Dome } from '../../../theme/dome';
import { Fonts } from '../../../theme';

const firstOf = (name) => (name || '').trim().split(/\s+/)[0] || '';

export function CoachPlanScreen({ navigation, route }) {
  const planId = route?.params?.planId;
  const mode = useCompetitionsMode();
  const isLive = mode === 'live';
  const { data: plans } = useLiveLoad(() => fetchCoachPlans('waiting'), [planId]);
  const plan = isLive ? (plans || []).find((x) => x.id === planId) : null;
  const st = isLive ? (plan ? { name: plan.student, first: firstOf(plan.student), initials: plan.initials } : null) : DEMO_COACH_STUDENT;
  const m = isLive ? (plan ? { competition: plan.competition, daysLeft: plan.daysLeft, date: plan.date, resumeOn: plan.resumeOn, answerBy: plan.answerDay } : null) : DEMO_PLAN_META;
  const [points, setPoints] = useState(isLive ? [] : DEMO_PLAN_POINTS);
  const [seeded, setSeeded] = useState(!isLive);
  useEffect(() => {
    if (!seeded && plan) { setPoints(plan.items.map((x) => ({ id: x.id, name: x.name, meta: x.note, dance: x.dance }))); setSeeded(true); }
  }, [plan, seeded]);
  const [adding, setAdding] = useState(null); // null | [] candidates
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const n = points.length;
  // Tap the handle: the point moves up one place.
  const moveUp = (i) => { if (i > 0) setPoints((l) => { const c = [...l]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; return c; }); };
  const openAdd = async () => {
    if (!isLive) return;
    const all = await fetchStudentFocusPoints(plan.studentId).catch(() => []);
    setAdding(all.filter((f) => !points.some((x) => x.id === f.id)));
  };
  const answer = async (accept) => {
    if (!isLive) { navigation?.goBack?.(); return; }
    setBusy(true); setError(null);
    try { await answerPlan(plan.id, accept, points.map((x) => x.id)); competitionsChanged(); navigation?.goBack?.(); }
    catch (e) { setError('Could not send your answer. Try again.'); }
    finally { setBusy(false); }
  };
  if (!st || !m) return <DomeScreen><CpHeader title="Preparation plan" onBack={() => navigation?.goBack?.()} /></DomeScreen>;
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: BAR_SPACE + 70 }} showsVerticalScrollIndicator={false}>
        <CpHeader
          title="Preparation plan"
          sub={`${st.name} · ${m.competition}`}
          onBack={() => navigation?.goBack?.()}
          right={<HeaderInitials initials={st.initials} />}
        />
        <ArcFigure value={m.daysLeft} unit="days" caption={`to the ${m.competition} · ${m.date}`} />
        <IconLine small icon={<SparkleIcon />} style={p.note}>
          {`Suggested by InBetween from your own corrections. ${st.first} sees nothing until you accept. You can change it first.`}
        </IconLine>
        <CpSection title="The plan" right={`${n} focus ${n === 1 ? 'point' : 'points'}`} />
        <CpCard>
          {points.map((pt, i) => (
            <React.Fragment key={pt.id}>
              {i > 0 ? <Divider /> : null}
              <View style={p.row}>
                <TouchableOpacity style={p.handle} onPress={() => moveUp(i)} accessibilityRole="button" accessibilityLabel={`Move ${pt.name} up`} hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}><HandleIcon /></TouchableOpacity>
                <View style={p.text}>
                  <Text style={p.name} numberOfLines={2}>{pt.name}</Text>
                  <Text style={p.meta} numberOfLines={2}>{pt.meta}</Text>
                  <View style={p.rowFoot}>
                    {pt.dance ? <Pill label={pt.dance} /> : <View />}
                    <TouchableOpacity onPress={() => setPoints(points.filter((x) => x.id !== pt.id))} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel={`Remove ${pt.name}`}>
                      <Text style={p.remove}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </React.Fragment>
          ))}
          <Divider />
          <TouchableOpacity style={p.add} activeOpacity={0.7} accessibilityRole="button" onPress={openAdd}>
            <PlusIcon />
            <Text style={p.addTxt}>Add a focus point</Text>
          </TouchableOpacity>
        </CpCard>
        <CpCard style={{ marginTop: 14 }} contentStyle={p.ifs}>
          <Text style={p.ifTxt}>
            <Text style={p.ifBold}>If you accept. </Text>
            {`${st.first} practises these ${n} points until the competition. Corrections from new lessons are kept and shown to her on ${m.resumeOn}.`}
          </Text>
          <Text style={p.ifTxt}>
            <Text style={p.ifBold}>If you say no. </Text>
            {`Nothing changes for ${st.first}.`}
          </Text>
        </CpCard>
        <IconLine small icon={<ClockIcon />} style={p.note}>
          {`Answer before ${m.answerBy}. With no answer, the plan is not used.`}
        </IconLine>
        {error ? <Text style={p.error}>{error}</Text> : null}
      </ScrollView>
      <BottomBar tall>
        <GoldButton full height={52} label="Accept the plan" onPress={busy ? undefined : () => answer(true)} disabled={n === 0} />
        <GhostButton full height={52} label="No plan this time" onPress={busy ? undefined : () => answer(false)} style={{ marginTop: 6 }} />
      </BottomBar>
      <CpSheet visible={!!adding} onClose={() => setAdding(null)} title="Add a focus point">
        <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ paddingHorizontal: Dome.textSide, paddingBottom: 12 }}>
          {adding && adding.length === 0 ? <Text style={p.meta}>{`${st.first} has no other focus point to add.`}</Text> : null}
          {(adding || []).map((f) => (
            <TouchableOpacity key={f.id} style={p.pick} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Add ${f.name}`}
              onPress={() => { setPoints((l) => [...l, { id: f.id, name: f.name, meta: f.note, dance: f.dance }]); setAdding(null); }}
            >
              <Text style={p.name} numberOfLines={2}>{f.name}</Text>
              {f.dance ? <Text style={p.meta}>{f.dance}</Text> : null}
            </TouchableOpacity>
          ))}
        </ScrollView>
      </CpSheet>
    </DomeScreen>
  );
}

export function CoachPlansScreen({ navigation }) {
  const [accepted, setAccepted] = useState({});
  const left = DEMO_PLANS.filter((pl) => !accepted[pl.id]).length;
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: BAR_SPACE + 10 }} showsVerticalScrollIndicator={false}>
        <CpHeader title={`Plans for the ${DEMO_PLAN_META.competition}`} sub={`${DEMO_PLANS.length} students · in ${DEMO_PLAN_META.daysLeft} days`} onBack={() => navigation?.goBack?.()} />
        <IconLine small icon={<SparkleIcon />} style={[p.note, { paddingTop: 12 }]}>
          Suggested by InBetween from your own corrections. Your students see nothing until you accept.
        </IconLine>
        <View style={p.stack}>
          {DEMO_PLANS.map((pl) => {
            const on = !!accepted[pl.id];
            return (
              <CpCard key={pl.id} style={{ marginHorizontal: 0 }} contentStyle={p.plan}>
                <View style={p.planHead}>
                  <Initials initials={pl.initials} size={40} />
                  <View style={p.text}>
                    <Text style={p.name}>{pl.who}</Text>
                    <Text style={p.meta}>{pl.meta}</Text>
                  </View>
                </View>
                <View style={p.list}>
                  {pl.points.map((pt, i) => (
                    <View key={pt} style={p.li}>
                      <Text style={p.liN}>{i + 1}</Text>
                      <Text style={p.liTxt}>{pt}</Text>
                    </View>
                  ))}
                </View>
                <View style={p.btns}>
                  <GhostButton height={48} label="Open" style={p.btn} onPress={() => navigation?.navigate?.('CoachCompetitionPlan')} />
                  <GhostButton
                    height={48}
                    label={on ? 'Accepted' : 'Accept'}
                    icon={<CheckIcon size={16} />}
                    style={p.btn}
                    disabled={on}
                    onPress={() => setAccepted({ ...accepted, [pl.id]: true })}
                  />
                </View>
              </CpCard>
            );
          })}
        </View>
        <IconLine small icon={<ClockIcon />} style={p.note}>
          {`Answer before ${DEMO_PLAN_META.answerBy}. With no answer, a plan is not used.`}
        </IconLine>
      </ScrollView>
      <BottomBar>
        <GoldButton
          full
          height={52}
          label={left === DEMO_PLANS.length ? `Accept the ${left} plans` : left > 0 ? `Accept the ${left} other${left === 1 ? '' : 's'}` : 'All accepted'}
          disabled={left === 0}
          onPress={() => setAccepted(Object.fromEntries(DEMO_PLANS.map((pl) => [pl.id, true])))}
        />
      </BottomBar>
    </DomeScreen>
  );
}

const p = StyleSheet.create({
  note: { paddingTop: 16, paddingHorizontal: Dome.textSide, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, paddingLeft: 16, paddingRight: 20 },
  handle: { width: 28, alignItems: 'center' },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  rowFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10 },
  remove: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  add: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 20 },
  addTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  ifs: { padding: 20, gap: 12 },
  ifTxt: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.link },
  ifBold: { fontFamily: Fonts.medium, color: Dome.fg1 },
  stack: { paddingTop: 16, paddingHorizontal: Dome.side, gap: 12 },
  plan: { padding: 20, gap: 14 },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  list: { gap: 8 },
  li: { flexDirection: 'row', gap: 14 },
  liN: { width: 12, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 22, color: Dome.fg2 },
  liTxt: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg1 },
  btns: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, justifyContent: 'center', paddingLeft: 12, paddingRight: 12 },
  pick: { minHeight: 52, justifyContent: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  error: { fontFamily: Fonts.regular, fontSize: 13.5, color: '#FF8F80', paddingHorizontal: Dome.textSide, paddingTop: 10 },
});
