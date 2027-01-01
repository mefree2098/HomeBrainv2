import { useEffect, useRef, useState } from "react"
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react"
import api from "@/api/api"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"

type Exchange = { state: "ringing" | "live" | "ended"; jpeg?: string; audio?: string; remaining?: number }

class Call {
  audio = new AudioContext({ sampleRate: 16000 })
  controller = new AbortController()
  ticket = ""
  playAt = 0
  microphone?: MediaStream
  capture?: AudioWorkletNode
  source?: MediaStreamAudioSourceNode
  outgoing: number[] = []
  loaded = false

  constructor(readonly url: string) {}

  stopMic() {
    this.capture?.port.close()
    this.source?.disconnect()
    this.capture?.disconnect()
    this.microphone?.getTracks().forEach(track => track.stop())
    this.microphone = undefined
    this.outgoing = []
  }

  async startMic() {
    if (!this.loaded) {
      await this.audio.audioWorklet.addModule("/reachy-microphone.js")
      this.loaded = true
    }
    if (this.controller.signal.aborted) return
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, channelCount: 1 } })
    if (this.controller.signal.aborted) {
      stream.getTracks().forEach(track => track.stop())
      return
    }
    this.microphone = stream
    this.source = this.audio.createMediaStreamSource(stream)
    this.capture = new AudioWorkletNode(this.audio, "reachy-microphone")
    this.capture.port.onmessage = ({ data }: MessageEvent<Int16Array>) => {
      if (this.microphone !== stream) return
      this.outgoing.push(...new Uint8Array(data.buffer))
      if (this.outgoing.length > 24000) this.outgoing.splice(0, this.outgoing.length - 24000)
    }
    this.source.connect(this.capture).connect(this.audio.destination)
  }

  close() {
    if (this.controller.signal.aborted) return
    this.controller.abort()
    this.stopMic()
    void this.audio.close().catch(() => {})
    if (this.ticket) void api.post(this.url + "/viewer", { ticket: this.ticket, end: true }, { timeout: 2500 }).catch(() => {})
  }

  play(data: string) {
    const pcm = new Int16Array(Uint8Array.from(atob(data), character => character.charCodeAt(0)).buffer)
    const buffer = this.audio.createBuffer(1, pcm.length, 16000)
    buffer.getChannelData(0).set(Float32Array.from(pcm, sample => sample / 32768))
    const source = this.audio.createBufferSource()
    source.buffer = buffer
    source.connect(this.audio.destination)
    if (this.playAt > this.audio.currentTime + 0.8) return
    this.playAt = Math.max(this.audio.currentTime + 0.02, this.playAt)
    source.start(this.playAt)
    this.playAt += buffer.duration
  }

  async run(update: (packet: Exchange) => void) {
    const options = { signal: this.controller.signal, timeout: 3500 }
    await this.audio.resume()
    const { data } = await api.post(this.url + "/start", {}, options)
    this.ticket = data.ticket
    while (!options.signal.aborted) {
      const started = Date.now()
      const audio = btoa(String.fromCharCode(...this.outgoing.splice(0)))
      const { data: packet } = await api.post(this.url + "/viewer", { ticket: this.ticket, audio }, options)
      if (options.signal.aborted || packet.state === "ended") return
      if (packet.state === "live" && packet.audio) this.play(packet.audio)
      update(packet)
      await new Promise(resolve => setTimeout(resolve, Math.max(10, (packet.state === "live" ? 200 : 450) - (Date.now() - started))))
    }
  }
}

export function ReachyCall({ id, enabled, available, onEnable }: {
  id: string; enabled: boolean; available: boolean; onEnable: (value: boolean) => Promise<void>
}) {
  const call = useRef<Call | undefined>(undefined)
  const [status, setStatus] = useState("")
  const [picture, setPicture] = useState("")
  const [live, setLive] = useState(false)
  const [mic, setMic] = useState(false)
  const [busy, setBusy] = useState(false)

  function end(message = "Call ended.") {
    call.current?.close()
    call.current = undefined
    setStatus(message)
    setPicture("")
    setLive(false)
    setMic(false)
  }

  useEffect(() => {
    const hide = () => { if (document.hidden && call.current) end() }
    document.addEventListener("visibilitychange", hide)
    return () => {
      document.removeEventListener("visibilitychange", hide)
      call.current?.close()
      call.current = undefined
    }
  }, [])

  useEffect(() => {
    if ((!available || !enabled) && call.current) end("Calling is unavailable.")
  }, [available, enabled])

  async function start() {
    if (call.current) return
    let active: Call | undefined
    try {
      active = new Call("/api/reachy-mini/" + encodeURIComponent(id) + "/calls")
      call.current = active
      setStatus("Waiting for someone at Reachy to accept…")
      await active.run(packet => {
        if (packet.state === "live") {
          setLive(true)
          setStatus(`Live · ${Math.ceil((packet.remaining || 0) / 1000)} seconds left`)
          if (packet.jpeg) setPicture("data:image/jpeg;base64," + packet.jpeg)
        }
      })
      if (call.current === active) end()
    } catch (error) {
      if (call.current === active) {
        const response = (error as { response?: { status?: number; data?: { message?: string } } }).response
        end(response?.status === 410 ? "Call declined, ended or expired." : response?.data?.message || "Could not connect the call.")
      }
    }
  }

  async function toggleMic() {
    const active = call.current
    if (!active) return
    setBusy(true)
    try {
      if (mic) active.stopMic()
      else await active.startMic()
      if (call.current === active) setMic(Boolean(active.microphone))
    } catch {
      active.stopMic()
      if (call.current === active) end("Microphone unavailable. Check browser permission.")
    } finally { setBusy(false) }
  }

  return <Card>
    <CardHeader>
      <div className="flex items-center justify-between gap-4">
        <CardTitle>Live calls</CardTitle>
        <Switch aria-label="Allow incoming calls" disabled={busy} checked={enabled} onCheckedChange={async checked => {
          if (call.current) end()
          setBusy(true)
          try { await onEnable(checked); setStatus(checked ? "Incoming requests enabled." : "Calls disabled.") }
          catch { setStatus("Could not change calling permission.") }
          finally { setBusy(false) }
        }} />
      </div>
      <CardDescription>Every call needs a fresh spoken answer at Reachy. After acceptance, HomeBrain relays live camera frames and sound for up to two minutes. Your microphone starts muted. Say “hang up” at Reachy or close this page to end.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      {enabled && !available && <p className="text-sm">Requires HTTPS, an online conversation companion, camera, snapshots, microphone and wake words.</p>}
      {picture && <img src={picture} className="max-h-96 w-full rounded-xl bg-black object-contain" alt="Live view from Reachy" />}
      <div className="flex flex-wrap items-center gap-3">
        {call.current ? <Button variant="destructive" onClick={() => end()}><PhoneOff /> Hang up</Button>
          : <Button disabled={!enabled || !available || busy} onClick={start}><Phone /> Call Reachy</Button>}
        {live && <Button disabled={busy} variant="outline" onClick={toggleMic}>
          {mic ? <Mic /> : <MicOff />} {mic ? "Mute my mic" : "Unmute my mic"}
        </Button>}
        <span className="text-sm">{status}</span>
      </div>
    </CardContent>
  </Card>
}
