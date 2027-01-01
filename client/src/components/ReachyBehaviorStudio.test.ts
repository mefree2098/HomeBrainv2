import { expect, test, vi } from "vitest"
import { performanceActions } from "./ReachyBehaviorStudio"

vi.mock("@/api/workflows", () => ({ createWorkflow: vi.fn() }))

test("a behavior preserves order, targets only its paired robot and uses a workflow delay", () => {
  expect(performanceActions("kenzie", [
    { action: "look", value: "left" }, { action: "delay", value: "3" },
    { action: "speak", value: " Hello " }, { action: "play_move", value: "nod" }
  ])).toEqual([
    { type: "reachy_action", target: "kenzie", parameters: { action: "look", direction: "left" } },
    { type: "delay", parameters: { seconds: 3 } },
    { type: "reachy_action", target: "kenzie", parameters: { action: "speak", text: "Hello" } },
    { type: "reachy_action", target: "kenzie", parameters: { action: "play_move", move: "nod" } }
  ])
})
