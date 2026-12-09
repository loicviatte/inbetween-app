// DEV ONLY — the end-of-session flow with sample data, for review screenshots
// without an account. Registered only in __DEV__ (AuthNavigator).
import React, { useState } from 'react';
import { View } from 'react-native';
import SessionDoneFlow from '../components/SessionDoneFlow';

export default function DevDoneFlow({ navigation, route }) {
  const [open, setOpen] = useState(true);
  const step = route?.params?.k || 0; // bump to replay
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <SessionDoneFlow
        key={step}
        visible={open}
        focusName="Stay Left"
        minutes={5}
        moment={{ before: 71, after: 86, done: 1, target: 2 }}
        coachFirst="Marius"
        onSave={async () => { setOpen(false); navigation.goBack(); }}
        onAgain={async () => {}}
      />
    </View>
  );
}
