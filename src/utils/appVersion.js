// The version line under Log out: "InBetween 1.9.0 (92) · update 554f08e3, 14 Dec".
// Native version and build come from the installed binary (expo-application,
// shipped as a dependency of expo-notifications); the update id from
// expo-updates, so an OTA is visible on the phone. Each part is optional:
// in development or if a module is missing, the line just gets shorter.
export function appVersionLine() {
  let version = null;
  let build = null;
  try {
    const App = require('expo-application');
    version = App.nativeApplicationVersion || null;
    build = App.nativeBuildVersion || null;
  } catch (e) { /* not linked */ }
  if (!version) version = require('../../app.json')?.expo?.version || null;
  let update = null;
  try {
    const Updates = require('expo-updates');
    if (Updates.updateId && !Updates.isEmbeddedLaunch) {
      const when = Updates.createdAt ? new Date(Updates.createdAt) : null;
      const day = when ? when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null;
      update = `update ${String(Updates.updateId).slice(0, 8)}${day ? `, ${day}` : ''}`;
    }
  } catch (e) { /* no expo-updates in this build */ }
  if (!version) return null;
  return [`InBetween ${version}${build ? ` (${build})` : ''}`, update].filter(Boolean).join(' · ');
}
