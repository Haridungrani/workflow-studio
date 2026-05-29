import { Workflow } from "@/app/workflow-builder/types";

export class WorkflowLoader {
  private workflowCache: Map<string, Workflow> = new Map();

  /**
   * Load workflow — reads directly from JSON file on server, uses HTTP on client.
   * Direct file read avoids intermittent failures from HTTP self-calls during compilation.
   */
  async loadWorkflow(workflowId: string, userType: string = 'anonymous'): Promise<Workflow | null> {
    // Check cache first
    if (this.workflowCache.has(workflowId)) {
      return this.workflowCache.get(workflowId)!;
    }

    try {
      let workflow: Workflow;

      if (typeof window === 'undefined') {
        // Server-side: read JSON file directly — no HTTP round-trip, no compilation timing issues
        const { promises: fs } = await import('fs');
        const path = await import('path');
        const filePath = path.join(process.cwd(), 'public', 'workflows', `${workflowId}.json`);
        const content = await fs.readFile(filePath, 'utf-8');
        workflow = JSON.parse(content);
      } else {
        // Client-side: use relative HTTP fetch
        const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
        const response = await fetch(
          `${basePath}/api/workflowsifp/${workflowId}?userType=${userType}`,
        );
        if (!response.ok) {
          console.error(`Workflow not found or access denied: ${workflowId}`);
          return null;
        }
        workflow = await response.json();
      }

      // Basic sanity check — only reject if truly unusable
      if (!workflow || !workflow.id || !workflow.nodes) {
        console.error(`[WorkflowLoader] Invalid workflow response for: ${workflowId}`);
        return null;
      }

      // Log structural warnings but don't block loading
      const validation = this.validateWorkflow(workflow);
      if (!validation.isValid) {
        console.warn(`[WorkflowLoader] Workflow "${workflowId}" has structural warnings:`, validation.errors);
      }

      // Cache the workflow
      this.workflowCache.set(workflowId, workflow);

      return workflow;
    } catch (error) {
      console.error("Error loading workflow:", error);
      return null;
    }
  }

  /**
   * Load workflow from JSON string
   */
  loadWorkflowFromJSON(jsonString: string): Workflow | null {
    try {
      const workflow: Workflow = JSON.parse(jsonString);

      if (!workflow || !workflow.id || !workflow.nodes) {
        console.error("[WorkflowLoader] Invalid workflow JSON structure");
        return null;
      }

      const validation = this.validateWorkflow(workflow);
      if (!validation.isValid) {
        console.warn("[WorkflowLoader] Workflow has structural warnings:", validation.errors);
      }

      return workflow;
    } catch (error) {
      console.error("Error parsing workflow JSON:", error);
      return null;
    }
  }

  /**
   * Validate workflow structure
   */
  validateWorkflow(workflow: Workflow): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    // Check required fields
    if (!workflow.id) errors.push("Workflow ID is required");
    if (!workflow.name) errors.push("Workflow name is required");
    if (!workflow.nodes || workflow.nodes.length === 0) {
      errors.push("Workflow must have at least one node");
    }
    if (!workflow.edges) errors.push("Workflow edges are required");

    // Check for trigger node
    const hasTrigger = workflow.nodes.some((node) => node.type === "trigger");
    if (!hasTrigger) errors.push("Workflow must have a trigger node");

    // Check for end node
    const hasEnd = workflow.nodes.some((node) => node.type === "end");
    if (!hasEnd) errors.push("Workflow must have at least one end node");

    // Validate node connections
    // IMPORTANT: Edges use node names, not IDs
    const nodeIds = new Set(workflow.nodes.map((n) => n.id));
    const nodeNames = new Set(workflow.nodes.map((n) => n.name).filter(Boolean));

    workflow.edges.forEach((edge) => {
      // Check if edge references exist by either ID or name
      const sourceExists = nodeIds.has(edge.source) || nodeNames.has(edge.source);
      const targetExists = nodeIds.has(edge.target) || nodeNames.has(edge.target);

      if (!sourceExists) {
        errors.push(`Edge references non-existent source node: ${edge.source}`);
      }
      if (!targetExists) {
        errors.push(`Edge references non-existent target node: ${edge.target}`);
      }
    });

    // Check for orphan nodes (except trigger and end) — only when edges exist
    if (workflow.edges.length > 0) {
      workflow.nodes.forEach((node) => {
        if (node.type === "trigger") return; // Trigger can have no incoming edges
        if (node.type === "end") return; // End can have no outgoing edges

        // Check using both ID and name since edges might use either
        const hasIncoming = workflow.edges.some(
          (e) => e.target === node.id || e.target === node.name
        );
        const hasOutgoing = workflow.edges.some(
          (e) => e.source === node.id || e.source === node.name
        );

        if (!hasIncoming && !hasOutgoing) {
          errors.push(`Orphan node detected: ${node.name || node.id}`);
        }
      });
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  /**
   * Clear cache
   */
  clearCache(): void {
    this.workflowCache.clear();
  }

  /**
   * Get cached workflow
   */
  getCachedWorkflow(workflowId: string): Workflow | undefined {
    return this.workflowCache.get(workflowId);
  }
}
