// REHEARSAL ONLY. Never loaded in a take that is delivered.
//
// Measures, on the stand-in server, how long after the microphone opens the
// first sound of the fed file reaches the page. It wraps getUserMedia, which
// a delivered take must never do, and listens on a copy of the microphone
// for the test tones of calibration-bursts.wav.
function micProbe() {
  const devices = navigator.mediaDevices;
  if (!devices || devices.__rawiProbe) return;
  devices.__rawiProbe = true;
  const send = (type, data) => {
    try {
      window.__rawiCapture(JSON.stringify(Object.assign({ wall: Date.now(), type }, data)));
    } catch (error) {
      // No binding on this page.
    }
  };
  const original = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async (constraints) => {
    send("probe_mic_request", {});
    const stream = await original(constraints);
    send("probe_mic_open", {});
    try {
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream.clone());
      const node = context.createScriptProcessor(256, 1, 1);
      let loud = false;
      let quietBlocks = 0;
      node.onaudioprocess = (event) => {
        const now = Date.now();
        const data = event.inputBuffer.getChannelData(0);
        let first = -1;
        let peak = 0;
        for (let i = 0; i < data.length; i += 1) {
          const value = Math.abs(data[i]);
          if (value > peak) peak = value;
          if (first < 0 && value > 0.05) first = i;
        }
        if (!loud && first >= 0) {
          loud = true;
          quietBlocks = 0;
          // The first loud sample was heard this long before the callback.
          const early = ((data.length - first) / context.sampleRate) * 1000;
          send("probe_burst", { wall: now, heard_wall: Math.round(now - early), peak: Math.round(peak * 1000) / 1000, rate: context.sampleRate });
        } else if (loud) {
          quietBlocks = peak < 0.02 ? quietBlocks + 1 : 0;
          if (quietBlocks > 8) loud = false;
        }
      };
      const mute = context.createGain();
      mute.gain.value = 0;
      source.connect(node);
      node.connect(mute);
      mute.connect(context.destination);
    } catch (error) {
      send("probe_error", { message: String(error) });
    }
    return stream;
  };
}
module.exports = { micProbe };
