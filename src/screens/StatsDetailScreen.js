// ─── Stats detail ────────────────────────────────────────────────────────────
// One screen, six subjects. Each drill-down opens on the SAME number the card
// carried — the card is the promise, this is the payoff — then a meter filled to
// this screen's own percentage, a note, and the sentence that interprets it.
//
// The bundle arrives in route params, already fetched by the dashboard, so the
// detail can never disagree with the card that opened it.
import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Pressable, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, LinearGradient as SvgGradient, Stop, Line, Circle, Path, Text as SvgText } from 'react-native-svg';
import { Fonts } from '../theme';
import { Dome, DomeType } from '../theme/dome';
import { DomeScreen, DomeCard, BackPill } from '../components/dome';
import { ArrowUpRight } from '../components/dome/icons';
import { openFocusSession } from '../utils/openFocusSession';

// Gold and white fills, as drawn in the Dome stats designs.
const GOLD_BAR = ['rgba(232,181,48,0.10)', Dome.gold, Dome.goldSoft];
const GOLD_BAR_AT = [0, 0.6, 1];
const WHITE_BAR = ['rgba(255,255,255,0.05)', 'rgba(255,255,255,0.6)'];
const WHITE_BAR_DANCE = ['rgba(255,255,255,0.05)', 'rgba(255,255,255,0.65)'];
const GOLD_PIP = [Dome.gold, Dome.goldSoft];
const H = { start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 } };
const RAIL = 'rgba(255,255,255,0.12)';
const IDLE = 'rgba(255,255,255,0.20)';
const DOT_BG = '#12151c';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
const weekLabel = (iso) => {
  const a = new Date(iso);
  const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6);
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} ${MONTHS[b.getMonth()]}`
    : `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
};

// The thin gold line under the hero, filled to this screen's own percentage.
function Meter({ percent }) {
  const p = Math.max(0, Math.min(100, percent || 0));
  return (
    <View style={s.meter}>
      {p > 0 && (
        <LinearGradient colors={GOLD_BAR} locations={GOLD_BAR_AT} {...H} style={[s.meterFill, { width: `${p}%` }]} />
      )}
    </View>
  );
}

// A horizontal 2pt track, gold when it carries a met goal / the leader, white otherwise.
function Track({ percent, gold, white = WHITE_BAR }) {
  const p = Math.max(0, Math.min(100, percent || 0));
  return (
    <View style={s.track}>
      {p > 0 && (
        <LinearGradient
          colors={gold ? GOLD_BAR : white}
          locations={gold ? GOLD_BAR_AT : undefined}
          {...H}
          style={[s.trackFill, { width: `${p}%` }]}
        />
      )}
    </View>
  );
}

function SecHead({ title, side }) {
  return (
    <View style={s.chead}>
      <Text style={s.h2}>{title}</Text>
      {!!side && <Text style={s.side}>{side}</Text>}
    </View>
  );
}

// A titled list card: the title sits above the card, as in the designs.
function Card({ title, side, children, tone = 'cool', contentStyle }) {
  return (
    <>
      {!!title && <SecHead title={title} side={side} />}
      <DomeCard tone={tone} style={s.card} contentStyle={contentStyle || s.list}>
        {children}
      </DomeCard>
    </>
  );
}

function Sep() {
  return <View style={s.sep} />;
}

function Go() {
  return (
    <View style={s.go}>
      <ArrowUpRight size={12} color={Dome.fg1} />
    </View>
  );
}

// "What is …?" — what the number means, at the foot of every detail, so the
// screen opens on the number itself rather than on a definition.
function About({ q, paras }) {
  return (
    <View style={s.about}>
      <LinearGradient colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0.06)']} style={s.aboutRail} />
      <View style={s.aboutBody}>
        <Text style={s.aboutQ}>{q}</Text>
        {paras.map((p, i) => <Text key={i} style={[s.aboutP, i > 0 && s.aboutPNext]}>{p}</Text>)}
      </View>
    </View>
  );
}

function Row({ label, value, sub, first, big }) {
  return (
    <>
      {!first && <Sep />}
      <View style={s.lrow}>
        <Text style={s.ll}>{label}</Text>
        <View style={s.lr}>
          <Text style={[s.lv, big && s.lvBig]}>{value}</Text>
          {!!sub && <Text style={s.ls}>{sub}</Text>}
        </View>
      </View>
    </>
  );
}

function LessonRow({ l, first, navigation }) {
  return (
    <>
      {!first && <Sep />}
      <TouchableOpacity
        style={s.lzrow}
        activeOpacity={0.7}
        disabled={!l.id}
        accessibilityRole="button"
        accessibilityLabel={`${l.title || 'Untitled lesson'}, ${fmt(l.date)}. Opens the lesson.`}
        onPress={() => l.id && navigation.navigate('ClassDetail', { inputId: l.id })}
      >
        <Text style={s.lzd}>{fmt(l.date)}</Text>
        <View style={s.lzt}>
          <Text style={s.lzTitle}>{l.title || 'Untitled lesson'}</Text>
          {!!l.dance && <Text style={s.lzSub}>{l.dance}</Text>}
        </View>
        {!!l.id && <Go />}
      </TouchableOpacity>
    </>
  );
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ─── One week, from the inside ───────────────────────────────────────────────
// The chart can only say how many minutes a week holds. This says what they
// were made of — which days carried them, which focus points got the work, and
// whether a lesson landed in the middle of it.
function WeekCard({ week, goal, navigation, coupleId }) {
  if (!week) return null;
  const { dayMinutes = [], dayIndex = 6, minutes = 0, sessions = 0, isCurrent } = week;
  const focusDone = week.focusDone || [];
  const lessons = week.lessons || [];
  const busiest = Math.max(1, ...dayMinutes);
  const short = Math.max(0, goal - minutes);

  return (
    <>
      <SecHead title="Minutes trained per day" />
      <DomeCard tone="warm" style={s.card} contentStyle={s.weekIn}>
        <View style={s.days}>
          {DAYS.map((name, i) => {
            const m = dayMinutes[i] || 0;
            const ahead = i > dayIndex;              // the week has not reached this day
            return (
              <View key={name} style={s.day}>
                <Text style={s.dayMin}>{m > 0 ? m : ' '}</Text>
                <View style={s.dayTrack}>
                  {m > 0 ? (
                    <LinearGradient
                      colors={[Dome.goldSoft, 'rgba(240,194,74,0.08)']}
                      style={[s.dayFill, { height: Math.round(6 + (44 * m) / busiest) }]}
                    />
                  ) : (
                    <View style={[s.dayDot, ahead && s.dayDotAhead]} />
                  )}
                </View>
                <Text style={[s.dayName, i === dayIndex && isCurrent && s.dayNameNow]}>{name}</Text>
              </View>
            );
          })}
        </View>

        <View style={s.weekFoot}>
          {minutes === 0 ? (
            <Text style={s.weekFootTxt}>
              {isCurrent ? 'Nothing logged yet this week.' : 'Nothing logged this week.'}
            </Text>
          ) : (
            <>
              <Text style={s.weekFootTxt}>
                <Text style={s.weekFootNum}>{minutes}</Text>
                {` min · ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`}
              </Text>
              <Text style={s.weekFootSide}>
                {short === 0 ? 'Goal met' : isCurrent ? `${short} min to goal` : `${short} min short`}
              </Text>
            </>
          )}
        </View>

        {focusDone.length === 0 && lessons.length === 0 && minutes > 0 && (
          <Text style={s.secNote}>Practice logged without a focus point attached.</Text>
        )}
      </DomeCard>

      {focusDone.length > 0 && (
        <Card title="What you trained" side={String(focusDone.length)}>
          {focusDone.map((f, i) => (
            <React.Fragment key={f.id}>
              {i > 0 && <Sep />}
              <TouchableOpacity
                style={s.fw}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`${f.name}, ${f.sessions} ${f.sessions === 1 ? 'session' : 'sessions'}, ${f.minutes} minutes. Train again`}
                onPress={() => openFocusSession(navigation, f.id, { coupleId })}
              >
                <View style={s.fwText}>
                  <Text style={s.fwName} numberOfLines={1}>{f.name}</Text>
                  <Text style={s.fwMeta}>
                    {f.sessions} {f.sessions === 1 ? 'session' : 'sessions'} · {f.minutes} min
                  </Text>
                </View>
                <Go />
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </Card>
      )}

      {lessons.length > 0 && (
        <Card title={lessons.length === 1 ? 'Your lesson' : 'Your lessons'}>
          {lessons.map((l, i) => (
            <LessonRow key={l.id || i} l={l} first={!i} navigation={navigation} />
          ))}
        </Card>
      )}
    </>
  );
}

// ─── The trend, drawn ────────────────────────────────────────────────────────
// One stem per week, rising from the floor to its minutes: gold when the week met
// the goal, white when it fell short. Each week is a tap column; the one shown
// below sits in a lighter band with a ring round its dot.
const CW = 314;
const CH = 170;
const FLOOR = 140;
const CEIL = 23;
const COL = 0.104;                         // a tap column, as a share of the chart's width
function TrendChart({ trend, goal, peak, sel, onSelect }) {
  const { width } = useWindowDimensions();
  const w = width - Dome.side * 2 - 46;   // card border 1 + padding 22, each side
  const h = (w * CH) / CW;
  const n = trend.length;
  const x = (i) => (n <= 1 ? CW / 2 : 10 + (i * (CW - 20)) / (n - 1));
  const y = (m) => FLOOR - (Math.max(0, m) / peak) * (FLOOR - CEIL);
  const gy = y(goal);
  const mid = Math.floor((n - 1) / 2);
  const labels = n ? [[0, 'start'], [mid, 'middle'], [n - 1, 'end']].filter((l, k, a) => a.findIndex((o) => o[0] === l[0]) === k) : [];
  // A week is named by the month it ends in (28 Sep – 4 Oct reads Oct).
  const monthOf = (iso) => { const a = new Date(iso); return MONTHS[new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6).getMonth()]; };
  const colW = w * COL;

  return (
    <View style={{ width: w, height: h }}>
      <Svg width={w} height={h} viewBox={`0 0 ${CW} ${CH}`}>
        {/* userSpaceOnUse: a straight line has a zero-width box, which a
            bounding-box gradient cannot paint. */}
        <Defs>
          {trend.map((t, i) => (
            <SvgGradient key={t.week} id={`td${i}`} gradientUnits="userSpaceOnUse" x1="0" y1={FLOOR} x2="0" y2={y(t.minutes)}>
              <Stop offset="0" stopColor={t.metGoal ? Dome.gold : '#ffffff'} stopOpacity="0" />
              <Stop offset="1" stopColor={t.metGoal ? Dome.goldSoft : '#ffffff'} stopOpacity={t.metGoal ? 1 : 0.55} />
            </SvgGradient>
          ))}
          <SvgGradient id="tdGoal" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={CW} y2="0">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="0.2" stopColor="#ffffff" stopOpacity="0.5" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0.5" />
          </SvgGradient>
        </Defs>
        <Line x1="0" y1={FLOOR} x2={CW} y2={FLOOR} stroke={RAIL} strokeWidth="1" />
        <Line x1="0" y1={gy} x2={CW} y2={gy} stroke="url(#tdGoal)" strokeWidth="1" strokeDasharray="2 5" />
        <SvgText x="0" y={gy - 7} fill={Dome.link} fontSize="12" fontFamily={Fonts.regular}>{`goal ${goal}`}</SvgText>
        {trend.map((t, i) => {
          const cx = x(i);
          const cy = y(t.minutes);
          return (
            <React.Fragment key={t.week}>
              {t.minutes > 0 && (
                <Line
                  x1={cx} y1={FLOOR} x2={cx} y2={cy}
                  stroke={`url(#td${i})`}
                  strokeWidth={t.metGoal ? 3 : 2}
                  strokeLinecap="round"
                />
              )}
              {t.minutes === 0 ? (
                <Circle cx={cx} cy={FLOOR} r="2.5" fill={Dome.muted} />
              ) : t.metGoal ? (
                <Circle cx={cx} cy={cy} r="3.6" fill={Dome.goldSoft} stroke={DOT_BG} strokeWidth="2" />
              ) : (
                <Circle cx={cx} cy={cy} r="3.6" fill={DOT_BG} stroke="#ffffff" strokeWidth="1.6" />
              )}
            </React.Fragment>
          );
        })}
        {labels.map(([i, a]) => (
          <SvgText key={i} x={x(i)} y="166" textAnchor={a} fill={Dome.fg2} fontSize="12" fontFamily={Fonts.regular}>
            {monthOf(trend[i].week)}
          </SvgText>
        ))}
      </Svg>
      {trend.map((t, i) => {
        const on = i === sel;
        const cy = t.minutes > 0 ? y(t.minutes) : FLOOR;
        return (
          <Pressable
            key={t.week}
            style={[s.tcol, { left: (x(i) / CW) * w - colW / 2, width: colW }]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${weekLabel(t.week)}: ${t.minutes} minutes. Show this week`}
            onPress={() => onSelect(i)}
          >
            {on && <View style={s.tband} />}
            {on && <View style={[s.tring, { top: (cy / CH) * h - 9, left: colW / 2 - 9 }]} />}
          </Pressable>
        );
      })}
    </View>
  );
}

// The whole Trend page: the week picked on the chart heads the page and opens
// up below it, day by day.
function TrendPage({ d, peak, navigation, coupleId }) {
  const { trend, streakWeeks, trendWeeks, weeksTrained, weeklyGoal: goal = 60, weeksAtGoal = 0, totalMinutes } = d;
  const [sel, setSel] = useState(trend.length - 1);
  const week = trend[sel];
  const changeGoal = () => navigation.navigate('MainTabs', { screen: 'PROFILE', params: { tab: 'settings', open: 'goal' } });
  const say = weeksTrained === 0
    ? 'No practice logged in this window yet.'
    : `You trained in ${weeksTrained} of the last ${trendWeeks} weeks.`;

  return (
    <>
      {!!week && (
        <View style={s.selHead}>
          <SecHead
            title={week.isCurrent ? 'This week' : weekLabel(week.week)}
            side={week.isCurrent ? weekLabel(week.week) : ''}
          />
        </View>
      )}

      <View style={[s.hero, { paddingBottom: 6 }]}>
        <View
          style={s.heroLeft}
          accessible
          accessibilityLabel={`${weeksAtGoal} of ${trendWeeks} weeks at your goal. ${say} Goal ${goal} min a week · ${totalMinutes} min trained`}
        >
          <View style={s.lede}>
            <Text style={s.heroNum} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{String(weeksAtGoal)}</Text>
            <Text style={s.heroUnit}>{`/ ${trendWeeks}`}</Text>
          </View>
          <Text style={s.heroWord}>weeks at goal</Text>
        </View>
        <View style={s.heroSide}>
          <View style={s.heroGoal}>
            <View style={s.heroStat}>
              <Text style={s.heroStatNum}>{String(goal)}</Text>
              <Text style={s.heroStatLab}>min goal</Text>
            </View>
            <TouchableOpacity
              style={s.pencilHit}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Change your weekly goal"
              onPress={changeGoal}
            >
              <View style={s.pencil}>
                <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={Dome.link} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
                </Svg>
              </View>
            </TouchableOpacity>
          </View>
          <View style={s.heroSideRule} />
          <View style={s.heroStat} accessible accessibilityLabel={`Trained ${streakWeeks} ${streakWeeks === 1 ? 'week' : 'weeks'} in a row`}>
            <Text style={s.heroStatNum}>{String(streakWeeks)}</Text>
            <Text style={s.heroStatLab}>{streakWeeks === 1 ? 'week in a row' : 'weeks in a row'}</Text>
          </View>
        </View>
      </View>

      <SecHead title="Minutes trained per week" />
      <DomeCard
        tone="cool"
        style={s.card}
        contentStyle={s.chartIn}
        accessibilityLabel={`Minutes trained each week over the last ${trend.length} weeks, against a goal of ${goal} minutes`}
      >
        <TrendChart trend={trend} goal={goal} peak={peak} sel={sel} onSelect={setSel} />
      </DomeCard>

      <WeekCard week={week} goal={goal} navigation={navigation} coupleId={coupleId} />

      <About
        q="What is the trend?"
        paras={[
          'The trend shows the minutes you trained each week over the last 10 weeks, set against your weekly goal. Tap a week on the chart to see its days and what you trained. A week counts as at goal once the minutes you trained reach it.',
          'Change your goal with the pencil next to it. Every week is then measured against the new one.',
        ]}
      />
    </>
  );
}

// ─── what each subject shows ─────────────────────────────────────────────────
function build(kind, d, navigation, scrollRef, coupleId) {
  const { readiness, trend, momentum, streakWeeks, weeksTrained, trendWeeks,
    dances, totalDanceSessions, sessionCount, totalMinutes,
    lessonCount, lessons, weeklyGoal = 60, weeksAtGoal = 0, thisWeek } = d;
  const focuses = readiness?.focuses || [];
  const left = focuses.reduce((a, f) => a + Math.max(0, (f.target ?? 0) - (f.done ?? 0)), 0);
  const peak = Math.max(1, weeklyGoal, ...trend.map((t) => t.minutes));
  const lessonWord = coupleId ? 'couple lesson' : 'private lesson';

  switch (kind) {
    case 'readiness': {
      const needed = focuses.reduce((a, f) => a + (f.target ?? 0), 0);
      const done = focuses.reduce((a, f) => a + Math.min(f.done ?? 0, f.target ?? 0), 0);
      return {
        title: 'Get ready',
        n: String(readiness?.percent ?? 0), unit: '%',
        word: coupleId ? 'ready for next couple lesson' : 'ready for next private',
        stats: [[String(done), 'sessions done'], [String(left), 'to go']],
        percent: readiness?.percent ?? 0,
        note: readiness?.lastClassDate ? `From your ${fmt(readiness.lastClassDate)} lesson` : '',
        about: {
          q: 'What is readiness?',
          paras: [
            `Every focus point your coach gives you needs a set number of training sessions before your next ${lessonWord}: three for a critical one, two for the others. Readiness is the share of those sessions you have done.`,
            `It follows your latest ${lessonWord}: its focus points are the plan, and only sessions trained since that lesson count. The next ${lessonWord} starts a new plan.`,
          ],
        },
        say: left === 0
          ? 'Everything your coach asked for is trained.'
          : `${left} session${left > 1 ? 's' : ''} to go, about ${readiness?.minutesRemaining ?? 0} minutes.`,
        body: (
          <>
            <Card title="Your focus points" side={`${focuses.length} from last ${coupleId ? 'couple lesson' : 'private'}`}>
              {focuses.map((f, i) => {
                const crit = f.tier === 'critical';
                const fd = f.done ?? 0;
                const ft = f.target ?? 0;
                return (
                  <React.Fragment key={f.focusPointId || i}>
                    {i > 0 && <Sep />}
                    <TouchableOpacity
                      style={s.fdet}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Train ${f.name}. Trained ${fd} of ${ft}.`}
                      onPress={() => openFocusSession(navigation, f.focusPointId, { coupleId })}
                    >
                      <View style={s.fwText}>
                        <View style={s.fdh}>
                          <Text style={s.fdn} numberOfLines={1}>{f.name}</Text>
                          <View style={[s.tier, crit && s.tierCrit]}>
                            <Text style={[s.tierTxt, crit && s.tierTxtCrit]}>{crit ? 'Critical' : 'Important'}</Text>
                          </View>
                        </View>
                        <View style={s.pips}>
                          <View style={s.pipRow}>
                            {Array.from({ length: ft }).map((_, k) => (
                              k < fd
                                ? <LinearGradient key={k} colors={GOLD_PIP} {...H} style={s.pip} />
                                : <View key={k} style={[s.pip, s.pipOff]} />
                            ))}
                          </View>
                          <Text style={[s.pipTxt, fd < ft && s.pipTxtOpen]}>{fd} of {ft}</Text>
                        </View>
                      </View>
                      <Go />
                    </TouchableOpacity>
                  </React.Fragment>
                );
              })}
            </Card>
            <Card title="The count">
              <Row first big label="Sessions needed" value={String(needed)} />
              <Row big label="Sessions done" value={String(done)} />
            </Card>
          </>
        ),
      };
    }

    case 'trend':
      // The page draws itself: its hero sits under the week picked on the chart.
      return {
        title: 'Trend',
        page: <TrendPage d={d} peak={peak} navigation={navigation} coupleId={coupleId} />,
      };

    case 'momentum':
      return {
        title: 'Momentum',
        n: momentum.score === null ? '–' : String(momentum.score),
        unit: momentum.score === null ? '' : '/100',
        word: momentum.band || 'not enough practice yet',
        stats: momentum.score === null ? null : [
          [String(momentum.acutePerWeek), 'days/week'],
          [String(momentum.chronicPerWeek), 'baseline'],
        ],
        percent: momentum.score ?? 0,
        note: 'Last 10 days against your 6-week baseline',
        about: {
          q: 'What is momentum?',
          paras: [
            'Momentum compares how regularly you have trained lately with what is normal for you: your last 10 days against your six-week baseline, scored out of 100.',
            'It counts days you trained, not minutes or sessions. Around 55 you are training as usual; higher means more often than usual, lower means less often. It needs about three weeks of practice before it means anything.',
          ],
        },
        say: momentum.score === null
          ? 'We need about three weeks of practice before this means anything.'
          : `You are training about ${momentum.acutePerWeek} days a week against a ${momentum.chronicPerWeek}-day baseline.`,
        body: (
          <>
            <Card title="The bands">
              {[['Peaking', '80 – 100'], ['Building', '65 – 79'], ['Steady', '45 – 64'],
                ['Cooling', '25 – 44'], ['Dormant', '0 – 24']].map(([name, range], i) => {
                const on = momentum.band === name;
                return (
                  <React.Fragment key={name}>
                    {i > 0 && <Sep />}
                    <View style={[s.brow, on && s.browOn]}>
                      <Text style={[s.bn, on && s.bnOn]}>{name}</Text>
                      <View style={s.bside}>
                        {on && <View style={s.youChip}><Text style={s.youTxt}>You</Text></View>}
                        <Text style={[s.br, on && s.brOn]}>{range}</Text>
                      </View>
                    </View>
                  </React.Fragment>
                );
              })}
            </Card>
            <Card title="What moves it">
              <Row first label="Last 10 days" value={String(momentum.acutePerWeek)} sub="days/week" />
              <Row label="Six-week baseline" value={String(momentum.chronicPerWeek)} sub="days/week" />
              <Row label="Ratio" value={`${momentum.ratio ?? '–'}×`} sub={momentum.score === null ? '' : `score ${momentum.score}`} />
              <Sep />
              <Text style={s.read}>
                <Text style={s.readB}>Momentum counts days you trained, not minutes.</Text>{' '}
                Five sessions in one day move it exactly as much as one.
              </Text>
            </Card>
          </>
        ),
      };

    case 'streak':
      return {
        title: 'Streak',
        n: String(streakWeeks), word: streakWeeks === 1 ? 'week unbroken' : 'weeks unbroken',
        percent: trendWeeks ? (weeksTrained / trendWeeks) * 100 : 0,
        note: `${weeksTrained} of the last ${trendWeeks} weeks trained`,
        about: {
          q: 'What is a streak?',
          paras: [
            'Your streak is the number of weeks in a row in which you trained at least once. One session is enough for a week to count.',
            'The current week is still open: it doesn’t break your run until it ends without a session.',
          ],
        },
        say: streakWeeks === 0
          ? 'Train once this week to start a run: one session is enough.'
          : 'A week counts as soon as you train once in it.',
        body: (
          <Card title="Week by week" side={`${trendWeeks} weeks`} contentStyle={s.streakIn}>
            <View style={s.grid} accessible accessibilityLabel={`${weeksTrained} of the last ${trendWeeks} weeks trained`}>
              {trend.map((t, i) => (
                <View key={t.week} style={s.cellCol}>
                  {t.minutes > 0
                    ? <LinearGradient colors={GOLD_PIP} {...H} style={s.cell} />
                    : <View style={[s.cell, s.cellOff]} />}
                  {i === trend.length - 1 ? <Text style={s.cellNow}>now</Text> : null}
                </View>
              ))}
            </View>
            <View style={s.legend}>
              <View style={s.legItem}>
                <LinearGradient colors={GOLD_PIP} {...H} style={s.legSw} />
                <Text style={s.legTxt}>Trained</Text>
              </View>
              <View style={s.legItem}>
                <View style={[s.legSw, s.cellOff]} />
                <Text style={s.legTxt}>Missed</Text>
              </View>
            </View>
          </Card>
        ),
      };

    case 'dances':
      return {
        title: 'Where you train',
        n: String(totalDanceSessions), word: 'practice sessions',
        noMeter: true,
        percent: dances.length ? (dances[0].sessions / totalDanceSessions) * 100 : 0,
        note: `Across ${dances.length} dance${dances.length > 1 ? 's' : ''}`,
        about: {
          q: 'What does “Where you train” count?',
          paras: [
            'How your practice over the last six months splits across dances. Each session counts once for every dance its focus point is tagged with: a focus point on Rumba and Cha Cha adds a session to both.',
            'Sessions on focus points with no dance aren’t counted here.',
          ],
        },
        say: dances.length
          ? `${dances[0].name} is ${Math.round((dances[0].sessions / totalDanceSessions) * 100)}% of your practice.`
          : 'No tagged practice yet.',
        body: (
          <Card title="By dance" side={`${totalDanceSessions} sessions`}>
            {dances.map((d2, i) => (
              <React.Fragment key={d2.name}>
                {i > 0 && <Sep />}
                <View style={s.drow}>
                  <View style={s.dtop}>
                    <Text style={s.dn}>{d2.name}</Text>
                    <Text style={s.dv}>
                      <Text style={s.dvNum}>{d2.sessions}</Text>
                      {` session${d2.sessions > 1 ? 's' : ''} · ${Math.round((d2.sessions / totalDanceSessions) * 100)}%`}
                    </Text>
                  </View>
                  <Track percent={(d2.sessions / dances[0].sessions) * 100} gold={!i} white={WHITE_BAR_DANCE} />
                </View>
              </React.Fragment>
            ))}
          </Card>
        ),
      };

    default: // lessons
      return {
        title: 'Lessons',
        n: String(lessonCount), word: lessonCount === 1 ? 'lesson on record' : 'lessons on record',
        noMeter: true,
        note: lessons?.length ? `Most recent ${fmt(lessons[0].date)}` : '',
        about: {
          q: 'What counts as a lesson?',
          paras: [
            'Every lesson your coach recorded with you in InBetween, newest first. Open one to read its summary and the focus points it gave you.',
          ],
        },
        body: (
          <Card title="Lessons" side="newest first">
            {(lessons || []).map((l, i) => (
              <LessonRow key={l.id || `${l.date}-${i}`} l={l} first={!i} navigation={navigation} />
            ))}
          </Card>
        ),
      };
  }
}

// The back pill names the screen it returns to: a tab (Train, Stats, Lessons)
// or, failing that, simply "Back".
const TAB_NAMES = { TRAIN: 'Train', PROFILE: 'Stats', LOG: 'Lessons' };
function backLabel(navigation) {
  try {
    const st = navigation.getState();
    const prev = st?.routes?.[st.index - 1];
    if (!prev) return 'Back';
    if (prev.name === 'MainTabs') {
      const tabs = prev.state;
      const tab = tabs?.routes?.[tabs.index ?? 0]?.name || 'TRAIN';
      return TAB_NAMES[tab] || 'Back';
    }
    return 'Back';
  } catch {
    return 'Back';
  }
}

export default function StatsDetailScreen({ route, navigation }) {
  // coupleId: set when Train opens the Couple readiness, so its rows train as the couple.
  const { kind, data, scope, coupleId } = route.params || {};
  const scrollRef = useRef(null);            // declared before any early return
  if (!data) return null;
  const v = build(kind, data, navigation, scrollRef, coupleId);
  const back = backLabel(navigation);

  return (
    <DomeScreen>
      <View style={s.nav}>
        <BackPill label={back} onPress={() => navigation.goBack()} />
        <Text style={s.nt} numberOfLines={1}>
          {v.title}{scope ? ` · ${scope}` : ''}
        </Text>
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {v.page || (<>
        {/* As drawn, the note lives in the hero's spoken label rather than on
            screen: the screen opens on the number. */}
        <View
          style={[s.hero, v.heroBottom ? { paddingBottom: v.heroBottom } : null]}
          accessible
          accessibilityLabel={[`${v.n}${v.unit ? ` ${v.unit}` : ''} ${v.word}`, ...(v.stats || []).map(([a, b]) => `${a} ${b}`), v.hideSay ? v.say : null, v.note].filter(Boolean).join('. ')}
        >
          <View style={s.heroLeft}>
            <View style={s.lede}>
              <Text style={s.heroNum} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{v.n}</Text>
              {!!v.unit && <Text style={s.heroUnit}>{v.unit}</Text>}
            </View>
            <Text style={s.heroWord}>{v.word}</Text>
          </View>
          {!!v.stats && (
            <View style={s.heroSide}>
              {v.stats.map(([val, lab], i) => (
                <React.Fragment key={lab}>
                  {i > 0 && <View style={s.heroSideRule} />}
                  <View style={s.heroStat}>
                    <Text style={s.heroStatNum}>{val}</Text>
                    <Text style={s.heroStatLab}>{lab}</Text>
                  </View>
                </React.Fragment>
              ))}
            </View>
          )}
        </View>
        {!v.plain && !v.noMeter && <Meter percent={v.percent} />}
        {!!v.say && !v.hideSay && <Text style={s.say}>{v.say}</Text>}
        {v.body}
        {v.about ? <About q={v.about.q} paras={v.about.paras} /> : null}
        </>)}
      </ScrollView>
    </DomeScreen>
  );
}

const s = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Dome.side, height: 44 },
  nt: { flex: 1, textAlign: 'right', fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  scroll: { paddingBottom: 60 },

  // ── hero ──
  hero: {
    flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16,
    paddingTop: 30, paddingLeft: Dome.textSide, paddingRight: 24,
  },
  heroLeft: { flexShrink: 1, minWidth: 0 },
  lede: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  // Michroma's ascender clips in a 76pt line: draw it in 112 and give 36 back.
  heroNum: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 112, marginTop: -16, marginBottom: -20, flexShrink: 1, letterSpacing: -4, color: Dome.fg1 },
  heroUnit: { fontFamily: Fonts.regular, fontSize: 22, color: Dome.link },
  heroWord: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  heroSide: { gap: 10, marginBottom: -1 }, // 2pt in the markup; RN sets Outfit's baseline 3pt higher in a 30pt line
  heroSideRule: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  // Text on its baseline, the pencil centred beside it (a baseline row lets a
  // View child drift on re-render).
  heroGoal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  heroStat: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 },
  heroStatNum: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  heroStatLab: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  say: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1, marginTop: 16, marginHorizontal: Dome.textSide },

  meter: { height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden', marginTop: 22, marginHorizontal: Dome.textSide },
  meterFill: { height: '100%', borderRadius: 1 },

  // ── cards ──
  chead: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10,
    paddingTop: 26, paddingBottom: 10, paddingHorizontal: Dome.textSide,
  },
  h2: { flex: 1, fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  side: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  card: { marginHorizontal: Dome.side },
  // The design's 1px border sits inside each card box; ours is an overlay, so +1.
  list: { paddingVertical: 5 },
  sep: { height: 1, marginLeft: 22, backgroundColor: Dome.hairline },
  go: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  chartIn: { paddingTop: 23, paddingHorizontal: 23, paddingBottom: 15 },
  tcol: { position: 'absolute', top: 0, bottom: 0 },
  tband: { position: 'absolute', top: -6, bottom: 20, left: 0, right: 0, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
  tring: { position: 'absolute', width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)' },
  // The selected week's row heads the page and tucks 18pt under the hero.
  selHead: { marginBottom: -18 },
  // A 28pt ring in a 44pt target that gives its excess back to the row.
  pencilHit: { width: 44, height: 44, marginVertical: -12, marginLeft: -8, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  pencil: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', alignItems: 'center', justifyContent: 'center' },

  read: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, paddingHorizontal: 22, paddingTop: 14, paddingBottom: 14 },
  readB: { fontFamily: Fonts.medium, color: Dome.fg1 },

  // "What is …?" — a rail and plain text, not another card.
  about: { flexDirection: 'row', gap: 16, marginTop: 34, marginHorizontal: Dome.side, paddingVertical: 4, paddingHorizontal: 6 },
  aboutRail: { width: 2, borderRadius: 1 },
  aboutBody: { flex: 1 },
  aboutQ: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  aboutP: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, marginTop: 6 },
  aboutPNext: { marginTop: 10 },

  lrow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14, minHeight: 52, paddingHorizontal: 22, paddingVertical: 10 },
  ll: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg2 },
  lr: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  lv: { fontFamily: Fonts.medium, fontSize: 18, color: Dome.fg1, textAlign: 'right' },
  lvBig: { fontSize: 20 },
  ls: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  // ── readiness ──
  fdet: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, paddingVertical: 14, paddingLeft: 22, paddingRight: 16 },
  fdh: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fdn: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  tier: { height: 22, paddingHorizontal: 9, borderRadius: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', justifyContent: 'center' },
  tierCrit: { borderColor: 'rgba(255,255,255,0.7)' },
  tierTxt: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.fg2 },
  tierTxtCrit: { color: Dome.fg1 },
  pips: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 9 },
  pipRow: { flexDirection: 'row', gap: 5 },
  pip: { width: 30, height: 3, borderRadius: 2 },
  pipOff: { backgroundColor: IDLE },
  pipTxt: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  pipTxtOpen: { color: Dome.link },

  // ── by dance ──
  track: { height: 2, borderRadius: 1, backgroundColor: RAIL, overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: 1 },

  drow: { gap: 10, paddingTop: 14, paddingBottom: 16, paddingHorizontal: 22 },
  dtop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  dn: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  dv: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  dvNum: { fontFamily: Fonts.medium, color: Dome.fg1 },

  // ── one week, day by day ──
  weekIn: { paddingTop: 19, paddingHorizontal: 15, paddingBottom: 17 },
  days: { flexDirection: 'row' },
  day: { flex: 1, alignItems: 'center', gap: 6 },
  dayMin: { height: 18, fontFamily: Fonts.medium, fontSize: 15, lineHeight: 18, color: Dome.fg1 },
  dayTrack: { height: 50, justifyContent: 'flex-end', alignItems: 'center' },
  dayFill: { width: 3, borderRadius: 2 },
  dayDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: Dome.muted },
  dayDotAhead: { backgroundColor: 'rgba(255,255,255,0.18)' },
  dayName: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.fg2 },
  dayNameNow: { fontFamily: Fonts.semiBold, color: Dome.fg1 },
  weekFoot: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10,
    marginTop: 14, marginHorizontal: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: Dome.hairline,
  },
  weekFootTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  weekFootNum: { fontFamily: Fonts.medium, fontSize: 22, color: Dome.fg1 },
  weekFootSide: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  secNote: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 10, marginHorizontal: 8 },
  fw: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, paddingVertical: 13, paddingLeft: 22, paddingRight: 16 },
  fwText: { flex: 1, minWidth: 0 },
  fwName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  fwMeta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },

  // ── momentum bands ──
  brow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, paddingHorizontal: 22 },
  browOn: { backgroundColor: 'rgba(255,255,255,0.05)' },
  bn: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg2 },
  bnOn: { fontFamily: Fonts.medium, color: Dome.fg1 },
  bside: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  br: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2, fontVariant: ['tabular-nums'] },
  brOn: { color: Dome.fg1 },
  youChip: { height: 24, paddingHorizontal: 10, borderRadius: 12, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  youTxt: { fontFamily: Fonts.semiBold, fontSize: 12.5, color: '#000000' },

  // ── streak ──
  streakIn: { paddingTop: 25, paddingHorizontal: 23, paddingBottom: 19 },
  grid: { flexDirection: 'row', gap: 6 },
  cellCol: { flex: 1, alignItems: 'center', gap: 8 },
  cell: { alignSelf: 'stretch', height: 3, borderRadius: 2 },
  cellNow: { fontFamily: Fonts.regular, fontSize: 11.5, color: Dome.fg1 },
  cellOff: { backgroundColor: IDLE },
  legend: { flexDirection: 'row', gap: 18, marginTop: 10 },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legSw: { width: 16, height: 3, borderRadius: 2 },
  legTxt: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  // ── lessons ──
  lzrow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: 13, paddingLeft: 22, paddingRight: 16 },
  lzd: { width: 54, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  lzt: { flex: 1, minWidth: 0 },
  lzTitle: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  lzSub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
});
