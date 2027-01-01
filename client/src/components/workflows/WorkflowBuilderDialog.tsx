import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Clock3,
  Plus,
  Save,
  Trash2,
  Workflow as WorkflowIcon
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import type { AlexaDeviceSummary } from "@/api/alexa";
import type { DeviceGroupSummary } from "@/api/devices";
import type { Workflow, WorkflowAction, WorkflowActionTarget, WorkflowTriggerType } from "@/api/workflows";
import {
  getReachyMiniCapabilities,
  getReachyMiniDeviceId,
  getReachyMiniDevices,
  reachyMiniSupportsAction,
  type ReachyMiniDevice
} from "@/api/reachyMini";
import { DevicePicker } from "@/components/devices/DevicePicker";
import { getDeviceSource, getDeviceSourceFacets } from "@/lib/deviceSources";
import {
  getHarmonyCommandMetadata,
  getHarmonyPowerCommands,
  groupHarmonyCommands,
  isHarmonyCommandDevice,
  type HarmonyCommandMetadata
} from "@/lib/harmony";

type DeviceLite = {
  _id: string;
  name: string;
  type: string;
  room: string;
  groups?: string[];
  brightness?: number;
  colorTemperature?: number;
  temperature?: number;
  targetTemperature?: number;
  properties?: Record<string, unknown>;
};

type SceneLite = {
  _id: string;
  name: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialWorkflow?: Workflow | null;
  devices: DeviceLite[];
  deviceGroups?: DeviceGroupSummary[];
  scenes: SceneLite[];
  alexaDevices?: AlexaDeviceSummary[];
  onSave: (payload: Partial<Workflow>) => Promise<void> | void;
  isSaving?: boolean;
};

const DEFAULT_ACTION: WorkflowAction = {
  type: "device_control",
  target: null,
  parameters: { action: "turn_on" }
};

const TRIGGERING_DEVICE_TARGET_VALUE = "__triggering_device__";
const DEVICE_GROUP_TARGET_PREFIX = "__device_group__:";
const MAX_DELAY_SECONDS = 24 * 60 * 60;

const TRIGGER_LABELS: Record<WorkflowTriggerType, string> = {
  manual: "Manual",
  time: "Time of day",
  schedule: "Schedule",
  device_state: "Device state",
  sensor: "Sensor event",
  security_alarm_status: "Security alarm"
};

const ACTION_LABELS: Record<WorkflowAction["type"], string> = {
  device_control: "Control device",
  scene_activate: "Activate scene",
  notification: "Notification",
  delay: "Delay",
  condition: "Condition gate",
  workflow_control: "Workflow control",
  variable_control: "Variable control",
  repeat: "Repeat",
  isy_network_resource: "ISY network resource",
  http_request: "HTTP request",
  alexa_speak: "Alexa announcement",
  reachy_action: "Reachy Mini action"
};
const ACTION_TYPE_OPTIONS: Array<{ value: WorkflowAction["type"]; label: string }> = [
  { value: "device_control", label: "Control device" },
  { value: "scene_activate", label: "Activate scene" },
  { value: "alexa_speak", label: "Alexa announcement" },
  { value: "reachy_action", label: "Reachy Mini action" },
  { value: "delay", label: "Delay" },
  { value: "notification", label: "Notification" },
  { value: "condition", label: "Condition gate" }
];
const DEVICE_ACTION_LABELS: Record<string, string> = {
  turn_on: "Turn on",
  turn_off: "Turn off",
  toggle: "Toggle",
  set_brightness: "Set brightness",
  set_color: "Set color",
  set_color_temperature: "Set white temperature",
  set_temperature: "Set temperature",
  lock: "Lock",
  unlock: "Unlock",
  open: "Open",
  close: "Close",
  harmony_command: "Send Harmony command"
};

const REACHY_ACTION_OPTIONS = [
  { value: "wake", label: "Wake" },
  { value: "sleep", label: "Sleep" },
  { value: "neutral", label: "Return to neutral" },
  { value: "stop", label: "Stop motion" },
  { value: "look", label: "Look direction" },
  { value: "set_antennas", label: "Set antennas" },
  { value: "set_body_yaw", label: "Rotate body" },
  { value: "set_motor_mode", label: "Set motor mode" },
  { value: "play_emotion", label: "Play expression" },
  { value: "play_move", label: "Play movement" },
  { value: "start_face_tracking", label: "Start face tracking" },
  { value: "stop_face_tracking", label: "Stop face tracking" },
  { value: "set_volume", label: "Set speaker volume" },
  { value: "set_microphone_volume", label: "Set microphone volume" },
  { value: "home_report", label: "Speak household report" },
  { value: "speak", label: "Speak" },
  { value: "release_app", label: "Release HomeBrain app" }
] as const;

function getReachyActionOptions(device: ReachyMiniDevice | null | undefined) {
  if (!device) return [];
  return REACHY_ACTION_OPTIONS.filter((option) => {
    if (option.value === "home_report") return Boolean(device.settings?.personality?.enabled
      && device.settings.personality.homeReports && reachyMiniSupportsAction(device, "speak"));
    if (!reachyMiniSupportsAction(device, option.value)) return false;
    if (option.value === "start_face_tracking") {
      return device.settings?.cameraEnabled === true;
    }
    return true;
  });
}

const REACHY_LOOK_DIRECTIONS = [
  { value: "center", label: "Center" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "up", label: "Up" },
  { value: "down", label: "Down" },
  { value: "speaker", label: "Active speaker" }
] as const;

const REACHY_MOTOR_MODES = [
  { value: "disabled", label: "Motors off" },
  { value: "gravity_compensation", label: "Compliant / gravity compensation" },
  { value: "enabled", label: "Active" }
] as const;

const REACHY_EMOTIONS = ["neutral", "happy", "curious", "sad", "listening", "speaking", "alert"] as const;

const REACHY_ANTENNA_POSITIONS = ["neutral", "up", "down", "happy", "sad", "curious"] as const;

const REACHY_MOVE_PRESETS = ["nod", "shake_head", "greet", "celebrate", "dance", "yes", "no"] as const;

function getDefaultReachyParameters(action = "wake") {
  if (action === "look") return { action, direction: "center" };
  if (action === "set_antennas") return { action, position: "neutral" };
  if (action === "set_body_yaw") return { action, angleDeg: 0 };
  if (action === "set_motor_mode") return { action, mode: "gravity_compensation" };
  if (action === "play_emotion") return { action, emotion: "happy" };
  if (action === "play_move") return { action, move: "greet" };
  if (action === "set_volume" || action === "set_microphone_volume") return { action, volume: 50 };
  if (action === "home_report") return { action, report: "morning" };
  if (action === "speak") return { action, text: "" };
  return { action };
}

function normalizeReachyActionForEditor(action: WorkflowAction): WorkflowAction {
  if (action.type !== "reachy_action") return action;
  const parameters = action.parameters && typeof action.parameters === "object" ? action.parameters : {};
  const nested = parameters.commandParameters
    && typeof parameters.commandParameters === "object"
    && !Array.isArray(parameters.commandParameters)
    ? parameters.commandParameters as Record<string, unknown>
    : {};
  const command = String(parameters.action || parameters.command || "wake");
  const metadata = { ...parameters };
  delete metadata.command;
  delete metadata.commandParameters;
  delete metadata.action;
  return {
    ...action,
    parameters: {
      ...metadata,
      ...nested,
      action: command
    }
  };
}

type TriggerPropertyKind = "boolean" | "number" | "string";

type TriggerPropertyOption = {
  key: string;
  label: string;
  kind: TriggerPropertyKind;
  unit?: string;
  energyMetric?: boolean;
  batteryMetric?: boolean;
};

const NUMERIC_TRIGGER_OPERATORS = ["eq", "neq", "gt", "gte", "lt", "lte"] as const;
const TEXT_TRIGGER_OPERATORS = ["eq", "neq", "contains"] as const;
const TRIGGER_OPERATOR_LABELS: Record<string, string> = {
  eq: "Equals",
  neq: "Does not equal",
  gt: "Greater than",
  gte: "Greater than or equal",
  lt: "Less than",
  lte: "Less than or equal",
  contains: "Contains"
};

function prettifyTriggerSegment(value: string) {
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
}


function getWorkflowDeviceType(device: DeviceLite | null | undefined) {
  const rawType = String(device?.type || "").trim().toLowerCase()
  if (rawType === "energy_monitor") {
    return rawType
  }

  return getDeviceSource(device) === "sense" ? "energy_monitor" : rawType
}


function isWorkflowEnergyMonitorDevice(device: DeviceLite | null | undefined) {
  return getWorkflowDeviceType(device) === "energy_monitor"
}

function formatSmartThingsAttributeLabel(path: string[], unit?: string) {
  const [capability, attribute] = path.slice(-2);
  const suffix = unit ? ` (${unit})` : "";
  const aliasKey = `${capability || ""}.${attribute || ""}`;

  switch (aliasKey) {
    case "battery.battery":
    case "battery.batteryLevel":
      return `Battery level${suffix || " (%)"}`;
    case "powerMeter.power":
      return `Power draw${suffix}`;
    case "energyMeter.energy":
      return `Energy total${suffix}`;
    case "temperatureMeasurement.temperature":
      return `Temperature${suffix}`;
    case "humidityMeasurement.humidity":
      return `Humidity${suffix}`;
    case "switch.switch":
      return "Switch state";
    case "dryerOperatingState.machineState":
      return "Dryer state";
    case "washerOperatingState.machineState":
      return "Washer state";
    default:
      return `${path.map(prettifyTriggerSegment).join(" / ")}${suffix}`;
  }
}

function formatTriggerPropertyLabel(property: string) {
  if (!property) {
    return "Status";
  }

  if (property === "status") {
    return "Status";
  }

  if (property === "isOnline") {
    return "Online state";
  }

  if (property === "brightness") {
    return "Brightness (%)";
  }

  if (property === "temperature") {
    return "Temperature";
  }

  if (property === "targetTemperature") {
    return "Target temperature";
  }

  if (property === "colorTemperature") {
    return "White temperature (K)";
  }

  if ([
    "directRadioState.batteryLevel",
    "homeBrainBatteryLevel",
    "directBatteryLevel",
    "batteryLevel",
    "matterBatteryLevel",
    "smartThingsBatteryLevel"
  ].includes(property)) {
    return "Battery level (%)";
  }

  if (property === "directRadioState.batteryLow") {
    return "Battery low";
  }
  if (property === "directRadioState.batteryVoltage") {
    return "Battery voltage (V)";
  }
  if (property === "directRadioState.contactOpen") {
    return "Contact open";
  }
  if (property === "directRadioState.motionActive") {
    return "Motion active";
  }
  if (property === "directRadioState.vibrationActive" || property === "directRadioState.accelerationActive") {
    return "Vibration active";
  }
  if (property === "directRadioState.tamperActive") {
    return "Tamper active";
  }
  if (property === "directRadioState.temperatureF") {
    return "Temperature (°F)";
  }
  if (property === "directRadioState.humidity") {
    return "Humidity (%)";
  }
  if (property === "directRadioState.illuminance") {
    return "Illuminance (lx)";
  }
  if (property === "directRadioState.waterDetected") {
    return "Water detected";
  }
  if (property === "directRadioState.colorTemperatureK") {
    return "White temperature (K)";
  }
  if (property === "directRadioState.powerW") {
    return "Power draw (W)";
  }
  if (property === "directRadioState.energyKwh") {
    return "Energy total (kWh)";
  }
  if (property === "directRadioState.voltageV") {
    return "Voltage (V)";
  }
  if (property === "directRadioState.currentA") {
    return "Current (A)";
  }

  if (property === "sense.currentPowerW") {
    return "Power draw (W)";
  }

  if (property === "sense.alwaysOnW") {
    return "Always On load (W)";
  }

  if (property === "sense.activeDeviceCount") {
    return "Active detected devices";
  }

  if (property === "sense.trends.day.energyKwh") {
    return "Daily energy total (kWh)";
  }

  if (property === "sense.trends.day.consumptionTotalKwh") {
    return "Whole-home daily energy total (kWh)";
  }

  if (property.startsWith("smartThingsAttributeValues.")) {
    return formatSmartThingsAttributeLabel(property.replace(/^smartThingsAttributeValues\./, "").split("."));
  }

  return prettifyTriggerSegment(property);
}

function isEnergyTriggerProperty(key: string) {
  return key === "sense.currentPowerW"
    || key === "sense.alwaysOnW"
    || key === "sense.trends.day.energyKwh"
    || key === "sense.trends.day.consumptionTotalKwh"
    || key === "smartThingsAttributeValues.powerMeter.power"
    || key === "smartThingsAttributeValues.energyMeter.energy"
    || key === "directRadioState.powerW"
    || key === "directRadioState.energyKwh"
    || key === "directRadioState.currentA";
}

function getTriggerOperatorOptions(kind: TriggerPropertyKind) {
  const values = kind === "number"
    ? NUMERIC_TRIGGER_OPERATORS
    : kind === "string"
      ? TEXT_TRIGGER_OPERATORS
      : ["eq", "neq"];

  return values.map((value) => ({
    value,
    label: TRIGGER_OPERATOR_LABELS[value] || value
  }));
}

function inferTriggerPropertyKind(value: unknown): TriggerPropertyKind {
  if (typeof value === "boolean") {
    return "boolean";
  }
  if (typeof value === "number") {
    return "number";
  }
  return "string";
}

function getNestedRecordValue(source: unknown, path: string[]): unknown {
  const unsafeKeys = new Set(["__proto__", "constructor", "prototype"]);
  let current = source;
  for (const segment of path) {
    if (
      !current
      || typeof current !== "object"
      || Array.isArray(current)
      || unsafeKeys.has(segment.toLowerCase())
      || !Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      return undefined;
    }
    current = Reflect.get(current, segment);
  }
  return current;
}

function toFiniteNumber(value: unknown): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function clampPercentValue(value: unknown): number | null {
  const numeric = toFiniteNumber(value);
  return numeric === null ? null : Math.max(0, Math.min(100, Math.round(numeric)));
}

function normalizeFeatureToken(value: unknown) {
  return String(value || "")
    .trim()
    .replace(/[\s_-]+/g, "")
    .toLowerCase();
}

function featureTokenMatches(value: unknown, feature: string) {
  const normalized = normalizeFeatureToken(value);
  const target = normalizeFeatureToken(feature);
  if (!normalized || !target) {
    return false;
  }
  if (normalized === target) {
    return true;
  }

  const aliases: Record<string, string[]> = {
    battery: ["batterysensor"],
    contact: ["contactsensor"],
    motion: ["motionsensor", "occupancy", "occupancysensor"],
    vibration: ["vibrationsensor"],
    acceleration: ["accelerationsensor"],
    tamper: ["tampersensor", "tamperalert"],
    water: ["watersensor", "leak", "leaksensor"],
    temperature: ["temperaturemeasurement", "temperaturesensor"],
    humidity: ["relativehumiditymeasurement", "humiditysensor"],
    illuminance: ["illuminancemeasurement", "illuminancesensor", "lightsensor"],
    colortemperature: ["colortemperature", "whitetemperature"],
    power: ["powermeter", "powersensor"],
    energy: ["energymeter", "energysensor"],
    voltage: ["voltagemeasurement", "voltagesensor"],
    current: ["currentmeasurement", "currentsensor"]
  };

  return (aliases[target] || []).includes(normalized);
}

function getDeviceProperties(device: DeviceLite | undefined): Record<string, unknown> {
  return (device?.properties as Record<string, unknown> | undefined) || {};
}

function getDirectRadioState(device: DeviceLite | undefined): Record<string, unknown> {
  const properties = getDeviceProperties(device);
  return properties.directRadioState && typeof properties.directRadioState === "object"
    ? properties.directRadioState as Record<string, unknown>
    : {};
}

function isDirectRadioBackedDevice(device: DeviceLite | undefined): boolean {
  const properties = getDeviceProperties(device);
  const source = (properties.source || "").toString().trim().toLowerCase();
  const protocol = ((properties.homebrainDirect as Record<string, unknown> | undefined)?.protocol || "")
    .toString()
    .trim()
    .toLowerCase();
  return source === "homebrain-zigbee"
    || source === "homebrain-zwave"
    || protocol === "zigbee"
    || protocol === "zwave";
}

function directFeatureSupported(device: DeviceLite | undefined, feature: string, supportFlags: string[] = []) {
  const properties = getDeviceProperties(device);
  if (supportFlags.some((flag) => properties[flag] === true)) {
    return true;
  }

  if (Array.isArray(properties.directRadioFeatures)
    && properties.directRadioFeatures.some((entry) => featureTokenMatches(entry, feature))) {
    return true;
  }

  if (Array.isArray(properties.directRadioCapabilities)) {
    return properties.directRadioCapabilities.some((entry) => {
      if (!entry || typeof entry !== "object") {
        return false;
      }
      const capability = entry as Record<string, unknown>;
      return featureTokenMatches(capability.type, feature) || featureTokenMatches(capability.property, feature);
    });
  }

  return false;
}

function hasDirectRadioStateValue(state: Record<string, unknown>, key: string) {
  return getNestedRecordValue(state, key.replace(/^directRadioState\./, "").split(".")) !== undefined;
}

function collectBatteryTriggerOptions(device: DeviceLite | undefined): TriggerPropertyOption[] {
  const properties = getDeviceProperties(device);
  const directRadioState = getDirectRadioState(device);
  const smartThingsCandidates = isDirectRadioBackedDevice(device)
    ? []
    : [{ key: "smartThingsBatteryLevel", value: properties.smartThingsBatteryLevel }];
  const candidates = [
    { key: "directRadioState.batteryLevel", value: directRadioState.batteryLevel },
    { key: "homeBrainBatteryLevel", value: properties.homeBrainBatteryLevel },
    { key: "directBatteryLevel", value: properties.directBatteryLevel },
    { key: "batteryLevel", value: properties.batteryLevel },
    { key: "matterBatteryLevel", value: properties.matterBatteryLevel },
    ...smartThingsCandidates
  ];

  const match = candidates.find((candidate) => clampPercentValue(candidate.value) !== null);
  const supportsBattery = Boolean(match) || directFeatureSupported(device, "battery", ["supportsBattery"]);
  if (!supportsBattery) {
    return [];
  }

  const options: TriggerPropertyOption[] = [{
    key: match?.key || "directRadioState.batteryLevel",
    label: "Battery level (%)",
    kind: "number",
    unit: "%",
    batteryMetric: true
  }];

  if (directRadioState.batteryLow !== undefined || directFeatureSupported(device, "battery", ["supportsBattery"])) {
    options.push({
      key: "directRadioState.batteryLow",
      label: "Battery low",
      kind: "boolean"
    });
  }

  if (directRadioState.batteryVoltage !== undefined || directFeatureSupported(device, "battery", ["supportsBattery"])) {
    options.push({
      key: "directRadioState.batteryVoltage",
      label: "Battery voltage (V)",
      kind: "number",
      unit: "V"
    });
  }

  return options;
}

function collectDirectRadioStateTriggerOptions(device: DeviceLite | undefined): TriggerPropertyOption[] {
  const state = getDirectRadioState(device);
  const candidates: Array<TriggerPropertyOption & { feature: string; supportFlags?: string[] }> = [
    { key: "directRadioState.contactOpen", label: "Contact open", kind: "boolean", feature: "contact", supportFlags: ["supportsContactSensor"] },
    { key: "directRadioState.motionActive", label: "Motion active", kind: "boolean", feature: "motion", supportFlags: ["supportsMotionSensor"] },
    { key: "directRadioState.vibrationActive", label: "Vibration active", kind: "boolean", feature: "vibration", supportFlags: ["supportsVibrationSensor"] },
    { key: "directRadioState.accelerationActive", label: "Acceleration active", kind: "boolean", feature: "acceleration", supportFlags: ["supportsAccelerationSensor"] },
    { key: "directRadioState.tamperActive", label: "Tamper active", kind: "boolean", feature: "tamper", supportFlags: ["supportsTamperSensor"] },
    { key: "directRadioState.waterDetected", label: "Water detected", kind: "boolean", feature: "water", supportFlags: ["supportsWaterSensor"] },
    { key: "directRadioState.temperatureF", label: "Temperature (°F)", kind: "number", unit: "°F", feature: "temperature", supportFlags: ["supportsTemperatureSensor"] },
    { key: "directRadioState.humidity", label: "Humidity (%)", kind: "number", unit: "%", feature: "humidity", supportFlags: ["supportsHumiditySensor"] },
    { key: "directRadioState.illuminance", label: "Illuminance (lx)", kind: "number", unit: "lx", feature: "illuminance", supportFlags: ["supportsIlluminanceSensor"] },
    { key: "directRadioState.colorTemperatureK", label: "White temperature (K)", kind: "number", unit: "K", feature: "colorTemperature", supportFlags: ["supportsColorTemperature"] },
    { key: "directRadioState.powerW", label: "Power draw (W)", kind: "number", unit: "W", energyMetric: true, feature: "power", supportFlags: ["supportsPowerMeter"] },
    { key: "directRadioState.energyKwh", label: "Energy total (kWh)", kind: "number", unit: "kWh", energyMetric: true, feature: "energy", supportFlags: ["supportsEnergyMeter"] },
    { key: "directRadioState.voltageV", label: "Voltage (V)", kind: "number", unit: "V", feature: "voltage", supportFlags: ["supportsVoltage"] },
    { key: "directRadioState.currentA", label: "Current (A)", kind: "number", unit: "A", energyMetric: true, feature: "current", supportFlags: ["supportsCurrent"] }
  ];

  return candidates
    .filter((option) => hasDirectRadioStateValue(state, option.key)
      || directFeatureSupported(device, option.feature, option.supportFlags || []))
    .map(({ feature, supportFlags, ...option }) => option);
}

function collectSmartThingsAttributeOptions(
  node: unknown,
  metadataNode: unknown,
  prefix: string[] = []
): TriggerPropertyOption[] {
  if (!node || typeof node !== "object" || Array.isArray(node)) {
    return [];
  }

  const options: TriggerPropertyOption[] = [];

  Object.entries(node as Record<string, unknown>).forEach(([key, value]) => {
    if (key === "byComponent") {
      Object.entries((value as Record<string, unknown>) || {}).forEach(([componentId, componentValue]) => {
        if (componentId === "main") {
          return;
        }
        options.push(...collectSmartThingsAttributeOptions(componentValue, getNestedRecordValue(metadataNode, [key, componentId]), [...prefix, key, componentId]));
      });
      return;
    }

    const nextPrefix = [...prefix, key];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      options.push(...collectSmartThingsAttributeOptions(value, getNestedRecordValue(metadataNode, [key]), nextPrefix));
      return;
    }

    const metadata = getNestedRecordValue(metadataNode, [key]) as Record<string, unknown> | undefined;
    const unit = typeof metadata?.unit === "string" && metadata.unit.trim() ? metadata.unit.trim() : undefined;
    const optionKey = `smartThingsAttributeValues.${nextPrefix.join(".")}`;
    const aliasKey = `${nextPrefix[nextPrefix.length - 2] || ""}.${nextPrefix[nextPrefix.length - 1] || ""}`;
    options.push({
      key: optionKey,
      label: formatSmartThingsAttributeLabel(nextPrefix, unit),
      kind: inferTriggerPropertyKind(value),
      unit,
      energyMetric: isEnergyTriggerProperty(optionKey),
      batteryMetric: aliasKey === "battery.battery" || aliasKey === "battery.batteryLevel"
    });
  });

  return options;
}

function collectSenseTriggerOptions(device: DeviceLite | undefined): TriggerPropertyOption[] {
  const source = getDeviceSource(device)
  if (source !== "sense") {
    return []
  }

  const sense = ((device?.properties as Record<string, unknown> | undefined)?.sense as Record<string, unknown> | undefined) || undefined
  const dayTrend = (sense?.trends as Record<string, unknown> | undefined)?.day as Record<string, unknown> | undefined
  const options: TriggerPropertyOption[] = []

  const pushNumericOption = (key: string, value: unknown, unit?: string, energyMetric = false) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return
    }

    options.push({
      key,
      label: formatTriggerPropertyLabel(key),
      kind: "number",
      unit,
      energyMetric
    })
  }

  pushNumericOption("sense.currentPowerW", sense?.currentPowerW, "W", true)
  pushNumericOption("sense.alwaysOnW", sense?.alwaysOnW, "W", true)
  pushNumericOption("sense.activeDeviceCount", sense?.activeDeviceCount)

  if (sense?.entityType === "monitor") {
    pushNumericOption("sense.trends.day.consumptionTotalKwh", dayTrend?.consumptionTotalKwh, "kWh", true)
  } else {
    pushNumericOption("sense.trends.day.energyKwh", dayTrend?.energyKwh, "kWh", true)
  }

  return options
}

function getTriggerPropertyOptions(device: DeviceLite | undefined): TriggerPropertyOption[] {
  const options: TriggerPropertyOption[] = [
    { key: "status", label: "Status", kind: "boolean" },
    { key: "isOnline", label: "Online state", kind: "boolean" }
  ];

  if (typeof device?.brightness === "number" || directFeatureSupported(device, "brightness", ["supportsBrightness"])) {
    options.push({ key: "brightness", label: "Brightness (%)", kind: "number", unit: "%" });
  }
  if (typeof device?.temperature === "number") {
    options.push({ key: "temperature", label: "Temperature", kind: "number" });
  }
  if (typeof device?.targetTemperature === "number") {
    options.push({ key: "targetTemperature", label: "Target temperature", kind: "number" });
  }
  if (typeof device?.colorTemperature === "number" || directFeatureSupported(device, "colorTemperature", ["supportsColorTemperature"])) {
    options.push({ key: "colorTemperature", label: "White temperature (K)", kind: "number", unit: "K" });
  }

  const attributeValues = (device?.properties as Record<string, unknown> | undefined)?.smartThingsAttributeValues;
  const attributeMetadata = (device?.properties as Record<string, unknown> | undefined)?.smartThingsAttributeMetadata;
  options.push(...collectBatteryTriggerOptions(device));
  options.push(...collectDirectRadioStateTriggerOptions(device));
  options.push(...collectSenseTriggerOptions(device));
  options.push(...collectSmartThingsAttributeOptions(attributeValues, attributeMetadata));

  const unique = new Map<string, TriggerPropertyOption>();
  options.forEach((option) => {
    if (option.batteryMetric && Array.from(unique.values()).some((entry) => entry.batteryMetric)) {
      return;
    }
    if (!unique.has(option.key)) {
      unique.set(option.key, option);
    }
  });
  return [...unique.values()];
}

function getDefaultTriggerValue(option: TriggerPropertyOption) {
  if (option.kind === "boolean") {
    return true
  }

  if (option.kind === "number") {
    if (option.batteryMetric) {
      return 20
    }
    return option.energyMetric ? 25 : 0
  }

  return ""
}

function getPreferredTriggerPropertyOption(device: DeviceLite | undefined) {
  const options = getTriggerPropertyOptions(device)
  if (isWorkflowEnergyMonitorDevice(device)) {
    return options.find((option) => option.key === "sense.currentPowerW")
      || options.find((option) => option.energyMetric)
      || options[0]
  }

  return options.find((option) => option.key === "status") || options[0]
}

const SENSOR_TRIGGER_FEATURES = [
  "contact",
  "motion",
  "vibration",
  "acceleration",
  "water",
  "tamper",
  "temperature",
  "humidity",
  "illuminance"
];

const SENSOR_SMARTTHINGS_CAPABILITIES = [
  "contactSensor",
  "motionSensor",
  "waterSensor",
  "presenceSensor",
  "accelerationSensor",
  "tamperAlert",
  "temperatureMeasurement",
  "relativeHumidityMeasurement",
  "illuminanceMeasurement"
];

function isSensorTriggerDevice(device: DeviceLite | null | undefined) {
  if (!device) {
    return false;
  }
  if (String(device.type || "").trim().toLowerCase() === "sensor") {
    return true;
  }
  if (SENSOR_TRIGGER_FEATURES.some((feature) => directFeatureSupported(device, feature, [
    `supports${feature.charAt(0).toUpperCase()}${feature.slice(1)}Sensor`
  ]))) {
    return true;
  }
  const attributes = (device.properties as Record<string, unknown> | undefined)?.smartThingsAttributeValues;
  if (attributes && typeof attributes === "object" && !Array.isArray(attributes)) {
    return SENSOR_SMARTTHINGS_CAPABILITIES.some((capability) => capability in (attributes as Record<string, unknown>));
  }
  return false;
}

const SENSOR_PROPERTY_KEY_PATTERN = /^(status|isOnline|temperature|directRadioState\.(contactOpen|motionActive|vibrationActive|accelerationActive|tamperActive|waterDetected|temperatureF|humidity|illuminance|batteryLevel|batteryLow|batteryVoltage)|homeBrainBatteryLevel|directBatteryLevel|batteryLevel|matterBatteryLevel|smartThingsBatteryLevel|smartThingsAttributeValues\.(contactSensor|motionSensor|waterSensor|presenceSensor|accelerationSensor|tamperAlert|temperatureMeasurement|relativeHumidityMeasurement|illuminanceMeasurement|battery)\..+)$/;

function filterSensorTriggerPropertyOptions(options: TriggerPropertyOption[]) {
  return options.filter((option) => SENSOR_PROPERTY_KEY_PATTERN.test(option.key));
}

// Friendly event phrasing for boolean sensor readings ("Opens" reads better
// than "equals true" when building a door-open trigger).
const SENSOR_BOOLEAN_EVENT_LABELS: Record<string, { whenTrue: string; whenFalse: string }> = {
  "directRadioState.contactOpen": { whenTrue: "Opens", whenFalse: "Closes" },
  "directRadioState.motionActive": { whenTrue: "Motion starts", whenFalse: "Motion stops" },
  "directRadioState.vibrationActive": { whenTrue: "Vibration starts", whenFalse: "Vibration stops" },
  "directRadioState.accelerationActive": { whenTrue: "Movement starts", whenFalse: "Movement stops" },
  "directRadioState.tamperActive": { whenTrue: "Tamper triggered", whenFalse: "Tamper cleared" },
  "directRadioState.waterDetected": { whenTrue: "Water detected", whenFalse: "Water cleared" },
  "directRadioState.batteryLow": { whenTrue: "Battery goes low", whenFalse: "Battery recovers" },
  status: { whenTrue: "Becomes active (open / detected)", whenFalse: "Becomes inactive (closed / clear)" },
  isOnline: { whenTrue: "Comes online", whenFalse: "Goes offline" }
};

function getSensorBooleanEventLabels(propertyKey: string) {
  return SENSOR_BOOLEAN_EVENT_LABELS[propertyKey] || { whenTrue: "Becomes true", whenFalse: "Becomes false" };
}

// Known SmartThings sensor attribute string values, so the value field can be
// a friendly two-option select instead of free text.
const SENSOR_STRING_EVENT_VALUES: Record<string, [string, string]> = {
  contact: ["open", "closed"],
  motion: ["active", "inactive"],
  water: ["wet", "dry"],
  presence: ["present", "not present"],
  acceleration: ["active", "inactive"],
  tamper: ["detected", "clear"]
};

function getSensorStringEventValues(propertyKey: string): [string, string] | null {
  const attribute = propertyKey.split(".").pop() || "";
  return SENSOR_STRING_EVENT_VALUES[attribute] || null;
}

function getPreferredSensorTriggerPropertyOption(device: DeviceLite | undefined) {
  const options = filterSensorTriggerPropertyOptions(getTriggerPropertyOptions(device));
  return options.find((option) => option.key === "directRadioState.contactOpen")
    || options.find((option) => option.key === "directRadioState.motionActive")
    || options.find((option) => option.kind === "boolean" && option.key !== "isOnline")
    || options.find((option) => option.key !== "isOnline")
    || options[0];
}

function isDeviceTriggerType(type: WorkflowTriggerType) {
  return type === "device_state" || type === "sensor";
}

function normalizeTriggerOperator(value: unknown, kind: TriggerPropertyKind) {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  const allowed = kind === "number" ? NUMERIC_TRIGGER_OPERATORS : kind === "string" ? TEXT_TRIGGER_OPERATORS : ["eq", "neq"];
  return allowed.includes(normalized as any) ? normalized : "eq";
}

function getDefaultTriggerOperator(option: TriggerPropertyOption, previousOperator: unknown) {
  const normalizedPrevious = normalizeTriggerOperator(previousOperator, option.kind);
  if (option.kind === "number" && option.batteryMetric && normalizedPrevious === "eq") {
    return "lt";
  }
  if (option.kind === "number" && option.energyMetric && normalizedPrevious === "eq") {
    return "gt";
  }
  return normalizedPrevious;
}

function normalizeSolarScheduleEvent(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "sunrise" || normalized === "sunset" ? normalized : null;
}

function isSolarScheduleTrigger(conditions: Record<string, unknown>) {
  return Boolean(normalizeSolarScheduleEvent(conditions.event));
}

function getScheduleMode(conditions: Record<string, unknown>) {
  return isSolarScheduleTrigger(conditions) ? "solar" : "cron";
}

function isTriggeringDeviceTarget(target: WorkflowActionTarget | undefined) {
  if (!target || typeof target !== "object" || Array.isArray(target)) {
    return false;
  }

  const kind = typeof target.kind === "string" ? target.kind : target.type;
  const key = typeof target.key === "string" ? target.key : target.contextKey;
  return String(kind || "").toLowerCase() === "context" && key === "triggeringDeviceId";
}

function buildTriggeringDeviceTarget(): WorkflowActionTarget {
  return { kind: "context", key: "triggeringDeviceId" };
}

function normalizeDeviceGroups(groups: unknown): string[] {
  const values = Array.isArray(groups)
    ? groups
    : typeof groups === "string"
      ? groups.split(",")
      : [];

  const seen = new Set<string>();
  const normalized: string[] = [];

  values.forEach((entry) => {
    const trimmed = String(entry || "").trim();
    if (!trimmed) {
      return;
    }

    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      return;
    }

    seen.add(key);
    normalized.push(trimmed);
  });

  return normalized;
}

function isDeviceGroupTarget(target: WorkflowActionTarget | undefined) {
  if (!target || typeof target !== "object" || Array.isArray(target)) {
    return false;
  }

  const kind = String(target.kind || target.type || "").toLowerCase();
  const group = String(target.group || target.name || target.label || target.value || "").trim();
  return (kind === "device_group" || kind === "group") && Boolean(group);
}

function buildDeviceGroupTarget(group: string): WorkflowActionTarget {
  return {
    kind: "device_group",
    group
  };
}

function getDeviceGroupName(target: WorkflowActionTarget | undefined) {
  if (!isDeviceGroupTarget(target)) {
    return null;
  }

  const group = String((target as Record<string, unknown>).group
    || (target as Record<string, unknown>).name
    || (target as Record<string, unknown>).label
    || (target as Record<string, unknown>).value
    || "").trim();
  return group || null;
}

function getDeviceGroupTargetSelectValue(group: string) {
  return `${DEVICE_GROUP_TARGET_PREFIX}${group}`;
}

function parseDeviceGroupSelectValue(value: string) {
  return value.startsWith(DEVICE_GROUP_TARGET_PREFIX)
    ? value.slice(DEVICE_GROUP_TARGET_PREFIX.length)
    : null;
}

function getAlexaDeviceIdFromEntry(target: unknown) {
  if (typeof target === "string") {
    return target.trim();
  }
  if (!target || typeof target !== "object" || Array.isArray(target)) {
    return "";
  }

  return String(
    (target as Record<string, unknown>).alexaDeviceId
    || (target as Record<string, unknown>).deviceId
    || (target as Record<string, unknown>).id
    || (target as Record<string, unknown>).value
    || ""
  ).trim();
}

function getAlexaDeviceIdsFromTarget(target: WorkflowActionTarget | undefined): string[] {
  if (typeof target === "string") {
    return target.trim() ? [target.trim()] : [];
  }
  if (Array.isArray(target)) {
    return target.map(getAlexaDeviceIdFromEntry).filter(Boolean);
  }
  if (!target || typeof target !== "object") {
    return [];
  }

  const record = target as Record<string, unknown>;
  const nestedTargets = Array.isArray(record.devices)
    ? record.devices
    : Array.isArray(record.alexaDevices)
      ? record.alexaDevices
      : Array.isArray(record.targets)
        ? record.targets
        : null;

  if (nestedTargets) {
    return nestedTargets.map(getAlexaDeviceIdFromEntry).filter(Boolean);
  }

  const singleId = getAlexaDeviceIdFromEntry(target);
  return singleId ? [singleId] : [];
}

function buildAlexaDeviceTargetEntry(device: AlexaDeviceSummary | undefined) {
  if (!device?.id) {
    return null;
  }

  return {
    alexaDeviceId: device.id,
    name: device.name,
    brokerAccountId: device.brokerAccountId || ""
  };
}

function buildAlexaDeviceTarget(device: AlexaDeviceSummary | undefined): WorkflowActionTarget {
  const entry = buildAlexaDeviceTargetEntry(device);
  return entry ? { kind: "alexa_device", ...entry } : null;
}

function buildAlexaDevicesTarget(devices: AlexaDeviceSummary[]): WorkflowActionTarget {
  const targets = devices
    .map(buildAlexaDeviceTargetEntry)
    .filter((entry): entry is NonNullable<ReturnType<typeof buildAlexaDeviceTargetEntry>> => Boolean(entry));

  if (targets.length === 0) {
    return null;
  }

  if (targets.length === 1) {
    return { kind: "alexa_device", ...targets[0] };
  }

  return {
    kind: "alexa_devices",
    devices: targets
  };
}

function formatAlexaDeviceLabel(device: AlexaDeviceSummary) {
  return device.room ? `${device.name} (${device.room})` : device.name;
}

function getAlexaDeviceLabel(devices: AlexaDeviceSummary[], target: WorkflowActionTarget | undefined) {
  const targetIds = getAlexaDeviceIdsFromTarget(target);
  if (targetIds.length === 0) {
    return "No Alexa devices selected";
  }

  const labels = targetIds.map((targetId) => {
    const match = devices.find((device) => device.id === targetId || device.deviceId === targetId);
    return match ? formatAlexaDeviceLabel(match) : targetId;
  });

  if (labels.length <= 2) {
    return labels.join(", ");
  }

  return `${labels.slice(0, 2).join(", ")} and ${labels.length - 2} more`;
}

function getDefaultDeviceTarget(triggerType: WorkflowTriggerType, devices: DeviceLite[]): WorkflowActionTarget {
  if (triggerType === "device_state") {
    return buildTriggeringDeviceTarget();
  }
  if (triggerType === "sensor") {
    return devices[0]?._id || null;
  }

  return devices[0]?._id || null;
}

function buildDefaultAction(triggerType: WorkflowTriggerType, devices: DeviceLite[]): WorkflowAction {
  const target = getDefaultDeviceTarget(triggerType, devices);
  const targetDevice = typeof target === "string" ? devices.find((device) => device._id === target) : null;
  return {
    type: "device_control",
    target,
    parameters: buildDeviceControlParameters({
      targetDevice,
      desiredAction: undefined
    }).parameters
  };
}

function getActionTargetSelectValue(target: WorkflowActionTarget | undefined) {
  if (isTriggeringDeviceTarget(target)) {
    return TRIGGERING_DEVICE_TARGET_VALUE;
  }

  if (isDeviceGroupTarget(target)) {
    return getDeviceGroupTargetSelectValue(getDeviceGroupName(target) || "");
  }

  return typeof target === "string" ? target : "";
}

function getDefaultTriggerConditions(type: WorkflowTriggerType) {
  if (type === "time") {
    return { hour: 7, minute: 0, days: ["monday", "tuesday", "wednesday", "thursday", "friday"] };
  }
  if (type === "schedule") {
    return { cron: "0 7 * * 1-5" };
  }
  if (type === "device_state") {
    return { deviceId: "", state: "on", property: "status", operator: "eq", value: true };
  }
  if (type === "sensor") {
    return { deviceId: "", property: "", operator: "eq", value: true, forSeconds: 0 };
  }
  if (type === "security_alarm_status") {
    return { states: ["armedStay", "armedAway"] };
  }
  return {};
}

function buildDeviceStateTriggerConditions(device: DeviceLite | undefined, previousForSeconds: unknown = 0, preferSensorReading = false) {
  const preferredOption = (preferSensorReading ? getPreferredSensorTriggerPropertyOption(device) : getPreferredTriggerPropertyOption(device)) || {
    key: "status",
    label: "Status",
    kind: "boolean" as TriggerPropertyKind
  }

  return {
    deviceId: device?._id || "",
    property: preferredOption.key,
    operator: getDefaultTriggerOperator(preferredOption, "eq"),
    value: getDefaultTriggerValue(preferredOption),
    state: preferredOption.kind === "boolean" && preferredOption.key === "status" ? "on" : undefined,
    forSeconds: Math.max(0, Number(previousForSeconds) || 0)
  }
}

function buildGraph(triggerType: WorkflowTriggerType, actions: WorkflowAction[]) {
  const nodes = [
    {
      id: "trigger-1",
      type: "trigger",
      label: `Trigger: ${triggerType}`,
      data: { triggerType },
      position: { x: 60, y: 48 }
    }
  ];
  const edges = [];
  let previous = "trigger-1";
  actions.forEach((action, index) => {
    const id = `action-${index + 1}`;
    const visualType =
      action.type === "device_control" || action.type === "reachy_action"
        ? "device_action"
        : action.type === "scene_activate"
          ? "scene_action"
          : action.type === "alexa_speak"
            ? "notification"
            : action.type;
    nodes.push({
      id,
      type: visualType,
      label: `${index + 1}. ${action.type.replace(/_/g, " ")}`,
      data: {
        actionType: action.type,
        target: action.target,
        parameters: action.parameters || {}
      },
      position: { x: 60, y: 160 + index * 120 }
    });
    edges.push({
      id: `edge-${previous}-${id}`,
      source: previous,
      target: id,
      label: ""
    });
    previous = id;
  });
  return { nodes, edges };
}

function getHarmonyCommandOptions(device: DeviceLite | null | undefined) {
  return isHarmonyCommandDevice(device) ? getHarmonyCommandMetadata(device) : [];
}

function normalizeCapabilityEntry(entry: unknown) {
  if (typeof entry === "string") {
    return entry.trim()
  }

  if (entry && typeof entry === "object") {
    const value = entry as Record<string, unknown>
    for (const key of ["id", "capabilityId", "name"]) {
      if (typeof value[key] === "string") {
        return value[key].trim()
      }
    }
  }

  return ""
}

function propertyListIncludes(properties: Record<string, unknown> | undefined, keys: string[], target: string) {
  const normalizedTarget = target.trim().toLowerCase()
  return keys.some((key) => {
    const list = properties?.[key]
    return Array.isArray(list)
      && list.some((entry) => normalizeCapabilityEntry(entry).toLowerCase() === normalizedTarget)
  })
}

function hasSmartThingsLevelState(properties: Record<string, unknown> | undefined) {
  const values = properties?.smartThingsAttributeValues as Record<string, any> | undefined
  const metadata = properties?.smartThingsAttributeMetadata as Record<string, any> | undefined
  const levelValue = values?.switchLevel?.level
  const levelMetadata = metadata?.switchLevel?.level

  return levelValue !== undefined && levelValue !== null
    || Boolean(levelMetadata && typeof levelMetadata === "object" && Object.keys(levelMetadata).length > 0)
}

function supportsBrightnessAction(device: DeviceLite | null | undefined) {
  const properties = device?.properties
  return Boolean(properties?.supportsBrightness)
    || Number.isFinite(Number(device?.brightness))
    || propertyListIncludes(properties, ["smartThingsCapabilities", "smartthingsCapabilities"], "switchLevel")
    || propertyListIncludes(properties, ["smartThingsCapabilities", "smartthingsCapabilities"], "colorControl")
    || propertyListIncludes(properties, ["directRadioFeatures"], "brightness")
    || propertyListIncludes(properties, ["matterFeatures"], "brightness")
    || hasSmartThingsLevelState(properties)
}

function supportsColorTemperatureAction(device: DeviceLite | null | undefined) {
  const properties = device?.properties
  return Boolean(properties?.supportsColorTemperature)
    || Number.isFinite(Number((device as Record<string, unknown> | null | undefined)?.colorTemperature))
    || propertyListIncludes(properties, ["smartThingsCapabilities", "smartthingsCapabilities"], "colorTemperature")
    || propertyListIncludes(properties, ["directRadioFeatures"], "colorTemperature")
    || propertyListIncludes(properties, ["matterFeatures"], "colorTemperature")
}

function getDeviceActionChoices(device: DeviceLite | null | undefined) {
  if (isWorkflowEnergyMonitorDevice(device)) {
    return []
  }

  const source = getDeviceSource(device);
  if (source === "harmony") {
    if (isHarmonyCommandDevice(device)) {
      const powerCommands = getHarmonyPowerCommands(device);
      const harmonyCommands = getHarmonyCommandOptions(device);
      const choices: string[] = [];

      if (powerCommands.on) {
        choices.push("turn_on");
      }
      if (powerCommands.off) {
        choices.push("turn_off");
      }
      if (powerCommands.toggle || (powerCommands.on && powerCommands.off)) {
        choices.push("toggle");
      }
      if (harmonyCommands.length > 0) {
        choices.push("harmony_command");
      }

      return choices.length > 0 ? choices : ["harmony_command"];
    }

    return ["turn_on", "turn_off", "toggle"];
  }

  switch ((device?.type || "").toLowerCase()) {
    case "light": {
      const choices = ["turn_on", "turn_off", "set_brightness", "set_color"];
      if (supportsColorTemperatureAction(device)) {
        choices.push("set_color_temperature");
      }
      return choices;
    }
    case "thermostat":
      return ["turn_on", "turn_off", "set_temperature"];
    case "lock":
      return ["lock", "unlock"];
    case "garage":
      return ["open", "close"];
    case "switch":
      return supportsBrightnessAction(device)
        ? ["turn_on", "turn_off", "toggle", "set_brightness"]
        : ["turn_on", "turn_off", "toggle"];
    case "speaker":
      return ["turn_on", "turn_off", "toggle"];
    default:
      return ["turn_on", "turn_off"];
  }
}

function getCommonHarmonyCommandOptions(devices: DeviceLite[]) {
  if (!Array.isArray(devices) || devices.length === 0) {
    return [] as HarmonyCommandMetadata[];
  }

  const [firstDevice, ...remainingDevices] = devices;
  const firstCommands = getHarmonyCommandOptions(firstDevice);
  if (firstCommands.length === 0) {
    return [];
  }

  return firstCommands.filter((command) => (
    remainingDevices.every((device) => (
      getHarmonyCommandOptions(device).some((candidate) => candidate.name === command.name)
    ))
  ));
}

function getCommonDeviceActionChoices(devices: DeviceLite[]) {
  if (!Array.isArray(devices) || devices.length === 0) {
    return ["turn_on", "turn_off"];
  }

  const choiceSets = devices.map((device) => getDeviceActionChoices(device));
  const [firstChoices, ...remainingChoices] = choiceSets;
  const sharedChoices = firstChoices.filter((choice) =>
    remainingChoices.every((choices) => choices.includes(choice))
  );

  const filteredChoices = sharedChoices.filter((choice) =>
    choice !== "harmony_command" || getCommonHarmonyCommandOptions(devices).length > 0
  );

  return filteredChoices.length > 0 ? filteredChoices : firstChoices;
}

function getDeviceActionChoiceLabel(choice: string) {
  return DEVICE_ACTION_LABELS[choice] || choice.replace(/_/g, " ");
}

function clampActionNumber(value: unknown, fallback: number, minimum: number, maximum: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }

  return Math.max(minimum, Math.min(maximum, Math.round(numeric)));
}

function buildDeviceControlParameters(options: {
  targetDevice?: DeviceLite | null;
  targetGroupDevices?: DeviceLite[];
  desiredAction?: string;
  currentParameters?: Record<string, unknown>;
}) {
  const currentParameters = options.currentParameters || {};
  const targetGroupDevices = Array.isArray(options.targetGroupDevices) ? options.targetGroupDevices : [];
  const actionChoices = targetGroupDevices.length > 0
    ? getCommonDeviceActionChoices(targetGroupDevices)
    : getDeviceActionChoices(options.targetDevice);
  const harmonyCommands = targetGroupDevices.length > 0
    ? getCommonHarmonyCommandOptions(targetGroupDevices)
    : getHarmonyCommandOptions(options.targetDevice);
  const fallbackAction = actionChoices[0] || "";
  const requestedAction = typeof options.desiredAction === "string" && actionChoices.includes(options.desiredAction)
    ? options.desiredAction
    : fallbackAction;
  const nextParameters: Record<string, unknown> = requestedAction
    ? { action: requestedAction }
    : {};

  if (requestedAction === "set_brightness" || (requestedAction === "turn_on" && actionChoices.includes("set_brightness"))) {
    const brightness = clampActionNumber(currentParameters.brightness ?? currentParameters.value, 100, 0, 100);
    nextParameters.brightness = brightness;
    nextParameters.value = brightness;
  }

  if (requestedAction === "set_temperature") {
    nextParameters.temperature = clampActionNumber(currentParameters.temperature, 72, -50, 150);
  }

  if (requestedAction === "set_color_temperature") {
    const colorTemperature = clampActionNumber(currentParameters.colorTemperature ?? currentParameters.value, 4000, 1500, 6500);
    nextParameters.colorTemperature = colorTemperature;
    nextParameters.value = colorTemperature;
  }

  if (requestedAction === "harmony_command") {
    const requestedCommand = typeof currentParameters.harmonyCommand === "string" && currentParameters.harmonyCommand.trim()
      ? currentParameters.harmonyCommand.trim()
      : (typeof currentParameters.value === "object" && currentParameters.value && !Array.isArray(currentParameters.value)
        ? String((currentParameters.value as Record<string, unknown>).command || "").trim()
        : "");
    const selectedCommand = harmonyCommands.some((command) => command.name === requestedCommand)
      ? requestedCommand
      : (harmonyCommands[0]?.name || "");
    const selectedCommandOption = harmonyCommands.find((command) => command.name === selectedCommand) || null;
    const holdMs = clampActionNumber(
      currentParameters.harmonyHoldMs
        ?? (typeof currentParameters.value === "object" && currentParameters.value && !Array.isArray(currentParameters.value)
          ? (currentParameters.value as Record<string, unknown>).holdMs
          : 0),
      0,
      0,
      5000
    );

    nextParameters.harmonyCommand = selectedCommand;
    nextParameters.harmonyCommandLabel = selectedCommandOption?.label || selectedCommand;
    nextParameters.harmonyHoldMs = holdMs;
  }

  return {
    actionChoices,
    harmonyCommands,
    parameters: nextParameters,
    supportsTurnOnValue: actionChoices.includes("set_brightness")
  };
}

function formatActionVerb(value: unknown) {
  if (typeof value !== "string" || !value.trim()) {
    return "turn on";
  }

  return value.replace(/_/g, " ").trim();
}

function formatDuration(secondsValue: unknown) {
  const seconds = Math.max(0, Number(secondsValue) || 0);
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return minutes > 0 ? `${hours} hr ${minutes} min` : `${hours} hr`;
  }
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const remainderSeconds = seconds % 60;
    return remainderSeconds > 0 ? `${minutes} min ${remainderSeconds} sec` : `${minutes} min`;
  }
  return `${seconds} sec`;
}

function formatOffsetMinutes(offsetValue: unknown) {
  const offset = Math.round(Number(offsetValue) || 0);
  if (offset === 0) {
    return "at the event";
  }

  const absolute = Math.abs(offset);
  const durationLabel = absolute === 1 ? "1 minute" : `${absolute} minutes`;
  return offset > 0 ? `${durationLabel} after` : `${durationLabel} before`;
}

function getDeviceLabel(devices: DeviceLite[], deviceId: string | null | undefined) {
  if (!deviceId) {
    return "No device selected";
  }

  const device = devices.find((entry) => entry._id === deviceId);
  return device ? device.name : "Selected device";
}

function getDeviceGroupLabel(groupName: string | null | undefined) {
  return groupName ? `Group: ${groupName}` : "No group selected";
}

function getSceneLabel(scenes: SceneLite[], sceneId: string | null | undefined) {
  if (!sceneId) {
    return "No scene selected";
  }

  const scene = scenes.find((entry) => entry._id === sceneId);
  return scene ? scene.name : "Selected scene";
}

function getReachyLabel(reachyDevices: ReachyMiniDevice[], reachyId: string | null | undefined) {
  if (!reachyId) {
    return "No Reachy selected";
  }

  const reachy = reachyDevices.find((entry) => getReachyMiniDeviceId(entry) === reachyId);
  return reachy ? reachy.name : "Selected Reachy";
}

function describeTrigger(
  triggerType: WorkflowTriggerType,
  triggerConditions: Record<string, unknown>,
  devices: DeviceLite[]
) {
  switch (triggerType) {
    case "manual":
      return "Runs manually or from a voice/chat command.";
    case "time": {
      const hour = Number(triggerConditions.hour ?? 0);
      const minute = Number(triggerConditions.minute ?? 0);
      const days = Array.isArray(triggerConditions.days) ? triggerConditions.days.join(", ") : "";
      const timeLabel = `${String(Math.max(0, Math.min(23, hour))).padStart(2, "0")}:${String(Math.max(0, Math.min(59, minute))).padStart(2, "0")}`;
      return days ? `Runs at ${timeLabel} on ${days}.` : `Runs at ${timeLabel}.`;
    }
    case "schedule":
      if (isSolarScheduleTrigger(triggerConditions)) {
        const event = normalizeSolarScheduleEvent(triggerConditions.event) || "sunset";
        const offset = Math.round(Number(triggerConditions.offset) || 0);
        if (offset === 0) {
          return `Runs at ${event}.`;
        }
        return `Runs ${formatOffsetMinutes(triggerConditions.offset)} ${event}.`;
      }
      return `Runs on cron schedule "${String(triggerConditions.cron || "")}".`;
    case "device_state": {
      const deviceName = getDeviceLabel(
        devices,
        typeof triggerConditions.deviceId === "string" ? triggerConditions.deviceId : null
      );
      const property = typeof triggerConditions.property === "string" && triggerConditions.property.trim()
        ? triggerConditions.property
        : "status";
      const operator = typeof triggerConditions.operator === "string" && triggerConditions.operator.trim()
        ? triggerConditions.operator
        : "eq";
      const value = Object.prototype.hasOwnProperty.call(triggerConditions, "value")
        ? triggerConditions.value
        : triggerConditions.state ?? true;
      const forSeconds = Math.max(0, Number(triggerConditions.forSeconds) || 0);
      const propertyLabel = formatTriggerPropertyLabel(property).toLowerCase();
      const normalizedOperator = normalizeTriggerOperator(operator, inferTriggerPropertyKind(value));
      const operatorLabel = (TRIGGER_OPERATOR_LABELS[normalizedOperator] || normalizedOperator).toLowerCase();
      const conditionText = `${propertyLabel} ${operatorLabel} ${String(value)}`;
      if (forSeconds > 0) {
        return `${deviceName} keeps ${conditionText} for ${formatDuration(forSeconds)}.`;
      }
      return `${deviceName} reaches ${conditionText}.`;
    }
    case "sensor": {
      if (typeof triggerConditions.deviceId === "string" && triggerConditions.deviceId) {
        const sensorName = getDeviceLabel(devices, triggerConditions.deviceId);
        const property = typeof triggerConditions.property === "string" && triggerConditions.property.trim()
          ? triggerConditions.property
          : "status";
        const value = Object.prototype.hasOwnProperty.call(triggerConditions, "value")
          ? triggerConditions.value
          : true;
        const forSeconds = Math.max(0, Number(triggerConditions.forSeconds) || 0);
        const holdSuffix = forSeconds > 0 ? ` and stays that way for ${formatDuration(forSeconds)}` : "";
        if (typeof value === "boolean") {
          const labels = getSensorBooleanEventLabels(property);
          return `${sensorName}: ${(value ? labels.whenTrue : labels.whenFalse).toLowerCase()}${holdSuffix}.`;
        }
        const operator = typeof triggerConditions.operator === "string" && triggerConditions.operator.trim()
          ? triggerConditions.operator
          : "eq";
        const operatorLabel = (TRIGGER_OPERATOR_LABELS[normalizeTriggerOperator(operator, inferTriggerPropertyKind(value))] || operator).toLowerCase();
        return `${sensorName}: ${formatTriggerPropertyLabel(property).toLowerCase()} ${operatorLabel} ${String(value)}${holdSuffix}.`;
      }
      return `Runs when ${String(triggerConditions.sensorType || "a sensor")} is ${String(triggerConditions.condition || "triggered")}.`;
    }
    case "security_alarm_status": {
      const states = Array.isArray(triggerConditions.states)
        ? triggerConditions.states.filter(Boolean).join(", ")
        : "";
      return states ? `Runs when the alarm enters ${states}.` : "Runs when the security alarm state changes.";
    }
    default:
      return "Trigger configuration ready.";
  }
}

function describeAction(
  action: WorkflowAction,
  devices: DeviceLite[],
  scenes: SceneLite[],
  triggerDeviceId: string | null,
  alexaDevices: AlexaDeviceSummary[],
  reachyDevices: ReachyMiniDevice[]
) {
  switch (action.type) {
    case "device_control": {
      const targetLabel = isTriggeringDeviceTarget(action.target)
        ? getDeviceLabel(devices, triggerDeviceId) === "No device selected"
          ? "the triggering device"
          : getDeviceLabel(devices, triggerDeviceId)
        : isDeviceGroupTarget(action.target)
          ? getDeviceGroupLabel(getDeviceGroupName(action.target))
          : getDeviceLabel(devices, typeof action.target === "string" ? action.target : null);
      if (String(action.parameters?.action || "") === "harmony_command") {
        const commandLabel = String(
          action.parameters?.harmonyCommandLabel
          || action.parameters?.harmonyCommand
          || "Harmony command"
        );
        const holdMs = Math.max(0, Number(action.parameters?.harmonyHoldMs) || 0);
        return `${targetLabel} -> send ${commandLabel}${holdMs > 0 ? ` (${holdMs} ms hold)` : ""}.`;
      }
      const verb = formatActionVerb(action.parameters?.action);
      if (verb === "set brightness") {
        return `${targetLabel} -> ${verb} to ${String(action.parameters?.brightness ?? action.parameters?.value ?? 100)}.`;
      }
      if (verb === "set temperature") {
        return `${targetLabel} -> ${verb} to ${String(action.parameters?.temperature ?? 72)}.`;
      }
      return `${targetLabel} -> ${verb}.`;
    }
    case "scene_activate":
      return `Activate ${getSceneLabel(scenes, typeof action.target === "string" ? action.target : null)}.`;
    case "delay":
      return `Wait ${formatDuration(action.parameters?.seconds ?? 0)}.`;
    case "notification": {
      const message = String(action.parameters?.message || "").trim();
      return message ? `Send "${message}".` : "Send a notification.";
    }
    case "alexa_speak": {
      const message = String(action.parameters?.message || "").trim();
      const targetLabel = getAlexaDeviceLabel(alexaDevices, action.target);
      return message ? `${targetLabel} -> say "${message}".` : `${targetLabel} -> say a message.`;
    }
    case "reachy_action": {
      const targetLabel = getReachyLabel(reachyDevices, typeof action.target === "string" ? action.target : null);
      const command = String(action.parameters?.action || "wake");
      if (command === "home_report") return `${targetLabel} → ${action.parameters?.report} report`;
      if (command === "look") {
        return `${targetLabel} -> look ${String(action.parameters?.direction || "center")}.`;
      }
      if (command === "set_antennas") {
        return `${targetLabel} -> set antennas to ${String(action.parameters?.position || "neutral")}.`;
      }
      if (command === "set_body_yaw") {
        return `${targetLabel} -> rotate body to ${String(action.parameters?.angleDeg ?? 0)}°.`;
      }
      if (command === "set_motor_mode") {
        return `${targetLabel} -> set motors to ${String(action.parameters?.mode || "gravity_compensation").replace(/_/g, " ")}.`;
      }
      if (command === "play_emotion") {
        return `${targetLabel} -> play ${String(action.parameters?.emotion || "happy")} expression.`;
      }
      if (command === "play_move") {
        return `${targetLabel} -> play ${String(action.parameters?.move || "greet").replace(/_/g, " ")} movement.`;
      }
      if (command === "set_volume" || command === "set_microphone_volume") {
        const label = command === "set_volume" ? "speaker" : "microphone";
        return `${targetLabel} -> set ${label} volume to ${String(action.parameters?.volume ?? 50)}%.`;
      }
      if (command === "speak") {
        const text = String(action.parameters?.text || "").trim();
        return text ? `${targetLabel} -> say "${text}".` : `${targetLabel} -> speak.`;
      }
      const actionLabel = REACHY_ACTION_OPTIONS.find((option) => option.value === command)?.label || command.replace(/_/g, " ");
      return `${targetLabel} -> ${actionLabel.toLowerCase()}.`;
    }
    case "condition":
      return "Only continue when the condition evaluates as true.";
    default:
      return ACTION_LABELS[action.type] || action.type;
  }
}

export function WorkflowBuilderDialog({
  open,
  onOpenChange,
  initialWorkflow,
  devices,
  deviceGroups: availableDeviceGroups = [],
  scenes,
  alexaDevices = [],
  onSave,
  isSaving = false
}: Props) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<Workflow["category"]>("custom");
  const [priority, setPriority] = useState(5);
  const [cooldown, setCooldown] = useState(0);
  const [voiceAliasesText, setVoiceAliasesText] = useState("");
  const [triggerType, setTriggerType] = useState<WorkflowTriggerType>("manual");
  const [triggerConditions, setTriggerConditions] = useState<Record<string, unknown>>({});
  const [actions, setActions] = useState<WorkflowAction[]>([DEFAULT_ACTION]);
  const [reachyDevices, setReachyDevices] = useState<ReachyMiniDevice[]>([]);
  const [reachyDevicesLoading, setReachyDevicesLoading] = useState(false);
  const [reachyDevicesError, setReachyDevicesError] = useState("");
  const [reachyDevicesRefreshKey, setReachyDevicesRefreshKey] = useState(0);

  const actionableDevices = useMemo(
    () => devices.filter((device) => !isWorkflowEnergyMonitorDevice(device)),
    [devices]
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    if (initialWorkflow) {
      setName(initialWorkflow.name || "");
      setDescription(initialWorkflow.description || "");
      setCategory(initialWorkflow.category || "custom");
      setPriority(initialWorkflow.priority || 5);
      setCooldown(initialWorkflow.cooldown || 0);
      setVoiceAliasesText((initialWorkflow.voiceAliases || []).join(", "));
      setTriggerType((initialWorkflow.trigger?.type as WorkflowTriggerType) || "manual");
      setTriggerConditions(initialWorkflow.trigger?.conditions || {});
      setActions(initialWorkflow.actions?.length
        ? initialWorkflow.actions.map(normalizeReachyActionForEditor)
        : [buildDefaultAction("manual", actionableDevices)]);
      return;
    }

    setName("");
    setDescription("");
    setCategory("custom");
    setPriority(5);
    setCooldown(0);
    setVoiceAliasesText("");
    setTriggerType("manual");
    setTriggerConditions({});
    setActions([buildDefaultAction("manual", actionableDevices)]);
  }, [actionableDevices, initialWorkflow, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    let active = true;
    setReachyDevicesLoading(true);
    setReachyDevicesError("");
    getReachyMiniDevices()
      .then((response) => {
        if (active) {
          setReachyDevices(response.devices || []);
          setReachyDevicesError("");
        }
      })
      .catch((error) => {
        if (active) {
          setReachyDevices([]);
          setReachyDevicesError(error instanceof Error ? error.message : "Unable to load Reachy Mini devices.");
        }
      })
      .finally(() => {
        if (active) {
          setReachyDevicesLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [open, reachyDevicesRefreshKey]);

  useEffect(() => {
    const defaultReachy = reachyDevices[0] || null;
    const defaultReachyId = defaultReachy ? getReachyMiniDeviceId(defaultReachy) : "";
    if (!defaultReachyId) {
      return;
    }

    setActions((current) => current.map((action) => {
      if (action.type !== "reachy_action" || action.target) return action;
      const availableActions = getReachyActionOptions(defaultReachy);
      const command = String(action.parameters?.action || "wake");
      const nextCommand = availableActions.some((option) => option.value === command)
        ? command
        : availableActions[0]?.value;
      return {
        ...action,
        target: defaultReachyId,
        parameters: nextCommand ? getDefaultReachyParameters(nextCommand) : action.parameters
      };
    }));
  }, [reachyDevices]);

  const visualGraph = useMemo(() => buildGraph(triggerType, actions), [triggerType, actions]);

  const deviceGroups = useMemo(() => {
    const groups = new Map<string, {
      name: string;
      description?: string;
      devices: DeviceLite[];
    }>();

    const ensureGroup = (groupName: string, description?: string) => {
      const trimmed = String(groupName || "").trim();
      if (!trimmed) {
        return null;
      }

      const key = trimmed.toLowerCase();
      if (!groups.has(key)) {
        groups.set(key, {
          name: trimmed,
          description: typeof description === "string" ? description.trim() : "",
          devices: []
        });
      } else if (description && !groups.get(key)?.description) {
        groups.get(key)!.description = description.trim();
      }

      return groups.get(key) || null;
    };

    availableDeviceGroups.forEach((group) => {
      ensureGroup(group.name, group.description);
    });

    devices.forEach((device) => {
      normalizeDeviceGroups(device.groups).forEach((groupName) => {
        ensureGroup(groupName)?.devices.push(device);
      });
    });

    return [...groups.values()].sort((left, right) => left.name.localeCompare(right.name));
  }, [availableDeviceGroups, devices]);

  const actionableDeviceGroups = useMemo(() => {
    return deviceGroups.filter((group) => (
      group.devices.length > 0 && group.devices.every((device) => !isWorkflowEnergyMonitorDevice(device))
    ))
  }, [deviceGroups]);

  const deviceGroupsByName = useMemo(() => {
    return deviceGroups.reduce<Map<string, {
      name: string;
      description?: string;
      devices: DeviceLite[];
    }>>((acc, group) => {
      acc.set(group.name.toLowerCase(), group);
      return acc;
    }, new Map());
  }, [deviceGroups]);

  const actionableDeviceGroupsByName = useMemo(() => {
    return actionableDeviceGroups.reduce<Map<string, {
      name: string;
      description?: string;
      devices: DeviceLite[];
    }>>((acc, group) => {
      acc.set(group.name.toLowerCase(), group);
      return acc;
    }, new Map());
  }, [actionableDeviceGroups]);
  const actionableDeviceGroupPickerItems = useMemo(
    () => actionableDeviceGroups.map((group) => ({
      value: getDeviceGroupTargetSelectValue(group.name),
      label: group.name,
      description: `Device group • ${group.devices.length} device${group.devices.length === 1 ? "" : "s"}`,
      keywords: [
        group.name,
        "group",
        group.description || "",
        ...group.devices.map((device) => device.name)
      ].filter(Boolean),
      sources: Array.from(new Set(group.devices.flatMap(getDeviceSourceFacets)))
    })),
    [actionableDeviceGroups]
  );

  const triggerDeviceId = typeof triggerConditions.deviceId === "string" ? triggerConditions.deviceId : null;
  const triggerDevice = useMemo(
    () => devices.find((device) => device._id === triggerDeviceId),
    [devices, triggerDeviceId]
  );
  const triggerDeviceSupportsControl = !isWorkflowEnergyMonitorDevice(triggerDevice)
  const sensorTriggerDevices = useMemo(
    () => devices.filter((device) => isSensorTriggerDevice(device)),
    [devices]
  );
  const triggerPropertyOptions = useMemo(
    () => getTriggerPropertyOptions(triggerDevice),
    [triggerDevice]
  );
  const effectiveTriggerDevices = triggerType === "sensor" && sensorTriggerDevices.length > 0
    ? sensorTriggerDevices
    : devices;
  const effectiveTriggerPropertyOptions = useMemo(
    () => (triggerType === "sensor" ? filterSensorTriggerPropertyOptions(triggerPropertyOptions) : triggerPropertyOptions),
    [triggerType, triggerPropertyOptions]
  );
  const selectedTriggerProperty = typeof triggerConditions.property === "string" && triggerConditions.property.trim()
    ? triggerConditions.property
    : "status";
  const selectedTriggerPropertyOption = effectiveTriggerPropertyOptions.find((option) => option.key === selectedTriggerProperty)
    || triggerPropertyOptions.find((option) => option.key === selectedTriggerProperty)
    || {
      key: selectedTriggerProperty,
      label: formatTriggerPropertyLabel(selectedTriggerProperty),
      kind: inferTriggerPropertyKind(triggerConditions.value)
    };
  const selectedTriggerOperator = normalizeTriggerOperator(triggerConditions.operator, selectedTriggerPropertyOption.kind);
  const selectedTriggerOperatorOptions = getTriggerOperatorOptions(selectedTriggerPropertyOption.kind);
  const energyThresholdTrigger = Boolean(selectedTriggerPropertyOption.energyMetric);
  const batteryThresholdTrigger = Boolean(selectedTriggerPropertyOption.batteryMetric);
  const thresholdTrigger = energyThresholdTrigger || batteryThresholdTrigger;
  const triggerValueLabel = selectedTriggerPropertyOption.kind === "number"
    ? `${thresholdTrigger ? "Threshold" : "Value"}${selectedTriggerPropertyOption.unit ? ` (${selectedTriggerPropertyOption.unit})` : ""}`
    : "Value";
  const triggerSummary = useMemo(
    () => describeTrigger(triggerType, triggerConditions, devices),
    [devices, triggerConditions, triggerType]
  );
  const actionSummaries = useMemo(
    () => actions.map((action) => describeAction(action, devices, scenes, triggerDeviceId, alexaDevices, reachyDevices)),
    [actions, alexaDevices, devices, reachyDevices, scenes, triggerDeviceId]
  );
  const reachyActionValidationIssues = useMemo(() => actions.flatMap((action, index) => {
    if (action.type !== "reachy_action") return [];
    const issues: string[] = [];
    const targetId = typeof action.target === "string" ? action.target.trim() : "";
    const target = targetId
      ? reachyDevices.find((device) => getReachyMiniDeviceId(device) === targetId)
      : null;
    const command = String(action.parameters?.action || "wake");
    if (!targetId) {
      issues.push(`Step ${index + 1}: select a Reachy Mini.`);
    } else if (!target) {
      issues.push(`Step ${index + 1}: the selected Reachy Mini is no longer enrolled.`);
    } else if (!getReachyActionOptions(target).some((option) => option.value === command)) {
      issues.push(`Step ${index + 1}: ${command.replace(/_/g, " ")} is unavailable on the selected Reachy Mini or blocked by its privacy settings.`);
    }
    if (
      target
      && command === "look"
      && action.parameters?.direction === "speaker"
      && target.settings?.speechDirectionEnabled !== true
    ) {
      issues.push(`Step ${index + 1}: enable and save speaker-direction metadata on the selected Reachy Mini first.`);
    }
    if (command === "speak" && !String(action.parameters?.text || "").trim()) {
      issues.push(`Step ${index + 1}: enter the speech text.`);
    }
    return issues;
  }), [actions, reachyDevices]);

  const addAction = () => {
    if (isDeviceTriggerType(triggerType) && !triggerDeviceSupportsControl) {
      const fallbackDevice = actionableDevices[0] || null
      setActions((prev) => [...prev, {
        type: "device_control",
        target: fallbackDevice?._id || null,
        parameters: buildDeviceControlParameters({
          targetDevice: fallbackDevice
        }).parameters
      }])
      return
    }

    setActions((prev) => [...prev, buildDefaultAction(triggerType, actionableDevices)]);
  };

  const removeAction = (index: number) => {
    setActions((prev) => prev.filter((_, actionIndex) => actionIndex !== index));
  };

  const updateAction = (
    index: number,
    patch: Partial<WorkflowAction>,
    options: { replaceParameters?: boolean } = {}
  ) => {
    setActions((prev) => prev.map((action, actionIndex) => {
      if (actionIndex !== index) {
        return action;
      }
      return {
        ...action,
        ...patch,
        parameters: options.replaceParameters
          ? { ...(patch.parameters || {}) }
          : {
              ...(action.parameters || {}),
              ...(patch.parameters || {})
            }
      };
    }));
  };

  const updateAlexaActionDevices = (index: number, action: WorkflowAction, device: AlexaDeviceSummary, checked: boolean | "indeterminate") => {
    const selectedIds = new Set(getAlexaDeviceIdsFromTarget(action.target));
    if (checked === true) {
      selectedIds.add(device.id);
    } else {
      selectedIds.delete(device.id);
      if (device.deviceId) {
        selectedIds.delete(device.deviceId);
      }
    }

    const selectedDevices = alexaDevices.filter((device) => (
      selectedIds.has(device.id) || (device.deviceId ? selectedIds.has(device.deviceId) : false)
    ));

    updateAction(index, {
      target: buildAlexaDevicesTarget(selectedDevices),
      parameters: {
        brokerAccountId: selectedDevices.length === 1 ? selectedDevices[0]?.brokerAccountId || "" : "",
        deviceName: selectedDevices.length === 1 ? selectedDevices[0]?.name || "" : ""
      }
    });
  };

  const moveAction = (from: number, direction: -1 | 1) => {
    const to = from + direction;
    setActions((prev) => {
      if (to < 0 || to >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const handleTriggerTypeChange = (value: WorkflowTriggerType) => {
    setTriggerType(value);
    setTriggerConditions(getDefaultTriggerConditions(value));
    if (value !== "device_state") {
      setActions((prev) => prev.map((action) => {
        if (action.type !== "device_control" || !isTriggeringDeviceTarget(action.target)) {
          return action;
        }

        return {
          ...action,
          target: actionableDevices[0]?._id || null
        };
      }));
    }
  };

  const handleScheduleModeChange = (value: "cron" | "solar") => {
    if (value === "solar") {
      setTriggerConditions({ event: "sunset", offset: 0 });
      return;
    }

    setTriggerConditions({ cron: "0 7 * * 1-5" });
  };

  const handleActionTypeChange = (index: number, nextType: WorkflowAction["type"]) => {
    const defaultReachy = reachyDevices[0] || null;
    const defaultReachyAction = getReachyActionOptions(defaultReachy)[0]?.value;
    const defaultControlTarget = triggerType === "device_state" && triggerDeviceSupportsControl
      ? getDefaultDeviceTarget(triggerType, actionableDevices)
      : actionableDevices[0]?._id || null
    const defaultTarget = nextType === "scene_activate"
      ? scenes[0]?._id || null
      : nextType === "device_control"
        ? defaultControlTarget
        : nextType === "reachy_action"
          ? (defaultReachy ? getReachyMiniDeviceId(defaultReachy) : null)
        : nextType === "alexa_speak"
          ? buildAlexaDeviceTarget(alexaDevices[0])
        : null;
    const defaultDevice = typeof defaultTarget === "string"
      ? actionableDevices.find((device) => device._id === defaultTarget) || null
      : null;
    const nextAction: WorkflowAction = {
      type: nextType,
      target: defaultTarget,
      parameters: nextType === "delay"
        ? { seconds: 3 }
        : nextType === "notification"
          ? { message: "" }
          : nextType === "alexa_speak"
            ? {
                message: "",
                brokerAccountId: alexaDevices[0]?.brokerAccountId || "",
                deviceName: alexaDevices[0]?.name || ""
              }
          : nextType === "reachy_action"
            ? getDefaultReachyParameters(defaultReachyAction)
          : nextType === "condition"
            ? {}
            : buildDeviceControlParameters({
                targetDevice: defaultDevice
              }).parameters
    };
    setActions((prev) => prev.map((item, actionIndex) => actionIndex === index ? nextAction : item));
  };

  const onSubmit = async () => {
    if (!name.trim() || actions.length === 0 || reachyActionValidationIssues.length > 0) {
      return;
    }

    const workflowPayload: Partial<Workflow> = {
      name: name.trim(),
      description: description.trim(),
      category,
      priority,
      cooldown,
      trigger: {
        type: triggerType,
        conditions: triggerConditions
      },
      actions,
      voiceAliases: voiceAliasesText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      graph: visualGraph
    };

    await onSave(workflowPayload);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(94vh,960px)] max-h-[94vh] w-[min(96vw,1280px)] max-w-[1280px] flex-col overflow-hidden p-0">
        <DialogHeader className="border-b border-border/60 bg-background/95 px-5 py-5 sm:px-7">
          <div className="pr-10">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{initialWorkflow ? "Editing workflow" : "New workflow"}</Badge>
              <Badge variant="outline">{TRIGGER_LABELS[triggerType]}</Badge>
              <Badge variant="outline">{actions.length} {actions.length === 1 ? "step" : "steps"}</Badge>
            </div>
            <DialogTitle>{initialWorkflow ? "Edit Workflow" : "Create Workflow"}</DialogTitle>
            <DialogDescription>
              Tune the trigger and steps first. The right rail now keeps the summary visible so you can edit without losing the overall flow.
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 xl:grid-cols-[minmax(0,1.7fr)_360px]">
          <div className="min-h-0 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
            <div className="mx-auto max-w-5xl space-y-5">
              <Card>
                <CardContent className="space-y-5 p-5 pt-5 sm:p-6 sm:pt-6">
                  <div className="space-y-1">
                    <div className="text-base font-semibold">Workflow details</div>
                    <p className="text-sm text-muted-foreground">
                      Name it clearly, choose the category, and set any voice aliases you want people to use.
                    </p>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_280px]">
                    <div className="space-y-2">
                      <Label>Workflow Name</Label>
                      <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Bathroom fan auto off" />
                    </div>
                    <div className="space-y-2">
                      <Label>Category</Label>
                      <Select value={category} onValueChange={(value) => setCategory(value as Workflow["category"])}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="security">Security</SelectItem>
                          <SelectItem value="comfort">Comfort</SelectItem>
                          <SelectItem value="energy">Energy</SelectItem>
                          <SelectItem value="convenience">Convenience</SelectItem>
                          <SelectItem value="custom">Custom</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Description</Label>
                    <Textarea
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Explain what this workflow should do."
                      className="min-h-[110px]"
                    />
                  </div>

                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px_220px]">
                    <div className="space-y-3">
                      <Label>Priority: {priority}</Label>
                      <Slider value={[priority]} min={1} max={10} step={1} onValueChange={(value) => setPriority(value[0])} />
                    </div>
                    <div className="space-y-2">
                      <Label>Cooldown (minutes)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={cooldown}
                        onChange={(event) => setCooldown(Math.max(0, Number(event.target.value) || 0))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Voice aliases</Label>
                      <Input
                        value={voiceAliasesText}
                        onChange={(event) => setVoiceAliasesText(event.target.value)}
                        placeholder="bath fan timer"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="space-y-5 p-5 pt-5 sm:p-6 sm:pt-6">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-base font-semibold">
                        <Clock3 className="h-4 w-4 text-muted-foreground" />
                        Trigger
                      </div>
                      <p className="text-sm text-muted-foreground">{triggerSummary}</p>
                    </div>
                    <Badge variant="outline">{TRIGGER_LABELS[triggerType]}</Badge>
                  </div>

                  <div className="space-y-2">
                    <Label>Trigger type</Label>
                    <Select value={triggerType} onValueChange={(value) => handleTriggerTypeChange(value as WorkflowTriggerType)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="manual">Manual</SelectItem>
                        <SelectItem value="time">Time of day</SelectItem>
                        <SelectItem value="schedule">Cron schedule</SelectItem>
                        <SelectItem value="device_state">Device state</SelectItem>
                        <SelectItem value="sensor">Sensor event</SelectItem>
                        <SelectItem value="security_alarm_status">Security alarm status</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {triggerType === "time" && (
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="space-y-2">
                        <Label>Hour</Label>
                        <Input
                          type="number"
                          min={0}
                          max={23}
                          value={Number(triggerConditions.hour ?? 7)}
                          onChange={(event) => setTriggerConditions((prev) => ({ ...prev, hour: Number(event.target.value) }))}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Minute</Label>
                        <Input
                          type="number"
                          min={0}
                          max={59}
                          value={Number(triggerConditions.minute ?? 0)}
                          onChange={(event) => setTriggerConditions((prev) => ({ ...prev, minute: Number(event.target.value) }))}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Days</Label>
                        <Input
                          value={Array.isArray(triggerConditions.days) ? (triggerConditions.days as string[]).join(", ") : ""}
                          onChange={(event) => {
                            const days = event.target.value.split(",").map((value) => value.trim()).filter(Boolean);
                            setTriggerConditions((prev) => ({ ...prev, days }));
                          }}
                          placeholder="monday, tuesday, friday"
                        />
                      </div>
                    </div>
                  )}

                  {triggerType === "schedule" && (
                    <div className="space-y-4">
                      <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
                        <div className="space-y-2">
                          <Label>Schedule mode</Label>
                          <Select
                            value={getScheduleMode(triggerConditions)}
                            onValueChange={(value) => handleScheduleModeChange(value as "cron" | "solar")}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="cron">Cron schedule</SelectItem>
                              <SelectItem value="solar">Sunrise / sunset</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {getScheduleMode(triggerConditions) === "cron" ? (
                          <div className="space-y-2">
                            <Label>Cron</Label>
                            <Input
                              value={String(triggerConditions.cron || "0 7 * * 1-5")}
                              onChange={(event) => setTriggerConditions({ cron: event.target.value })}
                              placeholder="0 7 * * 1-5"
                            />
                          </div>
                        ) : (
                          <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
                            <div className="space-y-2">
                              <Label>Solar event</Label>
                              <Select
                                value={normalizeSolarScheduleEvent(triggerConditions.event) || "sunset"}
                                onValueChange={(value) => setTriggerConditions((prev) => ({
                                  ...prev,
                                  event: value,
                                  offset: Number.isFinite(Number(prev.offset)) ? Math.round(Number(prev.offset)) : 0
                                }))}
                              >
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="sunrise">Sunrise</SelectItem>
                                  <SelectItem value="sunset">Sunset</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-2">
                              <Label>Offset (minutes)</Label>
                              <Input
                                type="number"
                                value={String(Number.isFinite(Number(triggerConditions.offset)) ? Math.round(Number(triggerConditions.offset)) : 0)}
                                onChange={(event) => setTriggerConditions((prev) => ({
                                  ...prev,
                                  event: normalizeSolarScheduleEvent(prev.event) || "sunset",
                                  offset: Math.round(Number(event.target.value) || 0)
                                }))}
                                placeholder="0"
                              />
                              <p className="text-xs text-muted-foreground">
                                Use a negative number for before the event and a positive number for after it.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                      {getScheduleMode(triggerConditions) === "solar" && (
                        <p className="text-xs text-muted-foreground">
                          Solar schedules use the HomeBrain weather location from Settings to resolve that day&apos;s sunrise and sunset times.
                        </p>
                      )}
                    </div>
                  )}

                  {isDeviceTriggerType(triggerType) && (
                    <div className="space-y-4">
                      {triggerType === "sensor" && (
                        <p className="text-xs text-muted-foreground">
                          Pick the sensor, the reading to watch, and the change that should fire this workflow.
                          Sensor triggers are evaluated the moment the sensor reports, so a door opening or motion
                          starting fires immediately. Use the optional hold time to require the state to persist.
                        </p>
                      )}
                      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                        <div className="space-y-2">
                          <Label>{triggerType === "sensor" ? "Sensor" : "Device"}</Label>
                          <DevicePicker
                            devices={effectiveTriggerDevices}
                            value={String(triggerConditions.deviceId || "")}
                            placeholder={triggerType === "sensor" ? "Select sensor" : "Select device"}
                            searchPlaceholder={triggerType === "sensor" ? "Search sensors..." : "Search devices..."}
                            emptyLabel={triggerType === "sensor" ? "No sensors found." : "No matching devices."}
                            selectedLabel={getDeviceLabel(devices, triggerDeviceId)}
                            onValueChange={(value) => {
                              const selectedDevice = devices.find((device) => device._id === value)
                              setTriggerConditions((prev) => buildDeviceStateTriggerConditions(selectedDevice, prev.forSeconds, triggerType === "sensor"))

                              if (isWorkflowEnergyMonitorDevice(selectedDevice)) {
                                setActions((prev) => prev.map((action) => {
                                  if (action.type !== "device_control" || !isTriggeringDeviceTarget(action.target)) {
                                    return action
                                  }

                                  const fallbackTarget = actionableDevices[0]?._id || null
                                  const fallbackDevice = typeof fallbackTarget === "string"
                                    ? actionableDevices.find((device) => device._id === fallbackTarget) || null
                                    : null

                                  return {
                                    ...action,
                                    target: fallbackTarget,
                                    parameters: buildDeviceControlParameters({
                                      targetDevice: fallbackDevice
                                    }).parameters
                                  }
                                }))
                              }
                            }}
                          />
                        </div>

                        <div className="space-y-2">
                          <Label>{triggerType === "sensor" ? "Sensor reading" : "Property"}</Label>
                          <Select
                            value={selectedTriggerProperty}
                            onValueChange={(value) => {
                              const option = triggerPropertyOptions.find((entry) => entry.key === value)
                                || {
                                  key: value,
                                  label: formatTriggerPropertyLabel(value),
                                  kind: "string" as TriggerPropertyKind
                                };
                              setTriggerConditions((prev) => ({
                                ...prev,
                                property: value,
                                operator: getDefaultTriggerOperator(option, prev.operator),
                                value: option.kind === "boolean"
                                  ? true
                                  : option.kind === "number"
                                    ? option.energyMetric
                                      ? Number(prev.value) || 25
                                      : Number(prev.value ?? 0) || 0
                                    : String(prev.value ?? ""),
                                state: option.kind === "boolean" && value === "status" ? "on" : undefined
                              }));
                            }}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select property" />
                            </SelectTrigger>
                            <SelectContent>
                              {!effectiveTriggerPropertyOptions.some((option) => option.key === selectedTriggerProperty) && selectedTriggerProperty && (
                                <SelectItem value={selectedTriggerProperty}>
                                  {selectedTriggerProperty}
                                </SelectItem>
                              )}
                              {effectiveTriggerPropertyOptions.map((option) => (
                                <SelectItem key={option.key} value={option.key}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="grid gap-4 lg:grid-cols-[180px_minmax(0,1fr)_220px]">
                        <div className="space-y-2">
                          <Label>Operator</Label>
                          <Select
                            value={selectedTriggerOperator}
                            onValueChange={(value) => setTriggerConditions((prev) => ({
                              ...prev,
                              operator: normalizeTriggerOperator(value, selectedTriggerPropertyOption.kind)
                            }))}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {selectedTriggerOperatorOptions.map((operator) => (
                                <SelectItem key={operator.value} value={operator.value}>
                                  {operator.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <Label>{triggerValueLabel}</Label>
                          {selectedTriggerPropertyOption.kind === "boolean" ? (
                            <Select
                              value={String(Boolean(triggerConditions.value ?? true))}
                              onValueChange={(value) => setTriggerConditions((prev) => ({
                                ...prev,
                                value: value === "true",
                                state: selectedTriggerProperty === "status"
                                  ? (value === "true" ? "on" : "off")
                                  : undefined
                              }))}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {triggerType === "sensor" ? (
                                  <>
                                    <SelectItem value="true">{getSensorBooleanEventLabels(selectedTriggerProperty).whenTrue}</SelectItem>
                                    <SelectItem value="false">{getSensorBooleanEventLabels(selectedTriggerProperty).whenFalse}</SelectItem>
                                  </>
                                ) : (
                                  <>
                                    <SelectItem value="true">{selectedTriggerProperty === "status" ? "On" : "True"}</SelectItem>
                                    <SelectItem value="false">{selectedTriggerProperty === "status" ? "Off" : "False"}</SelectItem>
                                  </>
                                )}
                              </SelectContent>
                            </Select>
                          ) : selectedTriggerPropertyOption.kind === "number" ? (
                            <Input
                              type="number"
                              value={String(Number(triggerConditions.value ?? 0))}
                              onChange={(event) => setTriggerConditions((prev) => ({
                                ...prev,
                                value: Number(event.target.value) || 0
                              }))}
                              placeholder="25"
                            />
                          ) : triggerType === "sensor" && getSensorStringEventValues(selectedTriggerProperty) ? (
                            <Select
                              value={String(triggerConditions.value ?? getSensorStringEventValues(selectedTriggerProperty)![0])}
                              onValueChange={(value) => setTriggerConditions((prev) => ({
                                ...prev,
                                value
                              }))}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {getSensorStringEventValues(selectedTriggerProperty)!.map((option) => (
                                  <SelectItem key={option} value={option}>
                                    {option}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              value={String(triggerConditions.value ?? "")}
                              onChange={(event) => setTriggerConditions((prev) => ({
                                ...prev,
                                value: event.target.value
                              }))}
                              placeholder="running"
                            />
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label>Hold Time (seconds)</Label>
                          <Input
                            type="number"
                            min={0}
                            value={String(Math.max(0, Number(triggerConditions.forSeconds) || 0))}
                            onChange={(event) => setTriggerConditions((prev) => ({
                              ...prev,
                              forSeconds: Math.max(0, Math.round(Number(event.target.value) || 0))
                            }))}
                            placeholder="0"
                          />
                        </div>
                      </div>

                      {energyThresholdTrigger && (
                        <p className="text-xs text-muted-foreground">
                          Use <span className="font-medium text-foreground">Greater than</span> for turn-on thresholds, or <span className="font-medium text-foreground">Less than</span> with hold time to detect when an appliance has really finished.
                        </p>
                      )}

                      {batteryThresholdTrigger && (
                        <p className="text-xs text-muted-foreground">
                          Use <span className="font-medium text-foreground">Less than</span> for low-battery notifications, with an optional hold time to avoid duplicate alerts around the threshold.
                        </p>
                      )}

                      {triggerPropertyOptions.some((option) =>
                        option.key.startsWith("sense.") || option.key.startsWith("smartThingsAttributeValues.")
                      ) && (
                        <p className="text-xs text-muted-foreground">
                          Imported telemetry properties from Sense and SmartThings show up here for threshold-based workflows.
                        </p>
                      )}
                    </div>
                  )}

                  {triggerType === "security_alarm_status" && (
                    <div className="space-y-2">
                      <Label>Alarm states</Label>
                      <Input
                        value={Array.isArray(triggerConditions.states) ? (triggerConditions.states as string[]).join(", ") : ""}
                        onChange={(event) => {
                          const states = event.target.value
                            .split(",")
                            .map((value) => value.trim())
                            .filter(Boolean);
                          setTriggerConditions((prev) => ({ ...prev, states }));
                        }}
                        placeholder="armedStay, armedAway"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="space-y-4 p-5 pt-5 sm:p-6 sm:pt-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="text-base font-semibold">Actions</div>
                      <p className="text-sm text-muted-foreground">
                        Reorder steps, adjust targets, and keep each action focused on one clear outcome.
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={addAction}>
                      <Plus className="h-4 w-4" />
                      Add action
                    </Button>
                  </div>

                  <Separator />

                  <div className="space-y-4">
                    {actions.map((action, index) => {
                      const targetGroupName = getDeviceGroupName(action.target);
                      const targetGroup = targetGroupName ? deviceGroupsByName.get(targetGroupName.toLowerCase()) : undefined;
                      const targetDeviceId = isTriggeringDeviceTarget(action.target)
                        ? triggerDeviceId || ""
                        : (typeof action.target === "string" ? action.target : "");
                      const targetDevice = devices.find((device) => device._id === targetDeviceId);
                      const actionConfig = buildDeviceControlParameters({
                        targetDevice,
                        targetGroupDevices: targetGroup?.devices,
                        desiredAction: typeof action.parameters?.action === "string" ? action.parameters.action : undefined,
                        currentParameters: action.parameters || {}
                      });
                      const actionChoices = actionConfig.actionChoices;
                      const harmonyCommandOptions = actionConfig.harmonyCommands;
                      const actionValue = String(
                        (typeof action.parameters?.action === "string" && actionChoices.includes(action.parameters.action)
                          ? action.parameters.action
                          : actionConfig.parameters.action)
                        || actionChoices[0]
                        || ""
                      );
                      const selectedHarmonyCommand = typeof action.parameters?.harmonyCommand === "string"
                        && harmonyCommandOptions.some((command) => command.name === action.parameters?.harmonyCommand)
                        ? action.parameters.harmonyCommand
                        : String(actionConfig.parameters.harmonyCommand || "");
                      const showNumericValue = action.type === "device_control"
                        && (
                          actionValue === "set_brightness"
                          || actionValue === "set_color_temperature"
                          || actionValue === "set_temperature"
                          || (actionValue === "turn_on" && actionConfig.supportsTurnOnValue)
                        );
                      const showHarmonyCommandFields = action.type === "device_control" && actionValue === "harmony_command";
                      const reachyActionValue = REACHY_ACTION_OPTIONS.some((option) => option.value === action.parameters?.action)
                        ? String(action.parameters?.action)
                        : "wake";
                      const selectedReachy = action.type === "reachy_action" && typeof action.target === "string"
                        ? reachyDevices.find((device) => getReachyMiniDeviceId(device) === action.target) || null
                        : null;
                      const availableReachyActions = getReachyActionOptions(selectedReachy);
                      const selectedReachyActionAvailable = availableReachyActions.some((option) => option.value === reachyActionValue);
                      const selectedReachyActionDefinition = REACHY_ACTION_OPTIONS.find((option) => option.value === reachyActionValue);
                      const selectedReachyCapabilities = new Set(getReachyMiniCapabilities(selectedReachy));
                      const availableReachyLookDirections = REACHY_LOOK_DIRECTIONS.filter((direction) => (
                        direction.value !== "speaker"
                        || (
                          selectedReachyCapabilities.has("speech_direction")
                          && selectedReachy?.settings?.speechDirectionEnabled === true
                        )
                      ));

                      return (
                        <Card key={`${action.type}-${index}`} className="overflow-hidden">
                          <CardContent className="space-y-4 p-5 pt-5 sm:p-6 sm:pt-6">
                            <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant="secondary">Step {index + 1}</Badge>
                                  <span className="text-base font-semibold">{ACTION_LABELS[action.type] || action.type}</span>
                                </div>
                                <p className="text-sm text-muted-foreground">{actionSummaries[index]}</p>
                              </div>

                              <div className="flex items-center gap-2 self-start">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => moveAction(index, -1)}
                                  disabled={index === 0}
                                  aria-label={`Move step ${index + 1} up`}
                                >
                                  <ChevronUp className="h-4 w-4" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => moveAction(index, 1)}
                                  disabled={index === actions.length - 1}
                                  aria-label={`Move step ${index + 1} down`}
                                >
                                  <ChevronDown className="h-4 w-4" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => removeAction(index)}
                                  aria-label={`Delete step ${index + 1}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>

                            {action.type === "device_control" && (
                              <>
                                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[260px_minmax(0,1.4fr)_minmax(0,1fr)]">
                                  <div className="space-y-2">
                                    <Label>Action type</Label>
                                    <Select value={action.type} onValueChange={(value) => handleActionTypeChange(index, value as WorkflowAction["type"])}>
                                      <SelectTrigger>
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {ACTION_TYPE_OPTIONS.map((option) => (
                                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  <div className="space-y-2">
                                    <Label>Device or group</Label>
                                    <DevicePicker
                                      devices={actionableDevices}
                                      value={getActionTargetSelectValue(action.target)}
                                      additionalGroups={[
                                        ...(triggerDeviceSupportsControl && (triggerType === "device_state" || isTriggeringDeviceTarget(action.target))
                                          ? [{
                                              key: "triggering-device",
                                              items: [{
                                                value: TRIGGERING_DEVICE_TARGET_VALUE,
                                                label: "Triggering device",
                                                description: "Uses whichever device matched the trigger.",
                                                keywords: ["triggering", "trigger", "matched", "device"],
                                                sources: triggerDevice ? [getDeviceSource(triggerDevice)] : []
                                              }]
                                            }]
                                          : []),
                                        ...(actionableDeviceGroupPickerItems.length > 0
                                          ? [{
                                              key: "device-groups",
                                              label: "Groups",
                                              items: actionableDeviceGroupPickerItems
                                            }]
                                          : [])
                                      ]}
                                      placeholder="Select device"
                                      searchPlaceholder="Search devices or groups..."
                                      emptyLabel="No matching devices or groups."
                                      selectedLabel={
                                        isTriggeringDeviceTarget(action.target)
                                          ? "Triggering device"
                                          : isDeviceGroupTarget(action.target)
                                            ? getDeviceGroupLabel(targetGroupName)
                                            : getDeviceLabel(actionableDevices, targetDeviceId)
                                      }
                                      onValueChange={(value) => {
                                        const usesTriggeringDevice = value === TRIGGERING_DEVICE_TARGET_VALUE;
                                        const selectedGroup = parseDeviceGroupSelectValue(value);
                                        const updatedDeviceId = usesTriggeringDevice
                                          ? (typeof triggerConditions.deviceId === "string" ? triggerConditions.deviceId : "")
                                          : selectedGroup
                                            ? ""
                                            : value;
                                        const updatedDevice = actionableDevices.find((device) => device._id === updatedDeviceId);
                                        const updatedGroup = selectedGroup ? actionableDeviceGroupsByName.get(selectedGroup.toLowerCase()) : undefined;
                                        const nextParameters = buildDeviceControlParameters({
                                          targetDevice: updatedDevice,
                                          targetGroupDevices: updatedGroup?.devices
                                        }).parameters;
                                        updateAction(index, {
                                          target: usesTriggeringDevice
                                            ? buildTriggeringDeviceTarget()
                                            : selectedGroup
                                              ? buildDeviceGroupTarget(selectedGroup)
                                              : value,
                                          parameters: nextParameters
                                        }, { replaceParameters: true });
                                      }}
                                    />
                                    {isTriggeringDeviceTarget(action.target) && (
                                      <p className="text-xs text-muted-foreground">
                                        Uses whichever device matched the trigger.
                                      </p>
                                    )}
                                    {isDeviceGroupTarget(action.target) && (
                                      <p className="text-xs text-muted-foreground">
                                        Applies this action to every device in the selected group{targetGroup?.description ? `: ${targetGroup.description}` : "."}
                                      </p>
                                    )}
                                  </div>

                                  <div className="space-y-2">
                                    <Label>Device action</Label>
                                    <Select
                                      disabled={actionChoices.length === 0}
                                      value={actionValue}
                                      onValueChange={(value) => updateAction(index, {
                                        parameters: buildDeviceControlParameters({
                                          targetDevice,
                                          targetGroupDevices: targetGroup?.devices,
                                          desiredAction: value,
                                          currentParameters: action.parameters || {}
                                        }).parameters
                                      }, { replaceParameters: true })}
                                    >
                                      <SelectTrigger>
                                        <SelectValue placeholder={actionChoices.length === 0 ? "No valid actions" : undefined} />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {actionChoices.map((choice) => (
                                          <SelectItem key={choice} value={choice}>
                                            {getDeviceActionChoiceLabel(choice)}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    {actionChoices.length === 0 && (
                                      <p className="text-xs text-muted-foreground">
                                        Energy monitor devices can trigger workflows, but they are not controllable action targets.
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {showNumericValue && (
                                  <div className="grid gap-4 md:max-w-[320px]">
                                    <div className="space-y-2">
                                      <Label>
                                        {actionValue === "set_temperature"
                                          ? "Temperature"
                                          : actionValue === "set_color_temperature"
                                            ? "White temperature (K)"
                                            : "Value"}
                                      </Label>
                                      <Input
                                        type="number"
                                        value={String(
                                          actionValue === "set_temperature"
                                            ? action.parameters?.temperature ?? 72
                                            : actionValue === "set_color_temperature"
                                              ? action.parameters?.colorTemperature ?? action.parameters?.value ?? 4000
                                            : action.parameters?.brightness ?? action.parameters?.value ?? 100
                                        )}
                                        onChange={(event) => {
                                          const numeric = Number(event.target.value);
                                          if (actionValue === "set_temperature") {
                                            updateAction(index, { parameters: { ...action.parameters, temperature: numeric } });
                                          } else if (actionValue === "set_color_temperature") {
                                            updateAction(index, { parameters: { ...action.parameters, colorTemperature: numeric, value: numeric } });
                                          } else {
                                            updateAction(index, { parameters: { ...action.parameters, brightness: numeric, value: numeric } });
                                          }
                                        }}
                                      />
                                    </div>
                                  </div>
                                )}

                                {showHarmonyCommandFields && (
                                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_180px]">
                                    <div className="space-y-2">
                                      <Label>Harmony command</Label>
                                      <Select
                                        value={selectedHarmonyCommand}
                                        onValueChange={(value) => {
                                          const selectedCommand = harmonyCommandOptions.find((command) => command.name === value) || null;
                                          updateAction(index, {
                                            parameters: buildDeviceControlParameters({
                                              targetDevice,
                                              targetGroupDevices: targetGroup?.devices,
                                              desiredAction: "harmony_command",
                                              currentParameters: {
                                                ...(action.parameters || {}),
                                                harmonyCommand: value,
                                                harmonyCommandLabel: selectedCommand?.label || value,
                                                harmonyHoldMs: Number(action.parameters?.harmonyHoldMs) || 0
                                              }
                                            }).parameters
                                          }, { replaceParameters: true });
                                        }}
                                      >
                                        <SelectTrigger>
                                          <SelectValue placeholder="Select Harmony command" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {groupHarmonyCommands(harmonyCommandOptions).map((group) => (
                                            <div key={group.category}>
                                              <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">{group.label}</div>
                                              {group.commands.map((command) => (
                                                <SelectItem key={command.name} value={command.name}>
                                                  {command.label}
                                                </SelectItem>
                                              ))}
                                            </div>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                      {harmonyCommandOptions.length > 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                          {harmonyCommandOptions.length} Harmony command{harmonyCommandOptions.length === 1 ? "" : "s"} detected for this target.
                                        </p>
                                      ) : null}
                                    </div>

                                    <div className="space-y-2">
                                      <Label>Hold (ms)</Label>
                                      <Input
                                        type="number"
                                        min={0}
                                        max={5000}
                                        value={String(Math.max(0, Number(action.parameters?.harmonyHoldMs) || 0))}
                                        onChange={(event) => updateAction(index, {
                                          parameters: buildDeviceControlParameters({
                                            targetDevice,
                                            targetGroupDevices: targetGroup?.devices,
                                            desiredAction: "harmony_command",
                                            currentParameters: {
                                              ...(action.parameters || {}),
                                              harmonyCommand: selectedHarmonyCommand,
                                              harmonyCommandLabel: harmonyCommandOptions.find((command) => command.name === selectedHarmonyCommand)?.label || selectedHarmonyCommand,
                                              harmonyHoldMs: Math.max(0, Math.min(5000, Math.round(Number(event.target.value) || 0)))
                                            }
                                          }).parameters
                                        }, { replaceParameters: true })}
                                      />
                                    </div>
                                  </div>
                                )}
                              </>
                            )}

                            {action.type === "reachy_action" && (
                              <div className="space-y-4">
                                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                  <div className="space-y-2">
                                    <Label>Action type</Label>
                                    <Select value={action.type} onValueChange={(value) => handleActionTypeChange(index, value as WorkflowAction["type"])}>
                                      <SelectTrigger>
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {ACTION_TYPE_OPTIONS.map((option) => (
                                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  <div className="space-y-2">
                                    <Label>Reachy Mini</Label>
                                    <Select
                                      value={typeof action.target === "string" && action.target ? action.target : undefined}
                                      onValueChange={(value) => {
                                        const nextReachy = reachyDevices.find((device) => getReachyMiniDeviceId(device) === value) || null;
                                        const nextOptions = getReachyActionOptions(nextReachy);
                                        if (nextOptions.some((option) => option.value === reachyActionValue)) {
                                          updateAction(index, { target: value });
                                          return;
                                        }
                                        const nextAction = nextOptions[0]?.value;
                                        updateAction(
                                          index,
                                          {
                                            target: value,
                                            parameters: nextAction ? getDefaultReachyParameters(nextAction) : action.parameters
                                          },
                                          { replaceParameters: true }
                                        );
                                      }}
                                      disabled={reachyDevicesLoading || reachyDevices.length === 0}
                                    >
                                      <SelectTrigger>
                                        <SelectValue placeholder={reachyDevicesLoading ? "Loading Reachy devices..." : "Select Reachy"} />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {reachyDevices.map((reachy) => {
                                          const reachyId = getReachyMiniDeviceId(reachy);
                                          return (
                                            <SelectItem key={reachyId} value={reachyId}>
                                              {reachy.name}{reachy.room ? ` · ${reachy.room}` : ""}{reachy.online ? " · Online" : " · Offline"}
                                            </SelectItem>
                                          );
                                        })}
                                      </SelectContent>
                                    </Select>
                                    {reachyDevicesError ? (
                                      <div className="space-y-2 rounded-lg border border-red-500/25 bg-red-500/10 p-2.5">
                                        <p className="text-xs text-red-700 dark:text-red-300">
                                          Reachy devices could not be loaded: {reachyDevicesError}
                                        </p>
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          disabled={reachyDevicesLoading}
                                          onClick={() => setReachyDevicesRefreshKey((current) => current + 1)}
                                        >
                                          Retry
                                        </Button>
                                      </div>
                                    ) : !reachyDevicesLoading && reachyDevices.length === 0 ? (
                                      <p className="text-xs text-amber-700 dark:text-amber-300">
                                        Enroll a Reachy Mini before adding this action.
                                      </p>
                                    ) : !action.target ? (
                                      <p className="text-xs text-red-600 dark:text-red-300">Select a Reachy Mini for this step.</p>
                                    ) : null}
                                  </div>

                                  <div className="space-y-2">
                                    <Label>Robot action</Label>
                                    <Select
                                      value={reachyActionValue}
                                      disabled={!selectedReachy || availableReachyActions.length === 0}
                                      onValueChange={(value) => updateAction(
                                        index,
                                        { parameters: getDefaultReachyParameters(value) },
                                        { replaceParameters: true }
                                      )}
                                    >
                                      <SelectTrigger>
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {!selectedReachyActionAvailable && selectedReachyActionDefinition ? (
                                          <SelectItem value={selectedReachyActionDefinition.value} disabled>
                                            {selectedReachyActionDefinition.label} · unavailable
                                          </SelectItem>
                                        ) : null}
                                        {availableReachyActions.map((option) => (
                                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </div>

                                {reachyActionValue === "look" && (
                                  <div className="grid gap-2 sm:max-w-sm">
                                    <Label>Direction</Label>
                                    <Select
                                      value={String(action.parameters?.direction || "center")}
                                      onValueChange={(direction) => updateAction(index, { parameters: { direction } })}
                                    >
                                      <SelectTrigger><SelectValue /></SelectTrigger>
                                      <SelectContent>
                                        {availableReachyLookDirections.map((direction) => (
                                          <SelectItem key={direction.value} value={direction.value}>{direction.label}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}

                                {reachyActionValue === "set_antennas" && (
                                  <div className="grid gap-2 sm:max-w-sm">
                                    <Label>Antenna position</Label>
                                    <Select
                                      value={String(action.parameters?.position || "neutral")}
                                      onValueChange={(position) => updateAction(index, { parameters: { position } })}
                                    >
                                      <SelectTrigger><SelectValue /></SelectTrigger>
                                      <SelectContent>
                                        {REACHY_ANTENNA_POSITIONS.map((position) => (
                                          <SelectItem key={position} value={position} className="capitalize">{position}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}

                                {reachyActionValue === "home_report" && (
                                  <div className="grid gap-2">
                                    <Label>Household report</Label>
                                    <Select value={String(action.parameters?.report || "morning")}
                                      onValueChange={report => updateAction(index, { parameters: { report } })}>
                                      <SelectTrigger><SelectValue /></SelectTrigger>
                                      <SelectContent>{["morning", "evening", "energy", "diagnostics"].map(report =>
                                        <SelectItem key={report} value={report}>{report}</SelectItem>)}</SelectContent>
                                    </Select>
                                  </div>
                                )}
                                {reachyActionValue === "set_body_yaw" && (
                                  <div className="grid gap-2 sm:max-w-sm">
                                    <div className="flex flex-wrap gap-2">
                                      {selectedReachy?.settings?.personality?.locations?.map(place =>
                                        <Button key={place.name} size="sm" type="button" variant="outline"
                                          onClick={() => updateAction(index, { parameters: { angleDeg: place.angle } })}>
                                          {place.name} · {place.angle}°
                                        </Button>)}
                                    </div>
                                    <Label htmlFor={`reachy-body-yaw-${index}`}>Body angle (-45° to 45°)</Label>
                                    <Input
                                      id={`reachy-body-yaw-${index}`}
                                      type="number"
                                      min={-45}
                                      max={45}
                                      step={1}
                                      value={Number(action.parameters?.angleDeg ?? 0)}
                                      onChange={(event) => {
                                        const value = Number(event.target.value);
                                        updateAction(index, { parameters: { angleDeg: Number.isFinite(value) ? Math.max(-45, Math.min(45, value)) : 0 } });
                                      }}
                                    />
                                  </div>
                                )}

                                {reachyActionValue === "set_motor_mode" && (
                                  <div className="grid gap-2 sm:max-w-md">
                                    <Label>Motor mode</Label>
                                    <Select
                                      value={String(action.parameters?.mode || "gravity_compensation")}
                                      onValueChange={(mode) => updateAction(index, { parameters: { mode } })}
                                    >
                                      <SelectTrigger><SelectValue /></SelectTrigger>
                                      <SelectContent>
                                        {REACHY_MOTOR_MODES.map((mode) => (
                                          <SelectItem key={mode.value} value={mode.value}>{mode.label}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}

                                {reachyActionValue === "play_emotion" && (
                                  <div className="grid gap-2 sm:max-w-sm">
                                    <Label>Expression</Label>
                                    <Select
                                      value={String(action.parameters?.emotion || "happy")}
                                      onValueChange={(emotion) => updateAction(index, { parameters: { emotion } })}
                                    >
                                      <SelectTrigger><SelectValue /></SelectTrigger>
                                      <SelectContent>
                                        {REACHY_EMOTIONS.map((emotion) => (
                                          <SelectItem key={emotion} value={emotion} className="capitalize">{emotion}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}

                                {reachyActionValue === "play_move" && (
                                  <div className="grid gap-2 sm:max-w-sm">
                                    <Label>Movement</Label>
                                    <Select
                                      value={String(action.parameters?.move || "greet")}
                                      onValueChange={(move) => updateAction(index, { parameters: { move } })}
                                    >
                                      <SelectTrigger><SelectValue /></SelectTrigger>
                                      <SelectContent>
                                        {REACHY_MOVE_PRESETS.map((move) => (
                                          <SelectItem key={move} value={move} className="capitalize">{move.replace(/_/g, " ")}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}

                                {(reachyActionValue === "set_volume" || reachyActionValue === "set_microphone_volume") && (
                                  <div className="grid gap-2 sm:max-w-sm">
                                    <Label htmlFor={`reachy-volume-${index}`}>
                                      {reachyActionValue === "set_volume" ? "Speaker" : "Microphone"} volume (0-100%)
                                    </Label>
                                    <Input
                                      id={`reachy-volume-${index}`}
                                      type="number"
                                      min={0}
                                      max={100}
                                      step={1}
                                      value={Number(action.parameters?.volume ?? 50)}
                                      onChange={(event) => {
                                        const value = Number(event.target.value);
                                        updateAction(index, { parameters: { volume: Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0 } });
                                      }}
                                    />
                                  </div>
                                )}

                                {reachyActionValue === "speak" && (
                                  <div className="space-y-2">
                                    <Label>Speech</Label>
                                    <Textarea
                                      value={String(action.parameters?.text || "")}
                                      onChange={(event) => updateAction(index, { parameters: { text: event.target.value } })}
                                      className="min-h-[100px]"
                                      maxLength={1000}
                                      placeholder="What should Reachy say?"
                                    />
                                    {!String(action.parameters?.text || "").trim() ? (
                                      <p className="text-xs text-red-600 dark:text-red-300">Speech text is required.</p>
                                    ) : null}
                                  </div>
                                )}

                                {reachyActionValue === "release_app" && (
                                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                                    Releasing Reachy stops HomeBrain voice, sensing, and motion until the HomeBrain Reachy app is started again.
                                  </div>
                                )}

                                <p className="text-xs text-muted-foreground">
                                  HomeBrain queues a semantic command; Reachy's onboard app plans and safety-clamps the physical motion.
                                </p>
                              </div>
                            )}

                            {action.type === "scene_activate" && (
                              <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
                                <div className="space-y-2">
                                  <Label>Action type</Label>
                                  <Select value={action.type} onValueChange={(value) => handleActionTypeChange(index, value as WorkflowAction["type"])}>
                                    <SelectTrigger>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {ACTION_TYPE_OPTIONS.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>

                                <div className="space-y-2">
                                  <Label>Scene</Label>
                                  <Select
                                    value={typeof action.target === "string" ? action.target : ""}
                                    onValueChange={(value) => updateAction(index, { target: value })}
                                  >
                                    <SelectTrigger>
                                      <SelectValue placeholder="Select scene" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {scenes.map((scene) => (
                                        <SelectItem key={scene._id} value={scene._id}>
                                          {scene.name}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            )}

                            {action.type === "delay" && (
                              <div className="grid gap-4 md:grid-cols-[260px_220px]">
                                <div className="space-y-2">
                                  <Label>Action type</Label>
                                  <Select value={action.type} onValueChange={(value) => handleActionTypeChange(index, value as WorkflowAction["type"])}>
                                    <SelectTrigger>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {ACTION_TYPE_OPTIONS.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>

                                <div className="space-y-2">
                                  <Label>Delay (seconds)</Label>
                                  <Input
                                    type="number"
                                    min={0}
                                    max={MAX_DELAY_SECONDS}
                                    value={String(action.parameters?.seconds ?? 3)}
                                    onChange={(event) => updateAction(index, { parameters: { ...action.parameters, seconds: Number(event.target.value) } })}
                                  />
                                  <p className="text-xs text-muted-foreground">
                                    Current delay: {formatDuration(action.parameters?.seconds ?? 0)}
                                  </p>
                                </div>
                              </div>
                            )}

                            {action.type === "notification" && (
                              <div className="grid gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
                                <div className="space-y-2">
                                  <Label>Action type</Label>
                                  <Select value={action.type} onValueChange={(value) => handleActionTypeChange(index, value as WorkflowAction["type"])}>
                                    <SelectTrigger>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {ACTION_TYPE_OPTIONS.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>

                                <div className="space-y-2">
                                  <Label>Notification message</Label>
                                  <Textarea
                                    value={String(action.parameters?.message || "")}
                                    onChange={(event) => updateAction(index, { parameters: { ...action.parameters, message: event.target.value } })}
                                    className="min-h-[110px]"
                                  />
                                </div>
                              </div>
                            )}

                            {action.type === "alexa_speak" && (
                              <div className="grid gap-4 xl:grid-cols-[260px_minmax(0,0.9fr)_minmax(0,1.1fr)]">
                                <div className="space-y-2">
                                  <Label>Action type</Label>
                                  <Select value={action.type} onValueChange={(value) => handleActionTypeChange(index, value as WorkflowAction["type"])}>
                                    <SelectTrigger>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {ACTION_TYPE_OPTIONS.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>

                                <div className="space-y-2">
                                  <Label>Alexa devices</Label>
                                  {alexaDevices.length > 0 && (
                                    <div className="max-h-48 space-y-2 overflow-auto rounded-lg border border-border/70 bg-background/70 p-3">
                                      {alexaDevices.map((device) => {
                                        const selectedIds = getAlexaDeviceIdsFromTarget(action.target);
                                        const checked = selectedIds.some((id) => id === device.id || id === device.deviceId);
                                        const checkboxId = `workflow-alexa-${index}-${device.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
                                        return (
                                          <div key={device.id} className="flex items-start gap-3 rounded-md px-1 py-1.5">
                                            <Checkbox
                                              id={checkboxId}
                                              checked={checked}
                                              onCheckedChange={(nextChecked) => updateAlexaActionDevices(index, action, device, nextChecked)}
                                            />
                                            <label htmlFor={checkboxId} className="grid min-w-0 flex-1 cursor-pointer gap-0.5 text-sm leading-none">
                                              <span className="truncate font-medium">{formatAlexaDeviceLabel(device)}</span>
                                              <span className="truncate text-xs text-muted-foreground">{device.type || "Alexa device"}</span>
                                            </label>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                  {alexaDevices.length === 0 && (
                                    <p className="text-xs text-muted-foreground">
                                      Enable the HomeBrain Alexa command bridge to choose announcement targets.
                                    </p>
                                  )}
                                  {alexaDevices.length > 0 && getAlexaDeviceIdsFromTarget(action.target).length === 0 && (
                                    <p className="text-xs text-muted-foreground">Choose at least one Alexa device for this announcement.</p>
                                  )}
                                </div>

                                <div className="space-y-2">
                                  <Label>Message</Label>
                                  <Textarea
                                    value={String(action.parameters?.message || "")}
                                    onChange={(event) => updateAction(index, { parameters: { ...action.parameters, message: event.target.value } })}
                                    className="min-h-[110px]"
                                    placeholder="Front Door has opened"
                                  />
                                </div>
                              </div>
                            )}

                            {action.type === "condition" && (
                              <div className="space-y-4">
                                <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
                                  <div className="space-y-2">
                                    <Label>Action type</Label>
                                    <Select value={action.type} onValueChange={(value) => handleActionTypeChange(index, value as WorkflowAction["type"])}>
                                      <SelectTrigger>
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {ACTION_TYPE_OPTIONS.map((option) => (
                                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 p-4 text-sm text-muted-foreground">
                                    Condition steps are supported at runtime, but the visual editor does not yet expose every condition parameter. If you need a deeply custom gate, exporting and re-importing the workflow JSON is still the best path for now.
                                  </div>
                                </div>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          <aside className="hidden min-h-0 border-l border-border/60 bg-muted/10 xl:block">
            <div className="h-full overflow-y-auto px-5 py-6">
              <div className="space-y-4">
                <Card>
                  <CardContent className="space-y-4 p-5 pt-5">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <WorkflowIcon className="h-4 w-4 text-muted-foreground" />
                      Workflow summary
                    </div>

                    <div className="rounded-2xl border border-border/70 bg-background/40 p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Trigger</div>
                      <div className="mt-2 text-sm font-medium">{triggerSummary}</div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl border border-border/70 bg-background/40 p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Category</div>
                        <div className="mt-2 text-sm font-medium">{category}</div>
                      </div>
                      <div className="rounded-2xl border border-border/70 bg-background/40 p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Priority</div>
                        <div className="mt-2 text-sm font-medium">{priority}/10</div>
                      </div>
                      <div className="rounded-2xl border border-border/70 bg-background/40 p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Cooldown</div>
                        <div className="mt-2 text-sm font-medium">{cooldown} min</div>
                      </div>
                      <div className="rounded-2xl border border-border/70 bg-background/40 p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Voice aliases</div>
                        <div className="mt-2 text-sm font-medium">{voiceAliasesText.trim() ? voiceAliasesText.split(",").filter(Boolean).length : 0}</div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="space-y-4 p-5 pt-5">
                    <div className="text-sm font-semibold">Step outline</div>
                    <div className="space-y-3">
                      {actionSummaries.map((summary, index) => (
                        <div key={`${actions[index]?.type}-${index}`} className="rounded-2xl border border-border/70 bg-background/40 p-4">
                          <div className="mb-2 flex items-center gap-2">
                            <Badge variant="outline">Step {index + 1}</Badge>
                            <span className="text-sm font-medium">{ACTION_LABELS[actions[index]?.type] || actions[index]?.type}</span>
                          </div>
                          <p className="text-sm text-muted-foreground">{summary}</p>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="pt-5">
                    <div className="mb-3 flex items-center gap-2 text-sm font-medium">
                      <WorkflowIcon className="h-4 w-4" />
                      Visual flow
                    </div>
                    <div className="space-y-2">
                      {visualGraph.nodes.map((node, index) => (
                        <div key={node.id} className="space-y-2">
                          <div className="rounded-2xl border border-border/70 bg-background/40 p-3 text-xs">
                            <div className="font-semibold">{node.label}</div>
                            <div className="text-muted-foreground">{node.type.replace(/_/g, " ")}</div>
                          </div>
                          {index < visualGraph.nodes.length - 1 && (
                            <div className="flex justify-center text-muted-foreground">
                              <ArrowDown className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </aside>
        </div>

        <DialogFooter className="items-center gap-3 border-t border-border/60 bg-background/95 px-5 py-4 sm:justify-between sm:space-x-0 sm:px-7">
          {reachyActionValidationIssues.length > 0 ? (
            <p className="text-xs font-medium text-red-600 dark:text-red-300" role="alert">
              {reachyActionValidationIssues[0]}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Changes here update the workflow and its linked automation runtime behavior.
            </p>
          )}
          <div className="flex w-full flex-col-reverse gap-3 sm:w-auto sm:flex-row">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={() => void onSubmit()} disabled={isSaving || !name.trim() || actions.length === 0 || reachyActionValidationIssues.length > 0} className="sm:min-w-[220px]">
              <Save className="h-4 w-4" />
              {isSaving ? "Saving..." : "Save Workflow"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
