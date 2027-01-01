import type { WorkflowAction, WorkflowTriggerType, WorkflowGraphNode, WorkflowGraphEdge } from "@/api/workflows";

// Keep graph node kinds aligned with nodeTypeForAction in workflowService.
const workflowNodeType: Record<WorkflowAction["type"], WorkflowGraphNode["type"]> = {
  device_control: "device_action",
  reachy_action: "device_action",
  scene_activate: "scene_action",
  workflow_control: "device_action",
  variable_control: "device_action",
  notification: "notification",
  alexa_speak: "notification",
  isy_network_resource: "notification",
  http_request: "notification",
  delay: "delay",
  repeat: "delay",
  condition: "condition"
};

export function buildGraph(triggerType: WorkflowTriggerType, actions: WorkflowAction[]) {
  const nodes: WorkflowGraphNode[] = [
    {
      id: "trigger-1",
      type: "trigger",
      label: `Trigger: ${triggerType}`,
      data: { triggerType },
      position: { x: 60, y: 48 }
    }
  ];
  const edges: WorkflowGraphEdge[] = [];
  let previous = "trigger-1";
  actions.forEach((action, index) => {
    const id = `action-${index + 1}`;
    nodes.push({
      id,
      type: workflowNodeType[action.type],
      label: `${index + 1}. ${action.type.replace(/_/g, " ")}`,
      data: {
        actionType: action.type,
        target: action.target,
        parameters: action.parameters || {}
      },
      position: { x: 60, y: 160 + index * 120 }
    });
    edges.push({
      id: `edge-${previous}-${id}`,
      source: previous,
      target: id,
      label: ""
    });
    previous = id;
  });
  return { nodes, edges };
}
