import { defaultPersonality } from "@/api/reachyMini"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"

const features = [
  ["idle", "Idle gestures", "Stretch, tilt and wiggle between conversations."],
  ["expressive", "Expressive speech", "Match head and antenna movement to the reply."],
  ["continuity", "Emotional continuity", "Carry a fading mood between replies for each voice and recognized speaker."],
  ["eggs", "Easter eggs", "Try “Act natural” or “Who’s the best robot?”"],
  ["reminders", "Conversation reminders", "One encrypted reminder per recognized voice. Say “Remind me to order batteries” or “Cancel my reminder.”"],
  ["workflowDrafts", "Voice workflow drafts", "Linked administrators can say “Draft a workflow that…” and review the request in Household profiles."],
  ["homeReports", "Household reports", "Ask for a morning briefing, evening briefing, energy report or device diagnostics. Schedule them in Workflow Studio."],
  ["mirror", "Mirror yes and no", "With camera, presence and idle motion on, nod or shake your head. No wake phrase needed. Gestures never confirm actions."],
  ["greetings", "Greet familiar faces", "On arrival, send a face embedding to HomeBrain. Choose a default in Household profiles. A spoken wake phrase always wins."]
] as const

const traits = ["curiosity", "playfulness", "talkativeness", "proactivity", "humor", "sarcasm", "energy", "expressiveness"] as const
const timing = [
  ["idleSeconds", "Idle interval (seconds)", 30, 1800, 30],
  ["moodMinutes", "Mood duration (minutes)", 1, 60, 1],
  ["cooldownMinutes", "Greeting cooldown per person (minutes)", 10, 720, 10],
  ["quietStart", "Quiet from", 0, 23, 1],
  ["quietEnd", "Quiet until", 0, 23, 1]
] as const

type Personality = typeof defaultPersonality
export function ReachyPersonalityCard({ value, onChange, motion, ready, saving, save, testAngle }: {
  value: Personality
  onChange: (next: Personality) => void
  motion: boolean
  ready: boolean
  saving: boolean
  save: () => void
  testAngle?: (angle: number) => void
}) {
  return <Card>
    <CardHeader>
      <div className="flex items-center justify-between">
        <CardTitle>Personality & behavior</CardTitle>
        <Switch aria-label="Enable personality" checked={value.enabled}
          onCheckedChange={enabled => onChange({ ...value, enabled })} />
      </div>
      <CardDescription>These traits complement each wake phrase’s instructions. Quiet hours pause idle gestures and automatic greetings. With companion 0.1.35 or later, say “Hey Anna, wake up” or “Hey Henry, wake up” from sleep and use the wake phrase for each request during quiet hours. Set equal hours to disable.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          {features.map(([key, title, description]) => <div key={key} className="flex items-start justify-between gap-3">
            <div><div className="text-sm font-medium">{title}</div>
              <p className="text-xs text-muted-foreground">{description}</p></div>
            <Switch aria-label={title} checked={value[key]} onCheckedChange={checked => onChange({ ...value, [key]: checked })} />
          </div>)}
          {!motion && <p className="text-sm text-muted-foreground">Enable idle motion above for physical gestures.</p>}
          {value.greetings && !ready && <p className="text-sm text-amber-600">Greetings need household recognition, camera, presence detection, microphone and wake words.</p>}
        </div>
        <div className="grid gap-2">
          {traits.map(key => <label className="block text-sm capitalize" key={key}>
            <span className="float-right tabular-nums">{value[key]}%</span>{key}
            <input className="block w-full accent-violet-600" type="range" value={value[key]}
              onChange={e => onChange({ ...value, [key]: e.target.valueAsNumber })} />
          </label>)}
        </div>
        <div className="space-y-4">
          <label className="block text-sm">Quiet hours time zone
            <input className="mt-1 block w-full rounded-md border bg-background p-2" placeholder="Robot local time"
              value={value.timezone} onChange={event => onChange({ ...value, timezone: event.target.value })} />
          </label>
          {timing.map(([key, title, min, max, step]) => <label className="block text-sm" key={key}>
            <span className="float-right tabular-nums">{value[key]}{key.startsWith("quiet") && ":00"}</span>{title}
            <input className="block w-full accent-violet-600" type="range" min={min} max={max} step={step}
              value={value[key]} onChange={e => onChange({ ...value, [key]: e.target.valueAsNumber })} />
          </label>)}
        </div>
      </div>
      <div className="space-y-3 border-t pt-4">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">Room landmarks</h3>
          <Button size="sm" variant="outline" disabled={value.locations.length >= 16}
            onClick={() => onChange({ ...value, locations: [...value.locations, { name: "", angle: 0 }] })}>Add landmark</Button>
        </div>
        <p className="text-sm text-muted-foreground">Name a direction from Reachy’s resting position. Try “Look at the kitchen” or use a landmark angle in Workflow Studio under Rotate body. Test moves the robot immediately.</p>
        {value.locations.map((place, i) => <div key={i} className="flex flex-wrap items-center gap-3">
          <input aria-label={`Landmark ${i + 1}`} className="rounded-md border bg-background p-2 text-sm" maxLength={40}
            value={place.name} placeholder="Kitchen" onChange={e => onChange({ ...value,
              locations: value.locations.map((item, j) => i === j ? { ...item, name: e.target.value } : item) })} />
          <input type="range" className="min-w-28 flex-1 accent-violet-600" aria-label={`Angle ${i + 1}`}
            min={-45} max={45} value={place.angle} onChange={e => onChange({ ...value,
              locations: value.locations.map((item, j) => i === j ? { ...item, angle: e.target.valueAsNumber } : item) })} />
          <span className="w-10 text-sm tabular-nums">{place.angle}°</span>
          <Button size="sm" disabled={!testAngle} onClick={() => testAngle?.(place.angle)}>Test</Button>
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...value,
            locations: value.locations.filter((_, j) => j !== i) })}>Remove</Button>
        </div>)}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => onChange(defaultPersonality)}>Reset personality</Button>
        <Button disabled={saving} onClick={save}>Save Reachy settings</Button>
      </div>
    </CardContent>
  </Card>
}
