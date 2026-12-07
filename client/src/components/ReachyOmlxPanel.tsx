import { useEffect, useRef, useState } from "react"
import { Loader2 } from "lucide-react"
import {
  getLatestReachyAnswer, getReachyLibrary, indexReachyFile, previewReachyConversation, removeReachyFile,
  runOmlxDiagnostic, type OmlxCapabilities, type OmlxSettings, type ReachyAttachment, type ReachyLibraryDocument,
  type ReachyResearchActivity, type ReachyResearchAnswer, type ReachyResearchMessage
} from "@/api/reachyMini"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

const typeLabels: Record<string, string> = {
  llm: "Text model", vlm: "Vision model", audio_stt: "Transcription", audio_tts: "Speech",
  audio_sts: "Audio processing", embedding: "Embeddings", reranker: "Reranking"
}
const numberOptions: Record<string, { label: string; step?: number }> = {
  temperature: { label: "Temperature", step: 0.05 }, topP: { label: "Top P", step: 0.01 },
  topK: { label: "Top K" }, minP: { label: "Min P", step: 0.01 },
  maxTokens: { label: "Output tokens" }, contextTokens: { label: "Context tokens" },
  repetitionPenalty: { label: "Repetition penalty", step: 0.05 },
  frequencyPenalty: { label: "Frequency penalty", step: 0.05 },
  presencePenalty: { label: "Presence penalty", step: 0.05 },
  seed: { label: "Seed" }, thinkingBudget: { label: "Thinking budget" }
}
const researchLabels: Record<keyof OmlxSettings["research"], string> = {
  searchResults: "Results per search", maxRounds: "Research rounds", maxCalls: "Tool calls",
  concurrent: "Concurrent tools", webTimeoutMs: "Web timeout (ms)", pageChars: "Characters per page",
  cacheSeconds: "Search cache (seconds)"
}
const utilityModels = [
  { key: "embedding", label: "Embedding model", types: ["embedding", "embeddings", "embed"] },
  { key: "reranker", label: "Reranking model", types: ["reranker", "rerank"] },
  { key: "transcription", label: "Transcription model", types: ["audio_stt", "stt"] },
  { key: "speech", label: "Speech model", types: ["audio_tts", "tts"] }
] as const
const labelClass = "grid gap-1.5 text-sm font-medium"
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
const failure = (error: unknown) => {
  const response = (error as { response?: { data?: { message?: string } } })?.response
  return response?.data?.message || (error instanceof Error ? error.message : "The request could not complete.")
}

export function OmlxSettingsFields({
  config, onChange, capabilities, modelId, disabled, refresh
}: {
  config: OmlxSettings
  onChange: (config: OmlxSettings) => void
  capabilities: OmlxCapabilities
  modelId: string
  disabled: boolean
  refresh: () => void
}) {
  const model = capabilities.models.find(item => item.id === modelId)
  const numberKeys = [...capabilities.generationOptions, "contextTokens"].filter(key => numberOptions[key])
  function changeGeneration(key: string, value: string | number | boolean | string[] | undefined) {
    const generation = { ...config.generation }
    if (value === undefined) delete generation[key]
    else generation[key] = value
    onChange({ ...config, generation })
  }
  const metrics = capabilities.performance
  return (
    <section className="space-y-3 border-t pt-4" aria-label="oMLX settings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">oMLX {capabilities.version || ""}</p>
          <p className="text-xs text-muted-foreground">
            {capabilities.health === "healthy" ? "Connected" : "Health unverified"}
            {model && " · " + (typeLabels[model.type] || model.type)}
            {model?.contextWindow && " · " + model.contextWindow.toLocaleString() + " context tokens"}
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={refresh}>Refresh capabilities</Button>
      </div>
      <label className={labelClass}>
        Internet search
        <select className={selectClass} value={config.webSearchMode} disabled={disabled || capabilities.capabilities.search?.state === "unsupported"}
          onChange={event => onChange({ ...config, webSearchMode: event.target.value as OmlxSettings["webSearchMode"] })}>
          <option value="auto">Automatic</option>
          <option value="always">Always search for informational questions</option>
          <option value="disabled">Disabled</option>
        </select>
      </label>
      {capabilities.capabilities.search?.state === "unavailable" && (
        <p className="text-sm text-muted-foreground">The last oMLX search could not complete.</p>
      )}
      <details className="space-y-3 rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">Advanced model and tool settings</summary>
        <fieldset disabled={disabled} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {numberKeys.map(key => (
              <label className={labelClass} key={key}>
                {numberOptions[key].label}
                <Input type="number" step={numberOptions[key].step || 1} placeholder="Model default"
                  value={String(config.generation[key] ?? "")}
                  onChange={event => changeGeneration(key, event.target.value === "" ? undefined : Number(event.target.value))} />
              </label>
            ))}
            {capabilities.generationOptions.includes("reasoningEffort") && (
              <label className={labelClass}>
                Reasoning effort
                <select className={selectClass} value={config.generation.reasoningEffort || ""}
                  onChange={event => changeGeneration("reasoningEffort", event.target.value || undefined)}>
                  <option value="">Model default</option>
                  <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                </select>
              </label>
            )}
            {capabilities.chatFields.includes("chat_template_kwargs") && model?.thinking !== null && (
              <label className={labelClass}>
                Thinking
                <select className={selectClass} value={String(config.generation.thinking ?? "")}
                  onChange={event => changeGeneration("thinking", event.target.value ? event.target.value === "true" : undefined)}>
                  <option value="">Model default</option><option value="true">On</option><option value="false">Off</option>
                </select>
              </label>
            )}
            {capabilities.generationOptions.includes("stop") && (
              <label className={labelClass}>
                Stop sequences, one per line
                <Textarea rows={2} value={config.generation.stop?.join("\n") || ""}
                  onChange={event => changeGeneration("stop", event.target.value.split("\n"))}
                  onBlur={() => changeGeneration("stop", config.generation.stop?.filter(Boolean))} />
              </label>
            )}
            <label className={labelClass}>
              Answer timeout (ms)
              <Input type="number" min={5000} max={120000} value={config.timeoutMs}
                onChange={event => onChange({ ...config, timeoutMs: Number(event.target.value) })} />
            </label>
            <label className={labelClass}>
              Timezone
              <Input value={config.timezone} onChange={event => onChange({ ...config, timezone: event.target.value })} />
            </label>
            {utilityModels.map(({ key, label, types }) => {
              const available = capabilities.models.filter(item => (types as readonly string[]).includes(item.type))
              return available.length ? (
                <label key={key} className={labelClass}>
                  {label}
                  <select className={selectClass} value={config.models[key]}
                    onChange={event => onChange({ ...config, models: { ...config.models, [key]: event.target.value } })}>
                    <option value="">Automatic</option>
                    {available.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}
                  </select>
                </label>
              ) : null
            })}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={config.toolCalling} onChange={event => onChange({ ...config, toolCalling: event.target.checked })} />
            Enable function calling
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={config.allowAttachmentSearch}
              onChange={event => onChange({ ...config, allowAttachmentSearch: event.target.checked })} />
            Allow web searches about attachments when selected per question
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(researchLabels).map(([field, label]) => {
              const key = field as keyof OmlxSettings["research"]
              return (
                <label key={key} className={labelClass}>
                  {label}
                  <Input type="number" value={config.research[key]} onChange={event =>
                    onChange({ ...config, research: { ...config.research, [key]: Number(event.target.value) } })} />
                </label>
              )
            })}
          </div>
          {capabilities.mcp.tools.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">MCP tool permissions</p>
              {capabilities.mcp.tools.map(tool => (
                <label key={tool.name} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" disabled={tool.readOnly === false} checked={config.approvedMcp.includes(tool.name)}
                    onChange={event => onChange({
                      ...config, approvedMcp: event.target.checked
                        ? [...config.approvedMcp, tool.name]
                        : config.approvedMcp.filter(name => name !== tool.name)
                    })} />
                  <span>{tool.name}<span className="block text-xs text-muted-foreground">{tool.description || tool.server}</span></span>
                </label>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {metrics.loadedModels} loaded {metrics.loadedModels === 1 ? "model" : "models"}
            {metrics.memoryBytes && " · " + (metrics.memoryBytes / 2 ** 30).toFixed(1) + " GB in use"}
          </p>
        </fieldset>
      </details>
    </section>
  )
}

function readAttachment(file: File): Promise<ReachyAttachment> {
  if (file.size > 4 * 1024 * 1024) return Promise.reject(new Error("Each attachment must be 4 MB or smaller."))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error("The attachment could not be read."))
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(",")[1] || "" })
    reader.readAsDataURL(file)
  })
}

function ResearchResult({ result }: { result: ReachyResearchAnswer }) {
  const sources = result.sources || []
  const known = new Map(sources.map(source => [source.id, source]))
  return (
    <div className="space-y-3">
      <div className="whitespace-pre-wrap break-words text-sm">
        {result.answer.split(/(\[\d+\])/).map((part, index) => {
          const source = /^\[\d+\]$/.test(part) ? known.get(Number(part.slice(1, -1))) : undefined
          return source ? (
            <a key={index} href={source.finalUrl || source.url} target="_blank" rel="noopener noreferrer"
              aria-label={source.title} className="text-primary underline">{part}</a>
          ) : part
        })}
      </div>
      {sources.length > 0 && (
        <details className="rounded-md border p-3" open>
          <summary className="cursor-pointer text-sm font-medium">{sources.length} retrieved {sources.length === 1 ? "source" : "sources"}</summary>
          <ol className="mt-2 space-y-3 text-sm">
            {sources.map(source => (
              <li key={source.id}>
                <details>
                  <summary className="cursor-pointer">
                    <a href={source.finalUrl || source.url} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                      [{source.id}] {source.title}
                    </a>
                    {source.publishedAt && <span className="text-muted-foreground"> · {source.publishedAt.slice(0, 10)}</span>}
                  </summary>
                  <p className="mt-1 break-all text-xs text-muted-foreground">{source.finalUrl || source.url}</p>
                  {source.snippet && <p className="mt-1 text-xs text-muted-foreground">{source.snippet}</p>}
                  <p className="text-xs text-muted-foreground">{source.retrieved ? "Page read" : "Search result"}</p>
                </details>
              </li>
            ))}
          </ol>
        </details>
      )}
      {result.metrics && (
        <p className="text-xs text-muted-foreground">
          {(result.metrics.durationMs / 1000).toFixed(1)} seconds
          {result.metrics.tokens ? " · " + result.metrics.tokens.toLocaleString() + " total tokens" : ""}
          {result.research?.pages ? " · " + result.research.pages + " pages read" : ""}
          {result.research?.verifiedOfficial ? " · " + result.research.verifiedOfficial + " official sources verified" : ""}
          {result.research?.limited ? " · Research incomplete" : ""}
        </p>
      )}
      {result.attachments?.map((item, index) => item.indexedSections || item.librarySections ? (
        <p key={index} className="text-xs text-muted-foreground">
          {item.librarySections
            ? "Used " + item.librarySections + " document library sections."
            : "Used " + item.retrievedSections + " of " + item.indexedSections + " indexed sections."}
        </p>
      ) : null)}
    </div>
  )
}

function ResearchActivity({ entries }: { entries: ReachyResearchActivity[] }) {
  if (!entries.length) return null
  const counts = entries.reduce((result, event) => {
    if (event.state === "completed" && event.tool === "web_search") result.searches += 1
    if (event.state === "completed" && event.tool === "fetch_url") result.pages += 1
    if (event.state === "failed") result.failures += 1
    return result
  }, { searches: 0, pages: 0, failures: 0 })
  const last = entries[entries.length - 1]
  return (
    <div className="space-y-1 text-xs text-muted-foreground" aria-live="polite">
      {last.state === "started" && <p>{last.tool === "fetch_url" ? "Reading a webpage…" : last.tool === "mcp" ? "Running an MCP tool…" : "Searching the web…"}</p>}
      <p>{counts.searches} {counts.searches === 1 ? "search" : "searches"} · {counts.pages} pages read{counts.failures ? " · " + counts.failures + " tool failures" : ""}</p>
      {last.state === "failed" && last.message && <p>{last.message}</p>}
    </div>
  )
}

export function ReachyOmlxPreview({ deviceId, config, capabilities, modelId, wakeWords }: {
  deviceId: string; config: OmlxSettings; capabilities: OmlxCapabilities; modelId: string; wakeWords: string[]
}) {
  const [question, setQuestion] = useState("")
  const [personality, setPersonality] = useState("default")
  const [files, setFiles] = useState<File[]>([])
  const [imageUrl, setImageUrl] = useState("")
  const [schema, setSchema] = useState("")
  const [useLibrary, setUseLibrary] = useState(false)
  const [allowAttachmentSearch, setAllowAttachmentSearch] = useState(false)
  const [history, setHistory] = useState<ReachyResearchMessage[]>([])
  const [activity, setActivity] = useState<ReachyResearchActivity[]>([])
  const [result, setResult] = useState<ReachyResearchAnswer | null>(null)
  const [partial, setPartial] = useState("")
  const [working, setWorking] = useState(false)
  const [latest, setLatest] = useState<ReachyResearchAnswer | null>(null)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const abort = useRef<AbortController | null>(null)
  const model = capabilities.models.find(item => item.id === modelId)
  const hasEmbedding = capabilities.models.some(item => ["embedding", "embeddings", "embed"].includes(item.type))
  const hasTranscription = capabilities.models.some(item => ["audio_stt", "stt"].includes(item.type))
  const accept = [".txt,.md,.pdf,.docx,.pptx", model?.vision && "image/png,image/jpeg,image/webp,image/gif",
    model?.video && "video/mp4,video/webm", (model?.audio || hasTranscription) && "audio/wav,audio/mpeg,audio/mp4"].filter(Boolean).join(",")

  useEffect(() => () => abort.current?.abort(), [deviceId, modelId])

  async function ask() {
    if (!question.trim()) return
    const controller = new AbortController()
    abort.current = controller
    setError("")
    setStatus("")
    setWorking(true)
    setActivity([])
    setPartial("")
    setResult(null)
    try {
      const attachments = await Promise.all(files.map(readAttachment))
      if (imageUrl.trim()) attachments.push({ url: imageUrl.trim() })
      const answer = await previewReachyConversation(deviceId, {
        question: question.trim(), history, attachments, useLibrary, allowAttachmentSearch,
        wakeWord: personality === "default" ? undefined : personality,
        schema: schema.trim() ? JSON.parse(schema) : undefined
      }, controller.signal, setPartial, entry => setActivity(previous => [...previous, entry]))
      setResult(answer)
      setHistory([...history, { role: "user" as const, content: question.trim().slice(0, 3500) },
        { role: "assistant" as const, content: answer.answer.slice(0, 3500) }].slice(-6))
      setStatus("Answer complete.")
    } catch (error) {
      if (controller.signal.aborted) setStatus("Request canceled.")
      else setError(failure(error))
    } finally {
      setWorking(false)
      abort.current = null
    }
  }

  async function refreshLatest() {
    setError("")
    try {
      const update = await getLatestReachyAnswer(deviceId)
      setLatest(update)
      setStatus(update ? "Latest Reachy reply loaded." : "No recent Reachy reply is available yet.")
    } catch (error) {
      setError(failure(error))
    }
  }

  return (
    <section className="grid gap-3 border-t pt-4" aria-label="oMLX answer preview">
      <h3 className="text-sm font-medium">Try the local assistant</h3>
      {wakeWords.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="reachy-preview-personality">Saved personality</Label>
          <Select value={personality} disabled={working} onValueChange={value => {
            setPersonality(value)
            setHistory([])
            setResult(null)
            setPartial("")
            setActivity([])
            setStatus("")
            setError("")
          }}>
            <SelectTrigger id="reachy-preview-personality"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="default">Default</SelectItem>
              {wakeWords.map(phrase => <SelectItem key={phrase} value={phrase}>{phrase}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      <Label htmlFor="reachy-research-question">Question</Label>
      <Textarea id="reachy-research-question" value={question} maxLength={8000} rows={3}
        onChange={event => setQuestion(event.target.value)} disabled={working} />
      <details className="grid gap-2 rounded-md border p-3">
        <summary className="mb-2 cursor-pointer text-sm font-medium">Attachments and response format</summary>
        <div className="grid gap-3">
          <Label htmlFor="reachy-research-attachments">Attach files</Label>
          <Input id="reachy-research-attachments" type="file" multiple accept={accept} disabled={working}
            onChange={event => {
              const selected = Array.from(event.target.files || [])
              setError(selected.length > 4 ? "Choose up to four attachments." : "")
              setFiles(selected.length <= 4 ? selected : [])
            }} />
          {model?.vision && (
            <label className={labelClass}>
              Public image URL
              <Input type="url" value={imageUrl} disabled={working} onChange={event => setImageUrl(event.target.value)} />
            </label>
          )}
          {hasEmbedding && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={useLibrary} disabled={working} onChange={event => setUseLibrary(event.target.checked)} />
              Use the indexed document library
            </label>
          )}
          {config.allowAttachmentSearch && !useLibrary && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowAttachmentSearch} disabled={working}
                onChange={event => setAllowAttachmentSearch(event.target.checked)} />
              Allow the model to search for public information about these attachments
            </label>
          )}
          {capabilities.chatFields.includes("response_format") && (
            <label className={labelClass}>
              Response JSON Schema (optional)
              <Textarea rows={3} maxLength={10000} value={schema} disabled={working} onChange={event => setSchema(event.target.value)} />
            </label>
          )}
        </div>
      </details>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={working || !question.trim()} onClick={ask}>
          {working && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Ask local model
        </Button>
        {working && <Button type="button" variant="outline" onClick={() => abort.current?.abort()}>Cancel</Button>}
        {!!history.length && !working && <Button type="button" variant="ghost" onClick={() => setHistory([])}>New conversation</Button>}
        <Button type="button" variant="outline" onClick={refreshLatest}>Show latest Reachy reply</Button>
      </div>
      <ResearchActivity entries={activity} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
      {result ? <ResearchResult result={result} /> : working && partial && <p className="whitespace-pre-wrap text-sm">{partial}</p>}
      {latest && (
        <details open className="space-y-2 rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">Latest Reachy reply</summary>
          <ResearchResult result={latest} />
        </details>
      )}
      <OmlxDiagnostics deviceId={deviceId} capabilities={capabilities} config={config} modelId={modelId} />
      {hasEmbedding && <OmlxLibrary deviceId={deviceId} />}
    </section>
  )
}


function OmlxDiagnostics({ deviceId, capabilities, config, modelId }: {
  deviceId: string; capabilities: OmlxCapabilities; config: OmlxSettings; modelId: string
}) {
  const [action, setAction] = useState("connection")
  const [input, setInput] = useState("")
  const [file, setFile] = useState<File>()
  const [visionModel, setVisionModel] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const controller = useRef<AbortController | null>(null)
  const visionModels = capabilities.models.filter(model => model.chat && model.vision)
  const selectedVision = visionModels.find(model => model.id === visionModel) || visionModels.find(model => model.id === modelId) || visionModels[0]
  const compatible = (name: string) => capabilities.capabilities[name]?.state !== "unsupported"
  const modelExists = (...types: string[]) => capabilities.models.some(model => types.includes(model.type))
  const web = config.webSearchMode !== "disabled"
  const choices = [
    ["connection", "Connection and capabilities", true],
    ["generation", "Text generation and streaming", true],
    ["tool-calling", "Native web tool calling", web && config.toolCalling && compatible("search")],
    ["search", "Internet search", web && compatible("search")],
    ["fetch", "Read a public webpage", web],
    ["native-fetch", "Native oMLX page retrieval", web && compatible("fetchPage")],
    ["structured", "Structured output", capabilities.chatFields.includes("response_format")],
    ["vision", "Image understanding", Boolean(selectedVision)],
    ["mcp", "MCP server status", compatible("mcpTools")],
    ["embeddings", "Embeddings", modelExists("embedding", "embeddings", "embed")],
    ["rerank", "Reranking", modelExists("reranker", "rerank")],
    ["transcription", "Audio transcription", modelExists("audio_stt", "stt")],
    ["audio-process", "Audio processing", modelExists("audio_sts", "sts")],
    ["voices", "Native speech voices", modelExists("audio_tts", "tts")],
    ["speech", "Native speech synthesis", modelExists("audio_tts", "tts")],
    ["token-count", "Token count", compatible("countTokens")]
  ] as const
  const needsText = ["search", "fetch", "token-count", "tool-calling"].includes(action)
  const needsFile = ["transcription", "vision", "audio-process"].includes(action)

  useEffect(() => () => controller.current?.abort(), [deviceId])

  async function run() {
    const active = new AbortController()
    controller.current = active
    setBusy(true)
    setMessage("")
    setError("")
    try {
      const attachment = file && needsFile ? await readAttachment(file) : undefined
      if (["generation", "structured", "vision", "tool-calling"].includes(action)) {
        const schema = action === "structured" ? {
          type: "object", properties: { answer: { type: "integer", enum: [4] } },
          required: ["answer"], additionalProperties: false
        } : undefined
        const question = action === "vision" ? "Describe the visible contents of this image."
          : action === "tool-calling" ? input.trim() : "What is two plus two? Answer briefly."
        const result = await previewReachyConversation(deviceId, {
          question, attachments: attachment ? [attachment] : [], schema,
          model: action === "vision" ? selectedVision?.id : undefined
        }, active.signal, () => {}, () => {})
        setMessage(result.answer + (result.research?.performed ? "\nWeb research completed." : ""))
      } else {
        const output = await runOmlxDiagnostic(deviceId, {
          action, query: input.trim(), url: input.trim(), text: input.trim(),
          file: attachment, wordTimestamps: action === "transcription",
          stream: action === "transcription" && capabilities.models.some(model =>
            model.id === config.models.transcription && model.realtimeTranscription)
        }, active.signal)
        setMessage(JSON.stringify(output, null, 2))
      }
    } catch (error) {
      if (active.signal.aborted) setMessage("Diagnostic canceled.")
      else setError(failure(error))
    } finally {
      setBusy(false)
      controller.current = null
    }
  }

  return (
    <details className="space-y-3 rounded-md border p-3">
      <summary className="cursor-pointer text-sm font-medium">Connection diagnostics</summary>
      <div className="grid gap-3">
        <label className={labelClass}>
          Diagnostic
          <select className={selectClass} value={action} disabled={busy}
            onChange={event => { setAction(event.target.value); setMessage(""); setError("") }}>
            {choices.filter(([, , available]) => available).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {needsText && (
          <label className={labelClass}>
            {action === "fetch" ? "Public page URL" : action === "token-count" ? "Text" : "Query"}
            <Input value={input} disabled={busy} onChange={event => setInput(event.target.value)} />
          </label>
        )}
        {needsFile && (
          <label className={labelClass}>
            {action === "vision" ? "Image" : "Audio file"}
            <Input type="file" disabled={busy} accept={action === "vision" ? "image/png,image/jpeg,image/webp,image/gif" : "audio/*"}
              onChange={event => setFile(event.target.files?.[0])} />
          </label>
        )}
        {action === "vision" && (
          <label className={labelClass}>
            Vision model for this diagnostic
            <select className={selectClass} value={selectedVision?.id || ""} disabled={busy}
              onChange={event => setVisionModel(event.target.value)}>
              {visionModels.map(model => <option key={model.id} value={model.id}>{model.id}</option>)}
            </select>
          </label>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={busy || (needsText && !input.trim()) || (needsFile && !file)}
            onClick={run}>Run diagnostic</Button>
          {busy && <Button type="button" variant="ghost" onClick={() => controller.current?.abort()}>Cancel</Button>}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {message && <pre role="status" className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{message}</pre>}
      </div>
    </details>
  )
}

function OmlxLibrary({ deviceId }: { deviceId: string }) {
  const [files, setFiles] = useState<ReachyLibraryDocument[]>([])
  const [newFile, setNewFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    void getReachyLibrary(deviceId, controller.signal).then(setFiles).catch(error => {
      if (!controller.signal.aborted) setError(failure(error))
    })
    return () => controller.abort()
  }, [deviceId])

  async function index() {
    if (!newFile) return
    setBusy(true)
    setError("")
    try {
      const file = await indexReachyFile(deviceId, await readAttachment(newFile))
      setFiles(previous => [file, ...previous.filter(item => item.id !== file.id)])
      setNewFile(undefined)
    } catch (error) {
      setError(failure(error))
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    setBusy(true)
    setError("")
    try {
      await removeReachyFile(deviceId, id)
      setFiles(previous => previous.filter(file => file.id !== id))
    } catch (error) {
      setError(failure(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="space-y-3 rounded-md border p-3">
      <summary className="cursor-pointer text-sm font-medium">Document library</summary>
      <div className="grid gap-2">
        <Label htmlFor="reachy-index-file">Choose a document to index</Label>
        <Input id="reachy-index-file" type="file" accept=".txt,.md,.pdf,.docx,.pptx" disabled={busy}
          onChange={event => setNewFile(event.target.files?.[0])} />
        <Button type="button" variant="outline" className="w-fit" disabled={!newFile || busy} onClick={index}>Index document</Button>
        {files.map(file => (
          <div key={file.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="break-all">{file.name} · {file.sections} sections</span>
            <Button type="button" variant="ghost" size="sm" aria-label={"Remove " + file.name}
              disabled={busy} onClick={() => remove(file.id)}>Remove</Button>
          </div>
        ))}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </details>
  )
}
