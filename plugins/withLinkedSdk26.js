const { withXcodeProject } = require('@expo/config-plugins');

// iOS 27 kills, at launch, any app linked against the iOS 27 SDK that has not
// adopted the UIScene lifecycle (Expo SDK 54's AppDelegate has not). Build 87,
// made with Xcode 27, crashed on every iOS 27 phone for that reason
// (UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption).
// Record SDK 26 in the app binary, whatever Xcode links it, so iOS applies the
// iOS 26 rules. Same result as CI's Xcode 26. Remove once UIScene is adopted.
const FLAG = '"-Wl,-platform_version,$(INB_LD_PLATFORM),$(IPHONEOS_DEPLOYMENT_TARGET),26.0"';

module.exports = function withLinkedSdk26(config) {
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const target = project.getFirstTarget().firstTarget;
    const list = project.pbxXCConfigurationList()[target.buildConfigurationList];
    const configs = project.pbxXCBuildConfigurationSection();
    for (const { value } of list.buildConfigurations) {
      const s = configs[value].buildSettings;
      s.INB_LD_PLATFORM = 'ios';
      s['"INB_LD_PLATFORM[sdk=iphonesimulator*]"'] = '"ios-simulator"';
      const cur = s.OTHER_LDFLAGS;
      const flags = Array.isArray(cur) ? cur : cur ? [cur] : ['"$(inherited)"'];
      if (!flags.includes(FLAG)) flags.push(FLAG);
      s.OTHER_LDFLAGS = flags;
    }
    return config;
  });
};
