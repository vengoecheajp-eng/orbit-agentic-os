// A CLI agent that cannot reach its model keeps retrying for a long time, which
// looks like work. This watches its JSON events and reports the lost connection.
const LOST = /waiting for network|connection (failed|refused)|error sending request|stream disconnected|ECONNREFUSED/i;
const PROGRESS = new Set(['turn.completed', 'assistant', 'result']);

export function createConnectionWatch({ graceMs = 60_000, onLost }) {
  let timer = null;
  let address = '';
  let buffered = '';
  const watch = { lost: false, message: '' };
  const clear = () => { clearTimeout(timer); timer = null; };

  function read(line) {
    let event;
    try { event = JSON.parse(line); } catch { return; }
    const failure = event?.type === 'error' ? event.message : event?.item?.type === 'error' ? event.item.message : '';
    if (failure && LOST.test(failure)) {
      timer ||= setTimeout(() => {
        watch.lost = true;
        watch.message = `No connection: the agent could not reach ${address || 'its model service'}. Check that the service is running and that you are online, then try again.`;
        onLost(watch.message);
      }, graceMs);
    } else if (!failure && (PROGRESS.has(event?.type) || String(event?.type).startsWith('item.'))) {
      clear();
    }
  }

  watch.feed = chunk => {
    if (watch.lost) return;
    const text = String(chunk);
    address = text.match(/url: (?:wss?|https?):\/\/([^/\s"]+)/)?.[1] || address;
    const lines = (buffered + text).split('\n');
    // Only a line that is still arriving is kept, with a cap against huge events.
    buffered = lines.pop().slice(-65536);
    lines.forEach(read);
  };
  watch.stop = clear;
  return watch;
}
