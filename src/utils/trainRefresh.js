// Train (HomeScreen) skips its refetch when it loaded under a minute ago.
// Something that changes what Train shows from another screen — a session
// saved, a focus point handed away with the "?" — marks it stale, so the next
// focus of Train refetches instead of showing the point as it was.
let _stale = false;

export function markTrainStale() { _stale = true; }

export function consumeTrainStale() {
  const was = _stale;
  _stale = false;
  return was;
}
