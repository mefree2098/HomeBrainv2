import { expect, test, vi } from "vitest"
import api from "./api"
import {
  getReachyHousehold,
  inviteReachyPerson,
  removeReachyPerson,
  resolveReachyDoorRequest,
  updateReachyIdentityPermissions,
  type ReachyIdentityPermissions
} from "./reachyMini"

vi.mock("./api", () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    request: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} })
  }
}))

test("household status, enrollment, and permissions use the JSON API routes", async () => {
  const deviceId = "reachy unit"
  const url = "/api/reachy-mini/reachy%20unit/household"
  const { signal } = new AbortController()
  const invitation = { name: "Alex", role: "member", memoryEnabled: true } as const
  const permissions: ReachyIdentityPermissions = { role: "member", approverId: null, doorActions: [] }

  await getReachyHousehold(deviceId, signal)
  await inviteReachyPerson(deviceId, invitation)
  await updateReachyIdentityPermissions(deviceId, "alex", permissions)
  await removeReachyPerson(deviceId, "alex")
  await resolveReachyDoorRequest(deviceId, "request-id", false)

  expect(api.get).toHaveBeenCalledWith(url, { signal })
  expect(api.post).toHaveBeenCalledWith(`${url}/invitations`, invitation)
  expect(api.request).toHaveBeenCalledWith({ method: "PATCH", url: `${url}/people/alex/permissions`, data: permissions })
  expect(api.delete).toHaveBeenCalledWith(`${url}/people/alex`)
  expect(api.post).toHaveBeenCalledWith(`${url}/approval/request-id`, { approved: false })
})
