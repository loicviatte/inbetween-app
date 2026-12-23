// Attendance of a group lesson (design page 13): a sheet over the lesson, from
// the button top right. "Add student" turns the same sheet into a picker.
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { Initials, GhostButton, Glass } from '../../dome';
import { ChevronLeft } from '../../dome/icons';
import { Dome } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { CheckIcon, ChevronRight, PeopleIcon, PlusIcon, SearchIcon } from './icons';
import { ComingSoonPopup, FocusSheet, Gold } from './sheets';

const reply = (att) => (att.studentResponse ? (att.studentResponse.attended ? 'Said present' : 'Said absent') : 'Awaiting reply');

// The count at the top right of the lesson.
export function AttendanceButton({ present, total, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={`Attendance, ${present} of ${total} present`}>
      <Glass radius={22} style={s.btn}>
        <PeopleIcon size={17} />
        <Text style={s.btnT}>{present}/{total}</Text>
      </Glass>
    </TouchableOpacity>
  );
}

// attendees: getCoachClassDetail().attendees · isPresent(att) · students: the
// coach's students (null while loading). onMark / onAdd resolve to true once
// saved. initial*: dev previews.
export default function AttendanceSheet({ visible, onClose, attendees, isPresent, students, onOpenAdd, onMark, onAdd, busy, initialAdd = false, initialPicked = [], initialSoon = false }) {
  const { height } = useWindowDimensions();
  const [adding, setAdding] = useState(initialAdd);
  const [picked, setPicked] = useState(initialPicked);
  const [q, setQ] = useState('');
  const [soon, setSoon] = useState(initialSoon);
  const present = attendees.filter(isPresent).length;
  const list = useMemo(() => {
    const here = new Set(attendees.map((x) => x.id));
    const k = q.trim().toLowerCase();
    return (students || []).filter((x) => !here.has(x.id) && (!k || (x.name || '').toLowerCase().includes(k)));
  }, [students, attendees, q]);

  const close = () => { setAdding(false); setPicked([]); setQ(''); onClose(); };
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const picker = (
    <>
      <View style={s.search}>
        <SearchIcon />
        <TextInput
          style={s.searchIn}
          value={q}
          onChangeText={setQ}
          placeholder="Search your students"
          placeholderTextColor={Dome.fg2}
          autoCorrect={false}
          keyboardAppearance="dark"
          selectionColor={Dome.gold}
        />
      </View>
      <ScrollView style={{ flex: 1, marginTop: 13 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {list.map((x, i) => {
          const on = picked.includes(x.id);
          return (
            <TouchableOpacity key={x.id} style={[s.row, i > 0 && s.line]} onPress={() => toggle(x.id)} activeOpacity={0.75} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Initials name={x.name} size={32} fontSize={11.5} rim={0.16} style={s.av} />
              <View style={s.who}>
                <Text style={s.name} numberOfLines={1}>{x.name}</Text>
                {x.danceStyle ? <Text style={s.meta} numberOfLines={1}>{x.danceStyle}</Text> : null}
              </View>
              <View style={[s.box, on && s.boxOn]}>{on ? <CheckIcon size={15} color="#0B0D12" /> : null}</View>
            </TouchableOpacity>
          );
        })}
        {!list.length ? (
          <Text style={s.none}>{!students ? 'Loading…' : q.trim() ? 'No student with that name.' : 'All your students are already in this class.'}</Text>
        ) : null}
      </ScrollView>
      <TouchableOpacity style={[s.row, s.line, { height: 77 }]} onPress={() => setSoon(true)} activeOpacity={0.75} accessibilityRole="button">
        <View style={s.dashed}><PlusIcon size={15} /></View>
        <Text style={[s.name, { flex: 1, marginLeft: 12 }]}>Someone new</Text>
        <ChevronRight />
      </TouchableOpacity>
      <Gold
        label={picked.length ? `Add ${picked.length} as present` : 'Add as present'}
        disabled={!picked.length || busy}
        onPress={async () => { if (await onAdd(picked)) { setPicked([]); setQ(''); setAdding(false); } }}
      />
      <ComingSoonPopup visible={visible && soon} onClose={() => setSoon(false)} />
    </>
  );

  const marks = (
    <>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1, marginTop: 9 }} showsVerticalScrollIndicator={false}>
        {attendees.map((att, i) => (
          <View key={att.id} style={[s.row, i > 0 && s.line]}>
            <Initials name={att.name} size={32} fontSize={11.5} rim={0.16} style={s.av} />
            <View style={s.who}>
              <Text style={s.name} numberOfLines={1}>{att.name}</Text>
              <Text style={s.meta} numberOfLines={1}>{reply(att)}</Text>
            </View>
            <Toggle att={att} present={isPresent(att)} onMark={onMark} disabled={busy} />
          </View>
        ))}
        {!attendees.length ? <Text style={s.none}>Nobody on this class yet.</Text> : null}
      </ScrollView>
      <View style={s.hint}>
        <PeopleIcon size={16} color={Dome.fg2} />
        <Text style={s.hintT}>{present ? `Focus points go to the ${present} present.` : 'Focus points go to the students present.'}</Text>
      </View>
      <GhostButton full height={52} label="Add student" icon={<PlusIcon size={17} />} onPress={() => { onOpenAdd?.(); setAdding(true); }} textStyle={{ fontSize: 16.5 }} />
    </>
  );

  return (
    <FocusSheet
      visible={visible}
      onClose={close}
      title={adding ? 'Add to this class' : 'Attendance'}
      avoidKeyboard={adding}
      headTop={adding ? 20 : 13}
      height={adding ? Math.min(566, height * 0.9) : undefined}
      headLeft={adding ? (
        <TouchableOpacity onPress={() => setAdding(false)} style={s.back} accessibilityRole="button" accessibilityLabel="Back to attendance"><ChevronLeft size={18} /></TouchableOpacity>
      ) : null}
      headRight={adding ? null : <Text style={s.count}>{present}/{attendees.length}</Text>}
    >
      {adding ? picker : marks}
    </FocusSheet>
  );
}

// The coach's mark is white. Without one, the student's "I was there" counts,
// so it shows the same way; a student's "no" on its own stays unmarked.
function Toggle({ att, present, onMark, disabled }) {
  const value = att.attendance === 'no' ? 'no' : present ? 'yes' : null;
  const cell = (v, label) => (
    <TouchableOpacity
      onPress={() => onMark(att, att.attendance === v ? 'pending' : v)}
      disabled={disabled}
      activeOpacity={0.75}
      style={[s.cell, value === v && s.cellOn]}
      accessibilityRole="button"
      accessibilityState={{ selected: value === v }}
      accessibilityLabel={`${label}, ${att.name}`}
    >
      <Text style={[s.cellT, value === v && s.cellTOn]}>{label}</Text>
    </TouchableOpacity>
  );
  return <View style={s.toggle}>{cell('yes', 'Present')}{cell('no', 'Absent')}</View>;
}

const s = StyleSheet.create({
  btn: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  btnT: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  count: { marginLeft: 11, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 24, color: '#C4C6CC' },
  row: { height: 59, flexDirection: 'row', alignItems: 'center' },
  line: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' },
  av: { backgroundColor: '#1A1E27' },
  who: { flex: 1, minWidth: 0, marginLeft: 12, marginRight: 8 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 17, color: Dome.fg2 },
  toggle: {
    height: 44, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.05)',
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 3,
  },
  cell: { height: 36, borderRadius: 18, paddingHorizontal: 11.5, alignItems: 'center', justifyContent: 'center' },
  cellOn: { backgroundColor: '#FFFFFF' },
  cellT: { fontFamily: Fonts.regular, fontSize: 14.5, color: '#D6D6D6' },
  cellTOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingLeft: 1 },
  hintT: { fontFamily: Fonts.regular, fontSize: 14.5, color: '#C4C6CC' },
  back: { width: 36, height: 44, marginVertical: -8, justifyContent: 'center' },
  search: {
    height: 52, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(5,7,11,0.42)',
    marginTop: 20, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 11,
  },
  searchIn: { flex: 1, height: 50, paddingVertical: 0, fontFamily: Fonts.regular, fontSize: 16.5, color: Dome.fg1 },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 1.2, borderColor: 'rgba(255,255,255,0.45)', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  dashed: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  none: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, textAlign: 'center', paddingVertical: 26 },
});
