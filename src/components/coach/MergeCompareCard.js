// Two focus points that may be the same one, side by side (docs/design/action-needed.html):
// what the student already carries, what the last lesson just added, and what
// each has cost them in practice — so "Merge" or "Keep both" is answered from
// the page. `Context` opens the fuller reading in a sheet the screen owns.

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { DomeCard, GoldButton, GhostButton } from '../dome';
import { dateLabel } from './LessonUI';

function whereFrom(fp) {
  if (!fp) return '';
  const kind = fp.group_fp ? 'Group' : 'Private';
  const style = Array.isArray(fp.dance) ? fp.dance[0] : fp.dance;
  const head = fp.group_fp && style ? `${style} group` : kind;
  return [head, fp.created_at ? dateLabel(fp.created_at) : null].filter(Boolean).join(' · ');
}

// "Practised 3× · 17 min", or that it never was.
function practiceLine(fp) {
  const times = fp?.practiceCount ?? 0;
  const minutes = fp?.practiceMinutes ?? 0;
  if (!times) return 'Never practised';
  return `Practised ${times}× ${minutes ? `· ${minutes} min` : ''}`.trim();
}

// One of the two (DX-Coach-Merge): where it came from, the title, the cue, the practice.
function Mini({ fp, isNew }) {
  return (
    <DomeCard tone={isNew ? 'warm' : 'cool'} radius={26} contentStyle={s.mc}>
      <Text style={s.tag} numberOfLines={1}>{[isNew ? 'New' : null, whereFrom(fp)].filter(Boolean).join(' · ')}</Text>
      <Text style={s.mcName} numberOfLines={2}>{fp?.name || '—'}</Text>
      {!!fp?.subtitle && <Text style={s.mcP} numberOfLines={2}>{fp.subtitle}</Text>}
      <Text style={s.tk}>{practiceLine(fp)}</Text>
    </DomeCard>
  );
}

export default function MergeCompareCard({ mr, studentName, onMerge, onKeepBoth, onShowContext }) {
  const a = mr.focusA;
  const b = mr.focusB;
  const olderFirst = a && b && new Date(a.created_at) <= new Date(b.created_at);
  const existing = olderFirst ? a : b;
  const incoming = olderFirst ? b : a;

  return (
    <View style={s.card}>
      <View style={s.hd}>
        <Text style={s.hdEm}>Same idea?</Text>
        {!!studentName && <Text style={s.hdName} numberOfLines={1}>Two focus points for {studentName} look alike.</Text>}
      </View>

      <Mini fp={existing} />
      <View style={s.eq}>
        <Text style={s.eqT} accessibilityLabel="Two names for one idea?">≈</Text>
        {!!onShowContext && (
          <TouchableOpacity style={s.ctxb} activeOpacity={0.8} onPress={() => onShowContext(mr, { existing, incoming })}
            accessibilityRole="button" hitSlop={{ top: 6, bottom: 6 }}>
            <Text style={s.ctxbT}>Context</Text>
          </TouchableOpacity>
        )}
      </View>
      <Mini fp={incoming} isNew />
      <Text style={s.note}>Merging keeps the first title and its practice history.</Text>

      <View style={s.act}>
        <GoldButton label="Merge" onPress={() => onMerge(mr)} height={58} full textStyle={s.okT} style={s.ok} />
        <GhostButton label="Keep both" onPress={() => onKeepBoth(mr)} height={56} full style={s.keep} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginBottom: 22 },
  hd: { paddingHorizontal: 6, paddingBottom: 14 },
  hdEm: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1 },
  hdName: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },

  // DX-Coach-Merge: padding 16 20 16 22, +1 for the kit's rim.
  mc: { paddingTop: 17, paddingRight: 21, paddingBottom: 17, paddingLeft: 23 },
  tag: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  mcName: { marginTop: 3, fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  mcP: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 20, color: Dome.fg2 },
  tk: { marginTop: 10, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.link },

  eq: { height: 34, alignItems: 'center', justifyContent: 'center' },
  eqT: { fontFamily: Fonts.regular, fontSize: 20, color: Dome.fg2 },
  ctxb: {
    position: 'absolute', right: 4, height: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(255,255,255,0.04)',
  },
  ctxbT: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg1 },
  note: { marginTop: 14, paddingHorizontal: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },

  act: { marginTop: 18, gap: 10 },
  ok: { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  okT: { fontSize: 18 },
  keep: { borderColor: 'rgba(255,255,255,0.42)' },
});
