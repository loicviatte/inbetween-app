import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import BottomSheet from '../BottomSheet';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { DomeCard, GoldButton } from '../dome';
import { SheetSurface, sheetFrame, SHEET_OVERLAY } from '../FocusPointEditSheet';

// Coach reconciliation sheet — shown (from Action Needed) when a new private
// class leaves a student with 4 focus points and the carried-over one was a
// `supporting`, so the coach must pick which of the three lower-ranked focuses
// to drop. The new critical is always kept (the locked hero). The two survivors
// are re-ranked server-side; the carried-over focus keeps its count and its
// target grows by +2 (shown in the note).
//
// Props:
//   student   { name, initials }
//   coachName string
//   kept      { name, tier, done, target }            — always-kept hero (new critical)
//   candidates[] { id, name, carried, done, target }  — the 3 "drop one" options
//   defaultRemovedId? string                          — preselected drop (else the last)
//   cap       number — how many the dancer keeps in this style (their base
//             count, 3 to 5; getReconcileNeeded's group.cap). Default 3.
//   onConfirm(removedIds[])  onClose()  — coach keeps 1–cap (critical always kept)

const C = {
  ink: Dome.fg1,
  ink2: Dome.fg2,
  ink3: Dome.muted,
  line: 'rgba(255,255,255,0.13)',
  gold: Dome.gold,
  gold300: Dome.goldSoft,
  crit: Dome.danger,
  critTint: 'rgba(208,106,90,0.08)',
  critLine: 'rgba(208,106,90,0.5)',
};

export default function ReconcileFocusSheet({
  visible,
  student = { name: 'Student', initials: '?' },
  coachName = 'your coach',
  kept = { name: '—', tier: 'critical', done: 0, target: 3 },
  candidates = [],
  cap: capProp = 3,
  onConfirm,
  onClose,
}) {
  const [removed, setRemoved] = useState(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [infoFp, setInfoFp] = useState(null); // { name, concept } for the "?" popup
  const [showErr, setShowErr] = useState(false);

  // The critical hero is always kept (1). The coach may end with 1–cap total
  // (cap = the dancer's base count). Confirm is enabled once kept ≤ cap.
  const cap = Math.max(1, Number(capProp) || 3);
  const keptCount = 1 + candidates.filter((c) => !removed.has(c.id)).length;
  const valid = keptCount <= cap;
  const carried = candidates.find((c) => c.carried);
  const carriedKept = carried && !removed.has(carried.id);

  function toggle(id) {
    setRemoved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    setShowErr(false);
  }

  async function handleConfirm() {
    if (submitting) return;
    if (!valid) { setShowErr(true); return; }
    setSubmitting(true);
    try {
      await onConfirm?.(Array.from(removed));
    } catch (e) {
      Alert.alert('Could not save', 'Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} overlayColor={SHEET_OVERLAY} sheetStyle={s.sheet}>
      <>
        <SheetSurface />
        <View style={s.grab} />

        {/* Header */}
        <View style={s.shead}>
          <View style={s.aw}>
            <Text style={s.awText}>{student.initials}</Text>
          </View>
          <View style={s.fmid}>
            <Text style={s.nm} numberOfLines={1}>{student.name}</Text>
            <Text style={s.mt} numberOfLines={1}>Debrief with {coachName}</Text>
          </View>
          <TouchableOpacity style={s.closeb} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="close" size={16} color={C.ink} />
          </TouchableOpacity>
        </View>

        <Text style={s.intro}>
          This lesson left <Text style={s.introB}>{1 + candidates.length} focus points</Text>. Keep up to {cap} — remove the rest.
        </Text>

        {/* Always-kept hero */}
        <DomeCard tone="warm" style={s.hero} contentStyle={s.heroIn} radius={24}>
          <View style={s.kheadrow}>
            <Text style={s.keyebrow}>Critical focus point for the next lesson</Text>
            <View style={s.klock}>
              <Ionicons name="lock-closed" size={12} color={C.gold300} />
            </View>
          </View>
          <Text style={s.kname} numberOfLines={1}>{kept.name}</Text>
          <View style={s.kmeta}>
            <Text style={s.ktrained}>{kept.done}/{kept.target} trained</Text>
          </View>
        </DomeCard>

        {/* Tap to remove — keep up to cap */}
        <View style={s.dropk}>
          <Text style={s.dropkLabel}>Tap to remove</Text>
          <Text style={[s.dropkN, !valid && { color: C.crit }]}>keeping {keptCount}</Text>
        </View>

        <View style={s.list}>
          {candidates.map((c) => {
            const isRemoved = removed.has(c.id);
            return (
              <TouchableOpacity
                key={c.id}
                style={[s.fp, isRemoved && s.fpRemoved]}
                activeOpacity={0.75}
                onPress={() => toggle(c.id)}
              >
                <View style={[s.dot, isRemoved && s.dotRemoved]} />
                <View style={s.fmid}>
                  <Text style={[s.name, isRemoved && s.nameRemoved]} numberOfLines={1}>{c.name}</Text>
                  <Text style={[s.stt, isRemoved && s.sttRemoved]}>
                    {c.carried ? 'Carried over' : 'New'}
                  </Text>
                </View>
                {!!c.concept && (
                  <TouchableOpacity
                    style={s.infoBtn}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    onPress={() => setInfoFp({ name: c.name, concept: c.concept })}
                  >
                    <Ionicons name="help" size={13} color={C.ink2} />
                  </TouchableOpacity>
                )}
                {isRemoved ? (
                  <View style={s.remWrap}>
                    <Ionicons name="close" size={11} color={C.crit} />
                    <Text style={s.remText}>Removed</Text>
                  </View>
                ) : (
                  <Text style={s.frac}>{c.done}/{c.carried ? c.target + 2 : c.target}</Text>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {carriedKept ? (
          <Text style={s.note}>
            <Text style={s.noteB}>{carried.name}</Text> is carried over, so its target grows by two (now {carried.done}/{carried.target + 2}).
          </Text>
        ) : (
          <Text style={s.note}>The remaining focus points stay as they are.</Text>
        )}

        <View style={s.sfoot}>
          {showErr && !valid && (
            <Text style={s.errMsg}>
              {removed.size === 0
                ? 'Select a focus point to remove from training plan.'
                : `Remove ${keptCount - cap} more to keep ${cap} or fewer.`}
            </Text>
          )}
          <GoldButton
            label={submitting ? 'Saving…' : 'Confirm'}
            onPress={handleConfirm}
            disabled={submitting}
            height={58}
            full
            style={!valid && s.confirmDisabled}
            textStyle={{ fontSize: 18 }}
          />
        </View>
      </>

      {infoFp && (
        <View style={s.infoOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setInfoFp(null)} />
          <View style={s.infoCard}>
            <Text style={s.infoTitle}>{infoFp.name}</Text>
            <Text style={s.infoBody}>{infoFp.concept}</Text>
            <TouchableOpacity style={s.infoClose} activeOpacity={0.85} onPress={() => setInfoFp(null)}>
              <Text style={s.infoCloseText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  sheet: { ...sheetFrame, paddingHorizontal: 0, paddingBottom: 34 },
  grab: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', alignSelf: 'center', marginBottom: 8 },

  shead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 14 },
  aw: { width: 44, height: 44, borderRadius: 22, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  awText: { fontFamily: Fonts.medium, fontSize: 14, color: C.ink },
  fmid: { flex: 1, minWidth: 0 },
  nm: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: C.ink },
  mt: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16, color: C.ink2, marginTop: 1 },
  closeb: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },

  intro: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: C.ink2, paddingHorizontal: 22 },
  introB: { fontFamily: Fonts.medium, color: C.ink },

  hero: { marginHorizontal: 16, marginTop: 16 },
  heroIn: { padding: 19 },
  kheadrow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  keyebrow: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: C.gold },
  klock: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  kname: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: '#FFFFFF', marginTop: 6 },
  kmeta: { flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 8 },
  ktrained: { fontFamily: Fonts.regular, fontSize: 13.5, color: C.ink2 },

  dropk: { flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: 22, paddingTop: 22, paddingBottom: 10 },
  dropkLabel: { fontFamily: Fonts.medium, fontSize: 17, color: C.ink },
  dropkN: { marginLeft: 'auto', fontFamily: Fonts.regular, fontSize: 13.5, color: C.ink2 },

  list: { paddingHorizontal: 16, gap: 8 },
  fp: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: C.line, borderRadius: 20, paddingVertical: 13, paddingLeft: 18, paddingRight: 14 },
  fpRemoved: { borderColor: C.critLine, backgroundColor: C.critTint },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFFFFF' },
  dotRemoved: { backgroundColor: C.crit },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: C.ink },
  nameRemoved: { color: C.ink3, textDecorationLine: 'line-through' },
  stt: { fontFamily: Fonts.regular, fontSize: 13, color: C.ink2, marginTop: 2 },
  sttRemoved: { textDecorationLine: 'line-through' },
  frac: { fontFamily: Fonts.regular, fontSize: 15, color: C.ink },
  remWrap: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  remText: { fontFamily: Fonts.medium, fontSize: 13, color: C.crit },

  note: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: C.ink2, paddingHorizontal: 22, paddingTop: 14 },
  noteB: { fontFamily: Fonts.medium, color: C.ink },

  sfoot: { paddingHorizontal: 16, paddingTop: 20 },
  errMsg: { fontFamily: Fonts.regular, fontSize: 13.5, color: C.crit, marginBottom: 10, textAlign: 'center' },
  confirmDisabled: { opacity: 0.45 },

  infoBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  infoOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(3,5,9,0.7)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  infoCard: { backgroundColor: Dome.glassBottom, borderRadius: 24, borderWidth: 1, borderColor: Dome.border, padding: 20, maxWidth: 320, width: '100%' },
  infoTitle: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: C.ink },
  infoBody: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: C.ink2, marginTop: 8 },
  infoClose: { marginTop: 16, alignSelf: 'flex-end', backgroundColor: '#FFFFFF', borderRadius: 22, height: 44, justifyContent: 'center', paddingHorizontal: 20 },
  infoCloseText: { fontFamily: Fonts.semiBold, fontSize: 15, color: '#000000' },
});
