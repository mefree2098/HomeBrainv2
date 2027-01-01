const assert = require('node:assert/strict');
const test = require('node:test');
const { HomeBrainRemoteDevice } = require('./index');

// ONNX IR 8, opset 13. ReduceMean(audio: float[1,1,16000]) -> score: float[1,1,1].
// A deterministic CPU model exercises the native binding without downloading weights.
const model = Buffer.from(
  'CAg6XQoaCgVhdWRpbxIFc2NvcmUiClJlZHVjZU1lYW4SBHdha2VaHAoFYXVkaW8SEwoRCAESDQoCCAEKAggBCgMIgH1iGwoFc2NvcmUSEgoQCAESDAoCCAEKAggBCgIIAUICEA0=',
  'base64'
);

test('native ONNX wake-word session initializes, warms up and scores PCM frames', async (t) => {
  const device = new HomeBrainRemoteDevice({ audio: {}, wakeWord: {} });
  const info = await device.createOnnxWakeWordSession({ label: 'Test', path: model });
  assert.ok(info);
  t.after(() => info.session.release());
  await device.warmUpWakeWordSession(info);
  const frame = new Float32Array(16000);
  assert.equal(await info.run(frame), 0);
  frame.fill(1, 8000);
  assert.equal(await info.run(frame), 0.5);
});
