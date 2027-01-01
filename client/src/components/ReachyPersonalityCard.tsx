import { defaultPersonality } from "@/api/reachyMini"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"

const features = [
  ["idle", "Idle gestures", "Stretch, tilt and wiggle between conversations."],
  ["expressive", "Expressive speech", "Match head and antenna movement to the reply."],
  ["continuity", "Emotional continuity", "Carry a fading mood between replies for each voice and recognized speaker."],
  ["eggs", "Easter eggs", "Try “Act natural” or “Who’s the best robot?”"],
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
export function ReachyPersonalityCard({ value, onChange, motion, ready, saving, save }: {
  value: Personality
  onChange: (next: Personality) => void
  motion: boolean
  ready: boolean
  saving: boolean
  save: () => void
}) {
  return <Card>
    <CardHeader>
      <div className="flex items-center justify-between">
        <CardTitle>Personality & behavior</CardTitle>
        <Switch aria-label="Enable personality" checked={value.enabled}
          onCheckedChange={enabled => onChange({ ...value, enabled })} />
      </div>
      <CardDescription>These traits complement each wake phrase’s instructions. Quiet hours apply to idle gestures and automatic greetings in the selected time zone. Set equal hours to disable.</CardDescription>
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
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => onChange(defaultPersonality)}>Reset personality</Button>
        <Button disabled={saving} onClick={save}>Save Reachy settings</Button>
      </div>
    </CardContent>
  </Card>
}
