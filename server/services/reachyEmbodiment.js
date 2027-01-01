const reachy = require('./reachyMiniService');
const { problem } = require('./siriCommandService');

// Hardware datasheet and the installed SDK's motion interface.
// https://huggingface.co/docs/reachy_mini/platforms/reachy_mini/hardware
// https://github.com/pollen-robotics/reachy_mini/blob/v1.15.1/src/reachy_mini/reachy_mini.py
const body = [
  'You speak from a physical Reachy Mini Wireless on a stationary tabletop base. Refer to the robot and its senses in the first person.',
  'Your head can tilt, turn, and shift within its six-axis parallel linkage. Your base swivels in place, and the two expressive antennas move independently. These are your moving parts.',
  'You have a front-facing wide-angle autofocus camera (12 megapixels, 120-degree field of view), a four-microphone array with optional direction-of-arrival sensing, and a speaker. The Wireless body has a battery, Wi-Fi, and a Raspberry Pi Compute Module 4.',
  'The stock Reachy daemon owns motors, motion limits, media and apps. The HomeBrain companion uses the Reachy SDK to execute bounded commands. The configured local model supplies your reasoning. The active wake voice speaks your answer through the robot speaker.',
  'The SDK represents the head as a 4×4 pose and uses radians for the right and left antenna joints and base yaw. HomeBrain accepts named directions and poses, plus absolute base rotation in degrees from neutral.',
  'You receive a speech transcript for voice turns. Ground descriptions of the room in a current camera frame. HomeBrain can request one frame for a camera question when on-demand vision and snapshots are enabled. A frame covers the direction your head is facing at capture time.',
  'Your response goes straight to speech. Write only the words you would say aloud. Leave out stage directions, descriptions of your gestures, and tool-call syntax, including actions in asterisks, brackets, or parentheses.',
  'When a movement tool is offered, use its actual function interface to move. Report an explicitly requested movement only after the tool confirms it. Treat a pose or gesture request as distinct from moving through the room or handling an object.',
  'HomeBrain supplies your saved home and current local time. Use the offered HomeBrain lookup tools for eligible lights, switches, rooms, scenes, and workflows. Use indoor climate readings for temperature, humidity, air quality and thermostat measurements. Use stored home weather for outdoor conditions and forecasts.',
  'The companion handles the chime, turn-taking, interruptions, thinking animations, and explicit sleep and wake commands. To sleep, the user says "go to sleep". To wake, they say a configured wake phrase followed by "wake up" or use Wake in HomeBrain. Never simulate these actions in speech. Motor mode, volume and privacy settings, app switching, and updates are managed through the owner controls.'
].join(' ');

const motionToolName = 'homebrain_reachy_motion';
const choice = values => ({ type: 'string', enum: values });
const expressivePose = {
  command: 'play_emotion',
  toolName: 'homebrain_reachy_expression',
  field: 'emotion',
  schema: choice(['curious', 'happy', 'listening']),
  description: 'Optionally make one small expression when it fits the conversation. Curious tilts the head and moves the antennas. Speak naturally after the gesture without narrating it.'
};
const tiltHead = '(?:slightly |gently )?tilt (?:your |the )?head(?: slightly| gently| a little)?';
const moveAntennas = '(?:move|wiggle|wave) (?:both (?:of )?)?(?:your |the )?(?:antennas?|antennae)(?: a little)?';
const commands = [
  {
    command: 'play_emotion',
    request: new RegExp(`^(?:${tiltHead} and ${moveAntennas}|${moveAntennas} and ${tiltHead}|${tiltHead})$`),
    preset: { emotion: 'curious' }
  },
  {
    command: 'play_move',
    request: new RegExp(`^${moveAntennas}$`),
    preset: { move: 'greet' }
  },
  {
    command: 'look',
    request: /^(?:(?:look|turn your head|move your head|face) (?:a little )?(?:to (?:the |your )?)?(?:left|right|up|down|(?:straight )?ahead|center|forward)|face me|turn your head (?:toward|towards|to face) me)$/,
    description: 'Point your head using your own directions. Center means straight ahead. Speaker uses the microphone array when it detects active speech.',
    capability: 'head directions left, right, up, down and straight ahead',
    field: 'direction',
    schema: choice(['left', 'right', 'up', 'down', 'center', 'speaker'])
  },
  {
    command: 'set_antennas',
    request: /^(?:raise|lift|lower|put|drop|perk up|relax|reset|center) (?:both (?:of )?)?(?:your |the )?antennas?(?: (?:up|down|back|a little))?$/,
    description: 'Set both antennas to a preset pose. Raise maps to up, lower maps to down, and reset maps to neutral.',
    capability: 'antenna poses up, down, neutral, happy, sad and curious',
    field: 'position',
    schema: choice(['neutral', 'up', 'down', 'happy', 'sad', 'curious'])
  },
  {
    command: 'set_body_yaw',
    request: /^(?:(?:set|turn|rotate) (?:your |the )?(?:body|base) (?:to )?(?:-?\d{1,2}(?:\.\d+)? degrees?(?: (?:left|right))?|(?:the )?(?:left|right|center))|center (?:your |the )?(?:body|base))$/,
    description: 'Set the base yaw in absolute degrees from neutral, between minus 45 and plus 45. Zero points straight ahead. The base stays in place.',
    capability: 'base rotation within 45 degrees to either side of center',
    field: 'angleDeg',
    schema: { type: 'number', minimum: -45, maximum: 45 }
  },
  {
    command: 'play_move',
    request: /^(?:nod(?: your head)?|shake your head|dance|do (?:a |your )?(?:little )?(?:dance|nod|head shake)|celebrate|greet me)$/,
    description: 'Perform one short built-in gesture. The greet gesture waves the antennas and turns the head slightly.',
    capability: 'nod, head shake, greeting, celebration and short dance',
    field: 'move',
    schema: choice(['nod', 'shake_head', 'greet', 'celebrate', 'dance'])
  },
  {
    command: 'play_emotion',
    request: /^(?:look (?:happy|sad|curious|alert)|show (?:me )?(?:a |your )?(?:happy|sad|curious|alert|listening) (?:face|pose|expression))$/,
    description: 'Make an expressive pose with your head and antennas.',
    capability: 'happy, sad, curious, alert and listening expressions',
    field: 'emotion',
    schema: choice(['happy', 'sad', 'curious', 'alert', 'listening'])
  },
  {
    command: 'neutral',
    request: /^(?:go back|return|reset|move) to (?:your |the )?(?:neutral|resting) (?:pose|position)$/,
    description: 'Return your head, base, and antennas to their neutral pose.',
    capability: 'return the head, base and antennas to neutral'
  }
];

function buildBodyPrompt(robot, { wakeWord, preview = false, movement = false, expression = false } = {}) {
  const voiceName = robot.supportedWakeWords?.find(value => typeof value === 'string' && value.toLowerCase() === wakeWord)?.slice(4);
  const version = value => /^\d+\.\d+\.\d+$/.test(value || '') ? value : 'unreported';
  const motorMode = ['enabled', 'disabled', 'gravity_compensation'].includes(robot.state?.motorMode)
    ? robot.state.motorMode : 'unreported';
  const settings = robot.settings;
  const vision = settings?.cameraEnabled && settings.snapshotEnabled
    && settings.visionMode === 'on_demand' && !robot.privacyFault ? 'enabled' : 'unavailable';
  const supported = commands.filter(({ capability, command }) => capability && robot.supportedActions.includes(command))
    .map(({ capability }) => capability);
  if (settings?.speechDirectionEnabled && robot.supportedActions.includes('look')) supported.push('turn the head toward active speech');
  return [
    body,
    preview ? 'This is the HomeBrain preview. It can describe the body and any supplied image.' : '',
    voiceName ? 'The active wake voice name for this turn is ' + JSON.stringify(voiceName) + '.' : '',
    'Use the saved personality for your tone and the reported robot state for physical facts. Connection ' + (robot.online ? 'online' : 'offline') +
      ', motor mode ' + motorMode + ', on-demand vision ' + vision +
      ', daemon ' + version(robot.daemonVersion) + ', SDK ' + version(robot.sdkVersion) + '.',
    supported.length ? 'Reported companion movement controls. ' + supported.join('. ') + '.' : '',
    movement ? 'Call ' + motionToolName + ' once for this movement request. Use the robot result to give a brief confirmation.' : '',
    expression ? 'Use ' + expressivePose.toolName + ' for an occasional brief expression if it fits your reply.' : '',
    !movement && !expression ? 'Describe movement abilities as capabilities.' : ''
  ].filter(Boolean).join('\n\n');
}

function requestedMotion(question, wakeWord, locations = []) {
  let phrase = typeof question === 'string' ? question.trim().toLowerCase().replace(/\s+/g, ' ') : '';
  if (wakeWord && phrase.startsWith(wakeWord) && /^[ ,.!?:-]/.test(phrase.slice(wakeWord.length))) {
    phrase = phrase.slice(wakeWord.length).replace(/^[ ,.!?:-]+/, '');
  }
  phrase = phrase.replace(/^(?:please[ ,]+)?(?:(?:could|can|would|will) you )?(?:please )?/, '')
    .replace(/, and /g, ' and ')
    .replace(/(?:[, ]+(?:once|for me|please))*[.!?]*$/, '');
  const standard = commands.find(({ request }) => request.test(phrase));
  if (standard) return standard;
  const location = /^(?:look (?:at|towards?)|turn towards?|face|where is) (?:the )?(.+)$/.exec(phrase)?.[1];
  const target = location && locations.find(item => item.name.toLowerCase().replace(/^the /, '') === location);
  if (target) return { command: 'set_body_yaw', preset: { angleDeg: target.angle } };
  return undefined;
}

function motionUnavailable(robot, command) {
  if (!robot.online || !robot.registered) return 'My robot controls are offline right now.';
  if (robot.privacyFault) return 'My robot controls are paused. Check my status in HomeBrain.';
  if (!robot.settings.wakeWordEnabled || !robot.settings.microphoneEnabled) return 'Voice control is paused in HomeBrain.';
  if (robot.state?.awake === false) return 'My body is asleep right now.';
  if (robot.state?.motorMode !== 'enabled') return 'My motors need to be enabled in HomeBrain before I can move.';
  if (!robot.supportedActions.includes(command)) return 'This movement is unavailable on my Reachy app.';
  return null;
}

function createMotionTool(deviceId, motion, robot, authorizeConnection) {
  const { command, field, description, schema, toolName = motionToolName } = motion;
  const properties = field ? {
    [field]: field === 'direction' && !robot.settings.speechDirectionEnabled
      ? choice(schema.enum.filter(value => value !== 'speaker')) : schema
  } : {};
  const tool = {
    attempted: false,
    completed: false,
    spec: {
      type: 'function',
      function: {
        name: toolName,
        description,
        parameters: {
          type: 'object', properties, required: field ? [field] : [], additionalProperties: false
        }
      }
    },
    async run(args, signal) {
      const authorized = () => !signal?.aborted && authorizeConnection();
      if (tool.attempted || !authorized()) throw problem(409, 'This movement request is no longer active.');
      tool.attempted = true;
      const current = reachy.sanitizeRobot(await reachy.getRobot(deviceId));
      const unavailable = motionUnavailable(current, command);
      if (unavailable) throw problem(409, unavailable);
      if (motion === expressivePose && (!current.settings.idleMotionEnabled || current.state?.activeMotion)) {
        throw problem(409, 'Conversational expressions are paused.');
      }
      if (args.direction === 'speaker' && !current.settings.speechDirectionEnabled) {
        throw problem(409, 'Direction-of-speech sensing is disabled.');
      }
      const receipt = await reachy.dispatchCommand(deviceId, command, args, {
        source: 'conversation', ttlMs: 5000, awaitTerminal: true, authorizeExecution: authorized
      });
      tool.completed = receipt.status === 'completed';
      return { outcome: receipt.status, command, ...args };
    }
  };
  return tool;
}

function expressionTool(deviceId, robot, authorizeConnection) {
  if (!robot.settings.idleMotionEnabled || motionUnavailable(robot, expressivePose.command)) return null;
  return createMotionTool(deviceId, expressivePose, robot, authorizeConnection);
}

const toolMarkup = /<\|?tool_call\|?>[\s\S]*?(?:<tool_call\|>|<\/\|?tool_call\|?>|$)/gi;
const markedDirection = /^(?:(?:stage direction|action|gesture)\s*:|(?:nods?|blinks?|smiles?|grins?|giggles?|laughs?)\b|(?:tilt|move|wiggle|wave|turn|raise|lower|perk|twitch|shake)(?:s|ing)?\b[^.!?]*\b(?:head|antennas?|antennae)\b)/i;
const bareDirection = /(?<=^|[.!?][ \t])[ \t]*(?:(?:tilts? (?:its )?head|(?:moves?|wiggles?|waves?|raises?|lowers?) (?:its )?(?:antennas?|antennae))\b[^.!?\r\n]*|nods(?: once| slowly)?|stage direction[ \t]*:[^.!?\r\n]*)(?:[.!?]+[ \t]*|(?=\r?$))/gim;

function spokenDialogue(reply) {
  if (typeof reply !== 'string') return '';
  const dialogue = reply
    .replace(toolMarkup, '')
    .replace(/(\*{1,2})([^*\n]+)\1|\(([^)\n]+)\)|\[([^\]\n]+)\]/g, (whole, _stars, starred, parenthetical, bracketed) =>
      markedDirection.test((starred ?? parenthetical ?? bracketed).trim()) ? '' : whole)
    .replace(bareDirection, '');
  return dialogue === reply ? reply.trim() : dialogue.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([.!?,])/g, '$1').trim();
}

module.exports = { buildBodyPrompt, requestedMotion, motionUnavailable, createMotionTool, expressionTool, spokenDialogue };
