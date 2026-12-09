// DEV ONLY — pieces without a canvas artboard, on the Dome ground, for review
// screenshots without an account. params.show: 'card' | 'menu' | 'error'.
import React from 'react';
import { View, ScrollView } from 'react-native';
import { DomeBackground, useDomeTop } from '../components/dome';
import CoachCardModal from '../components/CoachCardModal';
import StyleTitle, { StyleMenu } from '../components/StyleTitle';
import RootErrorBoundary from '../components/RootErrorBoundary';
import { Text } from 'react-native';
import { ThinkingLabel, DraftReply, ActionCard, buildAction } from '../components/dome/AssistantSheet';
import { ScrollView as DevScroll } from 'react-native';
import { Fonts } from '../theme';

function Thrower() { throw new Error('preview'); }

export default function DevPieces({ route }) {
  const top = useDomeTop();
  const show = route?.params?.show || 'card';
  if (show === 'shimmer') {
    return (
      <View style={{ flex: 1, backgroundColor: '#05070b', paddingTop: top + 80, paddingHorizontal: 22 }}>
        <DomeBackground />
        <Text style={{ fontFamily: Fonts.regular, fontSize: 17, lineHeight: 25, color: '#fff', marginBottom: 18 }}>Remind me what Marius said</Text>
        <ThinkingLabel style={{ fontFamily: Fonts.regular, fontSize: 15, color: '#b5b5b5' }} />
      </View>
    );
  }
  if (show === 'actions') {
    const targets = {
      F1: { type: 'focus', id: 'f1', studentId: 's1', studentName: 'Nina Farrow', name: 'Stay Left', subtitle: 'Remain on your partner’s left side throughout the pivot.' },
      F2: { type: 'focus', id: 'f2', studentId: 's1', studentName: 'Nina Farrow', name: 'Knee Bounce', subtitle: 'Keep the bounce alive in the knees.' },
      F3: { type: 'focus', id: 'f3', studentId: 's1', studentName: 'Nina Farrow', name: 'Hip Settle', subtitle: '' },
    };
    const cards = [
      buildAction({ verb: 'approve', ref: 'F1', body: '' }, targets),
      buildAction({ verb: 'edit', ref: 'F2', body: '{"name":"Knee-driven bounce","subtitle":"The bounce starts in the knees, never the hip."}' }, targets),
      buildAction({ verb: 'reject', ref: 'F3', body: 'Already covered in Rib Cage Travel.' }, targets),
    ];
    return (
      <View style={{ flex: 1, backgroundColor: '#05070b' }}>
        <DomeBackground />
        <DevScroll contentContainerStyle={{ paddingTop: top + 20, paddingHorizontal: 16, gap: 14, paddingBottom: 60 }}>
          {cards.map((c, i) => <ActionCard key={i} action={c} onConfirm={() => {}} onDiscard={() => {}} />)}
          <ActionCard action={{ ...cards[0], state: 'done' }} onConfirm={() => {}} onDiscard={() => {}} />
        </DevScroll>
      </View>
    );
  }
  if (show === 'draft' || show === 'draft-sent') {
    return (
      <View style={{ flex: 1, backgroundColor: '#05070b', paddingTop: top + 60, paddingHorizontal: 16 }}>
        <DomeBackground />
        <Text style={{ fontFamily: Fonts.regular, fontSize: 17, lineHeight: 25, color: '#fff', alignSelf: 'flex-end', marginBottom: 18 }}>Tell Nina to keep the bounce in her knees</Text>
        <Text style={{ fontFamily: Fonts.regular, fontSize: 17, lineHeight: 25, color: '#fff', marginBottom: 12 }}>Here is a reply for Nina. Want me to send it to her?</Text>
        <DraftReply
          draft={{ ref: 'Q1', studentName: 'Nina Farrow', question: 'Should the bounce be the same on the slow counts?', text: 'Yes, keep it on every count, slow ones too. It comes from the knees, so on the slow counts let them release a little longer instead of stopping.', state: show === 'draft-sent' ? 'sent' : 'draft' }}
          onSend={() => {}}
          onDiscard={() => {}}
        />
      </View>
    );
  }
  if (show === 'error') return <RootErrorBoundary><Thrower /></RootErrorBoundary>;
  if (show === 'card') {
    return (
      <CoachCardModal
        visible
        onClose={() => {}}
        name="Marius Balan"
        card={{
          credential: 'Latin coach · 15 years',
          essence: 'Clean technique first, then the music carries you.',
          style_words: ['Precise', 'Warm', 'Demanding'],
          teaches: ['Cha Cha', 'Samba', 'Rumba', 'Jive'],
          works_with: ['Youth', 'Amateur couples'],
          my_method: 'One correction at a time, drilled until it holds under the music.',
          best_for: ['Compete', 'Fix your basics'],
        }}
        observed={{ lessons: 6, students: 4, categories: [{ name: 'Technicality', count: 9 }, { name: 'Musicality', count: 5 }, { name: 'Partnering', count: 3 }], dances: [{ name: 'Rumba' }, { name: 'Cha Cha' }] }}
      />
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <DomeBackground />
      <ScrollView contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16 }}>
        <StyleTitle label="Latin" sub="Alexandra" category="latin" canSwitch dark onSelect={() => {}} />
      </ScrollView>
      <StyleMenu at={{ x: 70, y: top + 48 }} value="latin" onSelect={() => {}} onClose={() => {}} />
    </View>
  );
}
