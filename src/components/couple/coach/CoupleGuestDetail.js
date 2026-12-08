// Coach ▸ Couple, when the partner is a GUEST (boards DC-Couple-Guest-Detail,
// DC-Couple-Guest-More). Presentational: the caller (CoupleDetailScreen, or the
// dev preview) gives the data — coachAudience.getCoupleGuestDetail — and does
// the writes through onAudience.
//
// Product rule: with a guest partner the coach never sees the couple's focus
// points nor the guest's own points. So this page has no "Couple" and no guest
// section; the practice is the app dancer's own. What it shows: the dancers,
// the points the app dancer isn't sure are theirs ("Waiting for you": the coach
// says who each is for — sending one to the guest or the couple takes it out of
// this view), and the app dancer's own points.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Fonts } from '../../../theme';
import { Dome } from '../../../theme/dome';
import { DomeCard } from '../../dome';
import CoupleSheet from '../CoupleSheet';
import { AudienceChips } from './CoupleValidateView';
import {
  DetailFrame, DetailTop, ReadyArc, Figures, Tile, SectionTitle, Timeline, LessonCard,
} from '../../../screens/coach/StudentDetailScreen';

const RED = '#FF6B5E';
const firstName = (n) => (n || '').trim().split(/\s+/)[0] || n || '';
const objectOf = (role) => (role === 'leader' ? 'him' : role === 'follower' ? 'her' : 'them');
const roleLabel = (role) => (role === 'leader' ? 'Leader' : role === 'follower' ? 'Follower' : null);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function initialsOf(name) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '') + (w[1]?.[0] || '')).toUpperCase() || '?';
}

// "Mon 7 Dec"
function shortDay(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const wd = d.toLocaleDateString('en-GB', { weekday: 'short' });
  const mo = d.toLocaleDateString('en-GB', { month: 'short' });
  return `${wd} ${d.getDate()} ${mo}`;
}

export const unsureLabel = (a) => `${firstName(a?.name)} isn't sure this is for ${objectOf(a?.role)}`;

function ChevronDown() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={Dome.link} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 9l6 6 6-6" />
    </Svg>
  );
}

// ─── Dancers: the app dancer, then the guest (dashed ring) ──────────────────
export function DancersCard({ a, b }) {
  const rows = [
    { key: 'a', name: a?.name, initials: initialsOf(a?.name), sub: roleLabel(a?.role), guest: false },
    {
      key: 'b', name: firstName(b?.name), initials: initialsOf(b?.name), guest: !!b?.guest,
      sub: [roleLabel(b?.role), b?.guest ? 'not on InBetween yet' : null].filter(Boolean).join(' · ') || null,
    },
  ];
  return (
    <DomeCard style={g.cardM} contentStyle={g.listIn}>
      {rows.map((r, i) => (
        <View key={r.key}>
          {i > 0 ? <View style={g.line} /> : null}
          <View style={g.dancer} accessible accessibilityLabel={[r.name, r.guest ? 'guest' : null, r.sub].filter(Boolean).join(', ')}>
            <View style={[g.av, r.guest && g.avGuest]}>
              <Text style={g.avT}>{r.initials}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={g.dTop}>
                <Text style={g.dName} numberOfLines={1}>{r.name}</Text>
                {r.guest ? <Text style={g.dGuest}>guest</Text> : null}
              </View>
              {!!r.sub && <Text style={g.dSub} numberOfLines={1}>{r.sub}</Text>}
            </View>
          </View>
        </View>
      ))}
    </DomeCard>
  );
}

// ─── A point the app dancer isn't sure about: flag · name · cue · Read more · chips
export function WaitingCard({ point, a, b, value, onAudience, onMore }) {
  return (
    <View style={g.waitWrap}>
      <DomeCard tone="cool" contentStyle={g.waitIn}>
        <View style={g.flag}>
          <View style={g.flagDot} />
          <Text style={g.flagT} numberOfLines={1}>{unsureLabel(a)}</Text>
        </View>
        <View style={g.waitText}>
          <Text style={g.wName}>{point.name}</Text>
          {!!point.subtitle && <Text style={g.wCue}>{point.subtitle}</Text>}
          <TouchableOpacity
            style={g.more}
            onPress={onMore}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Read more about ${point.name}`}
          >
            <Text style={g.moreT}>Read more</Text>
            <ChevronDown />
          </TouchableOpacity>
        </View>
        <AudienceChips value={value} onChange={onAudience} a={a} b={b} />
      </DomeCard>
      <View pointerEvents="none" style={g.waitRim} />
    </View>
  );
}

// ─── The app dancer's own points: name, a bar, "x of y" ─────────────────────
export function PointsCard({ rows }) {
  return (
    <DomeCard style={g.cardM} contentStyle={g.listIn}>
      {rows.map((f, i) => {
        const ratio = f.target > 0 ? Math.min(1, (f.done || 0) / f.target) : 0;
        return (
          <View key={f.id || i}>
            {i > 0 ? <View style={g.line} /> : null}
            <View style={g.pt} accessible accessibilityLabel={`${f.name}, ${f.done || 0} of ${f.target || 0}`}>
              <Text style={g.ptName} numberOfLines={2}>{f.name}</Text>
              {f.target > 0 ? (
                <View style={g.ptBarRow}>
                  <View style={g.ptTrack}><View style={[g.ptFill, { width: `${ratio * 100}%` }]} /></View>
                  <Text style={g.ptOf}>{`${f.done || 0} of ${f.target}`}</Text>
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </DomeCard>
  );
}

// ─── "Read more": the lesson, the dance, what the coach said, the drill ─────
export function GuestMoreSheet({ visible, onClose, point, a, b, value, onAudience }) {
  if (!point) return null;
  const lesson = [point.lessonDate ? shortDay(point.lessonDate) : null, point.lessonKind].filter(Boolean).join(' · ');
  const dance = [cap(point.category), point.dance].filter(Boolean).join(' · ');
  return (
    <CoupleSheet visible={visible} onClose={onClose}>
      <View style={g.mFlag}>
        <View style={g.flagDot} />
        <Text style={g.flagT} numberOfLines={1}>{unsureLabel(a)}</Text>
      </View>
      <Text style={g.mTitle} accessibilityRole="header">{point.name}</Text>
      {(lesson || dance) ? (
        <View style={g.mMeta}>
          <View style={g.mCell}>
            <Text style={g.mLabel}>Lesson</Text>
            <Text style={g.mVal} numberOfLines={1}>{lesson || '—'}</Text>
          </View>
          <View style={g.mDiv} />
          <View style={g.mCell}>
            <Text style={g.mLabel}>Dance</Text>
            <Text style={g.mVal} numberOfLines={1}>{dance || '—'}</Text>
          </View>
        </View>
      ) : null}
      {!!(point.context || point.subtitle) && (
        <View style={g.mBlock}>
          <Text style={g.mLabel}>What you said</Text>
          <Text style={g.mBody}>{point.context || point.subtitle}</Text>
        </View>
      )}
      {!!point.drill && (
        <View style={g.mBlock}>
          <Text style={g.mLabel}>Drill</Text>
          <Text style={g.mBody}>{point.drill}</Text>
        </View>
      )}
      <Text style={g.mWho}>Who is it for?</Text>
      <View style={{ alignSelf: 'stretch' }}>
        <AudienceChips value={value} onChange={onAudience} a={a} b={b} />
      </View>
      <TouchableOpacity style={g.close} onPress={onClose} activeOpacity={0.7} accessibilityRole="button">
        <Text style={g.closeT}>Close</Text>
      </TouchableOpacity>
    </CoupleSheet>
  );
}

// ─── The page ────────────────────────────────────────────────────────────────
// detail: coachAudience.getCoupleGuestDetail(); readiness: { percent } | null;
// onAudience(point, audience) → Promise (rejects: the pick is undone).
export default function CoupleGuestDetailView({
  detail, title, initials, styleLabel, readiness, onBack, onTile, onAudience, onLesson,
  initialMoreKey = null,
}) {
  const [picked, setPicked] = useState({}); // point key → audience, while it saves
  const [moreKey, setMoreKey] = useState(initialMoreKey);
  useEffect(() => { setPicked({}); }, [detail]);

  const a = detail?.a;
  const b = detail?.b;
  const waiting = (detail?.waiting || []).filter((p) => !picked[p.key] || picked[p.key] === 'a');
  const morePoint = (detail?.waiting || []).find((p) => p.key === moreKey) || null;
  // The sheet keeps its content while it slides away.
  const lastMore = useRef(null);
  if (morePoint) lastMore.current = morePoint;
  const shownMore = morePoint || lastMore.current;
  const counts = detail?.counts || {};
  const aName = firstName(a?.name);
  const bName = firstName(b?.name);

  const pick = async (point, audience) => {
    setPicked((m) => ({ ...m, [point.key]: audience }));
    if (audience !== 'a') setMoreKey((k) => (k === point.key ? null : k));
    try {
      await onAudience?.(point, audience);
    } catch {
      setPicked((m) => { const n = { ...m }; delete n[point.key]; return n; });
    }
  };

  const lessons = detail?.lessonsCount;
  const sub = [styleLabel || null, lessons != null ? `${lessons} lesson${lessons === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ') || null;
  const percent = readiness?.percent ?? null;
  const practice = detail?.practice || [];
  const minutes = practice.reduce((s, x) => s + (x.durationMinutes || 0), 0);
  const timeline = practice.slice(0, 8).map((x) => ({
    key: x.id,
    label: shortDay(x.completedAt),
    title: x.focusName || 'Practice',
    detail: x.durationMinutes ? `${x.durationMinutes} min` : null,
  }));
  const last = detail?.lastLesson;

  return (
    <>
      <DetailFrame top={<DetailTop onBack={onBack} title={title || `${aName} & ${bName}`} sub={sub} initials={initials || `${aName[0] || ''}${bName[0] || ''}`.toUpperCase()} />}>
        <ReadyArc percent={percent} label={percent == null ? 'no couple lesson logged yet' : 'ready for next private'} />
        <Figures
          left={{ n: practice.length, unit: '×', label: last ? 'since last private' : 'logged' }}
          right={{ n: readiness?.minutesRemaining ?? '—', label: 'minutes left' }}
        />
        <View style={g.tiles}>
          <Tile n={counts.toValidate || 0} label="To validate" alert onPress={() => onTile?.('focus')} />
          <Tile n={counts.questions || 0} label="Questions" onPress={() => onTile?.('questions')} />
          <Tile n={counts.duplicates || 0} label="Duplicates" onPress={() => onTile?.('merge')} />
        </View>

        <SectionTitle title="Dancers" />
        <DancersCard a={a} b={b} />

        {waiting.length > 0 && (
          <>
            <SectionTitle title="Waiting for you" right={String(waiting.length)} />
            <View style={g.stack}>
              {waiting.map((p) => (
                <WaitingCard
                  key={p.key}
                  point={p}
                  a={a}
                  b={b}
                  value={picked[p.key] || null}
                  onAudience={(v) => pick(p, v)}
                  onMore={() => setMoreKey(p.key)}
                />
              ))}
            </View>
          </>
        )}

        {(detail?.dancerPoints || []).length > 0 && (
          <>
            <SectionTitle title={aName} right={String(detail.dancerPoints.length)} />
            <PointsCard rows={detail.dancerPoints} />
          </>
        )}

        {(practice.length > 0 || last) && (
          <>
            <SectionTitle
              title="Practice"
              right={practice.length > 0 ? `${practice.length} session${practice.length === 1 ? '' : 's'}${minutes ? ` · ${minutes} min` : ''}` : null}
            />
            <Timeline items={timeline} />
            {last ? (
              <LessonCard
                label={`${shortDay(last.date)} · last couple lesson`}
                title={last.title || 'Couple lesson'}
                detail={last.corrections ? `${last.corrections} correction${last.corrections === 1 ? '' : 's'}` : null}
                onPress={onLesson ? () => onLesson(last) : undefined}
              />
            ) : null}
          </>
        )}
      </DetailFrame>
      <GuestMoreSheet
        visible={!!morePoint}
        point={shownMore}
        a={a}
        b={b}
        value={shownMore ? picked[shownMore.key] || null : null}
        onAudience={(v) => morePoint && pick(morePoint, v)}
        onClose={() => setMoreKey(null)}
      />
    </>
  );
}

const g = StyleSheet.create({
  cardM: { marginHorizontal: 16 },
  listIn: { paddingVertical: 4 },
  line: { height: 1, marginHorizontal: 20, backgroundColor: 'rgba(255,255,255,0.10)' },
  tiles: { flexDirection: 'row', gap: 10, paddingTop: 20, paddingHorizontal: 16 },
  stack: { gap: 10 },

  // Dancers
  dancer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingLeft: 20, paddingRight: 16 },
  av: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#2A2E39', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  avGuest: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.45)' },
  avT: { fontFamily: Fonts.medium, fontSize: 14, color: Dome.fg1 },
  dName: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  dTop: { flexDirection: 'row', alignItems: 'baseline' },
  dGuest: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, marginLeft: 10 },
  dSub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },

  // Waiting
  waitWrap: { marginHorizontal: 16 },
  waitIn: { paddingTop: 14, paddingBottom: 16, paddingHorizontal: 14, gap: 12 },
  waitRim: { ...StyleSheet.absoluteFillObject, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: 'rgba(255,107,94,0.55)' },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flagDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: RED },
  flagT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: RED },
  waitText: { paddingLeft: 8, paddingRight: 2 },
  wName: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  wCue: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, marginTop: 4 },
  more: { alignSelf: 'flex-start', height: 44, marginLeft: -8, marginBottom: -10, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  moreT: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },

  // Points
  pt: { paddingVertical: 14, paddingHorizontal: 20 },
  ptName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  ptBarRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  ptTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  ptFill: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  ptOf: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  // Read more sheet
  mFlag: { alignSelf: 'flex-start', marginTop: 20, marginLeft: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
  mTitle: { alignSelf: 'flex-start', marginTop: 8, marginLeft: 6, fontFamily: Fonts.medium, fontSize: 24, lineHeight: 29, color: Dome.fg1 },
  mMeta: { alignSelf: 'stretch', marginTop: 16, paddingVertical: 12, paddingHorizontal: 6, flexDirection: 'row', gap: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  mCell: { flex: 1, minWidth: 0, gap: 2 },
  mDiv: { width: 1, backgroundColor: 'rgba(255,255,255,0.12)' },
  mLabel: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  mVal: { fontFamily: Fonts.regular, fontSize: 15.5, lineHeight: 21, color: Dome.fg1 },
  mBlock: { alignSelf: 'stretch', marginTop: 16, paddingHorizontal: 6, gap: 3 },
  mBody: { fontFamily: Fonts.regular, fontSize: 15.5, lineHeight: 22, color: Dome.fg1 },
  mWho: { alignSelf: 'flex-start', marginTop: 20, marginBottom: 8, marginLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  close: { marginTop: 8, marginBottom: -4, height: 44, paddingHorizontal: 20, justifyContent: 'center' }, // the board's sheet ends 36 under it, CoupleSheet's 40
  closeT: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },
});
