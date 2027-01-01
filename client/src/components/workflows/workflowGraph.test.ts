import { expect, test } from "vitest";
import { buildGraph } from "./workflowGraph";

test("maps advanced actions to server graph kinds while retaining the execution data", () => {
  const graph = buildGraph("manual", [
    { type: "repeat", parameters: { count: 3 } },
    { type: "workflow_control", target: "other" },
    { type: "variable_control" },
    { type: "isy_network_resource" },
    { type: "http_request" }
  ]);
  expect(graph.nodes.map(node => node.type)).toEqual([
    "trigger", "delay", "device_action", "device_action", "notification", "notification"
  ]);
  expect(graph.nodes[1].data).toMatchObject({ actionType: "repeat", parameters: { count: 3 } });
  expect(graph.nodes[2].data).toMatchObject({ actionType: "workflow_control", target: "other" });
  expect(graph.edges.map(edge => [edge.source, edge.target])).toEqual(
    graph.nodes.slice(1).map((node, index) => [graph.nodes[index].id, node.id])
  );
});
