import { requestFailure } from "@/api/requestError"
import { IndoorClimateSourceCard } from "@/components/settings/IndoorClimateSourceCard"
import { useState, useEffect, ChangeEvent, forwardRef, type ComponentProps } from "react"
import { applyDynamicDnsStatus } from "@/lib/dynamicDnsStatus"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getDevices, updateDevice } from "@/api/devices"
import { DevicePicker } from "@/components/devices/DevicePicker"
import { Input as BaseInput } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { WakeWordManager } from "@/components/voice/WakeWordManager"
import {
  Volume2,
  Mic,
  Key,
  Shield,
  Smartphone,
  Home,
  Save,
  TestTube,
  Brain,
  Command,
  Cpu,
  Server,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  List,
  CheckCircle,
  XCircle,
  AlertCircle,
  Trash2,
  RefreshCw,
  Database,
  FileDown,
  FileUp,
  Activity,
  Copy,
  HardDrive,
  Wrench,
  Tv,
  Power,
  CalendarClock,
  Globe2,
  Plus
} from "lucide-react"
import { useToast } from "@/hooks/useToast"
import { useForm } from "react-hook-form"
import {
  getSettings,
  updateSettings,
  pushDynamicDnsUpdatesNow,
  testElevenLabsApiKey,
  testOpenAIApiKey,
  testAnthropicApiKey,
  testLocalLLM,
  testLanWhisper,
  getCodexModels,
  getCodexAuthHealth,
  completeCodexLogin,
  getLLMPriorityList,
  updateLLMPriorityList
} from "@/api/settings"
import { generateTtsPreview, getTtsVoices, testTtsProvider, type TtsVoice } from "@/api/tts"
import { playAudioBlob } from "@/api/elevenLabs"
import {
  flushAlexaBrokerEvents,
  deleteAlexaVoiceUser,
  generateAlexaLinkCode,
  getAlexaSummary,
  pairAlexaBroker,
  revokeAlexaHousehold,
  syncAlexaHouseholdDiscovery,
  syncAlexaDiscovery,
  updateAlexaVoiceUser
} from "@/api/alexa"
import { getUserProfiles } from "@/api/profiles"
import {
  getSmartThingsStatus,
  configureSmartThingsOAuth,
  getSmartThingsAuthUrl,
  testSmartThingsConnection,
  disconnectSmartThings,
  configureSmartThingsSthm,
  getSmartThingsDevices,
  getSmartThingsSthmDiagnostics
} from "@/api/smartThings"
import {
  getSecurityStatus,
  getSecuritySettings,
  updateSecuritySettings
} from "@/api/security"
import {
  getEcobeeStatus,
  configureEcobeeOAuth,
  loginEcobeeWithPassword,
  submitEcobeeMfa,
  getEcobeeAuthUrl,
  testEcobeeConnection,
  disconnectEcobee,
  getEcobeeDevices
} from "@/api/ecobee"
import {
  clearAllFakeData,
  injectFakeData,
  forceSmartThingsSync,
  startInsteonSyncRun,
  getInsteonSyncRun,
  cancelInsteonSyncRun,
  forceHarmonySync,
  clearSmartThingsDevices,
  clearInsteonDevices,
  clearHarmonyDevices,
  resetSettingsToDefaults,
  clearSmartThingsIntegration,
  clearVoiceCommandHistory,
  performHealthCheck,
  exportConfiguration,
  downloadDisasterRecoveryBackup,
  startSmbDisasterRecoveryBackup,
  startLocalDisasterRecoveryBackup,
  testSmbDisasterRecoveryBackup,
  getSmbBackupScheduleStatus,
  getLatestDisasterRecoveryBackupJob,
  uploadDisasterRecoveryBackup,
  getLatestDisasterRecoveryRestoreJob,
  getDeviceRestartStatus,
  triggerDeviceReboot,
  type DisasterRecoveryBackupJob,
  type DisasterRecoveryRestoreJob,
  type DeviceRestartStatusResponse,
  type SmbBackupScheduleStatusResponse,
  type InsteonMaintenanceSyncResponse,
  type InsteonMaintenanceSyncRunSnapshot
} from "@/api/maintenance"
import {
  getHarmonyStatus,
  discoverHarmonyHubs,
  getHarmonyHubs,
  syncHarmonyDevices,
  syncHarmonyState,
  startHarmonyActivity,
  turnOffHarmonyHub
} from "@/api/harmony"
import {
  getInsteonStatus,
  getInsteonSerialPorts,
  testInsteonConnection,
  cancelActiveInsteonPlmCommand,
  clearInsteonPlmQueue,
  pauseInsteonRuntimeMonitoring,
  resumeInsteonRuntimeMonitoring,
  softResetInsteonPlm,
  startInsteonLinkedStatusRun,
  getInsteonLinkedStatusRun,
  cancelInsteonLinkedStatusRun,
  startInsteonRelinkRun,
  getInsteonRelinkRun,
  cancelInsteonRelinkRun,
  testInsteonISYConnection,
  extractInsteonISYData,
  syncInsteonFromISY,
  startInsteonIsySyncRun,
  getInsteonIsySyncRun,
  cancelInsteonIsySyncRun,
  type InsteonLinkedDeviceStatusResponse,
  type InsteonIsySyncRunLogEntry,
  type InsteonStatusResponse
} from "@/api/insteon"
import { useNavigate, useSearchParams } from "react-router"
import { SettingsResourceUtilizationTab } from "@/components/system/SystemResourceUtilization"
import { SenseIntegrationCard } from "@/components/sense/SenseIntegrationCard"
import { ApplianceIntegrationCard } from "@/components/appliances/ApplianceIntegrationCard"
import { DecoIntegrationCard } from "@/components/settings/DecoIntegrationCard"
import { TempestIntegrationCard } from "@/components/weather/TempestIntegrationCard"
import { GoveeIndoorAirIntegrationCard } from "@/components/weather/GoveeIndoorAirIntegrationCard"
import { RainMachineIntegrationCard } from "@/components/rainmachine/RainMachineIntegrationCard"
import { HardwareOrbsTab } from "@/components/settings/HardwareOrbsTab"
import { SensorFleetTab } from "@/components/settings/SensorFleetTab"
import { DeviceCommandCoordinatorTab } from "@/components/settings/DeviceCommandCoordinatorTab"
import { RemoteHomeBrainNotificationsCard } from "@/components/settings/RemoteHomeBrainNotificationsCard"
import { DirectRadioAdminCard } from "@/components/settings/DirectRadioAdminCard"
import { DeviceCatalogUpdateCard } from "@/components/settings/DeviceCatalogUpdateCard"
import { MatterThreadIntegrationCard } from "@/components/settings/MatterThreadIntegrationCard"
import { IntegrationModulesPanel } from "@/components/settings/IntegrationModulesPanel"
import { CodexSkillIntegration } from "./CodexSkillIntegration"
import { OpenClawIntegration } from "./OpenClawIntegration"

type InsteonSerialPortCandidate = {
  path?: string;
  stablePath?: string | null;
  aliases?: string[];
  manufacturer?: string | null;
  friendlyName?: string | null;
  vendorId?: string | null;
  productId?: string | null;
  likelyInsteon?: boolean;
}

type InsteonPlmConnectionTestResult = {
  success?: boolean;
  message?: string;
  connected?: boolean;
  transport?: string;
  runtimeTransport?: string;
  runtimeEndpoint?: string;
  port?: string;
  requestedPort?: string;
  resolvedPort?: string;
  autoResolvedPort?: boolean;
  recommendedStablePort?: string;
  bridge?: {
    host?: string;
    port?: number;
    serialPath?: string;
  };
  plmInfo?: {
    deviceId?: string;
    firmwareVersion?: string | number;
    deviceCategory?: string | number;
    subcategory?: string | number;
  };
}

const SETTINGS_MAIN_TABS = new Set([
  "general",
  "voice",
  "integrations",
  "hardware-orbs",
  "sensor-fleet",
  "command-coordinator",
  "security",
  "resources",
  "maintenance"
])

const SETTINGS_INTEGRATION_TABS = new Set([
  "alexa",
  "modules",
  "codex-skill",
  "openclaw",
  "sense",
  "midea",
  "deco",
  "econet",
  "tempest",
  "govee",
  "rainmachine",
  "devices",
  "ecobee",
  "keys",
  "ai",
  "priority"
])

const DEVICE_RESTART_FREQUENCIES = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every 2 weeks" }
]

const DEVICE_RESTART_DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" }
]

const SECURITY_EXIT_DELAY_OPTIONS = [0, 15, 30, 45, 60, 90, 120]

type SecurityPinFormEntry = {
  id?: string
  name: string
  pin: string
  enabled: boolean
  existing?: boolean
}

type SecuritySirenCandidate = {
  deviceId: string
  localDeviceId?: string | null
  smartThingsDeviceId?: string | null
  source?: string | null
  sourceLabel?: string | null
  platform?: "homebrain" | "smartthings" | string | null
  name: string
  room?: string | null
  isSelected?: boolean
  isEnabled?: boolean
  isAvailable?: boolean
  isOnline?: boolean
  isActive?: boolean
  stateLabel?: string
}

type SecurityMonitoringSensor = {
  deviceId: string
  localDeviceId?: string | null
  smartThingsDeviceId?: string | null
  zoneDeviceId?: string | null
  name: string
  room?: string | null
  source?: string | null
  sourceLabel?: string | null
  sensorType?: string | null
  sensorTypeLabel?: string | null
  stateLabel?: string | null
  isAvailable?: boolean
  isOnline?: boolean
  isBypassed?: boolean
  armedStayEnabled: boolean
  armedAwayEnabled: boolean
  bypassable?: boolean
}

const normalizeSecurityPinEntries = (pins: any): SecurityPinFormEntry[] => {
  if (!Array.isArray(pins)) {
    return []
  }

  return pins.map((pin) => ({
    id: typeof pin?.id === "string" ? pin.id : typeof pin?._id === "string" ? pin._id : undefined,
    name: typeof pin?.name === "string" ? pin.name : "",
    pin: "",
    enabled: pin?.enabled !== false,
    existing: Boolean(pin?.id || pin?._id)
  }))
}

const normalizeSecurityPinsForSave = (pins: any): Array<{ id?: string; name: string; pin?: string; enabled: boolean }> => {
  if (!Array.isArray(pins)) {
    return []
  }

  const names = new Set<string>()
  return pins
    .filter((pin) => pin && typeof pin === "object")
    .map((pin) => ({
      id: typeof pin.id === "string" && pin.id.trim() ? pin.id.trim() : undefined,
      name: typeof pin.name === "string" ? pin.name.trim().replace(/\s+/g, " ") : "",
      pin: typeof pin.pin === "string" ? pin.pin.trim() : "",
      enabled: pin.enabled !== false,
      existing: Boolean(pin.existing || pin.id)
    }))
    .filter((pin) => pin.name || pin.pin || pin.id)
    .map((pin) => {
      if (!pin.name) {
        throw new Error("Each security PIN needs a name.")
      }

      const nameKey = pin.name.toLowerCase()
      if (names.has(nameKey)) {
        throw new Error("Security PIN names must be unique.")
      }
      names.add(nameKey)

      if (pin.pin && !/^\d{4,8}$/.test(pin.pin)) {
        throw new Error("Security PINs must be 4-8 digits.")
      }

      if (!pin.existing && !pin.pin) {
        throw new Error(`Enter a PIN for ${pin.name}.`)
      }

      return {
        ...(pin.id ? { id: pin.id } : {}),
        name: pin.name,
        ...(pin.pin ? { pin: pin.pin } : {}),
        enabled: pin.enabled
      }
    })
}

const normalizeSecuritySirenOutputEntries = (outputs: any): string[] => {
  if (!Array.isArray(outputs)) {
    return []
  }

  return Array.from(new Set(
    outputs
      .map((output) => (
        typeof output === "string"
          ? output
          : output?.localDeviceId || output?.deviceId || output?.smartThingsDeviceId
      ))
      .map((deviceId) => typeof deviceId === "string" ? deviceId.trim() : "")
      .filter(Boolean)
  ))
}

const getSecuritySirenSelectionKey = (candidate: SecuritySirenCandidate): string => (
  candidate.localDeviceId || candidate.deviceId || candidate.smartThingsDeviceId || ""
)

const getSecurityMonitoringSensorKey = (sensor: SecurityMonitoringSensor): string => (
  sensor.zoneDeviceId || sensor.localDeviceId || sensor.deviceId || sensor.smartThingsDeviceId || ""
)

const normalizeSecurityMonitoringSensors = (sensors: any): SecurityMonitoringSensor[] => {
  if (!Array.isArray(sensors)) {
    return []
  }

  return sensors
    .map((sensor) => {
      const deviceId = sensor?.deviceId || sensor?.localDeviceId || sensor?.zoneDeviceId || sensor?.smartThingsDeviceId
      const monitoredModes = Array.isArray(sensor?.monitoredModes) ? sensor.monitoredModes : []
      return {
        deviceId: typeof deviceId === "string" ? deviceId : "",
        localDeviceId: sensor?.localDeviceId || null,
        smartThingsDeviceId: sensor?.smartThingsDeviceId || null,
        zoneDeviceId: sensor?.zoneDeviceId || null,
        name: sensor?.name || "Unnamed security sensor",
        room: sensor?.room || null,
        source: sensor?.source || null,
        sourceLabel: sensor?.sourceLabel || null,
        sensorType: sensor?.sensorType || null,
        sensorTypeLabel: sensor?.sensorTypeLabel || null,
        stateLabel: sensor?.stateLabel || null,
        isAvailable: sensor?.isAvailable !== false,
        isOnline: sensor?.isOnline !== false,
        isBypassed: sensor?.isBypassed === true,
        bypassable: sensor?.bypassable !== false,
        armedStayEnabled: sensor?.armedStayEnabled === true || monitoredModes.includes("armedStay"),
        armedAwayEnabled: sensor?.armedAwayEnabled === true || monitoredModes.includes("armedAway")
      }
    })
    .filter((sensor) => Boolean(getSecurityMonitoringSensorKey(sensor)))
}

const normalizeSecurityMonitoringZonesForSave = (sensors: SecurityMonitoringSensor[]) => (
  sensors.map((sensor) => {
    const armedStayEnabled = sensor.armedStayEnabled === true
    const armedAwayEnabled = sensor.armedAwayEnabled === true
    return {
      name: sensor.name || "Security zone",
      deviceId: getSecurityMonitoringSensorKey(sensor),
      deviceType: sensor.sensorType || "security",
      enabled: armedStayEnabled || armedAwayEnabled,
      armedStayEnabled,
      armedAwayEnabled,
      bypassable: sensor.bypassable !== false,
      bypassed: sensor.isBypassed === true
    }
  }).filter((zone) => Boolean(zone.deviceId))
)

const formatInsteonConnectionTarget = (target: {
  label?: string;
  serialPath?: string;
  host?: string;
  port?: number;
  transport?: string;
} | null | undefined): string => {
  if (!target || typeof target !== "object") {
    return "Unavailable"
  }

  if (typeof target.label === "string" && target.label.trim()) {
    return target.label.trim()
  }

  if (target.transport === "serial" && typeof target.serialPath === "string" && target.serialPath.trim()) {
    return target.serialPath.trim()
  }

  if (target.transport === "tcp" && typeof target.host === "string" && target.host.trim()) {
    return `${target.host.trim()}:${target.port || 9761}`
  }

  return "Unavailable"
}

const formatInsteonInventoryCount = (value: number | null | undefined): string => {
  return Number.isFinite(Number(value)) ? String(Math.max(0, Number(value))) : "Unknown"
}

const buildInsteonSyncDescription = (
  response: InsteonMaintenanceSyncResponse,
  runtimeStatus: InsteonStatusResponse | null
): string => {
  const parts: string[] = []

  if (typeof response.message === "string" && response.message.trim()) {
    parts.push(response.message.trim())
  }

  if (runtimeStatus?.connected) {
    const formattedResolvedTarget = formatInsteonConnectionTarget(runtimeStatus.resolvedTarget)
    const activeEndpoint = runtimeStatus.port || runtimeStatus.configuredTarget || (formattedResolvedTarget !== "Unavailable" ? formattedResolvedTarget : "")
    parts.push(`PLM transport connected${activeEndpoint ? ` at ${activeEndpoint}` : ""}.`)
  } else if (runtimeStatus) {
    parts.push("PLM transport is not currently connected.")
  }

  if (typeof response.linkedDeviceCount === "number") {
    parts.push(`${response.linkedDeviceCount} PLM-linked device${response.linkedDeviceCount === 1 ? "" : "s"} reported.`)
  }

  if (runtimeStatus?.inventory) {
    parts.push(
      `Persisted devices: ${formatInsteonInventoryCount(runtimeStatus.inventory.persistedDeviceCount)}. Runtime cache: ${formatInsteonInventoryCount(runtimeStatus.inventory.cachedDeviceCount)}.`
    )
  }

  const diagnostic = [...(response.diagnostics || []), ...(runtimeStatus?.diagnostics || [])]
    .find((entry) => typeof entry === "string" && entry.trim())
  if (diagnostic) {
    parts.push(diagnostic.trim())
  }

  return parts.filter(Boolean).join(" ")
}

type CodexModelOption = {
  id?: string
  model?: string
  displayName?: string
  description?: string
  isDefault?: boolean
  supportedReasoningEfforts?: CodexThinkingLevelOption[]
  defaultReasoningEffort?: string
}

type CodexThinkingLevelOption = {
  reasoningEffort: string
  description?: string
}

const DEFAULT_CODEX_MODEL = "gpt-5.4"
const DEFAULT_CODEX_EFFORT = "medium"
const DEFAULT_CODEX_HOME_DISPLAY = "~/.codex/homebrain"
const FALLBACK_CODEX_THINKING_LEVELS: CodexThinkingLevelOption[] = [
  { reasoningEffort: "none", description: "No additional reasoning when supported" },
  { reasoningEffort: "minimal", description: "Minimal reasoning for the fastest response" },
  { reasoningEffort: "low", description: "Fast responses with lighter reasoning" },
  { reasoningEffort: "medium", description: "Balances speed and reasoning depth" },
  { reasoningEffort: "high", description: "Greater reasoning depth for complex problems" },
  { reasoningEffort: "xhigh", description: "Extra high reasoning depth" },
  { reasoningEffort: "max", description: "Maximum reasoning depth for the hardest problems" },
  { reasoningEffort: "ultra", description: "Maximum reasoning with automatic task delegation" }
]

function formatCodexThinkingLevel(value: string) {
  const labels: Record<string, string> = {
    none: "None",
    minimal: "Minimal",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra High",
    max: "Max",
    ultra: "Ultra"
  }
  return labels[value] || value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function getCodexModelId(model: CodexModelOption) {
  return (model.id || model.model || "").toString()
}

function getCodexThinkingLevels(model: CodexModelOption | undefined) {
  const advertised = Array.isArray(model?.supportedReasoningEfforts)
    ? model.supportedReasoningEfforts.filter((entry) => entry?.reasoningEffort)
    : []
  return advertised.length > 0 ? advertised : FALLBACK_CODEX_THINKING_LEVELS
}

function resolveDraftCodexHome(customHome: string) {
  const trimmedCustomHome = (customHome || "").trim()
  return trimmedCustomHome || DEFAULT_CODEX_HOME_DISPLAY
}

function getProviderPriorityLabel(index: number) {
  if (index === 0) return "Primary provider"
  if (index === 1) return "First fallback"
  return `Fallback ${index}`
}

const CONFIGURED_SECRET_PLACEHOLDER = "••••••••••••••••••••••••••••••••••••••••••••••••••";

const isMaskedSecretPlaceholder = (value: unknown): boolean => {
  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }

  if (trimmed.startsWith("••••") || trimmed.startsWith("****")) {
    return true;
  }

  if (/^[*•]+$/.test(trimmed)) {
    return true;
  }

  return /^[*•]{4,}[^*•\s]+$/.test(trimmed);
}

const Input = forwardRef<HTMLInputElement, ComponentProps<typeof BaseInput>>((props, ref) => (
  <BaseInput
    ref={ref}
    autoComplete="off"
    data-1p-ignore="true"
    data-bwignore="true"
    data-form-type="other"
    data-lpignore="true"
    {...props}
  />
))
Input.displayName = "SettingsInput"

type SystemHealth = {
  database?: { collections?: Record<string, number>; retentionDays?: Record<string, number> }
  devices?: { offline: number; online: number; total: number }
  integrations?: { harmony?: { trackedDevices: number }; smartthings?: { connected: boolean } }
  voiceSystem?: { devices: number; online: number }
}

type SmartThingsStatus = {
  isConfigured: boolean
  isConnected: boolean
  clientId?: string
  clientSecret?: string
  redirectUri?: string
  deviceCount: number
  sthm?: {
    lastArmState?: string
    lastArmStateUpdatedAt?: string
    lastCommandResult?: string
    lastCommandRequestedAt?: string
    lastCommandRequestedState?: string
    lastCommandError?: string
    lastCommandDeviceId?: string
  }
}

export function Settings() {
  const { toast } = useToast()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [activeSettingsTab, setActiveSettingsTab] = useState("general")
  const [activeIntegrationTab, setActiveIntegrationTab] = useState("modules")
  const [loading, setLoading] = useState(false)
  const [testingApiKey, setTestingApiKey] = useState(false)
  const [testingOpenAI, setTestingOpenAI] = useState(false)
  const [testingAnthropic, setTestingAnthropic] = useState(false)
  const [testingLocalLLM, setTestingLocalLLM] = useState(false)
  const [testingLanWhisper, setTestingLanWhisper] = useState(false)
  const [loadingS2Voices, setLoadingS2Voices] = useState(false)
  const [testingS2Pro, setTestingS2Pro] = useState(false)
  const [previewingS2Pro, setPreviewingS2Pro] = useState(false)
  const [s2Voices, setS2Voices] = useState<TtsVoice[]>([])
  const [loadingElevenLabsVoices, setLoadingElevenLabsVoices] = useState(false)
  const [testingElevenLabsTts, setTestingElevenLabsTts] = useState(false)
  const [previewingElevenLabsTts, setPreviewingElevenLabsTts] = useState(false)
  const [elevenLabsVoices, setElevenLabsVoices] = useState<TtsVoice[]>([])
  const [smartthingsStatus, setSmartthingsStatus] = useState<SmartThingsStatus | null>(null)
  const [testingSmartThings, setTestingSmartThings] = useState(false)
  const [configuringSmartThings, setConfiguringSmartThings] = useState(false)
  const [disconnectingSmartThings, setDisconnectingSmartThings] = useState(false)
  const [smartThingsDevices, setSmartThingsDevices] = useState<any[]>([])
  const [loadingSmartThingsDevices, setLoadingSmartThingsDevices] = useState(false)
  const [ecobeeStatus, setEcobeeStatus] = useState<any>(null)
  const [ecobeeDevices, setEcobeeDevices] = useState<any[]>([])
  const [configuringEcobee, setConfiguringEcobee] = useState(false)
  const [testingEcobee, setTestingEcobee] = useState(false)
  const [disconnectingEcobee, setDisconnectingEcobee] = useState(false)
  const [loadingEcobeeDevices, setLoadingEcobeeDevices] = useState(false)
  const [ecobeeConfig, setEcobeeConfig] = useState({
    clientId: "",
    redirectUri: ""
  })
  const [ecobeeAuthMode, setEcobeeAuthMode] = useState<"web" | "appKey">("web")
  const [ecobeeWebCredentials, setEcobeeWebCredentials] = useState({
    username: "",
    password: "",
    mfaCode: ""
  })
  const [harmonyStatus, setHarmonyStatus] = useState<any>(null)
  const [harmonyHubs, setHarmonyHubs] = useState<any[]>([])
  const [excludedHarmonyDevices, setExcludedHarmonyDevices] = useState<any[]>([])
  const [alexaSummary, setAlexaSummary] = useState<any>(null)
  const [loadingAlexaSummary, setLoadingAlexaSummary] = useState(false)
  const [generatingAlexaCode, setGeneratingAlexaCode] = useState<"private" | "public" | "">("")
  const [pairingAlexaBroker, setPairingAlexaBroker] = useState(false)
  const [syncingAlexaCatalog, setSyncingAlexaCatalog] = useState(false)
  const [flushingAlexaEvents, setFlushingAlexaEvents] = useState(false)
  const [alexaHouseholdActionKey, setAlexaHouseholdActionKey] = useState("")
  const [latestAlexaLinkCode, setLatestAlexaLinkCode] = useState<any>(null)
  const [alexaBrokerBaseUrl, setAlexaBrokerBaseUrl] = useState("")
  const [alexaBrokerLinkCode, setAlexaBrokerLinkCode] = useState("")
  const [alexaProfileOptions, setAlexaProfileOptions] = useState<any[]>([])
  const [alexaVoiceUserDrafts, setAlexaVoiceUserDrafts] = useState<Record<string, any>>({})
  const [savingAlexaVoiceUserKey, setSavingAlexaVoiceUserKey] = useState("")
  const [loadingHarmonyStatus, setLoadingHarmonyStatus] = useState(false)
  const [loadingHarmonyHubs, setLoadingHarmonyHubs] = useState(false)
  const [restoringHarmonyDeviceId, setRestoringHarmonyDeviceId] = useState("")
  const [discoveringHarmony, setDiscoveringHarmony] = useState(false)
  const [syncingHarmonyState, setSyncingHarmonyState] = useState(false)
  const [harmonyQuickActionKey, setHarmonyQuickActionKey] = useState("")
  const [savingSthmConfig, setSavingSthmConfig] = useState(false)
  const [runningSthmDiagnostics, setRunningSthmDiagnostics] = useState(false)
  const [sthmDiagnostics, setSthmDiagnostics] = useState<any>(null)
  const [scanningInsteonPorts, setScanningInsteonPorts] = useState(false)
  const [testingInsteonPlmConnection, setTestingInsteonPlmConnection] = useState(false)
  const [loadingInsteonRuntimeStatus, setLoadingInsteonRuntimeStatus] = useState(false)
  const [runningInsteonMaintenanceAction, setRunningInsteonMaintenanceAction] = useState<"" | "softReset" | "cancelActive" | "clearQueue" | "pauseRuntime" | "resumeRuntime">("")
  const [queryingInsteonLinkedStatus, setQueryingInsteonLinkedStatus] = useState(false)
  const [cancellingInsteonLinkedStatusQuery, setCancellingInsteonLinkedStatusQuery] = useState(false)
  const [insteonSerialPortCandidates, setInsteonSerialPortCandidates] = useState<InsteonSerialPortCandidate[]>([])
  const [insteonPlmTestResult, setInsteonPlmTestResult] = useState<InsteonPlmConnectionTestResult | null>(null)
  const [insteonRuntimeStatus, setInsteonRuntimeStatus] = useState<InsteonStatusResponse | null>(null)
  const [insteonLinkedStatusResult, setInsteonLinkedStatusResult] = useState<InsteonLinkedDeviceStatusResponse | null>(null)
  const [insteonLinkedStatusRunId, setInsteonLinkedStatusRunId] = useState<string | null>(null)
  const [insteonLinkedStatusRunStatus, setInsteonLinkedStatusRunStatus] = useState<string | null>(null)
  const [insteonLinkedStatusRunLogs, setInsteonLinkedStatusRunLogs] = useState<InsteonIsySyncRunLogEntry[]>([])
  const [insteonRelinkRunId, setInsteonRelinkRunId] = useState<string | null>(null)
  const [insteonRelinkRunStatus, setInsteonRelinkRunStatus] = useState<string | null>(null)
  const [insteonRelinkRunLogs, setInsteonRelinkRunLogs] = useState<InsteonIsySyncRunLogEntry[]>([])
  const [relinkingInsteon, setRelinkingInsteon] = useState(false)
  const [cancellingInsteonRelink, setCancellingInsteonRelink] = useState(false)
  const [insteonSyncRunId, setInsteonSyncRunId] = useState<string | null>(null)
  const [insteonSyncRunStatus, setInsteonSyncRunStatus] = useState<string | null>(null)
  const [insteonSyncRunLogs, setInsteonSyncRunLogs] = useState<InsteonIsySyncRunLogEntry[]>([])
  const [cancellingInsteonSyncRun, setCancellingInsteonSyncRun] = useState(false)
  const [testingIsyConnection, setTestingIsyConnection] = useState(false)
  const [extractingIsyData, setExtractingIsyData] = useState(false)
  const [previewingIsyMigration, setPreviewingIsyMigration] = useState(false)
  const [runningIsyMigration, setRunningIsyMigration] = useState(false)
  const [cancellingIsyMigration, setCancellingIsyMigration] = useState(false)
  const [isyTestResult, setIsyTestResult] = useState<any>(null)
  const [isyExtractionResult, setIsyExtractionResult] = useState<any>(null)
  const [isyMigrationResult, setIsyMigrationResult] = useState<any>(null)
  const [isyMigrationRunId, setIsyMigrationRunId] = useState<string | null>(null)
  const [isyMigrationRunStatus, setIsyMigrationRunStatus] = useState<string | null>(null)
  const [isyMigrationRunLogs, setIsyMigrationRunLogs] = useState<InsteonIsySyncRunLogEntry[]>([])
  const [isyMigrationCancelRequested, setIsyMigrationCancelRequested] = useState(false)
  const [isyPasswordConfigured, setIsyPasswordConfigured] = useState(false)
  const [isyMigrationOptions, setIsyMigrationOptions] = useState<{
    importDevices: boolean;
    importTopology: boolean;
    importPrograms: boolean;
    enableProgramWorkflows: boolean;
    continueOnError: boolean;
    linkMode: "remote" | "manual";
  }>({
    importDevices: true,
    importTopology: true,
    importPrograms: true,
    enableProgramWorkflows: false,
    continueOnError: true,
    linkMode: "remote"
  })
  const [sthmConfig, setSthmConfig] = useState<{
    armAwayDeviceId: string;
    armStayDeviceId: string;
    disarmDeviceId: string;
    silenceDeviceId: string;
    locationId: string;
  }>({
    armAwayDeviceId: "",
    armStayDeviceId: "",
    disarmDeviceId: "",
    silenceDeviceId: "",
    locationId: ""
  })

  // Maintenance operation states
  const [clearingFakeData, setClearingFakeData] = useState(false)
  const [injectingFakeData, setInjectingFakeData] = useState(false)
  const [syncingSmartThings, setSyncingSmartThings] = useState(false)
  const [syncingInsteon, setSyncingInsteon] = useState(false)
  const [syncingHarmony, setSyncingHarmony] = useState(false)
  const [clearingSTDevices, setClearingSTDevices] = useState(false)
  const [clearingInsteonDevices, setClearingInsteonDevices] = useState(false)
  const [clearingHarmonyDevices, setClearingHarmonyDevices] = useState(false)
  const [resettingSettings, setResettingSettings] = useState(false)
  const [clearingSTIntegration, setClearingSTIntegration] = useState(false)
  const [clearingVoiceHistory, setClearingVoiceHistory] = useState(false)
  const [runningHealthCheck, setRunningHealthCheck] = useState(false)
  const [exportingConfig, setExportingConfig] = useState(false)
  const [creatingFullBackup, setCreatingFullBackup] = useState(false)
  const [creatingSmbBackup, setCreatingSmbBackup] = useState(false)
  const [testingSmbBackup, setTestingSmbBackup] = useState(false)
  const [restoringBackup, setRestoringBackup] = useState(false)
  const [selectedRestoreBackup, setSelectedRestoreBackup] = useState<File | null>(null)
  const [latestBackupJob, setLatestBackupJob] = useState<DisasterRecoveryBackupJob | null>(null)
  const [latestRestoreJob, setLatestRestoreJob] = useState<DisasterRecoveryRestoreJob | null>(null)
  const [smbBackupConfirm, setSmbBackupConfirm] = useState("")
  const [smbBackupPasswordConfigured, setSmbBackupPasswordConfigured] = useState(false)
  const [dynamicDnsAzureClientSecretConfigured, setDynamicDnsAzureClientSecretConfigured] = useState(false)
  const [pushingDynamicDns, setPushingDynamicDns] = useState(false)
  const [smbBackupScheduleStatus, setSmbBackupScheduleStatus] = useState<SmbBackupScheduleStatusResponse | null>(null)
  const [deviceRestartStatus, setDeviceRestartStatus] = useState<DeviceRestartStatusResponse | null>(null)
  const [rebootingDevice, setRebootingDevice] = useState(false)
  const [healthData, setHealthData] = useState<SystemHealth | null>(null)
  const [llmPriorityList, setLlmPriorityList] = useState<string[]>(['local', 'codex', 'openai', 'anthropic'])
  const [savingPriority, setSavingPriority] = useState(false)
  const [codexModels, setCodexModels] = useState<CodexModelOption[]>([])
  const [loadingCodexModels, setLoadingCodexModels] = useState(false)
  const [checkingCodexAuth, setCheckingCodexAuth] = useState(false)
  const [startingCodexLogin, setStartingCodexLogin] = useState(false)
  const [completingCodexLogin, setCompletingCodexLogin] = useState(false)
  const [codexLoginRequired, setCodexLoginRequired] = useState(false)
  const [codexAuthUrl, setCodexAuthUrl] = useState("")
  const [codexPendingLoginId, setCodexPendingLoginId] = useState("")
  const [codexCallbackUrl, setCodexCallbackUrl] = useState("")
  const [codexAuthSummary, setCodexAuthSummary] = useState("")
  const [securitySirenCandidates, setSecuritySirenCandidates] = useState<SecuritySirenCandidate[]>([])
  const [loadingSecuritySirens, setLoadingSecuritySirens] = useState(false)
  const [securityMonitoringSensors, setSecurityMonitoringSensors] = useState<SecurityMonitoringSensor[]>([])
  const [loadingSecuritySensors, setLoadingSecuritySensors] = useState(false)
  const { register, handleSubmit, setValue, watch, getValues } = useForm({
    defaultValues: {
      location: "New York, NY",
      timezone: "America/New_York",
      wakeWordSensitivity: 0.7,
      voiceVolume: 0.8,
      microphoneSensitivity: 0.6,
      enableVoiceConfirmation: true,
      sttProvider: "openai",
      sttModel: "gpt-4o-mini-transcribe",
      sttLanguage: "en",
      lanWhisperEndpoint: "",
      lanWhisperApiKey: "",
      lanWhisperTimeoutMs: 30000,
      ttsProvider: "elevenlabs",
      ttsProviderPriorityList: ["elevenlabs", "s2_pro"],
      s2ProEndpoint: "",
      s2ProApiKey: "",
      s2ProDefaultVoiceId: "",
      s2ProModel: "s2-pro",
      s2ProOutputFormat: "mp3",
      s2ProTimeoutMs: 30000,
      enableNotifications: true,
      insteonEnabled: true,
      insteonPort: "",
      isyHost: "",
      isyPort: 443,
      isyUsername: "",
      isyPassword: "",
      isyUseHttps: true,
      isyIgnoreTlsErrors: false,
      smartthingsToken: "",
      smartthingsClientId: "",
      smartthingsClientSecret: "",
      smartthingsRedirectUri: "",
      harmonyHubAddresses: "",
      elevenlabsApiKey: "",
      elevenlabsDefaultVoiceId: "",
      llmProvider: "openai",
      openaiApiKey: "",
      openaiModel: "gpt-5.2-codex",
      anthropicApiKey: "",
      anthropicModel: "claude-3-sonnet-20240229",
      codexPath: "",
      codexHome: "",
      codexHomeProfile: "local",
      codexAwsVolumeRoot: "",
      codexModel: DEFAULT_CODEX_MODEL,
      codexEffort: DEFAULT_CODEX_EFFORT,
      localLlmEndpoint: "http://localhost:11434",
      homebrainLocalLlmModel: "llama2-7b",
      spamFilterLocalLlmModel: "llama2-7b",
      enableSecurityMode: false,
      securityHomeBrainEnabled: true,
      securitySmartThingsEnabled: true,
      securityArmAwayExitDelaySeconds: 30,
      securityPinRequireForArm: false,
      securityPinRequireForDisarm: false,
      securityPins: Array<SecurityPinFormEntry>(),
      securitySirenOutputDeviceIds: Array<string>(),
      deviceRestartScheduleEnabled: false,
      deviceRestartScheduleFrequency: "weekly",
      deviceRestartScheduleDayOfWeek: 0,
      deviceRestartScheduleTime: "03:00",
      deviceRestartScheduleNextRunAt: "",
      deviceRestartScheduleLastTriggeredAt: "",
      smbBackupShareUrl: "",
      smbBackupRemoteDirectory: "HomeBrain",
      smbBackupUsername: "",
      smbBackupPassword: "",
      smbBackupDomain: "",
      smbBackupScheduleEnabled: false,
      smbBackupScheduleTime: "02:30",
      smbBackupRetentionCount: 3,
      backupDestination: "smb",
      dynamicDnsEnabled: false,
      dynamicDnsProvider: "azure",
      dynamicDnsCheckIntervalSeconds: 60,
      dynamicDnsPublicIpUrl: "https://api.ipify.org?format=json",
      dynamicDnsPrimaryHostname: "",
      dynamicDnsAzureTenantId: "",
      dynamicDnsAzureClientId: "",
      dynamicDnsAzureClientSecret: "",
      dynamicDnsAzureSubscriptionId: "",
      dynamicDnsAzureResourceGroup: "",
      dynamicDnsAzureZoneName: "",
      dynamicDnsAzureTtlSeconds: 60,
      dynamicDnsLastPublicIp: "",
      dynamicDnsLastCheckedAt: "",
      dynamicDnsLastUpdatedAt: "",
      dynamicDnsLastStatus: "never",
      dynamicDnsLastError: "",
      smbBackupScheduleNextRunAt: "",
      smbBackupScheduleLastTriggeredAt: "",
      smbBackupScheduleLastCompletedAt: "",
      smbBackupScheduleLastStatus: "",
      smbBackupScheduleLastError: ""
    }
  })

  useEffect(() => {
    const requestedTab = searchParams.get("tab")?.trim().toLowerCase() || ""
    if (!requestedTab) {
      return
    }

    if (SETTINGS_MAIN_TABS.has(requestedTab)) {
      setActiveSettingsTab(requestedTab)
      return
    }

    if (SETTINGS_INTEGRATION_TABS.has(requestedTab)) {
      setActiveSettingsTab("integrations")
      setActiveIntegrationTab(requestedTab)
    }
  }, [searchParams])

  const getDeviceDisplayName = (device: any) => {
    if (!device) return "Unknown device"
    return device.label || device.name || device.deviceId || "Unnamed device"
  }

  const hasSwitchCapability = (device: any) => {
    if (!device) return false

    const checkCapabilities = (caps: any[]) =>
      Array.isArray(caps) &&
      caps.some((cap: any) => {
        if (!cap) return false
        if (typeof cap === "string") return cap === "switch"
        if (typeof cap === "object" && typeof cap.id === "string") return cap.id === "switch"
        return false
      })

    if (checkCapabilities(device.capabilities)) {
      return true
    }

    if (Array.isArray(device.components)) {
      return device.components.some((component: any) => {
        if (!component) return false
        return checkCapabilities(component.capabilities)
      })
    }

    return false
  }

  const fetchSmartThingsDevices = async (options: { showToast?: boolean; fallbackDevices?: any[]; integration?: any } = {}) => {
    const { showToast = false, fallbackDevices, integration } = options
    const activeIntegration = integration ?? smartthingsStatus

    if (!activeIntegration?.isConnected) {
      if (Array.isArray(fallbackDevices)) {
        setSmartThingsDevices(fallbackDevices)
      } else {
        setSmartThingsDevices([])
      }
      return
    }

    setLoadingSmartThingsDevices(true)
    try {
      const response = await getSmartThingsDevices()
      if (response.success && Array.isArray(response.devices)) {
        const devices = response.devices.slice()
        setSmartThingsDevices(devices)
        if (showToast) {
          toast({
            title: "SmartThings devices refreshed",
            description: `Loaded ${devices.length} devices from SmartThings.`
          })
        }
      } else {
        throw new Error("Unexpected response from SmartThings device list")
      }
    } catch (error: any) {
      console.error("Failed to load SmartThings devices:", error)
      if (Array.isArray(fallbackDevices) && fallbackDevices.length > 0) {
        setSmartThingsDevices(fallbackDevices)
      }
      if (showToast) {
        toast({
          title: "Failed to refresh SmartThings devices",
          description: error?.response?.data?.message || error?.message || "Unable to load devices from SmartThings",
          variant: "destructive"
        })
      }
    } finally {
      setLoadingSmartThingsDevices(false)
    }
  }

  const fetchEcobeeDevices = async (options: { showToast?: boolean; forceRefresh?: boolean; integration?: any } = {}) => {
    const { showToast = false, forceRefresh = false, integration } = options
    const activeIntegration = integration ?? ecobeeStatus

    if (!activeIntegration?.isConnected) {
      setEcobeeDevices([])
      return
    }

    setLoadingEcobeeDevices(true)
    try {
      const response = await getEcobeeDevices({ refresh: forceRefresh })
      if (response.success && Array.isArray(response.devices)) {
        const devices = response.devices.slice()
        setEcobeeDevices(devices)
        if (showToast) {
          const thermostatCount = devices.filter((device: any) => device?.type === "thermostat").length
          const sensorCount = devices.filter((device: any) => device?.type === "sensor").length
          toast({
            title: "Ecobee devices refreshed",
            description: `Loaded ${thermostatCount} thermostat${thermostatCount === 1 ? "" : "s"} and ${sensorCount} sensor${sensorCount === 1 ? "" : "s"}.`
          })
        }
      } else {
        throw new Error("Unexpected response from Ecobee device list")
      }
    } catch (error: any) {
      console.error("Failed to load Ecobee devices:", error)
      if (showToast) {
        toast({
          title: "Failed to refresh Ecobee devices",
          description: error?.response?.data?.message || error?.message || "Unable to load devices from Ecobee",
          variant: "destructive"
        })
      }
    } finally {
      setLoadingEcobeeDevices(false)
    }
  }

  const localWhisperModels = ["tiny", "base", "small", "small.en", "medium"]
  const openaiSttModels = ["gpt-4o-mini-transcribe", "gpt-4o-mini-transcribe-latest"]
  const openaiLlmModelPresets = [
    "gpt-5.3-codex",
    "gpt-5.2-codex",
    "gpt-5-codex",
    "gpt-5.2",
    "gpt-5.1",
    "gpt-5",
    "gpt-5-mini",
    "gpt-5-thinking",
    "gpt-5-thinking-mini",
    "gpt-5-thinking-nano"
  ]

  const sttProviderValue = watch("sttProvider") || "openai"
  const sttModelRaw = watch("sttModel")
  const sttModelValue =
    sttProviderValue === "local"
      ? (sttModelRaw && localWhisperModels.includes(sttModelRaw) ? sttModelRaw : "small")
      : sttProviderValue === "lan_whisper"
        ? (sttModelRaw || "large-v3")
        : (sttModelRaw && openaiSttModels.includes(sttModelRaw) ? sttModelRaw : "gpt-4o-mini-transcribe")
  const sttLanguageValue = watch("sttLanguage") || "en"
  const ttsProviderValue = watch("ttsProvider") || "elevenlabs"
  const elevenLabsApiKeyValue = watch("elevenlabsApiKey") || ""
  const elevenLabsVoiceValue = watch("elevenlabsDefaultVoiceId") || ""
  const s2ProEndpointValue = watch("s2ProEndpoint") || ""
  const s2ProApiKeyValue = watch("s2ProApiKey") || ""
  const s2ProVoiceValue = watch("s2ProDefaultVoiceId") || ""
  const s2ProModelValue = watch("s2ProModel") || "s2-pro"
  const s2ProOutputFormatValue = watch("s2ProOutputFormat") || "mp3"
  const s2ProTimeoutValue = Number(watch("s2ProTimeoutMs") || 30000)
  const STHM_NOT_CONFIGURED = "__not_configured__"
  const availableSmartThingsDevices =
    smartThingsDevices.length > 0
      ? smartThingsDevices
      : Array.isArray((smartthingsStatus as any)?.connectedDevices)
        ? (smartthingsStatus as any).connectedDevices
        : []
  const switchDevices = availableSmartThingsDevices
    .filter((device: any) => hasSwitchCapability(device))
    .sort((a: any, b: any) => getDeviceDisplayName(a).localeCompare(getDeviceDisplayName(b)))
  const switchPickerDevices = switchDevices.map((device: any) => ({
    _id: device.deviceId,
    name: getDeviceDisplayName(device),
    type: "switch",
    room: device.roomName || device.room || device.locationName || "SmartThings",
    properties: { source: "smartthings" }
  }))
  const allSthmSwitchesSelected =
    Boolean(sthmConfig.disarmDeviceId) && Boolean(sthmConfig.armStayDeviceId) && Boolean(sthmConfig.armAwayDeviceId)
  const lastSthmState = smartthingsStatus?.sthm?.lastArmState
  const lastSthmStateUpdatedAt = smartthingsStatus?.sthm?.lastArmStateUpdatedAt
  const lastSthmUpdatedLabel = lastSthmStateUpdatedAt ? new Date(lastSthmStateUpdatedAt).toLocaleString() : null
  const lastSthmCommandResult = smartthingsStatus?.sthm?.lastCommandResult
  const lastSthmCommandAt = smartthingsStatus?.sthm?.lastCommandRequestedAt
  const lastSthmCommandAtLabel = lastSthmCommandAt ? new Date(lastSthmCommandAt).toLocaleString() : null
  const lastSthmCommandState = smartthingsStatus?.sthm?.lastCommandRequestedState
  const lastSthmCommandError = smartthingsStatus?.sthm?.lastCommandError
  const lastSthmCommandDeviceId = smartthingsStatus?.sthm?.lastCommandDeviceId
  const ecobeeThermostatCount = ecobeeDevices.filter((device: any) => device?.type === "thermostat").length
  const ecobeeSensorCount = ecobeeDevices.filter((device: any) => device?.type === "sensor").length
  const disarmSelectValue = sthmConfig.disarmDeviceId || STHM_NOT_CONFIGURED
  const silenceSelectValue = sthmConfig.silenceDeviceId || STHM_NOT_CONFIGURED
  const armStaySelectValue = sthmConfig.armStayDeviceId || STHM_NOT_CONFIGURED
  const armAwaySelectValue = sthmConfig.armAwayDeviceId || STHM_NOT_CONFIGURED
  const insteonPortValue = (watch("insteonPort") || "").toString()
  const isyHostValue = (watch("isyHost") || "").toString()
  const isyPortValueRaw = watch("isyPort")
  const isyPortValue = isyPortValueRaw === undefined || isyPortValueRaw === null ? "" : String(isyPortValueRaw)
  const isyUsernameValue = (watch("isyUsername") || "").toString()
  const isyPasswordValue = (watch("isyPassword") || "").toString()
  const isyUseHttpsValue = watch("isyUseHttps") !== false
  const isyIgnoreTlsErrorsValue = watch("isyIgnoreTlsErrors") === true
  const codexPathValue = (watch("codexPath") || "").toString()
  const codexCustomHomeValue = (watch("codexHome") || "").toString()
  const codexModelValue = (watch("codexModel") || DEFAULT_CODEX_MODEL).toString()
  const codexEffortValue = (watch("codexEffort") || DEFAULT_CODEX_EFFORT).toString()
  const selectedCodexModel = codexModels.find((model) => getCodexModelId(model) === codexModelValue)
  const codexThinkingLevels = getCodexThinkingLevels(selectedCodexModel)
  const selectedCodexThinkingLevel = codexThinkingLevels.find((entry) => entry.reasoningEffort === codexEffortValue)
  const effectiveCodexHomeValue = resolveDraftCodexHome(codexCustomHomeValue)
  const deviceRestartScheduleEnabled = watch("deviceRestartScheduleEnabled") === true
  const deviceRestartScheduleFrequency = (watch("deviceRestartScheduleFrequency") || "weekly").toString()
  const deviceRestartScheduleDayOfWeek = Number(watch("deviceRestartScheduleDayOfWeek") ?? 0)
  const deviceRestartNextRunAt =
    deviceRestartStatus?.schedule?.nextRunAt || watch("deviceRestartScheduleNextRunAt")
  const deviceRestartLastTriggeredAt =
    deviceRestartStatus?.schedule?.lastTriggeredAt || watch("deviceRestartScheduleLastTriggeredAt")
  const deviceRestartTimeZone =
    deviceRestartStatus?.schedule?.timeZone || (watch("timezone") || "America/New_York").toString()
  const smbBackupShareUrl = (watch("smbBackupShareUrl") || "").toString()
  const smbBackupRemoteDirectory = (watch("smbBackupRemoteDirectory") || "").toString()
  const smbBackupUsername = (watch("smbBackupUsername") || "").toString()
  const smbBackupPassword = (watch("smbBackupPassword") || "").toString()
  const smbBackupDomain = (watch("smbBackupDomain") || "").toString()
  const smbBackupScheduleEnabled = watch("smbBackupScheduleEnabled") === true
  const isLocalBackup = watch("backupDestination") === "local"
  const backupConfirmationPhrase = isLocalBackup ? "BACKUP HOMEBRAIN LOCALLY" : "BACKUP HOMEBRAIN TO SMB"
  const smbBackupRetentionCount = Math.max(
    1,
    Math.min(30, Number(watch("smbBackupRetentionCount") ?? 3) || 3)
  )
  const smbBackupScheduleNextRunAt =
    smbBackupScheduleStatus?.schedule?.nextRunAt || watch("smbBackupScheduleNextRunAt")
  const smbBackupScheduleLastTriggeredAt =
    smbBackupScheduleStatus?.schedule?.lastTriggeredAt || watch("smbBackupScheduleLastTriggeredAt")
  const smbBackupScheduleLastCompletedAt =
    smbBackupScheduleStatus?.schedule?.lastCompletedAt || watch("smbBackupScheduleLastCompletedAt")
  const smbBackupScheduleLastStatus =
    smbBackupScheduleStatus?.schedule?.lastStatus || watch("smbBackupScheduleLastStatus")
  const smbBackupScheduleLastError =
    smbBackupScheduleStatus?.schedule?.lastError || watch("smbBackupScheduleLastError")
  const smbBackupTimeZone =
    smbBackupScheduleStatus?.schedule?.timeZone || (watch("timezone") || "America/New_York").toString()
  const dynamicDnsEnabled = watch("dynamicDnsEnabled") === true
  const dynamicDnsCheckIntervalSeconds = Math.max(
    60,
    Math.min(3600, Number(watch("dynamicDnsCheckIntervalSeconds") || 60))
  )
  const dynamicDnsAzureTtlSeconds = Math.max(
    30,
    Math.min(86400, Number(watch("dynamicDnsAzureTtlSeconds") || 60))
  )
  const dynamicDnsLastCheckedAt = watch("dynamicDnsLastCheckedAt")
  const dynamicDnsLastUpdatedAt = watch("dynamicDnsLastUpdatedAt")
  const dynamicDnsLastStatus = String(watch("dynamicDnsLastStatus") || "never")
  const dynamicDnsLastError = String(watch("dynamicDnsLastError") || "")
  const securityHomeBrainEnabled = watch("securityHomeBrainEnabled") !== false
  const securitySmartThingsEnabled = watch("securitySmartThingsEnabled") !== false
  const securityArmAwayExitDelaySeconds = Math.max(
    0,
    Math.min(300, Number(watch("securityArmAwayExitDelaySeconds") ?? 30) || 0)
  )
  const securityPinRequireForArm = watch("securityPinRequireForArm") === true
  const securityPinRequireForDisarm = watch("securityPinRequireForDisarm") === true
  const securityPins = Array.isArray(watch("securityPins"))
    ? (watch("securityPins") as SecurityPinFormEntry[])
    : []
  const securitySirenOutputDeviceIds = Array.isArray(watch("securitySirenOutputDeviceIds"))
    ? (watch("securitySirenOutputDeviceIds") as string[])
    : []
  const selectedSecuritySirenIdSet = new Set(securitySirenOutputDeviceIds.filter(Boolean))
  const securityExitDelayOptions = Array.from(new Set([
    ...SECURITY_EXIT_DELAY_OPTIONS,
    securityArmAwayExitDelaySeconds
  ])).sort((left, right) => left - right)

  const isSecuritySirenCandidateAllowed = (candidate: SecuritySirenCandidate) => {
    if (!candidate || candidate.isAvailable === false) {
      return false
    }

    const source = (candidate.source || "").toLowerCase()
    const platform = (candidate.platform || "").toLowerCase()
    const isSmartThings = platform === "smartthings" || source === "smartthings"
    const isHomeBrain = platform === "homebrain"
      || source.startsWith("homebrain-")
      || source === "matter"
      || source === "thread"
      || (!isSmartThings && Boolean(candidate.localDeviceId || candidate.deviceId))

    return (securityHomeBrainEnabled && isHomeBrain) || (securitySmartThingsEnabled && isSmartThings)
  }

  const visibleSecuritySirenCandidates = securitySirenCandidates.filter(isSecuritySirenCandidateAllowed)
  const selectedVisibleSecuritySirenCount = visibleSecuritySirenCandidates.filter((candidate) => (
    selectedSecuritySirenIdSet.has(getSecuritySirenSelectionKey(candidate))
  )).length
  const monitoredSecuritySensorCount = securityMonitoringSensors.filter((sensor) => (
    sensor.armedStayEnabled || sensor.armedAwayEnabled
  )).length

  const loadSecuritySirenCandidates = async (options: { showToast?: boolean } = {}) => {
    const { showToast = false } = options
    setLoadingSecuritySirens(true)
    setLoadingSecuritySensors(true)
    try {
      const response = await getSecurityStatus()
      const outputs = Array.isArray(response?.status?.sirenOutputs)
        ? response.status.sirenOutputs
        : []
      const sensors = normalizeSecurityMonitoringSensors(response?.status?.sensors)
      setSecuritySirenCandidates(outputs)
      setSecurityMonitoringSensors(sensors)
      if (showToast) {
        toast({
          title: "Security sirens refreshed",
          description: `Loaded ${outputs.length} alarm siren${outputs.length === 1 ? "" : "s"} and ${sensors.length} security sensor${sensors.length === 1 ? "" : "s"}.`
        })
      }
    } catch (error: any) {
      console.warn("Failed to load security sirens:", error)
      if (showToast) {
        toast({
          title: "Failed to refresh security sirens",
          description: error?.message || "Unable to load available alarm sirens",
          variant: "destructive"
        })
      }
    } finally {
      setLoadingSecuritySirens(false)
      setLoadingSecuritySensors(false)
    }
  }

  const setSecurityPins = (pins: SecurityPinFormEntry[]) => {
    setValue("securityPins", pins, { shouldDirty: true })
  }

  const setSecuritySirenOutputs = (deviceIds: string[]) => {
    setValue("securitySirenOutputDeviceIds", Array.from(new Set(deviceIds.filter(Boolean))), { shouldDirty: true })
  }

  const toggleSecuritySirenOutput = (candidate: SecuritySirenCandidate) => {
    const deviceId = getSecuritySirenSelectionKey(candidate)
    if (!deviceId) {
      return
    }

    if (selectedSecuritySirenIdSet.has(deviceId)) {
      setSecuritySirenOutputs(securitySirenOutputDeviceIds.filter((currentId) => currentId !== deviceId))
      return
    }

    setSecuritySirenOutputs([...securitySirenOutputDeviceIds, deviceId])
  }

  const updateSecurityMonitoringSensor = (
    sensorKey: string,
    changes: Partial<Pick<SecurityMonitoringSensor, "armedStayEnabled" | "armedAwayEnabled">>
  ) => {
    setSecurityMonitoringSensors((currentSensors) => (
      currentSensors.map((sensor) => (
        getSecurityMonitoringSensorKey(sensor) === sensorKey
          ? { ...sensor, ...changes }
          : sensor
      ))
    ))
  }

  const addSecurityPin = () => {
    setSecurityPins([
      ...securityPins,
      { name: "", pin: "", enabled: true, existing: false }
    ])
  }

  const updateSecurityPin = (index: number, changes: Partial<SecurityPinFormEntry>) => {
    setSecurityPins(securityPins.map((pin, pinIndex) => (
      pinIndex === index ? { ...pin, ...changes } : pin
    )))
  }

  const removeSecurityPin = (index: number) => {
    setSecurityPins(securityPins.filter((_, pinIndex) => pinIndex !== index))
  }

  // Load settings on component mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        console.log('Loading settings from backend...');
        const response = await getSettings();
        
        if (response.success && response.settings) {
          console.log('Loaded settings:', response.settings);
        setIsyPasswordConfigured(Boolean(
          response.settings.isyPassword && String(response.settings.isyPassword).trim()
        ))
        setSmbBackupPasswordConfigured(Boolean(response.settings.smbBackupPasswordConfigured))
        setDynamicDnsAzureClientSecretConfigured(Boolean(response.settings.dynamicDnsAzureClientSecretConfigured))

          const resolvedHomeBrainModel =
            response.settings.homebrainLocalLlmModel ||
            response.settings.localLlmModel ||
            "llama2-7b"
          const resolvedSpamFilterModel = resolvedHomeBrainModel

          // Update form values with loaded settings, handle masked sensitive fields
          Object.entries(response.settings).forEach(([key, value]) => {
            if (value !== undefined) {
              if (key === 'isyPassword') {
                // Keep the input empty and track configured state separately so typing/saving behaves predictably.
                setValue('isyPassword', '')
                return
              }
            if (key === 'smbBackupPassword') {
              setValue('smbBackupPassword', '')
              return
            }
            if (key === 'dynamicDnsAzureClientSecret') {
              setValue('dynamicDnsAzureClientSecret', '')
              return
            }
              // For masked sensitive fields, show a placeholder indicating key is configured
              if ((key === 'elevenlabsApiKey' || key === 'lanWhisperApiKey' || key === 's2ProApiKey' || key === 'smartthingsToken' || key === 'smartthingsClientSecret' || key === 'openaiApiKey' || key === 'anthropicApiKey') &&
                  isMaskedSecretPlaceholder(value)) {
                console.log(`Found masked field: ${key}, showing placeholder`);
                setValue(key, CONFIGURED_SECRET_PLACEHOLDER); // Placeholder to show key is configured
                return;
              }
              setValue(key as Parameters<typeof setValue>[0], value as Parameters<typeof setValue>[1]);
            }
          });

          setValue("homebrainLocalLlmModel", resolvedHomeBrainModel)
          setValue("spamFilterLocalLlmModel", resolvedSpamFilterModel)

          try {
            const securityResponse = await getSecuritySettings()
            const securitySettings = securityResponse?.settings || {}
            const securityPlatforms = securitySettings.enabledPlatforms || {}
            const securityPinSettings = securitySettings.pinSettings || {}
            setValue("securityHomeBrainEnabled", securityPlatforms.homebrain !== false)
            setValue("securitySmartThingsEnabled", securityPlatforms.smartthings !== false)
            setValue(
              "securityArmAwayExitDelaySeconds",
              Math.max(0, Math.min(300, Number(securitySettings.exitDelaySeconds ?? 30) || 0))
            )
            setValue("securityPinRequireForArm", securityPinSettings.requireForArm === true)
            setValue("securityPinRequireForDisarm", securityPinSettings.requireForDisarm === true)
            setValue("securityPins", normalizeSecurityPinEntries(securitySettings.pins))
            setValue("securitySirenOutputDeviceIds", normalizeSecuritySirenOutputEntries(securitySettings.sirenOutputs))
            loadSecuritySirenCandidates().catch((sirenError: any) => {
              console.warn("Failed to load security siren candidates:", sirenError)
            })
          } catch (securitySettingsError) {
            console.warn("Failed to load security settings:", securitySettingsError)
          }

          const loadedCodexHomeProfile = (response.settings.codexHomeProfile || "local").toString().trim().toLowerCase()
          const loadedCodexHome = loadedCodexHomeProfile === "custom"
            ? (response.settings.codexHome || "").toString()
            : ""

          setValue("codexHomeProfile", loadedCodexHomeProfile === "custom" ? "custom" : "local")
          setValue("codexAwsVolumeRoot", "")

          loadCodexModelsForDraft({
            codexPath: (response.settings.codexPath || "").toString(),
            codexHome: loadedCodexHome,
            codexHomeProfile: loadedCodexHomeProfile,
            codexAwsVolumeRoot: "",
            codexModel: (response.settings.codexModel || DEFAULT_CODEX_MODEL).toString(),
            codexEffort: (response.settings.codexEffort || DEFAULT_CODEX_EFFORT).toString()
          }, { showToast: false }).catch((codexError: any) => {
            console.error("Failed to load Codex models:", codexError)
          })

          try {
            const restartStatus = await getDeviceRestartStatus()
            setDeviceRestartStatus(restartStatus)
            if (restartStatus.schedule?.nextRunAt) {
              setValue("deviceRestartScheduleNextRunAt", restartStatus.schedule.nextRunAt)
            }
            if (restartStatus.schedule?.lastTriggeredAt) {
              setValue("deviceRestartScheduleLastTriggeredAt", restartStatus.schedule.lastTriggeredAt)
            }
          } catch (restartStatusError) {
            console.warn("Failed to load device restart status:", restartStatusError)
          }

          try {
            const smbScheduleStatus = await getSmbBackupScheduleStatus()
            setSmbBackupScheduleStatus(smbScheduleStatus)
            if (smbScheduleStatus.schedule?.nextRunAt) {
              setValue("smbBackupScheduleNextRunAt", smbScheduleStatus.schedule.nextRunAt)
            }
            if (smbScheduleStatus.schedule?.lastTriggeredAt) {
              setValue("smbBackupScheduleLastTriggeredAt", smbScheduleStatus.schedule.lastTriggeredAt)
            }
            if (smbScheduleStatus.schedule?.lastCompletedAt) {
              setValue("smbBackupScheduleLastCompletedAt", smbScheduleStatus.schedule.lastCompletedAt)
            }
            setValue("smbBackupScheduleLastStatus", smbScheduleStatus.schedule?.lastStatus || "")
            setValue("smbBackupScheduleLastError", smbScheduleStatus.schedule?.lastError || "")
          } catch (smbScheduleError) {
            console.warn("Failed to load SMB backup schedule status:", smbScheduleError)
          }
          
          toast({
            title: "Settings Loaded",
            description: "Your settings have been loaded successfully"
          });
        }
      } catch (error) {
        console.error('Failed to load settings:', error);
        toast({
          title: "Error",
          description: "Failed to load settings, using defaults",
          variant: "destructive"
        });
      }
    };

    loadSettings();
    loadSmartThingsStatus();
    loadEcobeeStatus();
    loadHarmonyOverview();
    loadInsteonRuntimeStatus({ quiet: true });
    loadAlexaSummary();
    loadAlexaProfileOptions();
    loadLLMPriorityList();
    loadLatestBackupJob();
    loadLatestRestoreJob();
    loadSmbBackupScheduleStatus();
  }, [setValue, toast]);

  useEffect(() => {
    const voiceUsers = Array.isArray(alexaSummary?.voiceUsers) ? alexaSummary.voiceUsers : []
    if (voiceUsers.length === 0) {
      return
    }

    setAlexaVoiceUserDrafts((current) => {
      const next = { ...current }
      voiceUsers.forEach((voiceUser: any) => {
        if (!voiceUser?._id) {
          return
        }
        if (!next[voiceUser._id]) {
          next[voiceUser._id] = {
            label: voiceUser.label || "",
            status: voiceUser.status || "unmapped",
            responseMode: voiceUser.responseMode || "inherit",
            userProfileId: voiceUser.userProfileId?._id || ""
          }
        }
      })
      return next
    })
  }, [alexaSummary?.voiceUsers])

  useEffect(() => {
    if (!latestRestoreJob || !["queued", "validating", "restoring"].includes(latestRestoreJob.status)) {
      return
    }

    const intervalId = window.setInterval(() => {
      getLatestDisasterRecoveryRestoreJob()
        .then((response) => {
          if (response?.success) {
            setLatestRestoreJob(response.job || null)
          }
        })
        .catch(() => {
          // HomeBrain will temporarily go offline during restore; ignore transient poll failures.
        })
    }, 5000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [latestRestoreJob?.id, latestRestoreJob?.status])

  useEffect(() => {
    if (!latestBackupJob || !["queued", "creating", "uploading"].includes(latestBackupJob.status)) {
      return
    }

    const intervalId = window.setInterval(() => {
      getLatestDisasterRecoveryBackupJob()
        .then((response) => {
          if (response?.success) {
            setLatestBackupJob(response.job || null)
          }
        })
        .catch(() => {})
    }, 5000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [latestBackupJob?.id, latestBackupJob?.status])

  useEffect(() => {
    if (!latestBackupJob || !["completed", "failed"].includes(latestBackupJob.status)) {
      return
    }

    loadSmbBackupScheduleStatus()
  }, [latestBackupJob?.id, latestBackupJob?.status])

  // Load LLM priority list
  const loadLLMPriorityList = async () => {
    try {
      console.log('Loading LLM priority list...');
      const response = await getLLMPriorityList();

      if (response.success && response.priorityList) {
        console.log('LLM priority list loaded:', response.priorityList);
        setLlmPriorityList(response.priorityList);
      }
    } catch (error) {
      console.error('Failed to load LLM priority list:', error);
      // Use default priority list on error
      setLlmPriorityList(['local', 'codex', 'openai', 'anthropic']);
    }
  };

  const loadLatestRestoreJob = async () => {
    try {
      const response = await getLatestDisasterRecoveryRestoreJob()
      if (response?.success) {
        setLatestRestoreJob(response.job || null)
      }
    } catch (error) {
      console.error("Failed to load latest restore job:", error)
      setLatestRestoreJob(null)
    }
  }

  const loadLatestBackupJob = async () => {
    try {
      const response = await getLatestDisasterRecoveryBackupJob()
      if (response?.success) {
        setLatestBackupJob(response.job || null)
      }
    } catch (error) {
      console.error("Failed to load latest backup job:", error)
      setLatestBackupJob(null)
    }
  }

  const loadSmbBackupScheduleStatus = async () => {
    try {
      const response = await getSmbBackupScheduleStatus()
      setSmbBackupScheduleStatus(response)
      setValue("smbBackupScheduleNextRunAt", response.schedule?.nextRunAt || "")
      setValue("smbBackupScheduleLastTriggeredAt", response.schedule?.lastTriggeredAt || "")
      setValue("smbBackupScheduleLastCompletedAt", response.schedule?.lastCompletedAt || "")
      setValue("smbBackupScheduleLastStatus", response.schedule?.lastStatus || "")
      setValue("smbBackupScheduleLastError", response.schedule?.lastError || "")
      return response
    } catch (error) {
      console.error("Failed to load SMB backup schedule status:", error)
      setSmbBackupScheduleStatus(null)
      return null
    }
  }

  const loadInsteonRuntimeStatus = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    setLoadingInsteonRuntimeStatus(true)
    try {
      const status = await getInsteonStatus()
      setInsteonRuntimeStatus(status || {})
      return status || {}
    } catch (error: any) {
      console.error("Failed to load INSTEON runtime status:", error)
      if (!quiet) {
        toast({
          title: "PLM status unavailable",
          description: error?.message || "Unable to load INSTEON runtime status.",
          variant: "destructive"
        })
      }
      return null
    } finally {
      setLoadingInsteonRuntimeStatus(false)
    }
  }

  const loadAlexaSummary = async () => {
    setLoadingAlexaSummary(true)
    try {
      const response = await getAlexaSummary()
      if (response.success && response.summary) {
        setAlexaSummary(response.summary)
        setAlexaBrokerBaseUrl((current) => current || response.summary?.brokerBaseUrl || "")
      }
    } catch (error) {
      console.error('Failed to load Alexa summary:', error)
      setAlexaSummary(null)
    } finally {
      setLoadingAlexaSummary(false)
    }
  }

  useEffect(() => {
    loadAlexaProfileOptions()
  }, [])

  useEffect(() => {
    const voiceUsers = Array.isArray(alexaSummary?.voiceUsers) ? alexaSummary.voiceUsers : []
    if (voiceUsers.length === 0) {
      setAlexaVoiceUserDrafts({})
      return
    }

    setAlexaVoiceUserDrafts((current) => {
      const next = { ...current }
      const activeIds = new Set<string>()

      voiceUsers.forEach((voiceUser: any) => {
        const voiceUserId = String(voiceUser?._id || "")
        if (!voiceUserId) {
          return
        }

        activeIds.add(voiceUserId)
        if (!next[voiceUserId]) {
          next[voiceUserId] = {
            label: String(voiceUser?.label || ""),
            status: String(voiceUser?.status || "unmapped"),
            responseMode: String(voiceUser?.responseMode || "inherit"),
            userProfileId: String(voiceUser?.userProfileId?._id || voiceUser?.userProfileId || "")
          }
        }
      })

      Object.keys(next).forEach((voiceUserId) => {
        if (!activeIds.has(voiceUserId)) {
          delete next[voiceUserId]
        }
      })

      return next
    })
  }, [alexaSummary?.voiceUsers])

  const loadAlexaProfileOptions = async () => {
    try {
      const response = await getUserProfiles()
      if (response?.success) {
        setAlexaProfileOptions(Array.isArray(response.profiles) ? response.profiles : [])
      }
    } catch (error) {
      console.error('Failed to load Alexa profile options:', error)
      setAlexaProfileOptions([])
    }
  }

  // Load SmartThings integration status
  const loadSmartThingsStatus = async () => {
    try {
      console.log('Loading SmartThings integration status...');
      const response = await getSmartThingsStatus();

      if (response.success && response.integration) {
        console.log('SmartThings status loaded:', response.integration);
        const integration = response.integration;
        setSmartthingsStatus(integration);

        const nextSthm = integration.sthm || {};
        setSthmConfig({
          armAwayDeviceId: nextSthm.armAwayDeviceId || "",
          armStayDeviceId: nextSthm.armStayDeviceId || "",
          disarmDeviceId: nextSthm.disarmDeviceId || "",
          silenceDeviceId: nextSthm.silenceDeviceId || "",
          locationId: nextSthm.locationId || ""
        });

        if (Array.isArray(integration.connectedDevices)) {
          setSmartThingsDevices(integration.connectedDevices);
        } else if (!integration.isConnected) {
          setSmartThingsDevices([]);
        }

        if (integration.isConnected) {
          fetchSmartThingsDevices({
            integration,
            fallbackDevices: Array.isArray(integration.connectedDevices) ? integration.connectedDevices : [],
            showToast: false
          });
        }
      }
    } catch (error) {
      console.error('Failed to load SmartThings status:', error);
      // Set default unconfigured state when loading fails
      setSmartthingsStatus({
        isConfigured: false,
        isConnected: false,
        clientId: '',
        clientSecret: '',
        redirectUri: '',
        deviceCount: 0
      });
      setSthmConfig({
        armAwayDeviceId: "",
        armStayDeviceId: "",
        disarmDeviceId: "",
        silenceDeviceId: "",
        locationId: ""
      });
      setSmartThingsDevices([]);
      // Don't show error toast for status loading as it's not critical
    }
  };

  const loadEcobeeStatus = async () => {
    try {
      console.log('Loading Ecobee integration status...')
      const response = await getEcobeeStatus()

      if (response.success && response.integration) {
        const integration = response.integration
        setEcobeeStatus(integration)
        setEcobeeConfig({
          clientId: integration.clientId || "",
          redirectUri: integration.redirectUri || ""
        })
        setEcobeeAuthMode(integration.authMode === "appKey" ? "appKey" : "web")
        setEcobeeWebCredentials((prev) => ({
          ...prev,
          username: integration.username || prev.username || "",
          password: "",
          mfaCode: integration.pendingMfaRequired ? prev.mfaCode : ""
        }))

        if (integration.isConnected) {
          fetchEcobeeDevices({
            integration,
            forceRefresh: false,
            showToast: false
          })
        } else {
          setEcobeeDevices([])
        }
      }
    } catch (error) {
      console.error('Failed to load Ecobee status:', error)
      setEcobeeStatus({
        isConfigured: false,
        isConnected: false,
        clientId: '',
        redirectUri: '',
        connectedDevices: []
      })
      setEcobeeDevices([])
    }
  }

  const loadHarmonyStatus = async () => {
    setLoadingHarmonyStatus(true)
    try {
      const response = await getHarmonyStatus(5000)
      if (response.success) {
        setHarmonyStatus(response)
      }
    } catch (error) {
      console.error('Failed to load Harmony status:', error)
      setHarmonyStatus(null)
    } finally {
      setLoadingHarmonyStatus(false)
    }
  }

  const loadHarmonyHubs = async (options: { includeCommands?: boolean; showToast?: boolean } = {}) => {
    const { includeCommands = false, showToast = false } = options
    setLoadingHarmonyHubs(true)
    try {
      const response = await getHarmonyHubs({ includeCommands, timeoutMs: 5000 })
      if (response.success) {
        const hubs = Array.isArray(response.hubs) ? response.hubs : []
        setHarmonyHubs(hubs)
        if (showToast) {
          toast({
            title: "Harmony Hub list refreshed",
            description: `Loaded ${hubs.length} hub${hubs.length === 1 ? "" : "s"}.`
          })
        }
      }
    } catch (error) {
      console.error('Failed to load Harmony hubs:', error)
      if (showToast) {
        toast({
          title: "Failed to load Harmony hubs",
          description: requestFailure(error).message || "Unable to fetch Harmony hub details.",
          variant: "destructive"
        })
      }
    } finally {
      setLoadingHarmonyHubs(false)
    }
  }

  const loadHarmonyOverview = async () => {
    const loadExcludedHarmonyDevices = async () => {
      try {
        const response = await getDevices({ source: "harmony", includeExcludedHarmony: true })
        const devices = Array.isArray(response?.devices) ? response.devices : []
        setExcludedHarmonyDevices(
          devices.filter((device: any) => device?.properties?.harmonyExcludeFromHomeBrain === true)
        )
      } catch (error) {
        console.warn("Failed to load excluded Harmony devices:", error)
        setExcludedHarmonyDevices([])
      }
    }

    await Promise.all([
      loadHarmonyStatus(),
      loadHarmonyHubs({ includeCommands: false }),
      loadExcludedHarmonyDevices()
    ])
  }

  const handleDiscoverHarmony = async () => {
    setDiscoveringHarmony(true)
    try {
      const response = await discoverHarmonyHubs(5000)
      if (response.success) {
        const hubs = Array.isArray(response.hubs) ? response.hubs : []
        setHarmonyHubs(hubs)
        toast({
          title: "Harmony Hub discovery complete",
          description: `Discovered ${response.count ?? hubs.length} hub${(response.count ?? hubs.length) === 1 ? "" : "s"}.`
        })
      }
      await loadHarmonyOverview()
    } catch (error) {
      console.error('Harmony discovery failed:', error)
      toast({
        title: "Harmony discovery failed",
        description: requestFailure(error).message || "Unable to discover Harmony hubs on your network.",
        variant: "destructive"
      })
    } finally {
      setDiscoveringHarmony(false)
    }
  }

  const handleSyncHarmonyState = async () => {
    setSyncingHarmonyState(true)
    try {
      const hubIps = harmonyHubs
        .map((hub: any) => hub?.ip)
        .filter((hubIp: string | undefined) => typeof hubIp === "string" && hubIp.length > 0)
      const response = await syncHarmonyState(hubIps.length > 0 ? hubIps : undefined)
      if (response.success) {
        toast({
          title: "Harmony Hub state refreshed",
          description: `Refreshed ${response.refreshed ?? 0} hub${(response.refreshed ?? 0) === 1 ? "" : "s"}.`
        })
      }
      await loadHarmonyOverview()
    } catch (error) {
      console.error('Harmony state sync failed:', error)
      toast({
        title: "Harmony state sync failed",
        description: requestFailure(error).message || "Unable to refresh Harmony hub activity state.",
        variant: "destructive"
      })
    } finally {
      setSyncingHarmonyState(false)
    }
  }

  const handleSyncHarmonyDevices = async () => {
    setSyncingHarmony(true)
    try {
      const response = await syncHarmonyDevices(6000)
      if (response.success) {
        const deduped = response.deduped ?? 0
        toast({
          title: "Harmony devices synced",
          description: `${response.created ?? 0} created, ${response.updated ?? 0} updated, ${response.removed ?? 0} removed, ${deduped} deduped.`
        })
      }
      await loadHarmonyOverview()
    } catch (error) {
      console.error('Harmony Hub device sync failed:', error)
      toast({
        title: "Harmony Hub sync failed",
        description: requestFailure(error).message || "Unable to sync Harmony Hub activities into activity devices.",
        variant: "destructive"
      })
    } finally {
      setSyncingHarmony(false)
    }
  }

  const handleHarmonyQuickActivityStart = async (hubIp: string, activityId: string) => {
    const key = `${hubIp}:${activityId}`
    setHarmonyQuickActionKey(key)
    try {
      const response = await startHarmonyActivity(hubIp, activityId)
      if (response.success) {
        toast({
          title: "Harmony activity started",
          description: `Started activity ${activityId} on ${hubIp}.`
        })
      }
      await loadHarmonyOverview()
    } catch (error) {
      console.error('Failed to start Harmony activity:', error)
      toast({
        title: "Failed to start activity",
        description: requestFailure(error).message || "Unable to start Harmony activity.",
        variant: "destructive"
      })
    } finally {
      setHarmonyQuickActionKey("")
    }
  }

  const handleHarmonyQuickOff = async (hubIp: string) => {
    const key = `${hubIp}:off`
    setHarmonyQuickActionKey(key)
    try {
      const response = await turnOffHarmonyHub(hubIp)
      if (response.success) {
        toast({
          title: "Harmony hub turned off",
          description: `Powered off active activity on ${hubIp}.`
        })
      }
      await loadHarmonyOverview()
    } catch (error) {
      console.error('Failed to turn off Harmony hub:', error)
      toast({
        title: "Failed to turn off hub",
        description: requestFailure(error).message || "Unable to power off Harmony activity.",
        variant: "destructive"
      })
    } finally {
      setHarmonyQuickActionKey("")
    }
  }

  const handleRestoreExcludedHarmonyDevice = async (deviceId: string, deviceName: string) => {
    setRestoringHarmonyDeviceId(deviceId)
    try {
      await updateDevice(deviceId, {
        properties: {
          harmonyExcludeFromHomeBrain: false
        }
      })
      toast({
        title: "Harmony device restored",
        description: `${deviceName} is visible in normal HomeBrain device lists again.`
      })
      await loadHarmonyOverview()
    } catch (error) {
      console.error("Failed to restore excluded Harmony device:", error)
      toast({
        title: "Failed to restore Harmony device",
        description: error instanceof Error ? error.message : "Unable to restore the excluded Harmony device.",
        variant: "destructive"
      })
    } finally {
      setRestoringHarmonyDeviceId("")
    }
  }

  // Handle OAuth callback from URL parameters
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const smartthingsResult = urlParams.get('smartthings');
    const ecobeeResult = urlParams.get('ecobee');
    const message = urlParams.get('message');
    let handledOAuthCallback = false

    if (smartthingsResult === 'success') {
      toast({
        title: "SmartThings Connected",
        description: "SmartThings integration has been successfully configured!"
      });
      // Reload status and settings after successful OAuth
      loadSmartThingsStatus();
      handledOAuthCallback = true
    } else if (smartthingsResult === 'error') {
      toast({
        title: "SmartThings Connection Failed",
        description: message || "Failed to connect SmartThings integration",
        variant: "destructive"
      });
      handledOAuthCallback = true
    }

    if (ecobeeResult === 'success') {
      toast({
        title: "Ecobee Connected",
        description: "Ecobee integration has been successfully configured!"
      })
      loadEcobeeStatus()
      handledOAuthCallback = true
    } else if (ecobeeResult === 'error') {
      toast({
        title: "Ecobee Connection Failed",
        description: message || "Failed to connect Ecobee integration",
        variant: "destructive"
      })
      handledOAuthCallback = true
    }

    if (handledOAuthCallback) {
      window.history.replaceState({}, document.title, window.location.pathname)
    }
  }, [toast]);

  const handleSaveSettings = async (data: any) => {
    setLoading(true)
    try {
      console.log('Saving settings:', data)
      
      // Don't send placeholder values to backend - preserve existing sensitive fields
      const settingsToSave = { ...data };
      if (isMaskedSecretPlaceholder(settingsToSave.elevenlabsApiKey)) {
        delete settingsToSave.elevenlabsApiKey; // Don't update if it's just the placeholder
      }
      if (isMaskedSecretPlaceholder(settingsToSave.lanWhisperApiKey)) {
        delete settingsToSave.lanWhisperApiKey;
      }
      if (isMaskedSecretPlaceholder(settingsToSave.s2ProApiKey)) {
        delete settingsToSave.s2ProApiKey;
      }
      if (isMaskedSecretPlaceholder(settingsToSave.smartthingsToken)) {
        delete settingsToSave.smartthingsToken; // Don't update if it's just the placeholder
      }
      if (isMaskedSecretPlaceholder(settingsToSave.smartthingsClientSecret)) {
        delete settingsToSave.smartthingsClientSecret; // Don't update if it's just the placeholder
      }
      if (isMaskedSecretPlaceholder(settingsToSave.openaiApiKey)) {
        delete settingsToSave.openaiApiKey; // Don't update if it's just the placeholder
      }
      if (isMaskedSecretPlaceholder(settingsToSave.anthropicApiKey)) {
        delete settingsToSave.anthropicApiKey; // Don't update if it's just the placeholder
      }

      delete settingsToSave.localLlmModel
      const securityPinsToSave = normalizeSecurityPinsForSave(settingsToSave.securityPins)
      const visibleSecuritySirenIds = new Set(visibleSecuritySirenCandidates.map(getSecuritySirenSelectionKey).filter(Boolean))
      const shouldFilterSecuritySirens = securitySirenCandidates.length > 0
      const securitySirenOutputsToSave = normalizeSecuritySirenOutputEntries(settingsToSave.securitySirenOutputDeviceIds)
        .filter((deviceId) => !shouldFilterSecuritySirens || visibleSecuritySirenIds.has(deviceId))
        .map((deviceId) => ({ deviceId, enabled: true }))
      const securityMonitoringZonesToSave = normalizeSecurityMonitoringZonesForSave(securityMonitoringSensors)
      if (
        (settingsToSave.securityPinRequireForArm === true || settingsToSave.securityPinRequireForDisarm === true) &&
        !securityPinsToSave.some((pin) => pin.enabled !== false)
      ) {
        throw new Error("Add at least one enabled security PIN before requiring PIN entry.")
      }

      const securitySettingsToSave = {
        enabledPlatforms: {
          homebrain: settingsToSave.securityHomeBrainEnabled !== false,
          smartthings: settingsToSave.securitySmartThingsEnabled !== false
        },
        exitDelaySeconds: Math.max(
          0,
          Math.min(300, Number(settingsToSave.securityArmAwayExitDelaySeconds ?? 30) || 0)
        ),
        pinSettings: {
          requireForArm: settingsToSave.securityPinRequireForArm === true,
          requireForDisarm: settingsToSave.securityPinRequireForDisarm === true
        },
        pins: securityPinsToSave,
        zones: securityMonitoringZonesToSave,
        sirenOutputs: securitySirenOutputsToSave
      }
      delete settingsToSave.securityHomeBrainEnabled
      delete settingsToSave.securitySmartThingsEnabled
      delete settingsToSave.securityArmAwayExitDelaySeconds
      delete settingsToSave.securityPinRequireForArm
      delete settingsToSave.securityPinRequireForDisarm
      delete settingsToSave.securityPins
      delete settingsToSave.securitySirenOutputDeviceIds
      delete settingsToSave.deviceRestartScheduleNextRunAt
      delete settingsToSave.deviceRestartScheduleLastTriggeredAt
      delete settingsToSave.smbBackupScheduleNextRunAt
      delete settingsToSave.smbBackupScheduleLastTriggeredAt
      delete settingsToSave.smbBackupScheduleLastCompletedAt
      delete settingsToSave.smbBackupScheduleLastStatus
      delete settingsToSave.smbBackupScheduleLastError
      delete settingsToSave.dynamicDnsLastPublicIp
      delete settingsToSave.dynamicDnsLastCheckedAt
      delete settingsToSave.dynamicDnsLastUpdatedAt
      delete settingsToSave.dynamicDnsLastStatus
      delete settingsToSave.dynamicDnsLastError
      settingsToSave.spamFilterLocalLlmModel = settingsToSave.homebrainLocalLlmModel

      const normalizedCodexHome = (settingsToSave.codexHome || "").toString().trim()
      const normalizedCodexHomeProfile = normalizedCodexHome ? "custom" : "local"
      settingsToSave.codexHomeProfile = normalizedCodexHomeProfile
      settingsToSave.codexPath = (settingsToSave.codexPath || "").toString().trim()
      settingsToSave.codexModel = (settingsToSave.codexModel || "").toString().trim()
      settingsToSave.codexEffort = (settingsToSave.codexEffort || DEFAULT_CODEX_EFFORT).toString().trim().toLowerCase()
      settingsToSave.codexHome = normalizedCodexHomeProfile === "custom" ? normalizedCodexHome : ""
      settingsToSave.codexAwsVolumeRoot = ""

      const trimmedIsyPassword = typeof settingsToSave.isyPassword === "string"
        ? settingsToSave.isyPassword.trim()
        : ""
      if (!trimmedIsyPassword || isMaskedSecretPlaceholder(trimmedIsyPassword)) {
        delete settingsToSave.isyPassword // Preserve existing saved password when field is left blank
      } else {
        settingsToSave.isyPassword = trimmedIsyPassword
      }

      const trimmedSmbPassword = typeof settingsToSave.smbBackupPassword === "string"
        ? settingsToSave.smbBackupPassword
        : ""
      if (!trimmedSmbPassword || isMaskedSecretPlaceholder(trimmedSmbPassword)) {
        delete settingsToSave.smbBackupPassword
      } else {
        settingsToSave.smbBackupPassword = trimmedSmbPassword
      }
      const trimmedDynamicDnsSecret = typeof settingsToSave.dynamicDnsAzureClientSecret === "string"
        ? settingsToSave.dynamicDnsAzureClientSecret
        : ""
      if (!trimmedDynamicDnsSecret || isMaskedSecretPlaceholder(trimmedDynamicDnsSecret)) {
        delete settingsToSave.dynamicDnsAzureClientSecret
      } else {
        settingsToSave.dynamicDnsAzureClientSecret = trimmedDynamicDnsSecret
      }
      settingsToSave.smbBackupShareUrl = (settingsToSave.smbBackupShareUrl || "").toString().trim()
      settingsToSave.smbBackupRemoteDirectory = (settingsToSave.smbBackupRemoteDirectory || "").toString().trim()
      settingsToSave.smbBackupUsername = (settingsToSave.smbBackupUsername || "").toString().trim()
      settingsToSave.smbBackupDomain = (settingsToSave.smbBackupDomain || "").toString().trim()
      settingsToSave.smbBackupRetentionCount = Math.max(
        1,
        Math.min(30, Number(settingsToSave.smbBackupRetentionCount ?? 3) || 3)
      )
      settingsToSave.dynamicDnsCheckIntervalSeconds = Math.max(
        60,
        Math.min(3600, Number(settingsToSave.dynamicDnsCheckIntervalSeconds ?? 60) || 60)
      )
      settingsToSave.dynamicDnsAzureTtlSeconds = Math.max(
        30,
        Math.min(86400, Number(settingsToSave.dynamicDnsAzureTtlSeconds ?? 60) || 60)
      )
      settingsToSave.dynamicDnsProvider = "azure"
      settingsToSave.dynamicDnsPublicIpUrl = (settingsToSave.dynamicDnsPublicIpUrl || "").toString().trim()
      settingsToSave.dynamicDnsPrimaryHostname = (settingsToSave.dynamicDnsPrimaryHostname || "").toString().trim()
      settingsToSave.dynamicDnsAzureTenantId = (settingsToSave.dynamicDnsAzureTenantId || "").toString().trim()
      settingsToSave.dynamicDnsAzureClientId = (settingsToSave.dynamicDnsAzureClientId || "").toString().trim()
      settingsToSave.dynamicDnsAzureSubscriptionId = (settingsToSave.dynamicDnsAzureSubscriptionId || "").toString().trim()
      settingsToSave.dynamicDnsAzureResourceGroup = (settingsToSave.dynamicDnsAzureResourceGroup || "").toString().trim()
      settingsToSave.dynamicDnsAzureZoneName = (settingsToSave.dynamicDnsAzureZoneName || "").toString().trim()

      const response = await updateSettings(settingsToSave);
      
      if (response.success) {
        const securityResponse = await updateSecuritySettings(securitySettingsToSave)
        if (securityResponse?.settings) {
          const securityPlatforms = securityResponse.settings.enabledPlatforms || {}
          setValue("securityHomeBrainEnabled", securityPlatforms.homebrain !== false)
          setValue("securitySmartThingsEnabled", securityPlatforms.smartthings !== false)
          setValue(
            "securityArmAwayExitDelaySeconds",
            Math.max(0, Math.min(300, Number(securityResponse.settings.exitDelaySeconds ?? 30) || 0))
          )
          const securityPinSettings = securityResponse.settings.pinSettings || {}
          setValue("securityPinRequireForArm", securityPinSettings.requireForArm === true)
          setValue("securityPinRequireForDisarm", securityPinSettings.requireForDisarm === true)
          setValue("securityPins", normalizeSecurityPinEntries(securityResponse.settings.pins))
          setValue("securitySirenOutputDeviceIds", normalizeSecuritySirenOutputEntries(securityResponse.settings.sirenOutputs))
          loadSecuritySirenCandidates().catch((sirenError: any) => {
            console.warn("Failed to refresh security siren candidates:", sirenError)
          })
        }
        setIsyPasswordConfigured(Boolean(
          response.settings?.isyPassword && String(response.settings.isyPassword).trim()
        ))
        setValue("isyPassword", "")
        setSmbBackupPasswordConfigured(Boolean(response.settings?.smbBackupPasswordConfigured))
        setValue("smbBackupPassword", "")
        setDynamicDnsAzureClientSecretConfigured(Boolean(response.settings?.dynamicDnsAzureClientSecretConfigured))
        setValue("dynamicDnsAzureClientSecret", "")
        try {
          const restartStatus = await getDeviceRestartStatus()
          setDeviceRestartStatus(restartStatus)
          if (restartStatus.schedule?.nextRunAt) {
            setValue("deviceRestartScheduleNextRunAt", restartStatus.schedule.nextRunAt)
          } else {
            setValue("deviceRestartScheduleNextRunAt", "")
          }
          if (restartStatus.schedule?.lastTriggeredAt) {
            setValue("deviceRestartScheduleLastTriggeredAt", restartStatus.schedule.lastTriggeredAt)
          }
        } catch (restartStatusError) {
          console.warn("Failed to refresh device restart status:", restartStatusError)
        }
        await loadSmbBackupScheduleStatus()
        toast({
          title: "Settings Saved",
          description: response.message || "Your settings have been saved successfully"
        })
      }
    } catch (error) {
      console.error('Failed to save settings:', error)
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to save settings",
        variant: "destructive"
      })
    } finally {
      setLoading(false)
    }
  }

  const resolveCandidateEndpoint = (candidate: InsteonSerialPortCandidate | null | undefined) => {
    const stablePath = typeof candidate?.stablePath === "string" ? candidate.stablePath.trim() : ""
    const directPath = typeof candidate?.path === "string" ? candidate.path.trim() : ""
    return stablePath || directPath
  }

  const handleUseDetectedInsteonEndpoint = (candidate: InsteonSerialPortCandidate) => {
    const endpoint = resolveCandidateEndpoint(candidate)
    if (!endpoint) {
      return
    }

    setValue("insteonPort", endpoint, { shouldDirty: true, shouldTouch: true })
    setInsteonPlmTestResult(null)
    setInsteonLinkedStatusResult(null)
    toast({
      title: "PLM endpoint selected",
      description: `Using ${endpoint}`
    })
  }

  const handleScanInsteonPlmEndpoints = async () => {
    setScanningInsteonPorts(true)
    try {
      const response = await getInsteonSerialPorts()
      const ports = Array.isArray(response?.ports) ? response.ports : []
      const serialTransportSupported = response?.serialTransportSupported !== false
      const serialTransportError = typeof response?.serialTransportError === "string"
        ? response.serialTransportError
        : ""
      setInsteonSerialPortCandidates(ports)

      if (ports.length === 0) {
        toast({
          title: "No serial endpoints detected",
          description: "Connect the USB PLM and check USB permissions for the HomeBrain service user.",
          variant: "destructive"
        })
        return
      }

      const bestCandidate = ports.find((port: InsteonSerialPortCandidate) => port?.likelyInsteon) || ports[0]
      const bestEndpoint = resolveCandidateEndpoint(bestCandidate)
      const currentEndpoint = insteonPortValue.trim()

      if (!currentEndpoint && bestEndpoint) {
        setValue("insteonPort", bestEndpoint, { shouldDirty: true, shouldTouch: true })
      }

      const likelyCount = ports.filter((port: InsteonSerialPortCandidate) => Boolean(port?.likelyInsteon)).length
      toast({
        title: "PLM scan complete",
        description: likelyCount > 0
          ? `Found ${ports.length} serial endpoint(s), ${likelyCount} likely INSTEON.`
          : `Found ${ports.length} serial endpoint(s).`
      })

      if (!serialTransportSupported) {
        toast({
          title: "Serial module unavailable",
          description: serialTransportError
            ? `HomeBrain will use local TCP bridge fallback. (${serialTransportError})`
            : "HomeBrain will use local TCP bridge fallback for this endpoint."
        })
      }
    } catch (error: any) {
      console.error("INSTEON serial endpoint scan failed:", error)
      toast({
        title: "PLM scan failed",
        description: error?.message || "Unable to list serial endpoints.",
        variant: "destructive"
      })
    } finally {
      setScanningInsteonPorts(false)
    }
  }

  const handleTestInsteonPlm = async () => {
    const endpoint = insteonPortValue.trim()
    if (!endpoint) {
      toast({
        title: "Endpoint required",
        description: "Enter or scan an INSTEON PLM endpoint first.",
        variant: "destructive"
      })
      return
    }

    setTestingInsteonPlmConnection(true)
    try {
      await updateSettings({ insteonPort: endpoint })
      const result = await testInsteonConnection()
      setInsteonPlmTestResult(result || {})

      if (result?.success) {
        const plmId = result?.plmInfo?.deviceId ? ` PLM ID ${result.plmInfo.deviceId}.` : ""
        toast({
          title: "PLM connection successful",
          description: `${result?.message || "Insteon PLM is reachable."}${plmId}`
        })
      } else {
        toast({
          title: "PLM connection failed",
          description: result?.message || "HomeBrain could not talk to the configured PLM endpoint.",
          variant: "destructive"
        })
      }
    } catch (error: any) {
      console.error("INSTEON PLM test failed:", error)
      const message = error?.message || "Unable to test INSTEON PLM connection."
      setInsteonPlmTestResult({
        success: false,
        connected: false,
        message
      })
      toast({
        title: "PLM connection failed",
        description: message,
        variant: "destructive"
      })
    } finally {
      await loadInsteonRuntimeStatus({ quiet: true })
      setTestingInsteonPlmConnection(false)
    }
  }

  const handleRunInsteonMaintenanceAction = async (
    action: "softReset" | "cancelActive" | "clearQueue" | "pauseRuntime" | "resumeRuntime"
  ) => {
    setRunningInsteonMaintenanceAction(action)
    try {
      let response: any = null
      let title = "INSTEON maintenance complete"

      switch (action) {
        case "softReset":
          response = await softResetInsteonPlm()
          title = "PLM soft reset complete"
          break
        case "cancelActive":
          response = await cancelActiveInsteonPlmCommand()
          title = response?.cancelled ? "Active PLM command cancelled" : "No active PLM command cancelled"
          break
        case "clearQueue":
          response = await clearInsteonPlmQueue()
          title = response?.droppedQueueDepth > 0 ? "PLM queue cleared" : "PLM queue already empty"
          break
        case "pauseRuntime":
          response = await pauseInsteonRuntimeMonitoring()
          title = "Runtime polling paused"
          break
        case "resumeRuntime":
          response = await resumeInsteonRuntimeMonitoring()
          title = "Runtime polling resumed"
          break
      }

      if (response?.status) {
        setInsteonRuntimeStatus(response.status)
      } else {
        await loadInsteonRuntimeStatus({ quiet: true })
      }

      toast({
        title,
        description: response?.message || "INSTEON maintenance action completed."
      })
    } catch (error: any) {
      console.error("INSTEON maintenance action failed:", error)
      toast({
        title: "INSTEON maintenance failed",
        description: error?.message || "Unable to complete the requested PLM maintenance action.",
        variant: "destructive"
      })
    } finally {
      setRunningInsteonMaintenanceAction("")
    }
  }

  const handleQueryInsteonLinkedStatus = async () => {
    const endpoint = insteonPortValue.trim()
    if (!endpoint) {
      toast({
        title: "Endpoint required",
        description: "Enter or scan an INSTEON PLM endpoint first.",
        variant: "destructive"
      })
      return
    }

    setQueryingInsteonLinkedStatus(true)
    setCancellingInsteonLinkedStatusQuery(false)
    setInsteonLinkedStatusRunId(null)
    setInsteonLinkedStatusRunStatus("running")
    setInsteonLinkedStatusRunLogs([])
    setInsteonLinkedStatusResult(null)
    try {
      await updateSettings({ insteonPort: endpoint })
      const startResponse = await startInsteonLinkedStatusRun()
      const runId = startResponse?.runId || startResponse?.run?.id
      if (!runId) {
        throw new Error("Query run started but no run id was returned by the server.")
      }

      setInsteonLinkedStatusRunId(runId)
      if (Array.isArray(startResponse?.run?.logs)) {
        setInsteonLinkedStatusRunLogs(startResponse.run.logs)
      }
      if (startResponse?.run?.status) {
        setInsteonLinkedStatusRunStatus(startResponse.run.status)
      }

      const pollingStartedAt = Date.now()
      const maxPollDurationMs = 1000 * 60 * 60 * 4 // 4 hours
      let consecutivePollFailures = 0

      while (true) {
        if (Date.now() - pollingStartedAt > maxPollDurationMs) {
          throw new Error("Query is still running after 4 hours; polling timed out. You can refresh and continue monitoring with the same run id.")
        }

        try {
          const statusResponse = await getInsteonLinkedStatusRun(runId)
          const run = statusResponse?.run
          if (!run) {
            throw new Error("Query run status response did not include a run snapshot.")
          }

          consecutivePollFailures = 0
          setInsteonLinkedStatusRunStatus(run.status || null)
          setInsteonLinkedStatusRunLogs(Array.isArray(run.logs) ? run.logs : [])

          const isTerminal = run.status === "completed"
            || run.status === "failed"
            || run.status === "cancelled"

          if (isTerminal) {
            if (run.result) {
              setInsteonLinkedStatusResult(run.result)
            }

            if (run.status === "completed" && run.result) {
              const result = run.result
              const linkedCount = result?.summary?.linkedDevices ?? (Array.isArray(result?.devices) ? result.devices.length : 0)
              const reachable = result?.summary?.reachable ?? 0
              const unreachable = result?.summary?.unreachable ?? 0

              toast({
                title: "PLM query complete",
                description: `Checked ${linkedCount} linked device${linkedCount === 1 ? "" : "s"} (${reachable} reachable, ${unreachable} unreachable).`
              })
            } else if (run.status === "cancelled") {
              toast({
                title: "PLM query cancelled",
                description: run.error || "Linked-device query was cancelled."
              })
            } else if (run.status === "failed") {
              throw new Error(run.error || "Linked-device query failed.")
            }

            break
          }
        } catch (pollError: any) {
          consecutivePollFailures += 1
          if (consecutivePollFailures >= 5) {
            throw new Error(pollError?.message || "Failed to poll linked-device query log updates.")
          }
        }

        await sleep(1000)
      }
    } catch (error: any) {
      const message = error?.message || "Unable to query linked devices from PLM."
      setInsteonLinkedStatusResult({
        success: false,
        message,
        summary: {
          linkedDevices: 0,
          reachable: 0,
          unreachable: 0,
          statusKnown: 0,
          statusUnknown: 0
        },
        devices: []
      })
      toast({
        title: "PLM query failed",
        description: message,
        variant: "destructive"
      })
    } finally {
      await loadInsteonRuntimeStatus({ quiet: true })
      setQueryingInsteonLinkedStatus(false)
      setCancellingInsteonLinkedStatusQuery(false)
    }
  }

  const handleCancelInsteonLinkedStatusQuery = async () => {
    if (!insteonLinkedStatusRunId || !queryingInsteonLinkedStatus) {
      return
    }

    setCancellingInsteonLinkedStatusQuery(true)
    try {
      const response = await cancelInsteonLinkedStatusRun(insteonLinkedStatusRunId)
      if (response?.run?.status) {
        setInsteonLinkedStatusRunStatus(response.run.status)
      }
      if (Array.isArray(response?.run?.logs)) {
        setInsteonLinkedStatusRunLogs(response.run.logs)
      }
      toast({
        title: "Cancel requested",
        description: response?.message || "Waiting for the current device operation to finish."
      })
    } catch (error: any) {
      toast({
        title: "Cancel request failed",
        description: error?.message || "Unable to request cancellation for linked-device query.",
        variant: "destructive"
      })
    } finally {
      await loadInsteonRuntimeStatus({ quiet: true })
      setCancellingInsteonLinkedStatusQuery(false)
    }
  }

  const handleStartInsteonRelink = async () => {
    const endpoint = insteonPortValue.trim()
    if (!endpoint) {
      toast({
        title: "Endpoint required",
        description: "Enter or scan an INSTEON PLM endpoint first.",
        variant: "destructive"
      })
      return
    }

    const confirmed = window.confirm(
      "Re-link ALL INSTEON devices to this PLM?\n\nThis rebuilds the PLM's all-link database (needed after it was lost/emptied) and can take several minutes. Devices should be powered on and reachable. You can cancel at any time."
    )
    if (!confirmed) {
      return
    }

    setRelinkingInsteon(true)
    setCancellingInsteonRelink(false)
    setInsteonRelinkRunId(null)
    setInsteonRelinkRunStatus("running")
    setInsteonRelinkRunLogs([])
    try {
      await updateSettings({ insteonPort: endpoint })
      const startResponse = await startInsteonRelinkRun()
      const runId = startResponse?.runId || startResponse?.run?.id
      if (!runId) {
        throw new Error("Re-link run started but no run id was returned by the server.")
      }

      setInsteonRelinkRunId(runId)
      if (Array.isArray(startResponse?.run?.logs)) {
        setInsteonRelinkRunLogs(startResponse.run.logs)
      }
      if (startResponse?.run?.status) {
        setInsteonRelinkRunStatus(startResponse.run.status)
      }

      const pollingStartedAt = Date.now()
      const maxPollDurationMs = 1000 * 60 * 60 * 4 // 4 hours
      let consecutivePollFailures = 0

      while (true) {
        if (Date.now() - pollingStartedAt > maxPollDurationMs) {
          throw new Error("Re-link is still running after 4 hours; polling timed out. You can refresh and continue monitoring with the same run id.")
        }

        try {
          const statusResponse = await getInsteonRelinkRun(runId)
          const run = statusResponse?.run
          if (!run) {
            throw new Error("Re-link run status response did not include a run snapshot.")
          }

          consecutivePollFailures = 0
          setInsteonRelinkRunStatus(run.status || null)
          setInsteonRelinkRunLogs(Array.isArray(run.logs) ? run.logs : [])

          const isTerminal = run.status === "completed"
            || run.status === "failed"
            || run.status === "cancelled"

          if (isTerminal) {
            if (run.status === "completed" && run.result) {
              const summary = run.result.summary || {}
              toast({
                title: "Re-link complete",
                description: `Linked ${summary.linked ?? 0} of ${summary.total ?? 0} device${(summary.total ?? 0) === 1 ? "" : "s"} (${summary.responderOnly ?? 0} responder-only, ${summary.failed ?? 0} failed).`
              })
            } else if (run.status === "cancelled") {
              toast({
                title: "Re-link cancelled",
                description: run.error || "Re-link was cancelled."
              })
            } else if (run.status === "failed") {
              throw new Error(run.error || "Re-link failed.")
            }

            break
          }
        } catch (pollError: any) {
          consecutivePollFailures += 1
          if (consecutivePollFailures >= 5) {
            throw new Error(pollError?.message || "Failed to poll re-link progress updates.")
          }
        }

        await sleep(1000)
      }
    } catch (error: any) {
      toast({
        title: "Re-link failed",
        description: error?.message || "Unable to re-link INSTEON devices.",
        variant: "destructive"
      })
    } finally {
      await loadInsteonRuntimeStatus({ quiet: true })
      setRelinkingInsteon(false)
      setCancellingInsteonRelink(false)
    }
  }

  const handleCancelInsteonRelink = async () => {
    if (!insteonRelinkRunId || !relinkingInsteon) {
      return
    }

    setCancellingInsteonRelink(true)
    try {
      const response = await cancelInsteonRelinkRun(insteonRelinkRunId)
      if (response?.run?.status) {
        setInsteonRelinkRunStatus(response.run.status)
      }
      if (Array.isArray(response?.run?.logs)) {
        setInsteonRelinkRunLogs(response.run.logs)
      }
      toast({
        title: "Cancel requested",
        description: response?.message || "Waiting for the current device operation to finish."
      })
    } catch (error: any) {
      toast({
        title: "Cancel request failed",
        description: error?.message || "Unable to request cancellation for the re-link run.",
        variant: "destructive"
      })
    } finally {
      setCancellingInsteonRelink(false)
    }
  }

  const handleCopyInsteonRelinkLogs = async () => {
    if (insteonRelinkRunLogs.length === 0) {
      toast({
        title: "No logs to copy",
        description: "Start a re-link first or wait for log output.",
        variant: "destructive"
      })
      return
    }

    try {
      const text = insteonRelinkRunLogs
        .map((entry) => `[${entry?.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : "--:--:--"}]${entry?.stage ? ` [${entry.stage}]` : ""} ${entry?.message || ""}`)
        .join("\n")
      const copied = await copyTextToClipboard(text)
      if (!copied) {
        throw new Error("Clipboard unavailable")
      }
      toast({
        title: "Re-link log copied",
        description: `Copied ${insteonRelinkRunLogs.length} log line${insteonRelinkRunLogs.length === 1 ? "" : "s"} to clipboard.`
      })
    } catch (error: any) {
      toast({
        title: "Copy failed",
        description: error?.message || "Unable to copy re-link logs.",
        variant: "destructive"
      })
    }
  }

  const buildIsyConnectionPayload = (options: { persistConnection?: boolean } = {}) => {
    const parsedPort = Number(isyPortValue)
    const normalizedPassword = isyPasswordValue.trim()

    const payload: Record<string, any> = {
      ...(isyHostValue.trim() ? { isyHost: isyHostValue.trim() } : {}),
      ...(Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? { isyPort: parsedPort } : {}),
      ...(isyUsernameValue.trim() ? { isyUsername: isyUsernameValue.trim() } : {}),
      isyUseHttps: isyUseHttpsValue,
      isyIgnoreTlsErrors: isyIgnoreTlsErrorsValue
    }

    if (normalizedPassword) {
      payload.isyPassword = normalizedPassword
    }

    if (options.persistConnection) {
      payload.persistConnection = true
    }

    return payload
  }

  const handleTestIsyConnection = async () => {
    if (!isyHostValue.trim() || !isyUsernameValue.trim()) {
      toast({
        title: "ISY host and username required",
        description: "Enter ISY host and username before testing connection.",
        variant: "destructive"
      })
      return
    }

    setTestingIsyConnection(true)
    try {
      const response = await testInsteonISYConnection(buildIsyConnectionPayload({ persistConnection: true }))
      setIsyTestResult(response)
      toast({
        title: "ISY connection successful",
        description: response?.message || "HomeBrain can reach your ISY controller."
      })
    } catch (error: any) {
      const message = error?.message || "Failed to connect to ISY."
      setIsyTestResult({
        success: false,
        message
      })
      toast({
        title: "ISY connection failed",
        description: message,
        variant: "destructive"
      })
    } finally {
      setTestingIsyConnection(false)
    }
  }

  const handleExtractIsyData = async () => {
    setExtractingIsyData(true)
    try {
      const response = await extractInsteonISYData(buildIsyConnectionPayload({ persistConnection: true }))
      setIsyExtractionResult(response?.extraction || null)
      const counts = response?.extraction?.counts || {}
      toast({
        title: "ISY extraction complete",
        description: `Found ${counts.uniqueDeviceIds ?? 0} devices, ${counts.topologyScenes ?? 0} scenes, ${counts.programs ?? 0} programs.`
      })
    } catch (error: any) {
      const message = error?.message || "ISY extraction failed."
      toast({
        title: "ISY extraction failed",
        description: message,
        variant: "destructive"
      })
    } finally {
      setExtractingIsyData(false)
    }
  }

  const validateIsyMigrationSelection = () => {
    if (!isyMigrationOptions.importDevices && !isyMigrationOptions.importTopology && !isyMigrationOptions.importPrograms) {
      toast({
        title: "Nothing selected to migrate",
        description: "Enable at least one migration option before running preview or apply.",
        variant: "destructive"
      })
      return false
    }
    return true
  }

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  const formatIsyRunStatusLabel = (status: string | null | undefined) => {
    switch ((status || "").toLowerCase()) {
      case "running":
        return "Running"
      case "completed":
        return "Completed"
      case "completed_with_errors":
        return "Completed With Errors"
      case "cancelled":
        return "Cancelled"
      case "failed":
        return "Failed"
      default:
        return status || "Unknown"
    }
  }

  const formatIsyMigrationLogLine = (entry: InsteonIsySyncRunLogEntry) => {
    const timestampText = entry?.timestamp
      ? new Date(entry.timestamp).toLocaleTimeString()
      : "--:--:--"
    const stageText = entry?.stage ? `[${entry.stage}] ` : ""
    return `[${timestampText}] ${stageText}${entry?.message || "No message"}`
  }

  const formatLinkedStatusRunStatusLabel = (status: string | null | undefined) => {
    switch ((status || "").toLowerCase()) {
      case "running":
        return "Running"
      case "completed":
        return "Completed"
      case "cancelled":
        return "Cancelled"
      case "failed":
        return "Failed"
      default:
        return status || "Unknown"
    }
  }

  const formatInsteonSyncRunStatusLabel = (status: string | null | undefined) => {
    switch ((status || "").toLowerCase()) {
      case "running":
        return "Running"
      case "completed":
        return "Completed"
      case "completed_with_errors":
        return "Completed With Errors"
      case "cancelled":
        return "Cancelled"
      case "failed":
        return "Failed"
      default:
        return status || "Unknown"
    }
  }

  const formatLinkedStatusLogLine = (entry: InsteonIsySyncRunLogEntry) => {
    const timestampText = entry?.timestamp
      ? new Date(entry.timestamp).toLocaleTimeString()
      : "--:--:--"
    const stageText = entry?.stage ? `[${entry.stage}] ` : ""
    return `[${timestampText}] ${stageText}${entry?.message || "No message"}`
  }

  const formatInsteonSyncLogLine = (entry: InsteonIsySyncRunLogEntry) => {
    const timestampText = entry?.timestamp
      ? new Date(entry.timestamp).toLocaleTimeString()
      : "--:--:--"
    const stageText = entry?.stage ? `[${entry.stage}] ` : ""
    return `[${timestampText}] ${stageText}${entry?.message || "No message"}`
  }

  const buildIsyMigrationLogText = () => {
    const headerLines = [
      `Status: ${formatIsyRunStatusLabel(isyMigrationRunStatus)}`,
      `Run ID: ${isyMigrationRunId || "unknown"}`,
      `Generated: ${new Date().toISOString()}`
    ]

    const logLines = isyMigrationRunLogs.length > 0
      ? isyMigrationRunLogs.map((entry) => formatIsyMigrationLogLine(entry))
      : ["(no log entries)"]

    return [...headerLines, "", ...logLines].join("\n")
  }

  const buildLinkedStatusLogText = () => {
    const headerLines = [
      `Status: ${formatLinkedStatusRunStatusLabel(insteonLinkedStatusRunStatus)}`,
      `Run ID: ${insteonLinkedStatusRunId || "unknown"}`,
      `Generated: ${new Date().toISOString()}`
    ]

    const logLines = insteonLinkedStatusRunLogs.length > 0
      ? insteonLinkedStatusRunLogs.map((entry) => formatLinkedStatusLogLine(entry))
      : ["(no log entries)"]

    return [...headerLines, "", ...logLines].join("\n")
  }

  const buildInsteonSyncLogText = () => {
    const headerLines = [
      `Status: ${formatInsteonSyncRunStatusLabel(insteonSyncRunStatus)}`,
      `Run ID: ${insteonSyncRunId || "unknown"}`,
      `Generated: ${new Date().toISOString()}`
    ]

    const logLines = insteonSyncRunLogs.length > 0
      ? insteonSyncRunLogs.map((entry) => formatInsteonSyncLogLine(entry))
      : ["(no log entries)"]

    return [...headerLines, "", ...logLines].join("\n")
  }

  const copyTextToClipboard = async (text: string) => {
    if (!text) {
      return false
    }

    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }

    const textarea = document.createElement("textarea")
    textarea.value = text
    textarea.style.position = "fixed"
    textarea.style.opacity = "0"
    textarea.style.left = "-9999px"
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()

    try {
      const copied = document.execCommand("copy")
      document.body.removeChild(textarea)
      return copied
    } catch (error) {
      document.body.removeChild(textarea)
      return false
    }
  }

  const handleCopyIsyMigrationLogs = async () => {
    if (isyMigrationRunLogs.length === 0) {
      toast({
        title: "No logs to copy",
        description: "Run a migration first or wait for log output.",
        variant: "destructive"
      })
      return
    }

    try {
      const copied = await copyTextToClipboard(buildIsyMigrationLogText())
      if (!copied) {
        throw new Error("Clipboard unavailable")
      }

      toast({
        title: "Migration log copied",
        description: `Copied ${isyMigrationRunLogs.length} log line${isyMigrationRunLogs.length === 1 ? "" : "s"} to clipboard.`
      })
    } catch (error: any) {
      toast({
        title: "Copy failed",
        description: error?.message || "Unable to copy migration logs.",
        variant: "destructive"
      })
    }
  }

  const handleCopyInsteonLinkedStatusLogs = async () => {
    if (insteonLinkedStatusRunLogs.length === 0) {
      toast({
        title: "No logs to copy",
        description: "Run a query first or wait for log output.",
        variant: "destructive"
      })
      return
    }

    try {
      const copied = await copyTextToClipboard(buildLinkedStatusLogText())
      if (!copied) {
        throw new Error("Clipboard unavailable")
      }

      toast({
        title: "Query log copied",
        description: `Copied ${insteonLinkedStatusRunLogs.length} log line${insteonLinkedStatusRunLogs.length === 1 ? "" : "s"} to clipboard.`
      })
    } catch (error: any) {
      toast({
        title: "Copy failed",
        description: error?.message || "Unable to copy query logs.",
        variant: "destructive"
      })
    }
  }

  const handleCopyInsteonSyncLogs = async () => {
    if (insteonSyncRunLogs.length === 0) {
      toast({
        title: "No logs to copy",
        description: "Run an INSTEON sync first or wait for log output.",
        variant: "destructive"
      })
      return
    }

    try {
      const copied = await copyTextToClipboard(buildInsteonSyncLogText())
      if (!copied) {
        throw new Error("Clipboard unavailable")
      }

      toast({
        title: "Sync log copied",
        description: `Copied ${insteonSyncRunLogs.length} log line${insteonSyncRunLogs.length === 1 ? "" : "s"} to clipboard.`
      })
    } catch (error: any) {
      toast({
        title: "Copy failed",
        description: error?.message || "Unable to copy sync logs.",
        variant: "destructive"
      })
    }
  }

  const handlePreviewIsyMigration = async () => {
    if (!validateIsyMigrationSelection()) {
      return
    }

    setPreviewingIsyMigration(true)
    try {
      const response = await syncInsteonFromISY({
        ...buildIsyConnectionPayload({ persistConnection: true }),
        dryRun: true,
        importDevices: isyMigrationOptions.importDevices,
        importTopology: isyMigrationOptions.importTopology,
        importPrograms: isyMigrationOptions.importPrograms,
        enableProgramWorkflows: isyMigrationOptions.enableProgramWorkflows,
        continueOnError: isyMigrationOptions.continueOnError,
        linkMode: isyMigrationOptions.linkMode
      })
      setIsyMigrationResult(response)
      toast({
        title: "Migration preview complete",
        description: response?.message || "Dry run finished. Review results below before applying."
      })
    } catch (error: any) {
      const message = error?.message || "ISY dry run failed."
      toast({
        title: "Migration preview failed",
        description: message,
        variant: "destructive"
      })
    } finally {
      setPreviewingIsyMigration(false)
    }
  }

  const handleRunIsyMigration = async () => {
    if (!validateIsyMigrationSelection()) {
      return
    }

    const selectedScopes: string[] = []
    if (isyMigrationOptions.importDevices) selectedScopes.push("devices")
    if (isyMigrationOptions.importTopology) selectedScopes.push("topology/scenes")
    if (isyMigrationOptions.importPrograms) selectedScopes.push("programs")
    const scopeSummary = selectedScopes.length > 0 ? selectedScopes.join(", ") : "none"

    const confirmationText = [
      "Run ISY migration now with the current settings?",
      `Scopes: ${scopeSummary}.`,
      `Imported workflows enabled: ${isyMigrationOptions.enableProgramWorkflows ? "yes" : "no"}.`,
      `Continue on error: ${isyMigrationOptions.continueOnError ? "yes" : "no"}.`,
      `Device link mode: ${isyMigrationOptions.linkMode}.`,
      "This writes links/scenes to the connected USB PLM."
    ].join("\n")

    if (!window.confirm(confirmationText)) {
      return
    }

    setRunningIsyMigration(true)
    setCancellingIsyMigration(false)
    setIsyMigrationCancelRequested(false)
    setIsyMigrationRunId(null)
    setIsyMigrationRunStatus("running")
    setIsyMigrationRunLogs([])
    try {
      const startResponse = await startInsteonIsySyncRun({
        ...buildIsyConnectionPayload({ persistConnection: true }),
        dryRun: false,
        importDevices: isyMigrationOptions.importDevices,
        importTopology: isyMigrationOptions.importTopology,
        importPrograms: isyMigrationOptions.importPrograms,
        enableProgramWorkflows: isyMigrationOptions.enableProgramWorkflows,
        continueOnError: isyMigrationOptions.continueOnError,
        linkMode: isyMigrationOptions.linkMode
      })

      const runId = startResponse?.runId || startResponse?.run?.id
      if (!runId) {
        throw new Error("Migration run started but no run id was returned by the server.")
      }

      setIsyMigrationRunId(runId)
      if (Array.isArray(startResponse?.run?.logs)) {
        setIsyMigrationRunLogs(startResponse.run.logs)
      }
      if (startResponse?.run?.status) {
        setIsyMigrationRunStatus(startResponse.run.status)
      }
      setIsyMigrationCancelRequested(startResponse?.run?.cancelRequested === true)

      const pollingStartedAt = Date.now()
      const maxPollDurationMs = 1000 * 60 * 60 * 4 // 4 hours
      let consecutivePollFailures = 0

      while (true) {
        if (Date.now() - pollingStartedAt > maxPollDurationMs) {
          throw new Error("Migration is still running after 4 hours; polling timed out. You can refresh and continue monitoring with the same run id.")
        }

        try {
          const statusResponse = await getInsteonIsySyncRun(runId)
          const run = statusResponse?.run
          if (!run) {
            throw new Error("Migration run status response did not include a run snapshot.")
          }

          consecutivePollFailures = 0
          setIsyMigrationRunStatus(run.status || null)
          setIsyMigrationRunLogs(Array.isArray(run.logs) ? run.logs : [])
          setIsyMigrationCancelRequested(run.cancelRequested === true)

          const isTerminal = run.status === "completed"
            || run.status === "completed_with_errors"
            || run.status === "cancelled"
            || run.status === "failed"

          if (isTerminal) {
            if (run.result) {
              setIsyMigrationResult(run.result)
            }

            if (run.status === "cancelled") {
              toast({
                title: "ISY migration cancelled",
                description: run.error || "Migration run was cancelled."
              })
            } else if (run.status === "failed") {
              toast({
                title: "ISY migration failed",
                description: run.error || "Migration run failed.",
                variant: "destructive"
              })
            } else {
              const result = run.result || {}
              toast({
                title: result?.success ? "ISY migration completed" : "ISY migration completed with errors",
                description: result?.message || "Migration run finished. Review the summary and log below.",
                variant: result?.success ? "default" : "destructive"
              })
            }

            break
          }
        } catch (pollError: any) {
          consecutivePollFailures += 1
          if (consecutivePollFailures >= 5) {
            throw new Error(pollError?.message || "Failed to poll migration log updates.")
          }
        }

        await sleep(1000)
      }
    } catch (error: any) {
      const message = error?.message || "ISY migration failed."
      toast({
        title: "ISY migration failed",
        description: message,
        variant: "destructive"
      })
    } finally {
      setRunningIsyMigration(false)
      setCancellingIsyMigration(false)
      setIsyMigrationCancelRequested(false)
    }
  }

  const handleCancelIsyMigration = async () => {
    if (!isyMigrationRunId || !runningIsyMigration) {
      return
    }

    setCancellingIsyMigration(true)
    try {
      const response = await cancelInsteonIsySyncRun(isyMigrationRunId)
      if (response?.run?.status) {
        setIsyMigrationRunStatus(response.run.status)
      }
      if (Array.isArray(response?.run?.logs)) {
        setIsyMigrationRunLogs(response.run.logs)
      }
      setIsyMigrationCancelRequested(response?.run?.cancelRequested === true)
      toast({
        title: "Cancel requested",
        description: response?.message || "Waiting for the current migration operation to finish."
      })
    } catch (error: any) {
      toast({
        title: "Cancel request failed",
        description: error?.message || "Unable to request migration cancellation.",
        variant: "destructive"
      })
    } finally {
      setCancellingIsyMigration(false)
    }
  }

  const buildCurrentCodexDraft = () => {
    const normalizedCodexHome = codexCustomHomeValue.trim()
    const normalizedCodexHomeProfile = normalizedCodexHome ? "custom" : "local"

    return {
      codexPath: codexPathValue.trim(),
      codexHome: normalizedCodexHome,
      codexHomeProfile: normalizedCodexHomeProfile,
      codexAwsVolumeRoot: "",
      codexModel: codexModelValue.trim(),
      codexEffort: codexEffortValue.trim().toLowerCase()
    }
  }

  const applyCodexModelResponse = (response: any, fallbackModel: string, fallbackEffort: string) => {
    const models = Array.isArray(response?.models) ? response.models : []
    setCodexModels(models)
    setCodexLoginRequired(response?.loginRequired === true)
    setCodexAuthUrl((response?.authUrl || "").toString())
    if (response?.pendingLoginId) {
      setCodexPendingLoginId(response.pendingLoginId.toString())
    } else if (!response?.loginRequired) {
      setCodexPendingLoginId("")
      setCodexCallbackUrl("")
    }

    if (models.length > 0) {
      const selectedModelIds = models
        .map((model: CodexModelOption) => getCodexModelId(model))
        .filter(Boolean)
      const preferredModel = fallbackModel.trim()
      const nextModel =
        (preferredModel && selectedModelIds.includes(preferredModel) ? preferredModel : "") ||
        (models.find((model: CodexModelOption) => model.isDefault)?.id || models[0]?.id || models[0]?.model || DEFAULT_CODEX_MODEL)
      setValue("codexModel", nextModel)

      const nextModelOption = models.find((model: CodexModelOption) => getCodexModelId(model) === nextModel)
      const availableThinkingLevels = getCodexThinkingLevels(nextModelOption)
      const availableEfforts = new Set(availableThinkingLevels.map((entry) => entry.reasoningEffort))
      const preferredEffort = fallbackEffort.trim().toLowerCase()
      const advertisedDefault = (nextModelOption?.defaultReasoningEffort || response?.defaultThinkingLevel || DEFAULT_CODEX_EFFORT).toString()
      const nextEffort = availableEfforts.has(preferredEffort)
        ? preferredEffort
        : availableEfforts.has(advertisedDefault)
          ? advertisedDefault
          : (availableThinkingLevels[0]?.reasoningEffort || DEFAULT_CODEX_EFFORT)
      setValue("codexEffort", nextEffort)
    }
  }

  const loadCodexModelsForDraft = async (
    draft: { codexPath?: string; codexHome?: string; codexHomeProfile?: string; codexAwsVolumeRoot?: string; codexModel?: string; codexEffort?: string },
    options: { showToast?: boolean; startLogin?: boolean } = {}
  ) => {
    const { showToast = true, startLogin = false } = options
    const response = await getCodexModels(draft, { startLogin })

    applyCodexModelResponse(
      response,
      (draft.codexModel || "").toString(),
      (draft.codexEffort || DEFAULT_CODEX_EFFORT).toString()
    )

    if (response?.loginRequired && response?.pendingLoginId) {
      setCodexAuthSummary("Login started. Open the returned URL, then paste the localhost callback URL here if the browser cannot reach it directly.")
    } else if (response?.loginRequired) {
      setCodexAuthSummary("Codex CLI is not authenticated yet. Use Sign in to OpenAI to start the ChatGPT login flow.")
    } else if (Array.isArray(response?.models) && response.models.length > 0) {
      const effectiveHome = response?.effectiveCodexHome || draft.codexHome || effectiveCodexHomeValue
      setCodexAuthSummary(`Loaded ${response.models.length} Codex model${response.models.length === 1 ? "" : "s"} from ${effectiveHome}.`)
      if (showToast) {
        toast({
          title: "Codex Models Loaded",
          description: `Loaded ${response.models.length} available Codex model${response.models.length === 1 ? "" : "s"}.`
        })
      }
    } else if (showToast) {
      toast({
        title: "No Codex Models",
        description: "No visible Codex models were returned for this account.",
        variant: "destructive"
      })
    }

    return response
  }

  const persistCodexDraftSettings = async (showToastOnSuccess = false) => {
    const values = getValues()
    const normalizedCodexHome = (values.codexHome || "").toString().trim()
    const profile = normalizedCodexHome ? "custom" : "local"
    const payload = {
      llmProvider: values.llmProvider,
      codexPath: (values.codexPath || "").toString().trim(),
      codexHomeProfile: profile,
      codexHome: profile === "custom" ? normalizedCodexHome : "",
      codexAwsVolumeRoot: "",
      codexModel: (values.codexModel || "").toString().trim(),
      codexEffort: (values.codexEffort || DEFAULT_CODEX_EFFORT).toString().trim().toLowerCase()
    }

    const response = await updateSettings(payload)
    if (response?.success && showToastOnSuccess) {
      toast({
        title: "Codex Settings Saved",
        description: "Codex CLI settings were saved successfully."
      })
    }

    return response
  }

  const handleCodexModelChange = (nextModel: string) => {
    setValue("codexModel", nextModel)
    const model = codexModels.find((entry) => getCodexModelId(entry) === nextModel)
    if (!model) {
      return
    }

    const levels = getCodexThinkingLevels(model)
    const supportedEfforts = new Set(levels.map((entry) => entry.reasoningEffort))
    if (supportedEfforts.has(codexEffortValue)) {
      return
    }

    const advertisedDefault = (model.defaultReasoningEffort || DEFAULT_CODEX_EFFORT).toString()
    setValue(
      "codexEffort",
      supportedEfforts.has(advertisedDefault)
        ? advertisedDefault
        : (levels[0]?.reasoningEffort || DEFAULT_CODEX_EFFORT)
    )
  }

  const handleRefreshCodexModels = async (options: { showToast?: boolean; startLogin?: boolean } = {}) => {
    const { showToast = true, startLogin = false } = options
    const draft = buildCurrentCodexDraft()
    const setBusy = startLogin ? setStartingCodexLogin : setLoadingCodexModels

    setBusy(true)
    try {
      const response = await loadCodexModelsForDraft(draft, { showToast, startLogin })

      if (startLogin && response?.authUrl) {
        window.open(response.authUrl, "_blank", "noopener,noreferrer")
        if (showToast) {
          toast({
            title: "Codex Login Started",
            description: "OpenAI sign-in opened in a new tab. Paste the localhost callback URL here if login does not complete in the browser."
          })
        }
      }
    } catch (error: any) {
      console.error("Failed to load Codex models:", error)
      toast({
        title: startLogin ? "Codex Login Failed" : "Failed to Load Codex Models",
        description: error?.message || "Unable to communicate with the Codex CLI integration.",
        variant: "destructive"
      })
    } finally {
      setBusy(false)
    }
  }

  const handleCheckCodexAuth = async () => {
    setCheckingCodexAuth(true)
    try {
      const response = await getCodexAuthHealth(buildCurrentCodexDraft(), { includeModelProbe: true })
      setCodexLoginRequired(response?.loginRequired === true)
      setCodexAuthUrl((response?.authUrl || "").toString())

      const summary = response?.authenticated
        ? `Authenticated as ${response.accountEmail || "unknown account"}${response.planType ? ` (${response.planType})` : ""}. ${response.modelCount || 0} model${response.modelCount === 1 ? "" : "s"} visible.`
        : "Codex CLI is not authenticated on this server. Use Sign in to OpenAI to complete the ChatGPT login flow."
      setCodexAuthSummary(summary)

      toast({
        title: response?.authenticated ? "Codex Auth Healthy" : "Codex Login Required",
        description: summary,
        variant: response?.authenticated ? "default" : "destructive"
      })
    } catch (error: any) {
      console.error("Failed to check Codex auth:", error)
      toast({
        title: "Codex Auth Check Failed",
        description: error?.message || "Unable to verify Codex authentication.",
        variant: "destructive"
      })
    } finally {
      setCheckingCodexAuth(false)
    }
  }

  const handleCompleteCodexLogin = async () => {
    if (!codexPendingLoginId.trim() || !codexCallbackUrl.trim()) {
      toast({
        title: "Callback Required",
        description: "Start a Codex login first, then paste the localhost callback URL before completing login.",
        variant: "destructive"
      })
      return
    }

    setCompletingCodexLogin(true)
    try {
      const response = await completeCodexLogin({
        loginId: codexPendingLoginId.trim(),
        callbackUrl: codexCallbackUrl.trim()
      })

      if (response?.success) {
        setCodexLoginRequired(false)
        setCodexAuthUrl("")
        setCodexPendingLoginId("")
        setCodexCallbackUrl("")
        setCodexAuthSummary(`Authenticated as ${response.accountEmail || "your OpenAI account"}${response.planType ? ` (${response.planType})` : ""}.`)
        await loadCodexModelsForDraft(buildCurrentCodexDraft(), { showToast: false })
        await persistCodexDraftSettings(false)

        toast({
          title: "Codex Login Complete",
          description: "Codex CLI authentication completed and the working settings were saved."
        })
      }
    } catch (error: any) {
      console.error("Failed to complete Codex login:", error)
      toast({
        title: "Codex Login Incomplete",
        description: error?.message || "Unable to complete the Codex login flow.",
        variant: "destructive"
      })
    } finally {
      setCompletingCodexLogin(false)
    }
  }

  const handleTestElevenLabsKey = async () => {
    const formApiKey = watch('elevenlabsApiKey');
    const apiKeyToTest = !formApiKey || isMaskedSecretPlaceholder(formApiKey) ? '' : formApiKey;

    setTestingApiKey(true);
    try {
      console.log('Testing ElevenLabs API key...');
      
      const response = await testElevenLabsApiKey(apiKeyToTest);
      
      if (response.success) {
        toast({
          title: "API Key Valid",
          description: `Connected successfully! Found ${response.voiceCount || 0} available voices.`
        });
      }
    } catch (error) {
      console.error('ElevenLabs API key test failed:', error);
      toast({
        title: "API Key Invalid",
        description: requestFailure(error).message || "Failed to connect to ElevenLabs API",
        variant: "destructive"
      });
    } finally {
      setTestingApiKey(false);
    }
  }

  const handleTestOpenAIKey = async () => {
    const formApiKey = watch('openaiApiKey');
    const formModel = watch('openaiModel');
    const apiKeyToTest = !formApiKey || isMaskedSecretPlaceholder(formApiKey) ? '' : formApiKey;

    setTestingOpenAI(true);
    try {
      console.log('Testing OpenAI API key...');
      
      const response = await testOpenAIApiKey(apiKeyToTest, formModel);
      
      if (response.success) {
        toast({
          title: "API Key Valid",
          description: `Connected successfully to OpenAI API with model ${response.model || formModel}.`
        });
      }
    } catch (error) {
      console.error('OpenAI API key test failed:', error);
      toast({
        title: "API Key Invalid",
        description: requestFailure(error).message || "Failed to connect to OpenAI API",
        variant: "destructive"
      });
    } finally {
      setTestingOpenAI(false);
    }
  }

  const handleTestAnthropicKey = async () => {
    const formApiKey = watch('anthropicApiKey');
    const formModel = watch('anthropicModel');
    const apiKeyToTest = !formApiKey || isMaskedSecretPlaceholder(formApiKey) ? '' : formApiKey;

    setTestingAnthropic(true);
    try {
      console.log('Testing Anthropic API key...');
      
      const response = await testAnthropicApiKey(apiKeyToTest, formModel);
      
      if (response.success) {
        toast({
          title: "API Key Valid",
          description: `Connected successfully to Anthropic API with model ${response.model || formModel}.`
        });
      }
    } catch (error) {
      console.error('Anthropic API key test failed:', error);
      toast({
        title: "API Key Invalid",
        description: requestFailure(error).message || "Failed to connect to Anthropic API",
        variant: "destructive"
      });
    } finally {
      setTestingAnthropic(false);
    }
  }

  const handleTestLocalLLM = async () => {
    const formEndpoint = watch('localLlmEndpoint');
    const formModel = watch('homebrainLocalLlmModel');
    
    if (!formEndpoint || formEndpoint.trim() === '') {
      toast({
        title: "Error", 
        description: "Please enter a local LLM endpoint to test.",
        variant: "destructive"
      });
      return;
    }

    setTestingLocalLLM(true);
    try {
      console.log('Testing local LLM endpoint...');
      
      const response = await testLocalLLM(formEndpoint, formModel);
      
      if (response.success) {
        toast({
          title: "Connection Successful",
          description: `Connected successfully to local LLM at ${response.endpoint || formEndpoint}.`
        });
      }
    } catch (error) {
      console.error('Local LLM endpoint test failed:', error);
      toast({
        title: "Connection Failed",
        description: requestFailure(error).message || "Failed to connect to local LLM endpoint",
        variant: "destructive"
      });
    } finally {
      setTestingLocalLLM(false);
    }
  }

  const getS2ApiKeyForRequest = () => {
    const candidate = s2ProApiKeyValue;
    return !candidate || isMaskedSecretPlaceholder(candidate) ? "" : candidate;
  }

  const getElevenLabsApiKeyForRequest = () => {
    const candidate = elevenLabsApiKeyValue;
    return !candidate || isMaskedSecretPlaceholder(candidate) ? "" : candidate;
  }

  const persistLanWhisperProbeSettings = async () => {
    const endpoint = watch("lanWhisperEndpoint") || ""
    const apiKeyValue = watch("lanWhisperApiKey") || ""
    const apiKey = !apiKeyValue || isMaskedSecretPlaceholder(apiKeyValue) ? "" : apiKeyValue
    const payload: Record<string, unknown> = {
      sttProvider: "lan_whisper",
      sttModel: sttModelValue,
      sttLanguage: sttLanguageValue,
      lanWhisperEndpoint: endpoint,
      lanWhisperTimeoutMs: Number(watch("lanWhisperTimeoutMs") || 10000)
    }
    if (apiKey) {
      payload.lanWhisperApiKey = apiKey
    }
    await updateSettings(payload)
  }

  const persistS2ProbeSettings = async () => {
    const payload: Record<string, unknown> = {
      ttsProvider: "s2_pro",
      ttsProviderPriorityList: ["s2_pro", "elevenlabs"],
      s2ProEndpoint: s2ProEndpointValue,
      s2ProDefaultVoiceId: s2ProVoiceValue,
      s2ProModel: s2ProModelValue,
      s2ProOutputFormat: s2ProOutputFormatValue,
      s2ProTimeoutMs: s2ProTimeoutValue
    }
    const apiKey = getS2ApiKeyForRequest()
    if (apiKey) {
      payload.s2ProApiKey = apiKey
    }
    await updateSettings(payload)
  }

  const persistElevenLabsProbeSettings = async () => {
    const payload: Record<string, unknown> = {
      ttsProvider: "elevenlabs",
      ttsProviderPriorityList: ["elevenlabs", "s2_pro"],
      elevenlabsDefaultVoiceId: elevenLabsVoiceValue
    }
    const apiKey = getElevenLabsApiKeyForRequest()
    if (apiKey) {
      payload.elevenlabsApiKey = apiKey
    }
    await updateSettings(payload)
  }

  const handleTestLanWhisper = async () => {
    const endpoint = watch("lanWhisperEndpoint") || ""

    if (!endpoint.trim()) {
      toast({
        title: "Endpoint Required",
        description: "Enter the LAN Whisper endpoint before testing.",
        variant: "destructive"
      })
      return
    }

    setTestingLanWhisper(true)
    try {
      await persistLanWhisperProbeSettings()
      const response = await testLanWhisper({
        model: sttModelValue,
        language: sttLanguageValue,
        timeoutMs: Number(watch("lanWhisperTimeoutMs") || 10000)
      })

      toast({
        title: "LAN Whisper Connected",
        description: response.message || `Connected to ${response.endpoint || endpoint}.`
      })
    } catch (error: any) {
      toast({
        title: "LAN Whisper Test Failed",
        description: error?.message || "Unable to reach the LAN Whisper endpoint.",
        variant: "destructive"
      })
    } finally {
      setTestingLanWhisper(false)
    }
  }

  const buildS2Request = (extra: Record<string, unknown> = {}) => ({
    provider: "s2_pro",
    voiceId: s2ProVoiceValue,
    model: s2ProModelValue,
    format: s2ProOutputFormatValue,
    timeoutMs: s2ProTimeoutValue,
    ...extra
  })

  const buildElevenLabsRequest = (extra: Record<string, unknown> = {}) => {
    const apiKey = getElevenLabsApiKeyForRequest()
    return {
      provider: "elevenlabs",
      voiceId: elevenLabsVoiceValue,
      ...(apiKey ? { apiKey } : {}),
      ...extra
    }
  }

  const handleQueryElevenLabsVoices = async () => {
    setLoadingElevenLabsVoices(true)
    try {
      await persistElevenLabsProbeSettings()
      const response = await getTtsVoices(buildElevenLabsRequest())
      setElevenLabsVoices(response.voices || [])
      toast({
        title: "ElevenLabs Voices Loaded",
        description: `Found ${response.count || response.voices?.length || 0} voice${(response.count || response.voices?.length || 0) === 1 ? "" : "s"}.`
      })
    } catch (error: any) {
      toast({
        title: "Voice Query Failed",
        description: error?.message || "Unable to query ElevenLabs voices.",
        variant: "destructive"
      })
    } finally {
      setLoadingElevenLabsVoices(false)
    }
  }

  const handleTestElevenLabsTts = async () => {
    if (!elevenLabsVoiceValue.trim()) {
      toast({
        title: "Voice Required",
        description: "Enter or select an ElevenLabs default voice before testing.",
        variant: "destructive"
      })
      return
    }

    setTestingElevenLabsTts(true)
    try {
      await persistElevenLabsProbeSettings()
      const response = await testTtsProvider(buildElevenLabsRequest({
        text: "HomeBrain ElevenLabs test generation."
      }))
      toast({
        title: "ElevenLabs Generated Audio",
        description: response.message || "ElevenLabs generated a test audio response."
      })
      if (Array.isArray(response.voices)) {
        setElevenLabsVoices(response.voices)
      }
    } catch (error: any) {
      toast({
        title: "ElevenLabs Test Failed",
        description: error?.message || "Unable to generate audio with ElevenLabs.",
        variant: "destructive"
      })
    } finally {
      setTestingElevenLabsTts(false)
    }
  }

  const handlePreviewElevenLabsTts = async () => {
    if (!elevenLabsVoiceValue.trim()) {
      toast({
        title: "Voice Required",
        description: "Enter or select an ElevenLabs default voice before previewing.",
        variant: "destructive"
      })
      return
    }

    setPreviewingElevenLabsTts(true)
    try {
      await persistElevenLabsProbeSettings()
      const audio = await generateTtsPreview(buildElevenLabsRequest({
        text: "HomeBrain is speaking through ElevenLabs."
      }))
      await playAudioBlob(audio)
    } catch (error: any) {
      toast({
        title: "Preview Failed",
        description: error?.message || "Unable to preview ElevenLabs audio.",
        variant: "destructive"
      })
    } finally {
      setPreviewingElevenLabsTts(false)
    }
  }

  const handleQueryS2Voices = async () => {
    if (!s2ProEndpointValue.trim()) {
      toast({
        title: "Endpoint Required",
        description: "Enter the S2 Pro endpoint before querying voices.",
        variant: "destructive"
      })
      return
    }

    setLoadingS2Voices(true)
    try {
      await persistS2ProbeSettings()
      const response = await getTtsVoices(buildS2Request())
      setS2Voices(response.voices || [])
      toast({
        title: "S2 Voices Loaded",
        description: `Found ${response.count || response.voices?.length || 0} voice${(response.count || response.voices?.length || 0) === 1 ? "" : "s"}.`
      })
    } catch (error: any) {
      toast({
        title: "Voice Query Failed",
        description: error?.message || "Unable to query S2 Pro voices.",
        variant: "destructive"
      })
    } finally {
      setLoadingS2Voices(false)
    }
  }

  const handleTestS2Pro = async () => {
    if (!s2ProEndpointValue.trim()) {
      toast({
        title: "Endpoint Required",
        description: "Enter the S2 Pro endpoint before testing.",
        variant: "destructive"
      })
      return
    }

    setTestingS2Pro(true)
    try {
      await persistS2ProbeSettings()
      const response = await testTtsProvider(buildS2Request({
        text: "HomeBrain S2 Pro test generation."
      }))
      toast({
        title: "S2 Pro Generated Audio",
        description: response.message || "S2 Pro generated a test audio response."
      })
      if (Array.isArray(response.voices)) {
        setS2Voices(response.voices)
      }
    } catch (error: any) {
      toast({
        title: "S2 Pro Test Failed",
        description: error?.message || "Unable to generate audio with S2 Pro.",
        variant: "destructive"
      })
    } finally {
      setTestingS2Pro(false)
    }
  }

  const handlePreviewS2Pro = async () => {
    if (!s2ProEndpointValue.trim()) {
      toast({
        title: "Endpoint Required",
        description: "Enter the S2 Pro endpoint before previewing.",
        variant: "destructive"
      })
      return
    }

    setPreviewingS2Pro(true)
    try {
      await persistS2ProbeSettings()
      const audio = await generateTtsPreview(buildS2Request({
        text: "HomeBrain is speaking through the local S2 Pro provider."
      }))
      await playAudioBlob(audio)
    } catch (error: any) {
      toast({
        title: "Preview Failed",
        description: error?.message || "Unable to preview S2 Pro audio.",
        variant: "destructive"
      })
    } finally {
      setPreviewingS2Pro(false)
    }
  }

  const handleGenerateAlexaLinkCode = async (mode: "private" | "public") => {
    setGeneratingAlexaCode(mode)
    try {
      const response = await generateAlexaLinkCode({ mode })
      if (response.success) {
        setLatestAlexaLinkCode(response)
        setAlexaBrokerLinkCode(response.code || "")
        toast({
          title: "Alexa pairing code ready",
          description: `${mode === "public" ? "Public" : "Private"} link code ${response.code} expires at ${new Date(response.expiresAt).toLocaleString()}.`
        })
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to generate Alexa link code:', error)
      toast({
        title: "Alexa pairing failed",
        description: requestFailure(error).message || "Failed to generate Alexa pairing code",
        variant: "destructive"
      })
    } finally {
      setGeneratingAlexaCode("")
    }
  }

  const handlePairAlexaBroker = async () => {
    if (!alexaBrokerBaseUrl.trim()) {
      toast({
        title: "Broker URL required",
        description: "Enter the Alexa broker base URL before pairing.",
        variant: "destructive"
      })
      return
    }

    if (!alexaBrokerLinkCode.trim()) {
      toast({
        title: "Pairing code required",
        description: "Generate or paste an Alexa pairing code before pairing the broker.",
        variant: "destructive"
      })
      return
    }

    setPairingAlexaBroker(true)
    try {
      const response = await pairAlexaBroker({
        brokerBaseUrl: alexaBrokerBaseUrl.trim(),
        linkCode: alexaBrokerLinkCode.trim(),
        mode: latestAlexaLinkCode?.mode === "public" ? "public" : "private"
      })

      if (response.success) {
        setAlexaSummary(response.summary || null)
        toast({
          title: "Alexa broker paired",
          description: "HomeBrain paired successfully with the Alexa broker."
        })
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to pair Alexa broker:', error)
      toast({
        title: "Alexa broker pairing failed",
        description: requestFailure(error).message || "Failed to pair HomeBrain with the Alexa broker.",
        variant: "destructive"
      })
    } finally {
      setPairingAlexaBroker(false)
    }
  }

  const handleSyncAlexaDiscovery = async () => {
    setSyncingAlexaCatalog(true)
    try {
      const response = await syncAlexaDiscovery({ reason: "settings_manual_sync" })
      if (response.success) {
        if (response.result?.skipped) {
          toast({
            title: "Alexa broker not paired",
            description: response.result.reason || "Pair the Alexa broker before syncing discovery."
          })
        } else {
          toast({
            title: "Alexa discovery synced",
            description: "HomeBrain pushed the current Alexa catalog to the broker."
          })
        }
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to sync Alexa discovery:', error)
      toast({
        title: "Alexa sync failed",
        description: requestFailure(error).message || "Failed to sync Alexa discovery catalog",
        variant: "destructive"
      })
    } finally {
      setSyncingAlexaCatalog(false)
    }
  }

  const handleFlushAlexaEvents = async () => {
    setFlushingAlexaEvents(true)
    try {
      const response = await flushAlexaBrokerEvents({ limit: 25 })
      if (response.success) {
        toast({
          title: "Alexa broker flush complete",
          description: `Processed ${response.result?.processed ?? 0} queued Alexa event(s).`
        })
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to flush Alexa broker events:', error)
      toast({
        title: "Alexa broker flush failed",
        description: requestFailure(error).message || "Failed to flush queued Alexa broker events.",
        variant: "destructive"
      })
    } finally {
      setFlushingAlexaEvents(false)
    }
  }

  const getAlexaGrantsForAccount = (brokerAccountId: string) => {
    const grants = Array.isArray(alexaSummary?.brokerDelivery?.grants) ? alexaSummary.brokerDelivery.grants : []
    return grants.filter((entry: any) => entry?.brokerAccountId === brokerAccountId)
  }

  const updateAlexaVoiceUserDraft = (voiceUserId: string, updates: Record<string, any>) => {
    setAlexaVoiceUserDrafts((current) => ({
      ...current,
      [voiceUserId]: {
        ...(current[voiceUserId] || {}),
        ...updates
      }
    }))
  }

  const handleSyncAlexaHouseholdDiscovery = async (brokerAccountId: string) => {
    const actionKey = `${brokerAccountId}:sync`
    setAlexaHouseholdActionKey(actionKey)
    try {
      const response = await syncAlexaHouseholdDiscovery(brokerAccountId)
      if (response.success) {
        toast({
          title: "Alexa rediscovery requested",
          description: `Queued ${response.result?.queued ?? 0} discovery update(s) for household ${brokerAccountId}.`
        })
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to sync Alexa household discovery:', error)
      toast({
        title: "Alexa rediscovery failed",
        description: requestFailure(error).message || "Failed to queue Alexa discovery updates for that household.",
        variant: "destructive"
      })
    } finally {
      setAlexaHouseholdActionKey("")
    }
  }

  const handleRevokeAlexaHousehold = async (brokerAccountId: string) => {
    if (!window.confirm(`Revoke linked Alexa household ${brokerAccountId}? This will revoke active grants and stop proactive event delivery for that household.`)) {
      return
    }

    const actionKey = `${brokerAccountId}:revoke`
    setAlexaHouseholdActionKey(actionKey)
    try {
      const response = await revokeAlexaHousehold(brokerAccountId, {
        reason: "Revoked by HomeBrain admin"
      })
      if (response.success) {
        toast({
          title: "Alexa household revoked",
          description: `Household ${brokerAccountId} was revoked and its active grants were disabled.`
        })
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to revoke Alexa household:', error)
      toast({
        title: "Alexa revoke failed",
        description: requestFailure(error).message || "Failed to revoke the selected Alexa household.",
        variant: "destructive"
      })
    } finally {
      setAlexaHouseholdActionKey("")
    }
  }

  const handleSaveAlexaVoiceUser = async (voiceUserId: string) => {
    const draft = alexaVoiceUserDrafts[voiceUserId] || {}
    const actionKey = `${voiceUserId}:save`
    setSavingAlexaVoiceUserKey(actionKey)
    try {
      const response = await updateAlexaVoiceUser(voiceUserId, {
        label: draft.label || "",
        status: draft.status || "unmapped",
        responseMode: draft.responseMode || "inherit",
        userProfileId: draft.userProfileId || null
      })
      if (response.success) {
        toast({
          title: "Alexa voice user saved",
          description: "The Alexa speaker mapping was updated."
        })
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to save Alexa voice user:', error)
      toast({
        title: "Alexa voice user update failed",
        description: requestFailure(error).message || "Failed to save the Alexa voice user mapping.",
        variant: "destructive"
      })
    } finally {
      setSavingAlexaVoiceUserKey("")
    }
  }

  const handleDeleteAlexaVoiceUser = async (voiceUser: any) => {
    const voiceUserId = voiceUser?._id
    if (!voiceUserId) {
      return
    }
    if (!window.confirm(`Remove Alexa voice user ${voiceUser?.label || voiceUserId}? It will be rediscovered the next time Alexa sends a personalized custom-skill request.`)) {
      return
    }

    const actionKey = `${voiceUserId}:delete`
    setSavingAlexaVoiceUserKey(actionKey)
    try {
      const response = await deleteAlexaVoiceUser(voiceUserId)
      if (response.success) {
        toast({
          title: "Alexa voice user removed",
          description: "The stored Alexa voice-user record was deleted."
        })
        setAlexaVoiceUserDrafts((current) => {
          const next = { ...current }
          delete next[voiceUserId]
          return next
        })
        loadAlexaSummary()
      }
    } catch (error) {
      console.error('Failed to delete Alexa voice user:', error)
      toast({
        title: "Alexa voice user delete failed",
        description: requestFailure(error).message || "Failed to delete the Alexa voice-user mapping.",
        variant: "destructive"
      })
    } finally {
      setSavingAlexaVoiceUserKey("")
    }
  }

  const handleConfigureSmartThings = async () => {
    const clientId = watch('smartthingsClientId');
    const clientSecret = watch('smartthingsClientSecret');
    const redirectUri = watch('smartthingsRedirectUri');

    if (!clientId || !clientSecret) {
      toast({
        title: "Error",
        description: "Client ID and Client Secret are required for SmartThings OAuth",
        variant: "destructive"
      });
      return;
    }

    setConfiguringSmartThings(true);
    try {
      console.log('Configuring SmartThings OAuth...');

      const response = await configureSmartThingsOAuth({
        clientId,
        clientSecret,
        redirectUri: redirectUri || undefined
      });

      if (response.success) {
        toast({
          title: "Configuration Saved",
          description: "SmartThings OAuth configuration has been saved. You can now connect your SmartThings account."
        });
        // Reload status after configuration
        loadSmartThingsStatus();
      }
    } catch (error) {
      console.error('SmartThings OAuth configuration failed:', error);
      toast({
        title: "Configuration Failed",
        description: requestFailure(error).message || "Failed to configure SmartThings OAuth",
        variant: "destructive"
      });
    } finally {
      setConfiguringSmartThings(false);
    }
  };

  const handleConnectSmartThings = async () => {
    try {
      console.log('Getting SmartThings authorization URL...');

      const response = await getSmartThingsAuthUrl();

      if (response.success && response.authUrl) {
        console.log('Redirecting to SmartThings authorization...');
        window.location.href = response.authUrl;
      }
    } catch (error) {
      console.error('Failed to get SmartThings authorization URL:', error);
      toast({
        title: "Connection Failed",
        description: requestFailure(error).message || "Failed to get SmartThings authorization URL. Please ensure OAuth is configured first.",
        variant: "destructive"
      });
    }
  };

  const handleTestSmartThings = async () => {
    setTestingSmartThings(true);
    try {
      console.log('Testing SmartThings connection...');

      const response = await testSmartThingsConnection();

      if (response.success) {
        toast({
          title: "Connection Successful",
          description: `SmartThings connection is working! Found ${response.deviceCount || 0} devices.`
        });

        const fallbackDevices = Array.isArray((response as any).devices)
          ? (response as any).devices
          : smartThingsDevices;
        fetchSmartThingsDevices({
          showToast: false,
          fallbackDevices
        });
      }
    } catch (error) {
      console.error('SmartThings connection test failed:', error);
      toast({
        title: "Connection Failed",
        description: requestFailure(error).message || "Failed to connect to SmartThings API",
        variant: "destructive"
      });
    } finally {
      setTestingSmartThings(false);
    }
  };

  const handleDisconnectSmartThings = async () => {
    setDisconnectingSmartThings(true);
    try {
      console.log('Disconnecting SmartThings integration...');

      const response = await disconnectSmartThings();

      if (response.success) {
        toast({
          title: "Disconnected",
          description: "SmartThings integration has been disconnected successfully."
        });
        // Reload status after disconnection
        loadSmartThingsStatus();
      }
    } catch (error) {
      console.error('SmartThings disconnection failed:', error);
      toast({
        title: "Disconnection Failed",
        description: requestFailure(error).message || "Failed to disconnect SmartThings integration",
        variant: "destructive"
      });
    } finally {
      setDisconnectingSmartThings(false);
    }
  };

  const handleRefreshSmartThingsDevices = async () => {
    fetchSmartThingsDevices({
      showToast: true,
      fallbackDevices: smartThingsDevices.length > 0
        ? smartThingsDevices
        : Array.isArray((smartthingsStatus as any)?.connectedDevices)
          ? (smartthingsStatus as any).connectedDevices
          : []
    })
  }

  const handleConfigureEcobee = async () => {
    const clientId = ecobeeConfig.clientId?.trim()
    const redirectUri = ecobeeConfig.redirectUri?.trim()

    if (!clientId) {
      toast({
        title: "Error",
        description: "Ecobee App Key is required for OAuth configuration.",
        variant: "destructive"
      })
      return
    }

    setConfiguringEcobee(true)
    try {
      const response = await configureEcobeeOAuth({
        clientId,
        redirectUri: redirectUri || undefined
      })

      if (response.success) {
        toast({
          title: "Configuration Saved",
          description: "Ecobee OAuth configuration has been saved. You can now connect your Ecobee account."
        })
        loadEcobeeStatus()
      }
    } catch (error: any) {
      console.error('Ecobee OAuth configuration failed:', error)
      toast({
        title: "Configuration Failed",
        description: error?.message || "Failed to configure Ecobee OAuth",
        variant: "destructive"
      })
    } finally {
      setConfiguringEcobee(false)
    }
  }

  const handleLoginEcobeeWithPassword = async () => {
    const username = ecobeeWebCredentials.username?.trim()
    const password = ecobeeWebCredentials.password

    if (!username || !password) {
      toast({
        title: "Error",
        description: "Ecobee email and password are required.",
        variant: "destructive"
      })
      return
    }

    setConfiguringEcobee(true)
    try {
      const response = await loginEcobeeWithPassword({ username, password })

      if (response.requiresMfa) {
        toast({
          title: "MFA Required",
          description: `Enter the ${response.mfaType === "sms" ? "SMS" : "one-time"} code from Ecobee to finish connecting.`
        })
      } else if (response.success) {
        toast({
          title: "Ecobee Connected",
          description: "Ecobee account login has been saved and devices are syncing."
        })
        setEcobeeWebCredentials((prev) => ({ ...prev, password: "", mfaCode: "" }))
        await Promise.all([
          loadEcobeeStatus(),
          fetchEcobeeDevices({ showToast: false, forceRefresh: true })
        ])
      }

      loadEcobeeStatus()
    } catch (error: any) {
      console.error('Ecobee account login failed:', error)
      toast({
        title: "Connection Failed",
        description: error?.message || "Failed to connect Ecobee account",
        variant: "destructive"
      })
    } finally {
      setConfiguringEcobee(false)
    }
  }

  const handleSubmitEcobeeMfa = async () => {
    const code = ecobeeWebCredentials.mfaCode?.trim()

    if (!code) {
      toast({
        title: "Error",
        description: "Ecobee MFA code is required.",
        variant: "destructive"
      })
      return
    }

    setConfiguringEcobee(true)
    try {
      const response = await submitEcobeeMfa({ code })

      if (response.success) {
        toast({
          title: "Ecobee Connected",
          description: "Ecobee account login is complete and devices are syncing."
        })
        setEcobeeWebCredentials((prev) => ({ ...prev, password: "", mfaCode: "" }))
        await Promise.all([
          loadEcobeeStatus(),
          fetchEcobeeDevices({ showToast: false, forceRefresh: true })
        ])
      }
    } catch (error: any) {
      console.error('Ecobee MFA completion failed:', error)
      toast({
        title: "MFA Failed",
        description: error?.message || "Failed to complete Ecobee MFA",
        variant: "destructive"
      })
    } finally {
      setConfiguringEcobee(false)
    }
  }

  const handleConnectEcobee = async () => {
    try {
      const response = await getEcobeeAuthUrl()
      if (response.success && response.authUrl) {
        window.location.href = response.authUrl
      }
    } catch (error: any) {
      console.error('Failed to get Ecobee authorization URL:', error)
      toast({
        title: "Connection Failed",
        description: error?.message || "Failed to get Ecobee authorization URL. Configure OAuth first.",
        variant: "destructive"
      })
    }
  }

  const handleTestEcobee = async () => {
    setTestingEcobee(true)
    try {
      const response = await testEcobeeConnection()
      if (response.success) {
        toast({
          title: "Connection Successful",
          description: `Ecobee connection is working! Found ${response.thermostatCount || 0} thermostat${response.thermostatCount === 1 ? "" : "s"}.`
        })
        await Promise.all([
          loadEcobeeStatus(),
          fetchEcobeeDevices({ showToast: false, forceRefresh: true })
        ])
      }
    } catch (error: any) {
      console.error('Ecobee connection test failed:', error)
      toast({
        title: "Connection Failed",
        description: error?.message || "Failed to connect to Ecobee API",
        variant: "destructive"
      })
    } finally {
      setTestingEcobee(false)
    }
  }

  const handleDisconnectEcobee = async () => {
    setDisconnectingEcobee(true)
    try {
      const response = await disconnectEcobee()
      if (response.success) {
        toast({
          title: "Disconnected",
          description: "Ecobee integration has been disconnected successfully."
        })
        setEcobeeDevices([])
        loadEcobeeStatus()
      }
    } catch (error: any) {
      console.error('Ecobee disconnection failed:', error)
      toast({
        title: "Disconnection Failed",
        description: error?.message || "Failed to disconnect Ecobee integration",
        variant: "destructive"
      })
    } finally {
      setDisconnectingEcobee(false)
    }
  }

  const handleRefreshEcobeeDevices = async () => {
    await fetchEcobeeDevices({
      showToast: true,
      forceRefresh: true
    })
  }

  const handleSaveSthmConfig = async () => {
    if (!smartthingsStatus?.isConnected) {
      toast({
        title: "SmartThings Not Connected",
        description: "Connect SmartThings before configuring Home Monitor virtual switches.",
        variant: "destructive"
      })
      return
    }

    const { disarmDeviceId, silenceDeviceId, armStayDeviceId, armAwayDeviceId, locationId } = sthmConfig
    if (!disarmDeviceId || !armStayDeviceId || !armAwayDeviceId) {
      toast({
        title: "Missing Virtual Switches",
        description: "Please assign switches for Disarm, Arm Stay, and Arm Away before saving.",
        variant: "destructive"
      })
      return
    }

    setSavingSthmConfig(true)
    try {
      const payload: {
        disarmDeviceId: string
        silenceDeviceId: string
        armStayDeviceId: string
        armAwayDeviceId: string
        locationId?: string
      } = {
        disarmDeviceId,
        silenceDeviceId,
        armStayDeviceId,
        armAwayDeviceId
      }
      if (locationId && locationId.trim().length > 0) {
        payload.locationId = locationId.trim()
      }

      const response = await configureSmartThingsSthm(payload)
      if (response.success) {
        toast({
          title: "STHM Mapping Saved",
          description: "SmartThings Home Monitor will now sync via the selected virtual switches."
        })

        if (response.integration) {
          setSmartthingsStatus(response.integration)
          const updated = response.integration.sthm || {}
          setSthmConfig({
            armAwayDeviceId: updated.armAwayDeviceId || "",
            armStayDeviceId: updated.armStayDeviceId || "",
            disarmDeviceId: updated.disarmDeviceId || "",
            silenceDeviceId: updated.silenceDeviceId || "",
            locationId: updated.locationId || payload.locationId || ""
          })
          if (Array.isArray(response.integration.connectedDevices)) {
            setSmartThingsDevices(response.integration.connectedDevices)
          }
          fetchSmartThingsDevices({
            integration: response.integration,
            fallbackDevices: Array.isArray(response.integration.connectedDevices)
              ? response.integration.connectedDevices
              : []
          })
        } else {
          await loadSmartThingsStatus()
        }
      }
    } catch (error: any) {
      console.error('SmartThings STHM configuration failed:', error)
      toast({
        title: "Failed to Save STHM Mapping",
        description: error?.response?.data?.message || error?.message || "Unexpected error while saving configuration",
        variant: "destructive"
      })
    } finally {
      setSavingSthmConfig(false)
    }
  }

  const handleRunSthmDiagnostics = async () => {
    if (!smartthingsStatus?.isConnected) {
      toast({
        title: "SmartThings Not Connected",
        description: "Connect SmartThings before running STHM diagnostics.",
        variant: "destructive"
      })
      return
    }

    setRunningSthmDiagnostics(true)
    try {
      const response = await getSmartThingsSthmDiagnostics({ deepProbe: false })
      if (response.diagnostics) {
        setSthmDiagnostics(response.diagnostics)
        if (response.diagnostics.integration) {
          setSmartthingsStatus(response.diagnostics.integration)
        }
        if (response.success) {
          toast({
            title: "STHM Diagnostics Complete",
            description: "Latest SmartThings bridge diagnostics have been loaded below."
          })
        } else {
          toast({
            title: "STHM Diagnostics Partial",
            description: response.message || "Diagnostics completed with warnings."
          })
        }
      } else {
        throw new Error("Unexpected diagnostics response")
      }
    } catch (error: any) {
      console.error('STHM diagnostics failed:', error)
      toast({
        title: "STHM Diagnostics Failed",
        description: error?.response?.data?.message || error?.message || "Unable to run diagnostics",
        variant: "destructive"
      })
    } finally {
      setRunningSthmDiagnostics(false)
    }
  }

  const getSmartThingsStatusIcon = () => {
    if (!smartthingsStatus) return <AlertCircle className="h-4 w-4 text-gray-500" />;

    if (smartthingsStatus.isConnected) {
      return <CheckCircle className="h-4 w-4 text-green-600" />;
    } else if (smartthingsStatus.isConfigured) {
      return <AlertCircle className="h-4 w-4 text-yellow-600" />;
    } else {
      return <XCircle className="h-4 w-4 text-red-600" />;
    }
  };

  const getSmartThingsStatusText = () => {
    if (!smartthingsStatus) return "Loading...";

    if (smartthingsStatus.isConnected) {
      return "Connected and authenticated";
    } else if (smartthingsStatus.isConfigured) {
      return "Configured but not connected";
    } else {
      return "Not configured";
    }
  };

  const getEcobeeStatusIcon = () => {
    if (!ecobeeStatus) return <AlertCircle className="h-4 w-4 text-gray-500" />

    if (ecobeeStatus.isConnected) {
      return <CheckCircle className="h-4 w-4 text-green-600" />
    } else if (ecobeeStatus.isConfigured) {
      return <AlertCircle className="h-4 w-4 text-yellow-600" />
    }

    return <XCircle className="h-4 w-4 text-red-600" />
  }

  const getEcobeeStatusText = () => {
    if (!ecobeeStatus) return "Loading..."

    if (ecobeeStatus.isConnected) {
      return ecobeeStatus.authMode === "web"
        ? "Connected with Ecobee account login"
        : "Connected with App Key OAuth"
    } else if (ecobeeStatus.pendingMfaRequired) {
      return "Waiting for Ecobee MFA code"
    } else if (ecobeeStatus.isConfigured) {
      return "Configured but not connected"
    }

    return "Not configured"
  }

  // Maintenance handler functions
  const handleClearFakeData = async () => {
    setClearingFakeData(true);
    try {
      console.log('Clearing fake data...');
      const response = await clearAllFakeData();

      if (response.success) {
        toast({
          title: "Data Cleared",
          description: `Successfully cleared ${Object.values(response.results).filter((value): value is number => typeof value === "number").reduce((a, b) => a + b, 0)} items`
        });
      }
    } catch (error) {
      console.error('Clear fake data failed:', error);
      toast({
        title: "Clear Failed",
        description: requestFailure(error).message || "Failed to clear fake data",
        variant: "destructive"
      });
    } finally {
      setClearingFakeData(false);
    }
  };

  const handleInjectFakeData = async () => {
    setInjectingFakeData(true);
    try {
      console.log('Injecting fake data...');
      const response = await injectFakeData();

      if (response.success) {
        toast({
          title: "Data Injected",
          description: `Successfully injected ${Object.values(response.results).filter((value): value is number => typeof value === "number").reduce((a, b) => a + b, 0)} items`
        });
      }
    } catch (error) {
      console.error('Inject fake data failed:', error);
      toast({
        title: "Inject Failed",
        description: requestFailure(error).message || "Failed to inject fake data",
        variant: "destructive"
      });
    } finally {
      setInjectingFakeData(false);
    }
  };

  const handleSyncSmartThings = async () => {
    setSyncingSmartThings(true);
    try {
      console.log('Syncing SmartThings devices...');
      const response = await forceSmartThingsSync();

      if (response.success) {
        toast({
          title: "Sync Complete",
          description: response.message || `Successfully synced ${response.deviceCount ?? 0} SmartThings devices`
        });
      }
    } catch (error) {
      console.error('SmartThings sync failed:', error);
      toast({
        title: "Sync Failed",
        description: requestFailure(error).message || "Failed to sync SmartThings devices",
        variant: "destructive"
      });
    } finally {
      setSyncingSmartThings(false);
    }
  };

  const applyInsteonSyncRunSnapshot = (run: InsteonMaintenanceSyncRunSnapshot | null | undefined) => {
    if (!run) {
      return
    }

    setInsteonSyncRunStatus(run.status || null)
    setInsteonSyncRunLogs(Array.isArray(run.logs) ? run.logs : [])

    if (run.result?.runtimeStatus) {
      setInsteonRuntimeStatus(run.result.runtimeStatus)
    }
  }

  const handleSyncInsteon = async () => {
    setSyncingInsteon(true);
    setCancellingInsteonSyncRun(false)
    setInsteonSyncRunId(null)
    setInsteonSyncRunStatus("running")
    setInsteonSyncRunLogs([])
    try {
      console.log('Starting async INSTEON sync...');
      const startResponse = await startInsteonSyncRun()
      const runId = startResponse?.runId || startResponse?.run?.id
      if (!runId) {
        throw new Error("INSTEON sync started but no run id was returned by the server.")
      }

      setInsteonSyncRunId(runId)
      applyInsteonSyncRunSnapshot(startResponse?.run)

      const pollingStartedAt = Date.now()
      const maxPollDurationMs = 1000 * 60 * 60 * 2
      let consecutivePollFailures = 0

      while (true) {
        if (Date.now() - pollingStartedAt > maxPollDurationMs) {
          throw new Error("INSTEON sync is still running after 2 hours; polling timed out. Refresh and continue monitoring with the same run id.")
        }

        try {
          const statusResponse = await getInsteonSyncRun(runId)
          const run = statusResponse?.run
          if (!run) {
            throw new Error("INSTEON sync status response did not include a run snapshot.")
          }

          consecutivePollFailures = 0
          applyInsteonSyncRunSnapshot(run)

          const isTerminal = run.status === "completed"
            || run.status === "completed_with_errors"
            || run.status === "cancelled"
            || run.status === "failed"

          if (isTerminal) {
            const result = run.result || null
            const runtimeStatus = result?.runtimeStatus || await loadInsteonRuntimeStatus({ quiet: true })

            if (run.status === "cancelled") {
              toast({
                title: "INSTEON sync cancelled",
                description: run.error || "INSTEON sync was cancelled."
              })
            } else if (run.status === "failed") {
              throw new Error(run.error || "INSTEON sync failed.")
            } else if (result) {
              const linkedDeviceCount = Number.isFinite(Number(result.linkedDeviceCount))
                ? Number(result.linkedDeviceCount)
                : null
              toast({
                title: run.status === "completed_with_errors" || linkedDeviceCount === 0
                  ? "Sync Completed With Warnings"
                  : "Sync Complete",
                description: buildInsteonSyncDescription(result, runtimeStatus)
              })
            }

            break
          }
        } catch (pollError: any) {
          consecutivePollFailures += 1
          if (consecutivePollFailures >= 5) {
            throw new Error(pollError?.message || "Failed to poll INSTEON sync log updates.")
          }
        }

        await sleep(1000)
      }
    } catch (error) {
      console.error('INSTEON sync failed:', error);
      toast({
        title: "Sync Failed",
        description: requestFailure(error).message || "Failed to sync INSTEON devices",
        variant: "destructive"
      });
    } finally {
      await loadInsteonRuntimeStatus({ quiet: true })
      setCancellingInsteonSyncRun(false)
      setSyncingInsteon(false);
    }
  };

  const handleCancelInsteonSync = async () => {
    if (!insteonSyncRunId || !syncingInsteon) {
      return
    }

    setCancellingInsteonSyncRun(true)
    try {
      const response = await cancelInsteonSyncRun(insteonSyncRunId)
      applyInsteonSyncRunSnapshot(response?.run)
      toast({
        title: "Cancel requested",
        description: response?.message || "Waiting for the current PLM operation to finish."
      })
    } catch (error: any) {
      toast({
        title: "Cancel request failed",
        description: error?.message || "Unable to request cancellation for INSTEON sync.",
        variant: "destructive"
      })
    } finally {
      setCancellingInsteonSyncRun(false)
    }
  }

  const handleSyncHarmonyMaintenance = async () => {
    setSyncingHarmony(true);
    try {
      console.log('Syncing Harmony Hub activity devices...');
      const response = await forceHarmonySync();

      if (response.success) {
        toast({
          title: "Sync Complete",
          description: response.message || `Harmony Hub sync complete (${response.created ?? 0} created, ${response.updated ?? 0} updated)`
        });
      }
      await loadHarmonyOverview();
    } catch (error) {
      console.error('Harmony Hub sync failed:', error);
      toast({
        title: "Sync Failed",
        description: requestFailure(error).message || "Failed to sync Harmony Hub activity devices",
        variant: "destructive"
      });
    } finally {
      setSyncingHarmony(false);
    }
  };

  const handleClearSTDevices = async () => {
    setClearingSTDevices(true);
    try {
      console.log('Clearing SmartThings devices...');
      const response = await clearSmartThingsDevices();

      if (response.success) {
        toast({
          title: "Devices Cleared",
          description: `Successfully cleared ${response.deletedCount} SmartThings devices`
        });
      }
    } catch (error) {
      console.error('Clear SmartThings devices failed:', error);
      toast({
        title: "Clear Failed",
        description: requestFailure(error).message || "Failed to clear SmartThings devices",
        variant: "destructive"
      });
    } finally {
      setClearingSTDevices(false);
    }
  };

  const handleClearInsteonDevices = async () => {
    setClearingInsteonDevices(true);
    try {
      console.log('Clearing INSTEON devices...');
      const response = await clearInsteonDevices();

      if (response.success) {
        toast({
          title: "Devices Cleared",
          description: `Successfully cleared ${response.deletedCount} INSTEON devices`
        });
      }
    } catch (error) {
      console.error('Clear INSTEON devices failed:', error);
      toast({
        title: "Clear Failed",
        description: requestFailure(error).message || "Failed to clear INSTEON devices",
        variant: "destructive"
      });
    } finally {
      setClearingInsteonDevices(false);
    }
  };

  const handleClearHarmonyDevices = async () => {
    setClearingHarmonyDevices(true);
    try {
      console.log('Clearing Harmony Hub activity devices...');
      const response = await clearHarmonyDevices();

      if (response.success) {
        toast({
          title: "Devices Cleared",
          description: `Successfully cleared ${response.deletedCount} Harmony Hub activity devices`
        });
      }
      await loadHarmonyOverview();
    } catch (error) {
      console.error('Clear Harmony Hub activity devices failed:', error);
      toast({
        title: "Clear Failed",
        description: requestFailure(error).message || "Failed to clear Harmony Hub activity devices",
        variant: "destructive"
      });
    } finally {
      setClearingHarmonyDevices(false);
    }
  };

  const handleResetSettings = async () => {
    setResettingSettings(true);
    try {
      console.log('Resetting settings to defaults...');
      const response = await resetSettingsToDefaults();

      if (response.success) {
        toast({
          title: "Settings Reset",
          description: "All settings have been reset to defaults"
        });
      }
    } catch (error) {
      console.error('Reset settings failed:', error);
      toast({
        title: "Reset Failed",
        description: requestFailure(error).message || "Failed to reset settings",
        variant: "destructive"
      });
    } finally {
      setResettingSettings(false);
    }
  };

  const handleManualDeviceReboot = async () => {
    const confirmed = window.confirm(
      "Reboot the entire HomeBrain device now? This runs sudo reboot on the host."
    )
    if (!confirmed) {
      return
    }

    setRebootingDevice(true)
    try {
      const response = await triggerDeviceReboot()
      toast({
        title: "Device reboot dispatched",
        description: response.message || "HomeBrain issued the whole-device reboot command."
      })
    } catch (error) {
      console.error("Device reboot failed:", error)
      toast({
        title: "Reboot failed",
        description: requestFailure(error).message || "Failed to dispatch the device reboot command.",
        variant: "destructive"
      })
    } finally {
      setRebootingDevice(false)
    }
  }

  const handleClearSTIntegration = async () => {
    setClearingSTIntegration(true);
    try {
      console.log('Clearing SmartThings integration...');
      const response = await clearSmartThingsIntegration();

      if (response.success) {
        toast({
          title: "Integration Cleared",
          description: "SmartThings integration configuration cleared"
        });
        loadSmartThingsStatus();
      }
    } catch (error) {
      console.error('Clear SmartThings integration failed:', error);
      toast({
        title: "Clear Failed",
        description: requestFailure(error).message || "Failed to clear SmartThings integration",
        variant: "destructive"
      });
    } finally {
      setClearingSTIntegration(false);
    }
  };

  const handleClearVoiceHistory = async () => {
    setClearingVoiceHistory(true);
    try {
      console.log('Clearing voice command history...');
      const response = await clearVoiceCommandHistory();

      if (response.success) {
        toast({
          title: "History Cleared",
          description: `Successfully cleared ${response.deletedCount} voice commands`
        });
      }
    } catch (error) {
      console.error('Clear voice history failed:', error);
      toast({
        title: "Clear Failed",
        description: requestFailure(error).message || "Failed to clear voice command history",
        variant: "destructive"
      });
    } finally {
      setClearingVoiceHistory(false);
    }
  };

  const handleHealthCheck = async () => {
    setRunningHealthCheck(true);
    try {
      console.log('Running system health check...');
      const response = await performHealthCheck();

      if (response.success) {
        setHealthData(response.health);
        toast({
          title: "Health Check Complete",
          description: "System health check completed successfully"
        });
      }
    } catch (error) {
      console.error('Health check failed:', error);
      toast({
        title: "Health Check Failed",
        description: requestFailure(error).message || "Failed to perform health check",
        variant: "destructive"
      });
    } finally {
      setRunningHealthCheck(false);
    }
  };

  const handleExportConfig = async () => {
    setExportingConfig(true);
    try {
      console.log('Exporting configuration...');
      const response = await exportConfiguration();

      if (response.success) {
        // Download the configuration as JSON file
        const blob = new Blob([JSON.stringify(response.config, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `homebrain-config-${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        toast({
          title: "Export Complete",
          description: "Configuration exported successfully"
        });
      }
    } catch (error) {
      console.error('Export config failed:', error);
      toast({
        title: "Export Failed",
        description: requestFailure(error).message || "Failed to export configuration",
        variant: "destructive"
      });
    } finally {
      setExportingConfig(false);
    }
  };

  const handleCreateFullBackup = async () => {
    setCreatingFullBackup(true)
    try {
      const response = await downloadDisasterRecoveryBackup()
      const url = URL.createObjectURL(response.blob)
      const link = document.createElement("a")
      link.href = url
      link.download = response.filename || `homebrain-backup-${new Date().toISOString().split("T")[0]}.tar.gz`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)

      toast({
        title: "Backup Complete",
        description: "Full disaster recovery backup downloaded successfully."
      })
    } catch (error: any) {
      console.error("Failed to create full backup:", error)
      toast({
        title: "Backup Failed",
        description: error?.message || "Unable to create a full disaster recovery backup.",
        variant: "destructive"
      })
    } finally {
      setCreatingFullBackup(false)
    }
  }

  const handlePushDynamicDnsUpdates = async () => {
    setPushingDynamicDns(true)
    try {
      const response = await pushDynamicDnsUpdatesNow()
      toast({
        title: "Dynamic DNS pushed",
        description: response.message || `Updated ${response.result?.records?.length || 0} DNS record(s).`,
      })
      // Refresh status without resetting the form and losing unsaved edits.
      const settingsResponse = await getSettings()
      if (settingsResponse.success && settingsResponse.settings) {
        applyDynamicDnsStatus(settingsResponse.settings, (key, value) => setValue(key, value))
      }
    } catch (error: any) {
      toast({
        title: "Dynamic DNS push failed",
        description: error?.message || "Unable to push Dynamic DNS updates.",
        variant: "destructive",
      })
    } finally {
      setPushingDynamicDns(false)
    }
  }

  const buildSmbBackupPayload = (options: { includeConfirmation?: boolean } = {}) => {
    const payload: any = {
      useSavedSettings: true,
      shareUrl: smbBackupShareUrl.trim(),
      remoteDirectory: smbBackupRemoteDirectory.trim(),
      username: smbBackupUsername.trim(),
      domain: smbBackupDomain.trim(),
      retentionCount: smbBackupRetentionCount
    }

    if (smbBackupPassword && !isMaskedSecretPlaceholder(smbBackupPassword)) {
      payload.password = smbBackupPassword
    }

    if (options.includeConfirmation) {
      payload.confirmBackup = smbBackupConfirm.trim()
    }

    return payload
  }

  const handleTestSmbBackupConnection = async () => {
    if (!smbBackupShareUrl.trim()) {
      toast({
        title: "SMB Share Required",
        description: "Enter an SMB share like smb://server/share/HomeBrain or //server/share/HomeBrain.",
        variant: "destructive"
      })
      return
    }

    setTestingSmbBackup(true)
    try {
      const response = await testSmbDisasterRecoveryBackup(buildSmbBackupPayload())
      toast({
        title: "SMB Test Passed",
        description: response.message || "HomeBrain wrote, listed, and removed a test file on the SMB share."
      })
    } catch (error: any) {
      console.error("Failed to test SMB backup target:", error)
      toast({
        title: "SMB Test Failed",
        description: error?.message || "Unable to write to the SMB backup share.",
        variant: "destructive"
      })
    } finally {
      setTestingSmbBackup(false)
    }
  }

  const handleCreateSmbBackup = async () => {
    if (!isLocalBackup && !smbBackupShareUrl.trim()) {
      toast({
        title: "SMB Share Required",
        description: "Enter an SMB share like smb://server/share/HomeBrain or //server/share/HomeBrain.",
        variant: "destructive"
      })
      return
    }

    setCreatingSmbBackup(true)
    try {
      const response = isLocalBackup
        ? await startLocalDisasterRecoveryBackup(smbBackupConfirm.trim().toUpperCase())
        : await startSmbDisasterRecoveryBackup(buildSmbBackupPayload({ includeConfirmation: true }))
      setLatestBackupJob(response.job || null)
      setValue("smbBackupPassword", "")
      setSmbBackupConfirm("")
      toast({
        title: "SMB Backup Started",
        description: response.message || "HomeBrain is creating a disaster recovery archive and saving it to the SMB share."
      })
    } catch (error: any) {
      console.error("Failed to create SMB backup:", error)
      toast({
        title: "Backup Failed",
        description: error?.message || "Unable to save the disaster recovery backup.",
        variant: "destructive"
      })
    } finally {
      setCreatingSmbBackup(false)
    }
  }

  const handleRestoreBackupSelection = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null
    setSelectedRestoreBackup(file)
  }

  const handleRestoreFromBackup = async () => {
    if (!selectedRestoreBackup) {
      toast({
        title: "No Backup Selected",
        description: "Choose a HomeBrain backup archive before starting a restore.",
        variant: "destructive"
      })
      return
    }

    const confirmed = window.confirm(
      "This will replace the current HomeBrain database and persisted files, then restart HomeBrain. Continue?"
    )
    if (!confirmed) {
      return
    }

    setRestoringBackup(true)
    try {
      const response = await uploadDisasterRecoveryBackup(selectedRestoreBackup)
      if (response?.success) {
        setLatestRestoreJob(response.job ? {
          ...response.job,
          message: response.message || response.job.message
        } : null)
        setSelectedRestoreBackup(null)
        toast({
          title: "Restore Started",
          description: response.message || "Restore queued. HomeBrain will go temporarily offline while it is applied."
        })
      }
    } catch (error: any) {
      console.error("Failed to start restore:", error)
      toast({
        title: "Restore Failed",
        description: error?.message || "Unable to start the disaster recovery restore.",
        variant: "destructive"
      })
    } finally {
      setRestoringBackup(false)
    }
  }

  // LLM Priority List handlers
  const movePriorityUp = (index: number) => {
    if (index === 0) return; // Already at top
    const newList = [...llmPriorityList];
    [newList[index - 1], newList[index]] = [newList[index], newList[index - 1]];
    setLlmPriorityList(newList);
  };

  const movePriorityDown = (index: number) => {
    if (index === llmPriorityList.length - 1) return; // Already at bottom
    const newList = [...llmPriorityList];
    [newList[index], newList[index + 1]] = [newList[index + 1], newList[index]];
    setLlmPriorityList(newList);
  };

  const handleSavePriorityList = async () => {
    setSavingPriority(true);
    try {
      console.log('Saving LLM priority list:', llmPriorityList);
      const response = await updateLLMPriorityList(llmPriorityList);

      if (response.success) {
        toast({
          title: "Priority List Saved",
          description: "LLM priority list has been updated successfully"
        });
      }
    } catch (error) {
      console.error('Failed to save LLM priority list:', error);
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to save LLM priority list",
        variant: "destructive"
      });
    } finally {
      setSavingPriority(false);
    }
  };

  const getProviderDisplayName = (provider: string) => {
    const names: Record<string, string> = {
      'openai': 'OpenAI',
      'anthropic': 'Anthropic Claude',
      'local': 'Local LLM',
      'codex': 'Codex CLI'
    }
    return names[provider] || provider;
  };

  const getProviderIcon = (provider: string) => {
    const icons: Record<string, React.JSX.Element> = {
      'openai': <Cpu className="h-4 w-4 text-blue-600" />,
      'anthropic': <Cpu className="h-4 w-4 text-orange-600" />,
      'local': <Server className="h-4 w-4 text-green-600" />,
      'codex': <Command className="h-4 w-4 text-sky-600" />
    }
    return icons[provider] || <Brain className="h-4 w-4" />;
  };

  const formatHarmonyTimestamp = (value: string | Date | null | undefined) => {
    if (!value) {
      return "Never";
    }

    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return "Unknown";
    }

    return parsed.toLocaleString();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            Settings
          </h1>
          <p className="text-muted-foreground mt-2">
            Configure your Home Brain system preferences
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit(handleSaveSettings)} autoComplete="off">
        <Tabs value={activeSettingsTab} onValueChange={setActiveSettingsTab} className="space-y-6">
          <TabsList className="h-auto flex-wrap gap-1 bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 p-1">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="voice">Voice & Audio</TabsTrigger>
            <TabsTrigger value="integrations">Integrations</TabsTrigger>
            <TabsTrigger value="hardware-orbs">Hardware Orbs</TabsTrigger>
            <TabsTrigger value="sensor-fleet">Sensor Fleet</TabsTrigger>
            <TabsTrigger value="command-coordinator">Command Control</TabsTrigger>
            <TabsTrigger value="security">Security</TabsTrigger>
            <TabsTrigger value="resources">System Resources</TabsTrigger>
            <TabsTrigger value="dynamic-dns">Dynamic DNS</TabsTrigger>
            <TabsTrigger value="maintenance">Maintenance</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="space-y-6">
            <IndoorClimateSourceCard />
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Home className="h-5 w-5 text-blue-600" />
                  Location & Time
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Location</label>
                    <Input
                      {...register("location")}
                      placeholder="City, State"
                      className="mt-1"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Used for sunrise/sunset workflows
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium">Timezone</label>
                    <Select value={watch("timezone")} onValueChange={(value) => setValue("timezone", value)}>
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select timezone" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="America/New_York">Eastern Time</SelectItem>
                        <SelectItem value="America/Chicago">Central Time</SelectItem>
                        <SelectItem value="America/Denver">Mountain Time</SelectItem>
                        <SelectItem value="America/Los_Angeles">Pacific Time</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-green-600" />
                  Notifications
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">Enable Notifications</p>
                    <p className="text-sm text-muted-foreground">
                      Receive notifications for device status and workflow activity
                    </p>
                  </div>
                  <Switch checked={watch("enableNotifications")} onCheckedChange={(checked) => setValue("enableNotifications", checked)} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">Voice Confirmations</p>
                    <p className="text-sm text-muted-foreground">
                      Hear spoken confirmations for voice commands
                    </p>
                  </div>
                  <Switch checked={watch("enableVoiceConfirmation")} onCheckedChange={(checked) => setValue("enableVoiceConfirmation", checked)} />
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="voice" className="space-y-6">
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Mic className="h-5 w-5 text-blue-600" />
                  Voice Recognition
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <label className="text-sm font-medium">Wake Word Sensitivity</label>
                  <div className="mt-2 space-y-2">
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.1"
                      {...register("wakeWordSensitivity")}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Less Sensitive</span>
                      <span>More Sensitive</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-sm font-medium">Microphone Sensitivity</label>
                  <div className="mt-2 space-y-2">
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.1"
                      {...register("microphoneSensitivity")}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Quiet</span>
                      <span>Loud</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Cpu className="h-5 w-5 text-indigo-600" />
                  Speech-to-Text Pipeline
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Provider</label>
                    <Select
                      value={sttProviderValue}
                      onValueChange={(value) => {
                        setValue("sttProvider", value)
                        if (value === "local" && !localWhisperModels.includes(sttModelValue)) {
                          setValue("sttModel", "small")
                        }
                        if (value === "lan_whisper" && !sttModelValue) {
                          setValue("sttModel", "large-v3")
                        }
                        if (value === "openai" && !openaiSttModels.includes(sttModelValue)) {
                          setValue("sttModel", "gpt-4o-mini-transcribe")
                        }
                      }}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select provider" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="openai">OpenAI Whisper API (Cloud)</SelectItem>
                        <SelectItem value="local">On-device Whisper (Local)</SelectItem>
                        <SelectItem value="lan_whisper">LAN Whisper Server</SelectItem>
                      </SelectContent>
                    </Select>
                      <p className="text-xs text-muted-foreground mt-1">
                      {sttProviderValue === "local"
                        ? "Audio stays on this HomeBrain host and is processed locally."
                        : sttProviderValue === "lan_whisper"
                          ? "Audio is sent to your OpenAI-compatible Whisper server on the LAN."
                          : "Audio is sent securely to OpenAI for transcription."}
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium">Recognition Language</label>
                    <Select value={sttLanguageValue} onValueChange={(value) => setValue("sttLanguage", value)}>
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select language" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="en">English (en)</SelectItem>
                        <SelectItem value="auto">Auto Detect</SelectItem>
                        <SelectItem value="es">Spanish (es)</SelectItem>
                        <SelectItem value="fr">French (fr)</SelectItem>
                        <SelectItem value="de">German (de)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">
                      Choose “Auto Detect” to let Whisper determine the spoken language automatically.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">
                      {sttProviderValue === "local"
                        ? "Local Whisper Model"
                        : sttProviderValue === "lan_whisper"
                          ? "LAN Whisper Model"
                          : "Cloud Model"}
                    </label>
                    {sttProviderValue === "lan_whisper" ? (
                      <Input
                        className="mt-1"
                        value={sttModelValue}
                        onChange={(event) => setValue("sttModel", event.target.value)}
                        placeholder="large-v3"
                      />
                    ) : (
                      <Select value={sttModelValue} onValueChange={(value) => setValue("sttModel", value)}>
                        <SelectTrigger className="mt-1">
                          <SelectValue placeholder="Select model" />
                        </SelectTrigger>
                        <SelectContent>
                          {sttProviderValue === "local" ? (
                            <>
                              <SelectItem value="tiny">tiny (fastest, least accurate)</SelectItem>
                              <SelectItem value="base">base (balanced)</SelectItem>
                              <SelectItem value="small">small (recommended)</SelectItem>
                              <SelectItem value="small.en">small.en (English-optimized)</SelectItem>
                              <SelectItem value="medium">medium (highest accuracy)</SelectItem>
                            </>
                          ) : (
                            <>
                              <SelectItem value="gpt-4o-mini-transcribe">gpt-4o-mini-transcribe</SelectItem>
                              <SelectItem value="gpt-4o-mini-transcribe-latest">
                                gpt-4o-mini-transcribe-latest
                              </SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      {sttProviderValue === "local"
                        ? "Manage downloads and GPU settings on the Whisper Management page."
                        : sttProviderValue === "lan_whisper"
                          ? "Model name is passed through to your LAN Whisper service."
                          : "Uses OpenAI’s managed Whisper models via the Audio Transcriptions API."}
                    </p>
                  </div>
                  <div className="rounded-lg border border-dashed border-indigo-200 bg-indigo-50/60 p-4 text-sm text-indigo-900 dark:border-indigo-800 dark:bg-indigo-900/20 dark:text-indigo-100">
                    {sttProviderValue === "local" ? (
                      <>
                        <p>Keep the on-device service healthy to ensure instant transcription.</p>
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-3"
                          onClick={() => navigate("/whisper")}
                        >
                          Open Whisper Management
                        </Button>
                      </>
                    ) : sttProviderValue === "lan_whisper" ? (
                      <>
                        <p>Point this at an OpenAI-compatible <code>/v1/audio/transcriptions</code> service on your 2060 host.</p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="mt-3"
                          onClick={handleTestLanWhisper}
                          disabled={testingLanWhisper}
                        >
                          {testingLanWhisper ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                              Testing...
                            </>
                          ) : (
                            <>
                              <TestTube className="h-4 w-4 mr-2" />
                              Test LAN Whisper
                            </>
                          )}
                        </Button>
                      </>
                    ) : (
                      <>
                        <p>Ensure your OpenAI API key has access to Whisper transcription models.</p>
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-3"
                          onClick={() =>
                            window.open("https://platform.openai.com/account/api-keys", "_blank", "noopener")
                          }
                        >
                          Open OpenAI Dashboard
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {sttProviderValue === "lan_whisper" && (
                  <div className="grid gap-4 md:grid-cols-[1fr_0.7fr_0.35fr]">
                    <div>
                      <label className="text-sm font-medium">LAN Whisper Endpoint</label>
                      <Input
                        {...register("lanWhisperEndpoint")}
                        className="mt-1"
                        placeholder="http://192.168.2.x:8000"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">LAN Whisper API Key</label>
                      <Input
                        {...register("lanWhisperApiKey")}
                        type="password"
                        className="mt-1"
                        placeholder={isMaskedSecretPlaceholder(watch("lanWhisperApiKey")) ? "API key configured" : "Optional"}
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">Timeout ms</label>
                      <Input
                        {...register("lanWhisperTimeoutMs")}
                        type="number"
                        min={1000}
                        max={120000}
                        className="mt-1"
                      />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <div id="wake-word-models" className="scroll-mt-24">
              <WakeWordManager />
            </div>

            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Volume2 className="h-5 w-5 text-purple-600" />
                  Audio Output
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <label className="text-sm font-medium">Voice Response Volume</label>
                  <div className="mt-2 space-y-2">
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.1"
                      {...register("voiceVolume")}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Quiet</span>
                      <span>Loud</span>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">TTS Provider</label>
                    <Select
                      value={ttsProviderValue}
                      onValueChange={(value) => {
                        setValue("ttsProvider", value)
                        setValue("ttsProviderPriorityList", value === "s2_pro" ? ["s2_pro", "elevenlabs"] : ["elevenlabs", "s2_pro"])
                      }}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select TTS provider" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="s2_pro">S2 Pro (LAN)</SelectItem>
                        <SelectItem value="elevenlabs">ElevenLabs</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">
                      HomeBrain tries the selected provider first and keeps the other as fallback when configured.
                    </p>
                  </div>

                  {ttsProviderValue === "elevenlabs" ? (
                    <div>
                      <label className="text-sm font-medium">ElevenLabs API Key</label>
                      <div className="flex gap-2 mt-1">
                        <Input
                          {...register("elevenlabsApiKey")}
                          type="password"
                          placeholder={isMaskedSecretPlaceholder(watch("elevenlabsApiKey")) ? "API key configured" : "Enter ElevenLabs API key"}
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={handleTestElevenLabsKey}
                          disabled={testingApiKey}
                          className="shrink-0"
                        >
                          {testingApiKey ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                              Testing...
                            </>
                          ) : (
                            <>
                              <TestTube className="h-4 w-4 mr-2" />
                              Test Key
                            </>
                          )}
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        Uses the stored key when the field shows configured. Enter a new key to replace it.
                      </p>
                    </div>
                  ) : (
                    <div>
                      <label className="text-sm font-medium">S2 Pro Endpoint</label>
                      <Input
                        {...register("s2ProEndpoint")}
                        className="mt-1"
                        placeholder="http://192.168.2.x:7860"
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        Supports common local endpoints like <code>/v1/audio/speech</code>, <code>/tts</code>, and <code>/text-to-speech</code>.
                      </p>
                    </div>
                  )}
                </div>

                {ttsProviderValue === "elevenlabs" ? (
                  <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                    <div>
                      <label className="text-sm font-medium">ElevenLabs Default Voice</label>
                      <Input
                        {...register("elevenlabsDefaultVoiceId")}
                        className="mt-1"
                        list="elevenlabs-tts-voices"
                        placeholder="Voice ID"
                      />
                      <datalist id="elevenlabs-tts-voices">
                        {elevenLabsVoices.map((voice) => (
                          <option key={voice.id} value={voice.id}>
                            {voice.name}
                          </option>
                        ))}
                      </datalist>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleQueryElevenLabsVoices}
                        disabled={loadingElevenLabsVoices}
                      >
                        {loadingElevenLabsVoices ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Querying...
                          </>
                        ) : (
                          <>
                            <RefreshCw className="h-4 w-4 mr-2" />
                            Query Voices
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleTestElevenLabsTts}
                        disabled={testingElevenLabsTts}
                      >
                        {testingElevenLabsTts ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <TestTube className="h-4 w-4 mr-2" />
                            Test
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handlePreviewElevenLabsTts}
                        disabled={previewingElevenLabsTts}
                      >
                        {previewingElevenLabsTts ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Playing...
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-4 w-4 mr-2" />
                            Preview
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid gap-4 md:grid-cols-4">
                      <div>
                        <label className="text-sm font-medium">S2 API Key</label>
                        <Input
                          {...register("s2ProApiKey")}
                          type="password"
                          className="mt-1"
                          placeholder={isMaskedSecretPlaceholder(watch("s2ProApiKey")) ? "API key configured" : "Optional"}
                        />
                      </div>
                      <div>
                        <label className="text-sm font-medium">S2 Model</label>
                        <Input
                          {...register("s2ProModel")}
                          className="mt-1"
                          placeholder="s2-pro"
                        />
                      </div>
                      <div>
                        <label className="text-sm font-medium">Output Format</label>
                        <Select value={s2ProOutputFormatValue} onValueChange={(value) => setValue("s2ProOutputFormat", value)}>
                          <SelectTrigger className="mt-1">
                            <SelectValue placeholder="Format" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="mp3">MP3</SelectItem>
                            <SelectItem value="wav">WAV</SelectItem>
                            <SelectItem value="opus">Opus</SelectItem>
                            <SelectItem value="flac">FLAC</SelectItem>
                            <SelectItem value="pcm">PCM</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <label className="text-sm font-medium">Timeout ms</label>
                        <Input
                          {...register("s2ProTimeoutMs")}
                          type="number"
                          min={1000}
                          max={120000}
                          className="mt-1"
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                      <div>
                        <label className="text-sm font-medium">S2 Default Voice</label>
                        <Input
                          {...register("s2ProDefaultVoiceId")}
                          className="mt-1"
                          list="s2-pro-voices"
                          placeholder="default"
                        />
                        <datalist id="s2-pro-voices">
                          {s2Voices.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name}
                            </option>
                          ))}
                        </datalist>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={handleQueryS2Voices}
                          disabled={loadingS2Voices}
                        >
                          {loadingS2Voices ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                              Querying...
                            </>
                          ) : (
                            <>
                              <RefreshCw className="h-4 w-4 mr-2" />
                              Query Voices
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={handleTestS2Pro}
                          disabled={testingS2Pro}
                        >
                          {testingS2Pro ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                              Testing...
                            </>
                          ) : (
                            <>
                              <TestTube className="h-4 w-4 mr-2" />
                              Test
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={handlePreviewS2Pro}
                          disabled={previewingS2Pro}
                        >
                          {previewingS2Pro ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                              Playing...
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-4 w-4 mr-2" />
                              Preview
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="integrations" className="space-y-6">
            <Tabs value={activeIntegrationTab} onValueChange={setActiveIntegrationTab} className="space-y-6">
              <div className="space-y-2">
                <h2 className="text-lg font-semibold">Integration Settings</h2>
                <p className="text-sm text-muted-foreground">
                  Choose a tab to jump directly to the integration you want to configure.
                </p>
              </div>

              <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 p-1">
                <TabsTrigger value="modules">Modules</TabsTrigger>
                <TabsTrigger value="alexa">Alexa</TabsTrigger>
                <TabsTrigger value="codex-skill">Codex Skill</TabsTrigger>
                <TabsTrigger value="openclaw">OpenClaw</TabsTrigger>
                <TabsTrigger value="sense">Sense Energy</TabsTrigger>
                <TabsTrigger value="midea">Theater AC</TabsTrigger>
                <TabsTrigger value="deco">Deco Network</TabsTrigger>
                <TabsTrigger value="econet">Rheem Water Heater</TabsTrigger>
                <TabsTrigger value="tempest">Tempest</TabsTrigger>
                <TabsTrigger value="govee">Govee Indoor Air</TabsTrigger>
                <TabsTrigger value="rainmachine">RainMachine</TabsTrigger>
                <TabsTrigger value="devices">Device Integrations</TabsTrigger>
                <TabsTrigger value="ecobee">Ecobee</TabsTrigger>
                <TabsTrigger value="keys">API Keys</TabsTrigger>
                <TabsTrigger value="ai">AI / LLM</TabsTrigger>
                <TabsTrigger value="priority">LLM Priority</TabsTrigger>
              </TabsList>

              <TabsContent value="modules" className="space-y-6">
                <IntegrationModulesPanel />
              </TabsContent>

              <TabsContent value="alexa" className="space-y-6">
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <CardTitle className="flex items-center gap-2">
                    <Command className="h-5 w-5 text-emerald-600" />
                    Alexa Integration
                  </CardTitle>
                  <Button type="button" variant="outline" size="sm" onClick={() => navigate("/alexa-broker")}>
                    Open Broker Manager
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Hub Status</p>
                    <p className="mt-1 text-lg font-semibold">
                      {loadingAlexaSummary
                        ? "Loading..."
                        : alexaSummary?.status === "paired"
                          ? `Paired (${alexaSummary?.mode || "private"})`
                          : "Not paired"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Hub ID: {alexaSummary?.hubId || "Preparing local Alexa bridge"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Exposure Registry</p>
                    <p className="mt-1 text-lg font-semibold">
                      {alexaSummary?.exposureStats?.valid ?? 0} valid / {alexaSummary?.exposureStats?.enabled ?? 0} enabled
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Devices, groups, scenes, and eligible manual workflows can be projected to Alexa.
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Linked Households</p>
                    <p className="mt-1 text-lg font-semibold">{Array.isArray(alexaSummary?.linkedAccounts) ? alexaSummary.linkedAccounts.filter((account: any) => account?.status === 'linked').length : 0}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {alexaSummary?.brokerBaseUrl
                        ? `Broker: ${alexaSummary.brokerBaseUrl}`
                        : "Pair a broker to enable account linking and proactive events."}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Broker Queue</p>
                    <p className="mt-1 text-lg font-semibold">
                      {alexaSummary?.brokerDelivery?.available
                        ? `${alexaSummary.brokerDelivery.queuedCount ?? 0} queued`
                        : "Unavailable"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {alexaSummary?.brokerDelivery?.available
                        ? `${alexaSummary.brokerDelivery.failedCount ?? 0} failed • ${alexaSummary.brokerDelivery.deliveredCount ?? 0} delivered`
                        : alexaSummary?.brokerDelivery?.reason || "Pair the broker to monitor proactive Alexa event delivery."}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Permission Grants</p>
                    <p className="mt-1 text-lg font-semibold">
                      {alexaSummary?.brokerDelivery?.available
                        ? `${alexaSummary.brokerDelivery.activeGrantCount ?? 0} active`
                        : "Unavailable"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Alexa event-gateway credentials for proactive discovery and state reports.
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Custom Skill Voice Users</p>
                    <p className="mt-1 text-lg font-semibold">
                      {Array.isArray(alexaSummary?.voiceUsers)
                        ? `${alexaSummary.voiceUsers.filter((entry: any) => entry?.status === "mapped").length} mapped`
                        : "Unavailable"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {alexaSummary?.customSkill?.enabled
                        ? `${alexaSummary?.voiceUsers?.length ?? 0} discovered voice user record(s)`
                        : "Pair the broker to enable the Alexa custom skill path."}
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Certification Readiness</p>
                    <div className="mt-1 flex items-center gap-2">
                      {alexaSummary?.readiness?.status === "pass" ? (
                        <CheckCircle className="h-4 w-4 text-emerald-600" />
                      ) : alexaSummary?.readiness?.status === "fail" ? (
                        <XCircle className="h-4 w-4 text-red-600" />
                      ) : (
                        <AlertCircle className="h-4 w-4 text-amber-600" />
                      )}
                      <p className="text-lg font-semibold">
                        {alexaSummary?.readiness?.status === "pass"
                          ? "Ready"
                          : alexaSummary?.readiness?.status === "fail"
                            ? "Blocked"
                            : "Needs Attention"}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {alexaSummary?.readiness?.publicOrigin
                        ? `Public origin ${alexaSummary.readiness.publicOrigin}`
                        : "Configure a public HTTPS origin and reverse-proxy route to prepare for certification."}
                    </p>
                  </div>

                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">TLS Certificate</p>
                    <p className="mt-1 text-lg font-semibold">
                      {alexaSummary?.readiness?.certificate?.status
                        ? String(alexaSummary.readiness.certificate.status).replace(/_/g, " ")
                        : "Unknown"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {alexaSummary?.readiness?.reverseProxy?.acmeEnv
                        ? `ACME ${alexaSummary.readiness.reverseProxy.acmeEnv}`
                        : "Reverse proxy has not reported an ACME environment yet."}
                      {alexaSummary?.readiness?.certificate?.servedNotAfter
                        ? ` • Expires ${new Date(alexaSummary.readiness.certificate.servedNotAfter).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>

                  <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Reverse Proxy Route</p>
                    <p className="mt-1 text-lg font-semibold">
                      {alexaSummary?.readiness?.reverseProxy?.enabled
                        ? alexaSummary.readiness.reverseProxy.hostname || "Configured"
                        : "Missing"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Validation {alexaSummary?.readiness?.reverseProxy?.validationStatus || "unknown"}
                      {alexaSummary?.readiness?.reverseProxy?.validationErrors?.length
                        ? ` • ${alexaSummary.readiness.reverseProxy.validationErrors.length} blocking issue(s)`
                        : ""}
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Broker Base URL</label>
                    <Input
                      value={alexaBrokerBaseUrl}
                      onChange={(event) => setAlexaBrokerBaseUrl(event.target.value)}
                      placeholder="https://broker.example.com"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Pairing Code</label>
                    <Input
                      value={alexaBrokerLinkCode}
                      onChange={(event) => setAlexaBrokerLinkCode(event.target.value.toUpperCase())}
                      placeholder="HBAX-XXXX-XXXX-XXXX"
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      size="sm"
                      onClick={handlePairAlexaBroker}
                      disabled={pairingAlexaBroker}
                    >
                      {pairingAlexaBroker ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Pairing...
                        </>
                      ) : (
                        "Pair Broker"
                      )}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleGenerateAlexaLinkCode("private")}
                    disabled={generatingAlexaCode !== ""}
                  >
                    {generatingAlexaCode === "private" ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Generating...
                      </>
                    ) : (
                      "Generate Private Link Code"
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleGenerateAlexaLinkCode("public")}
                    disabled={generatingAlexaCode !== ""}
                  >
                    {generatingAlexaCode === "public" ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Generating...
                      </>
                    ) : (
                      "Generate Public Link Code"
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSyncAlexaDiscovery}
                    disabled={syncingAlexaCatalog}
                  >
                    {syncingAlexaCatalog ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Syncing...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Force Discovery Sync
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={loadAlexaSummary}
                    disabled={loadingAlexaSummary}
                  >
                    Refresh Status
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleFlushAlexaEvents}
                    disabled={flushingAlexaEvents}
                  >
                    {flushingAlexaEvents ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Flushing...
                      </>
                    ) : (
                      "Flush Broker Events"
                    )}
                  </Button>
                </div>

                {latestAlexaLinkCode?.code && (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/10 p-3">
                    <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
                      Active Alexa pairing code
                    </p>
                    <p className="mt-2 font-mono text-lg">{latestAlexaLinkCode.code}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {latestAlexaLinkCode.mode === "public" ? "Public" : "Private"} mode. Expires {new Date(latestAlexaLinkCode.expiresAt).toLocaleString()}.
                    </p>
                  </div>
                )}

                {Array.isArray(alexaSummary?.recentActivity) && alexaSummary.recentActivity.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Recent Alexa activity</p>
                    <div className="space-y-2">
                      {alexaSummary.recentActivity.slice(0, 4).map((entry: any, index: number) => (
                        <div
                          key={`${entry?.type || "activity"}-${entry?.occurredAt || index}`}
                          className="rounded-md border border-border/60 bg-background/50 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-medium">{entry?.message || entry?.type || "Alexa activity"}</p>
                            <p className="text-xs text-muted-foreground">
                              {entry?.occurredAt ? new Date(entry.occurredAt).toLocaleString() : "Just now"}
                            </p>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Direction: {entry?.direction || "system"} • Status: {entry?.status || "info"}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {alexaSummary?.brokerDelivery?.available && (
                  <div className="grid gap-4 xl:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Broker Delivery Queue</p>
                      <div className="space-y-2">
                        {Array.isArray(alexaSummary?.brokerDelivery?.recentEvents) && alexaSummary.brokerDelivery.recentEvents.length > 0 ? (
                          alexaSummary.brokerDelivery.recentEvents.map((entry: any, index: number) => (
                            <div
                              key={`${entry?.eventId || entry?.kind || "event"}-${index}`}
                              className="rounded-md border border-border/60 bg-background/50 p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-medium">{entry?.kind || "Alexa event"}</p>
                                <p className="text-xs text-muted-foreground">{entry?.status || "unknown"}</p>
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Created {entry?.createdAt ? new Date(entry.createdAt).toLocaleString() : "just now"}
                                {entry?.deliveredAt ? ` • Delivered ${new Date(entry.deliveredAt).toLocaleString()}` : ""}
                              </p>
                              {entry?.lastError ? (
                                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                                  {entry.lastError}
                                </p>
                              ) : null}
                            </div>
                          ))
                        ) : (
                          <div className="rounded-md border border-dashed border-border/60 bg-background/40 p-3 text-sm text-muted-foreground">
                            No broker delivery events recorded yet.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-sm font-medium">Event Gateway Grants</p>
                      <div className="space-y-2">
                        {Array.isArray(alexaSummary?.brokerDelivery?.grants) && alexaSummary.brokerDelivery.grants.length > 0 ? (
                          alexaSummary.brokerDelivery.grants.map((entry: any, index: number) => (
                            <div
                              key={`${entry?.permissionGrantId || "grant"}-${index}`}
                              className="rounded-md border border-border/60 bg-background/50 p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-medium">{entry?.eventRegion || "NA"} grant</p>
                                <p className="text-xs text-muted-foreground">{entry?.status || "unknown"}</p>
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Account {entry?.brokerAccountId || "unknown"}
                                {entry?.lastRefreshedAt ? ` • Refreshed ${new Date(entry.lastRefreshedAt).toLocaleString()}` : ""}
                              </p>
                              {entry?.lastError ? (
                                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                                  {entry.lastError}
                                </p>
                              ) : null}
                            </div>
                          ))
                        ) : (
                          <div className="rounded-md border border-dashed border-border/60 bg-background/40 p-3 text-sm text-muted-foreground">
                            No Alexa event-gateway grants have been accepted yet.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {Array.isArray(alexaSummary?.linkedAccounts) && alexaSummary.linkedAccounts.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Linked Alexa Households</p>
                    <div className="space-y-3">
                      {alexaSummary.linkedAccounts.map((account: any, index: number) => {
                        const brokerAccountId = account?.brokerAccountId || `account-${index}`
                        const grants = getAlexaGrantsForAccount(brokerAccountId)
                        const syncActionKey = `${brokerAccountId}:sync`
                        const revokeActionKey = `${brokerAccountId}:revoke`
                        const permissions = Array.isArray(account?.permissions) ? account.permissions : []

                        return (
                          <div
                            key={brokerAccountId}
                            className="rounded-md border border-border/60 bg-background/50 p-4"
                          >
                            <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                              <div className="space-y-1">
                                <p className="text-sm font-medium">{brokerAccountId}</p>
                                <p className="text-xs text-muted-foreground">
                                  Status: {account?.status || "unknown"} • Locale: {account?.locale || "en-US"}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  Household: {account?.alexaHouseholdId || "Not reported"} • Last seen {account?.lastSeenAt ? new Date(account.lastSeenAt).toLocaleString() : "never"}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  Last discovery {account?.lastDiscoveryAt ? new Date(account.lastDiscoveryAt).toLocaleString() : "never"} • Permissions {permissions.length > 0 ? permissions.join(", ") : "none"}
                                </p>
                                {grants.length > 0 ? (
                                  <div className="pt-1 space-y-1">
                                    {grants.map((grant: any) => (
                                      <p
                                        key={grant?.permissionGrantId || `${brokerAccountId}-grant`}
                                        className="text-xs text-muted-foreground"
                                      >
                                        Grant {grant?.eventRegion || "NA"}: {grant?.status || "unknown"}
                                        {grant?.lastRefreshedAt ? ` • refreshed ${new Date(grant.lastRefreshedAt).toLocaleString()}` : ""}
                                        {grant?.lastError ? ` • ${grant.lastError}` : ""}
                                      </p>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-xs text-muted-foreground">No active event-gateway grants recorded for this household.</p>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleSyncAlexaHouseholdDiscovery(brokerAccountId)}
                                  disabled={alexaHouseholdActionKey !== ""}
                                >
                                  {alexaHouseholdActionKey === syncActionKey ? (
                                    <>
                                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                      Queueing...
                                    </>
                                  ) : (
                                    "Force Rediscovery"
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleRevokeAlexaHousehold(brokerAccountId)}
                                  disabled={alexaHouseholdActionKey !== ""}
                                >
                                  {alexaHouseholdActionKey === revokeActionKey ? (
                                    <>
                                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                      Revoking...
                                    </>
                                  ) : (
                                    "Revoke Household"
                                  )}
                                </Button>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {Array.isArray(alexaSummary?.readiness?.checks) && alexaSummary.readiness.checks.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Public Release Checklist</p>
                    <div className="space-y-2">
                      {alexaSummary.readiness.checks.map((check: any, index: number) => (
                        <div
                          key={check?.key || check?.label || `readiness-check-${index}`}
                          className="rounded-md border border-border/60 bg-background/50 p-3"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            {check?.status === "pass" ? (
                              <CheckCircle className="h-4 w-4 text-emerald-600" />
                            ) : check?.status === "fail" ? (
                              <XCircle className="h-4 w-4 text-red-600" />
                            ) : (
                              <AlertCircle className="h-4 w-4 text-amber-600" />
                            )}
                            <p className="text-sm font-medium">{check?.label || "Readiness check"}</p>
                            <Badge variant="outline" className="ml-auto capitalize">
                              {check?.status || "info"}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {check?.message || ""}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {alexaSummary?.brokerMetrics?.available && alexaSummary?.brokerMetrics?.readiness && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Broker Readiness</p>
                    <div className="grid gap-3 xl:grid-cols-2">
                      {(Array.isArray(alexaSummary.brokerMetrics.readiness.checks) ? alexaSummary.brokerMetrics.readiness.checks : []).map((check: any) => (
                        <div
                          key={check?.id || check?.label}
                          className="rounded-md border border-border/60 bg-background/50 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium">{check?.label || check?.id || "Readiness check"}</p>
                            <Badge variant={check?.status === "ok" ? "default" : check?.status === "blocked" || check?.status === "fail" ? "destructive" : "secondary"}>
                              {check?.status || "unknown"}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {check?.message || "No details available."}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {alexaSummary?.brokerAudit?.available && Array.isArray(alexaSummary?.brokerAudit?.auditLogs) && alexaSummary.brokerAudit.auditLogs.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Broker Audit Trail</p>
                    <div className="space-y-2">
                      {alexaSummary.brokerAudit.auditLogs.slice(0, 8).map((entry: any, index: number) => (
                        <div
                          key={`${entry?.auditId || entry?.createdAt || index}`}
                          className="rounded-md border border-border/60 bg-background/50 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-medium">{entry?.message || entry?.type || "Alexa broker audit"}</p>
                            <p className="text-xs text-muted-foreground">
                              {entry?.createdAt ? new Date(entry.createdAt).toLocaleString() : "Just now"}
                            </p>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Severity: {entry?.severity || "info"} • Type: {entry?.type || "info"}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {alexaSummary?.customSkill?.enabled && (
                  <div className="space-y-3">
                    <div>
                      <p className="text-sm font-medium">Custom Skill Personalization</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Manage recognized Alexa voice users, map them to HomeBrain voice profiles, and choose whether custom-skill replies use Alexa speech or ElevenLabs-hosted audio.
                      </p>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                      <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">Mapped Users</p>
                        <p className="mt-1 text-lg font-semibold">{alexaSummary?.customSkill?.mappedUsers ?? 0}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Voice users assigned to a HomeBrain profile.</p>
                      </div>
                      <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">Discovered Users</p>
                        <p className="mt-1 text-lg font-semibold">{alexaSummary?.customSkill?.voiceUsers ?? 0}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Alexa voices seen by the custom skill.</p>
                      </div>
                      <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">Public Origin</p>
                        <p className="mt-1 text-sm font-semibold break-all">{alexaSummary?.customSkill?.publicOrigin || "Not configured"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Required for ElevenLabs audio clip hosting.</p>
                      </div>
                      <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">Custom Audio</p>
                        <p className="mt-1 text-lg font-semibold">{alexaSummary?.customSkill?.customAudioAvailable ? "Ready" : "Fallback only"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">ElevenLabs clips require a public origin and signing secret.</p>
                      </div>
                    </div>

                    {Array.isArray(alexaSummary?.voiceUsers) && alexaSummary.voiceUsers.length > 0 ? (
                      <div className="space-y-3">
                        {alexaSummary.voiceUsers.map((voiceUser: any, index: number) => {
                          const voiceUserId = voiceUser?._id || `voice-user-${index}`
                          const draft = alexaVoiceUserDrafts[voiceUserId] || {}
                          const saveActionKey = `${voiceUserId}:save`
                          const deleteActionKey = `${voiceUserId}:delete`

                          return (
                            <div
                              key={voiceUserId}
                              className="rounded-md border border-border/60 bg-background/50 p-4 space-y-3"
                            >
                              <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                                <div className="space-y-1">
                                  <p className="text-sm font-medium">{voiceUser?.label || voiceUserId}</p>
                                  <p className="text-xs text-muted-foreground">
                                    Status: {voiceUser?.status || "unmapped"} • Locale: {voiceUser?.locale || "en-US"}
                                  </p>
                                  <p className="text-xs text-muted-foreground break-all">
                                    Person ID: {voiceUser?.alexaPersonId || "Not reported"} • Alexa user: {voiceUser?.alexaUserId || "Not reported"}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    Last seen {voiceUser?.lastSeenAt ? new Date(voiceUser.lastSeenAt).toLocaleString() : "never"}
                                  </p>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleSaveAlexaVoiceUser(voiceUserId)}
                                    disabled={savingAlexaVoiceUserKey !== ""}
                                  >
                                    {savingAlexaVoiceUserKey === saveActionKey ? (
                                      <>
                                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                        Saving...
                                      </>
                                    ) : (
                                      "Save Mapping"
                                    )}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleDeleteAlexaVoiceUser(voiceUser)}
                                    disabled={savingAlexaVoiceUserKey !== ""}
                                  >
                                    {savingAlexaVoiceUserKey === deleteActionKey ? (
                                      <>
                                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                        Removing...
                                      </>
                                    ) : (
                                      "Remove"
                                    )}
                                  </Button>
                                </div>
                              </div>

                              <div className="grid gap-3 xl:grid-cols-4">
                                <div>
                                  <label className="text-xs font-medium text-muted-foreground">Label</label>
                                  <Input
                                    value={draft.label ?? voiceUser?.label ?? ""}
                                    onChange={(event) => updateAlexaVoiceUserDraft(voiceUserId, { label: event.target.value })}
                                    className="mt-1"
                                  />
                                </div>
                                <div>
                                  <label className="text-xs font-medium text-muted-foreground">HomeBrain Profile</label>
                                  <Select
                                    value={draft.userProfileId ?? voiceUser?.userProfileId?._id ?? "__none__"}
                                    onValueChange={(value) => updateAlexaVoiceUserDraft(voiceUserId, { userProfileId: value === "__none__" ? "" : value })}
                                  >
                                    <SelectTrigger className="mt-1">
                                      <SelectValue placeholder="Select a profile" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="__none__">Unassigned</SelectItem>
                                      {alexaProfileOptions.map((profile: any) => (
                                        <SelectItem key={profile._id} value={profile._id}>
                                          {profile.name}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div>
                                  <label className="text-xs font-medium text-muted-foreground">Status</label>
                                  <Select
                                    value={draft.status ?? voiceUser?.status ?? "unmapped"}
                                    onValueChange={(value) => updateAlexaVoiceUserDraft(voiceUserId, { status: value })}
                                  >
                                    <SelectTrigger className="mt-1">
                                      <SelectValue placeholder="Select status" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="unmapped">Unmapped</SelectItem>
                                      <SelectItem value="mapped">Mapped</SelectItem>
                                      <SelectItem value="disabled">Disabled</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div>
                                  <label className="text-xs font-medium text-muted-foreground">Response Mode</label>
                                  <Select
                                    value={draft.responseMode ?? voiceUser?.responseMode ?? "inherit"}
                                    onValueChange={(value) => updateAlexaVoiceUserDraft(voiceUserId, { responseMode: value })}
                                  >
                                    <SelectTrigger className="mt-1">
                                      <SelectValue placeholder="Select response mode" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="inherit">Inherit profile preference</SelectItem>
                                      <SelectItem value="audio">Use ElevenLabs audio</SelectItem>
                                      <SelectItem value="ssml">Use Alexa SSML voice</SelectItem>
                                      <SelectItem value="text">Use Alexa plain speech</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="rounded-md border border-dashed border-border/60 bg-background/40 p-3 text-sm text-muted-foreground">
                        No Alexa custom-skill voice users have been discovered yet. Once someone uses the linked custom skill with speaker recognition enabled, HomeBrain will surface that voice here for mapping.
                      </div>
                    )}
                  </div>
                )}

                <p className="text-xs text-muted-foreground">
                  The hub-side Alexa bridge is active now. Per-entity Alexa exposure controls are available through the new `/api/alexa/exposures` API, and broker delivery health is surfaced here for live Alexa troubleshooting.
                </p>
              </CardContent>
            </Card>
              </TabsContent>

              <TabsContent value="codex-skill" className="space-y-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight">Codex Skill</h3>
                  <p className="text-sm text-muted-foreground">
                    Generate a HomeBrain-managed admin token for Codex, copy the live connection exports, and download the shipped <code>homebrain-live</code> skill bundle.
                  </p>
                </div>
                <CodexSkillIntegration embedded />
              </TabsContent>

              <TabsContent value="openclaw" className="space-y-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight">OpenClaw</h3>
                  <p className="text-sm text-muted-foreground">
                    Configure the external OpenClaw admin integration, rotate its HomeBrain token, and generate a Jetson-ready deployment bundle without leaving Settings.
                  </p>
                </div>
                <OpenClawIntegration embedded />
              </TabsContent>

              <TabsContent value="sense" className="space-y-6">
                <SenseIntegrationCard />
              </TabsContent>
              <TabsContent value="midea" className="space-y-6"><ApplianceIntegrationCard provider="midea" /></TabsContent>
              <TabsContent value="deco" className="space-y-6"><DecoIntegrationCard /></TabsContent>
              <TabsContent value="econet" className="space-y-6"><ApplianceIntegrationCard provider="econet" /></TabsContent>

              <TabsContent value="tempest" className="space-y-6">
                <TempestIntegrationCard />
              </TabsContent>

              <TabsContent value="govee" className="space-y-6">
                <GoveeIndoorAirIntegrationCard />
              </TabsContent>

              <TabsContent value="rainmachine" className="space-y-6">
                <RainMachineIntegrationCard />
              </TabsContent>

              <TabsContent value="devices" className="space-y-6">
                <DeviceCatalogUpdateCard />
                <MatterThreadIntegrationCard />
                <DirectRadioAdminCard />

                <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <HardDrive className="h-5 w-5 text-blue-600" />
                      INSTEON
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                <div className="space-y-3">
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input type="checkbox" {...register("insteonEnabled")} />
                      Enable INSTEON controller
                    </label>
                    <label className="text-sm font-medium">INSTEON PLM Endpoint</label>
                    <Input
                      {...register("insteonPort")}
                      placeholder="/dev/serial/by-id/... (recommended) or /dev/ttyUSB0 or tcp://192.168.1.50:9761"
                      className="mt-1"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      USB PLM local serial path (prefer /dev/serial/by-id/... for stable naming) or TCP serial bridge (for example tcp://host:9761)
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleScanInsteonPlmEndpoints}
                      disabled={scanningInsteonPorts}
                    >
                      {scanningInsteonPorts ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Scanning...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Scan USB PLMs
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleTestInsteonPlm}
                      disabled={testingInsteonPlmConnection}
                    >
                      {testingInsteonPlmConnection ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Testing...
                        </>
                      ) : (
                        <>
                          <TestTube className="h-4 w-4 mr-2" />
                          Test PLM Connection
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => loadInsteonRuntimeStatus()}
                      disabled={loadingInsteonRuntimeStatus}
                    >
                      {loadingInsteonRuntimeStatus ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Refreshing...
                        </>
                      ) : (
                        <>
                          <Activity className="h-4 w-4 mr-2" />
                          Refresh PLM Status
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleQueryInsteonLinkedStatus}
                      disabled={queryingInsteonLinkedStatus}
                    >
                      {queryingInsteonLinkedStatus ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Querying...
                        </>
                      ) : (
                        <>
                          <HardDrive className="h-4 w-4 mr-2" />
                          Query Linked Devices
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleCancelInsteonLinkedStatusQuery}
                      disabled={!queryingInsteonLinkedStatus || !insteonLinkedStatusRunId || cancellingInsteonLinkedStatusQuery}
                    >
                      {cancellingInsteonLinkedStatusQuery ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Cancelling...
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 mr-2" />
                          Cancel Query
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleStartInsteonRelink}
                      disabled={relinkingInsteon}
                    >
                      {relinkingInsteon ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Re-linking...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Re-link All Devices
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleCancelInsteonRelink}
                      disabled={!relinkingInsteon || !insteonRelinkRunId || cancellingInsteonRelink}
                    >
                      {cancellingInsteonRelink ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Cancelling...
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 mr-2" />
                          Cancel Re-link
                        </>
                      )}
                    </Button>
                  </div>

                  {insteonSerialPortCandidates.length > 0 && (
                    <div className="rounded-md border border-blue-200/70 bg-blue-50/50 dark:border-blue-900/50 dark:bg-blue-950/10 p-3 space-y-2">
                      <p className="text-xs font-medium text-blue-800 dark:text-blue-300">
                        Detected serial endpoints
                      </p>
                      <div className="space-y-2">
                        {insteonSerialPortCandidates.slice(0, 6).map((candidate, index) => {
                          const endpoint = resolveCandidateEndpoint(candidate)
                          const isSelected = endpoint === insteonPortValue.trim()
                          const aliasList = Array.isArray(candidate?.aliases)
                            ? candidate.aliases.filter((alias) => alias && alias !== candidate.path)
                            : []

                          return (
                            <div
                              key={`${candidate?.path || "port"}-${index}`}
                              className="flex flex-col gap-2 rounded-md border border-blue-200/80 bg-white/80 dark:bg-slate-900/40 p-2 md:flex-row md:items-center md:justify-between"
                            >
                              <div className="space-y-1">
                                <p className="text-xs font-mono break-all">{endpoint || candidate?.path || "Unknown endpoint"}</p>
                                <p className="text-[11px] text-muted-foreground">
                                  {candidate?.likelyInsteon ? "Likely INSTEON PLM" : "Serial device"}
                                  {candidate?.manufacturer ? ` • ${candidate.manufacturer}` : ""}
                                  {candidate?.vendorId && candidate?.productId ? ` • ${candidate.vendorId}:${candidate.productId}` : ""}
                                </p>
                                {aliasList.length > 0 && (
                                  <p className="text-[11px] text-muted-foreground break-all">
                                    Aliases: {aliasList.join(", ")}
                                  </p>
                                )}
                              </div>
                              <Button
                                type="button"
                                variant={isSelected ? "secondary" : "outline"}
                                size="sm"
                                onClick={() => handleUseDetectedInsteonEndpoint(candidate)}
                                disabled={!endpoint}
                              >
                                {isSelected ? "Selected" : "Use endpoint"}
                              </Button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {insteonRuntimeStatus && (
                    <div className="rounded-md border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/40 p-3 space-y-2">
                      <div className="flex items-start gap-2">
                        {insteonRuntimeStatus.connected ? (
                          <CheckCircle className="h-4 w-4 text-emerald-600 mt-0.5" />
                        ) : (
                          <AlertCircle className="h-4 w-4 text-amber-600 mt-0.5" />
                        )}
                        <div className="space-y-1 text-xs text-muted-foreground">
                          <p className="text-sm font-medium text-foreground">
                            {insteonRuntimeStatus.connected ? "PLM runtime connected" : "PLM runtime disconnected"}
                          </p>
                          <p>
                            Configured endpoint: <span className="font-mono">{insteonRuntimeStatus.configuredTarget || insteonPortValue.trim() || "Not configured"}</span>
                          </p>
                          <p>
                            Resolved target: <span className="font-mono">{formatInsteonConnectionTarget(insteonRuntimeStatus.resolvedTarget)}</span>
                          </p>
                          <p>
                            Active endpoint: <span className="font-mono">{insteonRuntimeStatus.port || "Not connected"}</span>
                          </p>
                          <p>
                            Serial transport: {insteonRuntimeStatus.serialTransport?.supported
                              ? `native ${insteonRuntimeStatus.serialTransport?.module || "serial"}`
                              : `bridge fallback required${insteonRuntimeStatus.serialTransport?.error ? ` (${insteonRuntimeStatus.serialTransport.error})` : ""}`}
                          </p>
                          {insteonRuntimeStatus.localSerialBridge?.active && (
                            <p>
                              Local bridge: <span className="font-mono">{`${insteonRuntimeStatus.localSerialBridge.host || "127.0.0.1"}:${insteonRuntimeStatus.localSerialBridge.port || "?"}`}</span>
                            </p>
                          )}
                          <p>
                            Verification default: <span className="font-mono">{insteonRuntimeStatus.defaults?.verificationMode || "unknown"}</span>
                            {typeof insteonRuntimeStatus.defaults?.commandTimeoutMs === "number"
                              ? ` • Command timeout: ${insteonRuntimeStatus.defaults.commandTimeoutMs}ms`
                              : ""}
                          </p>
                          <p>
                            Queue depth: {insteonRuntimeStatus.plmQueue?.depth ?? 0}
                            {insteonRuntimeStatus.plmQueue?.active?.label
                              ? ` • Active: ${insteonRuntimeStatus.plmQueue.active.label}`
                              : ""}
                          </p>
                          <p>
                            Runtime polling: {insteonRuntimeStatus.runtimeMonitoring?.started ? "running" : "paused"}
                            {typeof insteonRuntimeStatus.runtimeMonitoring?.batchSize === "number"
                              ? ` • Batch size: ${insteonRuntimeStatus.runtimeMonitoring.batchSize}`
                              : ""}
                            {typeof insteonRuntimeStatus.runtimeMonitoring?.pendingRefreshes === "number"
                              ? ` • Pending refreshes: ${insteonRuntimeStatus.runtimeMonitoring.pendingRefreshes}`
                              : ""}
                          </p>
                          {insteonRuntimeStatus.inventory && (
                            <p>
                              Persisted devices: {formatInsteonInventoryCount(insteonRuntimeStatus.inventory.persistedDeviceCount)}
                              {` • Linked to current PLM: ${formatInsteonInventoryCount(insteonRuntimeStatus.inventory.linkedDatabaseDeviceCount)}`}
                              {` • Runtime cache: ${formatInsteonInventoryCount(insteonRuntimeStatus.inventory.cachedDeviceCount)}`}
                            </p>
                          )}
                          {Array.isArray(insteonRuntimeStatus.diagnostics) && insteonRuntimeStatus.diagnostics.length > 0 && (
                            <div className="space-y-1 pt-1">
                              {insteonRuntimeStatus.diagnostics.map((diagnostic, index) => (
                                <p
                                  key={`insteon-runtime-diagnostic-${index}`}
                                  className="text-amber-700 dark:text-amber-300"
                                >
                                  Diagnostic: {diagnostic}
                                </p>
                              ))}
                            </div>
                          )}
                          {insteonRuntimeStatus.lastConnectionError && (
                            <p className="text-red-700 dark:text-red-300">
                              Last error: {insteonRuntimeStatus.lastConnectionError}
                            </p>
                          )}
                          <div className="pt-2 space-y-2">
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleRunInsteonMaintenanceAction("softReset")}
                                disabled={runningInsteonMaintenanceAction !== ""}
                              >
                                {runningInsteonMaintenanceAction === "softReset" ? (
                                  <>
                                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                    Resetting...
                                  </>
                                ) : (
                                  <>
                                    <RefreshCw className="h-4 w-4 mr-2" />
                                    Soft Reset PLM
                                  </>
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleRunInsteonMaintenanceAction("cancelActive")}
                                disabled={runningInsteonMaintenanceAction !== ""}
                              >
                                {runningInsteonMaintenanceAction === "cancelActive" ? (
                                  <>
                                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                    Cancelling...
                                  </>
                                ) : (
                                  <>
                                    <XCircle className="h-4 w-4 mr-2" />
                                    Cancel Active
                                  </>
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleRunInsteonMaintenanceAction("clearQueue")}
                                disabled={runningInsteonMaintenanceAction !== ""}
                              >
                                {runningInsteonMaintenanceAction === "clearQueue" ? (
                                  <>
                                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                    Clearing...
                                  </>
                                ) : (
                                  <>
                                    <Trash2 className="h-4 w-4 mr-2" />
                                    Clear Queue
                                  </>
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleRunInsteonMaintenanceAction(
                                  insteonRuntimeStatus.runtimeMonitoring?.started ? "pauseRuntime" : "resumeRuntime"
                                )}
                                disabled={runningInsteonMaintenanceAction !== ""}
                              >
                                {runningInsteonMaintenanceAction === "pauseRuntime" || runningInsteonMaintenanceAction === "resumeRuntime" ? (
                                  <>
                                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                    Updating...
                                  </>
                                ) : (
                                  <>
                                    <Activity className="h-4 w-4 mr-2" />
                                    {insteonRuntimeStatus.runtimeMonitoring?.started ? "Pause Polling" : "Resume Polling"}
                                  </>
                                )}
                              </Button>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              These are HomeBrain-side PLM maintenance controls. Soft reset clears HomeBrain&apos;s local PLM queue/cache, disconnects, and reconnects the transport. It does not power-cycle the USB modem hardware.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {insteonPlmTestResult && (
                    <div
                      className={`rounded-md border p-3 ${
                        insteonPlmTestResult.success
                          ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/10"
                          : "border-red-200 bg-red-50/60 dark:border-red-900/50 dark:bg-red-950/10"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {insteonPlmTestResult.success ? (
                          <CheckCircle className="h-4 w-4 text-emerald-600 mt-0.5" />
                        ) : (
                          <AlertCircle className="h-4 w-4 text-red-600 mt-0.5" />
                        )}
                        <div className="space-y-1">
                          <p className="text-sm font-medium">
                            {insteonPlmTestResult.success ? "PLM reachable" : "PLM connection failed"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {insteonPlmTestResult.message || "No additional details returned."}
                          </p>
                          {insteonPlmTestResult.port && (
                            <p className="text-xs text-muted-foreground">
                              Endpoint: <span className="font-mono">{insteonPlmTestResult.port}</span>
                            </p>
                          )}
                          {insteonPlmTestResult.autoResolvedPort && insteonPlmTestResult.requestedPort && insteonPlmTestResult.resolvedPort && (
                            <p className="text-xs text-amber-700 dark:text-amber-300">
                              Configured endpoint <span className="font-mono">{insteonPlmTestResult.requestedPort}</span> was unavailable. HomeBrain auto-resolved to <span className="font-mono">{insteonPlmTestResult.resolvedPort}</span>.
                            </p>
                          )}
                          {insteonPlmTestResult.recommendedStablePort && (
                            <p className="text-xs text-muted-foreground">
                              Recommended stable endpoint: <span className="font-mono">{insteonPlmTestResult.recommendedStablePort}</span>
                            </p>
                          )}
                          {insteonPlmTestResult.runtimeEndpoint && (
                            <p className="text-xs text-muted-foreground">
                              Runtime endpoint: <span className="font-mono">{insteonPlmTestResult.runtimeEndpoint}</span>
                            </p>
                          )}
                          {insteonPlmTestResult.plmInfo?.deviceId && (
                            <p className="text-xs text-muted-foreground">
                              PLM ID: <span className="font-mono">{insteonPlmTestResult.plmInfo.deviceId}</span>
                              {insteonPlmTestResult.plmInfo.firmwareVersion !== undefined
                                ? ` • Firmware: ${insteonPlmTestResult.plmInfo.firmwareVersion}`
                                : ""}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {(queryingInsteonLinkedStatus || insteonLinkedStatusRunLogs.length > 0) && (
                    <div className="rounded-md border border-slate-200 bg-white/70 dark:bg-slate-900/40 p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">Linked-device query log</p>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <p className="text-muted-foreground whitespace-nowrap">
                            Status: {formatLinkedStatusRunStatusLabel(insteonLinkedStatusRunStatus)}
                            {insteonLinkedStatusRunId ? ` • Run ${insteonLinkedStatusRunId.slice(0, 8)}` : ""}
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleCopyInsteonLinkedStatusLogs}
                            disabled={insteonLinkedStatusRunLogs.length === 0}
                            className="h-7 px-2"
                          >
                            <Copy className="h-3.5 w-3.5 mr-1" />
                            Copy Logs
                          </Button>
                        </div>
                      </div>
                      <div className="max-h-64 overflow-y-auto rounded border border-slate-200/70 bg-slate-950/85 p-2 font-mono text-[11px] leading-5 text-slate-100 dark:border-slate-800/70">
                        {insteonLinkedStatusRunLogs.length > 0 ? (
                          insteonLinkedStatusRunLogs.map((entry, index) => {
                            const levelClass = entry?.level === "error"
                              ? "text-red-300"
                              : entry?.level === "warn"
                                ? "text-amber-300"
                                : "text-slate-100"

                            return (
                              <p key={`insteon-linked-status-log-${index}`} className={levelClass}>
                                <span className="text-slate-400">
                                  [{entry?.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : "--:--:--"}]
                                </span> {entry?.stage ? `[${entry.stage}] ` : ""}{entry?.message || "No message"}
                              </p>
                            )
                          })
                        ) : (
                          <p className="text-slate-400">Waiting for query log output...</p>
                        )}
                      </div>
                      <p className="text-muted-foreground">
                        Log updates refresh every second while the query run is active.
                      </p>
                    </div>
                  )}

                  {(relinkingInsteon || insteonRelinkRunLogs.length > 0) && (
                    <div className="rounded-md border border-slate-200 bg-white/70 dark:bg-slate-900/40 p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">Re-link devices to PLM</p>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <p className="text-muted-foreground whitespace-nowrap">
                            Status: {formatLinkedStatusRunStatusLabel(insteonRelinkRunStatus)}
                            {insteonRelinkRunId ? ` • Run ${insteonRelinkRunId.slice(0, 8)}` : ""}
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleCopyInsteonRelinkLogs}
                            disabled={insteonRelinkRunLogs.length === 0}
                            className="h-7 px-2"
                          >
                            <Copy className="h-3.5 w-3.5 mr-1" />
                            Copy Logs
                          </Button>
                        </div>
                      </div>
                      <p className="text-muted-foreground">
                        Rebuilds the PLM all-link database so it can control your devices and hear their status changes. Runs one device at a time; a few battery/sleeping devices may need a manual set-button tap if they fail.
                      </p>
                      <div className="max-h-64 overflow-y-auto rounded border border-slate-200/70 bg-slate-950/85 p-2 font-mono text-[11px] leading-5 text-slate-100 dark:border-slate-800/70">
                        {insteonRelinkRunLogs.length > 0 ? (
                          insteonRelinkRunLogs.map((entry, index) => {
                            const levelClass = entry?.level === "error"
                              ? "text-red-300"
                              : entry?.level === "warn"
                                ? "text-amber-300"
                                : "text-slate-100"

                            return (
                              <p key={`insteon-relink-log-${index}`} className={levelClass}>
                                <span className="text-slate-400">
                                  [{entry?.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : "--:--:--"}]
                                </span> {entry?.stage ? `[${entry.stage}] ` : ""}{entry?.message || "No message"}
                              </p>
                            )
                          })
                        ) : (
                          <p className="text-slate-400">Waiting for re-link log output...</p>
                        )}
                      </div>
                      <p className="text-muted-foreground">
                        Log updates refresh every second while the re-link run is active.
                      </p>
                    </div>
                  )}

                  {insteonLinkedStatusResult && (
                    <div className="rounded-md border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/40 p-3 space-y-2">
                      <p className="text-sm font-medium">Linked-device query</p>
                      <p className="text-xs text-muted-foreground">
                        {insteonLinkedStatusResult.message || "No summary returned."}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Linked: {insteonLinkedStatusResult?.summary?.linkedDevices ?? 0} • Reachable: {insteonLinkedStatusResult?.summary?.reachable ?? 0} • Unreachable: {insteonLinkedStatusResult?.summary?.unreachable ?? 0} • Status known: {insteonLinkedStatusResult?.summary?.statusKnown ?? 0}
                      </p>
                      {insteonLinkedStatusResult?.scannedAt && (
                        <p className="text-xs text-muted-foreground">
                          Scanned: {new Date(insteonLinkedStatusResult.scannedAt).toLocaleString()}
                        </p>
                      )}
                      {Array.isArray(insteonLinkedStatusResult?.warnings) && insteonLinkedStatusResult.warnings.length > 0 && (
                        <div className="space-y-1 text-xs text-amber-700 dark:text-amber-300">
                          {insteonLinkedStatusResult.warnings.map((warning, index) => (
                            <p key={`insteon-linked-warning-${index}`}>{warning}</p>
                          ))}
                        </div>
                      )}
                      {Array.isArray(insteonLinkedStatusResult?.devices) && insteonLinkedStatusResult.devices.length > 0 && (
                        <div className="max-h-64 overflow-y-auto rounded border border-slate-200 dark:border-slate-800">
                          {insteonLinkedStatusResult.devices.map((device, index) => {
                            const addressLabel = device.displayAddress || device.address || "Unknown"
                            const reachable = device.reachable === true
                            const statusText = reachable
                              ? (device.status === null || device.status === undefined
                                ? "Reachable (status unavailable)"
                                : (device.status ? `On${typeof device.brightness === "number" ? ` • ${device.brightness}%` : ""}` : "Off"))
                              : "Unreachable"

                            return (
                              <div
                                key={`${device.address || "linked-device"}-${index}`}
                                className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-slate-200/70 px-3 py-2 text-xs last:border-b-0 dark:border-slate-800/80"
                              >
                                <div className="min-w-0 space-y-1">
                                  <p className="truncate font-medium">{device.name || `Insteon Device ${addressLabel}`}</p>
                                  <p className="font-mono text-muted-foreground">{addressLabel}</p>
                                  {device.error && (
                                    <p className="text-red-700 dark:text-red-300">{device.error}</p>
                                  )}
                                </div>
                                <div className="text-right">
                                  <p className={reachable ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}>
                                    {statusText}
                                  </p>
                                  <p className="text-muted-foreground">{device.respondedVia || "none"}</p>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-violet-200 bg-violet-50/40 dark:border-violet-900/60 dark:bg-violet-900/10 p-4 space-y-4">
                  <div className="flex items-center gap-2">
                    <Database className="h-4 w-4 text-violet-700" />
                    <div>
                      <p className="font-medium text-sm">INSTEON Migration from ISY</p>
                      <p className="text-xs text-muted-foreground">
                        Extract from ISY, preview with dry-run, then write devices/scenes to the connected USB PLM.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <label className="text-sm font-medium">ISY Host</label>
                      <Input
                        {...register("isyHost")}
                        placeholder="isy.local or 192.168.1.100"
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">ISY Port</label>
                      <Input
                        {...register("isyPort", {
                          setValueAs: (value) => {
                            if (value === "" || value === null || value === undefined) return undefined
                            const parsed = Number(value)
                            return Number.isFinite(parsed) ? parsed : undefined
                          }
                        })}
                        type="number"
                        min={1}
                        max={65535}
                        placeholder="443"
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">ISY Username</label>
                      <Input
                        {...register("isyUsername")}
                        placeholder="admin"
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">ISY Password</label>
                      <Input
                        {...register("isyPassword")}
                        type="password"
                        placeholder={isyPasswordConfigured ? "Password saved (leave blank to keep)" : "Enter ISY password"}
                        className="mt-1"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-md border border-violet-200/70 bg-white/70 dark:bg-slate-900/40 p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">Use HTTPS</p>
                        <p className="text-xs text-muted-foreground">Recommended for most ISY setups.</p>
                      </div>
                      <Switch
                        checked={isyUseHttpsValue}
                        onCheckedChange={(checked) => setValue("isyUseHttps", checked)}
                      />
                    </div>
                    <div className="rounded-md border border-violet-200/70 bg-white/70 dark:bg-slate-900/40 p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">Ignore TLS Errors</p>
                        <p className="text-xs text-muted-foreground">Enable for self-signed ISY certificates.</p>
                      </div>
                      <Switch
                        checked={isyIgnoreTlsErrorsValue}
                        onCheckedChange={(checked) => setValue("isyIgnoreTlsErrors", checked)}
                      />
                    </div>
                  </div>

                  <div className="rounded-md border border-dashed border-violet-300/70 bg-white/70 dark:bg-slate-900/40 p-3 space-y-3">
                    <p className="text-sm font-medium">Migration Scope</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">Import devices</p>
                        <Switch
                          checked={isyMigrationOptions.importDevices}
                          onCheckedChange={(checked) =>
                            setIsyMigrationOptions((prev) => ({ ...prev, importDevices: checked }))
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">Import topology (scenes/links)</p>
                        <Switch
                          checked={isyMigrationOptions.importTopology}
                          onCheckedChange={(checked) =>
                            setIsyMigrationOptions((prev) => ({ ...prev, importTopology: checked }))
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">Import workflows from ISY programs</p>
                        <Switch
                          checked={isyMigrationOptions.importPrograms}
                          onCheckedChange={(checked) =>
                            setIsyMigrationOptions((prev) => ({ ...prev, importPrograms: checked }))
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">Enable imported workflows immediately</p>
                        <Switch
                          checked={isyMigrationOptions.enableProgramWorkflows}
                          onCheckedChange={(checked) =>
                            setIsyMigrationOptions((prev) => ({ ...prev, enableProgramWorkflows: checked }))
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">Continue on errors</p>
                        <Switch
                          checked={isyMigrationOptions.continueOnError}
                          onCheckedChange={(checked) =>
                            setIsyMigrationOptions((prev) => ({ ...prev, continueOnError: checked }))
                          }
                        />
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground">Device Link Mode</label>
                        <Select
                          value={isyMigrationOptions.linkMode}
                          onValueChange={(value) =>
                            setIsyMigrationOptions((prev) => ({
                              ...prev,
                              linkMode: value === "manual" ? "manual" : "remote"
                            }))
                          }
                        >
                          <SelectTrigger className="mt-1 h-8">
                            <SelectValue placeholder="Select link mode" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="remote">Remote</SelectItem>
                            <SelectItem value="manual">Manual (set-button)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Program import translates ISY IF/THEN/ELSE into executable HomeBrain workflows, including variable math, program-to-program control, repeat/timer logic, and REST/network-resource execution (native HTTP requests when possible). Imported programs run from unified condition edge-change evaluation to keep THEN/ELSE behavior aligned.
                    </p>
                  </div>

                  <div className="flex gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleTestIsyConnection}
                      disabled={testingIsyConnection}
                    >
                      {testingIsyConnection ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Testing...
                        </>
                      ) : (
                        <>
                          <TestTube className="h-4 w-4 mr-2" />
                          Test ISY Connection
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExtractIsyData}
                      disabled={extractingIsyData}
                    >
                      {extractingIsyData ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Extracting...
                        </>
                      ) : (
                        <>
                          <List className="h-4 w-4 mr-2" />
                          Extract Metadata
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handlePreviewIsyMigration}
                      disabled={previewingIsyMigration}
                    >
                      {previewingIsyMigration ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Previewing...
                        </>
                      ) : (
                        <>
                          <Activity className="h-4 w-4 mr-2" />
                          Preview Migration (Dry Run)
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      onClick={handleRunIsyMigration}
                      disabled={runningIsyMigration}
                      className="bg-violet-600 hover:bg-violet-700 text-white"
                    >
                      {runningIsyMigration ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Running...
                        </>
                      ) : (
                        <>
                          <ArrowUp className="h-4 w-4 mr-2" />
                          Run Migration
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleCancelIsyMigration}
                      disabled={!runningIsyMigration || !isyMigrationRunId || cancellingIsyMigration || isyMigrationCancelRequested}
                    >
                      {cancellingIsyMigration ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Cancelling...
                        </>
                      ) : isyMigrationCancelRequested ? (
                        <>
                          <XCircle className="h-4 w-4 mr-2" />
                          Cancel Requested
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 mr-2" />
                          Cancel Migration
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Run Migration uses the current values above (ISY host/port/credentials, HTTPS/TLS flags, migration scope toggles, and link mode). No separate save step is required.
                  </p>

                  {(runningIsyMigration || isyMigrationRunLogs.length > 0) && (
                    <div className="rounded-md border border-violet-200 bg-white/70 dark:bg-slate-900/40 p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <p className="font-medium">Migration run log</p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleCopyIsyMigrationLogs}
                            disabled={isyMigrationRunLogs.length === 0}
                            className="h-7 px-2"
                          >
                            <Copy className="h-3.5 w-3.5 mr-1" />
                            Copy Logs
                          </Button>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
                          <p className="text-muted-foreground whitespace-nowrap">
                            Status: {formatIsyRunStatusLabel(isyMigrationRunStatus)}
                            {runningIsyMigration && isyMigrationCancelRequested ? " (cancel requested)" : ""}
                            {isyMigrationRunId ? ` • Run ${isyMigrationRunId.slice(0, 8)}` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="max-h-64 overflow-y-auto rounded border border-violet-200/70 bg-slate-950/85 p-2 font-mono text-[11px] leading-5 text-slate-100 dark:border-violet-900/60">
                        {isyMigrationRunLogs.length > 0 ? (
                          isyMigrationRunLogs.map((entry, index) => {
                            const levelClass = entry?.level === "error"
                              ? "text-red-300"
                              : entry?.level === "warn"
                                ? "text-amber-300"
                                : "text-slate-100"

                            return (
                              <p key={`isy-migration-log-${index}`} className={levelClass}>
                                <span className="text-slate-400">
                                  [{entry?.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : "--:--:--"}]
                                </span> {entry?.stage ? `[${entry.stage}] ` : ""}{entry?.message || "No message"}
                              </p>
                            )
                          })
                        ) : (
                          <p className="text-slate-400">Waiting for migration log output...</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-muted-foreground">
                          Log updates refresh every second while the migration run is active.
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleCopyIsyMigrationLogs}
                          disabled={isyMigrationRunLogs.length === 0}
                          className="h-7 px-2"
                        >
                          <Copy className="h-3.5 w-3.5 mr-1" />
                          Copy Logs
                        </Button>
                      </div>
                    </div>
                  )}

                  {isyTestResult && (
                    <div className={`rounded-md border p-3 text-xs ${isyTestResult.success ? "border-green-200 bg-green-50/70 dark:border-green-900/60 dark:bg-green-900/20" : "border-red-200 bg-red-50/70 dark:border-red-900/60 dark:bg-red-900/20"}`}>
                      <p className="font-medium">
                        Connection test: {isyTestResult.success ? "success" : "failed"}
                      </p>
                      <p className="mt-1 text-muted-foreground">{isyTestResult.message || "No response message provided."}</p>
                    </div>
                  )}

                  {isyExtractionResult && (
                    <div className="rounded-md border border-violet-200 bg-white/70 dark:bg-slate-900/40 p-3 text-xs space-y-1">
                      <p className="font-medium">Latest extraction</p>
                      <p className="text-muted-foreground">
                        {isyExtractionResult?.counts?.uniqueDeviceIds ?? 0} INSTEON device IDs from {isyExtractionResult?.counts?.nodes ?? 0} ISY nodes, {isyExtractionResult?.counts?.topologyScenes ?? 0} scenes, {isyExtractionResult?.counts?.programs ?? 0} programs.
                      </p>
                      <p className="text-muted-foreground">
                        ISY endpoint: {isyExtractionResult?.connection?.host || "unknown"}:{isyExtractionResult?.connection?.port || "?"} ({isyExtractionResult?.connection?.useHttps ? "https" : "http"})
                      </p>
                    </div>
                  )}

                  {isyMigrationResult && (
                    <div className="rounded-md border border-violet-200 bg-white/70 dark:bg-slate-900/40 p-3 text-xs space-y-1">
                      <p className="font-medium">
                        Latest migration {isyMigrationResult?.dryRun ? "preview" : "run"}: {isyMigrationResult?.success === false ? "completed with errors" : "successful"}
                      </p>
                      <p className="text-muted-foreground">{isyMigrationResult?.message || "No summary message provided."}</p>
                      <p className="text-muted-foreground">
                        Extracted counts: {isyMigrationResult?.extractedCounts?.uniqueDeviceIds ?? 0} INSTEON device IDs from {isyMigrationResult?.extractedCounts?.nodes ?? 0} ISY nodes, {isyMigrationResult?.extractedCounts?.topologyScenes ?? 0} scenes, {isyMigrationResult?.extractedCounts?.programs ?? 0} programs.
                      </p>
                      {isyMigrationResult?.devices && (
                        <p className="text-muted-foreground">
                          Device replay: {isyMigrationResult.devices.accepted ?? 0} accepted, {isyMigrationResult.devices.linked ?? 0} linked, {isyMigrationResult.devices.failed ?? 0} failed.
                        </p>
                      )}
                      {isyMigrationResult?.topology && (
                        <p className="text-muted-foreground">
                          Topology replay: {isyMigrationResult.topology.sceneCount ?? 0} scenes, {isyMigrationResult.topology.appliedScenes ?? 0} applied, {isyMigrationResult.topology.skippedExistingScenes ?? 0} already in desired state, {isyMigrationResult.topology.failedScenes ?? 0} failed.
                        </p>
                      )}
                      {isyMigrationResult?.programs && (
                        <p className="text-muted-foreground">
                          Imported workflows: {isyMigrationResult.programs.processed ?? 0} processed, {isyMigrationResult.programs.created ?? 0} created, {isyMigrationResult.programs.updated ?? 0} updated, {isyMigrationResult.programs.failed ?? 0} failed.
                        </p>
                      )}
                      {Array.isArray(isyMigrationResult?.errors) && isyMigrationResult.errors.length > 0 && (
                        <div className="pt-1 text-red-700 dark:text-red-300 space-y-1">
                          {isyMigrationResult.errors.map((error: any, index: number) => (
                            <p key={`isy-migration-error-${index}`}>
                              {(error?.stage || "stage").toString()}: {error?.error || "Unknown error"}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-900/10 p-4 space-y-4">
                  <div className="flex items-center gap-2">
                    <Tv className="h-4 w-4 text-emerald-700" />
                    <div>
                      <p className="font-medium text-sm">Logitech Harmony Hub Integration</p>
                      <p className="text-xs text-muted-foreground">
                        {loadingHarmonyStatus
                          ? "Checking Harmony Hub status..."
                          : harmonyStatus
                            ? `${harmonyStatus.knownHubCount ?? harmonyStatus.discoveredCount ?? 0} hubs known, ${harmonyStatus.discoveredCount ?? 0} currently discovered, ${harmonyStatus.trackedDevices ?? 0} Harmony Hub devices tracked`
                            : "Status unavailable"}
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="text-sm font-medium">Configured Harmony Hub IPs/Hosts (optional)</label>
                    <Input
                      {...register("harmonyHubAddresses")}
                      placeholder="192.168.1.20, 192.168.1.21"
                      className="mt-1"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Comma-separated hub addresses to include during sync, useful when discovery is blocked by VLANs/firewalls.
                    </p>
                  </div>

                  <div className="flex gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDiscoverHarmony}
                      disabled={discoveringHarmony}
                    >
                      {discoveringHarmony ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Discovering...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Discover Hubs
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => loadHarmonyHubs({ includeCommands: false, showToast: true })}
                      disabled={loadingHarmonyHubs}
                    >
                      {loadingHarmonyHubs ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Loading...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Refresh Hub Details
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSyncHarmonyDevices}
                      disabled={syncingHarmony}
                    >
                      {syncingHarmony ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Syncing...
                        </>
                      ) : (
                        <>
                          <Database className="h-4 w-4 mr-2" />
                          Sync Activities to Devices
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSyncHarmonyState}
                      disabled={syncingHarmonyState}
                    >
                      {syncingHarmonyState ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Refreshing...
                        </>
                      ) : (
                        <>
                          <Activity className="h-4 w-4 mr-2" />
                          Refresh Activity State
                        </>
                      )}
                    </Button>
                  </div>

                  {excludedHarmonyDevices.length > 0 ? (
                    <div className="rounded border border-amber-200/70 bg-amber-50/50 p-3 dark:border-amber-900/60 dark:bg-amber-950/20">
                      <p className="text-sm font-medium">Excluded Harmony devices</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        These Harmony raw devices are hidden from normal HomeBrain device and workflow lists, but you can restore them here.
                      </p>
                      <div className="mt-3 space-y-2">
                        {excludedHarmonyDevices.map((device: any) => (
                          <div key={device._id} className="flex flex-col gap-2 rounded border bg-white/70 p-3 dark:bg-slate-900/40 md:flex-row md:items-center md:justify-between">
                            <div>
                              <p className="text-sm font-medium">{device.name || "Unnamed Harmony device"}</p>
                              <p className="text-xs text-muted-foreground">
                                {(device.room || "Unassigned").toString()}
                                {device?.properties?.harmonyDeviceId ? ` • Harmony device ${device.properties.harmonyDeviceId}` : ""}
                              </p>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleRestoreExcludedHarmonyDevice(device._id, device.name || "Harmony device")}
                              disabled={restoringHarmonyDeviceId === device._id}
                            >
                              {restoringHarmonyDeviceId === device._id ? "Restoring..." : "Restore to HomeBrain"}
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {harmonyHubs.length > 0 ? (
                    <div className="space-y-2">
                      {harmonyHubs.map((hub: any) => (
                        <div key={hub.ip} className="rounded border bg-white/70 dark:bg-slate-900/40 p-3">
                          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                            <div>
                              <p className="text-sm font-medium">{hub.friendlyName || hub.ip}</p>
                              <p className="text-xs text-muted-foreground">
                                {hub.ip}
                                {hub.success === false
                                  ? ` • ${hub.error || "Unavailable"}`
                                  : ` • Current activity: ${hub.currentActivityLabel || (hub.currentActivityId === "-1" ? "Off" : hub.currentActivityId || "Unknown")}`}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Activity devices: {hub.trackedActivityDevices ?? 0} tracked, {hub.onlineActivityDevices ?? 0} online, {hub.activeActivityDevices ?? 0} active
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Device sync: {(hub.lastDeviceSyncStatus || "unknown").toString().toUpperCase()} • {formatHarmonyTimestamp(hub.lastDeviceSyncAt)}
                              </p>
                              {hub.lastDeviceSyncStatus === "failed" && hub.lastDeviceSyncError && (
                                <p className="text-xs text-red-600 dark:text-red-400">
                                  Device sync error: {hub.lastDeviceSyncError}
                                </p>
                              )}
                              <p className="text-xs text-muted-foreground">
                                Activity state sync: {(hub.lastActivitySyncStatus || "unknown").toString().toUpperCase()} • {formatHarmonyTimestamp(hub.lastActivitySyncAt)}
                              </p>
                              {hub.lastActivitySyncStatus === "failed" && hub.lastActivitySyncError && (
                                <p className="text-xs text-red-600 dark:text-red-400">
                                  State sync error: {hub.lastActivitySyncError}
                                </p>
                              )}
                              <p className="text-xs text-muted-foreground">
                                Last seen: {formatHarmonyTimestamp(hub.lastSeenAt || hub.lastSeen)}
                              </p>
                            </div>
                            {hub.success !== false && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleHarmonyQuickOff(hub.ip)}
                                disabled={harmonyQuickActionKey === `${hub.ip}:off`}
                              >
                                {harmonyQuickActionKey === `${hub.ip}:off` ? "Turning off..." : "Turn Off"}
                              </Button>
                            )}
                          </div>
                          {hub.success !== false && Array.isArray(hub.activities) && hub.activities.length > 0 && (
                            <div className="mt-2 flex gap-2 flex-wrap">
                              {hub.activities.slice(0, 4).map((activity: any) => {
                                const key = `${hub.ip}:${activity.id}`
                                return (
                                  <Button
                                    key={key}
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => handleHarmonyQuickActivityStart(hub.ip, activity.id)}
                                    disabled={harmonyQuickActionKey === key}
                                  >
                                    {harmonyQuickActionKey === key ? "Starting..." : activity.label}
                                  </Button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No Harmony Hub records yet. Use “Discover Hubs” to add and persist hubs here.
                    </p>
                  )}
                </div>
                <div className="space-y-4">
                  <div className="flex items-center gap-2 p-3 bg-blue-50/50 dark:bg-blue-950/20 rounded-lg border">
                    {getSmartThingsStatusIcon()}
                    <div>
                      <p className="font-medium text-sm">SmartThings Integration Status</p>
                      <p className="text-xs text-muted-foreground">{getSmartThingsStatusText()}</p>
                      {smartthingsStatus?.isConnected && smartthingsStatus?.deviceCount && (
                        <p className="text-xs text-green-600">{smartthingsStatus.deviceCount} devices available</p>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-4">
                    <div>
                      <label className="text-sm font-medium">SmartThings Client ID</label>
                      <Input
                        {...register("smartthingsClientId")}
                        placeholder="Enter SmartThings Client ID"
                        className="mt-1"
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        OAuth Client ID from your SmartThings Developer app
                      </p>
                    </div>

                    <div>
                      <label className="text-sm font-medium">SmartThings Client Secret</label>
                      <Input
                        {...register("smartthingsClientSecret")}
                        type="password"
                        placeholder={isMaskedSecretPlaceholder(watch("smartthingsClientSecret")) ? "Client secret configured" : "Enter SmartThings Client Secret"}
                        className="mt-1"
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        OAuth Client Secret from your SmartThings Developer app
                      </p>
                    </div>

                    <div>
                      <label className="text-sm font-medium">Redirect URI (Optional)</label>
                      <Input
                        {...register("smartthingsRedirectUri")}
                        placeholder="https://yourdomain.com/api/smartthings/callback"
                        className="mt-1"
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        Custom redirect URI (defaults to current domain + /api/smartthings/callback)
                      </p>
                    </div>

                    <div className="flex gap-2 flex-wrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleConfigureSmartThings}
                        disabled={configuringSmartThings || !watch('smartthingsClientId') || !watch('smartthingsClientSecret')}
                      >
                        {configuringSmartThings ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Configuring...
                          </>
                        ) : (
                          <>
                            <Save className="h-4 w-4 mr-2" />
                            Configure OAuth
                          </>
                        )}
                      </Button>

                      {smartthingsStatus?.isConfigured && !smartthingsStatus?.isConnected && (
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          onClick={handleConnectSmartThings}
                          className="bg-green-600 hover:bg-green-700"
                        >
                          <ExternalLink className="h-4 w-4 mr-2" />
                          Connect SmartThings
                        </Button>
                      )}

                      {smartthingsStatus?.isConnected && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleTestSmartThings}
                            disabled={testingSmartThings}
                          >
                            {testingSmartThings ? (
                              <>
                                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                                Testing...
                              </>
                            ) : (
                              <>
                                <TestTube className="h-4 w-4 mr-2" />
                                Test Connection
                              </>
                            )}
                          </Button>

                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={handleDisconnectSmartThings}
                            disabled={disconnectingSmartThings}
                          >
                            {disconnectingSmartThings ? (
                              <>
                                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                                Disconnecting...
                              </>
                            ) : (
                              <>
                                <XCircle className="h-4 w-4 mr-2" />
                                Disconnect
                              </>
                            )}
                          </Button>
                        </>
                      )}
                    </div>

                    <div className="p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg border border-yellow-200 dark:border-yellow-800">
                      <p className="text-sm text-yellow-800 dark:text-yellow-200">
                        <strong>OAuth Setup Required:</strong> To use SmartThings integration, you need to create a
                        Developer Application in the SmartThings Developer Workspace and provide the Client ID and
                        Client Secret above. The old API token method is deprecated.
                      </p>
                    </div>

                    {/* Legacy token field - kept for backward compatibility but marked as deprecated */}
                    <details className="group">
                      <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                        Legacy Token Configuration (Deprecated)
                      </summary>
                      <div className="mt-2 space-y-2">
                        <div>
                          <label className="text-sm font-medium text-muted-foreground">SmartThings Token (Legacy)</label>
                          <Input
                            {...register("smartthingsToken")}
                            type="password"
                            placeholder="Enter SmartThings API token"
                            className="mt-1 opacity-60"
                            disabled
                          />
                          <p className="text-xs text-muted-foreground mt-1">
                            <strong>Deprecated:</strong> Personal access tokens are no longer supported by SmartThings.
                            Please use OAuth configuration above.
                          </p>
                    </div>
                  </div>
                </details>

                <div className="rounded-lg border border-dashed border-blue-200 bg-blue-50/40 dark:border-blue-900/50 dark:bg-blue-900/10 p-4 space-y-4">
                  <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <div>
                      <h4 className="flex items-center gap-2 text-sm font-semibold">
                        <Shield className="h-4 w-4 text-blue-600" />
                        SmartThings Home Monitor Bridge
                      </h4>
                      <p className="text-xs text-muted-foreground mt-1">
                        Map SmartThings virtual switches so HomeBrain can read and control SmartThings Home Monitor (STHM).
                      </p>
                      {lastSthmState && (
                        <p className="text-xs text-muted-foreground mt-2">
                          Last known state:&nbsp;
                          <span className="font-medium text-foreground">{lastSthmState}</span>
                          {lastSthmUpdatedLabel ? ` — ${lastSthmUpdatedLabel}` : ""}
                        </p>
                      )}
                      {lastSthmCommandResult && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Last command:&nbsp;
                          <span className={`font-medium ${lastSthmCommandResult === 'success' ? 'text-green-700 dark:text-green-300' : 'text-red-700 dark:text-red-300'}`}>
                            {lastSthmCommandResult.toUpperCase()}
                          </span>
                          {lastSthmCommandState ? ` (${lastSthmCommandState})` : ""}
                          {lastSthmCommandAtLabel ? ` — ${lastSthmCommandAtLabel}` : ""}
                          {lastSthmCommandDeviceId ? ` — device ${lastSthmCommandDeviceId}` : ""}
                          {lastSthmCommandError ? ` — ${lastSthmCommandError}` : ""}
                        </p>
                      )}
                    </div>
                    <div className="mt-2 md:mt-0 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleRefreshSmartThingsDevices}
                        disabled={!smartthingsStatus?.isConnected || loadingSmartThingsDevices}
                      >
                        {loadingSmartThingsDevices ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Refreshing...
                          </>
                        ) : (
                          <>
                            <RefreshCw className="h-4 w-4 mr-2" />
                            Refresh Devices
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleRunSthmDiagnostics}
                        disabled={!smartthingsStatus?.isConnected || runningSthmDiagnostics}
                      >
                        {runningSthmDiagnostics ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Running...
                          </>
                        ) : (
                          "Run Diagnostics"
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="bg-white/70 dark:bg-slate-900/40 border border-blue-100 dark:border-blue-900 rounded-md p-3 text-xs text-muted-foreground space-y-1">
                    <p className="font-medium text-blue-900 dark:text-blue-200">Setup checklist</p>
                    <ol className="list-decimal list-inside space-y-1">
                      <li>Create SmartThings virtual switches for Disarm, Arm Stay, Arm Away, and optionally Silence.</li>
                      <li>
                        Make routines so changing STHM mode turns on its matching switch and turns the others off.
                      </li>
                      <li>
                        Create inverse routines so switching one of these devices on sets the corresponding STHM mode.
                      </li>
                      <li>Create a routine so turning on the silence switch turns off sirens, lights, or other response devices you want HomeBrain to quiet.</li>
                      <li>SmartThings does not expose a programmable STHM alert dismiss. The silence switch is only a workaround for your own automations.</li>
                    </ol>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <label className="text-sm font-medium">Disarm Switch</label>
                        <DevicePicker
                          devices={switchPickerDevices}
                          value={disarmSelectValue}
                          onValueChange={(value) =>
                            setSthmConfig((prev) => ({
                              ...prev,
                              disarmDeviceId: value === STHM_NOT_CONFIGURED ? "" : value
                            }))
                          }
                          disabled={!smartthingsStatus?.isConnected || loadingSmartThingsDevices || switchDevices.length === 0}
                          placeholder={smartthingsStatus?.isConnected ? "Select virtual switch" : "Connect SmartThings first"}
                          additionalGroups={[{
                            key: "none",
                            items: [{ value: STHM_NOT_CONFIGURED, label: "Not configured", keywords: ["none", "not configured"] }]
                          }]}
                        />
                      <p className="text-xs text-muted-foreground">
                        Link to the switch that turns on when STHM is disarmed.
                      </p>
                    </div>

                      <div className="space-y-2">
                        <label className="text-sm font-medium">Arm Stay Switch</label>
                        <DevicePicker
                          devices={switchPickerDevices}
                          value={armStaySelectValue}
                          onValueChange={(value) =>
                            setSthmConfig((prev) => ({
                              ...prev,
                              armStayDeviceId: value === STHM_NOT_CONFIGURED ? "" : value
                            }))
                          }
                          disabled={!smartthingsStatus?.isConnected || loadingSmartThingsDevices || switchDevices.length === 0}
                          placeholder={smartthingsStatus?.isConnected ? "Select virtual switch" : "Connect SmartThings first"}
                          additionalGroups={[{
                            key: "none",
                            items: [{ value: STHM_NOT_CONFIGURED, label: "Not configured", keywords: ["none", "not configured"] }]
                          }]}
                        />
                      <p className="text-xs text-muted-foreground">
                        Link to the switch that should be on while STHM is Armed (Stay).
                      </p>
                    </div>

                      <div className="space-y-2">
                        <label className="text-sm font-medium">Silence Switch</label>
                        <DevicePicker
                          devices={switchPickerDevices}
                          value={silenceSelectValue}
                          onValueChange={(value) =>
                            setSthmConfig((prev) => ({
                              ...prev,
                              silenceDeviceId: value === STHM_NOT_CONFIGURED ? "" : value
                            }))
                          }
                          disabled={!smartthingsStatus?.isConnected || loadingSmartThingsDevices || switchDevices.length === 0}
                          placeholder={smartthingsStatus?.isConnected ? "Select virtual switch" : "Connect SmartThings first"}
                          additionalGroups={[{
                            key: "none",
                            items: [{ value: STHM_NOT_CONFIGURED, label: "Not configured", keywords: ["none", "not configured"] }]
                          }]}
                        />
                      <p className="text-xs text-muted-foreground">
                        Optional. Link to a switch that triggers your SmartThings silence/reset routine after HomeBrain disarms and quiets alarm outputs.
                      </p>
                    </div>

                      <div className="space-y-2">
                        <label className="text-sm font-medium">Arm Away Switch</label>
                        <DevicePicker
                          devices={switchPickerDevices}
                          value={armAwaySelectValue}
                          onValueChange={(value) =>
                            setSthmConfig((prev) => ({
                              ...prev,
                              armAwayDeviceId: value === STHM_NOT_CONFIGURED ? "" : value
                            }))
                          }
                          disabled={!smartthingsStatus?.isConnected || loadingSmartThingsDevices || switchDevices.length === 0}
                          placeholder={smartthingsStatus?.isConnected ? "Select virtual switch" : "Connect SmartThings first"}
                          additionalGroups={[{
                            key: "none",
                            items: [{ value: STHM_NOT_CONFIGURED, label: "Not configured", keywords: ["none", "not configured"] }]
                          }]}
                        />
                      <p className="text-xs text-muted-foreground">
                        Link to the switch that should be on while STHM is Armed (Away).
                      </p>
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <label className="text-sm font-medium">SmartThings Location ID (optional)</label>
                      <Input
                        value={sthmConfig.locationId}
                        onChange={(event: ChangeEvent<HTMLInputElement>) =>
                          setSthmConfig((prev) => ({ ...prev, locationId: event.target.value }))
                        }
                        placeholder="Auto-detected from selected switches"
                        disabled={!smartthingsStatus?.isConnected}
                      />
                      <p className="text-xs text-muted-foreground">
                        Leave blank to allow HomeBrain to infer the location from the mapped switches.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <p className="text-xs text-muted-foreground">
                      Save after updating switch mappings so security status stays in sync.
                    </p>
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleSaveSthmConfig}
                      disabled={!smartthingsStatus?.isConnected || !allSthmSwitchesSelected || savingSthmConfig}
                      className="bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      {savingSthmConfig ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Shield className="h-4 w-4 mr-2" />
                          Save STHM Mapping
                        </>
                      )}
                    </Button>
                  </div>

                  {sthmDiagnostics && (
                    <div className="bg-white/70 dark:bg-slate-900/40 border border-blue-100 dark:border-blue-900 rounded-md p-3 text-xs space-y-2">
                      <p className="font-medium text-blue-900 dark:text-blue-200">Latest diagnostics</p>
                      <p className="text-muted-foreground">
                        Generated: {sthmDiagnostics.generatedAt ? new Date(sthmDiagnostics.generatedAt).toLocaleString() : "Unknown"}
                      </p>
                      {typeof sthmDiagnostics?.tookMs === "number" && (
                        <p className="text-muted-foreground">
                          Diagnostics time: {Math.round(sthmDiagnostics.tookMs)}ms
                        </p>
                      )}
                      {sthmDiagnostics?.fallback && (
                        <p className="text-red-700 dark:text-red-300">
                          Fallback mode: {sthmDiagnostics?.error || "Diagnostics probe failed"}
                        </p>
                      )}
                      <p className="text-muted-foreground">
                        Resolved security state:{" "}
                        <span className="font-medium text-foreground">
                          {sthmDiagnostics?.resolvedSecurityState?.armState || "Unknown"}
                        </span>
                        {sthmDiagnostics?.resolvedSecurityState?.source ? ` via ${sthmDiagnostics.resolvedSecurityState.source}` : ""}
                        {sthmDiagnostics?.resolvedSecurityState?.error ? ` (error: ${sthmDiagnostics.resolvedSecurityState.error})` : ""}
                      </p>
                      <p className="text-muted-foreground">
                        Auth mode:{" "}
                        <span className="font-medium text-foreground">{sthmDiagnostics?.auth?.mode || "unknown"}</span>
                        {typeof sthmDiagnostics?.auth?.canIssueCommands === "boolean"
                          ? ` (${sthmDiagnostics.auth.canIssueCommands ? "commands enabled" : "commands blocked"})`
                          : ""}
                      </p>
                      <div className="space-y-1 text-muted-foreground">
                        <p>
                          Disarm switch:{" "}
                          <span className="font-medium text-foreground">
                            {sthmDiagnostics?.switchStatuses?.disarm?.switchState || "unknown"}
                          </span>
                          {sthmDiagnostics?.switchStatuses?.disarm?.error ? ` (error: ${sthmDiagnostics.switchStatuses.disarm.error})` : ""}
                        </p>
                        <p>
                          Silence switch:{" "}
                          <span className="font-medium text-foreground">
                            {sthmDiagnostics?.switchStatuses?.silence?.switchState || "unknown"}
                          </span>
                          {sthmDiagnostics?.switchStatuses?.silence?.error ? ` (error: ${sthmDiagnostics.switchStatuses.silence.error})` : ""}
                        </p>
                        <p>
                          Arm Stay switch:{" "}
                          <span className="font-medium text-foreground">
                            {sthmDiagnostics?.switchStatuses?.armStay?.switchState || "unknown"}
                          </span>
                          {sthmDiagnostics?.switchStatuses?.armStay?.error ? ` (error: ${sthmDiagnostics.switchStatuses.armStay.error})` : ""}
                        </p>
                        <p>
                          Arm Away switch:{" "}
                          <span className="font-medium text-foreground">
                            {sthmDiagnostics?.switchStatuses?.armAway?.switchState || "unknown"}
                          </span>
                          {sthmDiagnostics?.switchStatuses?.armAway?.error ? ` (error: ${sthmDiagnostics.switchStatuses.armAway.error})` : ""}
                        </p>
                      </div>
                      {Array.isArray(sthmDiagnostics?.trace) && sthmDiagnostics.trace.length > 0 && (
                        <div className="pt-1 space-y-1 text-[11px] text-muted-foreground">
                          <p className="font-medium text-blue-900 dark:text-blue-200">Trace</p>
                          {sthmDiagnostics.trace.slice(-8).map((entry: any, index: number) => {
                            const details = Object.entries(entry || {})
                              .filter(([key]) => key !== "at" && key !== "event")
                              .map(([key, value]) => `${key}=${String(value)}`)
                              .join(" ");
                            return (
                              <p key={`sthm-trace-${index}`}>
                                [{entry?.at ? new Date(entry.at).toLocaleTimeString() : "?"}] {entry?.event || "event"}
                                {details ? ` ${details}` : ""}
                              </p>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {!smartthingsStatus?.isConnected && (
                    <p className="text-xs text-muted-foreground">
                      Connect SmartThings and run a device sync to populate available virtual switches.
                    </p>
                  )}
                  {smartthingsStatus?.isConnected && switchDevices.length === 0 && !loadingSmartThingsDevices && (
                    <p className="text-xs text-yellow-700 dark:text-yellow-300">
                      No switch-capable devices found yet. Create your virtual switches in SmartThings and click “Refresh Devices”.
                    </p>
                  )}
                </div>

              </div>
            </div>
          </CardContent>
        </Card>
              </TabsContent>

              <TabsContent value="ecobee" className="space-y-6">
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Home className="h-5 w-5 text-orange-600" />
                  Ecobee Integration
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-2 p-3 bg-orange-50/50 dark:bg-orange-950/20 rounded-lg border">
                  {getEcobeeStatusIcon()}
                  <div>
                    <p className="font-medium text-sm">Ecobee Integration Status</p>
                    <p className="text-xs text-muted-foreground">{getEcobeeStatusText()}</p>
                    {ecobeeStatus?.isConnected && (
                      <p className="text-xs text-green-600">
                        {ecobeeThermostatCount} thermostat{ecobeeThermostatCount === 1 ? "" : "s"} and {ecobeeSensorCount} sensor{ecobeeSensorCount === 1 ? "" : "s"} synced
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4">
                  <div className="inline-flex w-fit rounded-md border bg-muted/30 p-1">
                    <Button
                      type="button"
                      variant={ecobeeAuthMode === "web" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setEcobeeAuthMode("web")}
                    >
                      Account Login
                    </Button>
                    <Button
                      type="button"
                      variant={ecobeeAuthMode === "appKey" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setEcobeeAuthMode("appKey")}
                    >
                      App Key
                    </Button>
                  </div>

                  {ecobeeAuthMode === "web" ? (
                    <div className="grid gap-4">
                      <div>
                        <label className="text-sm font-medium">Ecobee Email</label>
                        <Input
                          type="email"
                          value={ecobeeWebCredentials.username}
                          onChange={(event: ChangeEvent<HTMLInputElement>) =>
                            setEcobeeWebCredentials((prev) => ({ ...prev, username: event.target.value }))
                          }
                          placeholder="name@example.com"
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">Ecobee Password</label>
                        <Input
                          type="password"
                          value={ecobeeWebCredentials.password}
                          onChange={(event: ChangeEvent<HTMLInputElement>) =>
                            setEcobeeWebCredentials((prev) => ({ ...prev, password: event.target.value }))
                          }
                          placeholder={ecobeeStatus?.authMode === "web" ? "Enter password to reconnect" : "Enter Ecobee password"}
                          className="mt-1"
                        />
                      </div>

                      {ecobeeStatus?.pendingMfaRequired && (
                        <div>
                          <label className="text-sm font-medium">
                            Ecobee MFA Code
                          </label>
                          <Input
                            value={ecobeeWebCredentials.mfaCode}
                            onChange={(event: ChangeEvent<HTMLInputElement>) =>
                              setEcobeeWebCredentials((prev) => ({ ...prev, mfaCode: event.target.value }))
                            }
                            placeholder={ecobeeStatus?.pendingMfa?.mfaType === "sms" ? "SMS code" : "One-time code"}
                            className="mt-1"
                          />
                        </div>
                      )}

                      <div className="flex gap-2 flex-wrap">
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          onClick={handleLoginEcobeeWithPassword}
                          disabled={
                            configuringEcobee ||
                            !ecobeeWebCredentials.username.trim() ||
                            !ecobeeWebCredentials.password
                          }
                          className="bg-green-600 hover:bg-green-700"
                        >
                          {configuringEcobee ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                              Connecting...
                            </>
                          ) : (
                            <>
                              <Key className="h-4 w-4 mr-2" />
                              Connect Account
                            </>
                          )}
                        </Button>

                        {ecobeeStatus?.pendingMfaRequired && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleSubmitEcobeeMfa}
                            disabled={configuringEcobee || !ecobeeWebCredentials.mfaCode.trim()}
                          >
                            <CheckCircle className="h-4 w-4 mr-2" />
                            Complete MFA
                          </Button>
                        )}
                      </div>

                      <div className="p-3 bg-blue-50 dark:bg-blue-950/20 rounded-lg border border-blue-200 dark:border-blue-800">
                        <p className="text-sm text-blue-800 dark:text-blue-200">
                          <strong>No App Key Required:</strong> Connect with your Ecobee account email and password. If Ecobee requires MFA, enter the code after the first login step.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-4">
                      <div>
                        <label className="text-sm font-medium">Ecobee App Key</label>
                        <Input
                          value={ecobeeConfig.clientId}
                          onChange={(event: ChangeEvent<HTMLInputElement>) =>
                            setEcobeeConfig((prev) => ({ ...prev, clientId: event.target.value }))
                          }
                          placeholder="Enter Ecobee App Key"
                          className="mt-1"
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Existing Ecobee developer App Key.
                        </p>
                      </div>

                      <div>
                        <label className="text-sm font-medium">Redirect URI (Optional)</label>
                        <Input
                          value={ecobeeConfig.redirectUri}
                          onChange={(event: ChangeEvent<HTMLInputElement>) =>
                            setEcobeeConfig((prev) => ({ ...prev, redirectUri: event.target.value }))
                          }
                          placeholder="https://yourdomain.com/api/ecobee/callback"
                          className="mt-1"
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Custom redirect URI (defaults to current domain + /api/ecobee/callback).
                        </p>
                      </div>

                      <div className="flex gap-2 flex-wrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleConfigureEcobee}
                          disabled={configuringEcobee || !ecobeeConfig.clientId.trim()}
                        >
                          {configuringEcobee ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                              Configuring...
                            </>
                          ) : (
                            <>
                              <Save className="h-4 w-4 mr-2" />
                              Configure OAuth
                            </>
                          )}
                        </Button>

                        {ecobeeStatus?.authMode === "appKey" && ecobeeStatus?.isConfigured && !ecobeeStatus?.isConnected && (
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={handleConnectEcobee}
                            className="bg-green-600 hover:bg-green-700"
                          >
                            <ExternalLink className="h-4 w-4 mr-2" />
                            Connect Ecobee
                          </Button>
                        )}
                      </div>

                      <div className="p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg border border-yellow-200 dark:border-yellow-800">
                        <p className="text-sm text-yellow-800 dark:text-yellow-200">
                          <strong>Legacy OAuth:</strong> Use this only if you already have an Ecobee developer App Key.
                        </p>
                      </div>
                    </div>
                  )}

                  {ecobeeStatus?.isConnected && (
                    <div className="flex gap-2 flex-wrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleTestEcobee}
                        disabled={testingEcobee}
                      >
                        {testingEcobee ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <TestTube className="h-4 w-4 mr-2" />
                            Test Connection
                          </>
                        )}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleRefreshEcobeeDevices}
                        disabled={loadingEcobeeDevices}
                      >
                        {loadingEcobeeDevices ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Refreshing...
                          </>
                        ) : (
                          <>
                            <RefreshCw className="h-4 w-4 mr-2" />
                            Refresh Devices
                          </>
                        )}
                      </Button>

                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={handleDisconnectEcobee}
                        disabled={disconnectingEcobee}
                      >
                        {disconnectingEcobee ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                            Disconnecting...
                          </>
                        ) : (
                          <>
                            <XCircle className="h-4 w-4 mr-2" />
                            Disconnect
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
              </TabsContent>

              <TabsContent value="keys" className="space-y-6">
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Key className="h-5 w-5 text-green-600" />
                  API Keys
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-medium">ElevenLabs API Key</label>
                  <div className="flex gap-2 mt-1">
                    <Input
                      {...register("elevenlabsApiKey")}
                      type="password"
                      placeholder={isMaskedSecretPlaceholder(watch("elevenlabsApiKey")) ? "API key configured" : "Enter ElevenLabs API key"}
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleTestElevenLabsKey}
                      disabled={testingApiKey}
                      className="shrink-0"
                    >
                      {testingApiKey ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Testing...
                        </>
                      ) : (
                        <>
                          <TestTube className="h-4 w-4 mr-2" />
                          Test
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Required for text-to-speech voice responses. If configured, field shows dots for security. Enter a new key to update or click "Test" to verify current key.
                  </p>
                </div>
              </CardContent>
            </Card>
              </TabsContent>

              <TabsContent value="ai" className="space-y-6">
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Brain className="h-5 w-5 text-purple-600" />
                  AI/LLM Providers
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <label className="text-sm font-medium">AI Provider</label>
                  <Select value={watch("llmProvider")} onValueChange={(value) => setValue("llmProvider", value)}>
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Select AI provider" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="openai">OpenAI</SelectItem>
                      <SelectItem value="codex">Codex CLI</SelectItem>
                      <SelectItem value="anthropic">Anthropic</SelectItem>
                      <SelectItem value="local">Local LLM</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground mt-1">
                    Choose your preferred AI provider for voice command processing
                  </p>
                </div>

                {/* OpenAI Settings */}
                <div className="space-y-4 p-4 border rounded-lg bg-blue-50/50 dark:bg-blue-950/20">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-blue-600" />
                    <h4 className="font-medium text-blue-900 dark:text-blue-100">OpenAI Configuration</h4>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">OpenAI API Key</label>
                    <div className="flex gap-2 mt-1">
                      <Input
                        {...register("openaiApiKey")}
                        type="password"
                        placeholder={isMaskedSecretPlaceholder(watch("openaiApiKey")) ? "API key configured" : "Enter OpenAI API key"}
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleTestOpenAIKey}
                        disabled={testingOpenAI}
                        className="shrink-0"
                      >
                        {testingOpenAI ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <TestTube className="h-4 w-4 mr-2" />
                            Test
                          </>
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Required for OpenAI GPT models. Get your API key from OpenAI Platform.
                    </p>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">OpenAI Model</label>
                    <Select value={watch("openaiModel")} onValueChange={(value) => setValue("openaiModel", value)}>
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select OpenAI model" />
                      </SelectTrigger>
                      <SelectContent>
                        {openaiLlmModelPresets.map((modelName) => (
                          <SelectItem key={modelName} value={modelName}>{modelName}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      className="mt-2"
                      value={watch("openaiModel") || ""}
                      onChange={(event) => setValue("openaiModel", event.target.value)}
                      placeholder="Or enter any OpenAI model ID (e.g., gpt-5.2-codex)"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Pick a preset or type any OpenAI model ID for newer releases.
                    </p>
                  </div>
                </div>

                {/* Anthropic Settings */}
                <div className="space-y-4 p-4 border rounded-lg bg-orange-50/50 dark:bg-orange-950/20">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-orange-600" />
                    <h4 className="font-medium text-orange-900 dark:text-orange-100">Anthropic Configuration</h4>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">Anthropic API Key</label>
                    <div className="flex gap-2 mt-1">
                      <Input
                        {...register("anthropicApiKey")}
                        type="password"
                        placeholder={isMaskedSecretPlaceholder(watch("anthropicApiKey")) ? "API key configured" : "Enter Anthropic API key"}
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleTestAnthropicKey}
                        disabled={testingAnthropic}
                        className="shrink-0"
                      >
                        {testingAnthropic ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <TestTube className="h-4 w-4 mr-2" />
                            Test
                          </>
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Required for Anthropic Claude models. Get your API key from Anthropic Console.
                    </p>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">Anthropic Model</label>
                    <Select value={watch("anthropicModel")} onValueChange={(value) => setValue("anthropicModel", value)}>
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select Anthropic model" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="claude-3-sonnet-20240229">Claude 3 Sonnet</SelectItem>
                        <SelectItem value="claude-3-haiku-20240307">Claude 3 Haiku</SelectItem>
                        <SelectItem value="claude-3-opus-20240229">Claude 3 Opus</SelectItem>
                        <SelectItem value="claude-3-5-sonnet-20241022">Claude 3.5 Sonnet</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-4 p-4 border rounded-lg bg-sky-50/60 dark:bg-sky-950/20">
                  <div className="flex items-center gap-2">
                    <Command className="h-4 w-4 text-sky-600" />
                    <h4 className="font-medium text-sky-900 dark:text-sky-100">Codex CLI Configuration</h4>
                  </div>

                  <div>
                    <label className="text-sm font-medium">Codex Executable Path</label>
                    <Input
                      {...register("codexPath")}
                      className="mt-1"
                      placeholder='Leave blank to use the installed Codex CLI or "codex" on PATH'
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Optional executable or script path. Leave blank and HomeBrain will use the local Codex CLI installation first, then fall back to <code>codex</code> on the server PATH.
                    </p>
                  </div>

                  <div>
                    <label className="text-sm font-medium">Optional Codex Home Override</label>
                    <Input
                      {...register("codexHome")}
                      className="mt-1"
                      placeholder={`Leave blank to use ${DEFAULT_CODEX_HOME_DISPLAY}`}
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      HomeBrain stores Codex auth outside the repo by default at <code>{DEFAULT_CODEX_HOME_DISPLAY}</code>. Only set this if you want to point at a different existing Codex home.
                    </p>
                  </div>

                  <div className="rounded-md border border-sky-200/70 bg-white/70 p-3 text-xs text-muted-foreground dark:border-sky-900/60 dark:bg-slate-950/30">
                    Codex home used for requests: <code>{effectiveCodexHomeValue || DEFAULT_CODEX_HOME_DISPLAY}</code>
                  </div>

                  <div>
                    <label className="text-sm font-medium">Codex Model</label>
                    <Select value={codexModelValue} onValueChange={handleCodexModelChange}>
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder={loadingCodexModels ? "Loading Codex models..." : "Select Codex model"} />
                      </SelectTrigger>
                      <SelectContent>
                        {codexModels.map((model) => {
                          const modelId = getCodexModelId(model)
                          if (!modelId) return null
                          return (
                            <SelectItem key={modelId} value={modelId}>
                              {model.displayName || modelId}
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                    <Input
                      className="mt-2"
                      value={codexModelValue}
                      onChange={(event) => handleCodexModelChange(event.target.value)}
                      placeholder="Or enter any Codex model ID"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Refresh to query the currently available Codex models and model-specific thinking levels for the signed-in account.
                    </p>
                  </div>

                  <div>
                    <label className="text-sm font-medium">Thinking Level</label>
                    <Select
                      value={codexEffortValue}
                      onValueChange={(value) => setValue("codexEffort", value)}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder={loadingCodexModels ? "Loading thinking levels..." : "Select thinking level"} />
                      </SelectTrigger>
                      <SelectContent>
                        {codexThinkingLevels.map((level) => (
                          <SelectItem key={level.reasoningEffort} value={level.reasoningEffort}>
                            {formatCodexThinkingLevel(level.reasoningEffort)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">
                      {selectedCodexThinkingLevel?.description || "Refresh the model list to query the thinking levels supported by the selected Codex model."}
                    </p>
                    {selectedCodexModel?.defaultReasoningEffort ? (
                      <p className="text-xs text-muted-foreground mt-1">
                        Model default: {formatCodexThinkingLevel(selectedCodexModel.defaultReasoningEffort)}. Higher levels can improve complex work but take longer and use more tokens.
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleRefreshCodexModels()}
                      disabled={loadingCodexModels}
                    >
                      {loadingCodexModels ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Refreshing...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Refresh Models + Levels
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleRefreshCodexModels({ startLogin: true })}
                      disabled={startingCodexLogin}
                    >
                      {startingCodexLogin ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Starting Login...
                        </>
                      ) : (
                        <>
                          <ExternalLink className="h-4 w-4 mr-2" />
                          Sign in to OpenAI
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleCheckCodexAuth}
                      disabled={checkingCodexAuth}
                    >
                      {checkingCodexAuth ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Checking...
                        </>
                      ) : (
                        <>
                          <CheckCircle className="h-4 w-4 mr-2" />
                          Check Auth Persistence
                        </>
                      )}
                    </Button>
                  </div>

                  {(codexAuthSummary || codexLoginRequired) && (
                    <div className="rounded-md border border-sky-200/70 bg-white/70 p-3 text-sm text-sky-950 dark:border-sky-900/60 dark:bg-slate-950/30 dark:text-sky-100">
                      <p>{codexAuthSummary || "Codex CLI login is required."}</p>
                      {codexAuthUrl && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Login URL:{" "}
                          <a
                            href={codexAuthUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="underline underline-offset-2"
                          >
                            Open login URL
                          </a>
                        </p>
                      )}
                    </div>
                  )}

                  {codexLoginRequired && (
                    <div className="space-y-3 rounded-md border border-sky-200/70 bg-white/70 p-3 dark:border-sky-900/60 dark:bg-slate-950/30">
                      <div>
                        <label className="text-sm font-medium">Pasted Localhost Callback URL</label>
                        <Input
                          className="mt-1"
                          value={codexCallbackUrl}
                          onChange={(event) => setCodexCallbackUrl(event.target.value)}
                          placeholder="http://localhost:1455/auth/callback?code=...&state=..."
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Complete login is enabled only after Sign in to OpenAI creates a pending login session.
                        </p>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleCompleteCodexLogin}
                        disabled={completingCodexLogin || !codexPendingLoginId.trim() || !codexCallbackUrl.trim()}
                      >
                        {completingCodexLogin ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Completing Login...
                          </>
                        ) : (
                          <>
                            <CheckCircle className="h-4 w-4 mr-2" />
                            Complete Login
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </div>

                {/* Local LLM Settings */}
                <div className="space-y-4 p-4 border rounded-lg bg-green-50/50 dark:bg-green-950/20">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-green-600" />
                    <h4 className="font-medium text-green-900 dark:text-green-100">Local LLM Configuration</h4>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">Local LLM Endpoint</label>
                    <div className="flex gap-2 mt-1">
                      <Input
                        {...register("localLlmEndpoint")}
                        placeholder="http://localhost:11434"
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleTestLocalLLM}
                        disabled={testingLocalLLM}
                        className="shrink-0"
                      >
                        {testingLocalLLM ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <TestTube className="h-4 w-4 mr-2" />
                            Test
                          </>
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      URL endpoint for your local LLM server (e.g., llama.cpp, Ollama, etc.)
                    </p>
                  </div>
                  
                  <div className="rounded-md border border-green-200/70 bg-white/70 p-3 text-xs text-muted-foreground dark:border-green-900/60 dark:bg-slate-950/30">
                    Shared local model selection now lives on the Ollama page. Use <code>Ollama / Models</code> to choose the single Ollama model HomeBrain and Axiom spam filtering will share. This settings page only keeps the local endpoint configuration.
                  </div>
                </div>
              </CardContent>
            </Card>
              </TabsContent>

              <TabsContent value="priority" className="space-y-6">
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <List className="h-5 w-5 text-indigo-600" />
                  LLM Priority List
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Configure the order in which LLM providers are tried when processing voice commands.
                  The system will attempt to use providers from top to bottom. If a provider fails or is not configured,
                  it will automatically fall back to the next one in the list.
                </p>

                <div className="space-y-2">
                  {llmPriorityList.map((provider, index) => (
                    <div
                      key={provider}
                      className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg border"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-white dark:bg-gray-700 border-2 border-gray-300 dark:border-gray-600">
                          <span className="text-sm font-bold text-gray-600 dark:text-gray-300">{index + 1}</span>
                        </div>
                        {getProviderIcon(provider)}
                        <div>
                          <p className="font-medium">{getProviderDisplayName(provider)}</p>
                          <p className="text-xs text-muted-foreground">
                            {getProviderPriorityLabel(index)}
                          </p>
                        </div>
                      </div>

                      <div className="flex gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => movePriorityUp(index)}
                          disabled={index === 0}
                          className="h-8 w-8 p-0"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => movePriorityDown(index)}
                          disabled={index === llmPriorityList.length - 1}
                          className="h-8 w-8 p-0"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-4">
                  <Button
                    type="button"
                    onClick={handleSavePriorityList}
                    disabled={savingPriority}
                    variant="outline"
                    className="gap-2"
                  >
                    {savingPriority ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4" />
                        Save Priority List
                      </>
                    )}
                  </Button>
                </div>

                <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800">
                  <p className="text-sm text-blue-800 dark:text-blue-200">
                    <strong>How it works:</strong> When processing a voice command or workflow request, the system will try each
                    provider in order. If the primary provider is unavailable or returns an error, it automatically falls
                    back to the next provider in the list. This ensures your system remains operational even if one provider
                    has issues.
                  </p>
                </div>
              </CardContent>
            </Card>
              </TabsContent>
            </Tabs>
          </TabsContent>

          <TabsContent value="hardware-orbs" className="space-y-6">
            <HardwareOrbsTab />
          </TabsContent>

          <TabsContent value="sensor-fleet" className="space-y-6">
            <SensorFleetTab />
          </TabsContent>

          <TabsContent value="command-coordinator" className="space-y-6">
            <DeviceCommandCoordinatorTab />
          </TabsContent>

          <TabsContent value="security" className="space-y-6">
            <RemoteHomeBrainNotificationsCard />

            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-red-600" />
                  Security Settings
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">Security Mode</p>
                    <p className="text-sm text-muted-foreground">
                      Enhanced security features and monitoring
                    </p>
                  </div>
                  <Switch checked={watch("enableSecurityMode")} onCheckedChange={(checked) => setValue("enableSecurityMode", checked)} />
                </div>
                <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
                  <div className="flex items-center justify-between rounded-lg border border-border/60 bg-slate-50/80 px-3 py-3 dark:bg-slate-950/40">
                    <div>
                      <p className="font-medium">HomeBrain Security</p>
                      <p className="text-sm text-muted-foreground">
                        Native Zigbee, Z-Wave, Thread, Matter, and local devices
                      </p>
                    </div>
                    <Switch
                      checked={securityHomeBrainEnabled}
                      disabled={!securitySmartThingsEnabled}
                      onCheckedChange={(checked) => setValue("securityHomeBrainEnabled", checked)}
                      aria-label="Enable HomeBrain security"
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border/60 bg-slate-50/80 px-3 py-3 dark:bg-slate-950/40">
                    <div>
                      <p className="font-medium">SmartThings Security</p>
                      <p className="text-sm text-muted-foreground">
                        Existing SmartThings STHM bridge and alarm outputs
                      </p>
                    </div>
                    <Switch
                      checked={securitySmartThingsEnabled}
                      disabled={!securityHomeBrainEnabled}
                      onCheckedChange={(checked) => setValue("securitySmartThingsEnabled", checked)}
                      aria-label="Enable SmartThings security"
                    />
                  </div>

                  <div className="min-w-[11rem]">
                    <label className="text-sm font-medium">Arm Away Delay</label>
                    <Select
                      value={String(securityArmAwayExitDelaySeconds)}
                      onValueChange={(value) => setValue("securityArmAwayExitDelaySeconds", Number(value))}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select delay" />
                      </SelectTrigger>
                      <SelectContent>
                        {securityExitDelayOptions.map((seconds) => (
                          <SelectItem key={seconds} value={String(seconds)}>
                            {seconds === 0 ? "No delay" : `${seconds} seconds`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="rounded-lg border border-border/60 bg-slate-50/80 p-3 dark:bg-slate-950/40">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <p className="flex items-center gap-2 font-medium">
                        <Shield className="h-4 w-4 text-red-600" />
                        Alarm Monitoring
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Select which security sensors can trigger the alarm in each armed mode.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">
                        {monitoredSecuritySensorCount}/{securityMonitoringSensors.length} monitored
                      </Badge>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => loadSecuritySirenCandidates({ showToast: true })}
                        disabled={loadingSecuritySensors}
                        className="gap-2"
                      >
                        <RefreshCw className={`h-4 w-4 ${loadingSecuritySensors ? "animate-spin" : ""}`} />
                        Refresh
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 overflow-hidden rounded-md border border-border/60">
                    <div className="grid grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-3 bg-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-normal text-muted-foreground dark:bg-slate-900">
                      <span>Sensor</span>
                      <span className="text-center">Stay</span>
                      <span className="text-center">Away</span>
                    </div>

                    {securityMonitoringSensors.length > 0 ? (
                      securityMonitoringSensors.map((sensor) => {
                        const sensorKey = getSecurityMonitoringSensorKey(sensor)
                        const sensorMeta = [
                          sensor.room,
                          sensor.sensorTypeLabel,
                          sensor.sourceLabel || sensor.source,
                          sensor.isOnline === false ? "Offline" : sensor.stateLabel
                        ].filter(Boolean).join(" / ")

                        return (
                          <div
                            key={sensorKey}
                            className="grid min-h-[4.25rem] grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-3 border-t border-border/60 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium">{sensor.name}</p>
                              <p className="truncate text-xs text-muted-foreground">
                                {sensorMeta || "Security sensor"}
                              </p>
                            </div>
                            <div className="flex justify-center">
                              <Switch
                                checked={sensor.armedStayEnabled}
                                onCheckedChange={(checked) => updateSecurityMonitoringSensor(sensorKey, { armedStayEnabled: checked })}
                                aria-label={`Monitor ${sensor.name} in armed stay`}
                              />
                            </div>
                            <div className="flex justify-center">
                              <Switch
                                checked={sensor.armedAwayEnabled}
                                onCheckedChange={(checked) => updateSecurityMonitoringSensor(sensorKey, { armedAwayEnabled: checked })}
                                aria-label={`Monitor ${sensor.name} in armed away`}
                              />
                            </div>
                          </div>
                        )
                      })
                    ) : (
                      <div className="border-t border-border/60 px-3 py-4 text-sm text-muted-foreground">
                        {loadingSecuritySensors ? "Loading security sensors..." : "No security sensors are available for selected security platforms."}
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-border/60 bg-slate-50/80 p-3 dark:bg-slate-950/40">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <p className="flex items-center gap-2 font-medium">
                        <Volume2 className="h-4 w-4 text-red-600" />
                        Alarm Sirens
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Selected HomeBrain sirens sound when the alarm is triggered and are silenced by disarm or dismiss.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {selectedVisibleSecuritySirenCount}/{visibleSecuritySirenCandidates.length} selected
                      </Badge>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => loadSecuritySirenCandidates({ showToast: true })}
                        disabled={loadingSecuritySirens}
                        className="gap-2"
                      >
                        <RefreshCw className={`h-4 w-4 ${loadingSecuritySirens ? "animate-spin" : ""}`} />
                        Refresh Sirens
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 md:grid-cols-2">
                    {visibleSecuritySirenCandidates.length > 0 ? (
                      visibleSecuritySirenCandidates.map((candidate) => {
                        const deviceId = getSecuritySirenSelectionKey(candidate)
                        const selected = selectedSecuritySirenIdSet.has(deviceId)

                        return (
                          <button
                            key={deviceId}
                            type="button"
                            onClick={() => toggleSecuritySirenOutput(candidate)}
                            className={`flex min-h-[4.75rem] items-start gap-3 rounded-lg border px-3 py-3 text-left transition-colors ${
                              selected
                                ? "border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/30 dark:text-red-50"
                                : "border-border/50 bg-background/70 hover:bg-background dark:bg-slate-950/20"
                            }`}
                            aria-pressed={selected}
                          >
                            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                              selected
                                ? "border-red-400 bg-red-100 text-red-700 dark:border-red-700 dark:bg-red-900/50 dark:text-red-200"
                                : "border-border text-transparent"
                            }`}>
                              <CheckCircle className="h-3.5 w-3.5" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">
                                {candidate.name || "Unnamed alarm siren"}
                              </span>
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {[candidate.room, candidate.sourceLabel || candidate.source, candidate.isOnline === false ? "Offline" : candidate.stateLabel || "Ready"]
                                  .filter(Boolean)
                                  .join(" • ")}
                              </span>
                            </span>
                          </button>
                        )
                      })
                    ) : (
                      <div className="md:col-span-2 rounded-lg border border-dashed border-border/60 bg-background/60 px-3 py-4 text-sm text-muted-foreground">
                        {loadingSecuritySirens ? "Loading available alarm sirens..." : "No alarm sirens are available for the selected security platform."}
                      </div>
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 bg-slate-50/80 p-3 dark:bg-slate-950/40">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <p className="font-medium">Security PINs</p>
                      <p className="text-sm text-muted-foreground">
                        Named PINs show who armed or disarmed the alarm.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <Switch
                          checked={securityPinRequireForArm}
                          onCheckedChange={(checked) => setValue("securityPinRequireForArm", checked)}
                          aria-label="Require PIN to arm"
                        />
                        Require to arm
                      </label>
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <Switch
                          checked={securityPinRequireForDisarm}
                          onCheckedChange={(checked) => setValue("securityPinRequireForDisarm", checked)}
                          aria-label="Require PIN to disarm"
                        />
                        Require to disarm
                      </label>
                    </div>
                  </div>

                  <div className="mt-3 space-y-2">
                    {securityPins.length > 0 ? (
                      securityPins.map((pin, index) => (
                        <div
                          key={pin.id || `new-pin-${index}`}
                          className="grid gap-2 rounded-lg border border-border/50 bg-background/70 p-3 md:grid-cols-[minmax(10rem,1fr)_minmax(9rem,0.75fr)_auto_auto] md:items-center"
                        >
                          <Input
                            value={pin.name}
                            onChange={(event) => updateSecurityPin(index, { name: event.target.value })}
                            placeholder="Name"
                            aria-label={`Security PIN ${index + 1} name`}
                          />
                          <Input
                            value={pin.pin}
                            onChange={(event) => updateSecurityPin(index, { pin: event.target.value.replace(/\D+/g, "").slice(0, 8) })}
                            placeholder={pin.existing ? "Leave blank to keep" : "4-8 digit PIN"}
                            type="password"
                            inputMode="numeric"
                            autoComplete="new-password"
                            aria-label={`Security PIN ${index + 1}`}
                          />
                          <label className="flex items-center gap-2 text-sm font-medium">
                            <Switch
                              checked={pin.enabled !== false}
                              onCheckedChange={(checked) => updateSecurityPin(index, { enabled: checked })}
                              aria-label={`Enable security PIN ${index + 1}`}
                            />
                            Enabled
                          </label>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeSecurityPin(index)}
                            className="gap-2 text-red-600 hover:text-red-700 dark:text-red-300 dark:hover:text-red-200"
                          >
                            <Trash2 className="h-4 w-4" />
                            Remove
                          </Button>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-lg border border-dashed border-border/60 bg-background/60 px-3 py-4 text-sm text-muted-foreground">
                        No security PINs configured.
                      </div>
                    )}
                  </div>

                  <Button type="button" variant="outline" onClick={addSecurityPin} className="mt-3 gap-2">
                    <Plus className="h-4 w-4" />
                    Add PIN
                  </Button>
                </div>
                <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg border border-yellow-200 dark:border-yellow-800">
                  <p className="text-sm text-yellow-800 dark:text-yellow-200">
                    <strong>Privacy Notice:</strong> All voice processing happens locally on your device. 
                    No voice data is sent to external servers except for ElevenLabs TTS generation.
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="resources" className="space-y-6">
            <SettingsResourceUtilizationTab />
          </TabsContent>

          <TabsContent value="maintenance" className="space-y-6">
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CalendarClock className="h-5 w-5 text-sky-600" />
                  Device Restart
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="font-medium">Scheduled whole-device restart</p>
                    <p className="text-sm text-muted-foreground">
                      Runs a host reboot at the selected cadence using the {deviceRestartTimeZone} timezone.
                    </p>
                  </div>
                  <Switch
                    checked={deviceRestartScheduleEnabled}
                    onCheckedChange={(checked) => setValue("deviceRestartScheduleEnabled", checked)}
                  />
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label className="text-sm font-medium">Frequency</label>
                    <Select
                      value={deviceRestartScheduleFrequency}
                      onValueChange={(value) => setValue("deviceRestartScheduleFrequency", value)}
                      disabled={!deviceRestartScheduleEnabled}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select frequency" />
                      </SelectTrigger>
                      <SelectContent>
                        {DEVICE_RESTART_FREQUENCIES.map((frequency) => (
                          <SelectItem key={frequency.value} value={frequency.value}>
                            {frequency.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-sm font-medium">Day</label>
                    <Select
                      value={String(Number.isFinite(deviceRestartScheduleDayOfWeek) ? deviceRestartScheduleDayOfWeek : 0)}
                      onValueChange={(value) => setValue("deviceRestartScheduleDayOfWeek", Number(value))}
                      disabled={!deviceRestartScheduleEnabled || deviceRestartScheduleFrequency === "daily"}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select day" />
                      </SelectTrigger>
                      <SelectContent>
                        {DEVICE_RESTART_DAYS.map((day) => (
                          <SelectItem key={day.value} value={String(day.value)}>
                            {day.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-sm font-medium">Time</label>
                    <Input
                      type="time"
                      {...register("deviceRestartScheduleTime")}
                      disabled={!deviceRestartScheduleEnabled}
                      className="mt-1"
                    />
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
                  <div className="rounded-lg border border-border/60 bg-slate-50/80 p-3 dark:bg-slate-950/40">
                    <p className="text-xs font-medium uppercase text-muted-foreground">Next restart</p>
                    <p className="mt-1 text-sm font-medium">
                      {deviceRestartScheduleEnabled && deviceRestartNextRunAt
                        ? formatHarmonyTimestamp(deviceRestartNextRunAt)
                        : "Disabled"}
                    </p>
                  </div>

                  <div className="rounded-lg border border-border/60 bg-slate-50/80 p-3 dark:bg-slate-950/40">
                    <p className="text-xs font-medium uppercase text-muted-foreground">Last scheduled restart</p>
                    <p className="mt-1 text-sm font-medium">
                      {deviceRestartLastTriggeredAt ? formatHarmonyTimestamp(deviceRestartLastTriggeredAt) : "Never"}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="destructive"
                    onClick={handleManualDeviceReboot}
                    disabled={rebootingDevice}
                    className="w-full md:w-auto"
                  >
                    {rebootingDevice ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                        Dispatching...
                      </>
                    ) : (
                      <>
                        <Power className="h-4 w-4 mr-2" />
                        Reboot Device Now
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Activity className="h-5 w-5 text-indigo-600" />
                  INSTEON PLM Maintenance
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    These controls act on HomeBrain&apos;s PLM transport state so you can pause polling, clear queued work,
                    cancel a stuck command, or force a software-side reconnect without digging through the integrations tab.
                  </p>
                  <p>
                    {insteonRuntimeStatus ? (
                      <>
                        Runtime status:{" "}
                        <span className="font-medium text-foreground">
                          {insteonRuntimeStatus.connected ? "connected" : "disconnected"}
                        </span>
                        {` • Polling ${insteonRuntimeStatus.runtimeMonitoring?.started ? "running" : "paused"}`}
                        {` • Queue depth ${insteonRuntimeStatus.plmQueue?.depth ?? 0}`}
                        {insteonRuntimeStatus.plmQueue?.active?.label
                          ? ` • Active ${insteonRuntimeStatus.plmQueue.active.label}`
                          : ""}
                      </>
                    ) : (
                      "Runtime status has not loaded yet. The maintenance actions are still available."
                    )}
                  </p>
                </div>

                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleRunInsteonMaintenanceAction("softReset")}
                    disabled={runningInsteonMaintenanceAction !== ""}
                    className="w-full"
                  >
                    {runningInsteonMaintenanceAction === "softReset" ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Resetting...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Soft Reset PLM
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleRunInsteonMaintenanceAction("cancelActive")}
                    disabled={runningInsteonMaintenanceAction !== ""}
                    className="w-full"
                  >
                    {runningInsteonMaintenanceAction === "cancelActive" ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Cancelling...
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4 mr-2" />
                        Cancel Active
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleRunInsteonMaintenanceAction("clearQueue")}
                    disabled={runningInsteonMaintenanceAction !== ""}
                    className="w-full"
                  >
                    {runningInsteonMaintenanceAction === "clearQueue" ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Clearing...
                      </>
                    ) : (
                      <>
                        <Trash2 className="h-4 w-4 mr-2" />
                        Clear Queue
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleRunInsteonMaintenanceAction("pauseRuntime")}
                    disabled={
                      runningInsteonMaintenanceAction !== "" ||
                      insteonRuntimeStatus?.runtimeMonitoring?.started === false
                    }
                    className="w-full"
                  >
                    {runningInsteonMaintenanceAction === "pauseRuntime" ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Pausing...
                      </>
                    ) : (
                      <>
                        <Activity className="h-4 w-4 mr-2" />
                        Pause Polling
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleRunInsteonMaintenanceAction("resumeRuntime")}
                    disabled={
                      runningInsteonMaintenanceAction !== "" ||
                      insteonRuntimeStatus?.runtimeMonitoring?.started === true
                    }
                    className="w-full"
                  >
                    {runningInsteonMaintenanceAction === "resumeRuntime" ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                        Resuming...
                      </>
                    ) : (
                      <>
                        <Activity className="h-4 w-4 mr-2" />
                        Resume Polling
                      </>
                    )}
                  </Button>
                </div>

                <p className="text-[11px] text-muted-foreground">
                  Soft reset clears HomeBrain&apos;s local PLM queue/cache, disconnects, and reconnects the transport. It does not
                  physically power-cycle the USB modem.
                </p>
              </CardContent>
            </Card>

            {/* Data Management Section */}
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Database className="h-5 w-5 text-blue-600" />
                  Data Management
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <h4 className="font-medium">Clear Fake Data</h4>
                    <p className="text-sm text-muted-foreground">
                      Remove all demo/fake data from the system (devices, scenes, workflow runtime records, etc.)
                    </p>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleClearFakeData}
                      disabled={clearingFakeData}
                      className="w-full"
                    >
                      {clearingFakeData ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Clearing...
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-4 w-4 mr-2" />
                          Clear All Data
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-medium">Inject Fake Data</h4>
                    <p className="text-sm text-muted-foreground">
                      Add demo/fake data for testing and demonstration purposes
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleInjectFakeData}
                      disabled={injectingFakeData}
                      className="w-full"
                    >
                      {injectingFakeData ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Injecting...
                        </>
                      ) : (
                        <>
                          <Database className="h-4 w-4 mr-2" />
                          Inject Demo Data
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Device Integration Management */}
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <RefreshCw className="h-5 w-5 text-green-600" />
                  Device Integration Management
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* SmartThings Operations */}
                <div className="space-y-4">
                  <h4 className="font-medium text-blue-600">SmartThings Operations</h4>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSyncSmartThings}
                      disabled={syncingSmartThings}
                      className="w-full"
                    >
                      {syncingSmartThings ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Syncing...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Force Sync
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleClearSTDevices}
                      disabled={clearingSTDevices}
                      className="w-full"
                    >
                      {clearingSTDevices ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Clearing...
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-4 w-4 mr-2" />
                          Clear Devices
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleClearSTIntegration}
                      disabled={clearingSTIntegration}
                      className="w-full"
                    >
                      {clearingSTIntegration ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Clearing...
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 mr-2" />
                          Reset Integration
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {/* Harmony Operations */}
                <div className="space-y-4">
                  <h4 className="font-medium text-emerald-600">Harmony Hub Operations</h4>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSyncHarmonyMaintenance}
                      disabled={syncingHarmony}
                      className="w-full"
                    >
                      {syncingHarmony ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Syncing...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Force Sync
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleClearHarmonyDevices}
                      disabled={clearingHarmonyDevices}
                      className="w-full"
                    >
                      {clearingHarmonyDevices ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Clearing...
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-4 w-4 mr-2" />
                          Clear Harmony Activity Devices
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {/* INSTEON Operations */}
                <div className="space-y-4">
                  <h4 className="font-medium text-purple-600">INSTEON Operations</h4>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSyncInsteon}
                      disabled={syncingInsteon}
                      className="w-full"
                    >
                      {syncingInsteon ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Syncing...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Force Sync
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleClearInsteonDevices}
                      disabled={clearingInsteonDevices}
                      className="w-full"
                    >
                      {clearingInsteonDevices ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Clearing...
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-4 w-4 mr-2" />
                          Clear INSTEON Devices
                        </>
                      )}
                    </Button>
                  </div>

                  {(syncingInsteon || insteonSyncRunLogs.length > 0) && (
                    <div className="rounded-md border border-slate-200 bg-white/70 dark:bg-slate-900/40 p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">INSTEON sync log</p>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <p className="text-muted-foreground whitespace-nowrap">
                            Status: {formatInsteonSyncRunStatusLabel(insteonSyncRunStatus)}
                            {insteonSyncRunId ? ` • Run ${insteonSyncRunId.slice(0, 8)}` : ""}
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleCopyInsteonSyncLogs}
                            disabled={insteonSyncRunLogs.length === 0}
                            className="h-7 px-2"
                          >
                            <Copy className="h-3.5 w-3.5 mr-1" />
                            Copy Logs
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleCancelInsteonSync}
                            disabled={!syncingInsteon || !insteonSyncRunId || cancellingInsteonSyncRun}
                            className="h-7 px-2"
                          >
                            {cancellingInsteonSyncRun ? (
                              <>
                                <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-gray-600 mr-1" />
                                Cancelling...
                              </>
                            ) : (
                              <>
                                <XCircle className="h-3.5 w-3.5 mr-1" />
                                Cancel
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                      <div className="max-h-64 overflow-y-auto rounded border border-slate-200/70 bg-slate-950/85 p-2 font-mono text-[11px] leading-5 text-slate-100 dark:border-slate-800/70">
                        {insteonSyncRunLogs.length > 0 ? (
                          insteonSyncRunLogs.map((entry, index) => {
                            const levelClass = entry?.level === "error"
                              ? "text-red-300"
                              : entry?.level === "warn"
                                ? "text-amber-300"
                                : "text-slate-100"

                            return (
                              <p key={`insteon-sync-log-${index}`} className={levelClass}>
                                <span className="text-slate-400">
                                  [{entry?.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : "--:--:--"}]
                                </span> {entry?.stage ? `[${entry.stage}] ` : ""}{entry?.message || "No message"}
                              </p>
                            )
                          })
                        ) : (
                          <p className="text-slate-400">Waiting for INSTEON sync log output...</p>
                        )}
                      </div>
                      <p className="text-muted-foreground">
                        Log updates refresh every second while the sync run is active.
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

          </TabsContent>

          <TabsContent value="dynamic-dns" className="space-y-6">
            {/* Dynamic DNS */}

            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Globe2 className="h-5 w-5 text-sky-600" />
                  Dynamic DNS
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 rounded-lg border border-border/60 bg-background/70 p-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <h4 className="font-medium">Enable Dynamic DNS</h4>
                    <p className="text-sm text-muted-foreground">
                      Current status: {dynamicDnsLastStatus}
                    </p>
                  </div>
                  <Switch
                    checked={dynamicDnsEnabled}
                    onCheckedChange={(checked) => setValue("dynamicDnsEnabled", checked)}
                  />
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <div>
                    <label className="text-sm font-medium">Provider</label>
                    <Input value="Azure DNS" disabled className="mt-1" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Check interval seconds</label>
                    <Input
                      type="number"
                      min={60}
                      max={3600}
                      {...register("dynamicDnsCheckIntervalSeconds", { valueAsNumber: true })}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Azure TTL seconds</label>
                    <Input
                      type="number"
                      min={30}
                      max={86400}
                      {...register("dynamicDnsAzureTtlSeconds", { valueAsNumber: true })}
                      className="mt-1"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-sm font-medium">Primary hostname</label>
                    <Input {...register("dynamicDnsPrimaryHostname")} placeholder="home.example.com" className="mt-1" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Public IP URL</label>
                    <Input {...register("dynamicDnsPublicIpUrl")} className="mt-1" />
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Azure tenant ID</label>
                    <Input {...register("dynamicDnsAzureTenantId")} className="mt-1" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Azure client ID</label>
                    <Input {...register("dynamicDnsAzureClientId")} className="mt-1" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Azure client secret</label>
                    <Input
                      {...register("dynamicDnsAzureClientSecret")}
                      placeholder={dynamicDnsAzureClientSecretConfigured ? "Secret configured" : ""}
                      type="password"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Azure subscription ID</label>
                    <Input {...register("dynamicDnsAzureSubscriptionId")} className="mt-1" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Azure resource group</label>
                    <Input {...register("dynamicDnsAzureResourceGroup")} className="mt-1" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Azure DNS zone</label>
                    <Input {...register("dynamicDnsAzureZoneName")} placeholder="example.com" className="mt-1" />
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-4">
                  <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                    <p className="text-xs font-medium uppercase text-muted-foreground">Current IP</p>
                    <p className="mt-1 text-sm font-medium">{watch("dynamicDnsLastPublicIp") || "Unknown"}</p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                    <p className="text-xs font-medium uppercase text-muted-foreground">Last checked</p>
                    <p className="mt-1 text-sm font-medium">
                      {dynamicDnsLastCheckedAt ? new Date(String(dynamicDnsLastCheckedAt)).toLocaleString() : "Never"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                    <p className="text-xs font-medium uppercase text-muted-foreground">Last pushed</p>
                    <p className="mt-1 text-sm font-medium">
                      {dynamicDnsLastUpdatedAt ? new Date(String(dynamicDnsLastUpdatedAt)).toLocaleString() : "Never"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                    <p className="text-xs font-medium uppercase text-muted-foreground">Polling</p>
                    <p className="mt-1 text-sm font-medium">{dynamicDnsCheckIntervalSeconds}s / TTL {dynamicDnsAzureTtlSeconds}s</p>
                  </div>
                </div>

                {dynamicDnsLastError ? (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
                    {dynamicDnsLastError}
                  </div>
                ) : null}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handlePushDynamicDnsUpdates}
                  disabled={pushingDynamicDns}
                  className="w-full"
                >
                  {pushingDynamicDns ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Pushing...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2" />
                      Push DNS updates now
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

          </TabsContent>

          <TabsContent value="maintenance" className="space-y-6">
            {/* System Maintenance */}
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Wrench className="h-5 w-5 text-orange-600" />
                  System Maintenance
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <h4 className="font-medium">Reset Settings</h4>
                    <p className="text-sm text-muted-foreground">
                      Reset all system settings to their default values
                    </p>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleResetSettings}
                      disabled={resettingSettings}
                      className="w-full"
                    >
                      {resettingSettings ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                          Resetting...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Reset Settings
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-medium">Clear Voice History</h4>
                    <p className="text-sm text-muted-foreground">
                      Remove all stored voice command history and logs
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleClearVoiceHistory}
                      disabled={clearingVoiceHistory}
                      className="w-full"
                    >
                      {clearingVoiceHistory ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Clearing...
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-4 w-4 mr-2" />
                          Clear History
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* System Diagnostics */}
            <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Activity className="h-5 w-5 text-red-600" />
                  System Diagnostics
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <h4 className="font-medium">System Health Check</h4>
                    <p className="text-sm text-muted-foreground">
                      Run comprehensive system health diagnostics
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleHealthCheck}
                      disabled={runningHealthCheck}
                      className="w-full"
                    >
                      {runningHealthCheck ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Checking...
                        </>
                      ) : (
                        <>
                          <Activity className="h-4 w-4 mr-2" />
                          Run Health Check
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-medium">Export Configuration</h4>
                    <p className="text-sm text-muted-foreground">
                      Export system configuration as JSON file for backup
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExportConfig}
                      disabled={exportingConfig}
                      className="w-full"
                    >
                      {exportingConfig ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Exporting...
                        </>
                      ) : (
                        <>
                          <FileDown className="h-4 w-4 mr-2" />
                          Export Config
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-medium">Full System Backup</h4>
                    <p className="text-sm text-muted-foreground">
                      Download a full disaster recovery backup with MongoDB data and persisted HomeBrain files.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleCreateFullBackup}
                      disabled={creatingFullBackup}
                      className="w-full"
                    >
                      {creatingFullBackup ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                          Backing up...
                        </>
                      ) : (
                        <>
                          <HardDrive className="h-4 w-4 mr-2" />
                          Create Full Backup
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="space-y-4 md:col-span-2 rounded-lg border border-border/60 bg-background/70 p-3">
                    <div>
                      <h4 className="font-medium">Scheduled Backups</h4>
                      <p className="text-sm text-muted-foreground">
                        Keep a rolling set of full disaster recovery archives. Local backups protect against application changes; use a network share for protection against disk failure.
                      </p>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="md:col-span-2">
                        <label className="text-sm font-medium">Backup destination</label>
                        <select {...register("backupDestination")} className="mt-1 block w-full rounded-md border bg-background p-2">
                          <option value="smb">Network share (SMB)</option>
                          <option value="local">Local platform storage</option>
                        </select>
                      </div>
                      {!isLocalBackup && <><div className="md:col-span-2">
                        <label className="text-sm font-medium">SMB share</label>
                        <Input
                          {...register("smbBackupShareUrl")}
                          placeholder="smb://server/share"
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">Remote folder</label>
                        <Input
                          {...register("smbBackupRemoteDirectory")}
                          placeholder="HomeBrain"
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">Domain or workgroup</label>
                        <Input
                          {...register("smbBackupDomain")}
                          placeholder="Optional"
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">Username</label>
                        <Input
                          {...register("smbBackupUsername")}
                          placeholder="Optional for guest shares"
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">Password</label>
                        <Input
                          {...register("smbBackupPassword")}
                          placeholder={smbBackupPasswordConfigured ? "Password configured" : "Optional"}
                          type="password"
                          className="mt-1"
                        />
                      </div>
                      </>}
                    </div>

                    <div className="rounded-lg border border-border/60 bg-slate-50/80 p-3 dark:bg-slate-950/40">
                      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                        <div>
                          <p className="font-medium">Automatic nightly backups</p>
                          <p className="text-sm text-muted-foreground">
                            Runs once per night using the {smbBackupTimeZone} timezone.
                          </p>
                        </div>
                        <Switch
                          checked={smbBackupScheduleEnabled}
                          onCheckedChange={(checked) => setValue("smbBackupScheduleEnabled", checked)}
                        />
                      </div>

                      <div className="mt-3 grid gap-3 md:grid-cols-4">
                        <div>
                          <label className="text-sm font-medium">Time</label>
                          <Input
                            type="time"
                            {...register("smbBackupScheduleTime")}
                            disabled={!smbBackupScheduleEnabled}
                            className="mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-sm font-medium">Keep last</label>
                          <Input
                            type="number"
                            min={1}
                            max={30}
                            {...register("smbBackupRetentionCount", { valueAsNumber: true })}
                            className="mt-1"
                          />
                        </div>
                        <div className="md:col-span-2 rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                          <p className="text-xs font-medium uppercase text-muted-foreground">Next backup</p>
                          <p className="mt-1 text-sm font-medium">
                            {smbBackupScheduleEnabled && smbBackupScheduleNextRunAt
                              ? formatHarmonyTimestamp(smbBackupScheduleNextRunAt)
                              : smbBackupScheduleEnabled
                                ? "Waiting for backup schedule"
                                : "Disabled"}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-3 md:grid-cols-3">
                        <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                          <p className="text-xs font-medium uppercase text-muted-foreground">Last started</p>
                          <p className="mt-1 text-sm font-medium">
                            {smbBackupScheduleLastTriggeredAt ? formatHarmonyTimestamp(smbBackupScheduleLastTriggeredAt) : "Never"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                          <p className="text-xs font-medium uppercase text-muted-foreground">Last completed</p>
                          <p className="mt-1 text-sm font-medium">
                            {smbBackupScheduleLastCompletedAt ? formatHarmonyTimestamp(smbBackupScheduleLastCompletedAt) : "Never"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2">
                          <p className="text-xs font-medium uppercase text-muted-foreground">Last result</p>
                          <p className="mt-1 text-sm font-medium">
                            {smbBackupScheduleLastStatus || "No scheduled run yet"}
                          </p>
                          {smbBackupScheduleLastError && (
                            <p className="mt-1 text-xs text-red-600 dark:text-red-300">{smbBackupScheduleLastError}</p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-2 md:grid-cols-2">
                      {!isLocalBackup && <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleTestSmbBackupConnection}
                        disabled={testingSmbBackup || creatingSmbBackup || !smbBackupShareUrl.trim()}
                        className="w-full"
                      >
                        {testingSmbBackup ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <TestTube className="h-4 w-4 mr-2" />
                            Test SMB Connection
                          </>
                        )}
                      </Button>}

                      <Input
                        value={smbBackupConfirm}
                        onChange={(event) => setSmbBackupConfirm(event.target.value)}
                        placeholder={`Type ${backupConfirmationPhrase}`}
                      />

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleCreateSmbBackup}
                        disabled={creatingSmbBackup || (!isLocalBackup && !smbBackupShareUrl.trim()) || smbBackupConfirm.trim().toUpperCase() !== backupConfirmationPhrase}
                        className="w-full md:col-span-2"
                      >
                        {creatingSmbBackup || (latestBackupJob && ["queued", "creating", "uploading"].includes(latestBackupJob.status)) ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Saving backup...
                          </>
                        ) : (
                          <>
                            <HardDrive className="h-4 w-4 mr-2" />
                            {isLocalBackup ? "Save Full Backup Locally" : "Save Full Backup to SMB"}
                          </>
                        )}
                      </Button>
                    </div>

                    {latestBackupJob && (
                      <div className="rounded-md border border-border/60 bg-background/80 px-3 py-2 text-sm text-muted-foreground">
                        <p>Status: {latestBackupJob.status}</p>
                        <p>Phase: {latestBackupJob.phase || "n/a"}</p>
                        {latestBackupJob.source && <p>Source: {latestBackupJob.source}</p>}
                        {latestBackupJob.archiveName && <p>Archive: {latestBackupJob.archiveName}</p>}
                        {latestBackupJob.remoteTarget && <p className="break-all">Saved: {latestBackupJob.remoteTarget}</p>}
                        {latestBackupJob.retention && (
                          <p>
                            Retention: kept {latestBackupJob.retention.kept?.length ?? 0} of {latestBackupJob.retention.matched ?? 0}; deleted {latestBackupJob.retention.deleted?.length ?? 0}.
                          </p>
                        )}
                        {latestBackupJob.message && <p>{latestBackupJob.message}</p>}
                        {latestBackupJob.error && <p className="text-red-600 dark:text-red-300">{latestBackupJob.error}</p>}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-medium">Restore Full Backup</h4>
                    <p className="text-sm text-muted-foreground">
                      Restore a full HomeBrain backup after a clean build. This replaces the current database and persisted files.
                    </p>
                    <div className="space-y-2">
                      <Input
                        type="file"
                        accept=".tar.gz,.tgz,.gz,application/gzip"
                        onChange={handleRestoreBackupSelection}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleRestoreFromBackup}
                        disabled={restoringBackup || !selectedRestoreBackup}
                        className="w-full"
                      >
                        {restoringBackup ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2" />
                            Restoring...
                          </>
                        ) : (
                          <>
                            <FileUp className="h-4 w-4 mr-2" />
                            Restore Backup
                          </>
                        )}
                      </Button>
                    </div>
                    {selectedRestoreBackup && (
                      <p className="text-xs text-muted-foreground">
                        Selected: {selectedRestoreBackup.name}
                      </p>
                    )}
                  </div>
                </div>

                {/* Health Data Display */}
                {healthData && (
                  <div className="mt-4 p-4 bg-gray-50 dark:bg-gray-900/30 rounded-lg border">
                    <h5 className="font-medium mb-3">System Health Status</h5>
                    <div className="grid gap-4 md:grid-cols-2">
                      <div>
                        <h6 className="font-medium text-sm text-blue-600">Database</h6>
                        <ul className="text-sm text-muted-foreground mt-1">
                          <li>Devices: {healthData.database?.collections?.devices || 0}</li>
                          <li>Scenes: {healthData.database?.collections?.scenes || 0}</li>
                          <li>Automations: {healthData.database?.collections?.automations || 0}</li>
                          <li>Automation History: {healthData.database?.collections?.automationHistory || 0}</li>
                          <li>Voice Devices: {healthData.database?.collections?.voiceDevices || 0}</li>
                          <li>Voice Commands: {healthData.database?.collections?.voiceCommands || 0}</li>
                          <li>Event Stream: {healthData.database?.collections?.eventStream || 0}</li>
                          <li>Telemetry Samples: {healthData.database?.collections?.telemetrySamples || 0}</li>
                          <li>User Profiles: {healthData.database?.collections?.userProfiles || 0}</li>
                        </ul>
                      </div>
                      <div>
                        <h6 className="font-medium text-sm text-green-600">System Status</h6>
                        <ul className="text-sm text-muted-foreground mt-1">
                          <li>Total Devices: {healthData.devices?.total || 0}</li>
                          <li>Online Devices: {healthData.devices?.online || 0}</li>
                          <li>Offline Devices: {healthData.devices?.offline || 0}</li>
                          <li>Voice System: {healthData.voiceSystem?.online || 0}/{healthData.voiceSystem?.devices || 0} online</li>
                          <li>SmartThings: {healthData.integrations?.smartthings?.connected ? 'Connected' : 'Disconnected'}</li>
                          <li>Harmony: {healthData.integrations?.harmony?.trackedDevices || 0} tracked activity devices</li>
                          <li>Voice retention: {healthData.database?.retentionDays?.voiceCommands || 0} days</li>
                          <li>Automation retention: {healthData.database?.retentionDays?.automationHistory || 0} days</li>
                          <li>Event retention: {healthData.database?.retentionDays?.eventStream || 0} days</li>
                          <li>Telemetry retention: {healthData.database?.retentionDays?.telemetrySamples || 0} days</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                )}

                {latestRestoreJob && (
                  <div className="mt-4 p-4 bg-amber-50 dark:bg-amber-900/20 rounded-lg border border-amber-200 dark:border-amber-800">
                    <h5 className="font-medium mb-2">Latest Restore Status</h5>
                    <div className="text-sm text-muted-foreground space-y-1">
                      <p>Status: {latestRestoreJob.status}</p>
                      <p>Phase: {latestRestoreJob.phase || "n/a"}</p>
                      <p>Archive: {latestRestoreJob.archiveName || "Unknown"}</p>
                      <p>Updated: {latestRestoreJob.updatedAt ? new Date(latestRestoreJob.updatedAt).toLocaleString() : "Unknown"}</p>
                      {latestRestoreJob.message && <p>{latestRestoreJob.message}</p>}
                      {latestRestoreJob.error && (
                        <p className="text-red-600 dark:text-red-300">{latestRestoreJob.error}</p>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Warning Notice */}
            <div className="p-4 bg-red-50 dark:bg-red-900/20 rounded-lg border border-red-200 dark:border-red-800">
              <p className="text-sm text-red-800 dark:text-red-200">
                <strong>⚠️ Warning:</strong> The maintenance operations above can permanently delete data.
                Always export your configuration before performing destructive operations. Use these tools carefully in production environments.
              </p>
            </div>
          </TabsContent>

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={loading}
              className="bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700 text-white shadow-lg"
            >
              {loading ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Save Settings
                </>
              )}
            </Button>
          </div>
        </Tabs>
      </form>
    </div>
  )
}
