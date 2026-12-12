// Adding the judges' marks (CP-S-Marks-Add, -Loading, -Match, -Pick).
//   Add      one link, PDF or photo for the whole competition
//   Loading  the AI reads the document
//   Match    "Is this you?": one confirmation for all categories
//   Pick     the AI hesitates on one category: the dancer picks among look-alikes
// Nothing is saved until the dancer confirms. Wording: "Number 142", never
// "Couple 142" (decision 2026-12-12).
// Lot 2: demonstration only — no document is read, nothing is saved.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Animated, Easing, StyleSheet, AccessibilityInfo } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { DomeScreen, CoupleTone, GoldButton, GhostButton } from '../../components/dome';
import { CpHeader, CpCard, Field, IconLine, TextAction, BottomBar, BAR_SPACE, Lead } from '../../components/competitions/parts';
import { DocIcon, LockIcon, CheckIcon, ClockIcon } from '../../components/competitions/icons';
import { DEMO_DEBRIEF_CATEGORIES, DEMO_NUMBER, DEMO_LOOKALIKES, DEMO_DANCER, DEMO_PARTNER } from '../../components/competitions/demo';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';

const COMP = 'International Championships';
const N = DEMO_DEBRIEF_CATEGORIES.length;

function Frame({ navigation, children, bar }) {
  return (
    <CoupleTone on>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: BAR_SPACE + 10 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <CpHeader title="Add your marks" sub={COMP} onBack={() => navigation?.goBack?.()} />
          {children}
        </ScrollView>
        {bar ? <BottomBar>{bar}</BottomBar> : null}
      </DomeScreen>
    </CoupleTone>
  );
}

export function MarksAddScreen({ navigation }) {
  const [link, setLink] = useState('');
  return (
    <Frame
      navigation={navigation}
      bar={<GoldButton full height={52} label="Find my marks" onPress={() => navigation?.navigate?.('CompetitionMarksLoading')} />}
    >
      <Lead
        top={28}
        title="Where are the results?"
        body={`Paste the link to the results page, or send the PDF. One link covers all ${N} categories. We find your lines and ask you before saving anything.`}
      />
      <View style={m.block}>
        <Field label="Results link" value={link} onChangeText={setLink} placeholder="https://" keyboardType="url" />
        <View style={m.or}>
          <View style={m.orLine} />
          <Text style={m.orTxt}>or</Text>
          <View style={m.orLine} />
        </View>
        <GhostButton full height={52} label="Send a PDF or a photo" icon={<DocIcon size={18} />} onPress={() => navigation?.navigate?.('CompetitionMarksLoading')} />
      </View>
    </Frame>
  );
}

// A ring that turns while the document is read, with the document inside.
function ReadingRing() {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loop;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true }));
      loop.start();
    }).catch(() => {});
    return () => loop?.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const r = 58;
  const len = 2 * Math.PI * r;
  return (
    <View style={m.ring} accessibilityRole="progressbar" accessibilityLabel="Reading the results">
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
        <Svg width={124} height={124} viewBox="0 0 124 124">
          <Circle cx="62" cy="62" r={r} stroke="rgba(255,255,255,0.12)" strokeWidth={4} fill="none" />
          <Circle cx="62" cy="62" r={r} stroke={Dome.gold} strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray={[len * 0.62, len]} />
        </Svg>
      </Animated.View>
      <DocIcon size={30} />
    </View>
  );
}

export function MarksLoadingScreen({ navigation, route }) {
  // Demo: moves on to the match after a moment (`hold` keeps it, for review).
  const hold = !!route?.params?.hold;
  useEffect(() => {
    if (hold) return undefined;
    const t = setTimeout(() => navigation?.replace?.('CompetitionMarksMatch'), 2600);
    return () => clearTimeout(t);
  }, [hold, navigation]);
  const steps = [
    { done: true, label: 'Document opened' },
    { done: true, label: `${N} categories found` },
    { done: false, label: 'Finding your lines' },
  ];
  return (
    <Frame navigation={navigation} bar={<TextAction label="Cancel" onPress={() => navigation?.goBack?.()} />}>
      <View style={m.loading}>
        <ReadingRing />
        <Lead top={40} title="Reading the results" body={`Looking for number ${DEMO_NUMBER} in your ${N} categories. This takes a few seconds.`} />
        <View style={m.steps}>
          {steps.map((s) => (
            <View key={s.label} style={m.step}>
              {s.done ? <CheckIcon /> : <ClockIcon />}
              <Text style={[m.stepTxt, !s.done && { color: Dome.fg2 }]}>{s.label}</Text>
            </View>
          ))}
        </View>
      </View>
    </Frame>
  );
}

export function MarksMatchScreen({ navigation }) {
  const names = `${DEMO_PARTNER.name} & ${DEMO_DANCER.name}`;
  return (
    <Frame
      navigation={navigation}
      bar={(
        <>
          <GoldButton full height={52} label="Yes, save my marks" onPress={() => navigation?.navigate?.('CompetitionMarks')} />
          <TextAction label="Not me, show other lines" onPress={() => navigation?.navigate?.('CompetitionMarksPick')} />
        </>
      )}
    >
      <Lead top={28} title="Is this you?" />
      <CpCard tone="warm" style={{ marginTop: 22 }} contentStyle={m.match} accessibilityLabel={`Number ${DEMO_NUMBER}, ${names}. Found in all ${N} of your categories`}>
        <Text style={m.matchCap}>NUMBER</Text>
        <Text style={m.matchNum} allowFontScaling={false}>{DEMO_NUMBER}</Text>
        <Text style={m.matchNames}>{names}</Text>
        <Text style={m.matchSub}>{`Found in all ${N} of your categories`}</Text>
      </CpCard>
      <IconLine small icon={<LockIcon />} style={m.note}>Nothing is saved until you confirm.</IconLine>
    </Frame>
  );
}

export function MarksPickScreen({ navigation }) {
  const [picked, setPicked] = useState(0);
  const cat = DEMO_DEBRIEF_CATEGORIES[0].name;
  return (
    <Frame
      navigation={navigation}
      bar={(
        <>
          <GoldButton full height={52} label="This is me" onPress={() => navigation?.navigate?.('CompetitionMarks')} />
          <TextAction label="None of these" onPress={() => navigation?.goBack?.()} />
        </>
      )}
    >
      <Lead
        top={28}
        title="Which one is you?"
        body={`In ${cat}, ${DEMO_LOOKALIKES.length} lines could be yours. Your ${N - 1} other categories matched.`}
      />
      <View style={m.picks} accessibilityRole="radiogroup">
        {DEMO_LOOKALIKES.map((l, i) => {
          const on = i === picked;
          return (
            <CpCard
              key={l.number}
              style={{ marginHorizontal: 0 }}
              outline={on ? '#FFFFFF' : null}
              onPress={() => setPicked(i)}
              contentStyle={m.pick}
              accessibilityLabel={`Number ${l.number}, ${l.names}, ${l.result}${on ? ', selected' : ''}`}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={m.pickCap} numberOfLines={2}>{`Number ${l.number} · ${cat}`}</Text>
                <Text style={m.pickNames}>{l.names}</Text>
                <Text style={m.pickRes}>{l.result}</Text>
              </View>
              <View style={[m.radio, on && m.radioOn]}>{on ? <View style={m.radioDot} /> : null}</View>
            </CpCard>
          );
        })}
      </View>
    </Frame>
  );
}

const m = StyleSheet.create({
  block: { paddingTop: 26, paddingHorizontal: Dome.side, gap: 18 },
  or: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  orLine: { flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.13)' },
  orTxt: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg2 },
  loading: { paddingTop: 110, alignItems: 'stretch' },
  ring: { alignSelf: 'center', width: 124, height: 124, alignItems: 'center', justifyContent: 'center' },
  steps: { alignSelf: 'center', marginTop: 26, gap: 12 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },
  match: { alignItems: 'center', paddingVertical: 26, paddingHorizontal: 20 },
  matchCap: { fontFamily: Fonts.regular, fontSize: 13, letterSpacing: 1.5, color: Dome.fg2 },
  matchNum: { marginTop: 4, fontFamily: DomeType.numeric, fontSize: 52, lineHeight: 62, letterSpacing: -2, color: Dome.fg1 },
  matchNames: { marginTop: 6, fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1, textAlign: 'center' },
  matchSub: { marginTop: 6, fontFamily: Fonts.regular, fontSize: 15, color: Dome.link, textAlign: 'center' },
  note: { paddingTop: 16, paddingHorizontal: Dome.textSide, gap: 10 },
  picks: { paddingTop: 22, paddingHorizontal: Dome.side, gap: 12 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 18, paddingLeft: 20, paddingRight: 18 },
  pickCap: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  pickNames: { marginTop: 3, fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  pickRes: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  radio: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderWidth: 2.5, borderColor: '#FFFFFF' },
  radioDot: { width: 13, height: 13, borderRadius: 7, backgroundColor: '#FFFFFF' },
});
