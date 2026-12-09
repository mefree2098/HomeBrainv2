import { useEffect, useState } from "react"
import { Loader2, Search, Sparkles } from "lucide-react"
import {
  discoverReachyConversationModels,
  getOmlxCapabilities,
  getReachyConversationSettings,
  saveReachyConversationSettings,
  type ReachyConversationSettings,
  type OmlxCapabilities
} from "@/api/reachyMini"
import { OmlxSettingsFields, ReachyOmlxPreview } from "@/components/ReachyOmlxPanel"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

export function ReachyConversationSettingsCard({ deviceId, supportedWakeWords = [] }: {
  deviceId: string
  supportedWakeWords?: string[]
}) {
  const [draft, setDraft] = useState<ReachyConversationSettings | null>(null)
  const [savedAddress, setSavedAddress] = useState("")
  const [pin, setPin] = useState<string>()
  const [models, setModels] = useState<string[]>([])
  const [capabilities, setCapabilities] = useState<OmlxCapabilities>()
  const [saved, setSaved] = useState<ReachyConversationSettings>()
  const [busy, setBusy] = useState<"discover" | "save" | "refresh" | null>(null)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const wakeWords = supportedWakeWords.filter(phrase => phrase.trim().toLowerCase().startsWith("hey "))

  useEffect(() => {
    const controller = new AbortController()
    void getReachyConversationSettings(deviceId, controller.signal).then(settings => {
      setDraft(settings)
      setSaved(settings)
      setSavedAddress(settings.address)
      setModels(settings.model ? [settings.model] : [])
      if (settings.address && settings.model && settings.provider !== "ollama") {
        void getOmlxCapabilities(deviceId, controller.signal).then(result => {
          if (controller.signal.aborted) return
          setCapabilities(result)
          setModels(result.models.filter(model => model.chat).map(model => model.id))
        }).catch(() => {})
      }
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [deviceId])

  if (!draft) {
    return (
      <Card>
        <CardHeader><CardTitle>Reachy Conversation</CardTitle></CardHeader>
        <CardContent><p role={error ? "alert" : "status"}>{error || "Loading conversation settings…"}</p></CardContent>
      </Card>
    )
  }

  async function discover() {
    if (!draft) return
    setBusy("discover")
    setError("")
    setStatus("")
    try {
      const result = await discoverReachyConversationModels(deviceId, { address: draft.address, pin })
      setDraft({
        ...draft,
        address: result.address,
        provider: result.provider,
        model: result.models.includes(draft.model) ? draft.model : ""
      })
      setModels(result.models)
      setCapabilities(result.capabilities)
      setStatus(result.models.length ? `Found ${result.models.length} ${result.models.length === 1 ? "model" : "models"}` : "The server has no models available.")
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    if (!draft) return
    setBusy("save")
    setError("")
    setStatus("")
    try {
      const saved = await saveReachyConversationSettings(deviceId, {
        enabled: draft.enabled,
        address: draft.address,
        model: draft.model,
        systemPrompt: draft.systemPrompt,
        wakeWordPrompts: Object.fromEntries(wakeWords.map(phrase => {
          const key = phrase.trim().toLowerCase()
          return [key, draft.wakeWordPrompts?.[key] || ""]
        })),
        omlx: draft.omlx,
        pin
      })
      setDraft(saved)
      setSaved(saved)
      setSavedAddress(saved.address)
      setPin(undefined)
      if (!saved.model) setModels([])
      setStatus("Conversation settings saved.")
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const savedPinHere = draft.pinSaved && draft.address === savedAddress

  async function refresh() {
    setBusy("refresh")
    setError("")
    setStatus("")
    try {
      const result = await getOmlxCapabilities(deviceId, undefined, true)
      setCapabilities(result)
      setModels(result.models.filter(model => model.chat).map(model => model.id))
      setStatus("Capabilities refreshed.")
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" /> Reachy Conversation
        </CardTitle>
        <CardDescription>Connect the stock Conversation app to HomeBrain and choose a local model for general questions.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="reachy-conversation-enabled">Enable HomeBrain tools</Label>
          <Switch id="reachy-conversation-enabled" checked={draft.enabled} disabled={!!busy}
            onCheckedChange={enabled => setDraft({ ...draft, enabled })} />
        </div>
        <div className="grid items-start grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] gap-5">
          <fieldset className="min-w-0 space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Personality prompts</legend>
            <div className="space-y-2">
              <Label htmlFor="reachy-system-prompt">Default personality</Label>
              <Textarea id="reachy-system-prompt" rows={3} maxLength={4000}
                placeholder="Describe how the model should speak and answer."
                disabled={!!busy} value={draft.systemPrompt}
                onChange={event => setDraft({ ...draft, systemPrompt: event.target.value })} />
            </div>
            {wakeWords.length > 0 && (
              <>
                <p className="text-xs text-muted-foreground">Leave a wake phrase blank to use the default personality.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {wakeWords.map((phrase, index) => {
                    const key = phrase.trim().toLowerCase()
                    const id = `reachy-wake-personality-${index}`
                    return (
                      <div className="space-y-2" key={key}>
                        <Label htmlFor={id}>{phrase} personality</Label>
                        <Textarea id={id} rows={4} maxLength={4000}
                          placeholder="Use default personality"
                          disabled={!!busy} value={draft.wakeWordPrompts?.[key] || ""}
                          onChange={event => setDraft({
                            ...draft, wakeWordPrompts: { ...draft.wakeWordPrompts, [key]: event.target.value }
                          })} />
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </fieldset>
          <div className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reachy-model-address">Model server address</Label>
              <Input id="reachy-model-address" value={draft.address} disabled={!!busy}
                placeholder="192.168.1.50:8000" autoComplete="off"
                onChange={event => {
                  setDraft({ ...draft, address: event.target.value, model: "", provider: "" })
                  setModels([])
                  setCapabilities(undefined)
                  setStatus("")
                }} />
              <p className="text-xs text-muted-foreground">Use the server’s LAN hostname or IP address and port.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reachy-model-pin">PIN or API key (optional)</Label>
              <div className="flex flex-wrap gap-2">
                <Input id="reachy-model-pin" type="password" className="flex-1" autoComplete="new-password"
                  value={pin || ""} disabled={!!busy}
                  placeholder={savedPinHere && pin === undefined ? "Saved PIN" : ""}
                  onChange={event => setPin(event.target.value || undefined)} />
                {savedPinHere && pin === undefined && (
                  <Button type="button" variant="outline" disabled={!!busy} onClick={() => setPin("")}>Clear PIN</Button>
                )}
              </div>
              {savedPinHere && pin === "" && <p className="text-xs text-muted-foreground">The saved PIN will be cleared when you save.</p>}
            </div>
            <div className="space-y-2">
              <Button type="button" variant="outline" className="gap-2" disabled={!!busy || !draft.address.trim()} onClick={discover}>
                {busy === "discover" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Discover models
              </Button>
              <Label htmlFor="reachy-model-choice" className="block">Model for general questions</Label>
              <Select value={draft.model || undefined} disabled={!!busy || !models.length} onValueChange={model => setDraft({ ...draft, model })}>
                <SelectTrigger id="reachy-model-choice"><SelectValue placeholder="Choose a model" /></SelectTrigger>
                <SelectContent>
                  {models.map(model => <SelectItem key={model} value={model}>{model}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        {capabilities && draft.omlx && (
          <OmlxSettingsFields config={draft.omlx} capabilities={capabilities} modelId={draft.model}
            disabled={!!busy} refresh={refresh} onChange={omlx => setDraft({ ...draft, omlx })} />
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
        <Button type="button" className="gap-2" disabled={!!busy || (!!draft.address.trim() && !draft.model)}
          onClick={save}>
          {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />}
          Save conversation settings
        </Button>
        {capabilities && saved?.omlx && saved.address === draft.address && saved.model && (
          <ReachyOmlxPreview key={saved.address + saved.model} deviceId={deviceId} config={saved.omlx}
            capabilities={capabilities} modelId={saved.model} wakeWords={wakeWords} />
        )}
      </CardContent>
    </Card>
  )
}
