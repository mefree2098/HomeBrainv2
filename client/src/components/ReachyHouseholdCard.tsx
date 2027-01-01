import { Link } from "react-router"
import { useEffect, useState } from "react"
import { ShieldCheck, UsersRound } from "lucide-react"
import {
  getReachyHousehold,
  saveGreetingPersonality,
  inviteReachyPerson,
  removeReachyPerson,
  resolveReachyDoorRequest,
  updateReachyIdentityPermissions,
  type ReachyDoorAction,
  type ReachyHousehold,
  type ReachyIdentity,
  type ReachyIdentityPermissions
} from "@/api/reachyMini"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"

const doorOptions: { action: ReachyDoorAction; label: string }[] = [
  { action: "lock", label: "Request locking a door" },
  { action: "unlock", label: "Request unlocking a door" }
]

function permissionSummary(identity: ReachyIdentity) {
  if (identity.doorActions.length === 2) return "Lock and unlock requests"
  if (identity.doorActions.includes("lock")) return "Lock requests"
  if (identity.doorActions.includes("unlock")) return "Unlock requests"
  return "No door requests"
}

export function ReachyHouseholdCard({ supportedWakeWords = [], deviceId, enabled, sensorsEnabled, cameraEnabled, onEnabledChange }: {
  supportedWakeWords?: string[]
  deviceId: string
  enabled: boolean
  sensorsEnabled: boolean
  cameraEnabled: boolean
  onEnabledChange: (enabled: boolean) => Promise<void>
}) {
  const [household, setHousehold] = useState<ReachyHousehold>()
  const [name, setName] = useState("")
  const [role, setRole] = useState<"member" | "admin">("member")
  const [memory, setMemory] = useState(true)
  const [invite, setInvite] = useState<{ name: string; code: string; expiresAt: number }>()
  const [removing, setRemoving] = useState<ReachyIdentity>()
  const [editing, setEditing] = useState<ReachyIdentity>()
  const [permissions, setPermissions] = useState<ReachyIdentityPermissions>({
    role: "member", approverId: null, doorActions: []
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    let pending = false
    const load = async () => {
      if (pending || document.visibilityState === "hidden") return
      pending = true
      try {
        const result = await getReachyHousehold(deviceId, controller.signal)
        if (controller.signal.aborted) return
        setHousehold(result)
        setInvite(current => current && current.expiresAt > Date.now()
          && !result.people.some(person => person.name === current.name) ? current : undefined)
      } catch {
        if (!controller.signal.aborted) setHousehold(undefined)
      } finally {
        pending = false
      }
    }
    void load()
    const timer = window.setInterval(load, 4000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [deviceId])

  async function change(action: () => Promise<void>) {
    if (saving) return
    setSaving(true)
    setError("")
    setMessage("")
    try {
      await action()
      setHousehold(await getReachyHousehold(deviceId))
    } catch (error) {
      setError(error instanceof Error ? error.message : "HomeBrain could not save the change.")
    } finally {
      setSaving(false)
    }
  }

  const approval = enabled ? household?.approval : null
  const approvers = household?.approvers ?? []
  const validApprover = approvers.some(account => account.id === permissions.approverId)

  function editPermissions(person: ReachyIdentity) {
    setPermissions({ role: person.role, approverId: person.approverId, doorActions: person.doorActions })
    setError("")
    setEditing(person)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><UsersRound className="h-5 w-5" /> Household profiles</CardTitle>
        <CardDescription>Reachy uses its camera and microphone to recognize enrolled people and remember their preferences.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="reachy-household-enabled">Face and voice recognition</Label>
            <p className="mt-1 text-sm text-muted-foreground">
              {!sensorsEnabled ? "Enable and save the microphone and wake word first."
                : !household ? "Checking recognition status…"
                : household.ready ? "Recognition models are ready on Reachy."
                : "Waiting for Reachy to load the recognition models."}
            </p>
          </div>
          <Switch id="reachy-household-enabled" checked={enabled}
            disabled={saving || (!sensorsEnabled && !enabled)}
            onCheckedChange={checked => void change(async () => {
              await onEnabledChange(checked)
              if (!checked) setInvite(undefined)
            })} />
        </div>

        {approval && (
          <div className="space-y-3 rounded-lg border border-amber-500/40 p-4" role="status">
            <div className="flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4" /> Door request</div>
            <p className="text-sm">{approval.person} asked Reachy to {approval.action} {approval.door}.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={saving} onClick={() => void change(async () => {
                const result = await resolveReachyDoorRequest(deviceId, approval.id, true)
                setMessage(result.message)
              })}>Approve {approval.action}</Button>
              <Button size="sm" variant="outline" disabled={saving} onClick={() => void change(async () => {
                const result = await resolveReachyDoorRequest(deviceId, approval.id, false)
                setMessage(result.message)
              })}>Dismiss</Button>
            </div>
          </div>
        )}

        {enabled && household?.workflowDraft && (
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <strong>Spoken workflow draft</strong>
            <p>{household.workflowDraft.text}</p>
            <Link className="underline" to="/workflows" state={{ reachyDraft: household.workflowDraft }}>
              Review in Workflow Studio
            </Link>
          </div>
        )}
        {household?.people.length ? (
          <ul className="divide-y divide-border rounded-lg border">
            {household.people.map(person => (
              <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div>
                  <p className="text-sm font-medium">{person.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {person.role === "admin" ? "Reachy administrator" : "Household member"} · {permissionSummary(person)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Memory {person.memoryEnabled ? "on" : "off"}
                    {person.approverId && ` · Approver: ${approvers.find(account => account.id === person.approverId)?.label ?? "Unavailable"}`}
                  </p>
                </div>
                <label className="grid gap-1 text-xs">
                  Default personality for greetings
                  <select className="rounded-md border bg-background p-2 text-sm" disabled={saving}
                    value={person.personality || ""} onChange={event => {
                      const value = event.target.value
                      void change(async () => {
                        await saveGreetingPersonality(deviceId, person.id, value)
                        setMessage(`Saved greeting preference for ${person.name}.`)
                      })
                    }}>
                    <option value="">No automatic greeting</option>
                    {supportedWakeWords.filter(word => /^hey /i.test(word)).map(word =>
                      <option key={word} value={word.toLowerCase()}>{word.slice(4)}</option>)}
                  </select>
                </label>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="outline" disabled={saving} onClick={() => editPermissions(person)}>
                    Permissions<span className="sr-only"> for {person.name}</span>
                  </Button>
                  <Button size="sm" variant="ghost" disabled={saving} onClick={() => setRemoving(person)}>
                    Remove<span className="sr-only"> {person.name}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : enabled && household?.ready ? <p className="text-sm text-muted-foreground">No one is enrolled yet.</p> : null}

        {enabled && !cameraEnabled && <p className="text-sm text-muted-foreground">Voice recognition is available. Turn on the camera to enroll someone or verify a door request.</p>}

        {enabled && cameraEnabled && household?.enabled && household.ready && (
          <form className="space-y-3 border-t pt-4" onSubmit={event => {
            event.preventDefault()
            const invitedName = name.trim()
            void change(async () => {
              const result = await inviteReachyPerson(deviceId, { name: invitedName, role, memoryEnabled: memory })
              setInvite({ ...result, name: invitedName })
              setName("")
            })
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="reachy-person-name">Name</Label>
                <Input id="reachy-person-name" autoComplete="off" value={name} required maxLength={48}
                  onChange={event => setName(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reachy-person-role">Reachy permissions</Label>
                <Select value={role} onValueChange={(value: "member" | "admin") => setRole(value)}>
                  <SelectTrigger id="reachy-person-role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="member">Household member</SelectItem>
                    <SelectItem value="admin">Administrator linked to my account</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="reachy-person-memory" checked={memory} onCheckedChange={setMemory} />
              <Label htmlFor="reachy-person-memory">Remember conversation preferences</Label>
            </div>
            <Button type="submit" disabled={saving || !name.trim()}>Create enrollment code</Button>
          </form>
        )}
        {invite && (
          <div className="space-y-1 rounded-lg border p-3 text-sm" role="status">
            <p>Use your wake phrase, then say “Let me introduce you to {invite.name}.”</p>
            <p>When Reachy asks, have {invite.name} read the six digits <strong className="font-mono tracking-widest">{invite.code}</strong> at a normal pace.</p>
            <p>After Reachy accepts the code, stay close to its camera and follow its prompt to finish.</p>
            <p className="text-muted-foreground">The code expires in ten minutes. A new code replaces the previous invitation.</p>
          </div>
        )}
        {enabled && <p className="text-sm text-muted-foreground">Say “Who am I?” to check recognition or “Clear my conversation history” to verify and erase your memories. Door requests also need approval from the linked HomeBrain admin.</p>}
        {error && !editing && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {message && <p role="status" className="text-sm">{message}</p>}
      </CardContent>

      <Dialog open={Boolean(editing)} onOpenChange={open => {
        if (!open) {
          setEditing(undefined)
          setError("")
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permissions for {editing?.name}</DialogTitle>
            <DialogDescription>Reachy checks this person’s face and voice before sending an allowed door request for approval.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault()
            if (!editing) return
            const next = permissions.role === "admin" ? permissions : {
              role: "member" as const, approverId: null, doorActions: []
            }
            void change(async () => {
              await updateReachyIdentityPermissions(deviceId, editing.id, next)
              setMessage(`Saved permissions for ${editing.name}.`)
              setEditing(undefined)
            })
          }}>
            <div className="space-y-1.5">
              <Label htmlFor="reachy-identity-role">Role</Label>
              <Select value={permissions.role} onValueChange={(role: ReachyIdentityPermissions["role"]) =>
                setPermissions(current => ({ ...current, role }))}>
                <SelectTrigger id="reachy-identity-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Household member</SelectItem>
                  <SelectItem value="admin">Reachy administrator</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {permissions.role === "admin" && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="reachy-identity-approver">HomeBrain administrator who approves requests</Label>
                  <Select value={validApprover ? permissions.approverId ?? "" : ""}
                    onValueChange={approverId => setPermissions(current => ({ ...current, approverId }))}>
                    <SelectTrigger id="reachy-identity-approver"><SelectValue placeholder="Choose an administrator" /></SelectTrigger>
                    <SelectContent>
                      {approvers.map(account => <SelectItem key={account.id} value={account.id}>{account.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {doorOptions.map(({ action, label }) => (
                  <div key={action} className="flex items-center justify-between gap-2">
                    <Label htmlFor={`reachy-permission-${action}`}>{label}</Label>
                    <Switch id={`reachy-permission-${action}`} checked={permissions.doorActions.includes(action)}
                      onCheckedChange={checked => setPermissions(current => ({
                        ...current,
                        doorActions: checked ? [...current.doorActions, action] : current.doorActions.filter(value => value !== action)
                      }))} />
                  </div>
                ))}
              </div>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => {
                setEditing(undefined)
                setError("")
              }}>Cancel</Button>
              <Button type="submit" disabled={saving || (permissions.role === "admin" && !validApprover)}>Save permissions</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(removing)} onOpenChange={open => { if (!open) setRemoving(undefined) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name} from Reachy?</AlertDialogTitle>
            <AlertDialogDescription>This deletes their face and voice profile and conversation memories from this Reachy.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (removing) void change(async () => {
                await removeReachyPerson(deviceId, removing.id)
                setRemoving(undefined)
              })
            }}>Remove profile</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
