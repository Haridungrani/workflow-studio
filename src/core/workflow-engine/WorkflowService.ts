import { Workflow, WorkflowNode } from "@/app/workflow-builder/types";

/**
 * Workflow CRUD Service
 * Handles all workflow and node operations
 */
export class WorkflowService {
  private baseUrl: string;

  constructor(baseUrl: string = `${process.env.NEXT_PUBLIC_BASE_PATH}/api/workflows`) {
    this.baseUrl = baseUrl;
  }

  // ==================== WORKFLOW CRUD ====================

  /**
   * Get all workflows
   */
  async getAllWorkflows(filters?: {
    status?: string;
    module?: string;
    search?: string;
  }): Promise<Workflow[]> {
    const params = new URLSearchParams();
    if (filters?.status) params.append("status", filters.status);
    if (filters?.module) params.append("module", filters.module);
    if (filters?.search) params.append("search", filters.search);

    const response = await fetch(`${this.baseUrl}?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`Failed to fetch workflows: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Get workflow by ID
   */
  async getWorkflowById(id: string): Promise<Workflow> {
    const response = await fetch(`${this.baseUrl}/${id}`);
    if (!response.ok) {
      throw new Error(`Failed to fetch workflow: ${response.statusText}`);
    }
    const workflow = await response.json();
    return this.translateEdgesToUUIDs(workflow);
  }

  /**
   * Helper: Translate Name-based edges to UUID-based edges for ReactFlow
   */
  private translateEdgesToUUIDs(workflow: Workflow): Workflow {
    if (!workflow.nodes || !workflow.edges) return workflow;

    const nameToIdMap = new Map<string, string>();
    workflow.nodes.forEach(node => {
      if (node.name && node.id) {
        nameToIdMap.set(node.name, node.id);
      }
    });

    const translatedEdges = workflow.edges.map(edge => ({
      ...edge,
      source: nameToIdMap.get(edge.source) || edge.source,
      target: nameToIdMap.get(edge.target) || edge.target
    }));

    return { ...workflow, edges: translatedEdges };
  }

  /**
   * Helper: Translate UUID-based edges back to Name-based edges for Storage
   */
  private translateEdgesToNames(workflow: Partial<Workflow>): Partial<Workflow> {
    if (!workflow.nodes || !workflow.edges) return workflow;

    const idToNameMap = new Map<string, string>();
    workflow.nodes.forEach(node => {
      if (node.name && node.id) {
        idToNameMap.set(node.id, node.name);
      }
    });

    const translatedEdges = workflow.edges.map(edge => ({
      ...edge,
      source: idToNameMap.get(edge.source) || edge.source,
      target: idToNameMap.get(edge.target) || edge.target
    }));

    return { ...workflow, edges: translatedEdges };
  }

  /**
   * Create new workflow
   */
  async createWorkflow(workflow: Partial<Workflow>): Promise<Workflow> {
    const payload = this.translateEdgesToNames(workflow);
    const response = await fetch(this.baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "admin",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`Failed to create workflow: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Update existing workflow
   */
  async updateWorkflow(id: string, workflow: Partial<Workflow>): Promise<Workflow> {
    const payload = this.translateEdgesToNames(workflow);
    const response = await fetch(`${this.baseUrl}/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "admin",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`Failed to update workflow: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Delete workflow
   */
  async deleteWorkflow(id: string): Promise<void> {
    const response = await fetch(`${this.baseUrl}/${id}`, {
      method: "DELETE",
      headers: {
        "x-user-role": "admin",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to delete workflow: ${response.statusText}`);
    }
  }

  /**
   * Publish workflow (change status to active)
   */
  async publishWorkflow(id: string): Promise<Workflow> {
    const response = await fetch(`${this.baseUrl}/${id}/publish`, {
      method: "POST",
      headers: {
        "x-user-role": "admin",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to publish workflow: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Unpublish workflow (change status to draft)
   */
  async unpublishWorkflow(id: string): Promise<Workflow> {
    const response = await fetch(`${this.baseUrl}/${id}/unpublish`, {
      method: "POST",
      headers: {
        "x-user-role": "admin",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to unpublish workflow: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Duplicate workflow
   */
  async duplicateWorkflow(id: string, newName: string): Promise<Workflow> {
    const response = await fetch(`${this.baseUrl}/${id}/duplicate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "admin",
      },
      body: JSON.stringify({ name: newName }),
    });

    if (!response.ok) {
      throw new Error(`Failed to duplicate workflow: ${response.statusText}`);
    }
    return response.json();
  }

  // ==================== NODE CRUD ====================

  /**
   * Add node to workflow
   */
  async addNode(workflowId: string, node: WorkflowNode): Promise<WorkflowNode> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/nodes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "admin",
      },
      body: JSON.stringify(node),
    });

    if (!response.ok) {
      throw new Error(`Failed to add node: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Update node in workflow
   */
  async updateNode(
    workflowId: string,
    nodeId: string,
    nodeData: Partial<WorkflowNode>
  ): Promise<WorkflowNode> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/nodes/${nodeId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "admin",
      },
      body: JSON.stringify(nodeData),
    });

    if (!response.ok) {
      throw new Error(`Failed to update node: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Delete node from workflow
   */
  async deleteNode(workflowId: string, nodeId: string): Promise<void> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/nodes/${nodeId}`, {
      method: "DELETE",
      headers: {
        "x-user-role": "admin",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to delete node: ${response.statusText}`);
    }
  }

  /**
   * Update node position
   */
  async updateNodePosition(
    workflowId: string,
    nodeId: string,
    position: { x: number; y: number }
  ): Promise<void> {
    const response = await fetch(
      `${this.baseUrl}/${workflowId}/nodes/${nodeId}/position`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": "admin",
        },
        body: JSON.stringify(position),
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to update node position: ${response.statusText}`);
    }
  }

  // ==================== EDGE CRUD ====================

  /**
   * Add edge to workflow
   */
  async addEdge(
    workflowId: string,
    edge: { id: string; source: string; target: string; label?: string }
  ): Promise<any> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/edges`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "admin",
      },
      body: JSON.stringify(edge),
    });

    if (!response.ok) {
      throw new Error(`Failed to add edge: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Delete edge from workflow
   */
  async deleteEdge(workflowId: string, edgeId: string): Promise<void> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/edges/${edgeId}`, {
      method: "DELETE",
      headers: {
        "x-user-role": "admin",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to delete edge: ${response.statusText}`);
    }
  }

  // ==================== VALIDATION ====================

  /**
   * Validate workflow structure
   */
  async validateWorkflow(workflowId: string): Promise<{
    isValid: boolean;
    errors: string[];
    warnings: string[];
  }> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/validate`, {
      method: "POST",
    });

    if (!response.ok) {
      throw new Error(`Failed to validate workflow: ${response.statusText}`);
    }
    return response.json();
  }

  // ==================== EXPORT / IMPORT ====================

  /**
   * Export workflow as JSON
   */
  async exportWorkflow(workflowId: string): Promise<Workflow> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/export`);

    if (!response.ok) {
      throw new Error(`Failed to export workflow: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Import workflow from JSON
   */
  async importWorkflow(workflowData: Workflow): Promise<Workflow> {
    const response = await fetch(`${this.baseUrl}/import`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(workflowData),
    });

    if (!response.ok) {
      throw new Error(`Failed to import workflow: ${response.statusText}`);
    }
    return response.json();
  }

  // ==================== VERSIONING ====================

  /**
   * Get workflow versions
   */
  async getWorkflowVersions(workflowId: string): Promise<any[]> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/versions`);

    if (!response.ok) {
      throw new Error(`Failed to fetch versions: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Create new version of workflow
   */
  async createVersion(workflowId: string, versionNote: string): Promise<any> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/versions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ note: versionNote }),
    });

    if (!response.ok) {
      throw new Error(`Failed to create version: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Restore workflow to specific version
   */
  async restoreVersion(workflowId: string, versionId: string): Promise<Workflow> {
    const response = await fetch(
      `${this.baseUrl}/${workflowId}/versions/${versionId}/restore`,
      {
        method: "POST",
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to restore version: ${response.statusText}`);
    }
    return response.json();
  }

  // ==================== ANALYTICS ====================

  /**
   * Get workflow execution statistics
   */
  async getWorkflowStats(workflowId: string): Promise<{
    totalExecutions: number;
    successfulExecutions: number;
    failedExecutions: number;
    averageExecutionTime: number;
    lastExecuted: Date;
  }> {
    const response = await fetch(`${this.baseUrl}/${workflowId}/stats`);

    if (!response.ok) {
      throw new Error(`Failed to fetch stats: ${response.statusText}`);
    }
    return response.json();
  }
}

// Create singleton instance
export const workflowService = new WorkflowService();
