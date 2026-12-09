-- "More focus points" demo states, on the demo coach David Yates' students.
-- Run AFTER migration 20261209d. Each student gets a fresh private lesson
-- (yesterday) in the state below; older lessons are left as they are.
--   Daniel Okafor  (Ballroom) 3 base, 86%, 2 bonus locked
--   Priya Raman    (Ballroom) 3 base, 100%, no hidden points (plain 100%)
--   Nina Farrow    (Ballroom) 3 base, 100%, 2 bonus unlocked, 0 of 2 (the unlock motion plays on her next open)
--   Emma Hartley   (Latin)    Automatic level 4 (up to 5): 4 base, half done, 1 bonus locked
--   Tom Whitfield  (Latin)    Automatic level 5: 5 base, 3 of 11 done
--   Lucas Brandt   (Latin)    I choose 4: 4 base, 2 bonus locked
do $demo$
declare
  coach uuid;
  st jsonb;
  sid uuid; cid uuid; fid uuid; cyc uuid; cat text; i int; k int; rk int;
  f jsonb;
  ts timestamptz := now() - interval '1 day';
  states jsonb := $j$[
    {"email":"daniel.okafor@demo.useinbetween.com","cat":"ballroom","mode":"auto","level":3,"ceiling":5,"dance":"Waltz",
     "title":"Waltz: rise and sway",
     "base":[["Rise on three","critical",3],["Sway from the ribs","important",2],["Heel turn close","supporting",1]],
     "others":["Lower through the foot","Head weight left"],"prepare":false},
    {"email":"priya.raman@demo.useinbetween.com","cat":"ballroom","mode":"auto","level":3,"ceiling":3,"dance":"Tango",
     "title":"Tango: staccato and frame",
     "base":[["Staccato feet","critical",3],["Frame stays wide","important",2],["Head snap timing","supporting",2]],
     "others":[],"prepare":false},
    {"email":"nina.farrow@demo.useinbetween.com","cat":"ballroom","mode":"auto","level":3,"ceiling":5,"dance":"Foxtrot",
     "title":"Foxtrot: feather and three step",
     "base":[["Feather line","critical",3],["Three step drive","important",2],["Heel pull close","supporting",2]],
     "others":["Swing through the knee","Soft heel lead"],"prepare":true},
    {"email":"emma.hartley@demo.useinbetween.com","cat":"latin","mode":"auto","level":4,"ceiling":5,"dance":"Rumba",
     "title":"Rumba: walks and hip action",
     "base":[["Settle the standing leg","critical",2],["Hip finishes the step","important",1],["Spiral from the ribs","important",1],["Arm follows the back","supporting",0]],
     "others":["Toe release"],"prepare":false},
    {"email":"tom.whitfield@demo.useinbetween.com","cat":"latin","mode":"auto","level":5,"ceiling":5,"dance":"Cha Cha",
     "title":"Cha cha: chasse timing",
     "base":[["Chasse on the and","critical",1],["Straight leg finish","important",1],["Lock tight","important",1],["Spot the turn","supporting",0],["Hands lead late","supporting",0]],
     "others":[],"prepare":false},
    {"email":"lucas.brandt@demo.useinbetween.com","cat":"latin","mode":"manual","count":4,"level":3,"ceiling":5,"dance":"Samba",
     "title":"Samba: bounce and voltas",
     "base":[["Bounce from the knees","critical",1],["Volta crosses","important",1],["Body roll timing","important",0],["Whisk weight","supporting",0]],
     "others":["Botafogo lean","Ronde spot"],"prepare":false}
  ]$j$;
begin
  select id into coach from users where lower(email) = 'viatteloic@gmail.com';
  for st in select * from jsonb_array_elements(states) loop
    select id into sid from users where email = st->>'email';
    if sid is null then continue; end if;
    cat := st->>'cat';

    update coach_requests set
      focus_mode = st->>'mode',
      focus_ceiling = (st->>'ceiling')::int,
      focus_manual_count = (st->>'count')::int,
      focus_level = (st->>'level')::int,
      full_streak = 0, low_streak = 0, level_offer = 'none'
     where coach_id = coach and student_id = sid and status = 'accepted' and category::text = cat;

    insert into class_inputs (user_id, student_id, title, dance, teacher_name, lesson_type, status,
      class_summary, admin_approved_at, coach_released_at, is_deleted, created_at, processed_at)
    values (coach, sid, st->>'title', st->>'dance', 'David Yates', 'private', 'scored',
      'Demo lesson for the More focus points states.', ts + interval '2 hours', ts + interval '2 hours', false, ts, ts + interval '1 hour')
    returning id into cid;

    rk := 0;
    for f in select * from jsonb_array_elements(st->'base') loop
      rk := rk + 1;
      insert into focus_points (user_id, name, normalized_name, subtitle, context, drill, tier, train_target,
        dance, status, class_input_id, source_class_input_id, is_other, focus_rank, created_at, last_mentioned_at)
      values (sid, f->>0, lower(f->>0), 'Demo cue for ' || (f->>0) || '.', 'Demo context from the lesson.',
        'Four slow repetitions, then at tempo.', f->>1, case when f->>1 = 'critical' then 3 else 2 end,
        array[st->>'dance'], 'active', cid, cid, false, rk, ts + interval '2 hours', ts);
    end loop;
    for i in 0 .. jsonb_array_length(st->'others') - 1 loop
      rk := rk + 1;
      insert into focus_points (user_id, name, normalized_name, tier, dance, status, class_input_id,
        is_other, focus_rank, created_at, last_mentioned_at)
      values (sid, st->'others'->>i, lower(st->'others'->>i), 'supporting', array[st->>'dance'], 'past', cid,
        true, rk, ts + interval '2 hours', ts);
    end loop;

    cyc := start_focus_cycle(sid, cid, cat);

    -- Nina: the bonus is written in full before her last session, as the server does.
    if (st->>'prepare')::boolean then
      update focus_points set is_other = false, status = 'locked', focus_role = 'bonus', tier = 'important', train_target = 2,
             subtitle = 'Demo bonus cue for ' || name || '.', context = 'Demo context from the lesson.', drill = 'Three slow repetitions.'
       where id in (select id from focus_points where user_id = sid and class_input_id = cid and is_other order by focus_rank
                    limit (select bonus_count from focus_cycles where id = cyc));
      update focus_cycles set bonus_prepared_at = now() where id = cyc;
    end if;

    -- Sessions since the lesson (the last one unlocks Nina's bonus through the trigger).
    for f in select * from jsonb_array_elements(st->'base') loop
      select id into fid from focus_points where user_id = sid and class_input_id = cid and name = f->>0;
      for k in 1 .. (f->>2)::int loop
        insert into practice_logs (student_id, focus_point_id, duration_minutes, rating, feeling, started_at, completed_at, created_at)
        values (sid, fid, 6, 'good', 'Good', ts + make_interval(hours => 4 + k * 3), ts + make_interval(hours => 4 + k * 3, mins => 6),
                ts + make_interval(hours => 4 + k * 3, mins => 6));
      end loop;
    end loop;
  end loop;
end
$demo$;
