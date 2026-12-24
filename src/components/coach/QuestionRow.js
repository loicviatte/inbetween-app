// A student's question in Action needed (design page 13, row 5).
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Initials } from '../dome';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';
import { ChevronRight } from '../lessons/focus/icons';

// children: what sits under the date (the focus point it is about).
export function QuestionRow({ name, text, when, onPress, first, children }) {
  return (
    <TouchableOpacity style={s.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`See ${name}'s question`}>
      {!first ? <View style={s.sep} /> : null}
      <Initials name={name} size={32} fontSize={11.5} rim={0.2} style={s.av} />
      <View style={s.body}>
        <Text style={s.text}>{text}</Text>
        <Text style={s.meta} numberOfLines={1}>{name} · {when}</Text>
        {children}
      </View>
      <ChevronRight size={17} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  row: { minHeight: 86, flexDirection: 'row', alignItems: 'center', paddingLeft: 17, paddingRight: 14, paddingVertical: 13 },
  sep: { position: 'absolute', top: 0, left: 21, right: 21, height: 1, backgroundColor: 'rgba(255,255,255,0.11)' },
  av: { backgroundColor: '#1A1E27' },
  body: { flex: 1, minWidth: 0, marginLeft: 12, marginRight: 12 },
  text: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2, marginTop: 1 },
});
