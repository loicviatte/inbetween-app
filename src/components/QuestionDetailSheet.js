import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { DomeCard, GhostButton } from './dome';
import { Dome } from '../theme/dome';
import { Fonts } from '../theme';

/**
 * Tap-on-question detail modal — a Dome warm card (dark redesign). Shared between the student profile readiness
 * card and the coach pre-class briefing.
 *
 * Status drives the body:
 *   pending    → "Waiting for your coach to respond…"
 *   dismissed  → "Coach will cover this question in your next class."
 *   replied    → COACH'S REPLY + reply text
 *
 * @param {object} question         coach_messages row (id, message, reply, status)
 * @param {'student'|'coach'} role  copy switches between 1st-person and
 *                                  3rd-person framing
 * @param {function} onClose
 */
export default function QuestionDetailSheet({ question, role = 'student', onClose }) {
  if (!question) return null;
  const status = question.status;
  const isReplied = status === 'replied';
  const isInClass = status === 'dismissed';
  const isCoach = role === 'coach';

  const eyebrowQ = isCoach ? 'Student question' : 'Your question';
  const eyebrowR = isCoach ? 'Your reply' : "Coach's reply";
  const eyebrowC = isCoach ? 'Your response' : "Coach's response";
  const inClassText = isCoach
    ? 'You will cover this question in the next lesson.'
    : 'Your coach will cover this question in your next lesson.';
  const pendingText = isCoach
    ? 'Pending — reply, or commit to covering it in the lesson.'
    : 'Waiting for your coach to respond…';

  const statusLabel = isReplied ? 'Replied' : isInClass ? 'In class' : 'Waiting';

  return (
    <Pressable style={s.backdrop} onPress={onClose}>
      <Pressable onPress={() => { /* swallow */ }}>
        <DomeCard tone="warm" contentStyle={s.card}>
          <View style={s.headerRow}>
            <Text style={s.eyebrow}>{eyebrowQ}</Text>
            <View style={[s.statusPill, isReplied && s.statusPillReplied]}>
              <Text style={[s.statusText, isReplied && s.statusTextReplied]}>{statusLabel}</Text>
            </View>
          </View>

          <Text style={s.message}>{question.message}</Text>

          {isReplied && !!question.reply && (
            <>
              <View style={s.divider} />
              <Text style={s.eyebrow}>{eyebrowR}</Text>
              <Text style={s.reply}>{question.reply}</Text>
            </>
          )}

          {isInClass && (
            <>
              <View style={s.divider} />
              <Text style={s.eyebrow}>{eyebrowC}</Text>
              <Text style={s.reply}>{inClassText}</Text>
            </>
          )}

          {!isReplied && !isInClass && (
            <>
              <View style={s.divider} />
              <Text style={s.pending}>{pendingText}</Text>
            </>
          )}

          <GhostButton label="Close" onPress={onClose} full height={48} style={s.closeBtn} />
        </DomeCard>
      </Pressable>
    </Pressable>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    paddingHorizontal: Dome.side,
  },
  card: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  eyebrow: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    lineHeight: 18,
    color: Dome.fg2,
  },
  // The question as DX-Answer sets it (24/30).
  message: {
    fontFamily: Fonts.medium,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.2,
    color: Dome.fg1,
  },
  divider: {
    height: 1,
    backgroundColor: Dome.rowLine,
    marginTop: 18,
    marginBottom: 14,
  },
  reply: {
    fontFamily: Fonts.regular,
    fontSize: 16,
    lineHeight: 23,
    color: Dome.fg1,
    marginTop: 8,
  },
  pending: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: Dome.fg2,
    marginTop: 2,
  },
  closeBtn: { marginTop: 20 },
  statusPill: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    justifyContent: 'center',
  },
  statusPillReplied: {
    borderColor: 'rgba(240,194,74,0.45)',
    backgroundColor: Dome.goldWash,
  },
  statusText: {
    fontFamily: Fonts.regular,
    fontSize: 12.5,
    color: Dome.link,
  },
  statusTextReplied: { color: Dome.goldSoft },
});
