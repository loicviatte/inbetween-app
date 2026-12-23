// LA367 Start / End gate. The clip has no known "start recording" command, so the
// app waits for the coach to slide its record switch and only goes on once the
// clip itself reports it (status / 0x06 for "up", 0x07 for "down"):
//   mode="start" → "Slide the record switch up" → onConfirm when the clip records
//   mode="stop"  → "Slide the record switch down" → onConfirm when it has stopped
// An escape hatch stays available (the clip out of reach, a dead battery…).

import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as La367 from 'la367-mic';
import { clipDiag } from '../services/la367';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { GhostButton } from './dome';

const IMG_UP = require('../../assets/clip/88c0e4fbe7777779fca8afc5df9eafa0.webp');   // knob up (record)
const IMG_DOWN = require('../../assets/clip/3c23601d457ce7e08ddfa88f58cc8010.webp'); // knob down (stop)

const COPY = {
  start: {
    eyebrow: 'Before you start',
    title: 'Slide the record switch up',
    waiting: 'Waiting for the clip to record…',
    done: 'Recording ✓',
    escape: 'Start without the clip',
  },
  stop: {
    eyebrow: 'Ending the lesson',
    title: 'Slide the record switch down',
    waiting: 'Waiting for the clip to stop…',
    done: 'Stopped ✓',
    escape: 'End anyway',
  },
};

export default function La367CueSheet({ visible, mode = 'start', onConfirm, onCancel, onEscape, escapeLabel }) {
  const insets = useSafeAreaInsets();
  const [st, setSt] = useState(null);
  const copy = COPY[mode];
  const openedAt = useRef(0);

  useEffect(() => {
    if (!visible) return undefined;
    let fired = false;
    openedAt.current = Date.now();
    const check = (s) => {
      setSt(s);
      if (fired || !s?.connected) return;
      const ok = mode === 'start' ? s.micRecording : !s.micRecording;
      if (ok) {
        fired = true;
        clipDiag(`cue ${mode} ok after=${Math.round((Date.now() - openedAt.current) / 1000)}s bat=${s.battery ?? '?'}`);
        setTimeout(() => onConfirm?.(), 700); // let "Recording ✓" show
      }
    };
    La367.watch(true).catch(() => {});
    La367.getState().then(check).catch(() => {});
    const sub = La367.addStateListener(check);
    return () => {
      try { sub?.remove(); } catch {}
      La367.watch(false).catch(() => {});
    };
  }, [visible, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const connected = !!st?.connected;
  const ok = connected && (mode === 'start' ? st?.micRecording : !st?.micRecording);
  const status = !connected ? 'Connecting to your clip…' : ok ? copy.done : copy.waiting;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={s.backdrop}>
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 18 }]}>
          <View style={s.handle} />
          <Text style={s.eyebrow}>{copy.eyebrow}</Text>
          <View style={s.row}>
            <Image source={mode === 'start' ? IMG_UP : IMG_DOWN} style={s.clip} contentFit="contain" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.title}>{copy.title}</Text>
              <Text style={s.lead}>
                {mode === 'start'
                  ? 'It’s on the side of the clip. The lesson starts as soon as the clip records.'
                  : 'The lesson ends as soon as the clip stops. Its audio is then collected and checked.'}
              </Text>
            </View>
          </View>
          <View style={[s.status, ok && s.statusOk]}>
            {ok ? <View style={s.dotOk} /> : <ActivityIndicator size="small" color={Dome.fg2} />}
            <Text style={[s.statusT, ok && { color: '#A6D3A5' }]}>
              {status}{connected && st?.battery != null ? `  ·  battery ${st.battery}%` : ''}
            </Text>
          </View>
          <GhostButton label="Cancel" onPress={onCancel} full height={54} style={s.cancel} />
          <TouchableOpacity onPress={() => {
            clipDiag(`cue ${mode} escape after=${Math.round((Date.now() - openedAt.current) / 1000)}s connected=${connected ? 1 : 0} rec=${st?.micRecording ? 1 : 0}`);
            onEscape?.();
          }} style={s.escape} accessibilityRole="button">
            <Text style={s.escapeT}>{(mode === 'start' && escapeLabel) || copy.escape}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    backgroundColor: Dome.glassBottom, borderTopLeftRadius: Dome.radiusCard, borderTopRightRadius: Dome.radiusCard,
    borderWidth: 1, borderBottomWidth: 0, borderColor: Dome.border, paddingHorizontal: 22, paddingTop: 12,
  },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', alignSelf: 'center', marginBottom: 18 },
  eyebrow: { fontFamily: Fonts.medium, fontSize: 13.5, color: Dome.fg2, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  clip: { width: 92, height: 196 },
  title: { fontFamily: Fonts.medium, fontSize: 25, lineHeight: 30, letterSpacing: -0.3, color: Dome.fg1 },
  lead: { fontFamily: Fonts.regular, fontSize: 15.5, lineHeight: 22, color: Dome.fg2, marginTop: 8 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)' },
  statusOk: { backgroundColor: 'rgba(127,183,126,0.15)' },
  dotOk: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#7FB77E' },
  statusT: { flex: 1, fontFamily: Fonts.semiBold, fontSize: 14.5, color: Dome.fg2 },
  cancel: { marginTop: 18 },
  escape: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  escapeT: { fontFamily: Fonts.regular, fontSize: 14.5, color: Dome.fg3 },
});
