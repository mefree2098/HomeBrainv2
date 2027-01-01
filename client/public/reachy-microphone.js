// Mono PCM in the call's 16 kHz audio context. No monitoring on local speakers.
class ReachyMicrophone extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0]
    if (channel) this.port.postMessage(Int16Array.from(channel, x => Math.max(-1, Math.min(1, x)) * 32767))
    return true
  }
}
registerProcessor("reachy-microphone", ReachyMicrophone)
