// Shared password input for the auth / onboarding screens: the cream + gold
// field look plus a show/hide eye toggle. Forwards a ref to the underlying
// TextInput so callers can wire keyboard "next/done" focus flow.
// `dome`: the dark Dome field (DO-Login) — a dark well with a light rim.

import React, { useState, forwardRef } from 'react';
import { View, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle } from 'react-native-svg';
import { Fonts, Onboard } from '../theme';

// The eye drawn in DO-Login (stroke #b5b5b5, 1.8); "off" adds the slash.
function Eye({ off }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#B5B5B5" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <Circle cx="12" cy="12" r="3" />
      {off ? <Path d="M4 4l16 16" /> : null}
    </Svg>
  );
}

const PasswordField = forwardRef(function PasswordField(
  {
    value,
    onChangeText,
    placeholder = 'Password',
    returnKeyType = 'done',
    onSubmitEditing,
    autoComplete = 'password',
    textContentType = 'password',
    dome = false,
  },
  ref
) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={dome ? styles.domeWrap : styles.wrap}>
      {dome ? (
        // CSS `inset 0 1px 2px rgba(0,0,0,0.4)`: a dark lip under the top rim.
        <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)']} style={styles.domeInset} />
      ) : null}
      <TextInput
        ref={ref}
        style={dome ? styles.domeInput : styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={dome ? '#858890' : Onboard.ink3}
        keyboardAppearance={dome ? 'dark' : undefined}
        selectionColor={dome ? '#F0C24A' : undefined}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        textContentType={textContentType}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
      />
      <TouchableOpacity
        onPress={() => setVisible((v) => !v)}
        hitSlop={dome ? 12 : 10}
        style={dome ? styles.domeEye : styles.eye}
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide password' : 'Show password'}
      >
        {dome ? (
          <Eye off={visible} />
        ) : (
          <Ionicons
            name={visible ? 'eye-off-outline' : 'eye-outline'}
            size={18}
            color={Onboard.ink3}
          />
        )}
      </TouchableOpacity>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Onboard.card,
    borderWidth: 1,
    borderColor: Onboard.line,
    borderRadius: 13,
    paddingHorizontal: 14,
  },
  input: {
    flex: 1,
    paddingVertical: 13,
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Onboard.ink,
  },
  eye: { paddingLeft: 10 },

  domeWrap: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.30)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 20,
    paddingLeft: 18,
    paddingRight: 18,
    overflow: 'hidden',
  },
  domeInset: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  domeInput: {
    flex: 1,
    height: 54,
    paddingVertical: 0,
    fontFamily: Fonts.regular,
    fontSize: 16,
    color: '#FFFFFF',
  },
  domeEye: { marginLeft: 10 },
});

export default PasswordField;
