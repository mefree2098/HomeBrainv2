import { useEffect, useRef, useState } from "react"
import { ArrowDownToLine, Pause, ScrollText } from "lucide-react"
import { streamReachyDaemonLogs } from "@/api/reachyMini"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

const MAX_LINES = 500
const INITIAL_RETRY_MS = 2_000

export function ReachyLiveLogs({ deviceId, name }: { deviceId: string; name: string }) {
  const [lines, setLines] = useState<string[]>([])
  const [status, setStatus] = useState<"Connecting" | "Live" | "Reconnecting">("Connecting")
  const [error, setError] = useState("")
  const [following, setFollowing] = useState(true)
  const viewport = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    let retry: number | undefined
    let delay = INITIAL_RETRY_MS
    const connect = async () => {
      try {
        for await (const event of streamReachyDaemonLogs(deviceId, controller.signal)) {
          if (controller.signal.aborted) return
          if (event.type === "ready") {
            setLines([])
            setStatus("Live")
            setError("")
            delay = INITIAL_RETRY_MS
          } else {
            setLines(current => [...current, event.line].slice(-MAX_LINES))
          }
        }
        throw new Error("Reachy's log stream disconnected.")
      } catch (reason) {
        if (controller.signal.aborted) return
        setStatus("Reconnecting")
        setError(reason instanceof Error ? reason.message : "Could not open Reachy's live logs.")
        retry = window.setTimeout(connect, delay)
        delay = Math.min(delay * 2, 15_000)
      }
    }
    void connect()
    return () => {
      controller.abort()
      window.clearTimeout(retry)
    }
  }, [deviceId])

  useEffect(() => {
    if (following && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight
  }, [following, lines])

  return (
    <Card id="reachy-live-logs">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText className="h-4 w-4 text-cyan-500" /> Live logs · {name}
          </CardTitle>
          <Badge role="status" variant="outline" className={status === "Live" ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}>{status}</Badge>
        </div>
        <Button variant="outline" size="sm" className="gap-2" onClick={() => setFollowing(current => !current)}>
          {following ? <Pause className="h-3.5 w-3.5" /> : <ArrowDownToLine className="h-3.5 w-3.5" />}
          {following ? "Pause scrolling" : "Follow latest"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {error ? <p role="status" className="text-sm text-muted-foreground">{error} Retrying automatically.</p> : null}
        <div
          ref={viewport}
          tabIndex={0}
          role="region"
          aria-label={`${name} daemon logs`}
          className="h-72 overflow-auto rounded-lg border bg-muted/40 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-80"
        >
          {lines.length > 0 ? (
            <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">{lines.join("\n")}</pre>
          ) : (
            <p className="text-sm text-muted-foreground">{status === "Live" ? "Waiting for log entries…" : "Waiting for Reachy…"}</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
