// DEV ONLY — pieces without a canvas artboard, on the Dome ground, for review
// screenshots without an account. params.show: 'card' | 'menu' | 'error'.
import React from 'react';
import { View, ScrollView } from 'react-native';
import { DomeBackground, useDomeTop } from '../components/dome';
import CoachCardModal from '../components/CoachCardModal';
import StyleTitle, { StyleMenu } from '../components/StyleTitle';
import RootErrorBoundary from '../components/RootErrorBoundary';
import { Text } from 'react-native';
import { ThinkingLabel, DraftReply } from '../components/dome/AssistantSheet';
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
