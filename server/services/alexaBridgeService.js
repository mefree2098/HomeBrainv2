const crypto = require('crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const axios = require('axios');
const AlexaLinkedAccount = require('../models/AlexaLinkedAccount');
const ReverseProxyRoute = require('../models/ReverseProxyRoute');
const ReverseProxySettings = require('../models/ReverseProxySettings');
const alexaProjectionService = require('./alexaProjectionService');
const alexaCustomSkillService = require('./alexaCustomSkillService');
const deviceService = require('./deviceService');
const sceneService = require('./sceneService');
const workflowService = require('./workflowService');
const deviceUpdateEmitter = require('./deviceUpdateEmitter');
const { executeActionSequence } = require('./workflowExecutionService');
const { getConfiguredPublicOrigin } = require('../utils/publicOrigin');
const { buildSameOriginUrl, parseServiceOrigin } = require('../utils/networkSafety');
const { normalizeAlexaName, parseEndpointId } = require('../../shared/alexa/contracts');

const DEFAULT_LINK_CODE_TTL_MINUTES = 15;
const MAX_LINK_CODES = 10;
const ACCOUNT_LINK_REPLAY_TTL_MS = 15 * 60 * 1000;
const BROKER_TIMEOUT_MS = 10000;
const DEFAULT_DEVICE_UPDATE_SYNC_DEBOUNCE_MS = sanitizeDeviceUpdateSyncDebounceMs(
  process.env.HOMEBRAIN_ALEXA_DEVICE_UPDATE_SYNC_DEBOUNCE_MS,
  500
);

function trimString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeDeviceUpdateSyncDebounceMs(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : fallback;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function secureEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''), 'utf8');
  const rightBuffer = Buffer.from(String(right || ''), 'utf8');
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function getHttpErrorStatus(error) {
  return Number(error?.response?.status || error?.status || 0);
}

function getBrokerErrorMessage(error) {
  return trimString(
    error?.response?.data?.error
    || error?.response?.data?.message
    || error?.message
  );
}

function isBrokerRegistrationRecoverableError(error) {
  const status = getHttpErrorStatus(error);
  const message = getBrokerErrorMessage(error).toLowerCase();

  if (status === 404 && (
    message.includes('hub is not registered')
    || message.includes('not registered with the broker')
    || message.includes('hub not registered')
  )) {
    return true;
  }

  if (status === 401 && (
    message.includes('hub authentication failed')
    || message.includes('invalid alexa broker credentials')
  )) {
    return true;
  }

  return false;
}

function randomCodeSegment() {
  return crypto.randomBytes(2).toString('hex').toUpperCase();
}

function generateReadableLinkCode() {
  return `HBAX-${randomCodeSegment()}-${randomCodeSegment()}-${randomCodeSegment()}`;
}

function generateBrokerAccountId() {
  return `hbacct_${crypto.randomBytes(12).toString('hex')}`;
}

function normalizeLinkCode(value) {
  return String(value || '')
    .trim()
    .replace(/[−–—]/g, '-')
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase();
}

function pruneLinkCodes(codes = []) {
  const now = Date.now();
  return (Array.isArray(codes) ? codes : [])
    .filter((entry) => {
      const expiresAt = new Date(entry?.expiresAt || 0).getTime();
      return Number.isFinite(expiresAt) && expiresAt > now;
    })
    .slice(-MAX_LINK_CODES);
}

function pruneConsumedAccountLinkCodes(codes = []) {
  const now = Date.now();
  return (Array.isArray(codes) ? codes : [])
    .filter((entry) => new Date(entry?.expiresAt || 0).getTime() > now)
    .slice(-MAX_LINK_CODES);
}

function consumePendingLinkCode(codes = [], providedCode) {
  const pendingCodes = pruneLinkCodes(codes);
  const normalizedCodeHash = sha256(normalizeLinkCode(providedCode));
  const matchingCode = pendingCodes.find((entry) => secureEqual(entry.codeHash, normalizedCodeHash));

  return {
    pendingCodes,
    matchingCode,
    remainingCodes: pendingCodes.filter((entry) => entry.codeHash !== normalizedCodeHash)
  };
}

function sanitizeBrokerBaseUrl(value) {
  const normalized = String(value || '').trim();
  if (!normalized) {
    return '';
  }
  return parseServiceOrigin(normalized, 'Broker base URL');
}

function extractBearerToken(headerValue) {
  const header = String(headerValue || '').trim();
  if (header.length < 8 || header.slice(0, 7).toLowerCase() !== 'bearer ') {
    return '';
  }
  return header.slice(7).trim();
}

function buildBrokerUrl(baseUrl, pathname) {
  const origin = sanitizeBrokerBaseUrl(baseUrl);
  return buildSameOriginUrl(pathname, `${origin}/`, 'Broker request URL').toString();
}

function normalizeDirectivePayload(requestBody = {}) {
  const topLevelDirective = requestBody && typeof requestBody === 'object'
    ? requestBody
    : {};
  const directive = requestBody.directive && typeof requestBody.directive === 'object'
    ? requestBody.directive
    : topLevelDirective;
  const header = directive.header && typeof directive.header === 'object'
    ? directive.header
    : topLevelDirective.header && typeof topLevelDirective.header === 'object'
      ? topLevelDirective.header
      : {};
  const endpoint = directive.endpoint && typeof directive.endpoint === 'object'
    ? directive.endpoint
    : topLevelDirective.endpoint && typeof topLevelDirective.endpoint === 'object'
      ? topLevelDirective.endpoint
      : {};

  return {
    namespace: requestBody.namespace || directive.namespace || header.namespace || '',
    instance: requestBody.instance || directive.instance || header.instance || '',
    name: requestBody.name || directive.name || header.name || '',
    payload: requestBody.payload || directive.payload || topLevelDirective.payload || {},
    endpointId: requestBody.endpointId || endpoint.endpointId || '',
    correlationToken: requestBody.correlationToken || header.correlationToken || directive.correlationToken || '',
    messageId: requestBody.messageId || header.messageId || directive.messageId || '',
    rawDirective: directive
  };
}

function getPropertyValue(properties = [], namespace, name) {
  return (Array.isArray(properties) ? properties : [])
    .find((entry) => entry?.namespace === namespace && entry?.name === name)?.value;
}

function alexaColorToHex(color) {
  if (!color || typeof color !== 'object') {
    return null;
  }

  const hue = Number(color.hue);
  const saturation = Number(color.saturation);
  const brightness = Number(color.brightness);

  if (!Number.isFinite(hue) || !Number.isFinite(saturation) || !Number.isFinite(brightness)) {
    return null;
  }

  const s = Math.max(0, Math.min(1, saturation));
  const v = Math.max(0, Math.min(1, brightness));
  const c = v * s;
  const normalizedHue = ((hue % 360) + 360) % 360;
  const x = c * (1 - Math.abs(((normalizedHue / 60) % 2) - 1));
  const m = v - c;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (normalizedHue < 60) {
    rPrime = c;
    gPrime = x;
  } else if (normalizedHue < 120) {
    rPrime = x;
    gPrime = c;
  } else if (normalizedHue < 180) {
    gPrime = c;
    bPrime = x;
  } else if (normalizedHue < 240) {
    gPrime = x;
    bPrime = c;
  } else if (normalizedHue < 300) {
    rPrime = x;
    bPrime = c;
  } else {
    rPrime = c;
    bPrime = x;
  }

  const rgb = [rPrime, gPrime, bPrime]
    .map((value) => Math.round((value + m) * 255))
    .map((value) => Math.max(0, Math.min(255, value)))
    .map((value) => value.toString(16).padStart(2, '0'));

  return `#${rgb.join('')}`;
}

function mapThermostatModeForHomeBrain(mode) {
  const normalized = String(mode || '').trim().toUpperCase();
  switch (normalized) {
    case 'AUTO':
      return 'auto';
    case 'COOL':
      return 'cool';
    case 'HEAT':
      return 'heat';
    case 'OFF':
      return 'off';
    default:
      return '';
  }
}

function buildReadinessCheck(key, label, status, message, details = {}) {
  return {
    key,
    label,
    status,
    message,
    details
  };
}

function summarizeReadinessStatus(checks = []) {
  if ((checks || []).some((entry) => entry?.status === 'fail')) {
    return 'fail';
  }

  if ((checks || []).some((entry) => entry?.status === 'warn')) {
    return 'warn';
  }

  return 'pass';
}

function buildGroupControlAction(groupName, actionName, value) {
  const parameters = { action: actionName };
  if (value !== undefined) {
    parameters.value = value;
  }
  if (actionName === 'setbrightness') {
    parameters.brightness = value;
  }
  if (actionName === 'setcolor') {
    parameters.color = value;
  }
  if (actionName === 'settemperature') {
    parameters.temperature = value;
  }
  if (actionName === 'setcolortemperature') {
    parameters.colorTemperature = value;
  }
  if (actionName === 'setmode') {
    parameters.mode = value;
  }

  return {
    type: 'device_control',
    target: {
      kind: 'device_group',
      group: groupName
    },
    parameters
  };
}

function normalizeAlexaSpeechTarget(target, parameters = {}) {
  if (typeof target === 'string') {
    return {
      alexaDeviceId: trimString(target),
      brokerAccountId: trimString(parameters.brokerAccountId),
      deviceName: trimString(parameters.deviceName || parameters.name || parameters.label)
    };
  }

  if (!target || typeof target !== 'object' || Array.isArray(target)) {
    return {
      alexaDeviceId: trimString(parameters.alexaDeviceId || parameters.deviceId || parameters.id),
      brokerAccountId: trimString(parameters.brokerAccountId),
      deviceName: trimString(parameters.deviceName || parameters.name || parameters.label)
    };
  }

  return {
    alexaDeviceId: trimString(
      target.alexaDeviceId
      || target.deviceId
      || target.id
      || target.endpointId
      || target.value
    ),
    brokerAccountId: trimString(target.brokerAccountId || parameters.brokerAccountId),
    deviceName: trimString(
      target.deviceName
      || target.name
      || target.label
      || parameters.deviceName
      || parameters.name
      || parameters.label
    )
  };
}

function stateFromEndpoint(endpoint) {
  return {
    endpointId: endpoint.endpointId,
    entityType: endpoint.cookie?.entityType,
    entityId: endpoint.cookie?.entityId,
    properties: endpoint.state?.properties || [],
    connectivity: endpoint.state?.connectivity || 'OK'
  };
}

function reportedValues(state) {
  return {
    connectivity: state.connectivity,
    properties: state.properties.map(({ namespace, name, instance, value }) => ({ namespace, name, instance, value }))
  };
}

function fingerprint(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

class AlexaBridgeService {
  constructor(options = {}) {
    this.started = false;
    this.brokerRecoveryPromise = null;
    this.deviceUpdateSyncDebounceMs = sanitizeDeviceUpdateSyncDebounceMs(
      options.deviceUpdateSyncDebounceMs,
      DEFAULT_DEVICE_UPDATE_SYNC_DEBOUNCE_MS
    );
    this.pendingDeviceUpdateIds = new Set();
    this.reportedDeviceValues = new Map();
    this.reportedPairing = null;
    this.restartStatePath = options.restartStatePath || path.join(__dirname, '../data/alexa-restart-state.json');
    this.stopping = false;
    this.deviceUpdateSyncTimer = null;
    this.deviceUpdateSyncPromise = null;
    this.deviceUpdateRetryMs = 0;
    this.handleDeviceUpdate = this.handleDeviceUpdate.bind(this);
  }

  async ensureRegistration() {
    return alexaProjectionService.ensureBrokerRegistration();
  }

  async appendActivity(registration, entry = {}) {
    const target = registration || await this.ensureRegistration();
    target.recentActivity = [
      ...(Array.isArray(target.recentActivity) ? target.recentActivity : []),
      {
        direction: entry.direction || 'system',
        type: entry.type || 'unknown',
        status: entry.status || 'info',
        message: entry.message || '',
        details: entry.details && typeof entry.details === 'object' ? entry.details : {},
        occurredAt: entry.occurredAt || new Date()
      }
    ].slice(-50);
    await target.save();
    return target;
  }

  async getSummary() {
    const registration = await this.ensureRegistration();
    const [catalog, exposures, linkedAccounts, brokerDelivery, brokerMetrics, brokerAudit, customSkill] = await Promise.all([
      alexaProjectionService.buildCatalog(),
      alexaProjectionService.listExposureSummaries(),
      AlexaLinkedAccount.find({ hubId: registration.hubId }).sort({ linkedAt: -1 }).lean(),
      this.getBrokerDeliveryStatus(),
      this.getBrokerMetricsStatus(),
      this.getBrokerAuditLog(),
      alexaCustomSkillService.getStatusSummary()
    ]);
    const readiness = await this.getCertificationReadiness({
      registration,
      linkedAccounts,
      brokerDelivery,
      brokerMetrics
    });

    return {
      hubId: registration.hubId,
      status: registration.status,
      mode: registration.mode,
      brokerBaseUrl: registration.brokerBaseUrl,
      brokerClientId: registration.brokerClientId,
      brokerDisplayName: registration.brokerDisplayName,
      proactiveEventsEnabled: registration.proactiveEventsEnabled !== false,
      publicOrigin: registration.publicOrigin || getConfiguredPublicOrigin(),
      lastRegisteredAt: registration.lastRegisteredAt,
      lastSeenAt: registration.lastSeenAt,
      lastCatalogSyncAt: registration.lastCatalogSyncAt,
      lastCatalogSyncStatus: registration.lastCatalogSyncStatus,
      lastCatalogSyncError: registration.lastCatalogSyncError,
      lastStateSyncAt: registration.lastStateSyncAt,
      lastStateSyncStatus: registration.lastStateSyncStatus,
      lastStateSyncError: registration.lastStateSyncError,
      linkedAccounts,
      brokerDelivery,
      brokerMetrics,
      brokerAudit,
      customSkill,
      voiceUsers: await alexaCustomSkillService.listVoiceUsers(),
      readiness,
      recentActivity: Array.isArray(registration.recentActivity) ? registration.recentActivity.slice(-20).reverse() : [],
      exposureStats: {
        total: exposures.length,
        enabled: exposures.filter((entry) => entry.enabled).length,
        valid: catalog.endpoints.length
      }
    };
  }

  async getCertificationReadiness(context = {}) {
    const registration = context.registration || await this.ensureRegistration();
    const linkedAccounts = Array.isArray(context.linkedAccounts)
      ? context.linkedAccounts
      : await AlexaLinkedAccount.find({ hubId: registration.hubId }).lean();
    const brokerDelivery = context.brokerDelivery || await this.getBrokerDeliveryStatus();
    const brokerMetrics = Object.prototype.hasOwnProperty.call(context, 'brokerMetrics')
      ? context.brokerMetrics
      : await this.getBrokerMetricsStatus();
    const publicOrigin = registration.publicOrigin || getConfiguredPublicOrigin();

    let parsedOrigin = null;
    try {
      parsedOrigin = publicOrigin ? new URL(publicOrigin) : null;
    } catch (_error) {
      parsedOrigin = null;
    }

    const publicHostname = String(parsedOrigin?.hostname || '').trim().toLowerCase();
    const [reverseProxySettings, reverseProxyRoute] = await Promise.all([
      ReverseProxySettings.getSettings().catch(() => null),
      publicHostname
        ? ReverseProxyRoute.findOne({ hostname: publicHostname }).lean().catch(() => null)
        : Promise.resolve(null)
    ]);

    const certificateStatus = reverseProxyRoute?.certificateStatus || {};
    const validationStatus = reverseProxyRoute?.validation || {};
    const activeGrantCount = Number(brokerDelivery?.activeGrantCount || 0);
    const brokerAccountMetrics = brokerMetrics?.available && brokerMetrics?.metrics?.linkedAccounts
      ? brokerMetrics.metrics.linkedAccounts
      : null;
    const brokerLinkedCount = Math.max(0, Number(brokerAccountMetrics?.linked || 0));
    const brokerTokenBackedCount = Math.max(0, Number(brokerAccountMetrics?.tokenBacked || 0));
    const linkedHouseholdCount = brokerAccountMetrics
      ? brokerTokenBackedCount
      : linkedAccounts.filter((entry) => entry?.status === 'linked').length;
    const incompleteHouseholdCount = brokerAccountMetrics
      ? Math.max(0, Number(brokerAccountMetrics.pending || 0))
        + Math.max(0, Number(brokerAccountMetrics.error || 0))
        + Math.max(0, brokerLinkedCount - brokerTokenBackedCount)
      : linkedAccounts.filter((entry) => entry?.status === 'pending' || entry?.status === 'error').length;
    const checks = [];

    checks.push(
      publicOrigin
        ? buildReadinessCheck('public_origin', 'Public Origin', 'pass', `Public origin is set to ${publicOrigin}.`, {
          publicOrigin
        })
        : buildReadinessCheck('public_origin', 'Public Origin', 'fail', 'Set HOMEBRAIN_PUBLIC_BASE_URL to a public HTTPS origin before enabling Alexa publicly.')
    );

    if (publicOrigin) {
      checks.push(
        parsedOrigin?.protocol === 'https:'
          ? buildReadinessCheck('https_origin', 'HTTPS Origin', 'pass', 'The configured public origin uses HTTPS.', {
            publicOrigin
          })
          : buildReadinessCheck('https_origin', 'HTTPS Origin', 'fail', 'Alexa account linking requires an HTTPS public origin.', {
            publicOrigin
          })
      );
    }

    checks.push(
      registration.status === 'paired'
        ? buildReadinessCheck('broker_pairing', 'Broker Pairing', 'pass', 'HomeBrain is paired with the Alexa broker.', {
          mode: registration.mode,
          brokerBaseUrl: registration.brokerBaseUrl
        })
        : buildReadinessCheck('broker_pairing', 'Broker Pairing', 'fail', 'Pair HomeBrain with the Alexa broker before linking Alexa accounts.')
    );

    checks.push(
      registration.mode === 'public'
        ? buildReadinessCheck('broker_mode', 'Broker Mode', 'pass', 'The broker is paired in public mode.')
        : buildReadinessCheck('broker_mode', 'Broker Mode', 'warn', 'The broker is currently paired in private mode. Public certification requires public mode.')
    );

    checks.push(
      reverseProxyRoute?.enabled
        ? buildReadinessCheck('reverse_proxy_route', 'Reverse Proxy Route', 'pass', `A reverse-proxy route exists for ${publicHostname}.`, {
          hostname: reverseProxyRoute.hostname,
          validationStatus: reverseProxyRoute.validationStatus
        })
        : buildReadinessCheck(
          'reverse_proxy_route',
          'Reverse Proxy Route',
          publicHostname ? 'fail' : 'warn',
          publicHostname
            ? `Create and enable a reverse-proxy route for ${publicHostname}.`
            : 'A public hostname is required before route validation can be checked.'
        )
    );

    if (reverseProxyRoute?.enabled) {
      checks.push(
        reverseProxyRoute.validationStatus === 'valid'
          ? buildReadinessCheck('route_validation', 'Route Validation', 'pass', 'The reverse-proxy route validates successfully.', {
            warnings: validationStatus.warnings || []
          })
          : buildReadinessCheck('route_validation', 'Route Validation', 'fail', 'The reverse-proxy route still has blocking validation errors.', {
            errors: validationStatus.blockingErrors || [],
            warnings: validationStatus.warnings || []
          })
      );

      let tlsStatus = 'warn';
      let tlsMessage = 'TLS issuance has not completed yet.';

      if (certificateStatus.status === 'issued') {
        tlsStatus = 'pass';
        tlsMessage = `A certificate is being served for ${reverseProxyRoute.hostname}.`;
      } else if (certificateStatus.status === 'error') {
        tlsStatus = 'fail';
        tlsMessage = certificateStatus.lastError || 'Certificate issuance failed.';
      } else if (reverseProxySettings?.acmeEnv === 'staging') {
        tlsStatus = 'warn';
        tlsMessage = 'Reverse proxy is still using ACME staging. Switch to production before public certification.';
      }

      checks.push(buildReadinessCheck('tls_certificate', 'TLS Certificate', tlsStatus, tlsMessage, {
        acmeEnv: reverseProxySettings?.acmeEnv || null,
        certificateStatus
      }));
    }

    checks.push(
      registration.proactiveEventsEnabled !== false
        ? buildReadinessCheck(
          'proactive_events',
          'Proactive Events',
          activeGrantCount > 0 ? 'pass' : linkedHouseholdCount > 0 ? 'fail' : 'warn',
          activeGrantCount > 0
            ? `Alexa proactive event delivery is enabled with ${activeGrantCount} active grant(s).`
            : linkedHouseholdCount > 0
              ? 'Linked households exist, but no active Alexa event-gateway grants have been accepted yet.'
              : 'No linked Alexa households exist yet, so proactive event delivery has not been activated.'
        )
        : buildReadinessCheck('proactive_events', 'Proactive Events', 'fail', 'HomeBrain proactive Alexa event delivery is disabled.')
    );

    checks.push(
      linkedHouseholdCount > 0
        ? buildReadinessCheck(
          'linked_households',
          'Linked Households',
          incompleteHouseholdCount > 0 ? 'warn' : 'pass',
          `${linkedHouseholdCount} Alexa household(s) have durable links.${incompleteHouseholdCount > 0 ? ` ${incompleteHouseholdCount} stale or incomplete record(s) are excluded.` : ''}`
        )
        : buildReadinessCheck('linked_households', 'Linked Households', 'warn', 'No durable Alexa household links are active.')
    );

    return {
      status: summarizeReadinessStatus(checks),
      publicOrigin,
      publicHostname,
      brokerMode: registration.mode,
      brokerStatus: registration.status,
      activeGrantCount,
      linkedHouseholdCount,
      incompleteHouseholdCount,
      reverseProxy: {
        hostname: reverseProxyRoute?.hostname || publicHostname || '',
        enabled: Boolean(reverseProxyRoute?.enabled),
        validationStatus: reverseProxyRoute?.validationStatus || 'unknown',
        validationErrors: validationStatus.blockingErrors || [],
        validationWarnings: validationStatus.warnings || [],
        acmeEnv: reverseProxySettings?.acmeEnv || null
      },
      certificate: {
        status: certificateStatus.status || 'unknown',
        automaticTlsEligible: Boolean(certificateStatus.automaticTlsEligible),
        dnsReady: Boolean(certificateStatus.dnsReady),
        renewalState: certificateStatus.renewalState || 'unknown',
        servedIssuer: certificateStatus.servedIssuer || '',
        servedSubject: certificateStatus.servedSubject || '',
        servedNotAfter: certificateStatus.servedNotAfter || null,
        lastError: certificateStatus.lastError || ''
      },
      checks
    };
  }

  async listExposures() {
    return alexaProjectionService.listExposureSummaries();
  }

  async upsertExposure(entityType, entityId, updates = {}) {
    const exposure = await alexaProjectionService.upsertExposure(entityType, entityId, updates);
    void this.pushCatalogToBroker('exposure_updated').catch((error) => {
      console.warn(`AlexaBridgeService: Failed to push catalog after exposure update: ${error.message}`);
    });
    return exposure;
  }

  async bulkUpdateDeviceExposuresBySource(source, updates = {}) {
    const result = await alexaProjectionService.bulkUpdateDeviceExposuresBySource(source, updates);
    void this.pushCatalogToBroker('bulk_exposure_updated').catch((error) => {
      console.warn(`AlexaBridgeService: Failed to push catalog after bulk exposure update: ${error.message}`);
    });
    return result;
  }

  async generateLinkCode({ actor = 'system', mode = 'private', ttlMinutes = DEFAULT_LINK_CODE_TTL_MINUTES } = {}) {
    const registration = await this.ensureRegistration();
    const code = generateReadableLinkCode();
    const expiresAt = new Date(Date.now() + Math.max(1, Number(ttlMinutes || DEFAULT_LINK_CODE_TTL_MINUTES)) * 60 * 1000);

    registration.pendingLinkCodes = pruneLinkCodes([
      ...(Array.isArray(registration.pendingLinkCodes) ? registration.pendingLinkCodes : []),
      {
        codeHash: sha256(normalizeLinkCode(code)),
        codePreview: code.slice(-4),
        mode: mode === 'public' ? 'public' : 'private',
        createdBy: actor,
        createdAt: new Date(),
        expiresAt
      }
    ]);
    await registration.save();
    await this.appendActivity(registration, {
      direction: 'system',
      type: 'link_code_issued',
      status: 'success',
      message: `Issued ${mode === 'public' ? 'public' : 'private'} Alexa pairing code`,
      details: { createdBy: actor, expiresAt, mode }
    });

    return {
      hubId: registration.hubId,
      code,
      codePreview: code.slice(-4),
      mode: mode === 'public' ? 'public' : 'private',
      expiresAt,
      publicOrigin: registration.publicOrigin || getConfiguredPublicOrigin()
    };
  }

  async registerBroker(payload = {}) {
    const registration = await this.ensureRegistration();
    const providedLinkCode = String(payload.linkCode || '').trim();
    if (!providedLinkCode) {
      throw new Error('Pairing link code is required');
    }

    const { matchingCode, remainingCodes } = consumePendingLinkCode(registration.pendingLinkCodes, providedLinkCode);
    if (!matchingCode) {
      throw new Error('Pairing link code is invalid or expired');
    }

    const relayToken = crypto.randomBytes(32).toString('hex');
    registration.pendingLinkCodes = remainingCodes;
    registration.status = 'paired';
    registration.mode = payload.mode === 'public' || matchingCode.mode === 'public' ? 'public' : 'private';
    registration.brokerBaseUrl = sanitizeBrokerBaseUrl(payload.brokerBaseUrl || registration.brokerBaseUrl);
    registration.brokerClientId = String(payload.brokerClientId || '').trim();
    registration.brokerDisplayName = normalizeAlexaName(payload.brokerDisplayName, registration.brokerDisplayName || 'HomeBrain Alexa Broker');
    registration.relayToken = relayToken;
    registration.relayTokenHash = sha256(relayToken);
    registration.publicOrigin = getConfiguredPublicOrigin();
    registration.lastRegisteredAt = new Date();
    registration.lastSeenAt = new Date();
    await registration.save();

    await this.appendActivity(registration, {
      direction: 'inbound',
      type: 'broker_registered',
      status: 'success',
      message: `Broker paired in ${registration.mode} mode`,
      details: {
        brokerBaseUrl: registration.brokerBaseUrl,
        brokerClientId: registration.brokerClientId,
        brokerDisplayName: registration.brokerDisplayName
      }
    });

    return {
      success: true,
      hubId: registration.hubId,
      relayToken,
      status: registration.status,
      mode: registration.mode,
      publicOrigin: registration.publicOrigin,
      endpoints: {
        health: '/api/alexa/broker/health',
        catalog: '/api/alexa/broker/catalog',
        execute: '/api/alexa/broker/execute',
        state: '/api/alexa/broker/state',
        accounts: '/api/alexa/broker/accounts',
        linkAccount: '/api/alexa/broker/link-account',
        customSkill: '/api/alexa/broker/custom-skill'
      }
    };
  }

  async pairWithBroker(payload = {}) {
    const registration = await this.ensureRegistration();
    const brokerBaseUrl = sanitizeBrokerBaseUrl(payload.brokerBaseUrl || registration.brokerBaseUrl);
    const linkCode = String(payload.linkCode || '').trim();
    if (!brokerBaseUrl) {
      throw new Error('Broker base URL is required');
    }
    if (!linkCode) {
      throw new Error('Pairing link code is required');
    }

    const publicOrigin = registration.publicOrigin || getConfiguredPublicOrigin();
    if (!publicOrigin) {
      throw new Error('HomeBrain public origin is required before pairing the Alexa broker');
    }

    const response = await axios.post(`${brokerBaseUrl}/api/alexa/hubs/register`, {
      hubBaseUrl: publicOrigin,
      linkCode,
      mode: payload.mode === 'public' ? 'public' : 'private',
      brokerClientId: String(payload.brokerClientId || registration.brokerClientId || 'homebrain-alexa-skill').trim(),
      brokerDisplayName: normalizeAlexaName(payload.brokerDisplayName, registration.brokerDisplayName || 'HomeBrain Alexa Broker')
    }, {
      timeout: BROKER_TIMEOUT_MS,
      maxRedirects: 0,
      maxContentLength: 1024 * 1024,
      maxBodyLength: 256 * 1024,
      headers: {
        'Content-Type': 'application/json'
      }
    });

    const persistedRegistration = await this.ensureRegistration();
    if (persistedRegistration.brokerBaseUrl !== brokerBaseUrl) {
      persistedRegistration.brokerBaseUrl = brokerBaseUrl;
      persistedRegistration.lastSeenAt = new Date();
      await persistedRegistration.save();
    }

    await this.appendActivity(await this.ensureRegistration(), {
      direction: 'outbound',
      type: 'broker_pair_requested',
      status: 'success',
      message: 'HomeBrain initiated Alexa broker pairing',
      details: {
        brokerBaseUrl,
        publicOrigin
      }
    });

    return {
      success: true,
      broker: response.data?.hub || response.data,
      summary: await this.getSummary()
    };
  }

  async recoverBrokerRegistration(options = {}) {
    if (this.brokerRecoveryPromise) {
      return this.brokerRecoveryPromise;
    }

    this.brokerRecoveryPromise = this.performBrokerRegistrationRecovery(options)
      .finally(() => {
        this.brokerRecoveryPromise = null;
      });

    return this.brokerRecoveryPromise;
  }

  async performBrokerRegistrationRecovery(options = {}) {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.brokerBaseUrl) {
      return {
        skipped: true,
        reason: 'Broker is not paired or does not have a broker URL'
      };
    }

    const issued = await this.generateLinkCode({
      actor: 'system:broker-recovery',
      mode: registration.mode === 'public' ? 'public' : 'private',
      ttlMinutes: 5
    });

    await this.appendActivity(registration, {
      direction: 'system',
      type: 'broker_registration_recovery_started',
      status: 'warning',
      message: 'Alexa broker registration was missing; attempting automatic re-pair',
      details: {
        source: options.source || '',
        reason: options.reason || '',
        brokerBaseUrl: registration.brokerBaseUrl
      }
    });

    const pairResult = await this.pairWithBroker({
      brokerBaseUrl: registration.brokerBaseUrl,
      linkCode: issued.code,
      mode: registration.mode === 'public' ? 'public' : 'private',
      brokerClientId: registration.brokerClientId || 'homebrain-alexa-skill',
      brokerDisplayName: registration.brokerDisplayName || 'HomeBrain Alexa Broker'
    });

    const refreshResults = [];
    const refreshTasks = [
      ['linked_accounts', () => this.pushLinkedAccountsToBroker('broker_registration_recovery', {
        recoverOnRegistrationFailure: false
      })],
      ['catalog', () => this.pushCatalogToBroker('broker_registration_recovery', {
        recoverOnRegistrationFailure: false
      })],
      ['state', () => this.pushStateChangesToBroker([], 'broker_registration_recovery', {
        recoverOnRegistrationFailure: false
      })]
    ];

    for (const [name, task] of refreshTasks) {
      try {
        const result = await task();
        refreshResults.push({
          name,
          success: result?.success !== false,
          skipped: result?.skipped === true
        });
      } catch (error) {
        refreshResults.push({
          name,
          success: false,
          error: getBrokerErrorMessage(error) || error.message
        });
      }
    }

    const failedRefreshes = refreshResults.filter((entry) => entry.success === false);
    await this.appendActivity(await this.ensureRegistration(), {
      direction: 'system',
      type: 'broker_registration_recovery_completed',
      status: failedRefreshes.length > 0 ? 'warning' : 'success',
      message: failedRefreshes.length > 0
        ? 'Alexa broker was re-paired, but some refresh pushes failed'
        : 'Alexa broker was re-paired and refreshed successfully',
      details: {
        source: options.source || '',
        reason: options.reason || '',
        refreshResults
      }
    });

    return {
      success: true,
      repaired: true,
      pairResult,
      refreshResults
    };
  }

  async consumeLinkCodeForAccountLinking(linkCode, meta = {}) {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired') {
      throw new Error('Alexa broker is not paired');
    }

    const providedLinkCode = String(linkCode || '').trim();
    if (!providedLinkCode) {
      throw new Error('Pairing link code is required');
    }

    const normalizedCodeHash = sha256(normalizeLinkCode(providedLinkCode));
    const normalizedBrokerClientId = trimString(meta.brokerClientId);
    const recentlyConsumed = pruneConsumedAccountLinkCodes(registration.recentlyConsumedAccountLinkCodes);
    const replay = recentlyConsumed.find((entry) => (
      secureEqual(entry.codeHash, normalizedCodeHash)
      && (!trimString(entry.brokerClientId) || secureEqual(entry.brokerClientId, normalizedBrokerClientId))
    ));
    if (replay) {
      replay.brokerAccountId = trimString(replay.brokerAccountId) || generateBrokerAccountId();
      registration.recentlyConsumedAccountLinkCodes = recentlyConsumed;
      registration.lastSeenAt = new Date();
      await registration.save();
      return {
        success: true,
        hubId: registration.hubId,
        codePreview: replay.codePreview,
        mode: replay.mode,
        publicOrigin: registration.publicOrigin || getConfiguredPublicOrigin(),
        brokerClientId: replay.brokerClientId || registration.brokerClientId,
        brokerAccountId: replay.brokerAccountId,
        consumedAt: new Date(replay.consumedAt).toISOString(),
        idempotentReplay: true
      };
    }

    const { matchingCode, remainingCodes } = consumePendingLinkCode(registration.pendingLinkCodes, providedLinkCode);
    if (!matchingCode) {
      throw new Error('Pairing link code is invalid or expired');
    }

    const consumedAt = new Date();
    const brokerAccountId = generateBrokerAccountId();
    registration.pendingLinkCodes = remainingCodes;
    registration.recentlyConsumedAccountLinkCodes = pruneConsumedAccountLinkCodes([
      ...recentlyConsumed,
      {
        codeHash: normalizedCodeHash,
        codePreview: matchingCode.codePreview,
        mode: matchingCode.mode,
        brokerClientId: normalizedBrokerClientId,
        brokerAccountId,
        consumedAt,
        expiresAt: new Date(consumedAt.getTime() + ACCOUNT_LINK_REPLAY_TTL_MS)
      }
    ]);
    registration.lastSeenAt = new Date();
    await registration.save();

    await this.appendActivity(registration, {
      direction: 'inbound',
      type: 'account_link_code_consumed',
      status: 'success',
      message: 'Broker consumed Alexa account-link pairing code',
      details: {
        mode: matchingCode.mode,
        codePreview: matchingCode.codePreview,
        brokerClientId: meta.brokerClientId || '',
        actor: meta.actor || 'broker'
      }
    });

    return {
      success: true,
      hubId: registration.hubId,
      codePreview: matchingCode.codePreview,
      mode: matchingCode.mode,
      publicOrigin: registration.publicOrigin || getConfiguredPublicOrigin(),
      brokerClientId: registration.brokerClientId,
      brokerAccountId,
      consumedAt: consumedAt.toISOString(),
      idempotentReplay: false
    };
  }

  async authenticateBrokerRequest(req) {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.relayTokenHash) {
      const error = new Error('Alexa broker is not paired');
      error.status = 401;
      throw error;
    }

    const token = extractBearerToken(req.headers.authorization);
    if (!token || !secureEqual(registration.relayTokenHash, sha256(token))) {
      const error = new Error('Invalid Alexa broker credentials');
      error.status = 401;
      throw error;
    }

    const requestedHubId = String(req.headers['x-homebrain-hub-id'] || '').trim();
    if (requestedHubId && requestedHubId !== registration.hubId) {
      const error = new Error('Broker hub ID mismatch');
      error.status = 403;
      throw error;
    }

    registration.lastSeenAt = new Date();
    await registration.save();
    return registration;
  }

  async buildHealth() {
    const [summary, catalog] = await Promise.all([
      this.getSummary(),
      alexaProjectionService.buildCatalog()
    ]);

    return {
      success: true,
      hubId: summary.hubId,
      status: summary.status,
      mode: summary.mode,
      publicOrigin: summary.publicOrigin,
      brokerBaseUrl: summary.brokerBaseUrl,
      endpointsExposed: catalog.endpoints.length,
      proactiveEventsEnabled: summary.proactiveEventsEnabled,
      lastSeenAt: summary.lastSeenAt,
      generatedAt: new Date().toISOString()
    };
  }

  async getCatalog() {
    const catalog = await alexaProjectionService.buildCatalog();
    return {
      success: true,
      hubId: catalog.hubId,
      endpoints: catalog.endpoints,
      count: catalog.endpoints.length
    };
  }

  async getStateSnapshot(endpointIds = []) {
    const ids = Array.isArray(endpointIds)
      ? endpointIds.filter((entry) => typeof entry === 'string' && entry.trim())
      : [];

    const catalog = ids.length > 0
      ? await Promise.all(ids.map((endpointId) => alexaProjectionService.getStateForEndpoint(endpointId)))
      : (await alexaProjectionService.buildCatalog()).endpoints.map(stateFromEndpoint);

    return {
      success: true,
      states: catalog,
      count: catalog.length
    };
  }

  async executeDirective(body = {}) {
    const normalized = normalizeDirectivePayload(body);
    if (!normalized.endpointId) {
      throw new Error('Alexa directive endpoint ID is required');
    }
    if (!normalized.namespace || !normalized.name) {
      throw new Error('Alexa directive namespace and name are required');
    }

    const record = await alexaProjectionService.getCatalogEntryByEndpointId(normalized.endpointId);
    if (!record?.endpoint || record.validationErrors.length > 0) {
      throw new Error('Alexa endpoint is not currently valid');
    }

    const namespace = normalized.namespace;
    const name = normalized.name;
    const payload = normalized.payload || {};

    if (namespace === 'Alexa.SceneController' && (name === 'Activate' || name === 'Deactivate')) {
      if (record.exposure.entityType === 'scene') {
        const sceneCommand = {
          command: {
            source: 'alexa',
            triggerSource: 'alexa',
            reason: name === 'Deactivate' ? 'Alexa scene deactivation' : 'Alexa scene activation',
            actor: 'alexa',
            correlationId: normalized.correlationToken || normalized.messageId || normalized.endpointId
          }
        };

        const runScene = name === 'Deactivate'
          ? () => sceneService.deactivateScene(record.exposure.entityId, sceneCommand)
          : () => sceneService.activateScene(record.exposure.entityId, {
              ...sceneCommand,
              waitForCompletion: false
            });

        void Promise.resolve()
          .then(runScene)
          .catch((error) => {
            console.warn(
              `AlexaBridgeService: Alexa scene ${name.toLowerCase()} failed for ${record.exposure.entityId}: ${error.message}`
            );
          });
      } else if (record.exposure.entityType === 'workflow') {
        if (name === 'Deactivate') {
          throw new Error('Workflow scene endpoints do not support Alexa deactivation');
        }

        void workflowService.executeWorkflow(record.exposure.entityId, {
          triggerType: 'manual',
          triggerSource: 'alexa',
          context: {
            source: 'alexa',
            endpointId: normalized.endpointId
          }
        }).catch((error) => {
          console.warn(`AlexaBridgeService: Workflow Alexa activation failed for ${record.exposure.entityId}: ${error.message}`);
        });
      } else {
        throw new Error('Scene directives are only valid for Alexa scene endpoints');
      }

      return {
        success: true,
        endpointId: normalized.endpointId,
        entityType: record.exposure.entityType,
        entityId: record.exposure.entityId,
        namespace,
        name,
        correlationToken: normalized.correlationToken,
        properties: [],
        connectivity: 'OK'
      };
    } else if (record.exposure.entityType === 'device') {
      await this.executeDeviceDirective(record, namespace, name, payload, normalized.instance);
    } else if (record.exposure.entityType === 'device_group') {
      await this.executeGroupDirective(record, namespace, name, payload);
    } else {
      throw new Error(`Unsupported Alexa directive ${namespace}.${name} for ${record.exposure.entityType}`);
    }

    const state = await alexaProjectionService.getStateForEndpoint(normalized.endpointId);
    return {
      success: true,
      endpointId: normalized.endpointId,
      entityType: record.exposure.entityType,
      entityId: record.exposure.entityId,
      namespace,
      name,
      correlationToken: normalized.correlationToken,
      properties: state.properties,
      connectivity: state.connectivity
    };
  }

  async executeDeviceDirective(record, namespace, name, payload, instance = '') {
    const deviceId = record.exposure.entityId;
    const currentProperties = record.endpoint?.state?.properties || [];
    const isHarmonyDevice = deviceService.isHarmonyDevice(record.entity);
    const commandOptions = {
      command: {
        source: 'alexa',
        triggerSource: 'alexa',
        reason: `Alexa directive ${namespace}.${name}`,
        actor: 'alexa',
        correlationId: record.endpoint?.endpointId || null
      }
    };

    if (namespace === 'Alexa.PowerController') {
      const controlOptions = isHarmonyDevice
        ? {
            ...commandOptions,
            // Alexa control responses need to come back fast and should not be
            // blocked on an immediate Harmony hub re-poll after the command has
            // already been accepted.
            skipIntegrationRefresh: true,
            skipPostActionVerification: true
          }
        : commandOptions;
      await deviceService.controlDevice(deviceId, name === 'TurnOn' ? 'turn_on' : 'turn_off', undefined, controlOptions);
      return;
    }

    if (namespace === 'Alexa.BrightnessController') {
      if (name === 'SetBrightness') {
        await deviceService.controlDevice(deviceId, 'set_brightness', payload.brightness, commandOptions);
        return;
      }

      if (name === 'AdjustBrightness') {
        const current = Number(getPropertyValue(currentProperties, 'Alexa.BrightnessController', 'brightness') || 0);
        await deviceService.controlDevice(deviceId, 'set_brightness', Math.max(0, Math.min(100, current + Number(payload.brightnessDelta || 0))), commandOptions);
        return;
      }
    }

    if (namespace === 'Alexa.ColorController' && name === 'SetColor') {
      const color = alexaColorToHex(payload.color);
      if (!color) {
        throw new Error('Alexa color payload is invalid');
      }
      await deviceService.controlDevice(deviceId, 'set_color', color, commandOptions);
      return;
    }

    if (namespace === 'Alexa.ColorTemperatureController') {
      const current = Number(getPropertyValue(currentProperties, 'Alexa.ColorTemperatureController', 'colorTemperatureInKelvin') || 4000);
      if (name === 'SetColorTemperature') {
        await deviceService.controlDevice(deviceId, 'set_color_temperature', payload.colorTemperatureInKelvin, commandOptions);
        return;
      }

      if (name === 'IncreaseColorTemperature') {
        await deviceService.controlDevice(deviceId, 'set_color_temperature', current + 500, commandOptions);
        return;
      }

      if (name === 'DecreaseColorTemperature') {
        await deviceService.controlDevice(deviceId, 'set_color_temperature', current - 500, commandOptions);
        return;
      }
    }

    if (namespace === 'Alexa.ThermostatController') {
      if (name === 'SetTargetTemperature') {
        const target = require('../../shared/alexa/appliances').temperatureInFahrenheit(payload.targetSetpoint);
        await deviceService.controlDevice(deviceId, 'set_temperature', target, commandOptions);
        return;
      }

      if (name === 'AdjustTargetTemperature') {
        const current = Number(getPropertyValue(currentProperties, 'Alexa.ThermostatController', 'targetSetpoint')?.value || record.entity?.targetTemperature || 0);
        const delta = require('../../shared/alexa/appliances').temperatureInFahrenheit(payload.targetSetpointDelta, { delta: true });
        await deviceService.controlDevice(deviceId, 'set_temperature', current + delta, commandOptions);
        return;
      }

      if (name === 'SetThermostatMode') {
        const mode = mapThermostatModeForHomeBrain(payload.thermostatMode?.value || payload.thermostatMode);
        if (!mode) {
          throw new Error('Alexa thermostat mode payload is invalid');
        }
        await deviceService.controlDevice(deviceId, 'set_mode', mode, commandOptions);
        return;
      }
    }

    if (['Alexa.ModeController', 'Alexa.ToggleController'].includes(namespace)) {
      const command = require('../../shared/alexa/appliances').resolveAcDirective(record.entity, namespace, name, instance, payload);
      await deviceService.controlDevice(deviceId, command.action, command.value, commandOptions);
      return;
    }

    if (namespace === 'Alexa.LockController') {
      await deviceService.controlDevice(deviceId, name === 'Lock' ? 'lock' : 'unlock', undefined, commandOptions);
      return;
    }

    throw new Error(`Unsupported Alexa directive ${namespace}.${name}`);
  }

  async executeGroupDirective(record, namespace, name, payload) {
    const currentProperties = record.endpoint?.state?.properties || [];
    const groupName = record.entity?.name;
    if (!groupName) {
      throw new Error('Device group could not be found');
    }

    let actionName = '';
    let value;

    if (namespace === 'Alexa.PowerController') {
      actionName = name === 'TurnOn' ? 'turn_on' : 'turn_off';
    } else if (namespace === 'Alexa.BrightnessController') {
      if (name === 'SetBrightness') {
        actionName = 'set_brightness';
        value = payload.brightness;
      } else if (name === 'AdjustBrightness') {
        const current = Number(getPropertyValue(currentProperties, 'Alexa.BrightnessController', 'brightness') || 0);
        actionName = 'set_brightness';
        value = Math.max(0, Math.min(100, current + Number(payload.brightnessDelta || 0)));
      }
    } else if (namespace === 'Alexa.ColorController' && name === 'SetColor') {
      actionName = 'set_color';
      value = alexaColorToHex(payload.color);
    } else if (namespace === 'Alexa.ColorTemperatureController') {
      const current = Number(getPropertyValue(currentProperties, 'Alexa.ColorTemperatureController', 'colorTemperatureInKelvin') || 4000);
      actionName = 'set_color_temperature';
      if (name === 'SetColorTemperature') {
        value = payload.colorTemperatureInKelvin;
      } else if (name === 'IncreaseColorTemperature') {
        value = current + 500;
      } else if (name === 'DecreaseColorTemperature') {
        value = current - 500;
      }
    }

    if (!actionName) {
      throw new Error(`Unsupported Alexa group directive ${namespace}.${name}`);
    }

    const result = await executeActionSequence([buildGroupControlAction(groupName, actionName, value)], {
      context: {
        source: 'alexa',
        endpointId: record.endpoint.endpointId,
        commandContext: {
          source: 'alexa',
          triggerSource: 'alexa',
          reason: `Alexa group directive ${namespace}.${name}`,
          actor: 'alexa',
          correlationId: record.endpoint.endpointId
        }
      }
    });

    if (result.failedActions > 0) {
      const failure = result.actionResults.find((entry) => entry.success === false);
      throw new Error(failure?.error || 'Failed to execute Alexa group directive');
    }
  }

  async syncLinkedAccounts(accounts = []) {
    const registration = await this.ensureRegistration();
    const list = Array.isArray(accounts) ? accounts : [accounts];
    const persisted = [];

    for (const account of list) {
      const brokerAccountId = String(account?.brokerAccountId || account?.id || '').trim();
      if (!brokerAccountId) {
        continue;
      }

      let linkedAccount = await AlexaLinkedAccount.findOne({
        hubId: registration.hubId,
        brokerAccountId
      });

      if (!linkedAccount) {
        linkedAccount = new AlexaLinkedAccount({
          hubId: registration.hubId,
          brokerAccountId
        });
      }

      linkedAccount.alexaUserId = String(account?.alexaUserId || '').trim();
      linkedAccount.alexaAccountId = String(account?.alexaAccountId || '').trim();
      linkedAccount.alexaHouseholdId = String(account?.alexaHouseholdId || '').trim();
      linkedAccount.locale = String(account?.locale || linkedAccount.locale || 'en-US').trim() || 'en-US';
      linkedAccount.status = ['linked', 'revoked', 'pending', 'error'].includes(account?.status)
        ? account.status
        : 'error';
      if (linkedAccount.status === 'linked') {
        linkedAccount.linkedAt = account?.linkedAt ? new Date(account.linkedAt) : (linkedAccount.linkedAt || new Date());
      } else if (!linkedAccount.linkedAt && account?.linkedAt) {
        linkedAccount.linkedAt = new Date(account.linkedAt);
      }
      linkedAccount.permissions = Array.isArray(account?.permissions) ? account.permissions.filter(Boolean) : [];
      linkedAccount.acceptedGrantAt = account?.acceptedGrantAt ? new Date(account.acceptedGrantAt) : linkedAccount.acceptedGrantAt;
      linkedAccount.lastDiscoveryAt = account?.lastDiscoveryAt ? new Date(account.lastDiscoveryAt) : linkedAccount.lastDiscoveryAt;
      linkedAccount.lastSeenAt = account?.lastSeenAt ? new Date(account.lastSeenAt) : new Date();
      linkedAccount.metadata = account?.metadata && typeof account.metadata === 'object' ? account.metadata : {};
      await linkedAccount.save();
      persisted.push(linkedAccount.toObject());
    }

    await this.appendActivity(registration, {
      direction: 'inbound',
      type: 'linked_accounts_synced',
      status: 'success',
      message: `Synced ${persisted.length} Alexa linked account record(s)`,
      details: { count: persisted.length }
    });

    return persisted;
  }

  async pushLinkedAccountsToBroker(reason = 'manual', options = {}) {
    const registration = await this.ensureRegistration();
    const accounts = await AlexaLinkedAccount.find({ hubId: registration.hubId }).lean();

    return this.notifyBroker('/api/alexa/hubs/accounts', {
      hubId: registration.hubId,
      reason,
      timestamp: new Date().toISOString(),
      accounts: accounts.map((account) => ({
        brokerAccountId: account.brokerAccountId,
        alexaUserId: account.alexaUserId || '',
        alexaAccountId: account.alexaAccountId || '',
        alexaHouseholdId: account.alexaHouseholdId || '',
        locale: account.locale || 'en-US',
        status: account.status || 'linked',
        linkedAt: account.linkedAt || null,
        permissions: Array.isArray(account.permissions) ? account.permissions : [],
        acceptedGrantAt: account.acceptedGrantAt || null,
        lastDiscoveryAt: account.lastDiscoveryAt || null,
        lastSeenAt: account.lastSeenAt || null,
        metadata: account.metadata && typeof account.metadata === 'object' ? account.metadata : {}
      }))
    }, {
      type: 'linked_accounts_push',
      message: `Pushed ${accounts.length} Alexa linked account record(s) to broker (${reason})`,
      failureMessage: `Failed to push Alexa linked accounts to broker (${reason})`,
      recoverOnRegistrationFailure: options.recoverOnRegistrationFailure
    });
  }

  async notifyBroker(pathname, payload, meta = {}) {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.brokerBaseUrl || !registration.relayToken) {
      return {
        skipped: true,
        reason: 'Broker is not paired or does not have relay credentials'
      };
    }

    try {
      const response = await axios.post(buildBrokerUrl(registration.brokerBaseUrl, pathname), payload, {
        timeout: BROKER_TIMEOUT_MS,
        maxRedirects: 0,
        maxContentLength: 2 * 1024 * 1024,
        maxBodyLength: 2 * 1024 * 1024,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${registration.relayToken}`,
          'X-HomeBrain-Hub-Id': registration.hubId
        }
      });

      if (meta.kind === 'catalog') {
        registration.lastCatalogSyncAt = new Date();
        registration.lastCatalogSyncStatus = 'success';
        registration.lastCatalogSyncError = '';
      }
      if (meta.kind === 'state') {
        registration.lastStateSyncAt = new Date();
        registration.lastStateSyncStatus = 'success';
        registration.lastStateSyncError = '';
      }
      await this.appendActivity(registration, {
        direction: 'outbound',
        type: meta.type || 'broker_notify',
        status: 'success',
        message: meta.message || 'Delivered Alexa payload to broker',
        details: { pathname, status: response.status }
      });

      return {
        success: true,
        status: response.status,
        data: response.data
      };
    } catch (error) {
      const shouldRecover = meta.recoverOnRegistrationFailure !== false
        && meta.recoveryAttempt !== true
        && isBrokerRegistrationRecoverableError(error);

      if (shouldRecover) {
        try {
          await this.recoverBrokerRegistration({
            source: meta.type || pathname,
            reason: getBrokerErrorMessage(error) || error.message
          });

          const retry = await this.notifyBroker(pathname, payload, {
            ...meta,
            recoveryAttempt: true,
            recoverOnRegistrationFailure: false
          });
          return {
            ...retry,
            recovered: true
          };
        } catch (recoveryError) {
          error.recoveryError = recoveryError;
        }
      }

      if (meta.kind === 'catalog') {
        registration.lastCatalogSyncAt = new Date();
        registration.lastCatalogSyncStatus = 'failed';
        registration.lastCatalogSyncError = error.message;
      }
      if (meta.kind === 'state') {
        registration.lastStateSyncAt = new Date();
        registration.lastStateSyncStatus = 'failed';
        registration.lastStateSyncError = error.message;
      }
      await this.appendActivity(registration, {
        direction: 'outbound',
        type: meta.type || 'broker_notify',
        status: 'error',
        message: meta.failureMessage || error.message,
        details: {
          pathname,
          error: error.message,
          status: error.response?.status || null,
          recoveryError: error.recoveryError
            ? getBrokerErrorMessage(error.recoveryError) || error.recoveryError.message
            : ''
        }
      });

      throw error;
    }
  }

  async callBroker(pathname, method = 'get', body = undefined, options = {}) {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.brokerBaseUrl || !registration.relayToken) {
      return {
        skipped: true,
        reason: 'Broker is not paired or does not have relay credentials'
      };
    }

    try {
      const response = await axios({
        url: buildBrokerUrl(registration.brokerBaseUrl, pathname),
        method,
        data: body,
        timeout: BROKER_TIMEOUT_MS,
        maxRedirects: 0,
        maxContentLength: 2 * 1024 * 1024,
        maxBodyLength: 2 * 1024 * 1024,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${registration.relayToken}`,
          'X-HomeBrain-Hub-Id': registration.hubId
        }
      });

      return {
        success: true,
        status: response.status,
        data: response.data
      };
    } catch (error) {
      const shouldRecover = options.recoverOnRegistrationFailure !== false
        && options.recoveryAttempt !== true
        && isBrokerRegistrationRecoverableError(error);

      if (!shouldRecover) {
        throw error;
      }

      await this.recoverBrokerRegistration({
        source: options.source || `${method.toUpperCase()} ${pathname}`,
        reason: getBrokerErrorMessage(error) || error.message
      });

      return this.callBroker(pathname, method, body, {
        ...options,
        recoveryAttempt: true,
        recoverOnRegistrationFailure: false
      });
    }
  }

  async getBrokerDeliveryStatus() {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.brokerBaseUrl || !registration.relayToken) {
      return {
        available: false,
        reason: 'Broker is not paired yet'
      };
    }

    try {
      const result = await this.callBroker(`/api/alexa/events?hubId=${encodeURIComponent(registration.hubId)}`, 'get');
      const events = Array.isArray(result.data?.events) ? result.data.events : [];
      const permissionGrants = Array.isArray(result.data?.permissionGrants) ? result.data.permissionGrants : [];

      return {
        available: true,
        queuedCount: events.filter((entry) => entry?.status === 'queued').length,
        processingCount: events.filter((entry) => entry?.status === 'processing').length,
        deliveredCount: events.filter((entry) => entry?.status === 'delivered').length,
        failedCount: events.filter((entry) => entry?.status === 'failed').length,
        skippedCount: events.filter((entry) => entry?.status === 'skipped').length,
        activeGrantCount: permissionGrants.filter((entry) => entry?.status === 'active' && !entry?.revokedAt).length,
        grants: permissionGrants.map((entry) => ({
          permissionGrantId: entry?.permissionGrantId || '',
          brokerAccountId: entry?.brokerAccountId || '',
          status: entry?.status || 'unknown',
          eventRegion: entry?.eventRegion || '',
          acceptedAt: entry?.acceptedAt || null,
          lastUsedAt: entry?.lastUsedAt || null,
          lastRefreshedAt: entry?.lastRefreshedAt || null,
          lastError: entry?.lastError || '',
          lastErrorCode: entry?.metadata?.lastErrorCode || '',
          lastErrorStatus: Number(entry?.metadata?.lastErrorStatus || 0),
          updatedAt: entry?.updatedAt || null
        })),
        recentEvents: events.slice(0, 6).map((entry) => ({
          eventId: entry?.eventId || '',
          kind: entry?.kind || '',
          brokerAccountId: entry?.brokerAccountId || '',
          permissionGrantId: entry?.permissionGrantId || '',
          status: entry?.status || 'unknown',
          createdAt: entry?.createdAt || null,
          deliveredAt: entry?.deliveredAt || null,
          lastAttemptAt: entry?.lastAttemptAt || null,
          nextAttemptAt: entry?.nextAttemptAt || null,
          lastError: entry?.lastError || '',
          metadata: entry?.metadata && typeof entry.metadata === 'object' ? entry.metadata : {}
        }))
      };
    } catch (error) {
      return {
        available: false,
        reason: error.response?.data?.error || error.message || 'Failed to load broker delivery status'
      };
    }
  }

  async getBrokerMetricsStatus() {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.brokerBaseUrl || !registration.relayToken) {
      return {
        available: false,
        reason: 'Broker is not paired yet'
      };
    }

    try {
      const [metricsResult, readinessResult] = await Promise.all([
        this.callBroker('/api/alexa/metrics', 'get'),
        this.callBroker('/api/alexa/readiness', 'get')
      ]);

      return {
        available: true,
        metrics: metricsResult.data?.metrics || null,
        readiness: readinessResult.data?.readiness || null
      };
    } catch (error) {
      return {
        available: false,
        reason: error.response?.data?.error || error.message || 'Failed to load broker metrics'
      };
    }
  }

  async getBrokerAuditLog(limit = 20) {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.brokerBaseUrl || !registration.relayToken) {
      return {
        available: false,
        reason: 'Broker is not paired yet',
        auditLogs: []
      };
    }

    try {
      const result = await this.callBroker(`/api/alexa/audit?limit=${Math.max(1, Number(limit || 20))}`, 'get');
      return {
        available: true,
        auditLogs: Array.isArray(result.data?.auditLogs) ? result.data.auditLogs : []
      };
    } catch (error) {
      return {
        available: false,
        reason: error.response?.data?.error || error.message || 'Failed to load broker audit log',
        auditLogs: []
      };
    }
  }

  async listAlexaDevices(options = {}) {
    const registration = await this.ensureRegistration();
    const query = trimString(options.brokerAccountId)
      ? `?brokerAccountId=${encodeURIComponent(trimString(options.brokerAccountId))}`
      : '';

    try {
      const result = await this.callBroker(`/api/alexa/devices${query}`, 'get');
      if (result.skipped) {
        return {
          available: false,
          reason: result.reason,
          devices: [],
          count: 0
        };
      }

      const devices = Array.isArray(result.data?.devices) ? result.data.devices : [];
      await this.appendActivity(registration, {
        direction: 'outbound',
        type: 'alexa_devices_listed',
        status: result.data?.available === false ? 'warning' : 'success',
        message: result.data?.available === false
          ? 'HomeBrain Alexa command bridge is not available'
          : `Loaded ${devices.length} Alexa announcement target(s)`,
        details: {
          count: devices.length,
          reason: result.data?.reason || ''
        }
      });

      return {
        available: result.data?.available !== false,
        reason: result.data?.reason || '',
        devices,
        count: Number(result.data?.count ?? devices.length),
        updatedAt: result.data?.updatedAt || null
      };
    } catch (error) {
      return {
        available: false,
        reason: error.response?.data?.error || error.response?.data?.message || error.message || 'Failed to load Alexa devices',
        devices: [],
        count: 0
      };
    }
  }

  async sendAlexaSpeech(target, parameters = {}, context = {}) {
    const registration = await this.ensureRegistration();
    const resolvedTarget = normalizeAlexaSpeechTarget(target, parameters);
    const message = trimString(parameters.message || parameters.text || parameters.speech);
    if (!resolvedTarget.alexaDeviceId) {
      throw new Error('Alexa device target is required');
    }
    if (!message) {
      throw new Error('Alexa speech message is required');
    }

    const payload = {
      brokerAccountId: resolvedTarget.brokerAccountId || undefined,
      deviceName: resolvedTarget.deviceName || undefined,
      message,
      locale: trimString(parameters.locale) || undefined,
      type: trimString(parameters.type || parameters.announceType) || undefined,
      workflowId: context.workflowId || undefined,
      executionHistoryId: context.executionHistoryId || undefined,
      executionCorrelationId: context.executionCorrelationId || undefined
    };

    try {
      const result = await this.callBroker(
        `/api/alexa/devices/${encodeURIComponent(resolvedTarget.alexaDeviceId)}/speak`,
        'post',
        payload
      );
      if (result.skipped) {
        const error = new Error(result.reason || 'Alexa broker is not available');
        error.status = 503;
        throw error;
      }

      await this.appendActivity(registration, {
        direction: 'outbound',
        type: 'alexa_device_speak',
        status: 'success',
        message: `Sent Alexa announcement to ${resolvedTarget.deviceName || resolvedTarget.alexaDeviceId}`,
        details: {
          alexaDeviceId: resolvedTarget.alexaDeviceId,
          brokerAccountId: resolvedTarget.brokerAccountId || '',
          workflowId: context.workflowId || ''
        }
      });

      return {
        success: result.data?.success !== false,
        deviceId: result.data?.deviceId || resolvedTarget.alexaDeviceId,
        deviceName: result.data?.deviceName || resolvedTarget.deviceName,
        brokerAccountId: result.data?.brokerAccountId || resolvedTarget.brokerAccountId,
        message,
        providerResponse: result.data?.providerResponse || null
      };
    } catch (error) {
      await this.appendActivity(registration, {
        direction: 'outbound',
        type: 'alexa_device_speak_failed',
        status: 'error',
        message: error.response?.data?.error || error.response?.data?.message || error.message || 'Alexa announcement failed',
        details: {
          alexaDeviceId: resolvedTarget.alexaDeviceId,
          brokerAccountId: resolvedTarget.brokerAccountId || '',
          workflowId: context.workflowId || ''
        }
      }).catch(() => {});
      throw error;
    }
  }

  async flushBrokerEvents(limit = 25) {
    const registration = await this.ensureRegistration();
    const result = await this.callBroker('/api/alexa/events/flush', 'post', {
      hubId: registration.hubId,
      limit: Math.max(1, Number(limit || 25))
    });

    if (result.skipped) {
      return result;
    }

    await this.appendActivity(registration, {
      direction: 'outbound',
      type: 'broker_events_flushed',
      status: result.data?.success === true ? 'success' : 'warning',
      message: result.data?.success === true
        ? `Flushed ${Number(result.data?.processed || 0)} broker Alexa event(s)`
        : 'Broker Alexa event flush returned a non-success response',
      details: {
        processed: result.data?.processed || 0
      }
    });

    return result.data;
  }

  async syncBrokerDiscoveryForAccount(brokerAccountId) {
    const registration = await this.ensureRegistration();
    const result = await this.callBroker(`/api/alexa/households/${encodeURIComponent(String(brokerAccountId || '').trim())}/discovery-sync`, 'post', {});
    if (result.skipped) {
      return result;
    }

    await this.appendActivity(registration, {
      direction: 'outbound',
      type: 'broker_household_discovery_sync',
      status: result.data?.success === true ? 'success' : 'warning',
      message: `Requested Alexa rediscovery for household ${brokerAccountId}`,
      details: {
        brokerAccountId,
        queued: result.data?.queued || 0
      }
    });

    return result.data;
  }

  async revokeBrokerAccount(brokerAccountId, reason = 'Revoked by HomeBrain admin') {
    const registration = await this.ensureRegistration();
    const result = await this.callBroker(`/api/alexa/households/${encodeURIComponent(String(brokerAccountId || '').trim())}/revoke`, 'post', {
      reason
    });
    if (result.skipped) {
      return result;
    }

    await this.appendActivity(registration, {
      direction: 'outbound',
      type: 'broker_household_revoked',
      status: result.data?.success === true ? 'warning' : 'error',
      message: `Revoked Alexa household ${brokerAccountId}`,
      details: {
        brokerAccountId
      }
    });

    return result.data;
  }

  async pushCatalogToBroker(reason = 'manual', options = {}) {
    const catalog = await alexaProjectionService.buildCatalog();
    return this.notifyBroker('/api/alexa/hubs/catalog', {
      hubId: catalog.hubId,
      reason,
      timestamp: new Date().toISOString(),
      endpoints: catalog.endpoints
    }, {
      kind: 'catalog',
      type: 'catalog_sync',
      message: `Pushed Alexa catalog to broker (${reason})`,
      failureMessage: `Failed to push Alexa catalog to broker (${reason})`,
      recoverOnRegistrationFailure: options.recoverOnRegistrationFailure
    });
  }

  async pushStateChangesToBroker(endpointIds = [], reason = 'state_changed', options = {}) {
    const states = options.states ?? (await this.getStateSnapshot(endpointIds)).states;
    return this.notifyBroker('/api/alexa/hubs/state', {
      hubId: options.hubId ?? (await this.ensureRegistration()).hubId,
      reason,
      timestamp: new Date().toISOString(),
      states
    }, {
      kind: 'state',
      type: 'state_sync',
      message: `Pushed Alexa state changes to broker (${reason})`,
      failureMessage: `Failed to push Alexa state changes to broker (${reason})`,
      recoverOnRegistrationFailure: options.recoverOnRegistrationFailure
    });
  }

  scheduleDeviceUpdateSync() {
    if (
      this.stopping
      || this.deviceUpdateSyncTimer
      || this.deviceUpdateSyncPromise
      || this.pendingDeviceUpdateIds.size === 0
    ) {
      return;
    }

    this.deviceUpdateSyncTimer = setTimeout(() => {
      this.deviceUpdateSyncTimer = null;
      void this.flushPendingDeviceUpdates();
    }, Math.max(this.deviceUpdateSyncDebounceMs, this.deviceUpdateRetryMs));

    if (typeof this.deviceUpdateSyncTimer.unref === 'function') {
      this.deviceUpdateSyncTimer.unref();
    }
  }

  async flushPendingDeviceUpdates() {
    if (this.deviceUpdateSyncTimer) {
      clearTimeout(this.deviceUpdateSyncTimer);
      this.deviceUpdateSyncTimer = null;
    }

    if (this.deviceUpdateSyncPromise) {
      return this.deviceUpdateSyncPromise;
    }

    const deviceIds = Array.from(this.pendingDeviceUpdateIds);
    this.pendingDeviceUpdateIds.clear();
    if (deviceIds.length === 0) {
      return;
    }

    this.deviceUpdateSyncPromise = this.syncDeviceUpdatesToBroker(deviceIds)
      .then(() => { this.deviceUpdateRetryMs = 0; })
      .catch((error) => {
        this.deviceUpdateRetryMs = Math.min(60_000, Math.max(1000, this.deviceUpdateRetryMs * 2));
        deviceIds.forEach((deviceId) => this.pendingDeviceUpdateIds.add(deviceId));
        console.warn(`AlexaBridgeService: Failed to process device update for broker sync: ${error.message}`);
      })
      .finally(() => {
        this.deviceUpdateSyncPromise = null;
        this.scheduleDeviceUpdateSync();
      });

    return this.deviceUpdateSyncPromise;
  }

  async syncDeviceUpdatesToBroker(deviceIds = []) {
    const registration = await this.ensureRegistration();
    if (registration.status !== 'paired' || !registration.brokerBaseUrl) {
      return;
    }

    await this.restartStateRead;
    const pairing = fingerprint([registration.hubId, registration.brokerBaseUrl, registration.relayTokenHash]);
    if (pairing !== this.reportedPairing) {
      this.reportedDeviceValues.clear();
      this.reportedPairing = pairing;
    }
    const catalog = await alexaProjectionService.buildCatalog({ deviceUpdatesOnly: true });
    const changedIds = new Set(deviceIds.map(String));
    const currentIds = new Set();
    const states = [];
    const delivered = new Map();
    for (const endpoint of catalog.endpoints) {
      currentIds.add(endpoint.endpointId);
      const parsed = parseEndpointId(endpoint.endpointId);
      const affected = parsed?.entityType === 'device' && changedIds.has(parsed.entityId)
        || parsed?.entityType === 'device_group' && Array.isArray(endpoint.cookie?.groupDeviceIds)
          && endpoint.cookie.groupDeviceIds.some(id => changedIds.has(String(id)));
      if (!affected) continue;
      const state = stateFromEndpoint(endpoint);
      const values = fingerprint(reportedValues(state));
      if (this.reportedDeviceValues.get(endpoint.endpointId) !== values) {
        states.push(state);
        delivered.set(endpoint.endpointId, values);
      }
    }
    for (const id of this.reportedDeviceValues.keys()) {
      if (!currentIds.has(id)) this.reportedDeviceValues.delete(id);
    }
    if (states.length) {
      // If delivery is ambiguous, a later observation must reach the broker
      // even if it has reverted to the value acknowledged before this attempt.
      for (const id of delivered.keys()) this.reportedDeviceValues.delete(id);
      const result = await this.pushStateChangesToBroker([...delivered.keys()], 'device_update', { states, hubId: catalog.hubId });
      if (result?.success) {
        for (const [id, values] of delivered) this.reportedDeviceValues.set(id, values);
      }
    }
  }

  handleDeviceUpdate(devices = []) {
    const deviceIds = (Array.isArray(devices) ? devices : [])
      .map((device) => device?._id?.toString?.() || String(device?._id || ''))
      .filter(Boolean);

    deviceIds.forEach((deviceId) => this.pendingDeviceUpdateIds.add(deviceId));
    this.scheduleDeviceUpdateSync();
  }

  async consumeRestartState() {
    // The server singleton owns this file. Consume it before sending any
    // updates so an unclean exit falls back to replay on the next boot.
    const claimed = this.restartStatePath + '.consuming';
    try {
      await fs.rename(this.restartStatePath, claimed);
      const receipt = JSON.parse(await fs.readFile(claimed, 'utf8'));
      const age = Date.now() - receipt.savedAt;
      if (!(age >= 0 && age <= 10 * 60_000) || !Array.isArray(receipt.values)) return;
      const values = new Map(receipt.values);
      if (!/^[a-f0-9]{64}$/.test(receipt.pairing)
        || [...values].some(([id, hash]) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) return;
      this.reportedPairing = receipt.pairing;
      this.reportedDeviceValues = values;
      console.log(`Alexa resumed ${values.size} acknowledged endpoint states after restart`);
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Alexa restart state unavailable:', error.message);
    } finally {
      await fs.rm(claimed, { force: true }).catch(() => {});
    }
  }

  async stop() {
    this.stopping = true;
    deviceUpdateEmitter.off('devices:update', this.handleDeviceUpdate);
    clearTimeout(this.deviceUpdateSyncTimer);
    this.deviceUpdateSyncTimer = null;
    await this.restartStateRead;
    await this.deviceUpdateSyncPromise;
    if (this.pendingDeviceUpdateIds.size) await this.flushPendingDeviceUpdates();
    if (!this.reportedPairing || !this.reportedDeviceValues.size
      || this.pendingDeviceUpdateIds.size || this.deviceUpdateSyncPromise) return;
    const receipt = { savedAt: Date.now(), pairing: this.reportedPairing, values: [...this.reportedDeviceValues] };
    const temp = this.restartStatePath + '.tmp';
    await fs.writeFile(temp, JSON.stringify(receipt), { mode: 0o600 });
    await fs.rename(temp, this.restartStatePath);
    console.log(`Alexa saved ${receipt.values.length} acknowledged endpoint states for restart`);
  }

  start() {
    if (this.started) {
      return;
    }

    this.restartStateRead = this.consumeRestartState();
    deviceUpdateEmitter.on('devices:update', this.handleDeviceUpdate);
    this.started = true;
  }
}

const alexaBridgeService = new AlexaBridgeService();

module.exports = alexaBridgeService;
module.exports.AlexaBridgeService = AlexaBridgeService;
module.exports.alexaColorToHex = alexaColorToHex;
module.exports.mapThermostatModeForHomeBrain = mapThermostatModeForHomeBrain;
module.exports.normalizeDirectivePayload = normalizeDirectivePayload;
module.exports.generateReadableLinkCode = generateReadableLinkCode;
