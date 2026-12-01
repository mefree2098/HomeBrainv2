const axios = require('axios');
const SmartThingsIntegration = require('../models/SmartThingsIntegration');
const Settings = require('../models/Settings');
const Device = require('../models/Device');
const deviceEnergySampleService = require('./deviceEnergySampleService');
const deviceUpdateEmitter = require('./deviceUpdateEmitter');
const { mapSmartThingsDeviceType } = require('./deviceTypeClassification');
const { isSafeObjectKey } = require('../utils/stringSafety');

function trimString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

const SHOULD_LOG_SMARTTHINGS_SYNC = process.env.SMARTTHINGS_SYNC_LOGGING === 'true';
const ACCESS_TOKEN_SOFT_EXPIRY_GRACE_MS = 5 * 60 * 1000;
const TRANSIENT_SMARTTHINGS_ERROR_CODES = new Set([
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENETDOWN',
  'ENETUNREACH',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ETIMEDOUT',
  'TIMEOUT'
]);
const DEFAULT_CAPABILITY_SUBSCRIPTIONS = [
  { capability: 'switch', attribute: 'switch' },
  { capability: 'switchLevel', attribute: 'level' },
  { capability: 'lock', attribute: 'lock' },
  { capability: 'temperatureMeasurement', attribute: 'temperature' },
  { capability: 'thermostatOperatingState', attribute: 'thermostatOperatingState' },
  { capability: 'thermostatMode', attribute: 'thermostatMode' },
  { capability: 'contactSensor', attribute: 'contact' },
  { capability: 'motionSensor', attribute: 'motion' },
  { capability: 'presenceSensor', attribute: 'presence' },
  { capability: 'powerMeter', attribute: 'power' },
  { capability: 'energyMeter', attribute: 'energy' },
  { capability: 'powerConsumptionReport', attribute: 'powerConsumption' },
  { capability: 'dryerOperatingState', attribute: 'machineState' },
  { capability: 'washerOperatingState', attribute: 'machineState' },
  { capability: 'waterSensor', attribute: 'water' },
  { capability: 'humidityMeasurement', attribute: 'humidity' },
  { capability: 'battery', attribute: 'battery' },
  { capability: 'smokeDetector', attribute: 'smoke' },
  { capability: 'carbonMonoxideDetector', attribute: 'carbonMonoxide' },
  { capability: 'tamperAlert', attribute: 'tamper' },
  { capability: 'accelerationSensor', attribute: 'acceleration' },
  { capability: 'alarm', attribute: 'alarm' },
  { capability: 'valve', attribute: 'valve' }
];

class SmartThingsService {
  constructor() {
    this.baseUrl = 'https://api.smartthings.com/v1';
    this.authUrl = 'https://api.smartthings.com/oauth/authorize';
    this.tokenUrl = 'https://api.smartthings.com/oauth/token';
    this.roomsCache = new Map();
    this.locationNameCache = new Map();
    this.deviceStatusSyncIntervalMs = Number(process.env.SMARTTHINGS_DEVICE_SYNC_INTERVAL_MS || 5 * 60 * 1000);
    this.deviceStatusSyncTimer = null;
    this.deviceStatusSyncInProgress = false;
    this.subscriptionRefreshIntervalMs = Number(process.env.SMARTTHINGS_SUBSCRIPTION_REFRESH_INTERVAL_MS || 24 * 60 * 60 * 1000);
    this.subscriptionRefreshTimer = null;
    this.subscriptionRefreshInProgress = false;
    this.webhookEventFreshnessMs = Number(process.env.SMARTTHINGS_WEBHOOK_EVENT_STALENESS_MS || 5 * 60 * 1000);
    this.disablePollingWhenWebhookHealthy = process.env.SMARTTHINGS_DISABLE_POLLING_ON_WEBHOOK === 'false' ? false : true;
    this.forceDevicePolling = process.env.SMARTTHINGS_FORCE_DEVICE_POLLING === 'true';
    this.backgroundTasksEnabled = process.env.SMARTTHINGS_BACKGROUND_TASKS !== 'false' && process.env.NODE_ENV !== 'test';
    this.connectionBootstrapInProgress = false;
    this.refreshAccessTokenPromise = null;
    this.lastRecordedConnectionState = null;
    this.lastSuccessfulDeviceSyncAt = 0;
  }

  startBackgroundTasks() {
    if (this.backgroundTasksEnabled && this.deviceStatusSyncIntervalMs > 0) {
      this.startDeviceStatusSync();
    }
    if (this.backgroundTasksEnabled && this.subscriptionRefreshIntervalMs > 0) {
      this.startSubscriptionRenewalTask();
    }
  }

  async withTimeout(taskPromise, timeoutMs = 4000, label = 'operation') {
    const boundedTimeoutMs = Math.max(500, Math.min(Number(timeoutMs) || 4000, 15000));
    let timer = null;

    try {
      return await Promise.race([
        taskPromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            const timeoutError = new Error(`${label} timed out after ${boundedTimeoutMs}ms`);
            timeoutError.code = 'TIMEOUT';
            reject(timeoutError);
          }, boundedTimeoutMs);
          if (typeof timer.unref === 'function') {
            timer.unref();
          }
        })
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  resolveSmartThingsEndpoint(href) {
    if (!href || typeof href !== 'string') {
      return null;
    }

    if (/^https?:\/\//i.test(href)) {
      try {
        const url = new URL(href);
        return `${url.pathname}${url.search || ''}`;
      } catch (error) {
        console.warn(`SmartThingsService: Failed to parse SmartThings href "${href}": ${error.message}`);
        return null;
      }
    }

    return href;
  }

  getDefaultCapabilitySubscriptions() {
    return DEFAULT_CAPABILITY_SUBSCRIPTIONS.map(subscription => ({ ...subscription }));
  }

  cloneSmartThingsValue(value) {
    if (value === undefined) {
      return undefined;
    }

    if (value === null) {
      return null;
    }

    return JSON.parse(JSON.stringify(value));
  }

  setNestedSmartThingsValue(target, path, value) {
    if (
      !target
      || typeof target !== 'object'
      || !Array.isArray(path)
      || path.length === 0
      || !path.every((key) => isSafeObjectKey(key))
    ) {
      return;
    }

    let current = target;
    for (let index = 0; index < path.length - 1; index += 1) {
      const key = path[index];
      const existing = Object.prototype.hasOwnProperty.call(current, key)
        ? Reflect.get(current, key)
        : null;
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
        Reflect.set(current, key, {});
      }
      current = Reflect.get(current, key);
    }

    Reflect.set(current, path[path.length - 1], value);
  }

  buildSmartThingsAttributeSnapshots(statusPayload) {
    const sourceStatus = statusPayload && typeof statusPayload === 'object'
      ? statusPayload
      : {};
    const statusComponents = sourceStatus?.components && typeof sourceStatus.components === 'object'
      ? sourceStatus.components
      : (sourceStatus?.main && typeof sourceStatus.main === 'object'
        ? { main: sourceStatus.main }
        : {});

    const values = { byComponent: {} };
    const metadata = { byComponent: {} };

    Object.entries(statusComponents).forEach(([componentId, capabilityMap]) => {
      if (!capabilityMap || typeof capabilityMap !== 'object') {
        return;
      }

      if (!values.byComponent[componentId]) {
        values.byComponent[componentId] = {};
      }
      if (!metadata.byComponent[componentId]) {
        metadata.byComponent[componentId] = {};
      }

      Object.entries(capabilityMap).forEach(([capabilityId, capabilityState]) => {
        if (!capabilityState || typeof capabilityState !== 'object') {
          return;
        }

        const keys = Object.keys(capabilityState);
        const hasNamedAttributes = keys.some((key) => key !== 'value');

        keys.forEach((attributeId) => {
          if (attributeId === 'value' && hasNamedAttributes) {
            return;
          }

          const attributeState = capabilityState[attributeId];
          const hasWrappedValue = attributeState && typeof attributeState === 'object' && Object.prototype.hasOwnProperty.call(attributeState, 'value');
          const rawValue = hasWrappedValue ? attributeState.value : attributeState;
          const detail = {
            value: this.cloneSmartThingsValue(rawValue),
            unit: hasWrappedValue ? (attributeState.unit ?? null) : null,
            data: hasWrappedValue ? this.cloneSmartThingsValue(attributeState.data ?? null) : null,
            timestamp: hasWrappedValue && attributeState.timestamp ? attributeState.timestamp : null,
            componentId,
            capability: capabilityId,
            attribute: attributeId
          };

          this.setNestedSmartThingsValue(
            values.byComponent[componentId],
            [capabilityId, attributeId],
            detail.value
          );
          this.setNestedSmartThingsValue(
            metadata.byComponent[componentId],
            [capabilityId, attributeId],
            detail
          );

          if (componentId === 'main') {
            this.setNestedSmartThingsValue(values, [capabilityId, attributeId], detail.value);
            this.setNestedSmartThingsValue(metadata, [capabilityId, attributeId], detail);
          }
        });
      });
    });

    return {
      values,
      metadata
    };
  }

  collectSmartThingsComponentMetadata(device) {
    if (!Array.isArray(device?.components)) {
      return [];
    }

    return device.components.map((component) => ({
      id: component?.id || 'main',
      label: component?.label || component?.name || '',
      categories: this.cloneSmartThingsValue(component?.categories || []),
      capabilities: this.cloneSmartThingsValue(component?.capabilities || [])
    }));
  }

  buildSubscriptionPayload(locationId, descriptor = {}) {
    if (!descriptor || typeof descriptor !== 'object') {
      throw new Error('Subscription descriptor must be an object');
    }

    const sourceType = descriptor.sourceType || (descriptor.deviceId ? 'DEVICE' : 'CAPABILITY');
    const stateChangeOnly = descriptor.stateChangeOnly !== false;
    const value = descriptor.value || '*';

    if (sourceType === 'DEVICE') {
      const deviceId = descriptor.deviceId ? descriptor.deviceId.trim() : '';
      if (!deviceId) {
        throw new Error('Device subscription requires deviceId');
      }

      return {
        sourceType: 'DEVICE',
        device: {
          deviceId,
          componentId: descriptor.componentId ? descriptor.componentId.trim() : 'main',
          capability: descriptor.capability ? descriptor.capability.trim() : '*',
          attribute: descriptor.attribute ? descriptor.attribute.trim() : '*',
          stateChangeOnly,
          value,
          subscriptionName: descriptor.subscriptionName ? descriptor.subscriptionName.trim() : undefined
        }
      };
    }

    if (!locationId) {
      throw new Error('Capability subscription requires locationId');
    }

    const capability = descriptor.capability ? descriptor.capability.trim() : '';
    if (!capability) {
      throw new Error('Capability subscription requires capability name');
    }

    const attribute = descriptor.attribute ? descriptor.attribute.trim() : '*';

    const payload = {
      sourceType: 'CAPABILITY',
      capability: {
        locationId,
        capability,
        attribute,
        stateChangeOnly,
        value,
        subscriptionName: descriptor.subscriptionName ? descriptor.subscriptionName.trim() : undefined
      }
    };

    if (descriptor.componentId) {
      payload.capability.componentId = descriptor.componentId.trim();
    }

    return payload;
  }

  getLastWebhookActivity(integration) {
    if (!integration || typeof integration !== 'object') {
      return null;
    }

    const candidates = [
      integration?.webhook?.lastEventReceivedAt,
      integration?.webhook?.lastLifecycleHandledAt,
      integration?.webhook?.lastSubscriptionSync,
      integration?.lastSync
    ];

    const timestamps = candidates
      .map((value) => {
        if (!value) {
          return null;
        }
        const date = value instanceof Date ? value : new Date(value);
        const time = date.getTime();
        return Number.isNaN(time) ? null : time;
      })
      .filter((value) => typeof value === 'number');

    if (timestamps.length === 0) {
      return null;
    }

    return Math.max(...timestamps);
  }

  isWebhookFresh(integration) {
    const lastActivity = this.getLastWebhookActivity(integration);
    if (!lastActivity) {
      return false;
    }

    const freshnessThreshold = Math.max(0, this.webhookEventFreshnessMs);
    return Date.now() - lastActivity <= freshnessThreshold;
  }

  shouldSkipDevicePolling({ integration, force = false, reason = 'unspecified' } = {}) {
    if (force || this.forceDevicePolling) {
      return false;
    }

    if (!this.disablePollingWhenWebhookHealthy) {
      return false;
    }

    const hasWebhook = Boolean(integration?.webhook?.installedAppId);
    if (!hasWebhook) {
      return false;
    }

    if (this.lastSuccessfulDeviceSyncAt === 0 && this.isWebhookFresh(integration)) {
      console.debug(`SmartThingsService: Skipping initial device poll (${reason}); webhook already delivered recent data.`);
      return true;
    }

    if (this.lastSuccessfulDeviceSyncAt > 0 && this.isWebhookFresh(integration)) {
      console.debug(`SmartThingsService: Skipping device polling (${reason}); webhook activity remains fresh.`);
      return true;
    }

    return false;
  }

  async listSubscriptions(installedAppId) {
    if (!installedAppId) {
      throw new Error('installedAppId is required to list subscriptions');
    }

    const result = await this.makeAuthenticatedRequest(`/installedapps/${installedAppId}/subscriptions`);
    if (!result) {
      return [];
    }

    if (Array.isArray(result.items)) {
      return result.items;
    }

    if (Array.isArray(result.subscriptions)) {
      return result.subscriptions;
    }

    return [];
  }

  async deleteAllSubscriptions(installedAppId) {
    if (!installedAppId) {
      throw new Error('installedAppId is required to delete subscriptions');
    }

    try {
      await this.makeAuthenticatedRequest(`/installedapps/${installedAppId}/subscriptions`, {
        method: 'delete'
      });
    } catch (error) {
      if (error.status === 404) {
        console.debug(`SmartThingsService: No existing subscriptions to delete for installedApp ${installedAppId}`);
        return;
      }
      throw error;
    }
  }

  async replaceCapabilitySubscriptions(installedAppId, locationId, capabilityDescriptors = DEFAULT_CAPABILITY_SUBSCRIPTIONS) {
    if (!Array.isArray(capabilityDescriptors) || capabilityDescriptors.length === 0) {
      console.warn('SmartThingsService: No capability descriptors provided for subscription replacement');
      await this.deleteAllSubscriptions(installedAppId);
      return [];
    }

    const normalizedLocationId = locationId ? locationId.trim() : '';
    if (!normalizedLocationId) {
      throw new Error('locationId is required to replace capability subscriptions');
    }

    await this.deleteAllSubscriptions(installedAppId);

    const createdSubscriptions = [];
    for (const descriptor of capabilityDescriptors) {
      try {
        const payload = this.buildSubscriptionPayload(normalizedLocationId, descriptor);
        const response = await this.makeAuthenticatedRequest(`/installedapps/${installedAppId}/subscriptions`, {
          method: 'post',
          data: payload
        });
        createdSubscriptions.push({
          payload,
          response
        });
      } catch (error) {
        console.error('%s', `SmartThingsService: Failed to create subscription for ${descriptor.capability || descriptor.deviceId}:`, error.message);
        throw error;
      }
    }

    return createdSubscriptions;
  }

  normalizeSubscriptionForStorage(subscription) {
    if (!subscription || typeof subscription !== 'object') {
      return null;
    }

    const normalizeString = (value, fallback = '') => (
      typeof value === 'string' ? value.trim() : fallback
    );

    const sourceType = normalizeString(subscription.sourceType, subscription.device ? 'DEVICE' : 'CAPABILITY') || 'CAPABILITY';
    const base = {
      subscriptionId: normalizeString(subscription.id || subscription.subscriptionId),
      sourceType,
      deviceId: '',
      capability: '',
      attribute: '',
      componentId: 'main',
      subscriptionName: '',
      stateChangeOnly: true,
      value: '*',
      createdDate: null,
      expirationTime: null
    };

    const populateFrom = (segment) => {
      if (!segment || typeof segment !== 'object') {
        return;
      }

      if (segment.deviceId !== undefined) {
        base.deviceId = normalizeString(segment.deviceId, base.deviceId);
      }
      if (segment.capability !== undefined) {
        base.capability = normalizeString(segment.capability, base.capability);
      }
      if (segment.attribute !== undefined) {
        base.attribute = normalizeString(segment.attribute, base.attribute);
      }
      if (segment.componentId !== undefined) {
        base.componentId = normalizeString(segment.componentId, base.componentId);
      }
      if (segment.subscriptionName !== undefined) {
        base.subscriptionName = normalizeString(segment.subscriptionName, base.subscriptionName);
      }
      if (segment.value !== undefined) {
        base.value = segment.value;
      }
      if (typeof segment.stateChangeOnly === 'boolean') {
        base.stateChangeOnly = segment.stateChangeOnly;
      }
    };

    populateFrom(subscription.capability);
    populateFrom(subscription.device);

    if (subscription.value !== undefined) {
      base.value = subscription.value;
    }

    const created = subscription.createdDate || subscription.creationTime || subscription.created;
    const expires = subscription.expirationTime || subscription.expiration;
    base.createdDate = created ? new Date(created) : null;
    base.expirationTime = expires ? new Date(expires) : null;

    return base;
  }

  normalizeSubscriptionsForStorage(subscriptions) {
    if (!Array.isArray(subscriptions)) {
      return [];
    }

    return subscriptions
      .map((subscription) => this.normalizeSubscriptionForStorage(subscription))
      .filter(Boolean);
  }

  async refreshWebhookSubscriptions() {
    if (this.subscriptionRefreshInProgress) {
      return;
    }

    this.subscriptionRefreshInProgress = true;

    try {
      const integration = await SmartThingsIntegration.getIntegration();

      const installedAppId = integration?.webhook?.installedAppId
        ? integration.webhook.installedAppId.trim()
        : '';
      const locationId = integration?.webhook?.locationId
        ? integration.webhook.locationId.trim()
        : '';

      if (!installedAppId || !locationId) {
        return;
      }

      const capabilityDescriptors = this.getDefaultCapabilitySubscriptions();
      await this.replaceCapabilitySubscriptions(installedAppId, locationId, capabilityDescriptors);
      const subscriptions = await this.listSubscriptions(installedAppId);
      const normalizedSubscriptions = this.normalizeSubscriptionsForStorage(subscriptions);

      if (typeof integration.updateWebhookState === 'function') {
        await integration.updateWebhookState({
          installedAppId,
          locationId,
          subscriptions: normalizedSubscriptions,
          lastSubscriptionSync: new Date()
        });
      }

      console.log('SmartThingsService: Webhook subscriptions refreshed successfully');
    } catch (error) {
      console.error('SmartThingsService: Webhook subscription refresh failed:', error.message);
    } finally {
      this.subscriptionRefreshInProgress = false;
    }
  }

  startSubscriptionRenewalTask() {
    if (this.subscriptionRefreshTimer) {
      clearTimeout(this.subscriptionRefreshTimer);
      this.subscriptionRefreshTimer = null;
    }

    const scheduleNext = () => {
      this.subscriptionRefreshTimer = setTimeout(async () => {
        try {
          await this.refreshWebhookSubscriptions();
        } catch (error) {
          console.error('SmartThingsService: Subscription renewal task error:', error.message);
        } finally {
          scheduleNext();
        }
      }, Math.max(this.subscriptionRefreshIntervalMs, 60 * 1000));

      if (this.subscriptionRefreshTimer && typeof this.subscriptionRefreshTimer.unref === 'function') {
        this.subscriptionRefreshTimer.unref();
      }
    };

    scheduleNext();

    this.refreshWebhookSubscriptions().catch((error) => {
      console.error('SmartThingsService: Initial subscription refresh failed:', error.message);
    });
  }

  stopSubscriptionRenewalTask() {
    if (this.subscriptionRefreshTimer) {
      clearTimeout(this.subscriptionRefreshTimer);
      this.subscriptionRefreshTimer = null;
    }
  }

  extractSmartThingsErrorDetails(error) {
    const responseData = error?.response?.data;

    if (typeof responseData?.error_description === 'string' && responseData.error_description.trim()) {
      return responseData.error_description.trim();
    }

    if (typeof responseData?.message === 'string' && responseData.message.trim()) {
      return responseData.message.trim();
    }

    if (typeof responseData?.error?.message === 'string' && responseData.error.message.trim()) {
      return responseData.error.message.trim();
    }

    if (typeof responseData?.error === 'string' && responseData.error.trim()) {
      return responseData.error.trim();
    }

    if (typeof error?.message === 'string' && error.message.trim()) {
      return error.message.trim();
    }

    return 'Unknown error';
  }

  createSmartThingsServiceError(prefix, error) {
    const errorDetails = this.extractSmartThingsErrorDetails(error);
    const wrappedError = new Error(`${prefix}: ${errorDetails || 'Unknown error'}`);
    const status = Number(error?.status ?? error?.response?.status);

    if (Number.isFinite(status)) {
      wrappedError.status = status;
    }

    const code = error?.code || error?.cause?.code;
    if (typeof code === 'string' && code.trim()) {
      wrappedError.code = code.trim();
    }

    if (error?.response?.data !== undefined) {
      wrappedError.data = error.response.data;
    } else if (error?.data !== undefined) {
      wrappedError.data = error.data;
    }

    wrappedError.cause = error;
    return wrappedError;
  }

  getSmartThingsOAuthErrorCode(error) {
    const oauthError = error?.response?.data?.error;
    return typeof oauthError === 'string' ? oauthError.trim().toLowerCase() : '';
  }

  isTransientSmartThingsError(error) {
    const status = Number(error?.status ?? error?.response?.status);
    if (Number.isFinite(status) && ([408, 425, 429].includes(status) || status >= 500)) {
      return true;
    }

    const errorCode = String(error?.code || error?.cause?.code || '').trim().toUpperCase();
    if (TRANSIENT_SMARTTHINGS_ERROR_CODES.has(errorCode)) {
      return true;
    }

    const message = this.extractSmartThingsErrorDetails(error).toLowerCase();
    return !Number.isFinite(status) && (
      message.includes('timed out')
      || message.includes('timeout')
      || message.includes('network error')
      || message.includes('socket hang up')
    );
  }

  isTerminalRefreshFailure(error) {
    const oauthErrorCode = this.getSmartThingsOAuthErrorCode(error);
    if (oauthErrorCode === 'invalid_grant') {
      return true;
    }

    const message = this.extractSmartThingsErrorDetails(error).toLowerCase();
    return (
      message.includes('no refresh token available')
      || message.includes('invalid_grant')
      || (message.includes('refresh token') && (message.includes('invalid') || message.includes('expired')))
    );
  }

  canUseAccessTokenDuringRefreshGrace(integration) {
    if (!integration?.accessToken || !integration?.expiresAt) {
      return false;
    }

    const softExpiryAt = integration.expiresAt instanceof Date
      ? integration.expiresAt.getTime()
      : new Date(integration.expiresAt).getTime();

    if (Number.isNaN(softExpiryAt)) {
      return false;
    }

    return (softExpiryAt + ACCESS_TOKEN_SOFT_EXPIRY_GRACE_MS) > Date.now();
  }

  async clearStoredAccessToken(errorMessage = '') {
    const integration = await SmartThingsIntegration.getIntegration();
    if (!integration || typeof integration.save !== 'function') {
      return false;
    }

    let changed = false;

    if (integration.accessToken) {
      integration.accessToken = '';
      changed = true;
    }

    if (integration.expiresAt) {
      integration.expiresAt = null;
      changed = true;
    }

    if (typeof errorMessage === 'string' && errorMessage && integration.lastError !== errorMessage) {
      integration.lastError = errorMessage;
      changed = true;
    }

    if (!integration.refreshToken && integration.isConnected !== false) {
      integration.isConnected = false;
      changed = true;
    }

    if (!changed) {
      return false;
    }

    await integration.save();
    return true;
  }

  async recoverFromUnauthorizedRequest(endpoint) {
    const settings = await Settings.getSettings();
    const useOAuth = settings?.smartthingsUseOAuth !== false;

    if (!useOAuth) {
      await this.persistConnectionStatus({
        isConnected: false,
        lastError: 'SmartThings token rejected by API',
        reason: `request-unauthorized:${endpoint}`
      });
      return false;
    }

    const integration = await SmartThingsIntegration.getIntegration();

    if (!integration?.refreshToken) {
      if (integration && typeof integration.clearTokens === 'function') {
        await integration.clearTokens('Access token invalid');
      } else {
        await this.persistConnectionStatus({
          isConnected: false,
          lastError: 'Access token invalid',
          reason: `request-unauthorized:${endpoint}`
        });
      }

      this.lastRecordedConnectionState = false;
      return false;
    }

    try {
      await this.refreshAccessToken();
      return true;
    } catch (refreshError) {
      if (this.isTransientSmartThingsError(refreshError)) {
        console.warn(`SmartThingsService: Preserving stored tokens after transient refresh failure for ${endpoint}: ${refreshError.message}`);
      } else if (!this.isTerminalRefreshFailure(refreshError)) {
        await this.clearStoredAccessToken('Access token refresh required');
      } else {
        this.lastRecordedConnectionState = false;
      }

      console.warn(`SmartThingsService: Unauthorized request recovery failed for ${endpoint}: ${refreshError.message}`);
      return false;
    }
  }

  shouldPersistDisconnectedState(error, { settings = null, integration = null } = {}) {
    if (this.isTransientSmartThingsError(error)) {
      return false;
    }

    const message = this.extractSmartThingsErrorDetails(error).toLowerCase();
    if (
      message.includes('no access token available')
      || message.includes('please authorize the application')
      || message.includes('smartthings oauth is not authorized')
      || this.isTerminalRefreshFailure(error)
    ) {
      return true;
    }

    const status = Number(error?.status ?? error?.response?.status);
    const useOAuth = settings?.smartthingsUseOAuth !== false;
    if (status === 401 && !useOAuth) {
      return true;
    }

    if (status === 401 && useOAuth && integration && !integration.refreshToken) {
      return true;
    }

    return false;
  }

  /**
   * Get OAuth authorization URL
   * @returns {Promise<string>} Authorization URL
   */
  async getAuthorizationUrl() {
    try {
      console.log('SmartThingsService: Generating OAuth authorization URL');

      const integration = await SmartThingsIntegration.getIntegration();

      const clientId = integration.clientId ? integration.clientId.trim() : '';
      const redirectUri = integration.redirectUri ? integration.redirectUri.trim() : '';
      const fallbackScope = typeof SmartThingsIntegration.getRequiredScopes === 'function'
        ? SmartThingsIntegration.getRequiredScopes()
        : ['r:devices:*', 'w:devices:*', 'x:devices:*', 'r:scenes:*', 'x:scenes:*', 'r:locations:*'];
      const storedScope = Array.isArray(integration.scope) && integration.scope.length > 0
        ? integration.scope
        : fallbackScope;
      const scope = typeof SmartThingsIntegration.sanitizeScopes === 'function'
        ? SmartThingsIntegration.sanitizeScopes(storedScope)
        : Array.from(new Set([...storedScope, ...fallbackScope]));

      if (!clientId || !redirectUri) {
        throw new Error('SmartThings OAuth configuration incomplete. Please configure Client ID and Redirect URI.');
      }

      const params = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: scope.join(' '),
        state: Date.now().toString() // Simple state for CSRF protection
      });

      console.log('SmartThingsService: Authorization context', {
        clientId,
        redirectUri,
        scope,
        authUrl: `${this.authUrl}?${params.toString()}`
      });

      const authUrl = `${this.authUrl}?${params.toString()}`;
      console.log('SmartThingsService: Authorization URL generated successfully');

      return authUrl;
    } catch (error) {
      console.error('SmartThingsService: Error generating authorization URL:', error.message);
      throw error;
    }
  }

  /**
   * Exchange authorization code for access token
   * @param {string} code - Authorization code from SmartThings
   * @param {string} state - State parameter for CSRF protection
   * @returns {Promise<Object>} Token response
   */
  async exchangeCodeForToken(code, state) {
    try {
      const startTime = Date.now();
      console.log('SmartThingsService: Exchanging authorization code for tokens');

      const integration = await SmartThingsIntegration.getIntegration();

      const clientId = integration.clientId ? integration.clientId.trim() : '';
      const clientSecret = integration.clientSecret ? integration.clientSecret.trim() : '';
      const redirectUri = integration.redirectUri ? integration.redirectUri.trim() : '';

      if (!clientId || !clientSecret || !redirectUri) {
        throw new Error('SmartThings OAuth configuration incomplete');
      }

      const tokenData = new URLSearchParams();
      tokenData.append('grant_type', 'authorization_code');
      tokenData.append('code', code);
      tokenData.append('redirect_uri', redirectUri);
      tokenData.append('client_id', clientId);
      tokenData.append('client_secret', clientSecret);

      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');

      const response = await axios.post(this.tokenUrl, tokenData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json',
          Authorization: `Basic ${basicAuth}`,
          'User-Agent': 'HomeBrain/SmartThingsIntegration'
        },
        timeout: 10000
      });

      console.log('SmartThingsService: Token exchange response', {
        status: response.status,
        tookMs: Date.now() - startTime
      });

      await integration.updateTokens(response.data);

      console.log('SmartThingsService: Successfully exchanged code for tokens');
      return response.data;
    } catch (error) {
      const errorDetails = this.extractSmartThingsErrorDetails(error);
      console.error('SmartThingsService: Error exchanging code for token:', {
        status: error.response?.status,
        data: error.response?.data,
        headers: error.response?.headers,
        message: error.message
      });
      throw new Error(`Failed to exchange authorization code for access token: ${errorDetails || 'Unknown error'}`);
    }
  }

  /**
   * Refresh access token using refresh token
   * @returns {Promise<Object>} New token data
   */
  async refreshAccessToken() {
    if (this.refreshAccessTokenPromise) {
      console.log('SmartThingsService: Awaiting in-flight access token refresh');
      return this.refreshAccessTokenPromise;
    }

    this.refreshAccessTokenPromise = (async () => {
      let attemptedRefreshToken = '';
      let attemptedAccessToken = '';

      try {
        const startTime = Date.now();
        console.log('SmartThingsService: Refreshing access token');

        const integration = await SmartThingsIntegration.getIntegration();

        const clientId = integration.clientId ? integration.clientId.trim() : '';
        const clientSecret = integration.clientSecret ? integration.clientSecret.trim() : '';
        attemptedRefreshToken = integration.refreshToken ? integration.refreshToken.trim() : '';
        attemptedAccessToken = integration.accessToken ? integration.accessToken.trim() : '';

        if (!attemptedRefreshToken) {
          throw new Error('No refresh token available');
        }

        if (!clientId || !clientSecret) {
          throw new Error('SmartThings OAuth configuration incomplete');
        }

        const tokenData = new URLSearchParams();
        tokenData.append('grant_type', 'refresh_token');
        tokenData.append('refresh_token', attemptedRefreshToken);
        tokenData.append('client_id', clientId);
        tokenData.append('client_secret', clientSecret);

        const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');

        const response = await axios.post(this.tokenUrl, tokenData.toString(), {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/json',
            Authorization: `Basic ${basicAuth}`,
            'User-Agent': 'HomeBrain/SmartThingsIntegration'
          },
          timeout: 10000
        });

        console.log('SmartThingsService: Refresh response', {
          status: response.status,
          tookMs: Date.now() - startTime
        });

        await integration.updateTokens(response.data);

        console.log('SmartThingsService: Access token refreshed successfully');
        return response.data;
      } catch (error) {
        const wrappedError = this.createSmartThingsServiceError('Failed to refresh access token', error);

        console.error('SmartThingsService: Error refreshing access token:', {
          status: error.response?.status,
          data: error.response?.data,
          headers: error.response?.headers,
          message: error.message
        });

        if (this.isTerminalRefreshFailure(error) || this.isTerminalRefreshFailure(wrappedError)) {
          const latestIntegration = await SmartThingsIntegration.getIntegration();
          const latestRefreshToken = latestIntegration?.refreshToken ? latestIntegration.refreshToken.trim() : '';
          const latestAccessToken = latestIntegration?.accessToken ? latestIntegration.accessToken.trim() : '';
          const credentialsChangedSinceAttempt = (
            (attemptedRefreshToken && latestRefreshToken && latestRefreshToken !== attemptedRefreshToken)
            || (latestAccessToken && latestAccessToken !== attemptedAccessToken)
          );

          if (credentialsChangedSinceAttempt) {
            console.warn('SmartThingsService: Skipping terminal token clear because newer SmartThings credentials were already stored');
          } else if (latestIntegration && typeof latestIntegration.clearTokens === 'function') {
            await latestIntegration.clearTokens('Refresh token failed');
            this.lastRecordedConnectionState = false;
          }
        }

        throw wrappedError;
      } finally {
        this.refreshAccessTokenPromise = null;
      }
    })();

    return this.refreshAccessTokenPromise;
  }

  /**
   * Get valid access token (refreshing if necessary)
   * @returns {Promise<string>} Valid access token
   */
  async getValidAccessToken() {
    try {
      const integration = await SmartThingsIntegration.getIntegration();

      // Check if we should use OAuth or fallback to PAT
      const settings = await Settings.getSettings();
      if (!settings.smartthingsUseOAuth && settings.smartthingsToken) {
        console.log('SmartThingsService: Using Personal Access Token (PAT)');
        return settings.smartthingsToken;
      }

      const hasAccessToken = Boolean(integration.accessToken);
      const hasRefreshToken = Boolean(integration.refreshToken);

      if (!hasAccessToken && !hasRefreshToken) {
        const missingAuthError = new Error('No access token available. Please authorize the application.');
        await this.persistConnectionStatus({
          isConnected: false,
          lastError: missingAuthError.message,
          reason: 'get-token:missing-credentials'
        });
        throw missingAuthError;
      }

      if (!hasAccessToken && hasRefreshToken) {
        console.log('SmartThingsService: Access token missing, attempting refresh from stored refresh token');
        await this.refreshAccessToken();
        const refreshedIntegration = await SmartThingsIntegration.getIntegration();
        if (!refreshedIntegration.accessToken) {
          throw new Error('No access token available after refresh. Please authorize the application.');
        }
        return refreshedIntegration.accessToken;
      }

      if (integration.isTokenValid()) {
        return integration.accessToken;
      }

      // Token is expired, try to refresh
      console.log('SmartThingsService: Access token expired, attempting refresh');
      try {
        await this.refreshAccessToken();
      } catch (error) {
        if (this.isTransientSmartThingsError(error) && this.canUseAccessTokenDuringRefreshGrace(integration)) {
          console.warn('SmartThingsService: Refresh failed transiently, using existing SmartThings access token within grace window');
          return integration.accessToken;
        }
        throw error;
      }

      const refreshedIntegration = await SmartThingsIntegration.getIntegration();
      return refreshedIntegration.accessToken;
    } catch (error) {
      console.error('SmartThingsService: Error getting valid access token:', error.message);
      throw error;
    }
  }

  async persistConnectionStatus({ isConnected, lastError = '', reason = 'unspecified' } = {}) {
    const connected = Boolean(isConnected);
    const normalizedError = connected ? '' : (typeof lastError === 'string' ? lastError : '');

    try {
      const integration = await SmartThingsIntegration.getIntegration();
      if (!integration || typeof integration.save !== 'function') {
        this.lastRecordedConnectionState = connected;
        return false;
      }

      const currentError = integration.lastError || '';
      const connectionChanged = integration.isConnected !== connected;
      const errorChanged = currentError !== normalizedError;
      if (!connectionChanged && !errorChanged) {
        this.lastRecordedConnectionState = connected;
        return false;
      }

      integration.isConnected = connected;
      integration.lastError = normalizedError;
      await integration.save();

      this.lastRecordedConnectionState = connected;
      console.log(`SmartThingsService: Persisted connection state ${connected ? 'connected' : 'disconnected'} (${reason})`);
      return true;
    } catch (error) {
      console.warn(`SmartThingsService: Failed to persist connection state (${reason}): ${error.message}`);
      return false;
    }
  }

  async bootstrapConnectionState({ reason = 'startup' } = {}) {
    if (this.connectionBootstrapInProgress) {
      return {
        success: false,
        skipped: true,
        reason: 'already-in-progress'
      };
    }

    this.connectionBootstrapInProgress = true;
    let integration = null;
    let settings = null;

    try {
      integration = await SmartThingsIntegration.getIntegration();
      settings = await Settings.getSettings();
      const useOAuth = settings?.smartthingsUseOAuth !== false;
      const hasPatToken = Boolean(settings?.smartthingsToken && settings.smartthingsToken.trim());
      const hasOAuthCredentials = Boolean(
        integration?.isConfigured &&
        (integration?.accessToken || integration?.refreshToken)
      );

      if (useOAuth && !hasOAuthCredentials) {
        await this.persistConnectionStatus({
          isConnected: false,
          lastError: 'SmartThings OAuth is not authorized',
          reason: `${reason}:missing-oauth`
        });

        return {
          success: false,
          skipped: true,
          reason: 'missing-oauth-credentials'
        };
      }

      if (!useOAuth && !hasPatToken) {
        await this.persistConnectionStatus({
          isConnected: false,
          lastError: 'SmartThings PAT token is not configured',
          reason: `${reason}:missing-pat`
        });

        return {
          success: false,
          skipped: true,
          reason: 'missing-pat-token'
        };
      }

      // Probe a lightweight endpoint so connection state is ready after service restart.
      await this.withTimeout(
        this.makeAuthenticatedRequest('/locations'),
        12000,
        'SmartThings startup connection probe'
      );

      await this.persistConnectionStatus({
        isConnected: true,
        lastError: '',
        reason: `${reason}:probe-success`
      });

      return {
        success: true
      };
    } catch (error) {
      if (this.shouldPersistDisconnectedState(error, { settings, integration })) {
        await this.persistConnectionStatus({
          isConnected: false,
          lastError: error.message,
          reason: `${reason}:probe-failed`
        });
      } else {
        console.warn(`SmartThingsService: Startup probe failed without invalidating stored authorization: ${error.message}`);
      }

      return {
        success: false,
        error: error.message
      };
    } finally {
      this.connectionBootstrapInProgress = false;
    }
  }

  /**
   * Make authenticated request to SmartThings API
   * @param {string} endpoint - API endpoint (without base URL)
   * @param {Object} options - Axios options
   * @returns {Promise<Object>} API response
   */
  async makeAuthenticatedRequest(endpoint, options = {}) {
    const {
      retryOnUnauthorized = true,
      ...requestOptions
    } = options;

    try {
      const accessToken = await this.getValidAccessToken();

      const config = {
        ...requestOptions,
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...requestOptions.headers
        },
        timeout: 10000
      };

      const response = await axios.request({
        url: `${this.baseUrl}${endpoint}`,
        ...config
      });

      if (this.lastRecordedConnectionState !== true) {
        await this.persistConnectionStatus({
          isConnected: true,
          lastError: '',
          reason: `request:${endpoint}`
        });
      }

      return response.data;
    } catch (error) {
      const status = error.response?.status;
      const isExpectedSecurityFallback = (
        endpoint.includes('/security/') &&
        [403, 404, 405, 422].includes(status)
      );

      const logPayload = error.response?.data || error.message;
      if (isExpectedSecurityFallback) {
        console.debug('%s', `SmartThingsService: Expected fallback for ${endpoint} (${status}):`, logPayload);
      } else {
        console.error('%s', `SmartThingsService: API request failed for ${endpoint}:`, logPayload);
      }

      if (status === 401) {
        if (retryOnUnauthorized) {
          const recovered = await this.recoverFromUnauthorizedRequest(endpoint);
          if (recovered) {
            return this.makeAuthenticatedRequest(endpoint, {
              ...requestOptions,
              retryOnUnauthorized: false
            });
          }
        }

        const settings = await Settings.getSettings();
        const integration = await SmartThingsIntegration.getIntegration();
        const useOAuth = settings?.smartthingsUseOAuth !== false;

        if (!useOAuth || !integration?.refreshToken) {
          if (integration && typeof integration.clearTokens === 'function') {
            await integration.clearTokens('Access token invalid');
          } else {
            await this.persistConnectionStatus({
              isConnected: false,
              lastError: 'Access token invalid',
              reason: `request-unauthorized:${endpoint}`
            });
          }
          this.lastRecordedConnectionState = false;
        } else {
          await this.clearStoredAccessToken('Access token invalid');
        }
      }

      const method = trimString(requestOptions.method || 'GET').toUpperCase() || 'GET';
      const statusText = status ? ` ${status}` : '';
      const apiError = new Error(`SmartThings API ${method} ${endpoint} failed${statusText}: ${error.response?.data?.message || error.message}`);
      apiError.status = status;
      apiError.endpoint = endpoint;
      apiError.method = method;
      apiError.data = error.response?.data;
      throw apiError;
    }
  }

  /**
   * Get all devices with status and health information
   * @returns {Promise<Array>} List of devices with status
   */
  async getDevices() {
    try {
      console.log('SmartThingsService: Fetching devices');

      const devices = [];
      const visited = new Set();
      const maxPages = 10;
      let nextEndpoint = '/devices?includeStatus=true&includeHealth=true';
      let page = 0;

      while (nextEndpoint) {
        page += 1;
        console.log(`SmartThingsService: Fetching SmartThings devices page ${page}`);

        const response = await this.makeAuthenticatedRequest(nextEndpoint);
        if (Array.isArray(response?.items) && response.items.length > 0) {
          devices.push(...response.items);
        }

        const nextHref = response?.links?.next?.href;
        const resolvedNext = this.resolveSmartThingsEndpoint(nextHref);

        if (!resolvedNext || visited.has(resolvedNext)) {
          nextEndpoint = null;
        } else if (page >= maxPages) {
          console.warn(`SmartThingsService: Reached pagination limit (${maxPages}) while fetching devices; additional devices may not be listed`);
          nextEndpoint = null;
        } else {
          visited.add(resolvedNext);
          nextEndpoint = resolvedNext;
        }
      }

      const integration = await SmartThingsIntegration.getIntegration();
      if (integration && typeof integration.updateDevices === 'function') {
        await integration.updateDevices(devices);
      }

      if (SHOULD_LOG_SMARTTHINGS_SYNC) {
        console.log(`SmartThingsService: Successfully fetched ${devices.length} devices`);
      }
      return devices;
    } catch (error) {
      console.error('SmartThingsService: Error fetching devices:', error.message);
      throw error;
    }
  }

  startDeviceStatusSync() {
    if (this.deviceStatusSyncTimer) {
      clearTimeout(this.deviceStatusSyncTimer);
      this.deviceStatusSyncTimer = null;
    }

    const scheduleNext = () => {
      const intervalMs = Math.max(this.deviceStatusSyncIntervalMs, 2000);
      this.deviceStatusSyncTimer = setTimeout(async () => {
        try {
          await this.runDeviceStatusSync({ reason: 'periodic-tick' });
        } catch (error) {
          console.error('SmartThingsService: Device status sync error:', error.message);
        } finally {
          scheduleNext();
        }
      }, intervalMs);

      if (typeof this.deviceStatusSyncTimer.unref === 'function') {
        this.deviceStatusSyncTimer.unref();
      }
    };

    scheduleNext();

    this.runDeviceStatusSync({ reason: 'initial-start' }).catch((error) => {
      console.error('SmartThingsService: Initial device status sync error:', error.message);
    });
  }

  async runDeviceStatusSync({ integration: providedIntegration, force = false, reason = 'unspecified' } = {}) {
    if (this.deviceStatusSyncInProgress) {
      return;
    }

    this.deviceStatusSyncInProgress = true;

    try {
      let integration = providedIntegration;
      if (!integration || typeof integration !== 'object') {
        integration = await SmartThingsIntegration.getIntegration();
      }

      if (!integration || !integration.isConfigured) {
        return;
      }

      if (!integration.accessToken && !integration.refreshToken) {
        return;
      }

      if (this.shouldSkipDevicePolling({ integration, force, reason })) {
        return;
      }

      const trackedDevices = await Device.find({
        'properties.source': 'smartthings',
        'properties.smartThingsDeviceId': { $exists: true },
        'properties.smartThingsMigration.status': { $ne: 'awaiting_native_pairing' }
      });
      if (trackedDevices.length === 0) {
        return;
      }

      const deviceResponse = await this.makeAuthenticatedRequest('/devices?includeStatus=true&includeHealth=true');
      const apiDevices = Array.isArray(deviceResponse?.items) ? deviceResponse.items : [];
      if (apiDevices.length === 0) {
        return;
      }

      const trackedMap = new Map();
      trackedDevices.forEach((doc) => {
        const smartThingsId = doc?.properties?.smartThingsDeviceId;
        if (smartThingsId) {
          trackedMap.set(smartThingsId, doc);
        }
      });

      if (trackedMap.size === 0) {
        return;
      }

        const bulkOps = [];
        let updatedCount = 0;
        const updatedDeviceIds = new Set();

        for (const device of apiDevices) {
          const tracked = trackedMap.get(device.deviceId);
          if (!tracked) {
            continue;
          }

          let enrichedDevice = device;
          let statusRoot = this.extractStatusRoot(device);

          if (!statusRoot || Object.keys(statusRoot).length === 0) {
            try {
              const deviceStatus = await this.getDeviceStatus(device.deviceId);
              enrichedDevice = {
                ...device,
                status: deviceStatus
              };
              statusRoot = this.extractStatusRoot(enrichedDevice);
            } catch (statusError) {
              console.warn(`SmartThingsService: Failed to refresh status for ${device.deviceId}: ${statusError.message}`);
            }
          }

          const updates = await this.buildSmartThingsDeviceUpdate(tracked, enrichedDevice);
          if (updates) {
            if ((tracked.name || '').toLowerCase().includes('vault')) {
              console.debug('SmartThingsService: Vault device payload diff', {
                name: tracked.name,
                updates
            });
          }
          const previousStatus = tracked.status;
          bulkOps.push({
            updateOne: {
              filter: { _id: tracked._id },
              update: { $set: updates }
            }
          });
          updatedCount += 1;
          updatedDeviceIds.add(tracked._id.toString());

          if (
            SHOULD_LOG_SMARTTHINGS_SYNC &&
            updates.status !== undefined &&
            updates.status !== previousStatus
          ) {
            console.log(`SmartThingsService: Detected status change for "${tracked.name}" (${tracked.properties?.smartThingsDeviceId}) -> ${updates.status ? 'ON' : 'OFF'}`);
          }
        }
        }

        if (bulkOps.length > 0) {
          await Device.bulkWrite(bulkOps, { ordered: false });
          if (SHOULD_LOG_SMARTTHINGS_SYNC) {
            console.log(`SmartThingsService: Updated state for ${updatedCount} SmartThings devices`);
          }

          try {
            const ids = Array.from(updatedDeviceIds);
            if (ids.length > 0) {
              const refreshedDevices = await Device.find({ _id: { $in: ids } }).lean();
              try {
                await deviceEnergySampleService.recordSamplesForDevices(refreshedDevices);
              } catch (sampleError) {
                console.warn('SmartThingsService: Failed to persist SmartThings energy samples:', sampleError.message);
              }
              const payload = deviceUpdateEmitter.normalizeDevices(refreshedDevices);
              if (payload.length > 0) {
                deviceUpdateEmitter.emit('devices:update', payload);
              }
            }
          } catch (emitterError) {
            console.warn('SmartThingsService: Failed to emit device updates:', emitterError.message);
          }
        }
      this.lastSuccessfulDeviceSyncAt = Date.now();
    } catch (error) {
      console.error('SmartThingsService: Device status sync failure:', error.message);
    } finally {
      this.deviceStatusSyncInProgress = false;
    }
  }

  async buildSmartThingsDeviceUpdate(existingDevice, apiDevice) {
    const updates = {};
    let changed = false;

    const capabilities = this.collectSmartThingsCapabilities(apiDevice);
    const categories = this.collectSmartThingsCategories(apiDevice);
    const statusRoot = this.extractStatusRoot(apiDevice);
    const attributeSnapshots = this.buildSmartThingsAttributeSnapshots(apiDevice?.status || {});
    const componentMetadata = this.collectSmartThingsComponentMetadata(apiDevice);
    const mappedType = this.mapSmartThingsType(capabilities, apiDevice);
    const detectedType = mappedType || existingDevice.type;
    if (!detectedType) {
      return null;
    }

    if (mappedType && mappedType !== existingDevice.type) {
      updates.type = mappedType;
      changed = true;
    }

    let isOnline = (apiDevice.healthState?.state || '').toUpperCase() === 'ONLINE';
    const statusHasData = statusRoot && Object.keys(statusRoot).length > 0;
    if (!isOnline && statusHasData) {
      isOnline = true;
    }

    if ((existingDevice.name || '').toLowerCase().includes('vault')) {
      console.debug('SmartThingsService: Vault status root snapshot', {
        detectedType,
        isOnline,
        statusRoot
      });
    }

    const statusValue = this.mapSmartThingsStatus(detectedType, capabilities, statusRoot, isOnline);
    if (typeof statusValue === 'boolean' && statusValue !== existingDevice.status) {
      updates.status = statusValue;
      changed = true;
    }

    const brightnessValue = this.mapSmartThingsBrightness(capabilities, statusRoot);
    if (typeof brightnessValue === 'number' && brightnessValue !== existingDevice.brightness) {
      updates.brightness = brightnessValue;
      changed = true;
    }

    const temperatureValue = this.mapSmartThingsTemperature(statusRoot);
    if (typeof temperatureValue === 'number' && temperatureValue !== existingDevice.temperature) {
      updates.temperature = temperatureValue;
      changed = true;
    }

    const targetTemperatureValue = this.mapSmartThingsTargetTemperature(statusRoot);
    if (typeof targetTemperatureValue === 'number' && targetTemperatureValue !== existingDevice.targetTemperature) {
      updates.targetTemperature = targetTemperatureValue;
      changed = true;
    }

    const batteryLevel = this.mapSmartThingsBattery(statusRoot);
    if ((existingDevice?.properties?.smartThingsBatteryLevel ?? null) !== batteryLevel) {
      updates['properties.smartThingsBatteryLevel'] = batteryLevel;
      changed = true;
    }

    if (JSON.stringify(existingDevice?.properties?.smartThingsAttributeValues || {}) !== JSON.stringify(attributeSnapshots.values)) {
      updates['properties.smartThingsAttributeValues'] = attributeSnapshots.values;
      changed = true;
    }

    if (JSON.stringify(existingDevice?.properties?.smartThingsAttributeMetadata || {}) !== JSON.stringify(attributeSnapshots.metadata)) {
      updates['properties.smartThingsAttributeMetadata'] = attributeSnapshots.metadata;
      changed = true;
    }

    const rawStatusPayload = this.cloneSmartThingsValue(apiDevice?.status || {});
    if (JSON.stringify(existingDevice?.properties?.smartThingsStatus || {}) !== JSON.stringify(rawStatusPayload || {})) {
      updates['properties.smartThingsStatus'] = rawStatusPayload;
      changed = true;
    }

    if (JSON.stringify(existingDevice?.properties?.smartThingsComponents || []) !== JSON.stringify(componentMetadata)) {
      updates['properties.smartThingsComponents'] = componentMetadata;
      changed = true;
    }

    const thermostatModeValue = detectedType === 'thermostat'
      ? this.mapSmartThingsThermostatMode(statusRoot)
      : undefined;
    if (thermostatModeValue) {
      if ((existingDevice?.properties?.smartThingsThermostatMode || null) !== thermostatModeValue) {
        updates['properties.smartThingsThermostatMode'] = thermostatModeValue;
        changed = true;
      }
      if ((existingDevice?.properties?.hvacMode || null) !== thermostatModeValue) {
        updates['properties.hvacMode'] = thermostatModeValue;
        changed = true;
      }
      if (
        thermostatModeValue !== 'off' &&
        (existingDevice?.properties?.smartThingsLastActiveThermostatMode || null) !== thermostatModeValue
      ) {
        updates['properties.smartThingsLastActiveThermostatMode'] = thermostatModeValue;
        changed = true;
      }
    }

    if (isOnline !== existingDevice.isOnline) {
      updates.isOnline = isOnline;
      changed = true;
    }

    const lastSeen = apiDevice.healthState?.lastUpdatedDate ? new Date(apiDevice.healthState.lastUpdatedDate) : new Date();
    const existingLastSeen = existingDevice.lastSeen instanceof Date ? existingDevice.lastSeen.getTime() : null;
    if (existingLastSeen !== lastSeen.getTime()) {
      updates.lastSeen = lastSeen;
      changed = true;
    }

    const nextHealthState = apiDevice.healthState || null;
    const currentHealthState = existingDevice?.properties?.smartThingsHealthState || null;
    if (JSON.stringify(currentHealthState) !== JSON.stringify(nextHealthState)) {
      updates['properties.smartThingsHealthState'] = nextHealthState;
      changed = true;
    }

    const normalizedCapabilities = Array.from(capabilities).sort();
    const currentCapabilities = Array.isArray(existingDevice?.properties?.smartThingsCapabilities)
      ? [...existingDevice.properties.smartThingsCapabilities].sort()
      : [];
    if (JSON.stringify(currentCapabilities) !== JSON.stringify(normalizedCapabilities)) {
      updates['properties.smartThingsCapabilities'] = normalizedCapabilities;
      changed = true;
    }

    const normalizedCategories = Array.from(categories).sort();
    const currentCategories = Array.isArray(existingDevice?.properties?.smartThingsCategories)
      ? [...existingDevice.properties.smartThingsCategories].sort()
      : [];
    if (JSON.stringify(currentCategories) !== JSON.stringify(normalizedCategories)) {
      updates['properties.smartThingsCategories'] = normalizedCategories;
      changed = true;
    }

    const upstreamProvider = this.detectSmartThingsUpstream(apiDevice) || null;
    if ((existingDevice?.properties?.smartThingsUpstream || null) !== upstreamProvider) {
      updates['properties.smartThingsUpstream'] = upstreamProvider;
      changed = true;
    }

    const componentIds = Array.isArray(apiDevice?.components)
      ? apiDevice.components
        .map((component) => component?.id)
        .filter((componentId) => typeof componentId === 'string' && componentId.trim().length > 0)
      : [];
    if (JSON.stringify(existingDevice?.properties?.componentIds || []) !== JSON.stringify(componentIds)) {
      updates['properties.componentIds'] = componentIds;
      changed = true;
    }

    const smartThingsDeviceName = apiDevice?.name || null;
    if ((existingDevice?.properties?.smartThingsDeviceName || null) !== smartThingsDeviceName) {
      updates['properties.smartThingsDeviceName'] = smartThingsDeviceName;
      changed = true;
    }

    const smartThingsLabel = apiDevice?.label || null;
    if ((existingDevice?.properties?.smartThingsLabel || null) !== smartThingsLabel) {
      updates['properties.smartThingsLabel'] = smartThingsLabel;
      changed = true;
    }

    const locationId = apiDevice?.locationId || null;
    if ((existingDevice?.properties?.smartThingsLocationId || null) !== locationId) {
      updates['properties.smartThingsLocationId'] = locationId;
      changed = true;
    }

    const roomId = apiDevice?.roomId || null;
    if ((existingDevice?.properties?.smartThingsRoomId || null) !== roomId) {
      updates['properties.smartThingsRoomId'] = roomId;
      changed = true;
    }

    const networkType = apiDevice?.deviceNetworkType || apiDevice?.type || null;
    if ((existingDevice?.properties?.smartThingsDeviceNetworkType || null) !== networkType) {
      updates['properties.smartThingsDeviceNetworkType'] = networkType;
      changed = true;
    }

    const presentationId = apiDevice?.presentationId || null;
    if ((existingDevice?.properties?.smartThingsPresentationId || null) !== presentationId) {
      updates['properties.smartThingsPresentationId'] = presentationId;
      changed = true;
    }

    const deviceTypeName = apiDevice?.deviceTypeName || null;
    if ((existingDevice?.properties?.smartThingsDeviceTypeName || null) !== deviceTypeName) {
      updates['properties.smartThingsDeviceTypeName'] = deviceTypeName;
      changed = true;
    }

    const manufacturer = apiDevice?.manufacturerName || apiDevice?.manufacturer || null;
    if ((existingDevice?.properties?.smartThingsManufacturer || null) !== manufacturer) {
      updates['properties.smartThingsManufacturer'] = manufacturer;
      changed = true;
    }

    const isThermostat = detectedType === 'thermostat';
    if (Boolean(existingDevice?.properties?.isThermostat) !== isThermostat) {
      updates['properties.isThermostat'] = isThermostat;
      changed = true;
    }

    const preferredName = (apiDevice.label || apiDevice.name || '').trim();
    if (preferredName && preferredName !== existingDevice.name) {
      updates.name = preferredName;
      changed = true;
    }

    const brand = apiDevice?.manufacturerName || apiDevice?.manufacturer || 'SmartThings';
    if ((existingDevice?.brand || '') !== brand) {
      updates.brand = brand;
      changed = true;
    }

    const model = apiDevice?.deviceTypeName || apiDevice?.presentationId || existingDevice?.model || 'SmartThings Device';
    if ((existingDevice?.model || '') !== model) {
      updates.model = model;
      changed = true;
    }

    if (apiDevice.locationId && apiDevice.roomId) {
      const roomName = await this.getRoomName(apiDevice.locationId, apiDevice.roomId);
      if (roomName && roomName !== existingDevice.room) {
        updates.room = roomName;
        changed = true;
      }
    }

    updates.updatedAt = new Date();

    return changed ? updates : null;
  }

  collectSmartThingsCapabilities(device) {
    const capabilities = new Set();

    (device.components || []).forEach((component) => {
      (component.capabilities || []).forEach((capability) => {
        if (capability?.id) {
          capabilities.add(capability.id);
        }
      });
    });

    return capabilities;
  }

  collectSmartThingsCategories(device) {
    const categories = new Set();

    (device.components || []).forEach((component) => {
      (component.categories || []).forEach((category) => {
        if (category?.name) {
          categories.add(category.name.toLowerCase());
        }
      });
    });

    return categories;
  }

  detectSmartThingsUpstream(device) {
    const haystack = [
      device?.manufacturerName,
      device?.manufacturer,
      device?.deviceTypeName,
      device?.presentationId,
      device?.name,
      device?.label
    ]
      .filter((value) => typeof value === 'string' && value.trim().length > 0)
      .join(' ')
      .toLowerCase();

    if (!haystack) {
      return '';
    }

    if (haystack.includes('ecobee')) {
      return 'ecobee';
    }

    return '';
  }

  mapSmartThingsType(capabilities, device) {
    const categories = this.collectSmartThingsCategories(device);
    return mapSmartThingsDeviceType(capabilities, categories, device);
  }

  extractStatusRoot(device) {
    if (device?.status?.main) {
      return device.status.main;
    }

    if (device?.status?.components?.main) {
      return device.status.components.main;
    }

    return device?.status || {};
  }

  getStatusValue(statusRoot, paths) {
    for (const path of paths) {
      let current = statusRoot;
      let found = true;

      for (const key of path) {
        if (
          current == null
          || typeof current !== 'object'
          || !isSafeObjectKey(key)
          || !Object.prototype.hasOwnProperty.call(current, key)
        ) {
          found = false;
          break;
        }
        current = Reflect.get(current, key);
      }

      if (!found || current == null) {
        continue;
      }

      if (typeof current === 'object' && 'value' in current) {
        return current.value;
      }

      return current;
    }

    return undefined;
  }

  mapSmartThingsStatus(type, capabilities, statusRoot, isOnline) {
    const valueFor = (...paths) => this.getStatusValue(statusRoot, paths);

    if (type === 'lock') {
      const state = valueFor(
        ['lock', 'lock', 'value'],
        ['lock', 'lock'],
        ['lock', 'value'],
        ['lock']
      );
      return typeof state === 'string' ? state.toLowerCase() === 'locked' : !!state;
    }

    if (type === 'garage') {
      const state = valueFor(
        ['garageDoorControl', 'door', 'value'],
        ['garageDoorControl', 'door'],
        ['doorControl', 'door', 'value'],
        ['doorControl', 'door']
      );
      return typeof state === 'string' ? ['open', 'opening'].includes(state.toLowerCase()) : !!state;
    }

    if (capabilities.has('switch') || capabilities.has('switchLevel')) {
      const state = valueFor(
        ['switch', 'switch', 'value'],
        ['switch', 'switch'],
        ['switch', 'value'],
        ['switch']
      );
      if (typeof state === 'string') {
        return state.toLowerCase() === 'on';
      }
      if (typeof state === 'boolean') {
        return state;
      }
      return !!state;
    }

    if (capabilities.has('contactSensor')) {
      const state = valueFor(
        ['contactSensor', 'contact', 'value'],
        ['contactSensor', 'contact'],
        ['contactSensor']
      );
      return typeof state === 'string' ? state.toLowerCase() === 'open' : !!state;
    }

    if (capabilities.has('motionSensor')) {
      const state = valueFor(
        ['motionSensor', 'motion', 'value'],
        ['motionSensor', 'motion'],
        ['motionSensor']
      );
      return typeof state === 'string' ? state.toLowerCase() === 'active' : !!state;
    }

    if (capabilities.has('presenceSensor')) {
      const state = valueFor(
        ['presenceSensor', 'presence', 'value'],
        ['presenceSensor', 'presence'],
        ['presenceSensor']
      );
      return typeof state === 'string' ? state.toLowerCase() === 'present' : !!state;
    }

    if (capabilities.has('waterSensor')) {
      const state = valueFor(
        ['waterSensor', 'water', 'value'],
        ['waterSensor', 'water'],
        ['waterSensor']
      );
      return typeof state === 'string' ? state.toLowerCase() === 'wet' : !!state;
    }

    if (capabilities.has('smokeDetector')) {
      const state = valueFor(
        ['smokeDetector', 'smoke', 'value'],
        ['smokeDetector', 'smoke'],
        ['smokeDetector']
      );
      return typeof state === 'string' ? !['clear', 'tested'].includes(state.toLowerCase()) : !!state;
    }

    if (capabilities.has('carbonMonoxideDetector')) {
      const state = valueFor(
        ['carbonMonoxideDetector', 'carbonMonoxide', 'value'],
        ['carbonMonoxideDetector', 'carbonMonoxide'],
        ['carbonMonoxideDetector']
      );
      return typeof state === 'string' ? !['clear', 'tested'].includes(state.toLowerCase()) : !!state;
    }

    if (capabilities.has('valve')) {
      const state = valueFor(
        ['valve', 'valve', 'value'],
        ['valve', 'valve'],
        ['valve']
      );
      return typeof state === 'string' ? state.toLowerCase() === 'open' : !!state;
    }

    if (capabilities.has('alarm')) {
      const state = valueFor(
        ['alarm', 'alarm', 'value'],
        ['alarm', 'alarm'],
        ['alarm']
      );
      return typeof state === 'string' ? state.toLowerCase() !== 'off' : !!state;
    }

    if (type === 'thermostat') {
      const state = valueFor(
        ['thermostatOperatingState', 'operatingState', 'value'],
        ['thermostatOperatingState', 'operatingState'],
        ['thermostatMode', 'thermostatMode', 'value'],
        ['thermostatMode', 'thermostatMode']
      );
      if (typeof state === 'string') {
        return state.toLowerCase() !== 'off' && state.toLowerCase() !== 'idle';
      }
      return !!state;
    }

    return !!isOnline;
  }

  mapSmartThingsBrightness(capabilities, statusRoot) {
    if (!capabilities.has('switchLevel')) {
      return undefined;
    }

    const value = this.getStatusValue(statusRoot, [
      ['switchLevel', 'level', 'value'],
      ['switchLevel', 'level'],
      ['level']
    ]);

    if (value === undefined || value === null) {
      return undefined;
    }

    const numeric = Number(value);
    if (Number.isNaN(numeric)) {
      return undefined;
    }

    return Math.min(Math.max(Math.round(numeric), 0), 100);
  }

  mapSmartThingsTemperature(statusRoot) {
    const value = this.getStatusValue(statusRoot, [
      ['temperatureMeasurement', 'temperature', 'value'],
      ['temperatureMeasurement', 'temperature'],
      ['temperature']
    ]);

    if (value === undefined || value === null) {
      return undefined;
    }

    const numeric = Number(value);
    if (Number.isNaN(numeric)) {
      return undefined;
    }

    return numeric;
  }

  mapSmartThingsTargetTemperature(statusRoot) {
    const value = this.getStatusValue(statusRoot, [
      ['thermostatCoolingSetpoint', 'coolingSetpoint', 'value'],
      ['thermostatCoolingSetpoint', 'coolingSetpoint'],
      ['thermostatHeatingSetpoint', 'heatingSetpoint', 'value'],
      ['thermostatHeatingSetpoint', 'heatingSetpoint']
    ]);

    if (value === undefined || value === null) {
      return undefined;
    }

    const numeric = Number(value);
    if (Number.isNaN(numeric)) {
      return undefined;
    }

    return numeric;
  }

  mapSmartThingsBattery(statusRoot) {
    const value = this.getStatusValue(statusRoot, [
      ['battery', 'battery', 'value'],
      ['battery', 'battery'],
      ['battery']
    ]);

    if (value === undefined || value === null) {
      return null;
    }

    const numeric = Number(value);
    if (Number.isNaN(numeric)) {
      return null;
    }

    return Math.min(Math.max(Math.round(numeric), 0), 100);
  }

  mapSmartThingsThermostatMode(statusRoot) {
    const value = this.getStatusValue(statusRoot, [
      ['thermostatMode', 'thermostatMode', 'value'],
      ['thermostatMode', 'thermostatMode'],
      ['thermostatMode', 'value'],
      ['thermostatMode']
    ]);

    if (typeof value !== 'string') {
      return undefined;
    }

    const normalized = value
      .trim()
      .toLowerCase()
      .replace(/[\s_-]/g, '');

    if (normalized === 'auto') {
      return 'auto';
    }
    if (normalized === 'cool') {
      return 'cool';
    }
    if (normalized === 'heat' || normalized === 'auxheatonly' || normalized === 'emergencyheat') {
      return 'heat';
    }
    if (normalized === 'off') {
      return 'off';
    }

    return undefined;
  }

  async getRoomName(locationId, roomId) {
    if (!locationId || !roomId) {
      return null;
    }

    if (!this.roomsCache.has(locationId)) {
      try {
        const response = await this.makeAuthenticatedRequest(`/locations/${locationId}/rooms`);
        const roomMap = new Map();
        (response?.items || []).forEach((room) => {
          if (room?.roomId || room?.id) {
            roomMap.set(room.roomId || room.id, room.name || '');
          }
        });
        this.roomsCache.set(locationId, roomMap);
      } catch (error) {
        console.warn(`SmartThingsService: Unable to fetch rooms for location ${locationId}: ${error.message}`);
        this.roomsCache.set(locationId, new Map());
      }
    }

    const rooms = this.roomsCache.get(locationId);
    return rooms?.get(roomId) || null;
  }

  async getLocationName(locationId) {
    if (!locationId) {
      return null;
    }

    if (this.locationNameCache.has(locationId)) {
      return this.locationNameCache.get(locationId);
    }

    try {
      const response = await this.makeAuthenticatedRequest(`/locations/${locationId}`);
      const name = response?.name || null;
      this.locationNameCache.set(locationId, name);
      return name;
    } catch (error) {
      console.warn(`SmartThingsService: Unable to fetch location ${locationId}: ${error.message}`);
      this.locationNameCache.set(locationId, null);
      return null;
    }
  }

  normalizeArmState(state) {
    if (!state) {
      throw new Error('Arm state is required');
    }

    const normalized = state.toString().trim().toLowerCase();

    if (normalized === 'disarmed' || normalized === 'disarm') {
      return 'Disarmed';
    }

    if (normalized === 'armedstay' || normalized === 'stay' || normalized === 'armstay' || normalized === 'armed_stay') {
      return 'ArmedStay';
    }

    if (normalized === 'armedaway' || normalized === 'away' || normalized === 'armaway' || normalized === 'armed_away') {
      return 'ArmedAway';
    }

    throw new Error(`Unsupported SmartThings arm state: ${state}`);
  }

  extractSwitchValueFromStatus(status) {
    const switchComponent = status?.components?.main?.switch;
    const switchAttribute = switchComponent?.switch;
    const switchValue =
      switchAttribute?.value ??
      switchAttribute?.data?.value ??
      switchAttribute ??
      switchComponent?.value ??
      switchComponent;

    let normalized = null;
    if (typeof switchValue === 'string') {
      const lowered = switchValue.toLowerCase();
      if (lowered === 'on' || lowered === 'off') {
        normalized = lowered;
      }
    } else if (typeof switchValue === 'boolean') {
      normalized = switchValue ? 'on' : 'off';
    }

    return {
      value: switchValue,
      normalized
    };
  }

  async updateSthmCommandLog({
    integration,
    requestedState,
    result,
    deviceId = '',
    errorMessage = ''
  } = {}) {
    if (!integration?.sthm || typeof integration.save !== 'function') {
      return;
    }

    integration.sthm.lastCommandRequestedState = requestedState || '';
    integration.sthm.lastCommandRequestedAt = new Date();
    integration.sthm.lastCommandResult = result || '';
    integration.sthm.lastCommandError = errorMessage || '';
    integration.sthm.lastCommandDeviceId = deviceId || '';

    await integration.save();
  }

  async getSthmVirtualSwitchConfig(options = {}) {
    const integration = await SmartThingsIntegration.getIntegration();
    const rawConfig = integration?.sthm || {};
    const requireAll = options.requireAll !== false;
    const supportedMappings = {
      disarm: {
        key: 'disarmDeviceId',
        label: 'Disarm'
      },
      armStay: {
        key: 'armStayDeviceId',
        label: 'Arm Stay'
      },
      armAway: {
        key: 'armAwayDeviceId',
        label: 'Arm Away'
      },
      silence: {
        key: 'silenceDeviceId',
        label: 'Silence'
      }
    };

    const sanitize = (value) => (typeof value === 'string' ? value.trim() : '');

    const config = {
      armAwayDeviceId: sanitize(rawConfig.armAwayDeviceId),
      armStayDeviceId: sanitize(rawConfig.armStayDeviceId),
      disarmDeviceId: sanitize(rawConfig.disarmDeviceId),
      silenceDeviceId: sanitize(rawConfig.silenceDeviceId),
      locationId: sanitize(rawConfig.locationId),
      lastArmState: sanitize(rawConfig.lastArmState)
    };

    const requestedMappings = Array.isArray(options.requiredMappings)
      ? options.requiredMappings
        .map((mapping) => (typeof mapping === 'string' ? mapping.trim() : ''))
        .filter((mapping) => supportedMappings[mapping])
      : null;
    const requiredMappings = requestedMappings || (requireAll ? ['disarm', 'armStay', 'armAway'] : []);

    if (requiredMappings.length > 0) {
      const missing = requiredMappings
        .filter((mapping) => !config[supportedMappings[mapping].key])
        .map((mapping) => supportedMappings[mapping].label);
      if (missing.length > 0) {
        const requiredSwitchNames = requiredMappings.map((mapping) => `"STHM ${supportedMappings[mapping].label}"`);
        const error = new Error(`SmartThings STHM virtual switches are not fully configured. Missing: ${missing.join(', ')}. Please assign ${requiredSwitchNames.join(', ')} in integration settings.`);
        error.code = 'SMARTTHINGS_STHM_UNCONFIGURED';
        error.status = 400;
        throw error;
      }
    }

    return { integration, config };
  }

  async determineArmStateFromVirtualSwitches(config) {
    const candidates = [
      { armState: 'Disarmed', deviceId: config.disarmDeviceId },
      { armState: 'ArmedStay', deviceId: config.armStayDeviceId },
      { armState: 'ArmedAway', deviceId: config.armAwayDeviceId }
    ];

    const activeCandidates = [];

    for (const candidate of candidates) {
      if (!candidate.deviceId) {
        continue;
      }

      try {
        const status = await this.getDeviceStatus(candidate.deviceId);
        const { value: switchValue } = this.extractSwitchValueFromStatus(status);

        const debugValue = typeof switchValue === 'object' ? JSON.stringify(switchValue) : switchValue;
        console.debug(`SmartThingsService: STHM virtual switch ${candidate.armState} (${candidate.deviceId}) reports value=${debugValue}`);

        if (typeof switchValue === 'string' && switchValue.toLowerCase() === 'on') {
          activeCandidates.push({
            armState: candidate.armState,
            source: 'virtualSwitch-status',
            deviceId: candidate.deviceId,
            raw: status
          });
          continue;
        }

        if (switchValue === true) {
          activeCandidates.push({
            armState: candidate.armState,
            source: 'virtualSwitch-status',
            deviceId: candidate.deviceId,
            raw: status
          });
        }
      } catch (error) {
        console.warn(`SmartThingsService: Unable to read STHM virtual switch ${candidate.armState} status (${candidate.deviceId}): ${error.message}`);
      }
    }

    if (activeCandidates.length === 1) {
      return activeCandidates[0];
    }

    if (activeCandidates.length > 1) {
      const preferredBySafety = ['ArmedAway', 'ArmedStay', 'Disarmed'];
      const selected = preferredBySafety
        .map((state) => activeCandidates.find((candidate) => candidate.armState === state))
        .find(Boolean) || activeCandidates[0];

      console.warn('SmartThingsService: Multiple STHM virtual switches are ON simultaneously; using safety-priority arm state selection', {
        activeStates: activeCandidates.map((candidate) => candidate.armState),
        selectedState: selected.armState
      });

      return {
        ...selected,
        source: 'virtualSwitch-status-conflict',
        conflictStates: activeCandidates.map((candidate) => candidate.armState)
      };
    }

    return null;
  }

  resolveArmStateFromSwitchStatuses(switchStatuses, cachedArmState = null) {
    const entries = [
      { key: 'disarm', armState: 'Disarmed' },
      { key: 'armStay', armState: 'ArmedStay' },
      { key: 'armAway', armState: 'ArmedAway' }
    ];

    const active = entries.filter((entry) => switchStatuses?.[entry.key]?.switchState === 'on');
    if (active.length === 1) {
      return {
        armState: active[0].armState,
        source: 'virtualSwitch-status',
        error: null
      };
    }

    if (active.length > 1) {
      const preferredBySafety = ['ArmedAway', 'ArmedStay', 'Disarmed'];
      const selected = preferredBySafety
        .map((state) => active.find((entry) => entry.armState === state))
        .find(Boolean) || active[0];

      return {
        armState: selected.armState,
        source: 'virtualSwitch-status-conflict',
        error: `Multiple STHM switches are ON (${active.map((entry) => entry.armState).join(', ')})`
      };
    }

    if (cachedArmState) {
      return {
        armState: cachedArmState,
        source: 'cached',
        error: null
      };
    }

    return {
      armState: null,
      source: 'unknown',
      error: null
    };
  }

  async getSthmDiagnostics(options = {}) {
    const startedAt = Date.now();
    const trace = [];
    const track = (event, meta = {}) => {
      trace.push({
        at: new Date().toISOString(),
        event,
        ...meta
      });
    };

    const switchProbeTimeoutMs = Math.max(800, Math.min(Number(options.switchProbeTimeoutMs) || 2000, 6000));
    const deepProbeTimeoutMs = Math.max(800, Math.min(Number(options.deepProbeTimeoutMs) || 2000, 6000));
    const includeDeepProbe = options.includeDeepProbe === true;

    let integration = null;
    let config = {
      armAwayDeviceId: '',
      armStayDeviceId: '',
      disarmDeviceId: '',
      silenceDeviceId: '',
      locationId: '',
      lastArmState: ''
    };
    let useOAuth = true;
    let hasPatToken = false;
    let hasOAuthAccess = false;

    const switchStatuses = {
      disarm: {
        label: 'Disarm',
        deviceId: '',
        mapped: false,
        deviceLabel: '',
        switchState: 'unknown',
        error: ''
      },
      silence: {
        label: 'Silence',
        deviceId: '',
        mapped: false,
        deviceLabel: '',
        switchState: 'unknown',
        error: ''
      },
      armStay: {
        label: 'Arm Stay',
        deviceId: '',
        mapped: false,
        deviceLabel: '',
        switchState: 'unknown',
        error: ''
      },
      armAway: {
        label: 'Arm Away',
        deviceId: '',
        mapped: false,
        deviceLabel: '',
        switchState: 'unknown',
        error: ''
      }
    };

    let resolvedState = null;
    let resolvedStateSource = 'unknown';
    let resolvedStateError = null;

    track('start', { switchProbeTimeoutMs, includeDeepProbe, deepProbeTimeoutMs });

    try {
      const virtualSwitchConfig = await this.getSthmVirtualSwitchConfig({ requireAll: false });
      integration = virtualSwitchConfig.integration;
      config = virtualSwitchConfig.config;

      const settings = await Settings.getSettings();
      useOAuth = settings?.smartthingsUseOAuth !== false;
      hasPatToken = Boolean(settings?.smartthingsToken && settings.smartthingsToken.trim());
      hasOAuthAccess = Boolean(
        integration?.isConfigured &&
        (
          integration?.isConnected ||
          integration?.accessToken ||
          integration?.refreshToken
        )
      );

      track('auth-mode', {
        mode: useOAuth ? 'oauth' : 'pat',
        canIssueCommands: useOAuth ? hasOAuthAccess : hasPatToken
      });

      const switchEntries = [
        { key: 'disarm', label: 'Disarm', armState: 'Disarmed', deviceId: config.disarmDeviceId },
        { key: 'silence', label: 'Silence', armState: null, deviceId: config.silenceDeviceId },
        { key: 'armStay', label: 'Arm Stay', armState: 'ArmedStay', deviceId: config.armStayDeviceId },
        { key: 'armAway', label: 'Arm Away', armState: 'ArmedAway', deviceId: config.armAwayDeviceId }
      ];

      const connectedDevices = Array.isArray(integration?.connectedDevices) ? integration.connectedDevices : [];
      await Promise.all(switchEntries.map(async (entry) => {
        const status = switchStatuses[entry.key];
        status.deviceId = entry.deviceId || '';
        status.mapped = Boolean(entry.deviceId);

        if (!entry.deviceId) {
          track('switch-probe-skipped', { key: entry.key, reason: 'not-mapped' });
          return;
        }

        const mappedDevice = connectedDevices.find((device) => device?.deviceId === entry.deviceId);
        status.deviceLabel = mappedDevice?.label || mappedDevice?.name || '';

        const probeStartedAt = Date.now();
        try {
          const deviceStatus = await this.withTimeout(
            this.getDeviceStatus(entry.deviceId),
            switchProbeTimeoutMs,
            `device status lookup for ${entry.label}`
          );
          const extracted = this.extractSwitchValueFromStatus(deviceStatus);
          status.switchState = extracted.normalized || 'unknown';
          track('switch-probe-ok', {
            key: entry.key,
            state: status.switchState,
            tookMs: Date.now() - probeStartedAt
          });
        } catch (error) {
          status.error = error.message;
          track('switch-probe-error', {
            key: entry.key,
            error: error.message,
            tookMs: Date.now() - probeStartedAt
          });
        }
      }));

      const cachedArmState = integration?.sthm?.lastArmState || null;
      let resolved = this.resolveArmStateFromSwitchStatuses(switchStatuses, cachedArmState);
      resolvedState = resolved.armState;
      resolvedStateSource = resolved.source;
      resolvedStateError = resolved.error;
      track('state-from-switches', {
        armState: resolvedState,
        source: resolvedStateSource,
        error: resolvedStateError || undefined
      });

      if (includeDeepProbe && (!resolvedState || resolvedStateSource === 'cached')) {
        const deepProbeStartedAt = Date.now();
        try {
          const state = await this.withTimeout(
            this.getSecurityArmState(config.locationId || undefined),
            deepProbeTimeoutMs,
            'security arm state lookup'
          );
          if (state?.armState) {
            resolvedState = state.armState;
            resolvedStateSource = state.source || 'security-endpoint-probe';
            resolvedStateError = null;
          }
          track('deep-probe-ok', {
            armState: state?.armState || null,
            source: state?.source || 'unknown',
            tookMs: Date.now() - deepProbeStartedAt
          });
        } catch (error) {
          track('deep-probe-error', {
            error: error.message,
            tookMs: Date.now() - deepProbeStartedAt
          });
          if (!resolvedStateError) {
            resolvedStateError = error.message;
          }
        }
      }
    } catch (error) {
      track('diagnostics-error', { error: error.message });
      if (!resolvedStateError) {
        resolvedStateError = error.message;
      }
    }

    track('complete', { tookMs: Date.now() - startedAt });

    return {
      generatedAt: new Date().toISOString(),
      integration: integration?.toSanitized ? integration.toSanitized() : integration,
      configuration: {
        isConfigured: Boolean(integration?.isConfigured),
        isConnected: Boolean(integration?.isConnected),
        hasFullMapping: Boolean(config.disarmDeviceId && config.armStayDeviceId && config.armAwayDeviceId),
        hasSilenceMapping: Boolean(config.silenceDeviceId),
        locationId: config.locationId || null
      },
      auth: {
        mode: useOAuth ? 'oauth' : 'pat',
        hasPatToken,
        hasOAuthAccess,
        canIssueCommands: useOAuth ? hasOAuthAccess : hasPatToken
      },
      switchStatuses,
      resolvedSecurityState: {
        armState: resolvedState,
        source: resolvedStateSource,
        error: resolvedStateError || null
      },
      lastCommand: {
        requestedState: integration?.sthm?.lastCommandRequestedState || null,
        requestedAt: integration?.sthm?.lastCommandRequestedAt || null,
        result: integration?.sthm?.lastCommandResult || null,
        error: integration?.sthm?.lastCommandError || null,
        deviceId: integration?.sthm?.lastCommandDeviceId || null
      },
      trace,
      tookMs: Date.now() - startedAt
    };
  }

  async determineArmStateFromSecurityDevices({ integration, locationId }) {
    const candidateIds = new Set();
    const connectedDevices = Array.isArray(integration?.connectedDevices) ? integration.connectedDevices : [];

    const matchesSecurityCapability = (capabilityId) => {
      if (typeof capabilityId !== 'string') return false;
      const normalized = capabilityId.toLowerCase();
      return normalized === 'securitysystem' || (normalized.includes('security') && normalized.includes('system'));
    };

    for (const device of connectedDevices) {
      if (device?.deviceId && Array.isArray(device.capabilities) && device.capabilities.some(matchesSecurityCapability)) {
        candidateIds.add(device.deviceId.trim());
      }
    }

    if (candidateIds.size === 0) {
      try {
        const devices = await this.getDevices();
        for (const device of devices) {
          const deviceId = device?.deviceId;
          if (!deviceId || candidateIds.has(deviceId)) {
            continue;
          }
          const capabilities = device?.components?.[0]?.capabilities?.map(cap => cap.id) || [];
          if (capabilities.some(matchesSecurityCapability)) {
            candidateIds.add(deviceId.trim());
          }
        }
      } catch (error) {
        console.warn(`SmartThingsService: Unable to enumerate devices for security status detection: ${error.message}`);
      }
    }

    for (const deviceId of candidateIds) {
      try {
        const status = await this.getDeviceStatus(deviceId);
        const securityComponent = status?.components?.main?.securitySystem;
        if (!securityComponent) {
          continue;
        }

        const valueFields = [
          'securitySystemStatus',
          'securitySystemState',
          'status',
          'armState',
          'securityStatus'
        ];

        let rawValue = null;
        for (const field of valueFields) {
          const candidate = securityComponent[field];
          if (typeof candidate === 'string' && candidate) {
            rawValue = candidate;
            break;
          }
          if (candidate && typeof candidate === 'object' && typeof candidate.value !== 'undefined') {
            rawValue = candidate.value;
            break;
          }
        }

        if (!rawValue) {
          console.debug('%s', `SmartThingsService: Security device ${deviceId} main component missing expected status fields`, Object.keys(securityComponent));
          continue;
        }

        const normalized = this.normalizeArmState(rawValue);

        if (integration && typeof integration.updateSecurityArmState === 'function') {
          await integration.updateSecurityArmState({
            armState: normalized,
            locationId: locationId || undefined
          });
        } else if (integration?.sthm) {
          integration.sthm.lastArmState = normalized;
          integration.sthm.lastArmStateUpdatedAt = new Date();
          if (locationId) {
            integration.sthm.locationId = locationId;
          }
        }

        return {
          armState: normalized,
          source: 'securitySystem-device',
          deviceId,
          raw: status
        };
      } catch (error) {
        console.warn(`SmartThingsService: Unable to read security device ${deviceId} status: ${error.message}`);
      }
    }

    console.debug('SmartThingsService: No securitySystem-capable devices reported actionable status');
    return null;
  }

  async pulseVirtualSwitch(deviceId, { ensureReset = true, delayMs = 300 } = {}) {
    if (!deviceId) {
      throw new Error('SmartThings virtual switch device ID is required');
    }

    if (ensureReset) {
      try {
        await this.sendDeviceCommand(deviceId, [{
          component: 'main',
          capability: 'switch',
          command: 'off'
        }]);
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, 1000)));
        }
      } catch (error) {
        if (error?.status && [400, 404, 409, 422].includes(error.status)) {
          console.debug(`SmartThingsService: Ignoring pre-reset failure for STHM switch ${deviceId}: ${error.message}`);
        } else {
          throw error;
        }
      }
    }

    try {
      await this.sendDeviceCommand(deviceId, [{
        component: 'main',
        capability: 'switch',
        command: 'on'
      }]);
    } catch (error) {
      if (error?.status && [400, 404, 422].includes(error.status)) {
        console.debug(`SmartThingsService: Switch "on" command rejected for ${deviceId}, attempting momentary push: ${error.message}`);
        await this.sendDeviceCommand(deviceId, [{
          component: 'main',
          capability: 'momentary',
          command: 'push'
        }]);
        return;
      }

      throw error;
    }
  }

  async resolveLocationId(locationId) {
    if (locationId) {
      return locationId.trim();
    }

    const integration = await SmartThingsIntegration.getIntegration();

    if (integration?.sthm?.locationId) {
      return integration.sthm.locationId;
    }

    const connectedDeviceWithLocation = integration?.connectedDevices?.find(device => device.locationId);
    if (connectedDeviceWithLocation) {
      return connectedDeviceWithLocation.locationId;
    }

    const anySmartThingsDevice = await Device.findOne({ 'properties.source': 'smartthings', 'properties.smartThingsLocationId': { $exists: true, $ne: null } });
    if (anySmartThingsDevice?.properties?.smartThingsLocationId) {
      return anySmartThingsDevice.properties.smartThingsLocationId;
    }

    throw new Error('Unable to determine SmartThings location ID. Please ensure at least one device is synced.');
  }

  async getSecurityArmState(locationId) {
    const providedLocationId = typeof locationId === 'string' ? locationId.trim() : '';
    let resolvedLocationId = providedLocationId || null;

    const { integration, config } = await this.getSthmVirtualSwitchConfig({ requireAll: false });

    if (!resolvedLocationId && config.locationId) {
      resolvedLocationId = config.locationId;
    }

    if (!resolvedLocationId) {
      try {
        resolvedLocationId = await this.resolveLocationId();
      } catch (resolveError) {
        console.debug(`SmartThingsService: Unable to auto-resolve SmartThings location for security state lookup: ${resolveError.message}`);
      }
    }

    if (resolvedLocationId) {
      const candidateEndpoints = [
        `/locations/${resolvedLocationId}/security/armState`,
        `/locations/${resolvedLocationId}/security/arm-state`
      ];

      for (const endpoint of candidateEndpoints) {
        try {
          const response = await this.makeAuthenticatedRequest(endpoint);
          const armState = response?.armState || response?.location?.security?.armState || null;
          const normalizedState = armState ? this.normalizeArmState(armState) : null;

          if (integration && typeof integration.updateSecurityArmState === 'function' && normalizedState) {
            await integration.updateSecurityArmState({ armState: normalizedState, locationId: resolvedLocationId });
          } else if (integration?.sthm && normalizedState) {
            integration.sthm.lastArmState = normalizedState;
            integration.sthm.lastArmStateUpdatedAt = new Date();
            integration.sthm.locationId = resolvedLocationId;
          }

          return {
            locationId: resolvedLocationId,
            armState: normalizedState,
            raw: response,
            source: 'smartthings-security-endpoint'
          };
        } catch (error) {
          if (error.status && [404, 405, 422].includes(error.status)) {
            continue;
          }

          if (error.status && [401, 403].includes(error.status)) {
            console.warn(`SmartThingsService: Direct security armState request (${endpoint}) denied (${error.status}); falling back to virtual switches`);
            break;
          }

          console.warn(`SmartThingsService: Security armState request failed via ${endpoint}: ${error.message}`);
          break;
        }
      }
    }

    let fallback = await this.determineArmStateFromVirtualSwitches(config);

    if (!fallback?.armState) {
      fallback = await this.determineArmStateFromSecurityDevices({
        integration,
        locationId: resolvedLocationId || config.locationId || null
      });
    }

    if (fallback?.armState) {
      const fallbackLocation = resolvedLocationId || config.locationId || null;

      if (fallback.source !== 'securitySystem-device') {
        if (integration && typeof integration.updateSecurityArmState === 'function') {
          await integration.updateSecurityArmState({
            armState: fallback.armState,
            locationId: fallbackLocation || undefined
          });
        } else if (integration?.sthm) {
          integration.sthm.lastArmState = fallback.armState;
          integration.sthm.lastArmStateUpdatedAt = new Date();
          if (fallbackLocation) {
            integration.sthm.locationId = fallbackLocation;
          }
        }
      }

      return {
        locationId: fallbackLocation,
        armState: fallback.armState,
        raw: fallback.raw || null,
        source: fallback.source,
        deviceId: fallback.deviceId || null
      };
    }

    const storedArmState = integration?.sthm?.lastArmState || null;
    const fallbackLocation = resolvedLocationId || config.locationId || null;

    return {
      locationId: fallbackLocation,
      armState: storedArmState || null,
      raw: null,
      source: storedArmState ? 'cached' : 'unknown'
    };
  }

  async setSecurityArmState(state, locationId) {
    const normalizedState = this.normalizeArmState(state);
    let integration = null;
    let targetDeviceId = '';

    try {
      const resolved = await this.getSthmVirtualSwitchConfig({ requireAll: normalizedState !== 'Disarmed' });
      integration = resolved.integration;
      const { config } = resolved;

      const requestedLocationId = typeof locationId === 'string' ? locationId.trim() : '';
      let resolvedLocationId = requestedLocationId || config.locationId || null;

      if (!resolvedLocationId) {
        try {
          resolvedLocationId = await this.resolveLocationId();
        } catch (resolveError) {
          console.debug(`SmartThingsService: Unable to auto-resolve SmartThings location for STHM command: ${resolveError.message}`);
        }
      }

      const deviceMap = {
        Disarmed: config.disarmDeviceId,
        ArmedStay: config.armStayDeviceId,
        ArmedAway: config.armAwayDeviceId
      };

      targetDeviceId = deviceMap[normalizedState];
      if (!targetDeviceId) {
        throw new Error(`SmartThings virtual switch not configured for STHM state ${normalizedState}`);
      }

      const devicesToTurnOff = Array.from(new Set(
        Object.values(deviceMap).filter((candidateId) => candidateId && candidateId !== targetDeviceId)
      ));

      for (const deviceId of devicesToTurnOff) {
        try {
          await this.sendDeviceCommand(deviceId, [{
            component: 'main',
            capability: 'switch',
            command: 'off'
          }]);
        } catch (error) {
          if (error?.status && [400, 404, 409, 422].includes(error.status)) {
            console.debug(`SmartThingsService: Ignoring companion STHM switch reset failure for ${deviceId}: ${error.message}`);
          } else {
            throw error;
          }
        }
      }

      console.log(`SmartThingsService: Triggering STHM virtual switch ${targetDeviceId} for state ${normalizedState}`);
      await this.pulseVirtualSwitch(targetDeviceId, { ensureReset: true, delayMs: 300 });

      if (integration && typeof integration.updateSecurityArmState === 'function') {
        await integration.updateSecurityArmState({
          armState: normalizedState,
          locationId: resolvedLocationId || config.locationId || ''
        });
      } else if (integration?.sthm) {
        integration.sthm.lastArmState = normalizedState;
        integration.sthm.lastArmStateUpdatedAt = new Date();
        if (resolvedLocationId || config.locationId) {
          integration.sthm.locationId = resolvedLocationId || config.locationId;
        }
      }

      await this.updateSthmCommandLog({
        integration,
        requestedState: normalizedState,
        result: 'success',
        deviceId: targetDeviceId,
        errorMessage: ''
      });

      return {
        locationId: resolvedLocationId || config.locationId || null,
        armState: normalizedState,
        triggeredDeviceId: targetDeviceId,
        via: 'virtualSwitch'
      };
    } catch (error) {
      try {
        await this.updateSthmCommandLog({
          integration,
          requestedState: normalizedState,
          result: 'failed',
          deviceId: targetDeviceId,
          errorMessage: error.message
        });
      } catch (logError) {
        console.warn(`SmartThingsService: Failed to record STHM command error telemetry: ${logError.message}`);
      }

      throw error;
    }
  }

  async triggerSthmSilenceSwitch() {
    let integration = null;
    let targetDeviceId = '';

    try {
      const resolved = await this.getSthmVirtualSwitchConfig({
        requireAll: false,
        requiredMappings: ['silence']
      });
      integration = resolved.integration;
      targetDeviceId = resolved.config.silenceDeviceId;

      console.log(`SmartThingsService: Triggering STHM silence switch ${targetDeviceId}`);
      await this.pulseVirtualSwitch(targetDeviceId, { ensureReset: true, delayMs: 300 });

      await this.updateSthmCommandLog({
        integration,
        requestedState: 'SilenceRoutine',
        result: 'success',
        deviceId: targetDeviceId,
        errorMessage: ''
      });

      return {
        silenced: true,
        triggeredDeviceId: targetDeviceId,
        via: 'virtualSwitch'
      };
    } catch (error) {
      try {
        await this.updateSthmCommandLog({
          integration,
          requestedState: 'SilenceRoutine',
          result: 'failed',
          deviceId: targetDeviceId,
          errorMessage: error.message
        });
      } catch (logError) {
        console.warn(`SmartThingsService: Failed to record STHM silence error telemetry: ${logError.message}`);
      }

      throw error;
    }
  }

  async silenceAlarmDevice(deviceId, options = {}) {
    const normalizedDeviceId = typeof deviceId === 'string' ? deviceId.trim() : '';
    if (!normalizedDeviceId) {
      throw new Error('SmartThings alarm device ID is required');
    }

    const normalizeValues = (values, transform = (value) => value) => (
      Array.isArray(values)
        ? values
          .map((value) => (typeof value === 'string' ? transform(value.trim()) : ''))
          .filter(Boolean)
        : []
    );

    const capabilities = new Set(normalizeValues(options.capabilities));
    const categories = new Set(normalizeValues(options.categories, (value) => value.toLowerCase()));
    const commandCandidates = [];

    if (capabilities.has('alarm')) {
      commandCandidates.push({
        capability: 'alarm',
        command: 'off',
        via: 'alarm.off'
      });
    }

    if (capabilities.has('switch') || categories.has('siren')) {
      commandCandidates.push({
        capability: 'switch',
        command: 'off',
        via: 'switch.off'
      });
    }

    if (commandCandidates.length === 0) {
      commandCandidates.push(
        {
          capability: 'alarm',
          command: 'off',
          via: 'alarm.off'
        },
        {
          capability: 'switch',
          command: 'off',
          via: 'switch.off'
        }
      );
    }

    let lastRecoverableError = null;
    for (const candidate of commandCandidates) {
      try {
        await this.sendDeviceCommand(normalizedDeviceId, [{
          component: 'main',
          capability: candidate.capability,
          command: candidate.command
        }]);

        console.log(`SmartThingsService: Silenced alarm device ${normalizedDeviceId} via ${candidate.via}`);
        return {
          deviceId: normalizedDeviceId,
          via: candidate.via
        };
      } catch (error) {
        if (error?.status && [400, 404, 409, 422].includes(error.status)) {
          lastRecoverableError = error;
          console.debug(`SmartThingsService: Alarm silence command ${candidate.via} failed for ${normalizedDeviceId}; trying fallback if available (${error.message})`);
          continue;
        }

        throw error;
      }
    }

    throw lastRecoverableError || new Error(`Unable to silence SmartThings alarm device ${normalizedDeviceId}`);
  }

  /**
   * Get single device details
   * @param {string} deviceId - Device ID
   * @returns {Promise<Object>} Device details
   */
  async getDevice(deviceId) {
    try {
      console.log(`SmartThingsService: Fetching device details for ${deviceId}`);

      const data = await this.makeAuthenticatedRequest(`/devices/${deviceId}`);

      console.log('SmartThingsService: Successfully fetched device details');
      return data;
    } catch (error) {
      console.error('SmartThingsService: Error fetching device:', error.message);
      throw error;
    }
  }

  /**
   * Delete a SmartThings device. For hub-connected Z-Wave devices, SmartThings
   * uses device removal to put the owning hub into Z-Wave exclusion mode.
   * @param {string} deviceId - Device ID
   * @returns {Promise<Object>} Delete response
   */
  async deleteDevice(deviceId) {
    try {
      console.log(`SmartThingsService: Deleting device ${deviceId}`);

      const data = await this.makeAuthenticatedRequest(`/devices/${deviceId}`, {
        method: 'DELETE'
      });

      console.log('SmartThingsService: Device delete request accepted');
      return data || {};
    } catch (error) {
      console.error('SmartThingsService: Error deleting device:', error.message);
      throw error;
    }
  }

  /**
   * Get device health
   * @param {string} deviceId - Device ID
   * @returns {Promise<Object>} Device health
   */
  async getDeviceHealth(deviceId) {
    try {
      console.log(`SmartThingsService: Fetching device health for ${deviceId}`);

      const data = await this.makeAuthenticatedRequest(`/devices/${deviceId}/health`);

      console.log('SmartThingsService: Successfully fetched device health');
      return data;
    } catch (error) {
      console.error('SmartThingsService: Error fetching device health:', error.message);
      throw error;
    }
  }

  /**
   * Get SmartThings hub health
   * @param {string} hubDeviceId - Hub device ID
   * @returns {Promise<Object>} Hub health
   */
  async getHubHealth(hubDeviceId) {
    try {
      console.log(`SmartThingsService: Fetching hub health for ${hubDeviceId}`);

      const data = await this.makeAuthenticatedRequest(`/installed-hubs/${hubDeviceId}/health`);

      console.log('SmartThingsService: Successfully fetched hub health');
      return data;
    } catch (error) {
      console.error('SmartThingsService: Error fetching hub health:', error.message);
      throw error;
    }
  }

  /**
   * Get device status
   * @param {string} deviceId - Device ID
   * @returns {Promise<Object>} Device status
   */
  async getDeviceStatus(deviceId) {
    try {
      console.log(`SmartThingsService: Fetching device status for ${deviceId}`);

      const data = await this.makeAuthenticatedRequest(`/devices/${deviceId}/status`);

      console.log('SmartThingsService: Successfully fetched device status');
      return data;
    } catch (error) {
      console.error('SmartThingsService: Error fetching device status:', error.message);
      throw error;
    }
  }

  /**
   * Send command to device
   * @param {string} deviceId - Device ID
   * @param {Array} commands - Array of command objects
   * @returns {Promise<Object>} Command response
   */
  async sendDeviceCommand(deviceId, commands) {
    try {
      console.log(`SmartThingsService: Sending command to device ${deviceId}`);

      const payload = (Array.isArray(commands) ? commands : [commands]).map((command, index) => {
        if (!command || typeof command !== 'object') {
          throw new Error(`SmartThings command at index ${index} must be an object`);
        }

        const normalized = { ...command };

        const capability = typeof normalized.capability === 'string' ? normalized.capability.trim() : '';
        const smartCommand = typeof normalized.command === 'string' ? normalized.command.trim() : '';
        const component = typeof normalized.component === 'string' ? normalized.component.trim() : 'main';

        if (!capability || !smartCommand) {
          throw new Error(`SmartThings command at index ${index} requires both capability and command`);
        }

        normalized.capability = capability;
        normalized.command = smartCommand;
        normalized.component = component || 'main';

        return normalized;
      });

      if (payload.length === 0) {
        throw new Error('At least one SmartThings command is required');
      }

      const data = await this.makeAuthenticatedRequest(`/devices/${deviceId}/commands`, {
        method: 'POST',
        data: { commands: payload }
      });

      console.log('SmartThingsService: Command sent successfully');
      return data;
    } catch (error) {
      console.error('SmartThingsService: Error sending device command:', error.message);
      throw error;
    }
  }

  /**
   * Turn device on
   * @param {string} deviceId - Device ID
   * @returns {Promise<Object>} Command response
   */
  async turnDeviceOn(deviceId) {
    const command = [{
      component: 'main',
      capability: 'switch',
      command: 'on'
    }];
    return this.sendDeviceCommand(deviceId, command);
  }

  /**
   * Turn device off
   * @param {string} deviceId - Device ID
   * @returns {Promise<Object>} Command response
   */
  async turnDeviceOff(deviceId) {
    const command = [{
      component: 'main',
      capability: 'switch',
      command: 'off'
    }];
    return this.sendDeviceCommand(deviceId, command);
  }

  /**
   * Set device level (for dimmable devices)
   * @param {string} deviceId - Device ID
   * @param {number} level - Level (0-100)
   * @returns {Promise<Object>} Command response
   */
  async setDeviceLevel(deviceId, level) {
    const numericLevel = Number(level);
    if (!Number.isFinite(numericLevel)) {
      throw new Error('Level must be a number between 0 and 100');
    }

    const clampedLevel = Math.max(0, Math.min(100, Math.round(numericLevel)));

    const command = [{
      component: 'main',
      capability: 'switchLevel',
      command: 'setLevel',
      arguments: [clampedLevel]
    }];
    return this.sendDeviceCommand(deviceId, command);
  }

  /**
   * Get all scenes
   * @returns {Promise<Array>} List of scenes
   */
  async getScenes() {
    try {
      console.log('SmartThingsService: Fetching scenes');

      const data = await this.makeAuthenticatedRequest('/scenes');

      console.log(`SmartThingsService: Successfully fetched ${data.items?.length || 0} scenes`);
      return data.items || [];
    } catch (error) {
      console.error('SmartThingsService: Error fetching scenes:', error.message);
      throw error;
    }
  }

  /**
   * Execute scene
   * @param {string} sceneId - Scene ID
   * @returns {Promise<Object>} Execution response
   */
  async executeScene(sceneId) {
    try {
      console.log(`SmartThingsService: Executing scene ${sceneId}`);

      const data = await this.makeAuthenticatedRequest(`/scenes/${sceneId}/execute`, {
        method: 'POST'
      });

      console.log('SmartThingsService: Scene executed successfully');
      return data;
    } catch (error) {
      console.error('SmartThingsService: Error executing scene:', error.message);
      throw error;
    }
  }

  /**
   * Configure STHM virtual switches
   * @param {Object} sthm - STHM device IDs
   * @returns {Promise<Object>} Updated integration
   */
  async configureSthm(sthm) {
    try {
      console.log('SmartThingsService: Configuring STHM virtual switches');

      const integration = await SmartThingsIntegration.getIntegration();
      if (typeof integration.save !== 'function') {
        throw new Error('SmartThings integration is not fully configured. Complete OAuth setup before configuring STHM virtual switches.');
      }

      const sanitize = (value) => (typeof value === 'string' ? value.trim() : '');
      const hasOwnValue = (key) => Object.prototype.hasOwnProperty.call(sthm || {}, key);
      const pickConfiguredValue = (key) => sanitize(
        hasOwnValue(key)
          ? sthm[key]
          : integration.sthm?.[key] || ''
      );

      const nextArmAwayId = pickConfiguredValue('armAwayDeviceId');
      const nextArmStayId = pickConfiguredValue('armStayDeviceId');
      const nextDisarmId = pickConfiguredValue('disarmDeviceId');
      const nextSilenceId = pickConfiguredValue('silenceDeviceId');

      let nextLocationId = pickConfiguredValue('locationId');
      if (!nextLocationId) {
        const probeDeviceId = nextDisarmId || nextArmStayId || nextArmAwayId || nextSilenceId;
        if (probeDeviceId) {
          try {
            const deviceDetails = await this.getDevice(probeDeviceId);
            nextLocationId = sanitize(
              deviceDetails?.locationId ||
              deviceDetails?.location?.locationId ||
              deviceDetails?.location?.id ||
              ''
            );
          } catch (lookupError) {
            console.debug(`SmartThingsService: Unable to infer STHM location from device ${probeDeviceId}: ${lookupError.message}`);
          }
        }
      }

      integration.sthm = {
        ...(integration.sthm || {}),
        armAwayDeviceId: nextArmAwayId,
        armStayDeviceId: nextArmStayId,
        disarmDeviceId: nextDisarmId,
        silenceDeviceId: nextSilenceId,
        locationId: nextLocationId
      };

      await integration.save();

      if (nextLocationId && typeof integration.updateSecurityArmState === 'function') {
        await integration.updateSecurityArmState({ locationId: nextLocationId });
      }

      console.log('SmartThingsService: STHM configuration updated successfully');
      return integration;
    } catch (error) {
      console.error('SmartThingsService: Error configuring STHM:', error.message);
      throw error;
    }
  }

  /**
   * Arm STHM (Stay mode) using virtual switch
   * @returns {Promise<Object>} Command response
   */
  async armSthmStay() {
    try {
      console.log('SmartThingsService: Arming STHM (Stay mode)');
      return this.setSecurityArmState('ArmedStay');
    } catch (error) {
      console.error('SmartThingsService: Error arming STHM (Stay):', error.message);
      throw error;
    }
  }

  /**
   * Arm STHM (Away mode) using virtual switch
   * @returns {Promise<Object>} Command response
   */
  async armSthmAway() {
    try {
      console.log('SmartThingsService: Arming STHM (Away mode)');
      return this.setSecurityArmState('ArmedAway');
    } catch (error) {
      console.error('SmartThingsService: Error arming STHM (Away):', error.message);
      throw error;
    }
  }

  /**
   * Disarm STHM using virtual switch
   * @returns {Promise<Object>} Command response
   */
  async disarmSthm() {
    try {
      console.log('SmartThingsService: Disarming STHM');
      return this.setSecurityArmState('Disarmed');
    } catch (error) {
      console.error('SmartThingsService: Error disarming STHM:', error.message);
      throw error;
    }
  }

  /**
   * Test connection with current tokens
   * @returns {Promise<Object>} Connection test result
   */
  async testConnection() {
    try {
      console.log('SmartThingsService: Testing connection');

      const devices = await this.getDevices();
      await this.persistConnectionStatus({
        isConnected: true,
        lastError: '',
        reason: 'test-connection'
      });

      console.log('SmartThingsService: Connection test successful');
      return {
        success: true,
        message: 'SmartThings connection successful',
        deviceCount: devices.length
      };
    } catch (error) {
      console.error('SmartThingsService: Connection test failed:', error.message);

      const integration = await SmartThingsIntegration.getIntegration();
      const settings = await Settings.getSettings();

      if (this.shouldPersistDisconnectedState(error, { settings, integration })) {
        await this.persistConnectionStatus({
          isConnected: false,
          lastError: error.message,
          reason: 'test-connection'
        });
      } else {
        console.warn(`SmartThingsService: Test connection failed without invalidating stored authorization: ${error.message}`);
      }

      throw error;
    }
  }

  /**
   * Disconnect and clear all tokens
   * @returns {Promise<void>}
   */
  async disconnect() {
    try {
      console.log('SmartThingsService: Disconnecting SmartThings integration');

      const integration = await SmartThingsIntegration.getIntegration();

      // Check if integration has clearTokens method (actual database document)
      if (integration && typeof integration.clearTokens === 'function') {
        await integration.clearTokens('User disconnected');
        console.log('SmartThingsService: Tokens cleared from database integration');
      } else {
        // If no actual integration exists, just delete any existing documents
        await SmartThingsIntegration.deleteMany({});
        console.log('SmartThingsService: Cleared any existing integration documents');
      }

      console.log('SmartThingsService: Successfully disconnected');
      this.lastRecordedConnectionState = false;
    } catch (error) {
      console.error('SmartThingsService: Error disconnecting:', error.message);
      throw error;
    }
  }
}

module.exports = new SmartThingsService();
