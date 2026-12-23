import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useNavigation } from '@react-navigation/native';
import { Fonts } from '../theme';
import { useCoachData } from '../context/CoachDataContext';
import DjiSetupBanner from './DjiSetupBanner';
import DjiSyncPill from './DjiSyncPill';
import StyleTitle from './StyleTitle';
import { HomeClipChip } from './ClipChip';
import AccountSheet from './AccountSheet';
import { useDjiSync } from '../context/DjiSyncContext';
import { logOutCoachWithChecks } from '../services/logout';
import { useCoachTabView } from '../context/CoachTabView';
import { Glass, GlassIconButton } from './dome';
import { LinkIcon, SlidersIcon, BellIcon } from './dome/icons';

const CLASS_STYLES = [
  { key: 'all', label: 'All lessons' },
  { key: 'latin', label: 'Latin' },
  { key: 'ballroom', label: 'Ballroom' },
];

// The coach tabs' top bar (Dome redesign, artboard DT-TopBars "Coach · Home /
// Lessons"): the account avatar, the style the numbers are for ("Ballroom ▾", a
// menu when the coach teaches both), then settings and the bell. A 44pt row; the
// navigator puts it at useDomeTop().
// mode 'group': Home and Students — the coach's style filter.
// mode 'classes': the Lessons tab — its own style pick (with "All lessons").
// links: the Students tab keeps its link button (invite code, coach card).
// clip: Home is the selected tab — shows the LA367 clip chip (battery) there.
export default function CoachTabHeader({ mode = null, links = false, clip = false }) {
  const navigation = useNavigation();
  const { user, unreadCount, styleFilter, setStyleFilter, canSwitchStyle, refresh } = useCoachData();
  const djiPhase = useDjiSync()?.phase;
  // The avatar opens Account (photo, name, email) with Settings and Log out, as for a student.
  const [accountOpen, setAccountOpen] = useState(false);
  const tabView = useCoachTabView();
  const initial = user?.name ? user.name.trim()[0]?.toUpperCase() || 'C' : 'C';
  const classesLabel = tabView.classesStyle === 'latin' ? 'Latin' : tabView.classesStyle === 'ballroom' ? 'Ballroom' : 'Lessons';

  return (
    <View style={styles.row}>
      <TouchableOpacity
        onPress={() => setAccountOpen(true)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Account"
      >
        {user?.avatar_url ? (
          <Image source={{ uri: user.avatar_url }} style={styles.avatar} />
        ) : (
          <Glass radius={22} style={styles.avatar}>
            <Text style={styles.initial}>{initial}</Text>
          </Glass>
        )}
      </TouchableOpacity>

      <View style={styles.lead}>
        {mode === 'group' && (
          <StyleTitle
            dark
            label={styleFilter === 'ballroom' ? 'Ballroom' : 'Latin'}
            category={styleFilter}
            canSwitch={canSwitchStyle}
            onSelect={setStyleFilter}
          />
        )}
        {mode === 'classes' && (
          <StyleTitle
            dark
            label={classesLabel}
            category={tabView.classesStyle}
            canSwitch={canSwitchStyle}
            options={CLASS_STYLES}
            onSelect={tabView.setClassesStyle}
          />
        )}
      </View>

      {/* The one-time mic setup flow: nothing of it shows here (that step lives
          on Home's main button); mounted here so any coach tab can open it. */}
      <DjiSetupBanner />

      {/* Sync-status pill (mic folder set up): files waiting / syncing / synced /
          error; tap opens the full-screen flow. Hides itself when idle. */}
      <DjiSyncPill />

      {/* LA367 clip: glyph + battery (DT-ClipChip), between the style and Settings
          as on DC-CoachHome. Renders nothing unless a clip is paired. */}
      <HomeClipChip active={clip} />

      {links && (
        tabView.linksOpen ? (
          <TouchableOpacity
            onPress={() => tabView.setLinksOpen(false)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Links: your invite code and coach card"
            accessibilityState={{ selected: true }}
            style={[styles.avatar, styles.on]}
          >
            <LinkIcon color="#000000" />
          </TouchableOpacity>
        ) : (
          <GlassIconButton
            label="Links: your invite code and coach card"
            iconNode={<LinkIcon />}
            onPress={() => tabView.setLinksOpen(true)}
          />
        )
      )}
      <GlassIconButton
        label="Settings"
        iconNode={<SlidersIcon />}
        onPress={() => navigation.navigate('CoachSettings')}
      />
      <GlassIconButton
        label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        iconNode={<BellIcon size={20} />}
        badge={unreadCount}
        onPress={() => navigation.navigate('Notifications')}
      />

      <AccountSheet
        dome
        visible={accountOpen}
        onClose={() => { setAccountOpen(false); refresh(); }}
        onSaved={() => refresh()}
        onOpenSettings={() => navigation.navigate('CoachSettings')}
        onLogout={() => logOutCoachWithChecks({ djiUploading: djiPhase === 'syncing' })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, height: 44 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: Fonts.medium, fontSize: 15, color: '#FFFFFF', transform: [{ translateY: 1.3 }] },
  // StyleTitle's dark title carries a +2 nudge made for the student bar's two
  // lines; this one-line bar sits it back on the design's centre.
  lead: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', transform: [{ translateY: -2 }] },
  // Links open: the button turns white, like a selected tab.
  on: { backgroundColor: '#FFFFFF' },
});
