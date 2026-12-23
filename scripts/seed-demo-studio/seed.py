#!/usr/bin/env python3
"""Demo studio: SangriStudio Dancing comes alive for the studio dashboard.

Adds 5 demo coaches and ~40 demo students (all on @demo.useinbetween.com, no
password, no email sent) next to David Yates and his 8 demo students, with
5 months of private lessons, focus points, practice and group classes, plus a
monthly readiness history so the trends have a past.

Mock data, clearly fake domain. Re-runnable: every run wipes what it wrote for
these accounts and writes it again (same random seed → same people).

  python3 scripts/seed-demo-studio/seed.py accounts   # create the auth accounts (admin API)
  python3 scripts/seed-demo-studio/seed.py sql > /tmp/seed.sql   # the data, to run on the DB
"""

import json
import os
import random
import sys
import uuid
from datetime import datetime, timedelta, timezone

STUDIO = "4889f2cc-b877-4991-ad2f-55bf00c10059"  # SangriStudio Dancing
DAVID = "b34fc050-3431-49e7-bf8f-0df0560dcbe3"   # David Yates (existing demo coach)
DOMAIN = "demo.useinbetween.com"
rng = random.Random(20261209)

# ---------------------------------------------------------------- people

COACHES = [
    # key, name, style, sharing
    ("sofia", "Sofia Marin", "Latin", "shares_details"),
    ("james", "James Whitlock", "Ballroom", "shares_details"),
    ("elena", "Elena Varga", "Latin & Ballroom", "shares_details"),
    ("marco", "Marco Bellucci", "Latin", "private"),
    ("hannah", "Hannah Clarke", "Latin & Ballroom", "private"),
]

# name, coach, style (latin|ballroom|ten), archetype, minor
STUDENTS = [
    ("Ava Thompson", "sofia", "latin", "star", False),
    ("Noah Patel", "sofia", "latin", "steady", False),
    ("Isla Murray", "sofia", "latin", "steady", False),
    ("Leo Fischer", "sofia", "latin", "slipping", False),
    ("Maya Chen", "sofia", "latin", "star", False),
    ("Oscar Lindqvist", "sofia", "latin", "new", False),
    ("Grace O'Neill", "sofia", "latin", "lapsed", False),
    ("Theo Dubois", "sofia", "latin", "steady", False),
    ("Harriet Shaw", "james", "ballroom", "star", False),
    ("Samuel Adeyemi", "james", "ballroom", "steady", False),
    ("Lily Novak", "james", "ballroom", "slipping", False),
    ("Arthur Bennett", "james", "ballroom", "steady", False),
    ("Zara Hussain", "james", "ballroom", "star", False),
    ("Felix Wagner", "james", "ballroom", "lapsed", False),
    ("Evie Robinson", "james", "ballroom", "new", False),
    ("Rory MacLeod", "james", "ballroom", "steady", False),
    ("Clara Jensen", "elena", "ten", "star", False),
    ("Dominic Reyes", "elena", "ten", "steady", False),
    ("Anya Petrova", "elena", "ten", "steady", False),
    ("Hugo Laurent", "elena", "ten", "slipping", False),
    ("Freya Walsh", "elena", "ten", "star", False),
    ("Kai Nakamura", "elena", "ten", "steady", False),
    ("Bella Russo", "elena", "ten", "lapsed", False),
    ("Ethan Clarke-Ward", "elena", "ten", "new", False),
    ("Sienna Moretti", "marco", "latin", "steady", False),
    ("Jacob Hughes", "marco", "latin", "slipping", False),
    ("Ruby Kaur", "marco", "latin", "star", False),
    ("Alfie Doyle", "marco", "latin", "steady", False),
    ("Nora Petersen", "marco", "latin", "lapsed", False),
    ("Luca Romano", "marco", "latin", "steady", False),
    ("Imogen Price", "marco", "latin", "slipping", False),
    ("Daniel Kim", "marco", "latin", "star", False),
    ("Poppy Evans", "hannah", "ten", "star", True),
    ("Max Schneider", "hannah", "ten", "steady", True),
    ("Elsie Turner", "hannah", "ten", "slipping", True),
    ("Finn Gallagher", "hannah", "ten", "steady", True),
    ("Matilda Byrne", "hannah", "latin", "steady", False),
    ("Jude Okonkwo", "hannah", "ballroom", "new", False),
    ("Lottie Hayes", "hannah", "latin", "star", False),
]

LATIN = ["Cha Cha", "Samba", "Rumba", "Paso Doble", "Jive"]
BALLROOM = ["Waltz", "Tango", "Foxtrot", "Quickstep", "Viennese Waltz"]

# topic bank: dance -> [(name, subtitle, drill)]
TOPICS = {
    "Cha Cha": [
        ("Ball of the foot", "Arrive on the ball in every lock, then let the heel lower.", "Eight lock steps in place, checking each arrival."),
        ("Straight support", "The supporting knee straightens as you check.", "Checks on the spot, holding the straight leg for two counts."),
        ("Hip after the step", "Let the hip finish after the foot arrives.", "Slow basics, one bar each, holding the settle."),
        ("Free arm timing", "The free arm stops on the beat with the body.", "New Yorks with the arm stopping on the beat."),
    ],
    "Samba": [
        ("Ankle bounce", "The bounce starts at the ankle and travels up.", "Whisks in place, hands on hips."),
        ("Level head", "Keep the head level through the whisk.", "Whisks in front of a mirror, eyes on one line."),
        ("Botafogo body", "The body turns before the feet in the botafogo.", "Botafogos at half tempo, body first."),
    ],
    "Rumba": [
        ("Hip settle", "Let the hip finish arriving before the next step.", "Four slow walks, one bar each."),
        ("Quiet ribs", "Keep the ribcage still over the standing leg.", "Walks with a hand on the ribs."),
        ("Weight over the foot", "Arrive with the body over the foot before the hip moves.", "Rumba walks along the wall, stopping on each arrival."),
        ("Leg action in the walk", "Straighten the leg as the weight arrives.", "Forward walks, pause on each straight leg."),
    ],
    "Paso Doble": [
        ("Shape from the floor", "The shape starts in the standing leg, not the shoulders.", "Hold the shape for four counts."),
        ("Sharp appel", "The appel lands flat and loud, in one beat.", "Ten appels on the spot, on the beat."),
        ("Chest lift", "Lift through the chest without raising the shoulders.", "Sur place with a hand on the sternum."),
    ],
    "Jive": [
        ("Kick under the body", "The kick stays underneath, not out in front.", "Kick ball change in place, knees together."),
        ("Chasse on the ball", "Land every chasse on the ball first.", "Chasses along a wall, listening for a quiet landing."),
        ("Jive kicks from the knee", "The kick comes from the knee, the hip stays still.", "Flicks in place, hand on the hip."),
    ],
    "Waltz": [
        ("Late rise", "Rise at the end of the first step, not on it.", "Three natural turns, counting the rise on the and."),
        ("Left side stretch", "Keep the left side lengthened through the turn.", "Natural turns with a hand on the left ribs."),
        ("Shape without the arm", "The shape comes from the body, the arm only follows.", "Outside partner steps with the arms down."),
        ("Swing through the foot", "Let the swing travel through the whole foot.", "Closed changes at half tempo."),
    ],
    "Tango": [
        ("Head after the step", "The head turns once the foot has arrived.", "Promenade walks, head still until the arrival."),
        ("Soft knees", "Keep the knees bent through the whole walk.", "Four tango walks in front of a mirror."),
        ("Staccato action", "Close the feet sharply, then hold.", "Link and close, eight times, freezing on each close."),
    ],
    "Foxtrot": [
        ("Heel leads", "Arrive through the heel on every forward walk.", "Six forward walks, heel first."),
        ("Finish the swing", "Let the swing complete before the next step.", "Feather steps, one at a time."),
        ("Level shoulders", "Keep the shoulders level through the swing.", "Three step with a hand on each shoulder."),
    ],
    "Quickstep": [
        ("Body with the feet", "The body arrives with the foot, not after it.", "Lock steps at half tempo, stopping on each arrival."),
        ("Frame through the lock", "Keep the left elbow from collapsing as you cross.", "Lock steps against a wall, elbow in contact."),
        ("Light chasse", "Keep the chasse on the balls of the feet.", "Quarter turns, quiet feet."),
    ],
    "Viennese Waltz": [
        ("Rotation from the body", "Turn the body, then let the feet follow.", "Reverse turns at half tempo."),
        ("Steady tempo", "Keep the same size of step through the turn.", "Eight bars of naturals, counting out loud."),
    ],
}

GROUPS = {
    "sofia": ("Latin group — Cha Cha & Rumba", "Cha Cha"),
    "james": ("Ballroom group — Waltz & Quickstep", "Waltz"),
    "elena": ("10-dance group — Samba & Tango", "Samba"),
    "marco": ("Latin technique — Jive & Paso", "Jive"),
    "hannah": ("Juniors group — Cha Cha & Waltz", "Cha Cha"),
}

NOW = datetime.now(timezone.utc).replace(microsecond=0)


def email_of(name: str) -> str:
    slug = "".join(c for c in name.lower().replace(" ", ".").replace("'", "") if c.isalnum() or c in ".-")
    return f"{slug}@{DOMAIN}"


def coach_style_key(style: str) -> str:
    return {"Latin": "latin", "Ballroom": "ballroom"}.get(style, "ten")


def dances_for(style: str):
    return LATIN if style == "latin" else BALLROOM if style == "ballroom" else LATIN + BALLROOM


def q(v) -> str:
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, datetime):
        return "'" + v.isoformat() + "'"
    if isinstance(v, list):
        return "array[" + ",".join(q(x) for x in v) + "]::text[]"
    return "'" + str(v).replace("'", "''") + "'"


def practice_time(day: datetime) -> datetime:
    """A believable time to practise: evenings, weekend mornings, some lunches (London ≈ UTC in winter)."""
    d = day.replace(hour=0, minute=0, second=0)
    if d.weekday() >= 5:
        h = rng.choice([9, 10, 10, 11, 11, 12, 15, 16])
    else:
        h = rng.choice([7, 12, 13, 18, 18, 19, 19, 19, 20, 20, 21])
    return d + timedelta(hours=h, minutes=rng.randrange(0, 60))


# ---------------------------------------------------------------- admin API

def env():
    out = {}
    for line in open("/Users/loicp/inbetween-app/.env"):
        if "=" in line and not line.startswith("#"):
            k, v = line.strip().split("=", 1)
            out[k] = v.strip().strip('"')
    return out


def admin(method, path, body=None):
    """Auth admin API through curl (macOS Python often lacks root certificates)."""
    import subprocess
    e = env()
    cmd = ["curl", "-s", "-w", "\n%{http_code}", "-X", method, e["EXPO_PUBLIC_SUPABASE_URL"] + "/auth/v1/admin" + path,
           "-H", "apikey: " + e["SUPABASE_SERVICE_ROLE_KEY"], "-H", "Authorization: Bearer " + e["SUPABASE_SERVICE_ROLE_KEY"],
           "-H", "Content-Type: application/json"]
    if body is not None:
        cmd += ["--data-binary", "@-"]
    r = subprocess.run(cmd, input=json.dumps(body) if body is not None else None, capture_output=True, text=True, check=True)
    text, _, code = r.stdout.rpartition("\n")
    return int(code), json.loads(text or "{}")


def create_accounts():
    people = [(n, {"role": "coach", "name": n, "dance_style": s, "studio_id": STUDIO}) for _, n, s, _ in COACHES]
    people += [(n, {"role": "student", "name": n, "studio_id": STUDIO,
                    "dance_style": {"latin": "Latin", "ballroom": "Ballroom", "ten": "Latin & Ballroom"}[st]})
               for n, _, st, _, _ in STUDENTS]
    made = existing = 0
    for name, meta in people:
        code, body = admin("POST", "/users", {"email": email_of(name), "email_confirm": True, "user_metadata": meta})
        if code in (200, 201):
            made += 1
        elif code == 422 or "already" in json.dumps(body).lower():
            existing += 1
        else:
            sys.exit(f"{email_of(name)}: {code} {body}")
    print(f"created {made}, already there {existing}")


# ---------------------------------------------------------------- data

ARCH = {
    #           lessons, gap days, practice ratio last lesson, history start, monthly drift
    "star":     ((8, 12), (8, 12), (0.92, 1.0), (58, 66), (5, 8)),
    "steady":   ((6, 10), (9, 14), (0.75, 0.95), (60, 72), (0, 3)),
    "slipping": ((6, 9), (10, 14), (0.4, 0.62), (72, 80), (-6, -3)),
    "lapsed":   ((4, 7), (12, 16), (0.35, 0.6), (65, 75), (-6, -2)),
    "new":      ((1, 2), (10, 12), (0.55, 0.85), (0, 0), (0, 0)),
}


def build_sql() -> str:
    out = ["-- Generated by scripts/seed-demo-studio/seed.py — demo data for SangriStudio Dancing.",
           "begin;"]
    emails = [email_of(n) for _, n, _, _ in COACHES] + [email_of(s[0]) for s in STUDENTS]
    elist = ",".join(q(e) for e in emails)
    out.append(f"create temp table demo_ids on commit drop as select id, lower(email) as email from users where lower(email) in ({elist});")
    out.append(f"do $$ begin if (select count(*) from demo_ids) <> {len(emails)} then raise exception 'missing demo accounts: % of {len(emails)}', (select count(*) from demo_ids); end if; end $$;")
    # wipe what a previous run wrote
    out.append("""
delete from practice_logs where student_id in (select id from demo_ids);
delete from attendance_responses where student_id in (select id from demo_ids);
delete from class_input_students where student_id in (select id from demo_ids);
delete from focus_points where user_id in (select id from demo_ids);
delete from class_inputs where user_id in (select id from demo_ids) or student_id in (select id from demo_ids);
delete from coach_requests where student_id in (select id from demo_ids) or coach_id in (select id from demo_ids);
delete from readiness_snapshots where user_id in (select id from demo_ids)
   or user_id in (select id from users where lower(email) like '%@demo.useinbetween.com' and (latin_coach_id = '""" + DAVID + """' or ballroom_coach_id = '""" + DAVID + """'));
delete from notifications where user_id in (select id from demo_ids);
""")

    def uid(email):
        return f"(select id from demo_ids where email = {q(email)})"

    # coaches
    for key, name, style, sharing in COACHES:
        e = email_of(name)
        out.append(f"update users set role = 'coach', name = {q(name)}, dance_style = {q(style)}, studio_id = '{STUDIO}', last_active_date = current_date where id = {uid(e)};")
        out.append(f"update studio_coach_sharing set sharing = {q(sharing)}, sharing_changed_at = now(), joined_at = {q(NOW - timedelta(days=rng.randrange(160, 400)))} where coach_id = {uid(e)};")
    out.append(f"update studio_coach_sharing set sharing = 'shares_details', sharing_changed_at = now() where coach_id = '{DAVID}';")

    coach_email = {k: email_of(n) for k, n, _, _ in COACHES}
    coach_name = {k: n for k, n, _, _ in COACHES}
    by_coach = {}
    snapshot_rows = []

    for name, ck, style, arch, minor in STUDENTS:
        e = email_of(name)
        sid, cid_coach = uid(e), uid(coach_email[ck])
        by_coach.setdefault(ck, []).append((e, arch))
        cats = ["latin"] if style == "latin" else ["ballroom"] if style == "ballroom" else ["latin", "ballroom"]
        lessons_n, gap, ratio, start, drift = ARCH[arch]
        # last activity
        idle = {"star": rng.randrange(0, 2), "steady": rng.randrange(1, 4), "slipping": rng.randrange(6, 12),
                "lapsed": rng.randrange(20, 32), "new": rng.randrange(0, 3)}[arch]
        out.append(
            f"update users set role = 'student', name = {q(name)}, studio_id = '{STUDIO}', "
            f"dance_style = {q({'latin': 'Latin', 'ballroom': 'Ballroom', 'ten': 'Latin & Ballroom'}[style])}, "
            f"latin_coach_id = {cid_coach if 'latin' in cats else 'null'}, ballroom_coach_id = {cid_coach if 'ballroom' in cats else 'null'}, "
            f"account_for = {q('child' if minor else 'self')}, consent_status = {q('granted' if minor else 'not_required')}, "
            f"weekly_goal_minutes = 60, last_active_date = current_date - {idle} where id = {sid};")
        for c in cats:
            out.append(f"insert into coach_requests (coach_id, student_id, status, category, created_at) values ({cid_coach}, {sid}, 'accepted', {q(c)}, {q(NOW - timedelta(days=170))});")

        # lesson dates, newest last
        n = rng.randint(*lessons_n)
        last_ago = {"star": rng.randrange(2, 7), "steady": rng.randrange(3, 9), "slipping": rng.randrange(8, 15),
                    "lapsed": rng.randrange(24, 36), "new": rng.randrange(1, 5)}[arch]
        dates, d = [], NOW - timedelta(days=last_ago)
        for _ in range(n):
            dates.append(d.replace(hour=rng.choice([10, 14, 17, 18, 19]), minute=0))
            d -= timedelta(days=rng.randint(*gap))
        dates.reverse()

        dances = dances_for(style)
        returning_topic = None
        for i, when in enumerate(dates):
            last = i == len(dates) - 1
            dance = rng.choice(dances)
            topics = rng.sample(TOPICS[dance], k=min(len(TOPICS[dance]), rng.choice([2, 3, 3])))
            if last and returning_topic and rng.random() < 0.5:
                topics[-1] = returning_topic
            title = f"{dance} — {topics[0][0].lower()}"
            summary = (f"Private {dance.lower()} lesson. Most of the hour went on {topics[0][0].lower()}"
                       + (f", then {topics[1][0].lower()}" if len(topics) > 1 else "") + ". Clear progress by the end.")
            cls = str(uuid.UUID(int=rng.getrandbits(128)))
            out.append(
                "insert into class_inputs (id, user_id, student_id, title, dance, teacher_name, lesson_type, status, class_summary, "
                "practice_point_1, priority_score_1, practice_point_2, priority_score_2, admin_approved_at, is_deleted, created_at, processed_at) values ("
                f"'{cls}', {cid_coach}, {sid}, {q(title)}, {q(dance)}, {q(coach_name[ck])}, 'private', 'scored', {q(summary)}, "
                f"{q(topics[0][1])}, 4, {q(topics[1][1] if len(topics) > 1 else None)}, 3, {q(when + timedelta(hours=3))}, false, {q(when)}, {q(when + timedelta(hours=1))});")
            next_when = dates[i + 1] if not last else NOW
            span_days = max(1, (next_when - when).days)
            for j, (tname, sub, drill) in enumerate(topics):
                tier = "critical" if j == 0 else "important"
                target = 3 if tier == "critical" else 2
                if last:
                    r = rng.uniform(*ratio)
                    done = min(target, round(target * r + rng.uniform(-0.4, 0.4)))
                    status = "active"
                else:
                    done = rng.choice([target, target, target - 1, target + 1]) if arch != "slipping" or i < len(dates) - 3 else rng.choice([0, 1])
                    done = max(0, done)
                    status = "past"
                fp = str(uuid.UUID(int=rng.getrandbits(128)))
                reactivated = last and returning_topic is not None and tname == returning_topic[0]
                out.append(
                    "insert into focus_points (id, user_id, name, normalized_name, subtitle, context, drill, tier, train_target, dance, status, "
                    "base_score, mention_count, count, practice_count, class_input_id, source_class_input_id, is_other, is_deleted, is_archived, "
                    "group_fp, reactivated, created_at, last_mentioned_at) values ("
                    f"'{fp}', {sid}, {q(tname)}, {q(tname.lower())}, {q(sub)}, {q('Came up in the ' + dance.lower() + ' lesson.')}, {q(drill)}, "
                    f"{q(tier)}, {target}, {q([dance])}, {q(status)}, 5, {rng.randint(1, 3)}, 1, {done}, '{cls}', '{cls}', false, false, false, "
                    f"false, {q(reactivated)}, {q(when + timedelta(hours=2))}, {q(when)});")
                # practice sessions after the lesson
                for k in range(done):
                    if last and arch == "lapsed":
                        day = when + timedelta(days=1 + k)
                    else:
                        day = when + timedelta(days=min(span_days - 1, 1 + rng.randrange(0, max(1, min(span_days, 9)))))
                    if day > NOW - timedelta(hours=2):
                        day = NOW - timedelta(hours=rng.randrange(3, 30))
                    start_at = practice_time(day)
                    if start_at > NOW:
                        start_at = NOW - timedelta(hours=rng.randrange(2, 12))
                    if last and arch in ("slipping",) and start_at > NOW - timedelta(days=idle):
                        start_at = NOW - timedelta(days=idle + rng.randrange(0, 3), hours=rng.randrange(0, 5))
                    if start_at < when:
                        start_at = when + timedelta(hours=20)
                    mins = rng.choice([6, 8, 10, 12, 15, 15, 20])
                    feel = rng.choice(["Good", "Okay", "Good", "Great", "Hard"])
                    out.append(
                        "insert into practice_logs (student_id, focus_point_id, duration_minutes, rating, feeling, session_motivation, started_at, completed_at, created_at) values ("
                        f"{sid}, '{fp}', {mins}, {q(feel.lower())}, {q(feel)}, {rng.randint(1, 3)}, "
                        f"{q(start_at)}, {q(start_at + timedelta(minutes=mins))}, {q(start_at + timedelta(minutes=mins))});")
                if i == len(dates) - 3 and returning_topic is None:
                    returning_topic = (tname, sub, drill) if dance in dances else None

        # monthly readiness history (end of each past month since the first lesson)
        if arch != "new":
            v = rng.randint(*start)
            m = (NOW.replace(day=1) - timedelta(days=150)).replace(day=1)
            while m < NOW.replace(day=1):
                nxt = (m + timedelta(days=32)).replace(day=1)
                if nxt > dates[0]:
                    for c in cats:
                        cat = c if style != "ten" else "all"
                        snapshot_rows.append((e, cat, (nxt - timedelta(days=1)).date().isoformat(), max(5, min(100, v + rng.randint(-4, 4)))))
                        if style == "ten":
                            break
                    v += rng.randint(*drift)
                m = nxt

    # David's eight demo students get a past too
    for email in ["emma.hartley", "daniel.okafor", "sofia.ricci", "lucas.brandt", "priya.raman", "tom.whitfield", "chloe.fontaine", "nina.farrow"]:
        v = rng.randint(55, 75)
        m = (NOW.replace(day=1) - timedelta(days=120)).replace(day=1)
        while m < NOW.replace(day=1):
            nxt = (m + timedelta(days=32)).replace(day=1)
            snapshot_rows.append((f"{email}@{DOMAIN}", "dav", (nxt - timedelta(days=1)).date().isoformat(), max(5, min(100, v))))
            v += rng.randint(-3, 5)
            m = nxt

    for e, cat, day, pct in snapshot_rows:
        if cat == "dav":
            out.append(
                "insert into readiness_snapshots (user_id, category, day, percent) select u.id, "
                "case when u.dance_style = 'Ballroom' then 'ballroom' when u.dance_style = 'Latin' then 'latin' else 'all' end, "
                f"{q(day)}::date, {pct} from users u where lower(u.email) = {q(e)} on conflict do nothing;")
        else:
            out.append(f"insert into readiness_snapshots (user_id, category, day, percent) values ({uid(e)}, {q(cat)}, {q(day)}::date, {pct}) on conflict do nothing;")

    # weekly group classes, last 9 weeks
    for ck, members in by_coach.items():
        title, dance = GROUPS[ck]
        for w in range(9):
            when = (NOW - timedelta(days=4 + 7 * w)).replace(hour=19, minute=0)
            cls = str(uuid.UUID(int=rng.getrandbits(128)))
            out.append(
                "insert into class_inputs (id, user_id, title, dance, teacher_name, lesson_type, status, class_summary, admin_approved_at, is_deleted, created_at, processed_at) values ("
                f"'{cls}', {uid(coach_email[ck])}, {q(title)}, {q(dance)}, {q(coach_name[ck])}, 'group', 'scored', "
                f"{q('Group class. Technique first, then the routine with music.')}, {q(when + timedelta(hours=3))}, false, {q(when)}, {q(when + timedelta(hours=1))});")
            for e, arch in members:
                if arch == "new" and w > 1:
                    continue
                went = {"star": 0.95, "steady": 0.8, "slipping": 0.75 if w > 1 else 0.0, "lapsed": 0.0 if w < 4 else 0.7, "new": 0.9}[arch]
                attended = rng.random() < went
                out.append(f"insert into class_input_students (class_input_id, student_id, attendance) values ('{cls}', {uid(e)}, 'pending');")
                out.append(f"insert into attendance_responses (class_input_id, student_id, attended, responded_at) values ('{cls}', {uid(e)}, {q(attended)}, {q(when + timedelta(hours=4))});")

    # demo seeding must not notify anyone
    out.append("delete from notifications where user_id in (select id from demo_ids) and created_at > now() - interval '1 hour';")
    out.append("delete from notifications where user_id = '" + DAVID + "' and created_at > now() - interval '1 hour';")
    out.append("select (select count(*) from demo_ids) accounts, (select count(*) from class_inputs where user_id in (select id from demo_ids)) lessons, "
               "(select count(*) from practice_logs where student_id in (select id from demo_ids)) practice, (select count(*) from readiness_snapshots) snapshots;")
    out.append("commit;")
    return "\n".join(out)


if __name__ == "__main__":
    if sys.argv[1:] == ["accounts"]:
        create_accounts()
    elif sys.argv[1:] == ["sql"]:
        print(build_sql())
    else:
        sys.exit(__doc__)
