import React, { useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Modal, Pressable, ScrollView, Keyboard, Dimensions,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Fonts } from '../theme';
import { COUNTRIES, countryByIso } from '../utils/phone';

// The onboarding's field look (uppercase label, white 50pt box, gold when
// focused), shared by every screen that asks for a parent's details.
// `dome`: the dark Dome field (DO-Register1) — 13.5pt grey label, a 56pt dark
// well with a light rim and 20pt corners, white text, a dark country menu.

const T = {
  card: '#FFFFFF', ink: '#0A0A0A', ink2: 'rgba(10,10,10,0.65)', ink3: 'rgba(10,10,10,0.42)',
  line2: 'rgba(10,10,10,0.10)', line3: 'rgba(10,10,10,0.14)', gold: '#E8B530',
};
// Dome colours (theme/dome), kept local like T above.
const D = {
  card: '#14171D', fg1: '#FFFFFF', fg2: '#B5B5B5', muted: '#858890',
  well: 'rgba(0,0,0,0.30)', rim: 'rgba(255,255,255,0.16)', line: 'rgba(255,255,255,0.10)', gold: '#F0C24A',
};
const haptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

export function TextField({ label, value, onChange, placeholder, dome = false, ...rest }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={dome && dm.group}>
      <Text style={dome ? dm.lbl : st.lbl}>{label}</Text>
      <View style={dome ? [dm.fieldIn, focus && dm.fieldOn] : [st.fieldIn, focus && st.fieldOn]}>
        {dome ? <DomeInset /> : null}
        <TextInput style={dome ? dm.input : st.input} value={value} onChangeText={onChange} placeholder={placeholder}
          placeholderTextColor={dome ? D.muted : T.ink3} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          {...(dome ? { keyboardAppearance: 'dark', selectionColor: D.gold } : null)} {...rest} />
      </View>
    </View>
  );
}

// CSS `inset 0 1px 2px rgba(0,0,0,0.4)`: a dark lip under the well's top rim.
function DomeInset() {
  return <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)']} style={dm.inset} />;
}

// A mobile number the way people know it: the country code picked from a
// dropdown, the rest typed as dialled at home (07482 552037 or 7482 552037).
const DIAL_MENU_H = 340;
export default function PhoneField({ label, country, onCountry, value, onChange, dome = false }) {
  const [focus, setFocus] = useState(false);
  const [menu, setMenu] = useState(null);   // { x, width, top } in window coordinates
  const box = useRef(null);
  const c = countryByIso(country);

  function openMenu() {
    haptic();
    box.current?.measureInWindow((x, y, w, h) => {
      // Below the field when it fits above the keyboard, otherwise above it.
      const kb = Keyboard.isVisible() ? (Keyboard.metrics()?.height || 0) : 0;
      const room = Dimensions.get('window').height - kb;
      const below = y + h + 6;
      setMenu({ x, width: w, top: below + DIAL_MENU_H <= room ? below : Math.max(56, y - DIAL_MENU_H - 6) });
    });
  }

  const S = dome ? { ...st, ...dm } : st;
  const C = dome ? { ink: D.fg1, ink2: D.fg2, ink3: D.muted } : T;
  return (
    <View style={dome && dm.group}>
      <Text style={S.lbl}>{label}</Text>
      <View ref={box} collapsable={false} style={[S.fieldIn, S.phoneIn, focus && S.fieldOn]}>
        {dome ? <DomeInset /> : null}
        <TouchableOpacity style={S.dial} onPress={openMenu} activeOpacity={0.6} accessibilityRole="button"
          accessibilityLabel={`Country code, ${c.name}, plus ${c.dial}. Change`}>
          <Text style={S.dialFlag}>{c.flag}</Text>
          <Text style={S.dialT}>+{c.dial}</Text>
          <Svg width={10} height={10} viewBox="0 0 10 10">
            <Path d="M2 3.5l3 3 3-3" stroke={C.ink2} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </TouchableOpacity>
        <View style={S.dialSep} />
        <TextInput style={[S.input, S.phoneInput]} value={value} onChangeText={onChange}
          placeholder={c.example} placeholderTextColor={C.ink3} keyboardType="phone-pad"
          textContentType="telephoneNumber" autoComplete="tel-national"
          {...(dome ? { keyboardAppearance: 'dark', selectionColor: D.gold } : null)}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} />
      </View>

      <Modal visible={!!menu} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setMenu(null)}>
        <Pressable style={S.dialBackdrop} onPress={() => setMenu(null)}>
          <View style={[S.dialMenu, { top: menu?.top ?? 0, left: menu?.x ?? 0, width: menu?.width ?? 280 }]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator indicatorStyle={dome ? 'white' : 'default'}>
              {COUNTRIES.map((opt, i) => {
                const on = opt.iso === c.iso;
                return (
                  <TouchableOpacity key={opt.iso} style={[S.dialOpt, i > 0 && S.dialOptLine, on && S.dialOptOn]}
                    activeOpacity={0.6} accessibilityRole="button" accessibilityState={{ selected: on }}
                    onPress={() => { haptic(); setMenu(null); onCountry(opt.iso); }}>
                    <Text style={S.dialFlag}>{opt.flag}</Text>
                    <Text style={S.dialOptName} numberOfLines={1}>{opt.name}</Text>
                    <Text style={S.dialOptCode}>+{opt.dial}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  lbl: { marginBottom: 9, fontFamily: Fonts.medium, fontSize: 10, letterSpacing: 1.4, textTransform: 'uppercase', color: T.ink2 },
  fieldIn: { borderWidth: 1, borderColor: T.line3, borderRadius: 10, backgroundColor: T.card, height: 50, paddingHorizontal: 14, justifyContent: 'center' },
  fieldOn: { borderColor: T.gold },
  input: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink, padding: 0 },
  phoneIn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', paddingLeft: 0 },
  dial: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'stretch', paddingLeft: 14, paddingRight: 10 },
  dialFlag: { fontSize: 17 },
  dialT: { fontFamily: Fonts.medium, fontSize: 15, color: T.ink },
  dialSep: { width: 1, height: 22, backgroundColor: T.line3, marginRight: 12 },
  phoneInput: { flex: 1, alignSelf: 'stretch' },
  dialBackdrop: { flex: 1 },
  dialMenu: {
    position: 'absolute', maxHeight: DIAL_MENU_H, borderRadius: 14, overflow: 'hidden',
    backgroundColor: T.card, borderWidth: 1, borderColor: T.line2,
    shadowColor: '#000', shadowOpacity: 0.16, shadowOffset: { width: 0, height: 10 }, shadowRadius: 24, elevation: 12,
  },
  dialOpt: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  dialOptLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.line2 },
  dialOptOn: { backgroundColor: 'rgba(232,181,48,0.14)' },
  dialOptName: { flex: 1, fontFamily: Fonts.regular, fontSize: 14.5, color: T.ink },
  dialOptCode: { fontFamily: Fonts.medium, fontSize: 14, color: T.ink2 },
});

// The Dome look (DO-Register1's fields); merged over `st` when `dome` is set.
const dm = StyleSheet.create({
  group: { gap: 7 },
  lbl: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 17.25, color: D.fg2, paddingLeft: 6 },
  fieldIn: {
    height: 56, borderRadius: 20, backgroundColor: D.well, borderWidth: 1, borderColor: D.rim,
    paddingHorizontal: 18, justifyContent: 'center', overflow: 'hidden',
  },
  fieldOn: { borderColor: 'rgba(240,194,74,0.7)' },
  inset: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  input: { fontFamily: Fonts.regular, fontSize: 16, color: D.fg1, padding: 0 },
  phoneIn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', paddingLeft: 0 },
  dial: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'stretch', paddingLeft: 18, paddingRight: 10 },
  dialT: { fontFamily: Fonts.regular, fontSize: 16, color: D.fg1 },
  dialSep: { width: 1, height: 24, backgroundColor: D.rim, marginRight: 12 },
  dialMenu: {
    position: 'absolute', maxHeight: DIAL_MENU_H, borderRadius: 20, overflow: 'hidden',
    backgroundColor: D.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)',
    shadowColor: '#000', shadowOpacity: 0.5, shadowOffset: { width: 0, height: 14 }, shadowRadius: 17, elevation: 12,
  },
  dialOptLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: D.line },
  dialOptOn: { backgroundColor: 'rgba(255,255,255,0.06)' },
  dialOptName: { flex: 1, fontFamily: Fonts.regular, fontSize: 15, color: D.fg1 },
  dialOptCode: { fontFamily: Fonts.regular, fontSize: 15, color: D.fg2 },
});
