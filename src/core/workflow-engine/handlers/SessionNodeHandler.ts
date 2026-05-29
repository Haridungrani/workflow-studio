import { WorkflowNode, SessionNodeData, Workflow } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

interface SessionData {
  sessionId: string;
  workflowId?: string;
  workflowName?: string;
  userId?: string;
  userName?: string;
  startTime: string;
  lastUpdated: string;
  status: "active" | "paused" | "completed" | "expired";
  currentNodeId?: string;
  variables: Record<string, any>;
  customData?: Record<string, any>;
  timeoutMinutes?: number;
}

export class SessionNodeHandler extends BaseNodeHandler {
  private workflow: Workflow | null = null;

  setWorkflow(workflow: Workflow): void {
    this.workflow = workflow;
  }

  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    const data = node.data as SessionNodeData || {} as SessionNodeData;

    if (!data.action) {
      return { isValid: false, error: "Session action is required" };
    }

    const validActions = ["start", "save", "update", "resume", "end", "check_timeout"];
    if (!validActions.includes(data.action)) {
      return { isValid: false, error: `Invalid action. Must be one of: ${validActions.join(", ")}` };
    }

    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as SessionNodeData || {} as SessionNodeData;

    console.log(`[SessionNodeHandler] EXECUTE called for node ${node.id}, action: ${data.action}`);

    // If we have user input, store it and continue
    if (userInput !== undefined) {
      console.log(`[SessionNodeHandler] Processing user input:`, userInput);
      context.setVariable(`${node.id}_response`, userInput);
      context.addToHistory(node.id, node.type, userInput);
      return this.success(undefined, undefined, false);
    }

    // Default action is "start" if not specified
    const action = data.action || "start";

    // Execute based on action type
    switch (action) {
      case "start":
        return await this.handleSessionStart(node, data, context);
      case "save":
      case "update":
        return await this.handleSessionSave(node, data, context);
      case "resume":
        return await this.handleSessionResume(node, data, context);
      case "end":
        return await this.handleSessionEnd(node, data, context);
      case "check_timeout":
        return await this.handleTimeoutCheck(node, data, context);
      default:
        return this.success(
          this.createMessage(`Unknown session action: ${action}`, []),
          undefined,
          false
        );
    }
  }

  /**
   * Handle session start - generate new session ID and initialize session data
   */
  private async handleSessionStart(
    node: WorkflowNode,
    data: SessionNodeData,
    context: ExecutionContext
  ): Promise<NodeResult> {
    console.log(`[SessionNodeHandler] Starting new session`);

    // Generate unique session ID
    const sessionId = this.generateSessionId(context);
    const startTime = new Date().toISOString();

    // Get metadata — fall back to live NextAuth session injected into context
    const metadata = data.metadata || {};
    const liveSession = context.getVariable("session") as any;
    const workflowId = metadata.workflowId || (this.workflow?.id);
    const workflowName = metadata.workflowName || (this.workflow?.name);
    const userId = metadata.userId || liveSession?.user?.id || liveSession?.user?.investorId || undefined;
    const userName = metadata.userName || liveSession?.user?.name || liveSession?.user?.email || undefined;

    // Collect existing context variables to persist (skip internal _ vars)
    const allVars = context.getAllVariables();
    const savedVars: Record<string, any> = {};
    for (const [key, value] of Object.entries(allVars)) {
      if (!key.startsWith("_")) {
        savedVars[key] = value;
      }
    }

    // Build session data
    const sessionData: SessionData = {
      sessionId,
      workflowId,
      workflowName,
      userId,
      userName,
      startTime,
      lastUpdated: startTime,
      status: "active",
      currentNodeId: context.currentNodeId || node.id,
      variables: savedVars,
      customData: data.saveData?.customData,
      timeoutMinutes: data.timeoutMinutes || 60,
    };

    // Store session ID in variable if specified
    if (data.saveSessionIdAs) {
      context.setVariable(data.saveSessionIdAs, sessionId);
      console.log(`[SessionNodeHandler] Saved session ID to variable "${data.saveSessionIdAs}": ${sessionId}`);
    }

    // Store session data
    context.setVariable("_sessionData", sessionData);
    context.setVariable("_sessionId", sessionId);

    // Handle guest vs logged-in user
    if (data.guestHandling?.enabled) {
      const userType = userId ? "logged_in" : "guest";
      if (data.guestHandling.saveUserTypeAs) {
        context.setVariable(data.guestHandling.saveUserTypeAs, userType);
      }
      console.log(`[SessionNodeHandler] User type: ${userType}`);
    }

    // Track journey
    context.trackJourneyStep(`Session Started: ${sessionId.substring(0, 8)}...`);

    // If API is enabled, save to backend
    if (data.apiConfig?.enabled && data.apiConfig.saveEndpoint) {
      await this.saveSessionToApi(sessionData, data.apiConfig.saveEndpoint, data.apiConfig.headers, context);
    }

    // Create optional message
    const message = data.message
      ? this.createMessage(this.evaluateTemplate(data.message, context), [])
      : undefined;

    return this.success(message, undefined, false);
  }

  /**
   * Handle session save - save current state to session
   */
  private async handleSessionSave(
    node: WorkflowNode,
    data: SessionNodeData,
    context: ExecutionContext
  ): Promise<NodeResult> {
    console.log(`[SessionNodeHandler] Saving session state`);

    // Get existing session data
    let sessionData = context.getVariable("_sessionData") as SessionData | undefined;

    if (!sessionData || !sessionData.sessionId) {
      // No active session, create a new one
      return await this.handleSessionStart(node, data, context);
    }

    // Update session data
    sessionData.lastUpdated = new Date().toISOString();
    sessionData.status = "paused";
    // Use the actual last executed node from context, not the session node itself
    sessionData.currentNodeId = context.currentNodeId || node.id;

    // Always collect variables to save
    const includeVars = data.saveData?.includeVariables;
    if (includeVars && includeVars.length > 0) {
      sessionData.variables = {};
      for (const varName of includeVars) {
        sessionData.variables[varName] = context.getVariable(varName);
      }
    } else {
      const allVars = context.getAllVariables();
      sessionData.variables = {};
      for (const [key, value] of Object.entries(allVars)) {
        if (!key.startsWith("_")) {
          sessionData.variables[key] = value;
        }
      }
    }

    // Add custom data if configured
    if (data.saveData?.customData) {
      const customData = this.evaluateObject(data.saveData.customData, context);
      sessionData.customData = { ...sessionData.customData, ...customData };
    }

    // Re-evaluate userId — prefer node-level metadata, then fall back to live NextAuth session
    const metadata = data.metadata || {};
    if (metadata.userId) {
      const newUserId = context.evaluateExpression(metadata.userId);
      if (newUserId) {
        sessionData.userId = String(newUserId);
        console.log(`[SessionNodeHandler] Updated session userId from metadata: ${sessionData.userId}`);
      }
    } else {
      // Pick up investor ID from the live NextAuth session (e.g. after registration/login)
      const liveSession = context.getVariable("session") as any;
      const liveUserId = liveSession?.user?.id || liveSession?.user?.investorId;
      if (liveUserId) {
        sessionData.userId = String(liveUserId);
        console.log(`[SessionNodeHandler] Updated session userId from live session: ${sessionData.userId}`);
      }
    }

    // Update stored session data
    context.setVariable("_sessionData", sessionData);

    // Track journey
    context.trackJourneyStep(`Session Saved: ${sessionData.sessionId.substring(0, 8)}...`);

    // If API is enabled, update backend (fall back to saveEndpoint if updateEndpoint not set)
    if (data.apiConfig?.enabled) {
      const endpoint = data.apiConfig.updateEndpoint || data.apiConfig.saveEndpoint;
      if (endpoint) {
        await this.updateSessionInApi(sessionData, endpoint, data.apiConfig.headers, context);
      }
    }

    // Create optional message
    const message = data.message
      ? this.createMessage(this.evaluateTemplate(data.message, context), [])
      : undefined;

    return this.success(message, undefined, false);
  }

  /**
   * Handle session resume - load and restore session state
   */
  private async handleSessionResume(
    node: WorkflowNode,
    data: SessionNodeData,
    context: ExecutionContext
  ): Promise<NodeResult> {
    console.log(`[SessionNodeHandler] Resuming session...`);

    // Get session ID — check data config, then internal _sessionId, then saveSessionIdAs variable
    const sessionId = data.sessionId
      ? context.evaluateExpression(data.sessionId)
      : context.getVariable("_sessionId") || context.getVariable("kyaSessionId");

    if (!sessionId) {
      const errorMsg = "No session ID found to resume. Please start a new session.";
      console.error(`[SessionNodeHandler] Resume failed: ${errorMsg}`);
      return this.success(this.createMessage(errorMsg, []), undefined, false);
    }

    console.log(`[SessionNodeHandler] Resuming session with ID: ${sessionId}`);

    // Try to load session from API if enabled
    let sessionData: SessionData | undefined;

    if (data.apiConfig?.enabled && data.apiConfig.loadEndpoint) {
      sessionData = await this.loadSessionFromApi(sessionId, data.apiConfig.loadEndpoint, data.apiConfig.headers, context);
    }

    // If no API or API failed, try to load from context
    if (!sessionData) {
      sessionData = context.getVariable("_sessionData") as SessionData | undefined;
    }

    if (!sessionData || sessionData.sessionId !== sessionId) {
      const errorMsg = `Session not found: ${sessionId.substring(0, 8)}... Please start a new session.`;
      return this.success(this.createMessage(errorMsg, []), undefined, false);
    }

    // Check for timeout - ONLY if NOT already paused (Resume deliberately resets the timer)
    const isPaused = sessionData.status === "paused";
    if (!isPaused && (data.timeoutMinutes || sessionData.timeoutMinutes)) {
      const timeoutMinutes = data.timeoutMinutes || sessionData.timeoutMinutes || 30;
      const lastUpdated = new Date(sessionData.lastUpdated);
      const now = new Date();
      const elapsedMinutes = (now.getTime() - lastUpdated.getTime()) / (1000 * 60);

      if (elapsedMinutes > timeoutMinutes) {
        sessionData.status = "expired";
        const errorMsg = `Session has expired. Please start a new session.`;
        return this.success(this.createMessage(errorMsg, []), undefined, false);
      }
    }

    // Restore session data
    sessionData.status = "active";
    sessionData.lastUpdated = new Date().toISOString();

    // Restore variables
    if (sessionData.variables) {
      for (const [key, value] of Object.entries(sessionData.variables)) {
        context.setVariable(key, value);
      }
    }

    // Restore custom data
    if (sessionData.customData && data.resumeConfig?.saveAs) {
      context.setVariable(data.resumeConfig.saveAs, sessionData.customData);
    }

    // Update stored session data
    context.setVariable("_sessionData", sessionData);
    context.setVariable("_sessionId", sessionData.sessionId);

    // If resume to specific node is enabled
    if (data.resumeConfig?.restorePosition && sessionData.currentNodeId) {
      // Store the node to resume to
      const resumeNodeVar = data.resumeConfig.resumeNodeVariable || "_resumeNodeId";
      context.setVariable(resumeNodeVar, sessionData.currentNodeId);
      console.log(`[SessionNodeHandler] Will resume to node: ${sessionData.currentNodeId}`);
    }

    // Track journey
    context.trackJourneyStep(`Session Resumed: ${sessionData.sessionId.substring(0, 8)}...`);

    // Create message
    const messageText = data.resumeConfig?.resumeMessage || data.message || "Session resumed successfully.";
    const message = this.createMessage(this.evaluateTemplate(messageText, context), []);

    // Determine next node for jump
    let nextNodeId: string | undefined = undefined;
    if (data.resumeConfig?.restorePosition && sessionData.currentNodeId) {
      nextNodeId = sessionData.currentNodeId;
    }

    return this.success(message, nextNodeId, false);
  }

  /**
   * Handle session end - mark session as completed
   */
  private async handleSessionEnd(
    node: WorkflowNode,
    data: SessionNodeData,
    context: ExecutionContext
  ): Promise<NodeResult> {
    console.log(`[SessionNodeHandler] Ending session`);

    // Get existing session data
    const sessionData = context.getVariable("_sessionData") as SessionData | undefined;

    if (sessionData) {
      sessionData.status = "completed";
      sessionData.lastUpdated = new Date().toISOString();
      sessionData.currentNodeId = context.currentNodeId || node.id;

      // Save final variables
      const allVars = context.getAllVariables();
      sessionData.variables = {};
      for (const [key, value] of Object.entries(allVars)) {
        if (!key.startsWith("_")) {
          sessionData.variables[key] = value;
        }
      }

      // Update metadata
      if (data.metadata) {
        if (data.metadata.endTime) {
          sessionData.customData = sessionData.customData || {};
          (sessionData.customData as any).endTime = data.metadata.endTime;
        }
      }

      // Update stored session data
      context.setVariable("_sessionData", sessionData);

      // Track journey
      context.trackJourneyStep(`Session Ended: ${sessionData.sessionId.substring(0, 8)}...`);

      // If API is enabled, update backend (fall back to saveEndpoint if updateEndpoint not set)
      if (data.apiConfig?.enabled) {
        const endpoint = data.apiConfig.updateEndpoint || data.apiConfig.saveEndpoint;
        if (endpoint) {
          await this.updateSessionInApi(sessionData, endpoint, data.apiConfig.headers, context);
        }
      }
    }

    // Clear session from context
    context.setVariable("_sessionId", undefined);

    // Create optional message
    const message = data.message
      ? this.createMessage(this.evaluateTemplate(data.message, context), [])
      : undefined;

    return this.success(message, undefined, false);
  }

  /**
   * Handle timeout check - check if session has expired
   */
  private async handleTimeoutCheck(
    node: WorkflowNode,
    data: SessionNodeData,
    context: ExecutionContext
  ): Promise<NodeResult> {
    console.log(`[SessionNodeHandler] Checking session timeout`);

    // Get session data
    const sessionData = context.getVariable("_sessionData") as SessionData | undefined;

    if (!sessionData) {
      // No session to check, continue normally
      return this.success(undefined, undefined, false);
    }

    // Check timeout
    const timeoutMinutes = data.timeoutMinutes || sessionData.timeoutMinutes || 30;
    const lastUpdated = new Date(sessionData.lastUpdated);
    const now = new Date();
    const elapsedMinutes = (now.getTime() - lastUpdated.getTime()) / (1000 * 60);

    if (elapsedMinutes > timeoutMinutes) {
      sessionData.status = "expired";
      context.setVariable("_sessionData", sessionData);
      context.setVariable("_sessionExpired", true);

      // Track journey
      context.trackJourneyStep(`Session Expired: ${sessionData.sessionId.substring(0, 8)}...`);

      const errorMsg = `Session has expired after ${timeoutMinutes} minutes. Please start a new session.`;
      return this.success(this.createMessage(errorMsg, []), undefined, false);
    }

    // Session still valid
    context.setVariable("_sessionExpired", false);
    console.log(`[SessionNodeHandler] Session valid: ${elapsedMinutes.toFixed(1)} / ${timeoutMinutes} minutes elapsed`);

    return this.success(undefined, undefined, false);
  }

  /**
   * Generate unique session ID
   */
  private generateSessionId(context: ExecutionContext): string {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 9);
    const userId = context.getVariable("userId") || "guest";
    return `sess_${userId}_${timestamp}_${random}`;
  }

  /**
   * Evaluate template string with variables
   */
  private evaluateTemplate(template: string, context: ExecutionContext): string {
    return context.evaluateExpression(template);
  }

  /**
   * Evaluate object with variable substitution
   */
  private evaluateObject(obj: any, context: ExecutionContext): any {
    if (typeof obj === "string") {
      return context.evaluateExpression(obj);
    }
    if (Array.isArray(obj)) {
      return obj.map(item => this.evaluateObject(item, context));
    }
    if (obj && typeof obj === "object") {
      const result: any = {};
      for (const [key, value] of Object.entries(obj)) {
        result[key] = this.evaluateObject(value, context);
      }
      return result;
    }
    return obj;
  }

  /**
   * Build the DB-shaped payload the /api/kya/session route expects
   */
  private buildApiPayload(sessionData: SessionData, context: ExecutionContext): Record<string, any> {
    // investor_id: prefer sessionData.userId, then check context variables.
    // The session object is captured at executor construction time and is stale after login/registration,
    // so we must also probe the workflow context for the investor ID.
    const userProfile = context.getVariable("UserProfile") as any;
    const regResponse  = context.getVariable("registrationResponse") as any;

    const rawUserId = sessionData.userId
      || context.getVariable("investor_id")
      || context.getVariable("userId")
      // Registration API returns { data: [{ id: <investor_id>, ... }] }
      || userProfile?.data?.[0]?.id
      || userProfile?.id
      || regResponse?.data?.[0]?.id
      || regResponse?.id;

    const investor_id = rawUserId ? (parseInt(String(rawUserId), 10) || null) : null;

    // user_mode: if we have an investor_id the user is now logged in — always send "logged_in".
    // Fall back to stored userMode or "guest" only when investor_id is absent.
    const user_mode = investor_id
      ? "logged_in"
      : (context.getVariable("userMode") || "guest");

    // kya_category comes from the selectedParams context variable (set after approval param checkbox)
    const selectedParams = context.getVariable("selectedParams");
    const kya_category = selectedParams
      ? (Array.isArray(selectedParams) ? selectedParams.join(", ") : String(selectedParams))
      : null;

    return {
      sessionId:        sessionData.sessionId,       // route destructures as session_id
      investor_id,
      user_mode,
      kya_category,
      status:           sessionData.status,
      current_node_id:  sessionData.currentNodeId,
      variables:        sessionData.variables || {},
      timeout_minutes:  sessionData.timeoutMinutes ?? 60,
    };
  }

  /**
   * Save session to API endpoint
   */
  private async saveSessionToApi(
    sessionData: SessionData,
    endpoint: string,
    headers: Record<string, string> = {},
    context: ExecutionContext
  ): Promise<void> {
    try {
      const payload = this.buildApiPayload(sessionData, context);
      console.log(`[SessionNodeHandler] Saving session to API: ${endpoint}`, payload);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        const result = await response.json();
        if (result && result.user_mode) {
          context.setVariable("userMode", result.user_mode);
          console.log(`[SessionNodeHandler] Captured user_mode from API: ${result.user_mode}`);
        }
      } else {
        console.error(`[SessionNodeHandler] Failed to save session: ${response.statusText}`);
      }
    } catch (error) {
      console.error(`[SessionNodeHandler] Error saving session to API:`, error);
    }
  }

  /**
   * Update session in API endpoint
   */
  private async updateSessionInApi(
    sessionData: SessionData,
    endpoint: string,
    headers: Record<string, string> = {},
    context: ExecutionContext
  ): Promise<void> {
    try {
      const payload = this.buildApiPayload(sessionData, context);
      console.log(`[SessionNodeHandler] Updating session in API: ${endpoint}`, payload);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        const result = await response.json();
        if (result && result.user_mode) {
          context.setVariable("userMode", result.user_mode);
          console.log(`[SessionNodeHandler] Captured user_mode from API Update: ${result.user_mode}`);
        }
      } else {
        console.error(`[SessionNodeHandler] Failed to update session: ${response.statusText}`);
      }
    } catch (error) {
      console.error(`[SessionNodeHandler] Error updating session in API:`, error);
    }
  }

  /**
   * Load session from API endpoint
   */
  private async loadSessionFromApi(
    sessionId: string,
    endpoint: string,
    headers: Record<string, string> = {},
    context: ExecutionContext
  ): Promise<SessionData | undefined> {
    try {
      console.log(`[SessionNodeHandler] Loading session from API: ${endpoint}?session_id=${sessionId}`);
      const url = `${endpoint}?session_id=${encodeURIComponent(sessionId)}`;
      const response = await fetch(url, { headers });
      if (!response.ok) {
        console.warn(`[SessionNodeHandler] Session not found or expired: ${response.status}`);
        return undefined;
      }
      const data = await response.json();
      
      // Support for wrapped response format: { "session": { ... } }
      let rawSession = (data && data.session && typeof data.session === 'object')
        ? data.session
        : data;

      if (!rawSession || typeof rawSession !== 'object') {
        return undefined;
      }

      // Map snake_case DB fields to camelCase SessionData interface
      const sessionData: SessionData = {
        sessionId:      rawSession.session_id      || rawSession.sessionId,
        userId:         String(rawSession.investor_id || rawSession.userId || ""),
        currentNodeId:  rawSession.current_node_id || rawSession.currentNodeId,
        timeoutMinutes: rawSession.timeout_minutes || rawSession.timeoutMinutes,
        startTime:      rawSession.created_at      || rawSession.startTime || new Date().toISOString(),
        lastUpdated:    rawSession.updated_at      || rawSession.lastUpdated || new Date().toISOString(),
        status:         rawSession.status          || "paused",
        variables:      rawSession.variables       || {},
        workflowId:     rawSession.workflow_id     || rawSession.workflowId,
        workflowName:   rawSession.workflow_name   || rawSession.workflowName,
      };

      console.log(`[SessionNodeHandler] Successfully mapped session: ${sessionData.sessionId}`, sessionData);
      return sessionData;
    } catch (error) {
      console.error(`[SessionNodeHandler] Error loading session from API:`, error);
      return undefined;
    }
  }
}
