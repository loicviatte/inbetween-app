// DEV ONLY — design-review harness. Review simulators are named "Dome 390"
// (slot 1) and "Dome 390 #<n>" (slot n). Writing { route, params, n } into
// src/dev/jump-<n>.json makes that simulator (and only it) navigate there on the
// next fast refresh. Bump n to re-trigger the same route.
import * as Device from 'expo-device';

const FILES = {
  1: require('./jump-1.json'), 2: require('./jump-2.json'), 3: require('./jump-3.json'), 4: require('./jump-4.json'),
  5: require('./jump-5.json'), 6: require('./jump-6.json'), 7: require('./jump-7.json'), 8: require('./jump-8.json'),
};

export function currentJump() {
  const m = /^Dome 390(?: #(\d+))?$/.exec(Device.deviceName || '');
  if (!m) return null;
  return FILES[m[1] ? Number(m[1]) : 1] || null;
}
