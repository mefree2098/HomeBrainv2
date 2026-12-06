const { normal } = require('./appleHome/catalog');

const filler = new Set(['a', 'an', 'the', 'my', 'our', 'in', 'of', 'for', 'at', 'by', 'near', 'next', 'to']);
const lightWords = /^(?:lights?|lamps?|bulbs?|lightbulbs?|lighting)$/;
const pluralLights = '(?:lights|lamps|bulbs|lightbulbs|lighting)';
const onlyLights = new RegExp(`^${pluralLights}$`);
const lightsThenRoom = new RegExp(`^${pluralLights} (?:in|for|of) (?:the )?(.+)$`);
const roomThenLights = new RegExp(`^(.+) ${pluralLights}$`);

function spoken(value) {
  return normal(value).replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');
}

function words(value, kind) {
  return spoken(value).split(' ').filter(word => word && !filler.has(word)).map(word => {
    if (kind === 'device' && lightWords.test(word)) return 'light';
    if (kind === 'device' && word === 'switches') return 'switch';
    return word;
  }).filter(word => kind !== 'scene' || word !== 'scene')
    .filter(word => kind !== 'workflow' || !['workflow', 'routine'].includes(word));
}

function roomLightsName(name, room) {
  if (room && onlyLights.test(name)) return room;
  const fromPhrase = name.match(lightsThenRoom)?.[1] || name.match(roomThenLights)?.[1];
  return !room || fromPhrase === room ? fromPhrase : undefined;
}

function inRoom(target, room) {
  return spoken(target.room) === room;
}

function namedForRoom(target, room) {
  const roomName = spoken(target.room);
  const name = spoken(target.name);
  return (!roomName || roomName === 'unassigned') && (name === room || name.startsWith(`${room} `));
}

function bestSpokenMatches(candidates, name, room) {
  let highest = 0;
  let matches = [];
  for (const candidate of candidates) {
    const requested = words(name, candidate.kind);
    if (!requested.length) continue;
    const labels = [candidate.name, ...(candidate.aliases || [])];
    const roomName = spoken(candidate.room);
    if (roomName && roomName !== 'unassigned') labels.push(`${candidate.room} ${candidate.name}`);
    let score = 0;
    for (const label of labels) {
      const available = words(label, candidate.kind);
      if (available.join('') === requested.join('')) score = Math.max(score, 2);
      if ((requested.length > 1 || room) && requested.every(word => available.includes(word))) {
        score = Math.max(score, 1);
      }
    }
    if (score && score >= highest) {
      if (score > highest) matches = [];
      highest = score;
      matches.push(candidate);
    }
  }
  return matches;
}

function matchingTargets(targets, input) {
  const name = spoken(input.name);
  const room = spoken(input.room);
  const candidates = targets.filter(target => target.kind !== 'room'
    && (!input.kind || target.kind === input.kind)
    && (!room || inRoom(target, room) || (name && namedForRoom(target, room))));
  const visible = matches => input.onOnly
    ? matches.filter(target => target.kind === 'device' && target.on === true)
    : matches;
  if (!name) return visible(candidates);

  const exact = candidates.filter(target => [target.name, ...(target.aliases || [])].some(label => spoken(label) === name));
  if (exact.length) return visible(exact);

  const roomName = (!input.kind || input.kind === 'device') && roomLightsName(name, room);
  if (roomName) {
    const rooms = targets.filter(target => target.kind === 'room' && inRoom(target, roomName));
    if (rooms.length) {
      return input.operation === 'list'
        ? visible(candidates.filter(target => target.type === 'light' && inRoom(target, roomName)))
        : rooms;
    }
    const mainLights = candidates.filter(target => target.type === 'light' && spoken(target.name) === roomName
      && (inRoom(target, roomName) || namedForRoom(target, roomName)));
    if (mainLights.length) return visible(mainLights);
  }

  return visible(bestSpokenMatches(candidates, name, room));
}

module.exports = { matchingTargets };
