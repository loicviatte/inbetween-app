import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors, Fonts, Spacing } from '../theme';
import { useProfile } from '../context/ProfileContext';
import { getUser } from '../storage/storage';
import { getNotifications } from '../storage/notificationsStorage';
import { locallyRespondedAttendance } from '../storage/attendanceState';
import { supabase } from '../services/supabase/client';
import AccountSheet from './AccountSheet';
import { useChildPhoneNudge, ChildPhoneBanner, ChildPhoneHeaderIcon } from './ChildPhoneNudge';
import { Glass, GlassIconButton, useDomeTop } from './dome';
import { LinkIcon, SlidersIcon, BellIcon } from './dome/icons';

// A parent's account shows their child's training through the same screens,
// so the header says, on every tab, whose account this is.
export function useIsParentAccount() {
  const [isParent, setIsParent] = useState(false);

  useEffect(() => {
    let alive = true;
    const read = (session) => session?.user?.user_metadata?.account_for === 'child';
    supabase.auth.getSession().then(({ data: { session } }) => { if (alive) setIsParent(read(session)); });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => setIsParent(read(session)));
    return () => { alive = false; sub?.subscription?.unsubscribe(); };
  }, []);

  return isParent;
}

// A square icon button in the header's look (the bell's): `on` inverts it,
// `badge` puts the gold count on its corner.
export function HeaderIconButton({ icon, onPress, on = false, badge = 0, label }) {
  return (
    <TouchableOpacity
      style={[styles.notifBtn, on && styles.iconBtnOn]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
    >
      <Ionicons name={icon} size={18} color={on ? '#FFFFFF' : Colors.black} />
      {badge > 0 && (
        <View style={styles.notifBadge}>
          <Text style={styles.notifBadgeText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// dome: the dark redesign's bar — avatar, the screen's title, then the
// screen's own buttons, Links, Settings and the bell, all round glass buttons.
// The row starts right at the top of its parent; `domeTop` pads it down to
// useDomeTop() (58pt in the designs) for a screen that doesn't do that itself.
export default function TabHeader({ navigation, onProfilePress, editMode = false, center = null, right = null, lead = null, style = null, actions = null, hideChildNudge = false, dome = false, domeTop = false }) {
  const { avatarUri, initials: contextInitials, setInitials } = useProfile();

  const [cachedPhoto, setCachedPhoto] = useState(null);
  const [cachedInitials, setCachedInitials] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const isParent = useIsParentAccount();
  const nudge = useChildPhoneNudge(isParent && !hideChildNudge, navigation);
  const topPad = useDomeTop();

  useEffect(() => {
    let alive = true;
    const iniOf = (n) => (n || '').split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
    async function load() {
      const [photo, name] = await Promise.all([
        AsyncStorage.getItem('@profile_photo'),
        AsyncStorage.getItem('@profile_name'),
      ]);
      if (!alive) return;
      setCachedPhoto(photo || null);
      if (name) { setCachedInitials(iniOf(name)); return; }
      // Nothing cached yet. Until now the name was only ever written by the
      // Stats tab and the account sheet, so on a fresh install every other tab
      // greeted the dancer as "ME" until they happened to open Stats. Fetch it
      // here instead — once, and it fills the same cache for everyone else.
      const me = await getUser().catch(() => null);
      if (!alive || !me?.name) return;
      setCachedInitials(iniOf(me.name));
      setInitials?.(iniOf(me.name));
      AsyncStorage.setItem('@profile_name', me.name).catch(() => {});
    }
    load();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    async function loadUnread() {
      const notifs = await getNotifications();

      // Load DB-persisted attendance responses to avoid false positives after app restart
      let respondedIds = new Set();
      // Duplicates still waiting on the dancer ("Same idea?").
      let openMerges = null;
      try {
        const { supabase: sb } = await import('../services/supabase/client');
        const { data: { session } } = await sb.auth.getSession();
        if (session?.user?.id) {
          const [{ data }, { data: merges }] = await Promise.all([
            sb.from('attendance_responses').select('class_input_id').eq('student_id', session.user.id),
            sb.from('merge_requests').select('id').eq('student_id', session.user.id).eq('status', 'pending_student'),
          ]);
          respondedIds = new Set((data ?? []).map(r => r.class_input_id));
          openMerges = new Set((merges ?? []).map(m => m.id));
        }
      } catch {}

      const count = notifs.filter(n => {
        if (n.type === 'attendance_check' || n.type === 'group_class_attendance') {
          // Only count if not yet responded (check both local Set and DB)
          return !respondedIds.has(n.data?.class_input_id) &&
                 !locallyRespondedAttendance.has(n.data?.class_input_id);
        }
        // Counts while unread and still waiting on a decision (opened = read).
        if (n.type === 'merge_request_student') {
          return !n.read && (openMerges ? openMerges.has(n.data?.merge_request_id) : true);
        }
        return !n.read;
      }).length;
      setUnreadCount(count);
    }
    loadUnread();
    const unsub = navigation?.addListener?.('focus', loadUnread);
    return () => unsub?.();
  }, [navigation]);

  const photoUri = avatarUri || cachedPhoto;
  const initials = contextInitials || cachedInitials || 'ME';

  // The avatar opens the Account sheet (photo, name, email) right where you are.
  const [accountOpen, setAccountOpen] = useState(false);
  function handleProfilePress() {
    if (onProfilePress) {
      onProfilePress();
    } else {
      setAccountOpen(true);
    }
  }

  if (dome) {
    return (
      <View style={domeTop ? { paddingTop: topPad } : null}>
        <View style={[styles.domeRow, style]}>
          <TouchableOpacity
            onPress={handleProfilePress}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`${initials}, account`}
          >
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={styles.domeAvatar} />
            ) : (
              <Glass radius={22} style={styles.domeAvatar}>
                <Text style={styles.domeInitials}>{initials}</Text>
              </Glass>
            )}
          </TouchableOpacity>
          <View style={styles.domeLead}>
            {lead || (isParent ? <Text style={styles.domeParent} numberOfLines={1}>Parent's account</Text> : null)}
          </View>
          {actions}
          {nudge.mode === 'icon' ? <ChildPhoneHeaderIcon nudge={nudge} /> : null}
          <GlassIconButton
            label="Links: your coach and partner"
            iconNode={<LinkIcon />}
            onPress={() => navigation.navigate('PROFILE', { tab: 'links' })}
          />
          <GlassIconButton
            label="Settings"
            iconNode={<SlidersIcon />}
            onPress={() => navigation.navigate('PROFILE', { tab: 'settings' })}
          />
          <GlassIconButton
            label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            iconNode={<BellIcon />}
            badge={unreadCount}
            onPress={() => navigation.navigate('Notifications')}
          />
        </View>
        {nudge.mode === 'banner' ? <ChildPhoneBanner nudge={nudge} style={{ marginTop: 12 }} /> : null}
        <AccountSheet
          dome
          visible={accountOpen}
          onClose={() => setAccountOpen(false)}
          onOpenSettings={() => navigation.navigate('PROFILE', { tab: 'settings' })}
        />
      </View>
    );
  }

  return (
    <View>
    <View style={[styles.header, style]}>
      <TouchableOpacity
        style={styles.notifBtn}
        onPress={() => navigation.navigate('Notifications')}
        activeOpacity={0.7}
        accessibilityLabel={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
      >
        <Ionicons name="notifications-outline" size={19} color={Colors.black} />
        {unreadCount > 0 && (
          <View style={styles.notifBadge}>
            <Text style={styles.notifBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
          </View>
        )}
      </TouchableOpacity>

      {/* A screen's own title, set right after the bell (Train: the style and
          whose training it is — which already says "parent's account"). */}
      {lead ? <View style={styles.lead}>{lead}</View> : null}

      {/* The middle of the row: a screen's own control if it passes one, or —
          on every tab of a parent's account — whose account this is, level with
          the bell and the avatar. */}
      {lead ? null : center ? (
        <View style={styles.center} pointerEvents="box-none">
          {center}
        </View>
      ) : isParent ? (
        <View style={styles.center} pointerEvents="none">
          <View style={styles.parentPill} accessibilityRole="text" accessibilityLabel="Parent's account">
            <Ionicons name="people-outline" size={11} color={PARENT_INK} />
            <Text style={styles.parentText}>Parent's account</Text>
          </View>
        </View>
      ) : null}

      {/* A caller that supplies `right` owns that slot outright — otherwise the
          avatar would still render and land in the middle of the row. */}
      {/* A screen's own buttons, set before the avatar. */}
      {actions ? <View style={styles.actions}>{actions}</View> : null}

      {/* A parent who put the phone banner away keeps a way back to it. */}
      {nudge.mode === 'icon' ? <ChildPhoneHeaderIcon nudge={nudge} /> : null}

      {right || (editMode ? (
        <TouchableOpacity
          onPress={handleProfilePress}
          activeOpacity={0.7}
          style={styles.editPill}
          hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
        >
          <Text style={styles.editLabel}>Edit</Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity style={styles.avatar} onPress={handleProfilePress} activeOpacity={0.8}>
          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.avatarPhoto} />
          ) : (
            <LinearGradient colors={['#F6D27A', '#E8B530']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatarFill}>
              <Text style={styles.avatarText}>{initials}</Text>
            </LinearGradient>
          )}
        </TouchableOpacity>
      ))}
    </View>

    {/* Sits 12pt under the header row whatever bottom padding a screen gives the
        header (Train and Lessons: none; Stats: its fade). */}
    {nudge.mode === 'banner' ? (
      <ChildPhoneBanner nudge={nudge}
        style={{ marginTop: Math.max(0, 12 - (StyleSheet.flatten([styles.header, style])?.paddingBottom ?? 12)) }} />
    ) : null}

    {/* From the avatar the sheet also offers Settings and Log out. */}
    <AccountSheet
      visible={accountOpen}
      onClose={() => setAccountOpen(false)}
      onOpenSettings={() => navigation.navigate('PROFILE', { tab: 'settings' })}
    />
    </View>
  );
}

// ≥5.2:1 on the pill's tint over any of the app's light grounds
const PARENT_INK = '#7A5710';

const styles = StyleSheet.create({
  domeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, height: 44 },
  domeAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  domeInitials: { fontFamily: Fonts.medium, fontSize: 14, color: '#FFFFFF', transform: [{ translateY: 1.3 }] },
  domeLead: { flex: 1, minWidth: 0, justifyContent: 'center' },
  domeParent: { fontFamily: Fonts.medium, fontSize: 16, color: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.side,
    paddingTop: 16,
    paddingBottom: 12,
  },
  center: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0A0A0A',
    shadowOpacity: 0.07,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 1,
  },
  // Sits on the bell's corner with a ring in the page colour.
  notifBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#E8B530',
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#F2F0EB',
    minWidth: 19,
    height: 19,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  notifBadgeText: {
    fontFamily: Fonts.bold,
    fontSize: 9.5,
    color: '#0A0A0A',
  },
  iconBtnOn: {
    backgroundColor: '#0A0A0A',
    shadowOpacity: 0,
    elevation: 0,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginRight: 9,
  },
  lead: {
    flex: 1,
    minWidth: 0,
    marginLeft: 11,
    marginRight: 11,
  },
  parentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingVertical: 4,
    paddingHorizontal: 9,
    backgroundColor: 'rgba(232,181,48,0.18)',
  },
  parentText: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    letterSpacing: 0.1,
    color: PARENT_INK,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E8B530',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarFill: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: Fonts.bold,
    fontSize: 12.5,
    color: '#0A0A0A',
  },
  avatarPhoto: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  editPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: 'rgba(255,255,255,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(10,10,10,0.09)',
    borderRadius: 999,
  },
  editLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: 'rgba(10,10,10,0.72)',
    letterSpacing: 0.4,
  },
});
