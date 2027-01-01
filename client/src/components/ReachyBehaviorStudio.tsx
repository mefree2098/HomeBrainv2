import { useState } from "react"
import { Link } from "react-router"
import { createWorkflow, type WorkflowAction } from "@/api/workflows"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"

const choices = {
  play_move: ["nod", "shake_head", "greet", "celebrate", "dance"],
  look: ["left", "right", "up", "down", "center"],
  play_emotion: ["happy", "curious", "sad", "alert", "neutral"],
  set_antennas: ["up", "down", "happy", "curious", "neutral"],
  speak: [],
  delay: []
}
const fields = { play_move: "move", look: "direction", play_emotion: "emotion", set_antennas: "position", speak: "text", delay: "seconds" }
type Step = { action: keyof typeof choices; value: string }
const label = (value: string) => value.replace(/_/g, " ")

export function performanceActions(target: string, steps: Step[]): WorkflowAction[] {
  return steps.map(({ action, value }) => action === "delay"
    ? { type: "delay", parameters: { seconds: Number(value) } }
    : { type: "reachy_action", target, parameters: { action, [fields[action]]: value.trim() } })
}

export function ReachyBehaviorStudio({ deviceId }: { deviceId: string }) {
  const [name, setName] = useState("")
  const [steps, setSteps] = useState<Step[]>([{ action: "play_move", value: "greet" }])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const valid = name.trim() && steps.every(({ action, value }) => action === "delay"
    ? Number.isInteger(+value) && +value > 0 && +value <= 60 : value.trim())
    && steps.some(step => step.action !== "delay")

  function change(index: number, step: Step) {
    setSteps(steps.map((item, i) => i === index ? step : item))
  }

  async function save() {
    if (!valid || busy) return
    setBusy(true)
    try {
      await createWorkflow({
        name: name.trim(), source: "manual", enabled: true, category: "custom",
        trigger: { type: "manual", conditions: {} }, actions: performanceActions(deviceId, steps)
      })
      setMessage(`Saved “${name.trim()}”. Run it or add triggers in Workflow Studio.`)
      setName("")
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Behavior Studio</CardTitle>
      <CardDescription>Build a reusable sequence. Motion steps wait for completion. Add a pause after speech to let it finish. Saving creates a manual workflow without moving the robot.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <Input aria-label="Behavior name" placeholder="Welcome home" maxLength={80} value={name} onChange={e => setName(e.target.value)} />
      {steps.map(({ action, value }, i) => <div className="flex flex-wrap items-center gap-2" key={i}>
        <span className="text-sm tabular-nums">{i + 1}</span>
        <select className="rounded-md border bg-background p-2 text-sm capitalize" aria-label={`Step ${i + 1}`}
          value={action} onChange={e => {
            const next = e.target.value as Step["action"]
            change(i, { action: next, value: choices[next][0] ?? (next === "delay" ? "2" : "") })
          }}>
          {Object.keys(choices).map(key => <option key={key} value={key}>{label(key)}</option>)}
        </select>
        {action === "speak" || action === "delay"
          ? <Input className="min-w-32 flex-1" type={action === "delay" ? "number" : "text"} value={value}
            min={1} max={60} maxLength={500} placeholder="What should Reachy say?" aria-label={fields[action]}
            onChange={e => change(i, { action, value: e.target.value })} />
          : <select className="flex-1 rounded-md border bg-background p-2 text-sm capitalize" value={value}
            aria-label={fields[action]} onChange={e => change(i, { action, value: e.target.value })}>
            {choices[action].map(item => <option key={item} value={item}>{label(item)}</option>)}
          </select>}
        {action === "delay" && <span className="text-xs">seconds</span>}
        <Button variant="outline" size="sm" disabled={!i} onClick={() => {
          const next = steps.slice()
          next.splice(i - 1, 0, ...next.splice(i, 1))
          setSteps(next)
        }}>Earlier</Button>
        <Button variant="ghost" size="sm" disabled={steps.length === 1}
          onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Remove</Button>
      </div>)}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={steps.length >= 16}
          onClick={() => setSteps([...steps, { action: "play_move", value: "nod" }])}>Add step</Button>
        <Button onClick={save} disabled={!valid || busy}>Save behavior</Button>
        <Link to="/workflows" className="text-sm underline">Workflow Studio</Link>
      </div>
      <p role="status" className="text-sm">{message}</p>
    </CardContent>
  </Card>
}
