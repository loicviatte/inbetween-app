import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { DomeCard, GoldButton } from '../dome';

const GOLD = Dome.gold;

function formatRecipients(names) {
  if (!names || names.length === 0) return 'your student';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
  return `all ${names.length} students`;
}

export default function ApproveConfirmSheet({ fp, onConfirm, onCancel }) {
  const [busy, setBusy] = useState(false);
  const names = fp?._studentNames || [];
  const recipientLabel = fp?._isGroup ? 'Your students' : formatRecipients(names);

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      // Parent unmounts the modal on success; only reset if still mounted.
      setBusy(false);
    }
  };

  return (
    <Pressable style={s.backdrop} onPress={busy ? undefined : onCancel}>
      <Pressable onPress={() => { /* swallow */ }}>
      <DomeCard tone="warm" contentStyle={s.card}>

        <View style={s.iconWrap}>
          <Ionicons name="paper-plane-outline" size={22} color={GOLD} />
        </View>

        <Text style={s.title}>Ready to publish?</Text>
        <Text style={s.body}>
          <Text style={s.bodyName}>{recipientLabel}</Text>
          <Text> will see this focus point and start working on it. Are you done editing?</Text>
        </Text>

        {busy ? (
          <View style={[s.primaryBtn, { opacity: 0.7 }]}>
            <ActivityIndicator size="small" color={Dome.onGold} />
          </View>
        ) : (
          <GoldButton
            label="Yes, send it"
            icon={<Ionicons name="paper-plane" size={15} color={Dome.onGold} />}
            onPress={handleConfirm}
            full
          />
        )}

        <TouchableOpacity
          style={s.secondaryBtn}
          onPress={onCancel}
          activeOpacity={0.7}
          disabled={busy}
        >
          <Text style={s.secondaryBtnText}>Keep editing</Text>
        </TouchableOpacity>
      </DomeCard>
      </Pressable>
    </Pressable>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(3,5,9,0.66)', justifyContent: 'center', paddingHorizontal: 16 },
  card: { paddingHorizontal: 23, paddingTop: 25, paddingBottom: 9 },
  iconWrap: {
    alignSelf: 'center', width: 48, height: 48, borderRadius: 24, backgroundColor: Dome.goldWash,
    borderWidth: 1, borderColor: 'rgba(240,194,74,0.30)', alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  title: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1, textAlign: 'center', marginBottom: 8 },
  body: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, textAlign: 'center', marginBottom: 22 },
  bodyName: { fontFamily: Fonts.medium, color: GOLD },
  primaryBtn: { height: 48, borderRadius: 24, backgroundColor: Dome.gold, alignItems: 'center', justifyContent: 'center' },
  secondaryBtn: { alignItems: 'center', justifyContent: 'center', height: 48, marginTop: 4 },
  secondaryBtnText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
});
