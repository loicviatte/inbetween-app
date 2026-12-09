import React from 'react';
import { View, Text, StyleSheet, Modal, ScrollView } from 'react-native';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeBackground, GlassIconButton, useDomeTop } from './dome';
import { ChevronLeft } from './dome/icons';
import CoachCard from './CoachCard';

// The coach card the coach built during onboarding, exactly as a student reads it.
// `card` is the coach_cards row; `observed` what their captured lessons unlock.
// A full Dome page (ground, back button, title) rising over the Links view.
export default function CoachCardModal({ visible, onClose, name, card, observed }) {
  const top = useDomeTop();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={cc.page}>
        <DomeBackground />
        <View style={{ flex: 1, paddingTop: top }}>
          <View style={cc.topRow}>
            <GlassIconButton label="Close" iconNode={<ChevronLeft />} onPress={onClose} />
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={cc.list}>
            <Text style={cc.h1}>Your coach card</Text>
            <Text style={cc.sub}>Exactly as a student reads it.</Text>
            <CoachCard card={{
              name,
              credential: card?.credential,
              essence: card?.essence,
              styleWords: card?.style_words,
              teaches: card?.teaches,
              worksWith: card?.works_with,
              howITeach: card?.how_i_teach,
              myMethod: card?.my_method,
              alloc: card?.alloc,
              bestFor: card?.best_for,
            }} observed={observed} />
            <Text style={cc.note}>
              The public page is not live yet — the link is reserved for you.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const cc = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  topRow: { height: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  list: { paddingHorizontal: 16, paddingBottom: 44 },
  h1: { paddingTop: 26, paddingHorizontal: 6, fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.4, color: Dome.fg1 },
  sub: { marginTop: 10, marginBottom: 22, paddingHorizontal: 6, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2 },
  note: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2, textAlign: 'center', marginTop: 16 },
});
