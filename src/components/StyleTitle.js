import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fonts } from '../theme';
import Svg, { Path } from 'react-native-svg';
import { Caret } from './dome/icons';
import { Glass } from './dome';
import { Dome } from '../theme/dome';

// The title set after the bell in a tab header (Train, Stats): the dance style —
// a menu to switch it when the dancer does both — and, underneath, whose
// training it is.
const INK = '#0A0A0A';
const INK_2 = 'rgba(10,10,10,0.65)';

const STYLES = [
  { key: 'latin', label: 'Latin' },
  { key: 'ballroom', label: 'Ballroom' },
];

// options: the menu's choices, Latin and Ballroom unless a screen offers others.
// dark: the Dome redesign (white title, grey name, a small solid caret).
export default function StyleTitle({ label, category, canSwitch, disabled, sub, onSelect, options = STYLES, dark = false }) {
  const btnRef = useRef(null);
  const [menu, setMenu] = useState(null); // { x, y } in window coordinates, or null

  // The menu opens right under the title, wherever the header puts it.
  function openMenu() {
    btnRef.current?.measureInWindow((x, y, w, h) => setMenu({ x, y: y + h + 8 }));
  }

  const title = (
    <View style={st.row}>
      <Text style={[st.title, dark && st.titleDark]} numberOfLines={1}>{label}</Text>
      {canSwitch ? (dark
        ? <Caret size={9} color="#FFFFFF" />
        : <Ionicons name="chevron-down" size={13} color={INK} style={st.chev} />) : null}
    </View>
  );

  return (
    <View style={[st.wrap, dark && st.wrapDark]}>
      {canSwitch ? (
        <TouchableOpacity
          ref={btnRef}
          onPress={openMenu}
          disabled={disabled}
          activeOpacity={0.6}
          style={[st.btn, disabled && { opacity: 0.4 }]}
          hitSlop={{ top: 8, bottom: 8, right: 16 }}
          accessibilityRole="button"
          accessibilityLabel={`${label}. Change style`}
        >
          {title}
        </TouchableOpacity>
      ) : title}
      {sub ? <Text style={[st.sub, dark && st.subDark]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{sub}</Text> : null}

      <StyleMenu
        at={menu}
        options={options}
        value={category}
        onSelect={onSelect}
        onClose={() => setMenu(null)}
      />
    </View>
  );
}

// The dark menu of styles, under whatever opened it. `at` is where its top-left
// corner goes in window coordinates; it is kept on screen, so a button at the
// right edge can pass its own right edge minus MENU_W.
export const MENU_W = 220;
export function StyleMenu({ at, options = STYLES, value, onSelect, onClose }) {
  const { width } = useWindowDimensions();
  const left = at ? Math.max(12, Math.min(at.x, width - MENU_W - 12)) : 0;
  return (
    <Modal
      visible={!!at}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable style={st.backdrop} onPress={onClose}>
        <Glass radius={20} style={[st.sheet, { top: at?.y ?? 0, left }]}>
          {options.map((opt, i) => (
            <TouchableOpacity
              key={opt.key}
              style={[st.option, i > 0 && st.optionDivider]}
              activeOpacity={0.65}
              onPress={() => { onClose(); if (opt.key !== value) onSelect?.(opt.key); }}
            >
              <Text style={st.optionLabel}>{opt.label}</Text>
              {opt.key === value ? (
                <Svg width={18} height={18} viewBox="0 0 24 24" style={st.check}>
                  <Path d="M5 13l4 4 10-10" stroke={Dome.gold} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </Svg>
              ) : null}
            </TouchableOpacity>
          ))}
        </Glass>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, minWidth: 0 },
  btn: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontFamily: Fonts.semiBold, fontSize: 17, letterSpacing: -0.34, color: INK, flexShrink: 1 },
  chev: { marginTop: 1 },
  // iOS sets Outfit ~2pt higher in these line boxes than the design's CSS does.
  wrapDark: { transform: [{ translateY: 2 }] },
  titleDark: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, letterSpacing: 0, color: Dome.fg1 },
  subDark: { fontSize: 13, lineHeight: 16, color: Dome.fg2, marginTop: 0 },
  sub: { fontFamily: Fonts.regular, fontSize: 11.5, color: INK_2, marginTop: 1 },

  backdrop: { flex: 1, backgroundColor: 'transparent' },
  // A Dome glass menu (gradient, rim, top light) with a deep drop shadow.
  sheet: {
    position: 'absolute',
    minWidth: MENU_W,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowOffset: { width: 0, height: 14 },
    shadowRadius: 17,
    elevation: 14,
  },
  option: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, height: 50, minWidth: MENU_W },
  optionDivider: { borderTopWidth: 1, borderTopColor: Dome.hairline, marginHorizontal: 0 },
  optionLabel: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1, flex: 1 },
  check: { marginLeft: 12 },
});
