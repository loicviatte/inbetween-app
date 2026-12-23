// Coach-side competition pieces (canvas "Competitions", CP-C-*), placed into
// the existing coach screens when there is competition data:
//   NextCompetitionCard   the student's page, under the focus points (CP-C-Student)
//   PlanTodoCard          Action needed: a plan waiting for the coach's answer (CP-C-Todo)
//   DeletedNoticeCard     Action needed: a student deleted a competition (CP-C-Deleted)
//   MonthCompetitions     the coach's calendar: the month's competitions (CP-C-Calendar)
// Wording: "Plan waiting for your answer" on the coach's side, never "to validate".
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { GoldButton, GhostButton, Initials } from '../dome';
import { CpCard, CpSection, Divider, DateBadge, Pill } from './parts';
import { ChevronRightIcon } from './icons';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

export function NextCompetitionCard({ next, onPress }) {
  // On a narrow card "See more" keeps only its arrow, so the name and the
  // plan's pill keep their words.
  const [w, setW] = useState(0);
  if (!next) return null;
  const roomy = w === 0 || w > 340;
  return (
    <CpCard style={c.gap} contentStyle={c.next} onPress={onPress} onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessibilityLabel={`Next competition in ${next.daysLeft} days: ${next.name}. ${next.status || ''}. See more`}
    >
      <DateBadge day={next.badge.day} month={next.badge.month} solid />
      <View style={c.text}>
        <Text style={c.caption} numberOfLines={2}>{`Next competition · ${next.daysLeft} ${next.daysLeft === 1 ? 'day' : 'days'}`}</Text>
        <Text style={c.name} numberOfLines={2}>{next.name}</Text>
        {next.status ? <View style={c.pills}><Pill kind={next.action ? 'action' : 'info'} label={next.status} /></View> : null}
      </View>
      <View style={c.more}>
        {roomy ? <Text style={c.moreTxt}>See more</Text> : null}
        <ChevronRightIcon color={Dome.link} />
      </View>
    </CpCard>
  );
}

export function PlanTodoCard({ todo, onOpen }) {
  return (
    <CpCard contentStyle={c.todo}>
      <View style={c.todoHead}>
        <Initials initials={todo.initials} size={40} />
        <View style={c.text}>
          <Text style={c.todoTitle}>Plan waiting for your answer</Text>
          <Text style={c.meta} numberOfLines={2}>{todo.sub}</Text>
        </View>
      </View>
      <View style={c.pillsWide}>
        <Pill label={todo.answerBy} />
        <Pill label={todo.points} />
      </View>
      <GoldButton full height={48} label="Open the plan" onPress={onOpen} />
    </CpCard>
  );
}

// Lesson ideas from competition marks, waiting in the to-dos (rule 53).
// Not drawn in the designs: the same card as a plan, with a ghost button
// (one gold button per screen stays the plan's).
export function IdeasTodoCard({ count, onOpen }) {
  return (
    <CpCard contentStyle={c.todo}>
      <View style={c.todoHead}>
        <View style={c.text}>
          <Text style={c.todoTitle}>{`${count} lesson ${count === 1 ? 'idea' : 'ideas'} from competition marks`}</Text>
          <Text style={c.meta} numberOfLines={2}>Each one comes from one competition. Add it to the next lesson, or ignore it.</Text>
        </View>
      </View>
      <GhostButton full height={48} label="See the ideas" onPress={onOpen} />
    </CpCard>
  );
}

export function DeletedNoticeCard({ notice, onDismiss }) {
  return (
    <CpCard contentStyle={c.todo}>
      <View style={c.todoHead}>
        <Initials initials={notice.initials} size={40} />
        <View style={c.text}>
          <Text style={c.todoTitle}>{notice.title}</Text>
          <Text style={c.meta} numberOfLines={2}>{notice.sub}</Text>
        </View>
      </View>
      <View style={c.pillsWide}>
        {notice.facts.map((f) => <Pill key={f} label={f} />)}
      </View>
      <GhostButton full height={48} label="Got it" onPress={onDismiss} />
    </CpCard>
  );
}

// "◆ A student competes": the diamond under a day of the coach's calendar.
export function CompeteDiamond({ size = 7, color = '#FFFFFF' }) {
  return <View style={{ width: size, height: size, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />;
}

export function MonthCompetitions({ month, comps, onOpen }) {
  if (!comps?.length) return null;
  return (
    <>
      <CpSection title={`Competitions in ${month}`} right={comps.length} />
      <CpCard>
        {comps.map((comp, i) => (
          <React.Fragment key={comp.id}>
            {i > 0 ? <Divider /> : null}
            <TouchableOpacity style={c.row} onPress={() => onOpen?.(comp)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${comp.name}. ${comp.meta}`}>
              <DateBadge day={comp.badge.day} month={comp.badge.month} />
              <View style={c.text}>
                <Text style={c.name} numberOfLines={2}>{comp.name}</Text>
                <Text style={c.meta} numberOfLines={3}>{comp.meta}</Text>
                <View style={c.pills}><Pill label={`${comp.students} ${comp.students === 1 ? 'student' : 'students'}`} /></View>
              </View>
              <ChevronRightIcon />
            </TouchableOpacity>
          </React.Fragment>
        ))}
      </CpCard>
    </>
  );
}

const c = StyleSheet.create({
  gap: { marginTop: 14 },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, paddingLeft: 16, paddingRight: 18 },
  text: { flex: 1, minWidth: 0 },
  caption: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  pillsWide: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  moreTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  todo: { padding: 20, gap: 14 },
  todoHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  todoTitle: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, minHeight: 44 },
});
