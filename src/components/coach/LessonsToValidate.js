// Action needed, for a coach who has the Focus points tab (design page 13, row 5):
// one line per lesson, oldest first. A tap opens the lesson on Focus points.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeCard, Initials } from '../dome';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';
import { dayLabel } from '../../utils/dates';
import { FC } from '../lessons/focus/palette';
import { ChevronRight, PeopleIcon } from '../lessons/focus/icons';

const KIND = { solo: 'Private', couple: 'Couple', group: 'Group' };

// "5 need you", then what they are. stats: [[n, label]] — zeros are left out.
export function NeedYouHead({ total, stats }) {
  const shown = stats.filter(([n]) => n > 0);
  return (
    <View style={s.head}>
      <View style={s.headRow}>
        <Text style={s.total} allowFontScaling={false}>{total}</Text>
        <Text style={s.need}>need you</Text>
      </View>
      <Text style={s.stats}>
        {shown.map(([n, label], i) => (
          <React.Fragment key={label}>
            {i > 0 ? '  ·  ' : ''}<Text style={s.statN}>{n}</Text> {label}
          </React.Fragment>
        ))}
      </Text>
    </View>
  );
}

export function ListHead({ title, count }) {
  return (
    <View style={s.listHead}>
      <Text style={s.listTitle} accessibilityRole="header">{title}</Text>
      <Text style={s.listCount}>{count}</Text>
    </View>
  );
}

// lessons: getLessonsToValidate().
export function LessonsToValidate({ lessons, onOpen }) {
  return (
    <DomeCard tone="cool" style={s.card} radius={26}>
      {lessons.map((l, i) => {
        const who = l.kind === 'group' ? (l.title || 'Group class') : l.names.join(' & ');
        const status = l.flagged ? `${l.flagged} to check` : l.toValidate ? `${l.toValidate} to validate` : 'to send';
        return (
          <TouchableOpacity key={l.classId} style={s.row} onPress={() => onOpen(l)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${who}, ${KIND[l.kind]}, ${status}`}>
            {i > 0 ? <View style={s.sep} /> : null}
            {l.kind === 'group' ? (
              <View style={s.group}><PeopleIcon size={16} /></View>
            ) : (
              <View style={{ flexDirection: 'row' }}>
                {l.names.map((n, k) => (
                  <Initials key={`${n}${k}`} name={n} initials={l.initials?.[k]} size={32} fontSize={11.5} rim={0.2} style={[s.av, k > 0 && { marginLeft: -10 }]} />
                ))}
              </View>
            )}
            <View style={s.body}>
              <Text style={s.who} numberOfLines={1}>{who}</Text>
              <Text style={s.meta} numberOfLines={1}>{KIND[l.kind]} · {dayLabel(l.date)}</Text>
            </View>
            {l.flagged ? (
              <View style={s.flag}>
                <View style={s.flagQ}><Text style={s.flagQT} allowFontScaling={false}>?</Text></View>
                <Text style={s.flagN} allowFontScaling={false}>{l.flagged}</Text>
              </View>
            ) : l.toValidate ? (
              <View style={s.count}><Text style={s.countT} allowFontScaling={false}>{l.toValidate}</Text></View>
            ) : <Text style={s.send}>To send</Text>}
            <ChevronRight size={17} />
          </TouchableOpacity>
        );
      })}
    </DomeCard>
  );
}

const s = StyleSheet.create({
  head: { paddingHorizontal: 20.5, paddingTop: 16 },
  headRow: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  total: { fontFamily: DomeType.numeric, fontSize: 40, lineHeight: 56, color: Dome.fg1 },
  need: { fontFamily: Fonts.regular, fontSize: 26, lineHeight: 34, color: Dome.fg1 },
  stats: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: '#C4C6CC', marginTop: 1 },
  statN: { fontFamily: Fonts.semiBold, color: Dome.fg1 },
  listHead: { flexDirection: 'row', alignItems: 'baseline', gap: 9, paddingHorizontal: 20.5, paddingTop: 20, paddingBottom: 9 },
  listTitle: { fontFamily: Fonts.medium, fontSize: 18.5, lineHeight: 24, color: Dome.fg1 },
  listCount: { fontFamily: Fonts.regular, fontSize: 15.5, lineHeight: 20, color: Dome.fg2 },
  card: { marginHorizontal: Dome.side },
  row: { height: 65, flexDirection: 'row', alignItems: 'center', paddingLeft: 17, paddingRight: 14 },
  sep: { position: 'absolute', top: 0, left: 21, right: 21, height: 1, backgroundColor: 'rgba(255,255,255,0.11)' },
  av: { backgroundColor: '#1A1E27' },
  group: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0, marginLeft: 12, marginRight: 10 },
  who: { fontFamily: Fonts.medium, fontSize: 16.5, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2 },
  count: { minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 7, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  countT: { fontFamily: Fonts.semiBold, fontSize: 15.5, color: '#000000' },
  send: { fontFamily: Fonts.regular, fontSize: 15, color: FC.greenText, marginRight: 12 },
  flag: { height: 28, borderRadius: 14, backgroundColor: FC.red, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 4, paddingRight: 10, marginRight: 12 },
  flagQ: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#141005', alignItems: 'center', justifyContent: 'center' },
  flagQT: { fontFamily: Fonts.semiBold, fontSize: 12.5, color: '#FFFFFF' },
  flagN: { fontFamily: Fonts.semiBold, fontSize: 15.5, color: '#141005' },
});
