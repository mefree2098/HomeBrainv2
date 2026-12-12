const USER_PLATFORMS = Object.freeze({
  HOMEBRAIN: 'homebrain',
  AXIOM: 'axiom',
  MUSIC: 'music'
});

const ALL_USER_PLATFORMS = Object.freeze([
  USER_PLATFORMS.HOMEBRAIN,
  USER_PLATFORMS.AXIOM,
  USER_PLATFORMS.MUSIC
]);

const DEFAULT_USER_PLATFORMS = Object.freeze({
  [USER_PLATFORMS.HOMEBRAIN]: true,
  [USER_PLATFORMS.AXIOM]: false,
  [USER_PLATFORMS.MUSIC]: false
});

function normalizeUserPlatforms(value, options = {}) {
  const defaults = options.includeDefaults === false
    ? {
        [USER_PLATFORMS.HOMEBRAIN]: false,
        [USER_PLATFORMS.AXIOM]: false,
        [USER_PLATFORMS.MUSIC]: false
      }
    : DEFAULT_USER_PLATFORMS;

  let source = {};
  if (Array.isArray(value)) {
    source = Object.fromEntries(
      ALL_USER_PLATFORMS.map((platform) => [platform, value.includes(platform)])
    );
  } else if (value && typeof value === 'object') {
    source = value;
  }

  return {
    [USER_PLATFORMS.HOMEBRAIN]: source[USER_PLATFORMS.HOMEBRAIN] === undefined
      ? defaults[USER_PLATFORMS.HOMEBRAIN]
      : Boolean(source[USER_PLATFORMS.HOMEBRAIN]),
    [USER_PLATFORMS.AXIOM]: source[USER_PLATFORMS.AXIOM] === undefined
      ? defaults[USER_PLATFORMS.AXIOM]
      : Boolean(source[USER_PLATFORMS.AXIOM]),
    [USER_PLATFORMS.MUSIC]: source[USER_PLATFORMS.MUSIC] === true
  };
}

function hasPlatformAccess(userOrPlatforms, platform) {
  if (!ALL_USER_PLATFORMS.includes(platform)) {
    return false;
  }

  const platforms = normalizeUserPlatforms(userOrPlatforms?.platforms ?? userOrPlatforms);
  return Boolean(platforms[platform]);
}

function getEnabledPlatforms(userOrPlatforms) {
  const platforms = normalizeUserPlatforms(userOrPlatforms?.platforms ?? userOrPlatforms);
  return ALL_USER_PLATFORMS.filter((platform) => Boolean(platforms[platform]));
}

function buildPlatformAccessQuery(platform) {
  if (platform === USER_PLATFORMS.HOMEBRAIN) {
    return {
      $or: [
        { [`platforms.${USER_PLATFORMS.HOMEBRAIN}`]: true },
        { [`platforms.${USER_PLATFORMS.HOMEBRAIN}`]: { $exists: false } },
        { platforms: { $exists: false } }
      ]
    };
  }

  if (platform === USER_PLATFORMS.AXIOM || platform === USER_PLATFORMS.MUSIC) {
    return {
      [`platforms.${platform}`]: true
    };
  }

  return {};
}

module.exports = {
  USER_PLATFORMS,
  ALL_USER_PLATFORMS,
  DEFAULT_USER_PLATFORMS,
  normalizeUserPlatforms,
  hasPlatformAccess,
  getEnabledPlatforms,
  buildPlatformAccessQuery
};
