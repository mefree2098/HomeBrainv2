import { isAxiosError } from "axios"
import api from "./api"

export type ReachyMiniConnectionStatus =
  | "pending"
  | "connecting"
  | "online"
  | "offline"
  | "error"
  | string

export type ReachyMiniMotorMode = "disabled" | "enabled" | "gravity_compensation" | string

export const REACHY_COMPANION_SERVICE_ID = "reachy-homebrain-app"

export interface ReachyMiniAudioState {
  microphoneEnabled?: boolean
  microphoneMuted?: boolean
  microphoneVolume?: number
  speakerMuted?: boolean
  speakerVolume?: number
  sampleRate?: number
}

export interface ReachyMiniRuntimeState {
  activeApp?: string | null
  appState?: string | null
  audio?: ReachyMiniAudioState
  volume?: number
  microphoneSensitivity?: number
  cameraActive?: boolean
  currentEmotion?: string | null
  faceTracking?: boolean
  idleMotionEnabled?: boolean
  activeMotion?: string | null
  personPresent?: boolean
  awake?: boolean
  firmwareVersion?: string | null
  daemonVersion?: string | null
  sdkVersion?: string | null
  appVersion?: string | null
  motorMode?: ReachyMiniMotorMode
  motionState?: string | null
  voiceState?: string | null
  privacyFault?: string | null
}

export const defaultPersonality = {
  enabled: false, homeReports: false, reminders: false, workflowDrafts: false, locations: [] as { name: string; angle: number }[], mirror: false, timezone: "", idle: true, expressive: true, continuity: true, eggs: true, greetings: false,
  curiosity: 65, playfulness: 60, talkativeness: 35, humor: 60, sarcasm: 10,
  energy: 55, expressiveness: 65, proactivity: 40,
  idleSeconds: 120, moodMinutes: 10, quietStart: 22, quietEnd: 7, cooldownMinutes: 60
}

export interface ReachyMiniSettings {
  voiceAutoStart?: boolean
  callsEnabled?: boolean
  personality?: typeof defaultPersonality
  wakeWordEnabled?: boolean
  microphoneEnabled?: boolean
  cameraEnabled?: boolean
  identityEnabled?: boolean
  presenceDetectionEnabled?: boolean
  snapshotEnabled?: boolean
  speechDirectionEnabled?: boolean
  faceTrackingDefault?: boolean
  idleMotionEnabled?: boolean
  allowHighRiskVoiceActions?: boolean
  speakerVolume?: number
  microphoneVolume?: number
  [key: string]: unknown
}

export interface ReachyMiniDevice {
  _id?: string
  id?: string
  name: string
  room?: string
  status?: ReachyMiniConnectionStatus
  online?: boolean
  connected?: boolean
  registered?: boolean
  capabilities?: string[] | Record<string, boolean>
  capabilityMetadata?: {
    actions?: string[]
    emotions?: string[]
    moves?: string[]
    motorModes?: string[]
  }
  supportedActions?: string[]
  supportedWakeWords?: string[]
  firmwareVersion?: string | null
  daemonVersion?: string | null
  sdkVersion?: string | null
  appVersion?: string | null
  activeApp?: string | null
  motorMode?: ReachyMiniMotorMode
  audio?: ReachyMiniAudioState
  volume?: number
  microphoneSensitivity?: number
  runtime?: ReachyMiniRuntimeState
  state?: ReachyMiniRuntimeState
  settings?: ReachyMiniSettings
  companion?: {
    installedVersion?: string | null
    latestVersion?: string | null
    state?: string | null
    updateAvailable?: boolean
    error?: string | null
  }
  wakeDetector?: {
    active?: boolean
    state?: string | null
    engine?: string | null
    error?: string | null
    models?: string[]
  }
  unitId?: string | null
  hostname?: string | null
  ipAddress?: string | null
  lastSeenAt?: string | null
  lastSeen?: string | null
  connectedAt?: string | null
  createdAt?: string | null
  lastError?: string | null
  privacyFault?: string | null
  onboarding?: {
    state?: string | null
    registrationExpires?: string | null
    claimTokenExpires?: string | null
  }
}

const FALLBACK_ACTION_CAPABILITIES: Record<string, string[]> = {
  wake: ["head_motion"],
  sleep: ["head_motion"],
  neutral: ["head_motion"],
  look: ["head_motion"],
  set_antennas: ["antennas"],
  set_body_yaw: ["body_rotation"],
  set_motor_mode: ["head_motion"],
  play_emotion: ["head_motion"],
  play_move: ["head_motion"],
  start_face_tracking: ["face_tracking", "camera"],
  set_volume: ["audio_output"],
  set_microphone_volume: ["audio_input"],
  snapshot: ["camera", "snapshot"],
  release_app: []
}

export function getReachyMiniCapabilities(device: ReachyMiniDevice | null | undefined): string[] {
  if (!device?.capabilities) return []
  if (Array.isArray(device.capabilities)) return device.capabilities
  return Object.entries(device.capabilities)
    .filter(([, enabled]) => enabled)
    .map(([capability]) => capability)
}

export function getReachyMiniSupportedActions(
  device: ReachyMiniDevice | null | undefined
): string[] | null {
  if (Array.isArray(device?.supportedActions)) return device.supportedActions
  if (Array.isArray(device?.capabilityMetadata?.actions)) return device.capabilityMetadata.actions
  return null
}

/**
 * Uses the companion's exact action inventory whenever it is available. The
 * capability fallback only supports records created by an older HomeBrain
 * server that predates the exact inventory contract.
 */
export function reachyMiniSupportsAction(
  device: ReachyMiniDevice | null | undefined,
  action: string
): boolean {
  if (!device) return false
  const normalizedAction = action.trim().toLowerCase().replace(/[\s-]+/g, "_")
  const capabilities = new Set(getReachyMiniCapabilities(device))

  // Speech is rendered by HomeBrain and delivered over the audio channel; it
  // is intentionally not a RobotController semantic action.
  if (normalizedAction === "speak") return capabilities.has("audio_output")

  // Stop paths are fail-safe protocol operations and remain available even if
  // a partially initialized companion has not advertised its inventory yet.
  if (normalizedAction === "stop") return true
  if (normalizedAction === "stop_face_tracking") return capabilities.has("face_tracking")

  const exactActions = getReachyMiniSupportedActions(device)
  if (exactActions !== null) return exactActions.includes(normalizedAction)

  const requiredCapabilities = FALLBACK_ACTION_CAPABILITIES[normalizedAction]
  return Array.isArray(requiredCapabilities)
    && requiredCapabilities.every((capability) => capabilities.has(capability))
}

export interface ReachyMiniBootstrap {
  token?: string
  deviceToken?: string
  claimToken?: string
  expiresAt?: string | null
  claimTokenExpires?: string | null
  hubUrl?: string
  websocketUrl?: string
  appId?: string
  installCommand?: string
  bootstrapCommand?: string
  command?: string
  bootstrapUrl?: string
  packageUrl?: string
  config?: Record<string, unknown>
}

export interface ReachyMiniDeviceResponse {
  success: boolean
  device: ReachyMiniDevice
  message?: string
}

export interface ReachyMiniDevicesResponse {
  success: boolean
  devices: ReachyMiniDevice[]
  message?: string
}

export interface ReachyMiniProvisionResponse extends ReachyMiniDeviceResponse {
  bootstrap?: ReachyMiniBootstrap
  onboarding?: ReachyMiniBootstrap
  credentials?: ReachyMiniBootstrap
  token?: string
  deviceToken?: string
  claimToken?: string
  claimTokenExpires?: string
  registrationCode?: string
  registrationExpires?: string
  installCommand?: string
  bootstrapUrl?: string
  packageUrl?: string
}

type ReachyMiniRawResponse = Partial<ReachyMiniProvisionResponse & ReachyMiniDevicesResponse> & {
  robot?: ReachyMiniDevice
  robots?: ReachyMiniDevice[]
}

export interface ReachyMiniCommandResponse {
  success: boolean
  message?: string
  command?: {
    id?: string
    commandId?: string
    command?: string | {
      id?: string
      action?: string
    }
    action?: string
    status?: string
    expiresAt?: string
    terminal?: boolean
    message?: string | null
    code?: string | null
  }
  device?: ReachyMiniDevice
}

export interface ReachyMiniCommandRequest {
  action: string
  parameters?: Record<string, unknown>
}

const deviceId = (device: ReachyMiniDevice) => device.id || device._id || ""

export const getReachyMiniDeviceId = deviceId

function apiError(error: unknown, fallback: string): Error {
  if (error instanceof Error) {
    const responseMessage = (error as Error & {
      response?: { data?: { message?: string; error?: string } }
    }).response?.data
    return new Error(responseMessage?.message || responseMessage?.error || error.message || fallback)
  }

  return new Error(fallback)
}

export interface ReachyConversationSettings {
  enabled: boolean
  address: string
  model: string
  provider: string
  systemPrompt: string
  wakeWordPrompts?: Record<string, string>
  pinSaved: boolean
  omlx: OmlxSettings
}

export interface OmlxSettings {
  webSearchMode: "auto" | "always" | "disabled"
  toolCalling: boolean
  approvedMcp: string[]
  timezone: string
  timeoutMs: number
  generation: {
    thinking?: boolean
    reasoningEffort?: "low" | "medium" | "high"
    stop?: string[]
    [name: string]: boolean | string | string[] | number | undefined
  }
  research: {
    searchResults: number
    maxRounds: number
    maxCalls: number
    concurrent: number
    webTimeoutMs: number
    pageChars: number
    cacheSeconds: number
  }
  models: { embedding: string; reranker: string; transcription: string; speech: string }
  allowAttachmentSearch: boolean
}

export interface OmlxCapabilities {
  version: string | null
  health: string
  capabilities: Record<string, { state: "supported" | "verified" | "unknown" | "unsupported" | "unavailable" }>
  models: Array<{
    id: string
    type: string
    vision: boolean
    video: boolean
    audio: boolean
    chat: boolean
    loaded: boolean
    thinking: boolean | null
    realtimeTranscription: boolean
    contextWindow: number | null
  }>
  mcp: {
    servers: Array<{ name: string; state: string; tools: number }>
    tools: Array<{ name: string; server: string; description: string; readOnly?: boolean }>
  }
  generationOptions: string[]
  chatFields: string[]
  performance: { loadedModels: number; memoryBytes: number | null; memoryLimit: number | null }
}

export interface ReachyResearchSource {
  id: number
  title: string
  url: string
  finalUrl?: string
  snippet?: string
  publishedAt?: string
  retrieved?: boolean
}

export interface ReachyResearchActivity {
  tool: string
  state: "started" | "completed" | "failed"
  count?: number
  url?: string
  message?: string
  name?: string
}

export interface ReachyResearchAnswer {
  modelConfigured?: boolean
  answer: string
  sources?: ReachyResearchSource[]
  activity?: ReachyResearchActivity[]
  recordedAt?: string
  structured?: unknown
  attachments?: Array<{ name?: string; indexedSections?: number; retrievedSections?: number; librarySections?: number }>
  research?: { performed: boolean; searched: boolean; pages: number; limited: boolean; verifiedOfficial?: number }
  metrics?: { durationMs: number; tokens?: number }
}

export type ReachyAttachment = { name: string; data: string } | { url: string }
export type ReachyResearchMessage = { role: "user" | "assistant"; content: string }
export type ReachyLibraryDocument = { id: string; name: string; embeddingModel: string; sections: number; updatedAt: string }

function conversationPath(id: string) {
  return `/api/reachy-mini/${encodeURIComponent(id)}/conversation`
}

export async function getReachyConversationSettings(id: string, signal?: AbortSignal): Promise<ReachyConversationSettings> {
  try {
    const { data } = await api.get(`${conversationPath(id)}/settings`, { signal })
    return (data as { settings: ReachyConversationSettings }).settings
  } catch (error) {
    throw apiError(error, "Unable to load Conversation settings")
  }
}

export async function discoverReachyConversationModels(id: string, input: { address: string; pin?: string }) {
  try {
    const { data } = await api.post(`${conversationPath(id)}/models`, input)
    return data as { address: string; provider: string; models: string[]; capabilities?: OmlxCapabilities }
  } catch (error) {
    throw apiError(error, "Unable to discover local models")
  }
}

export async function saveReachyConversationSettings(
  id: string,
  input: Pick<ReachyConversationSettings, "enabled" | "address" | "model" | "systemPrompt" | "wakeWordPrompts" | "omlx"> & { pin?: string }
): Promise<ReachyConversationSettings> {
  try {
    const { data } = await api.put(`${conversationPath(id)}/settings`, input)
    return (data as { settings: ReachyConversationSettings }).settings
  } catch (error) {
    throw apiError(error, "Unable to save Conversation settings")
  }
}

export async function getOmlxCapabilities(id: string, signal?: AbortSignal, refresh = false): Promise<OmlxCapabilities> {
  const { data } = await api.get(conversationPath(id) + "/capabilities", { signal, params: { refresh } })
  return data.capabilities
}

export async function getLatestReachyAnswer(id: string, signal?: AbortSignal): Promise<ReachyResearchAnswer | null> {
  const { data } = await api.get(conversationPath(id) + "/latest", { signal })
  return data.result
}

export async function runOmlxDiagnostic(id: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const { data } = await api.post(conversationPath(id) + "/diagnostics", input, { signal })
  return data.result
}

export async function getReachyLibrary(id: string, signal?: AbortSignal): Promise<ReachyLibraryDocument[]> {
  const { data } = await api.get(conversationPath(id) + "/library", { signal })
  return data.documents
}

export async function indexReachyFile(id: string, file: ReachyAttachment, signal?: AbortSignal): Promise<ReachyLibraryDocument> {
  const { data } = await api.post(conversationPath(id) + "/library", { file }, { signal })
  return data.document
}

export async function removeReachyFile(id: string, fileId: string) {
  await api.delete(conversationPath(id) + "/library/" + encodeURIComponent(fileId))
}

async function* readReachyEvents(stream: ReadableStream<Uint8Array>, oversizedMessage: string) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let pending = ""
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) return
      pending += decoder.decode(chunk.value, { stream: true })
      if (pending.length > 400_000) throw new Error(oversizedMessage)
      const events = pending.split("\n\n")
      pending = events.pop() || ""
      for (const event of events) {
        const lines = event.split("\n")
        const type = lines.find(line => line.startsWith("event: "))?.slice(7)
        const payload = lines.find(line => line.startsWith("data: "))?.slice(6)
        if (type && payload) yield { type, entry: JSON.parse(payload) }
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

type ReachyDaemonLogEvent = { type: "ready" } | { type: "log"; line: string }

export async function* streamReachyDaemonLogs(id: string, signal: AbortSignal): AsyncGenerator<ReachyDaemonLogEvent> {
  const { data } = await api.get(`/api/reachy-mini/${encodeURIComponent(id)}/logs/stream`, {
    signal, adapter: "fetch", responseType: "stream", transformResponse: [value => value],
    headers: { Accept: "text/event-stream" }
  }).catch(async (error: unknown) => {
    const body = isAxiosError(error) ? error.response?.data : undefined
    if (body instanceof ReadableStream) {
      const detail = await new Response(body).json().catch(() => null)
      throw new Error(detail?.message || detail?.error || "Could not open Reachy's live logs.")
    }
    throw error
  })
  const stream = data as ReadableStream<Uint8Array>
  if (typeof stream?.getReader !== "function") throw new Error("HomeBrain did not open a log stream.")
  for await (const { type, entry } of readReachyEvents(stream, "Reachy sent an oversized log update.")) {
    if (type === "ready") yield { type }
    if (type === "log" && typeof entry.line === "string") yield { type, line: entry.line }
    if (type === "disconnected") throw new Error(entry.message || "Reachy's log stream disconnected.")
  }
}

export async function previewReachyConversation(
  id: string,
  input: {
    question: string
    model?: string
    wakeWord?: string
    history?: ReachyResearchMessage[]
    attachments?: ReachyAttachment[]
    useLibrary?: boolean
    allowAttachmentSearch?: boolean
    schema?: unknown
  },
  signal: AbortSignal,
  onText: (text: string) => void,
  onResearch: (activity: ReachyResearchActivity) => void
): Promise<ReachyResearchAnswer> {
  const { data } = await api.post(conversationPath(id) + "/preview", input, {
    signal, adapter: "fetch", responseType: "stream", transformResponse: [value => value],
    headers: { Accept: "text/event-stream" }
  })
  const stream = data as ReadableStream<Uint8Array>
  if (typeof stream?.getReader !== "function") throw new Error("The local model did not open a response stream.")
  let answer = ""
  for await (const { type, entry } of readReachyEvents(stream, "The local model returned a response that was too large.")) {
    if (type === "reset") {
      answer = ""
      onText(answer)
    } else if (type === "delta") {
      answer += entry.text
      onText(answer)
    } else if (type === "research") {
      onResearch(entry)
    } else if (type === "failed") {
      throw new Error(entry.message || "The local model could not answer.")
    } else if (type === "result") {
      if (!entry.modelConfigured) throw new Error("Save a local model before asking a question.")
      return entry as ReachyResearchAnswer
    }
  }
  throw new Error("The local model disconnected before finishing.")
}

export async function getReachyMiniDevices(): Promise<ReachyMiniDevicesResponse> {
  try {
    const response = await api.get("/api/reachy-mini")
    const data = response.data as ReachyMiniRawResponse
    return {
      ...data,
      success: data.success !== false,
      devices: data.devices || data.robots || []
    }
  } catch (error) {
    throw apiError(error, "Unable to load Reachy Mini devices")
  }
}

export async function getReachyMiniDevice(id: string): Promise<ReachyMiniDeviceResponse> {
  try {
    const response = await api.get(`/api/reachy-mini/${encodeURIComponent(id)}`)
    const data = response.data as ReachyMiniRawResponse
    return {
      ...data,
      success: data.success !== false,
      device: data.device || data.robot as ReachyMiniDevice
    }
  } catch (error) {
    throw apiError(error, "Unable to load the Reachy Mini")
  }
}

export async function discoverReachyMiniLanAddress(id: string): Promise<void> {
  try {
    await api.post(`/api/reachy-mini/${encodeURIComponent(id)}/companion/lan-discovery`)
  } catch (error) {
    throw apiError(error, "Unable to find the paired Reachy Mini on the LAN")
  }
}

export async function createReachyMiniDevice(data: {
  name: string
  room: string
}): Promise<ReachyMiniProvisionResponse> {
  try {
    const response = await api.post("/api/reachy-mini/register", data)
    const payload = response.data as ReachyMiniRawResponse
    return {
      ...payload,
      success: payload.success !== false,
      device: payload.device || payload.robot as ReachyMiniDevice
    }
  } catch (error) {
    throw apiError(error, "Unable to create the Reachy Mini enrollment")
  }
}

export async function reissueReachyMiniCredentials(id: string): Promise<ReachyMiniProvisionResponse> {
  try {
    const response = await api.post(`/api/reachy-mini/${encodeURIComponent(id)}/reissue`, {})
    const data = response.data as ReachyMiniRawResponse
    return {
      ...data,
      success: data.success !== false,
      device: data.device || data.robot as ReachyMiniDevice
    }
  } catch (error) {
    throw apiError(error, "Unable to reissue Reachy Mini credentials")
  }
}

export async function updateReachyMiniSettings(
  id: string,
  settings: ReachyMiniSettings
): Promise<ReachyMiniDeviceResponse> {
  try {
    const response = await api.request({
      method: "PATCH",
      url: `/api/reachy-mini/${encodeURIComponent(id)}/settings`,
      data: settings
    })
    const data = response.data as ReachyMiniRawResponse
    return {
      ...data,
      success: data.success !== false,
      device: data.device || data.robot as ReachyMiniDevice
    }
  } catch (error) {
    throw apiError(error, "Unable to update Reachy Mini settings")
  }
}

export async function commandReachyMini(
  id: string,
  command: ReachyMiniCommandRequest
): Promise<ReachyMiniCommandResponse> {
  try {
    if (command.action === "release_app") {
      const response = await api.post(`/api/reachy-mini/${encodeURIComponent(id)}/release`, {})
      return response.data
    }

    const response = await api.post(`/api/reachy-mini/${encodeURIComponent(id)}/commands`, {
      command: command.action,
      parameters: command.parameters || {}
    })
    return response.data
  } catch (error) {
    throw apiError(error, `Unable to run ${command.action.replace(/_/g, " ")}`)
  }
}

export async function stopReachyMini(id: string): Promise<ReachyMiniCommandResponse> {
  try {
    const response = await api.post(`/api/reachy-mini/${encodeURIComponent(id)}/stop`, {})
    return response.data as ReachyMiniCommandResponse
  } catch (error) {
    throw apiError(error, "Unable to send the Reachy emergency stop")
  }
}

export async function getReachyMiniCommand(
  id: string,
  commandId: string
): Promise<ReachyMiniCommandResponse> {
  try {
    const response = await api.get(
      `/api/reachy-mini/${encodeURIComponent(id)}/commands/${encodeURIComponent(commandId)}`
    )
    return response.data
  } catch (error) {
    throw apiError(error, "Unable to read the Reachy command result")
  }
}

const TERMINAL_COMMAND_STATES = new Set(["completed", "failed", "cancelled", "rejected"])

export async function waitForReachyMiniCommand(
  id: string,
  commandId: string,
  timeoutMs = 35_000
): Promise<NonNullable<ReachyMiniCommandResponse["command"]>> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const response = await getReachyMiniCommand(id, commandId)
    const command = response.command
    if (command && (command.terminal === true || TERMINAL_COMMAND_STATES.has(command.status || ""))) {
      if (command.status !== "completed") {
        throw new Error(command.message || `Reachy command ${command.status || "failed"}`)
      }
      return command
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250))
  }
  throw new Error("Reachy did not report a terminal command result before the timeout")
}

export interface ReachyMiniSnapshot {
  blob: Blob
  capturedAt: string | null
}

export async function getReachyMiniSnapshot(id: string, snapshotId: string): Promise<ReachyMiniSnapshot> {
  try {
    const response = await api.get(
      `/api/reachy-mini/${encodeURIComponent(id)}/snapshots/${encodeURIComponent(snapshotId)}`,
      { responseType: "blob" }
    )
    const contentType = String(response.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase()
    if (contentType !== "image/jpeg" || !(response.data instanceof Blob) || response.data.size === 0) {
      throw new Error("HomeBrain returned an invalid Reachy snapshot")
    }
    const rawCapturedAt = String(response.headers?.["x-reachy-captured-at"] || "").trim()
    const parsedCapturedAt = rawCapturedAt ? new Date(rawCapturedAt) : null
    return {
      blob: response.data,
      capturedAt: parsedCapturedAt && !Number.isNaN(parsedCapturedAt.getTime())
        ? parsedCapturedAt.toISOString()
        : null
    }
  } catch (error) {
    throw apiError(error, "Unable to retrieve the Reachy snapshot")
  }
}

export async function speakThroughReachyMini(
  id: string,
  text: string
): Promise<ReachyMiniCommandResponse> {
  try {
    const response = await api.post(`/api/reachy-mini/${encodeURIComponent(id)}/speak`, { text })
    return response.data
  } catch (error) {
    throw apiError(error, "Unable to send speech to Reachy Mini")
  }
}

export async function deleteReachyMiniDevice(id: string): Promise<{ success: boolean; message?: string }> {
  try {
    const response = await api.delete(`/api/reachy-mini/${encodeURIComponent(id)}`)
    return response.data
  } catch (error) {
    throw apiError(error, "Unable to remove the Reachy Mini")
  }
}

export function getReachyMiniBootstrap(response: ReachyMiniProvisionResponse): ReachyMiniBootstrap {
  const nested = response.bootstrap || response.onboarding || response.credentials || {}
  return {
    ...nested,
    token: nested.token || nested.deviceToken || nested.claimToken || response.token || response.deviceToken || response.claimToken || response.registrationCode,
    installCommand: nested.installCommand || nested.bootstrapCommand || nested.command || response.installCommand,
    bootstrapUrl: nested.bootstrapUrl || response.bootstrapUrl,
    packageUrl: nested.packageUrl || response.packageUrl,
    expiresAt: nested.expiresAt || nested.claimTokenExpires || response.claimTokenExpires || response.registrationExpires
  }
}

export type ReachyDoorAction = "lock" | "unlock"

export interface ReachyIdentityPermissions {
  role: "member" | "admin"
  approverId: string | null
  doorActions: ReachyDoorAction[]
}

export async function saveGreetingPersonality(id: string, personId: string, personality: string) {
  await api.request({
    method: "PATCH",
    url: `${householdPath(id)}/people/${encodeURIComponent(personId)}/personality`,
    data: { personality }
  })
}

export interface ReachyIdentity extends ReachyIdentityPermissions {
  personality?: string
  id: string
  name: string
  memoryEnabled: boolean
}

export interface ReachyHousehold {
  workflowDraft?: { text: string; expiresAt: number }
  enabled: boolean
  ready: boolean
  people: ReachyIdentity[]
  approvers: { id: string; label: string }[]
  approval: { id: string; person: string; action: ReachyDoorAction; door: string; expiresAt: number } | null
}

function householdPath(id: string) {
  return `/api/reachy-mini/${encodeURIComponent(id)}/household`
}

export async function getReachyHousehold(id: string, signal?: AbortSignal): Promise<ReachyHousehold> {
  const { data } = await api.get(householdPath(id), { signal })
  return data as ReachyHousehold
}

export async function inviteReachyPerson(id: string, input: { name: string; role: "member" | "admin"; memoryEnabled: boolean }) {
  try {
    const { data } = await api.post(`${householdPath(id)}/invitations`, input)
    return data as { code: string; expiresAt: number }
  } catch (error) {
    throw new Error(isAxiosError(error) ? error.response?.data?.message || error.message : "Enrollment invitation failed.")
  }
}

export async function updateReachyIdentityPermissions(id: string, personId: string, permissions: ReachyIdentityPermissions) {
  try {
    await api.request({
      method: "PATCH",
      url: `${householdPath(id)}/people/${encodeURIComponent(personId)}/permissions`,
      data: permissions
    })
  } catch (error) {
    throw apiError(error, "Unable to update this Reachy identity")
  }
}

export async function removeReachyPerson(id: string, personId: string) {
  await api.delete(`${householdPath(id)}/people/${encodeURIComponent(personId)}`)
}

export async function resolveReachyDoorRequest(id: string, requestId: string, approved: boolean) {
  try {
    const { data } = await api.post(`${householdPath(id)}/approval/${encodeURIComponent(requestId)}`, { approved })
    return data as { message: string }
  } catch (error) {
    throw new Error(isAxiosError(error) ? error.response?.data?.message || error.message : "Door approval failed.")
  }
}
