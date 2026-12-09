const { normal } = require('./appleHome/catalog');

const filler = new Set(['a', 'an', 'the', 'my', 'our', 'in', 'of', 'for', 'at', 'by', 'near', 'next', 'to']);
const lightWords = /^(?:lights?|lamps?|bulbs?|lightbulbs?|lighting)$/;
const pluralLights = '(?:lights|lamps|bulbs|lightbulbs|lighting)';
const onlyLights = new RegExp(`^${pluralLights}$`);
const lightsThenRoom = new RegExp(`^${pluralLights} (?:in|for|of) (?:the )?(.+)$`);
const roomThenLights = new RegExp(`^(.+) ${pluralLights}$`);
const allLights = /^all (?:of )?(?:the )?/;
const commandIntro = /^(?:(?:and|okay|ok|now|please)[, ]+)*(?:(?:can|could|would|will) you[, ]+)?(?:please[, ]+)?/;
const toggle = /^(?:turn|switch|get) (?:(?:back )?(on|off) (.+)|(.+?) (?:back )?(on|off))$/;
const dim = /^(?:dim|brighten|set(?: the brightness (?:of|for))?) (.+?) to (\d{1,3})\s*(?:percent|%)$/;
const reference = /^(?:it|them|those|these|(?:those|these|the same) (?:lights|lamps|bulbs))$/;
const here = /^(?:the )?(?:lights|lamps|bulbs|lighting) (?:in )?(?:here|this room)$/;
const lighting = /\b(?:lights?|lamps?|bulbs?|lightbulbs?|lighting)\b/;
const otherRequest = /[,;:]|\b(?:and|or|then|except|unless|instead|without|because|if|when)\b/;

function spoken(value) {
  return normal(value).replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');
}

function commandPhrase(value) {
  const phrase = normal(value).replace(commandIntro, '');
  let end = phrase.length;
  while (end > 0 && '.?!'.includes(phrase[end - 1])) end--;
  const words = phrase.slice(0, end).split(' ');
  while (['please', 'now'].includes(words.at(-1)?.replace(/,$/, ''))) words.pop();
  return words.join(' ').replace(/,$/, '');
}

function spokenLightControl(phrase) {
  const power = toggle.exec(phrase);
  const brightness = dim.exec(phrase);
  if (!power && !brightness) return null;
  const name = power ? power[2] || power[3] : brightness[1];
  if (name.length > 120 || otherRequest.test(name)) return null;
  const context = reference.test(name) ? 'previous' : here.test(name) ? 'room' : null;
  if (!context && !lighting.test(name)) return null;
  if (power) return { operation: 'turn_' + (power[1] || power[4]), kind: 'device', name, context };
  return { operation: 'set_brightness', kind: 'device', name, brightness: Number(brightness[2]), context };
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
  return (!roomName || roomName === 'unassigned') && nameContains(target, room);
}

function nameContains(target, term) {
  return ` ${spoken(target.name)} `.includes(` ${term} `);
}

function namedLightTarget(targets, term) {
  const lights = targets.filter(target => target.kind === 'device' && target.type === 'light' && nameContains(target, term));
  if (!lights.length) return null;
  const actions = ['turn_on', 'turn_off'];
  if (lights.every(light => light.actions.includes('set_brightness'))) actions.push('set_brightness');
  return { kind: 'named_lights', id: term, name: `${term} lights`, actions, members: lights.map(light => light.id) };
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
  const request = spoken(input.name);
  const room = spoken(input.room);
  const canMatchLights = !input.kind || input.kind === 'device';
  const unqualified = request.replace(allLights, '');
  const all = canMatchLights && unqualified !== request && Boolean(roomLightsName(unqualified, room));
  const name = all ? unqualified : request;
  const candidates = targets.filter(target => target.kind !== 'room' && target.kind !== 'named_lights'
    && (!input.kind || target.kind === input.kind)
    && (!room || inRoom(target, room) || (name && namedForRoom(target, room))));
  const visible = matches => input.onOnly
    ? matches.filter(target => target.kind === 'device' && target.on === true)
    : matches;
  if (!name) return visible(candidates);

  const exact = candidates.filter(target => [target.name, ...(target.aliases || [])].some(label => spoken(label) === name));
  if (exact.length && !all) return visible(exact);

  const roomName = canMatchLights && roomLightsName(name, room);
  if (roomName) {
    const rooms = targets.filter(target => target.kind === 'room' && inRoom(target, roomName));
    if (rooms.length) {
      return input.operation === 'list'
        ? visible(candidates.filter(target => target.type === 'light' && inRoom(target, roomName)))
        : rooms;
    }
    const mainLights = candidates.filter(target => target.type === 'light' && spoken(target.name) === roomName
      && (inRoom(target, roomName) || namedForRoom(target, roomName)));
    if (mainLights.length && !all) return visible(mainLights);
    const named = namedLightTarget(targets, roomName);
    if (named) {
      if (input.operation !== 'list') return [named];
      const members = new Set(named.members);
      return visible(targets.filter(target => target.kind === 'device' && members.has(target.id)));
    }
  }

  return visible(exact.length ? exact : bestSpokenMatches(candidates, name, room));
}

module.exports = { commandPhrase, matchingTargets, namedLightTarget, spokenLightControl };
