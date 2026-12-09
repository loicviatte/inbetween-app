// "Who is each one for?" — a couple lesson's focus points waiting on the coach
// (board DC-Couple-Validate). Presentational: no network. The caller gives the
// lesson and does the writes (onApprove / onEdit); the recipients picked here
// stay local until "Approve N". A point can be declined on its own (the ✕ on
// its card, undoable until Approve): onApprove gets every point, the declined
// ones flagged `declined: true`, and the caller rejects those instead.
//
// lesson: { date, dance, a: { name }, b: { name, guest, role },
//           points: [{ key, audience 'a'|'b'|'couple', needsCheck, studentFlag, name, subtitle }] }
// studentFlag 'unsure': the dancer answered "?" — flagged "Not sure it's theirs".
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { Fonts } from '../../../theme';
import { Dome, DomeType } from '../../../theme/dome';
import { DomeBackground, DomeCard, BackPill, GoldButton, SectionHead, useDomeTop } from '../../dome';
import { AssistantButton } from '../../dome/AssistantSheet';
import { RollNumber } from '../../motion/ActionNeededMotion';

const CHECK_RED = '#FF6B5E';
const firstName = (n) => (n || '').trim().split(/\s+/)[0] || n;

// "Mon 7 Dec"
function shortDay(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const wd = d.toLocaleDateString('en-GB', { weekday: 'short' });
  const mo = d.toLocaleDateString('en-GB', { month: 'short' });
  return `${wd} ${d.getDate()} ${mo}`;
}

// ─── The 3-way recipient row: A | B (guest) | Couple ────────────────────────
export function AudienceChips({ value, onChange, a, b }) {
  const opts = [
    { key: 'a', label: firstName(a?.name) },
    { key: 'b', label: firstName(b?.name), guest: !!b?.guest },
    { key: 'couple', label: 'Couple' },
  ];
  return (
    <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel="Who is this focus point for">
      {opts.map((o) => {
        const on = o.key === value;
        return (
          <TouchableOpacity
            key={o.key}
            onPress={() => onChange?.(o.key)}
            activeOpacity={0.75}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.guest ? `${o.label}, guest` : o.label}
            style={[s.chip, on && s.chipOn]}
          >
            <Text style={[s.chipT, on && s.chipTOn]} numberOfLines={1}>{o.label}</Text>
            {o.guest ? <Text style={[s.chipG, on && s.chipGOn]}>guest</Text> : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function PencilIcon() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
    </Svg>
  );
}

function CrossIcon() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

function CheckIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.onGold} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

// A point the coach should look at twice: the model doubted who it is for, or
// the dancer answered "?" on it (student_flag 'unsure').
export const pointToCheck = (p) => !!p && (!!p.needsCheck || p.studentFlag === 'unsure');

// ─── One focus point: (doubt) · recipients · name and cue · edit ───────────
export function CoupleValidateCard({ point, a, b, onAudience, onEdit, onDecline }) {
  if (point.declined) {
    return (
      <DomeCard tone="cool" style={s.card} contentStyle={s.declinedIn}>
        <Text style={s.declinedT} numberOfLines={2}>{`Declined · ${point.name}`}</Text>
        <TouchableOpacity
          onPress={() => onDecline?.(false)}
          activeOpacity={0.7}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={`Undo declining ${point.name}`}
        >
          <Text style={s.undo}>Undo</Text>
        </TouchableOpacity>
      </DomeCard>
    );
  }
  return (
    <View>
      <DomeCard tone="cool" style={s.card} contentStyle={s.cardIn}>
        {pointToCheck(point) && (
          <View style={s.flag}>
            <View style={s.flagDot} />
            <Text style={s.flagT}>{point.studentFlag === 'unsure' ? 'Not sure it\u2019s theirs' : 'Check who this is for'}</Text>
          </View>
        )}
        <AudienceChips value={point.audience} onChange={onAudience} a={a} b={b} />
        <View style={s.row}>
          <View style={s.text}>
            <Text style={s.name}>{point.name}</Text>
            {!!point.subtitle && <Text style={s.cue}>{point.subtitle}</Text>}
          </View>
          {!!onDecline && (
            <TouchableOpacity
              style={s.edit}
              onPress={() => onDecline(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Decline ${point.name}`}
            >
              <CrossIcon />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={s.edit}
            onPress={onEdit}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${point.name}`}
          >
            <PencilIcon />
          </TouchableOpacity>
        </View>
      </DomeCard>
      {pointToCheck(point) && <View pointerEvents="none" style={s.flagRim} />}
    </View>
  );
}

// ─── The page ────────────────────────────────────────────────────────────────
export default function CoupleValidateView({ lesson, onBack, onApprove, onEdit, onAssistant, backLabel = 'Home', busy = false }) {
  const top = useDomeTop();
  const insets = useSafeAreaInsets();
  const [points, setPoints] = useState(lesson?.points || []);
  useEffect(() => { setPoints(lesson?.points || []); }, [lesson]);

  const a = lesson?.a;
  const b = lesson?.b;
  const toCheck = points.filter((p) => pointToCheck(p) && !p.declined).length;
  const kept = points.filter((p) => !p.declined).length;
  const declined = points.length - kept;
  // Picking a recipient (even the one already set) answers the doubt.
  const setAudience = (key, audience) => setPoints((ps) => ps.map((p) => (p.key === key ? { ...p, audience, needsCheck: false, studentFlag: null } : p)));
  const patch = (key, changes) => setPoints((ps) => ps.map((p) => (p.key === key ? { ...p, ...changes } : p)));

  const kind = lesson?.dance ? `${String(lesson.dance).toLowerCase()} couple` : 'couple';
  const when = [shortDay(lesson?.date), kind].filter(Boolean).join(' · ');
  const guestName = b?.guest ? firstName(b.name) : null;

  return (
    <View style={s.page}>
      <DomeBackground />
      <ScrollView
        contentContainerStyle={{ paddingTop: top, paddingBottom: 110 + Math.max(0, insets.bottom - 34) }}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.top}>
          <BackPill label={backLabel} onPress={onBack} />
        </View>

        <View style={s.hero}>
          <View style={{ flexShrink: 1 }}>
            <RollNumber value={kept} style={s.heroN} lineHeight={96} duration={420} allowFontScaling={false} />
            <Text style={s.heroL}>to validate</Text>
          </View>
          <View style={s.heroSide}>
            {toCheck > 0 && (
              <>
                <View style={s.heroStat}>
                  <RollNumber value={toCheck} style={[s.heroStatN, { color: CHECK_RED }]} lineHeight={30} duration={350} />
                  <Text style={s.heroStatL}>to check</Text>
                </View>
                <View style={s.heroLine} />
              </>
            )}
            <Text style={s.heroWho} numberOfLines={1}>{`${firstName(a?.name)} & ${firstName(b?.name)}`}</Text>
          </View>
        </View>

        <SectionHead title="Who is each one for?" count={when} style={s.sectionHead} />
        <View style={s.stack}>
          {points.map((p) => (
            <CoupleValidateCard
              key={p.key}
              point={p}
              a={a}
              b={b}
              onAudience={(v) => setAudience(p.key, v)}
              onEdit={() => onEdit?.(p, (changes) => patch(p.key, changes))}
              onDecline={(on) => patch(p.key, { declined: on })}
            />
          ))}
        </View>
        {!!guestName && (
          <Text style={s.note}>
            {`${guestName} has no account yet. ${guestName}'s focus points are kept until they join. ${firstName(a?.name)} sees their own now, and the couple ones once ${guestName} joins.`}
          </Text>
        )}
      </ScrollView>

      <LinearGradient
        pointerEvents="none"
        colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
        locations={[0, 0.66, 1]}
        style={s.fade}
      />
      <GoldButton
        label={busy ? 'Saving…' : kept > 0 ? `Approve ${kept}${declined ? ` · decline ${declined}` : ''}` : `Decline ${declined}`}
        icon={busy || kept === 0 ? null : <CheckIcon />}
        onPress={() => { if (!busy) onApprove?.(points); }}
        disabled={busy || points.length === 0}
        height={60}
        full
        // Without the assistant button the approve bar runs to the edge.
        style={[s.approve, !onAssistant && { right: Dome.side }]}
        textStyle={s.approveT}
      />
      {!!onAssistant && <AssistantButton style={s.ai} onPress={onAssistant} />}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },

  // Same hero as Action needed (DC-Action).
  hero: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, paddingTop: 30, paddingLeft: Dome.textSide, paddingRight: 24, paddingBottom: 6 },
  heroN: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 96, marginBottom: -20, letterSpacing: -4, color: Dome.fg1 },
  heroL: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  heroSide: { gap: 10, paddingBottom: 2 },
  heroStat: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 },
  heroStatN: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  heroStatL: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  heroLine: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  heroWho: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 30, color: Dome.fg1, textAlign: 'right' },

  sectionHead: { paddingTop: 26, paddingBottom: 9.4 },
  stack: { gap: 10 },

  card: { marginHorizontal: Dome.side },
  cardIn: { paddingTop: 15, paddingBottom: 17, paddingHorizontal: 15, gap: 12 }, // + the 1pt rim
  flagRim: { position: 'absolute', top: 0, bottom: 0, left: Dome.side, right: Dome.side, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: 'rgba(255,107,94,0.55)' },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flagDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: CHECK_RED },
  flagT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: CHECK_RED },

  chips: { height: 44, borderRadius: 22, paddingHorizontal: 3, flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)' },
  chip: { flex: 1, height: 36, borderRadius: 18, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', paddingTop: 8 },
  chipOn: { backgroundColor: '#FFFFFF' },
  chipT: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19, color: Dome.link },
  chipTOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  chipG: { fontFamily: Fonts.regular, fontSize: 12, color: Dome.muted, marginLeft: 5 },
  chipGOn: { color: '#5A5D66' },

  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingLeft: 8, paddingRight: 2 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  cue: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, marginTop: 4 },
  declinedIn: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15, paddingHorizontal: 18 },
  declinedT: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.muted, textDecorationLine: 'line-through' },
  undo: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.link },
  edit: { width: 44, height: 44, marginTop: -4, marginRight: -4, borderRadius: 22, backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.30)', alignItems: 'center', justifyContent: 'center' },

  note: { marginTop: 16, marginHorizontal: 24, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },

  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 130 },
  approve: { position: 'absolute', left: Dome.side, right: 86, bottom: 26, shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  approveT: { fontSize: 18, letterSpacing: 0 },
  ai: { position: 'absolute', right: Dome.side, bottom: 26 },
});
