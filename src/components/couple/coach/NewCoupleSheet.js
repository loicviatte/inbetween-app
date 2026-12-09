// Coach ▸ Students ▸ Couples ▸ "New couple" (board DC-Couple-New).
// A student, then the partner: a guest (first name + Leader | Follower, no
// account) or another of the coach's students. Presentational: the caller does
// the write through onCreate (coachAudience.coachCreateGuestCouple /
// coachCreateStudentCouple) and closes the sheet.
//
// students: [{ id, name }] — the coach's roster.
// sent: two students were asked — the button reads "Sent — waiting for both"
// (the couple exists once both accept in their app); sent === 'existing': the
// same request was already open (coach_create_couple { existing: true }) —
// "Already sent — waiting for both".
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Fonts } from '../../../theme';
import { Dome } from '../../../theme/dome';
import { GoldButton } from '../../dome';
import CoupleSheet, { SheetLabel, cs } from '../CoupleSheet';

const firstName = (n) => (n || '').trim().split(/\s+/)[0] || '';

function ChevronDown({ up = false }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={Dome.fg2} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
    </Svg>
  );
}

// Two options in the recessed pill (52 tall, white thumb).
function Seg({ options, value, onChange, label }) {
  return (
    <View style={ns.seg} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = value === o.key;
        return (
          <TouchableOpacity
            key={o.key}
            style={[ns.segItem, on && ns.segOn]}
            onPress={() => onChange(o.key)}
            activeOpacity={0.75}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
          >
            <Text style={[ns.segTxt, on && ns.segTxtOn]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// The recessed field that opens the roster under it.
function StudentPicker({ students, value, onChange, exclude, placeholder, label }) {
  const [open, setOpen] = useState(false);
  const picked = students.find((s) => s.id === value);
  const list = students.filter((s) => s.id !== exclude);
  return (
    <View style={ns.pickWrap}>
      <TouchableOpacity
        style={[cs.field, ns.pick, open && ns.fieldOn]}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${picked?.name || 'none'}. Change`}
        accessibilityState={{ expanded: open }}
      >
        <Text style={[ns.pickT, !picked && { color: Dome.muted }]} numberOfLines={1}>{picked?.name || placeholder}</Text>
        <ChevronDown up={open} />
      </TouchableOpacity>
      {open && (
        <View style={ns.list}>
          <ScrollView style={{ maxHeight: 220 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
            {list.length === 0 ? (
              <Text style={ns.listEmpty}>No students yet.</Text>
            ) : list.map((s, i) => (
              <TouchableOpacity
                key={s.id}
                style={[ns.listRow, i > 0 && ns.listLine]}
                onPress={() => { onChange(s.id); setOpen(false); }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: s.id === value }}
              >
                <Text style={[ns.listT, s.id === value && { fontFamily: Fonts.semiBold }]} numberOfLines={1}>{s.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

export default function NewCoupleSheet({
  visible, onClose, students = [], onCreate, busy = false, error = '', sent = false,
  initialStudentId = null, initialName = '', initialKind = 'guest', initialRole = 'leader',
}) {
  const [studentId, setStudentId] = useState(initialStudentId);
  const [kind, setKind] = useState(initialKind); // 'guest' | 'student'
  const [name, setName] = useState(initialName);
  const [role, setRole] = useState(initialRole); // the guest's role
  const [partnerId, setPartnerId] = useState(null);
  const [focused, setFocused] = useState(false);
  // A fresh sheet each time it opens.
  useEffect(() => {
    if (visible) {
      setStudentId(initialStudentId); setKind(initialKind); setName(initialName);
      setRole(initialRole); setPartnerId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const student = students.find((s) => s.id === studentId);
  const partner = students.find((s) => s.id === partnerId);
  const guestName = name.trim();
  const ready = !!studentId && (kind === 'guest' ? !!guestName : !!partnerId && partnerId !== studentId);
  const sName = firstName(student?.name);
  const note = kind === 'guest'
    ? (sName && guestName ? `${sName} can invite ${guestName} from the app.` : null)
    : (sName && partner ? `${sName} and ${firstName(partner.name)} both confirm it in their app.` : null);

  const create = () => {
    if (!ready || busy || sent) return;
    if (kind === 'guest') onCreate?.({ kind, studentId, firstName: guestName, role });
    else onCreate?.({ kind, studentId, partnerId });
  };

  return (
    <CoupleSheet visible={visible} onClose={onClose} title="New couple" avoidKeyboard>
      <SheetLabel>Student</SheetLabel>
      <StudentPicker students={students} value={studentId} onChange={setStudentId} exclude={kind === 'student' ? partnerId : null}
        placeholder="Pick a student" label="Student" />
      <SheetLabel>Partner</SheetLabel>
      <Seg label="Partner" value={kind} onChange={setKind}
        options={[{ key: 'guest', label: 'A guest' }, { key: 'student', label: 'A student' }]} />
      {kind === 'guest' ? (
        <>
          <TextInput
            style={[cs.field, ns.nameField, (focused || !!guestName) && ns.fieldOn]}
            value={name}
            onChangeText={setName}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="First name"
            placeholderTextColor={Dome.muted}
            selectionColor={Dome.gold}
            cursorColor={Dome.gold}
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={40}
            returnKeyType="done"
            keyboardAppearance="dark"
            accessibilityLabel="The partner's first name"
          />
          <View style={ns.gap8}>
            <Seg label="Role" value={role} onChange={setRole}
              options={[{ key: 'leader', label: 'Leader' }, { key: 'follower', label: 'Follower' }]} />
          </View>
        </>
      ) : (
        <View style={ns.gap8}>
          <StudentPicker students={students} value={partnerId} onChange={setPartnerId} exclude={studentId}
            placeholder="Pick their partner" label="Partner" />
        </View>
      )}
      {!!error && <Text style={ns.err}>{error}</Text>}
      <GoldButton
        label={sent === 'existing' ? 'Already sent — waiting for both' : sent ? 'Sent — waiting for both' : busy ? 'Creating…' : 'Create couple'}
        onPress={create}
        disabled={!ready || busy || sent}
        height={58}
        full
        style={[ns.create, cs.goldShadow]}
        textStyle={ns.createT}
      />
      {note ? <Text style={ns.note}>{note}</Text> : null}
    </CoupleSheet>
  );
}

const ns = StyleSheet.create({
  pickWrap: { alignSelf: 'stretch' },
  pick: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickT: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 17, color: Dome.fg1, marginRight: 10 },
  fieldOn: { borderColor: 'rgba(255,255,255,0.55)' },
  list: {
    marginTop: 6, borderRadius: 20, paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.28)', borderWidth: 1, borderColor: Dome.border,
  },
  listRow: { height: 48, justifyContent: 'center', paddingHorizontal: 18 },
  listLine: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  listT: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  listEmpty: { padding: 18, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },

  seg: {
    alignSelf: 'stretch', height: 52, borderRadius: 26, paddingHorizontal: 4,
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: Dome.border,
  },
  segItem: { flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: '#FFFFFF' },
  segTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  segTxtOn: { fontFamily: Fonts.semiBold, color: '#000000' },

  nameField: { alignSelf: 'stretch', marginTop: 8, fontSize: 17 },
  gap8: { alignSelf: 'stretch', marginTop: 8 },
  err: { alignSelf: 'flex-start', marginTop: 8, marginLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.danger },
  create: { marginTop: 24 },
  createT: { fontSize: 18 },
  note: { marginTop: 12, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, textAlign: 'center' },
});
