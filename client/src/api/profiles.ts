import { requestErrorMessage } from './requestError';
import api from './api';

// Request cache to prevent duplicate API calls during React StrictMode double-invocation
const requestCache = new Map<string, { data: any; timestamp: number; promise?: Promise<any> }>();
const CACHE_DURATION = 5000; // 5 seconds cache for development
const IN_FLIGHT_REQUESTS = new Map<string, Promise<any>>();

type UserProfilesResponse = { success: boolean; profiles: UserProfile[] };

export type UserProfile = {
  _id: string;
  name: string;
  active: boolean;
  voiceId: string;
  systemPrompt: string;
  wakeWords: string[];
  favorites?: { devices?: Array<string | { _id: string }>; scenes?: Array<string | { _id: string }> };
  alexaMappings?: AlexaProfileMapping[];
  alexaPreferences?: {
    allowPersonalization?: boolean;
    includeAudioFallbackText?: boolean;
    preferredLocale?: string;
    responseMode?: string;
  };
};

export type AlexaProfileMapping = {
  personId?: string;
  speakerLabel?: string;
  householdId?: string;
  locale?: string;
  alexaUserId?: string;
  alexaAccountId?: string;
  defaultForHousehold?: boolean;
  fallback?: boolean;
  enabled?: boolean;
};

// Debug function to monitor cache usage
const logCacheStats = (operation: string) => {
  console.log('%s', `Profiles API Cache Stats (${operation}):`, {
    cached: requestCache.size,
    inFlight: IN_FLIGHT_REQUESTS.size,
    keys: Array.from(requestCache.keys()),
    flightKeys: Array.from(IN_FLIGHT_REQUESTS.keys())
  });
};

// Description: Get all user profiles
// Endpoint: GET /api/profiles
// Request: {}
// Response: { success: boolean, profiles: Array<{ _id: string, name: string, wakeWords: Array<string>, voiceId: string, systemPrompt: string, active: boolean }> }
export const getUserProfiles = async (): Promise<UserProfilesResponse> => {
  const cacheKey = 'user-profiles';
  const now = Date.now();
  
  // Check if we have a recent cached response
  const cached = requestCache.get(cacheKey);
  if (cached && cached.data && (now - cached.timestamp) < CACHE_DURATION) {
    console.log('Using cached user profiles (5s cache)');
    logCacheStats('cache-hit');
    return cached.data;
  }
  
  // Check for global in-flight request
  if (IN_FLIGHT_REQUESTS.has(cacheKey)) {
    console.log('Waiting for in-flight user profiles request');
    logCacheStats('in-flight-wait');
    return await IN_FLIGHT_REQUESTS.get(cacheKey);
  }
  
  console.log('Fetching user profiles from API');
  logCacheStats('fresh-request');
  
  // Create and track the promise globally
  const requestPromise = (async () => {
    try {
      const response = await api.get<UserProfilesResponse>('/api/profiles');
      const data = response.data;
      
      // Update cache with successful response
      requestCache.set(cacheKey, {
        data,
        timestamp: now
      });
      
      return data;
    } catch (error) {
      // Remove failed request from cache
      requestCache.delete(cacheKey);
      console.error('Error fetching user profiles:', error);
      throw new Error(requestErrorMessage(error, ['message']));
    } finally {
      // Always clean up in-flight tracking
      IN_FLIGHT_REQUESTS.delete(cacheKey);
    }
  })();
  
  // Track this request globally
  IN_FLIGHT_REQUESTS.set(cacheKey, requestPromise);
  
  return await requestPromise;
}

// Description: Create new user profile
// Endpoint: POST /api/profiles
// Request: { name: string, wakeWords: Array<string>, voiceId: string, systemPrompt: string, [other optional fields] }
// Response: { success: boolean, message: string, profile: object }
export const createUserProfile = async (data: { 
  name: string; 
  wakeWords: Array<string>; 
  voiceId: string; 
  systemPrompt: string; 
  voiceName?: string;
  personality?: string;
  responseStyle?: string;
  preferredLanguage?: string;
  timezone?: string;
  speechRate?: number;
  speechPitch?: number;
  permissions?: Array<string>;
  alexaMappings?: Array<AlexaProfileMapping>;
  avatar?: string;
  birthDate?: Date;
  alexaPreferences?: {
    responseMode?: 'auto' | 'text' | 'ssml' | 'audio';
    preferredLocale?: string;
    allowPersonalization?: boolean;
    includeAudioFallbackText?: boolean;
  };
  contextMemory?: boolean;
  learningMode?: boolean;
  privacyMode?: boolean;
}) => {
  console.log('Creating user profile:', data);
  try {
    const response = await api.post('/api/profiles', data);
    
    // Invalidate user profiles cache after successful creation
    requestCache.delete('user-profiles');
    
    return response.data;
  } catch (error) {
    console.error('Error creating user profile:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Update user profile
// Endpoint: PUT /api/profiles/:id
// Request: { [any profile fields to update] }
// Response: { success: boolean, message: string, profile: object }
export const updateUserProfile = async (profileId: string, data: any) => {
  console.log('Updating user profile:', profileId, data);
  try {
    const response = await api.put(`/api/profiles/${profileId}`, data);
    
    // Invalidate user profiles cache after successful update
    requestCache.delete('user-profiles');
    
    return response.data;
  } catch (error) {
    console.error('Error updating user profile:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Legacy function for backward compatibility
export const saveUserProfile = createUserProfile;

// Description: Get available ElevenLabs voices
// Endpoint: GET /api/profiles/voices
// Request: {}
// Response: { success: boolean, voices: Array<{ id: string, name: string, preview_url: string }> }
export const getAvailableVoices = async () => {
  const cacheKey = 'available-voices';
  const now = Date.now();
  
  // Check if we have a recent cached response
  const cached = requestCache.get(cacheKey);
  if (cached && cached.data && (now - cached.timestamp) < CACHE_DURATION) {
    console.log('Using cached available voices (5s cache)');
    logCacheStats('voices-cache-hit');
    return cached.data;
  }
  
  // Check for global in-flight request
  if (IN_FLIGHT_REQUESTS.has(cacheKey)) {
    console.log('Waiting for in-flight available voices request');
    logCacheStats('voices-in-flight-wait');
    return await IN_FLIGHT_REQUESTS.get(cacheKey);
  }
  
  console.log('Fetching available voices from API');
  logCacheStats('voices-fresh-request');
  
  // Create and track the promise globally
  const requestPromise = (async () => {
    try {
      const response = await api.get('/api/profiles/voices');
      const data = response.data;
      
      // Update cache with successful response
      requestCache.set(cacheKey, {
        data,
        timestamp: now
      });
      
      return data;
    } catch (error) {
      // Remove failed request from cache
      requestCache.delete(cacheKey);
      console.error('Error fetching available voices:', error);
      throw new Error(requestErrorMessage(error, ['message']));
    } finally {
      // Always clean up in-flight tracking
      IN_FLIGHT_REQUESTS.delete(cacheKey);
    }
  })();
  
  // Track this request globally
  IN_FLIGHT_REQUESTS.set(cacheKey, requestPromise);
  
  return await requestPromise;
}

// Description: Get user profile by ID
// Endpoint: GET /api/profiles/:id
// Request: {}
// Response: { success: boolean, profile: object }
export const getUserProfileById = async (profileId: string) => {
  console.log('Fetching user profile by ID:', profileId);
  try {
    const response = await api.get(`/api/profiles/${profileId}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching user profile by ID:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Delete user profile
// Endpoint: DELETE /api/profiles/:id
// Request: {}
// Response: { success: boolean, message: string }
export const deleteUserProfile = async (profileId: string) => {
  console.log('Deleting user profile:', profileId);
  try {
    const response = await api.delete(`/api/profiles/${profileId}`);
    
    // Invalidate user profiles cache after successful deletion
    requestCache.delete('user-profiles');
    
    return response.data;
  } catch (error) {
    console.error('Error deleting user profile:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Toggle profile active status
// Endpoint: PATCH /api/profiles/:id/toggle
// Request: {}
// Response: { success: boolean, message: string, profile: object }
export const toggleProfileStatus = async (profileId: string) => {
  console.log('Toggling profile status:', profileId);
  try {
    const response = await api.patch(`/api/profiles/${profileId}/toggle`);
    
    // Invalidate user profiles cache after successful toggle
    requestCache.delete('user-profiles');
    
    return response.data;
  } catch (error) {
    console.error('Error toggling profile status:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Update profile usage tracking
// Endpoint: PATCH /api/profiles/:id/usage
// Request: {}
// Response: { success: boolean, message: string, profile: object }
export const updateProfileUsage = async (profileId: string) => {
  console.log('Updating profile usage:', profileId);
  try {
    const response = await api.patch(`/api/profiles/${profileId}/usage`);
    return response.data;
  } catch (error) {
    console.error('Error updating profile usage:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Add device to profile favorites
// Endpoint: POST /api/profiles/:id/favorites/devices
// Request: { deviceId: string }
// Response: { success: boolean, message: string, profile: object }
export const addFavoriteDevice = async (profileId: string, deviceId: string) => {
  console.log('Adding favorite device:', profileId, deviceId);
  try {
    const response = await api.post(`/api/profiles/${profileId}/favorites/devices`, { deviceId });
    requestCache.delete('user-profiles');
    return response.data;
  } catch (error) {
    console.error('Error adding favorite device:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Remove device from profile favorites
// Endpoint: DELETE /api/profiles/:id/favorites/devices/:deviceId
// Request: {}
// Response: { success: boolean, message: string, profile: object }
export const removeFavoriteDevice = async (profileId: string, deviceId: string) => {
  console.log('Removing favorite device:', profileId, deviceId);
  try {
    const response = await api.delete(`/api/profiles/${profileId}/favorites/devices/${deviceId}`);
    requestCache.delete('user-profiles');
    return response.data;
  } catch (error) {
    console.error('Error removing favorite device:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Add scene to profile favorites
// Endpoint: POST /api/profiles/:id/favorites/scenes
// Request: { sceneId: string }
// Response: { success: boolean, message: string, profile: object }
export const addFavoriteScene = async (profileId: string, sceneId: string) => {
  console.log('Adding favorite scene:', profileId, sceneId);
  try {
    const response = await api.post(`/api/profiles/${profileId}/favorites/scenes`, { sceneId });
    requestCache.delete('user-profiles');
    return response.data;
  } catch (error) {
    console.error('Error adding favorite scene:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Remove scene from profile favorites
// Endpoint: DELETE /api/profiles/:id/favorites/scenes/:sceneId
// Request: {}
// Response: { success: boolean, message: string, profile: object }
export const removeFavoriteScene = async (profileId: string, sceneId: string) => {
  console.log('Removing favorite scene:', profileId, sceneId);
  try {
    const response = await api.delete(`/api/profiles/${profileId}/favorites/scenes/${sceneId}`);
    requestCache.delete('user-profiles');
    return response.data;
  } catch (error) {
    console.error('Error removing favorite scene:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Get saved dashboard views by profile ID
// Endpoint: GET /api/profiles/:id/dashboard-views
// Request: {}
// Response: { success: boolean, views: Array<object> }
export const getDashboardViews = async (profileId: string) => {
  console.log('Fetching dashboard views:', profileId);
  try {
    const response = await api.get(`/api/profiles/${profileId}/dashboard-views`);
    return response.data;
  } catch (error) {
    console.error('Error fetching dashboard views:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Replace saved dashboard views by profile ID
// Endpoint: PUT /api/profiles/:id/dashboard-views
// Request: { views: Array<object> }
// Response: { success: boolean, message: string, views: Array<object> }
export const updateDashboardViews = async (profileId: string, views: Array<any>) => {
  console.log('Updating dashboard views:', profileId, views.length);
  try {
    const response = await api.put(`/api/profiles/${profileId}/dashboard-views`, { views });
    requestCache.delete('user-profiles');
    return response.data;
  } catch (error) {
    console.error('Error updating dashboard views:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Get synced security sensor visibility by profile ID
// Endpoint: GET /api/profiles/:id/security-visible-sensors
// Request: {}
// Response: { success: boolean, sensorIds: Array<string> | null }
export const getSecurityVisibleSensors = async (profileId: string) => {
  console.log('Fetching synced security sensor visibility:', profileId);
  try {
    const response = await api.get(`/api/profiles/${profileId}/security-visible-sensors`);
    return response.data;
  } catch (error) {
    console.error('Error fetching synced security sensor visibility:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Replace synced security sensor visibility by profile ID
// Endpoint: PUT /api/profiles/:id/security-visible-sensors
// Request: { sensorIds: Array<string> | null }
// Response: { success: boolean, message: string, sensorIds: Array<string> | null }
export const updateSecurityVisibleSensors = async (profileId: string, sensorIds: Array<string> | null) => {
  console.log('Updating synced security sensor visibility:', profileId, sensorIds?.length ?? 'all');
  try {
    const response = await api.put(`/api/profiles/${profileId}/security-visible-sensors`, { sensorIds });
    requestCache.delete('user-profiles');
    return response.data;
  } catch (error) {
    console.error('Error updating synced security sensor visibility:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

type SecurityVisibleLocks = { success: boolean; lockIds: string[] | null };

export const getSecurityVisibleLocks = async (profileId: string): Promise<SecurityVisibleLocks> => {
  const response = await api.get(`/api/profiles/${profileId}/security-visible-locks`);
  return response.data;
};

export const updateSecurityVisibleLocks = async (profileId: string, lockIds: string[] | null): Promise<SecurityVisibleLocks> => {
  const response = await api.put(`/api/profiles/${profileId}/security-visible-locks`, { lockIds });
  requestCache.delete('user-profiles');
  return response.data;
};

// Description: Get voice details by ID
// Endpoint: GET /api/profiles/voices/:voiceId
// Request: {}
// Response: { success: boolean, voice: object }
export const getVoiceById = async (voiceId: string) => {
  console.log('Fetching voice details by ID:', voiceId);
  try {
    const response = await api.get(`/api/profiles/voices/${voiceId}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching voice details:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}

// Description: Get profiles by wake word
// Endpoint: GET /api/profiles/wake-word/:wakeWord
// Request: {}
// Response: { success: boolean, profiles: Array<object> }
export const getProfilesByWakeWord = async (wakeWord: string) => {
  console.log('Fetching profiles by wake word:', wakeWord);
  try {
    const response = await api.get(`/api/profiles/wake-word/${wakeWord}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching profiles by wake word:', error);
    throw new Error(requestErrorMessage(error, ['message']));
  }
}
