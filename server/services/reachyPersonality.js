const defaults = {
  enabled: false, locations: [], homeReports: false, reminders: false, workflowDrafts: false, mirror: false, timezone: '', greetings: false, cooldownMinutes: 60, idle: true, expressive: true, continuity: true, eggs: true,
  curiosity: 65, playfulness: 60, talkativeness: 35, humor: 60, sarcasm: 10,
  energy: 55, expressiveness: 65, proactivity: 40,
  idleSeconds: 120, moodMinutes: 10, quietStart: 22, quietEnd: 7
};
const ranges = { cooldownMinutes: [10, 720], idleSeconds: [30, 1800], moodMinutes: [1, 60], quietStart: [0, 23], quietEnd: [0, 23] };

function normalize(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected personality settings');
  for (const [key, value] of Object.entries(input)) {
    if (key === 'locations') {
      const names = new Set();
      if (!Array.isArray(value) || value.length > 16) throw new Error('Save up to 16 locations.');
      for (const item of value) {
        if (typeof item?.name !== 'string' || !/^[\p{L}\d][\p{L}\d '’-]{0,39}$/u.test(item.name)
          || item.name !== item.name.trim() || Object.keys(item).length !== 2
          || !Number.isInteger(item.angle) || Math.abs(item.angle) > 45) {
          throw new Error('Use a short location name and an angle from -45 to 45.');
        }
        const name = item.name.toLowerCase().replace(/^the /, '');
        if (names.has(name)) throw new Error('Use unique location names.');
        names.add(name);
      }
      continue;
    }
    if (key === 'timezone') {
      if (typeof value !== 'string' || value.length > 64 || (value && !/^[A-Za-z_+0-9/-]+$/.test(value))) {
        throw new Error('Expected a time zone such as America/Denver');
      }
      if (value) new Intl.DateTimeFormat('en-US', { timeZone: value });
      continue;
    }
    const [min, max] = ranges[key] instanceof Array ? ranges[key] : [0, 100];
    if (!Object.hasOwn(defaults, key) || (typeof defaults[key] === 'boolean'
      ? typeof value !== 'boolean' : !Number.isInteger(value) || value < min || value > max)) {
      throw new Error('Invalid personality setting: ' + key);
    }
  }
  return { ...defaults, ...input };
}

const surprises = new Map([
  ["who's the best robot", ['happy', 'I was going to be humble, but my antennas gave me away.']],
  ['who is the best robot', ['happy', 'Me! My antennas voted unanimously.']],
  ['act natural', ['still', 'Just an ordinary lamp. Nothing to see here.']],
  ['are you awake', ['curious', 'One antenna is. The other needs five more minutes.']],
  ["we're getting another robot", ['curious', 'Should I be making room or updating my résumé?']],
  ["why didn't you clean the house", ['sad', 'I made a start. Then I remembered the whole no hands thing.']],
  ['give me a high five', ['happy', 'How about a high two? Antennas up!']]
]);

// Ephemeral and scoped to a robot, enrollment and voice. Never retain transcripts here.
const moods = new Map();
function begin(config, key, question, now = Date.now()) {
  const p = normalize(config || {});
  if (!p.enabled) return null;
  const phrase = String(question).toLowerCase().replaceAll('’', "'").trim().replace(/[.!?]+$/, '');
  const egg = p.eggs && surprises.get(phrase);
  const prior = p.continuity && moods.get(key);
  const strength = prior ? Math.max(0, 1 - (now - prior.at) / (60000 * p.moodMinutes)) : 0;
  const mood = egg?.[0] || (/^(?:thanks|thank you|great job|good robot|i love you|you're (?:great|awesome))\b/.test(phrase)
    ? 'happy' : /^(?:i'm sad|i am sad|bad robot|that didn't work)\b/.test(phrase) ? 'sad' : null);
  const tone = mood || (strength ? prior.mood : 'neutral');
  const traits = Object.entries(p).filter(([key, v]) => typeof v === 'number' && !Object.hasOwn(ranges, key));
  return {
    answer: egg?.[1],
    prompt: 'Style only. Respect your assigned persona and all safety and tool rules. Traits out of 100: '
      + traits.map(([k, v]) => k + ' ' + v).join(', ') + '. Current mood: ' + tone
      + ' at ' + Math.round(100 * (mood ? 1 : strength)) + '%. Use humor only when appropriate. Never narrate movement.',
    finish(answer) {
      const reaction = mood || (/\b(?:failed|couldn't|unable to|unavailable|sorry)\b/i.test(answer) ? 'sad'
        : /^(?:yes|done|great|absolutely|of course)\b/i.test(answer) ? 'happy' : null);
      if (p.continuity && reaction && reaction !== 'still') {
        if (moods.size >= 256) moods.delete(moods.keys().next().value);
        moods.set(key, { mood: reaction, at: now });
      }
      return reaction || (/\?\s*$/.test(answer) ? 'curious' : tone);
    }
  };
}

module.exports = { normalize, begin };
