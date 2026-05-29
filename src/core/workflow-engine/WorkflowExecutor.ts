import { Workflow, WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "./ExecutionContext";
import { Session } from "next-auth";
import SecurityService from "@/core/services/SecurityService";

const _weSecurity = new SecurityService();

function _rehydrateSession(session: Session): any {
  const ep = (session.user as any)?.encryptedPayload;
  if (!ep) return session;
  try {
    const raw = _weSecurity.decrypt(ep as string);
    const payload: any = typeof raw === 'object' ? raw : JSON.parse(raw as string);
    // Also decrypt nested userData so {{session.user.userData.field}} works
    if (typeof payload.userData === 'string') {
      try {
        const ud = _weSecurity.decrypt(payload.userData);
        payload.userData = typeof ud === 'object' ? ud : JSON.parse(ud as string);
      } catch { /* keep as-is */ }
    }
    return { ...session, user: { ...session.user, ...payload } };
  } catch {
    return session;
  }
}

// Import handlers
import { BaseNodeHandler } from "./handlers/BaseNodeHandler";
import { TriggerNodeHandler } from "./handlers/TriggerNodeHandler";
import { MessageNodeHandler } from "./handlers/MessageNodeHandler";
import { ButtonNodeHandler } from "./handlers/ButtonNodeHandler";
import { QuestionNodeHandler } from "./handlers/QuestionNodeHandler";
import { ConditionNodeHandler } from "./handlers/ConditionNodeHandler";
import { EndNodeHandler } from "./handlers/EndNodeHandler";
import { APICallNodeHandler } from "./handlers/APICallNodeHandler";
import { DisplayDataNodeHandler } from "./handlers/DisplayDataNodeHandler";
import { UINodeHandler } from "./handlers/UINodeHandler";
import { FileUploadNodeHandler } from "./handlers/FileUploadNodeHandler";
import { DropdownNodeHandler } from "./handlers/DropdownNodeHandler";
import { VariableTransferNodeHandler } from "./handlers/VariableTransferNodeHandler";
import { AuthenticationNodeHandler } from "./handlers/AuthenticationNodeHandler";
import { SubflowNodeHandler } from "./handlers/SubflowNodeHandler";
import { SessionNodeHandler } from "./handlers/SessionNodeHandler";
import { CheckboxRadioNodeHandler } from "./handlers/CheckboxRadioNodeHandler";
import { AIAssistantNodeHandler } from "./handlers/AIAssistantNodeHandler";
import { CustomCodeNodeHandler } from "./handlers/CustomCodeNodeHandler";

export class WorkflowExecutor {
  private workflow: Workflow;
  private context: ExecutionContext;
  private handlers: Map<string, BaseNodeHandler> = new Map();
  private currentNode: WorkflowNode | null = null;
  private currubtSideButtonsNodeId: string | null = null; // Track the current node ID for side-buttons routing
  private lastUserAction: string | null = null; // Store the last user action for edge routing
  private messageIdCounter = 0; // Ensure unique message IDs within this executor

  constructor(
    workflow: Workflow,
    session?: Session,
    sessionId?: string | number,
    sessionStatus?: string,
    departmentId?: string | number,
    platform?: string,
  ) {
    this.workflow = workflow;
    this.context = new ExecutionContext(
      session,
      sessionId,
      sessionStatus,
      undefined,
      departmentId,
    );
    this.context.workflowName = workflow.name;

    // Inject session into variables for access in nodes (e.g., {{session.user.investorId}})
    // Re-hydrate decrypted fields so workflow templates can access them by name
    if (session) {
      this.context.setVariable("session", _rehydrateSession(session));
    }

    // Set current platform — used by MessageNodeHandler for showOn/platform override
    this.context.setVariable("__platform", platform ?? "web");

    // Initialize handlers
    this.initializeHandlers();

    // Set workflow on handlers that need it
    this.setWorkflowOnHandlers();
  }

  /**
   * Initialize all node handlers
   */
  private initializeHandlers(): void {
    // Core handlers
    this.handlers.set("trigger", new TriggerNodeHandler());
    this.handlers.set("message", new MessageNodeHandler());
    this.handlers.set("button_list", new ButtonNodeHandler());
    this.handlers.set("question", new QuestionNodeHandler());
    this.handlers.set("condition", new ConditionNodeHandler());
    this.handlers.set("end", new EndNodeHandler());

    // Advanced handlers
    this.handlers.set("apiCall", new APICallNodeHandler());
    this.handlers.set("displayData", new DisplayDataNodeHandler());
    this.handlers.set("ui", new UINodeHandler());
    this.handlers.set("fileUpload", new FileUploadNodeHandler());
    this.handlers.set("dropdown", new DropdownNodeHandler());
    this.handlers.set("variable_transfer", new VariableTransferNodeHandler());
    this.handlers.set("authentication", new AuthenticationNodeHandler());
    this.handlers.set("subflow", new SubflowNodeHandler());
    this.handlers.set("session", new SessionNodeHandler());
    this.handlers.set("checkbox_radio", new CheckboxRadioNodeHandler());
    this.handlers.set("aiAssistant", new AIAssistantNodeHandler());
    this.handlers.set("customCode", new CustomCodeNodeHandler());
  }

  /**
   * Set workflow reference on handlers that need it
   */
  private setWorkflowOnHandlers(): void {
    const messageHandler = this.handlers.get("message") as MessageNodeHandler;
    if (messageHandler && typeof messageHandler.setWorkflow === "function") {
      messageHandler.setWorkflow(this.workflow);
    }

    const buttonListHandler = this.handlers.get(
      "button_list",
    ) as ButtonNodeHandler;
    if (
      buttonListHandler &&
      typeof buttonListHandler.setWorkflow === "function"
    ) {
      buttonListHandler.setWorkflow(this.workflow);
    }

    const sessionHandler = this.handlers.get("session") as SessionNodeHandler;
    if (sessionHandler && typeof sessionHandler.setWorkflow === "function") {
      sessionHandler.setWorkflow(this.workflow);
    }
  }

  /**
   * Start workflow execution
   */
  async start(): Promise<any> {
    // Find trigger node
    const triggerNode = this.workflow.nodes.find(
      (n: WorkflowNode) => n.type === "trigger",
    );

    if (!triggerNode) {
      throw new Error("Workflow must have a trigger node");
    }

    // Execute from trigger
    this.currentNode = triggerNode;
    this.context.currentNodeId = triggerNode.id;

    return await this.executeCurrentNode();
  }

  /**
   * Handle user response and continue execution
   */
  async handleUserResponse(userInput: any): Promise<any> {
    // ── Side-button detection (must run BEFORE the null-currentNode check
    //    because the main flow may have advanced past the message node) ──
    const isSideButtonInput =
      typeof userInput === "string" && userInput.startsWith("side-button:");

    if (isSideButtonInput) {
      // Parse format: "side-button:<action>:<rowDataJson>"
      const afterPrefix = userInput.slice("side-button:".length);
      const colonPos = afterPrefix.indexOf(":");
      const buttonAction =
        colonPos !== -1 ? afterPrefix.slice(0, colonPos) : afterPrefix;
      const rowDataJson =
        colonPos !== -1 ? afterPrefix.slice(colonPos + 1) : "{}";
      userInput = `side-button:${buttonAction}:${rowDataJson}`;

      console.log(
        `[WorkflowExecutor] Side-button click: action=${buttonAction}, currentNode=${this.currentNode?.id}`,
      );

      // Recover the original message node that owns the side-buttons edge.
      // The MessageNodeHandler stores its ID in context when side buttons are enabled.
      const savedSideButtonNodeId = this.context.getVariable(
        "_lastSideButtonNodeId",
      ) as string | undefined;
      const sideButtonMessageNode = savedSideButtonNodeId
        ? this.getNodeById(savedSideButtonNodeId)
        : null;

      if (sideButtonMessageNode) {
        // ── Detached execution: run the side-button handler on its original
        //    message node, execute the resulting chain, then restore the main
        //    workflow position so it stays unchanged. ──
        const savedCurrentNode = this.currentNode;
        const savedCurrentNodeId = this.context.currentNodeId;

        // Temporarily point to the message node so the handler can process
        this.currentNode = sideButtonMessageNode;
        this.context.currentNodeId = sideButtonMessageNode.id;

        const handler = this.handlers.get(sideButtonMessageNode.type);
        if (!handler) {
          // Restore and fall through to normal handling
          this.currentNode = savedCurrentNode;
          this.context.currentNodeId = savedCurrentNodeId;
        } else {
          const result = await handler.execute(
            sideButtonMessageNode,
            this.context,
            userInput,
          );

          if (!result.success) {
            this.currentNode = savedCurrentNode;
            this.context.currentNodeId = savedCurrentNodeId;
            return result.message || { error: result.error };
          }

          // Collect messages from the side-button target chain
          const collectedMessages: any[] = [];
          if (result.message) {
            if (Array.isArray(result.message)) {
              collectedMessages.push(...result.message);
            } else {
              collectedMessages.push(result.message);
            }
          }

          // If the handler returned a nextNodeId, execute that chain
          // (collect messages until the chain ends or needs input, then stop).
          if (result.nextNodeId) {
            this.currentNode = this.getNodeById(result.nextNodeId);
            this.context.currentNodeId = result.nextNodeId;
            this.lastUserAction = null;
            this.context.setVariable("userAction", undefined);

            const chainResult =
              await this.executeCurrentNodeAndCollectMessages(null);

            // Flatten chain result into collectedMessages, but filter out
            // spurious "workflow completed" messages — the main workflow is
            // NOT finished just because the side-button chain ended.
            if (chainResult) {
              const chainMessages = Array.isArray(chainResult)
                ? chainResult
                : [chainResult];
              for (const msg of chainMessages) {
                if (!msg?.metadata?.workflowCompleted) {
                  collectedMessages.push(msg);
                }
              }
            }
          }

          // Check if the side-button chain stopped at a node that awaits
          // user input (e.g. a button_list with action choices). If so,
          // the executor must stay at that node so the next user click is
          // handled correctly.  Only restore the saved position when the
          // chain ran to completion without awaiting further input.
          const chainAwaitingInput = collectedMessages.some(
            (m: any) => m?.metadata?.awaitingInput === true,
          );

          if (chainAwaitingInput) {
            // Keep executor at wherever the chain stopped (this.currentNode
            // was already advanced by executeCurrentNodeAndCollectMessages).
            console.log(
              `[WorkflowExecutor] Side-button chain awaiting input. ` +
                `Executor stays at ${this.currentNode?.id} ` +
                `(was ${savedCurrentNode?.id}).`,
            );
          } else {
            // Chain completed without needing input — restore main position
            this.currentNode = savedCurrentNode;
            this.context.currentNodeId = savedCurrentNodeId;
            console.log(
              `[WorkflowExecutor] Side-button chain completed. ` +
                `Main flow restored to ${savedCurrentNode?.id}.`,
            );
          }

          // Tag every returned message so the chatbot page can distinguish
          // side-button chain output from normal workflow progression.
          for (const msg of collectedMessages) {
            if (msg && typeof msg === "object") {
              if (!msg.metadata) msg.metadata = {};
              msg.metadata.isSideButtonChain = true;
            }
          }

          return collectedMessages.length === 1
            ? collectedMessages[0]
            : collectedMessages;
        }
      } else {
        // Fallback: no saved node ID — if currentNode is the message node,
        // continue with normal handling below.
        console.warn(
          `[WorkflowExecutor] No _lastSideButtonNodeId in context, ` +
            `falling through to normal handling. currentNode=${this.currentNode?.id}`,
        );
      }
    }

    // ── Normal (non-side-button) handling ──
    if (!this.currentNode) {
      throw new Error("No current node - workflow may have ended");
    }

    // Note: Sanitization is already done in page.tsx before calling this
    // so we can use the input directly

    // Store the user action for edge routing
    // Extract action from JSON if it's a dropdown selection
    if (typeof userInput === "string" && userInput.startsWith("{")) {
      try {
        const parsed = JSON.parse(userInput);
        this.lastUserAction = parsed.value || userInput;
      } catch {
        this.lastUserAction = userInput;
      }
    } else if (!Array.isArray(userInput)) {
      // Don't set lastUserAction to array inputs (file uploads)
      // The handler will set userAction in context for edge routing
      this.lastUserAction = userInput;
    }

    // Execute current node with user input
    const handler = this.handlers.get(this.currentNode.type);
    if (!handler) {
      throw new Error(
        `No handler found for node type: ${this.currentNode.type}`,
      );
    }

    console.log("thisss", this.currentNode, userInput, this.context);

    const result = await handler.execute(
      this.currentNode,
      this.context,
      userInput,
    );
    console.log("resulrrestul", result);

    if (!result.success) {
      return result.message || { error: result.error };
    }

    // If still waiting for input, return the message
    if (result.awaitingInput) {
      return result.message;
    }

    // If result has an action, use it for edge routing
    if (result.action) {
      this.lastUserAction = result.action;
    }

    // Check if handler set userAction in context (for file uploads, etc.)
    // Only use context action if handler didn't return one (handler action takes precedence)
    const contextUserAction = this.context.getVariable("userAction");
    if (contextUserAction && !result.action) {
      this.lastUserAction = contextUserAction;
    }

    // Move to next node
    const nextNodeId =
      result.nextNodeId || this.getNextNodeId(this.currentNode.id);

    if (!nextNodeId) {
      // Workflow ended
      return result.message || this.createCompletionMessage();
    }

    this.currentNode = this.getNodeById(nextNodeId);
    this.context.currentNodeId = nextNodeId;

    // Don't clear lastUserAction yet - it will be cleared after next node executes
    // This allows the next node (button_list) to use the action for routing

    // Continue execution automatically and collect all messages
    return await this.executeCurrentNodeAndCollectMessages(result.message);
  }

  /**
   * Execute workflow directly from a specific node
   * Useful for API-based workflow execution
   *
   * @param nodeIdentifier - Node ID, name, or type to start from
   * @param inputData - Optional input data for the starting node
   * @param findByType - If true, finds first node matching the type
   * @returns Structured result with success status, data, context, and execution path
   */
  async executeDirectly(
    nodeIdentifier: string,
    inputData?: any,
    findByType: boolean = false,
  ): Promise<{
    success: boolean;
    data: {
      content: string;
      data: any;
      metadata: any;
      apiResponse: any;
      displayData: any;
      allVariables: any;
    };
    context: any;
    executionPath: string[];
    error?: string;
  }> {
    const executionPath: string[] = [];

    try {
      // Find the starting node
      let startNode: WorkflowNode | null = null;

      if (findByType) {
        // Find first node of the specified type
        startNode =
          this.workflow.nodes.find(
            (n: WorkflowNode) => n.type === nodeIdentifier,
          ) || null;
      } else {
        // Find by ID or name
        startNode = this.getNodeById(nodeIdentifier);
        if (!startNode) {
          // Try finding by name
          startNode =
            this.workflow.nodes.find(
              (n: WorkflowNode) => n.name === nodeIdentifier,
            ) || null;
        }
      }

      if (!startNode) {
        return {
          success: false,
          data: {
            content: "",
            data: null,
            metadata: {},
            apiResponse: null,
            displayData: null,
            allVariables: {},
          },
          context: this.context.getAllVariables(),
          executionPath,
          error: `Node not found: ${nodeIdentifier}${findByType ? " (by type)" : ""}`,
        };
      }

      // Set the starting node
      this.currentNode = startNode;
      this.context.currentNodeId = startNode.id;
      executionPath.push(startNode.id);

      // Execute the starting node with input data
      const handler = this.handlers.get(startNode.type);
      if (!handler) {
        return {
          success: false,
          data: {
            content: "",
            data: null,
            metadata: {},
            apiResponse: null,
            displayData: null,
            allVariables: {},
          },
          context: this.context.getAllVariables(),
          executionPath,
          error: `No handler found for node type: ${startNode.type}`,
        };
      }

      let result = await handler.execute(startNode, this.context, inputData);

      if (!result.success) {
        return {
          success: false,
          data: {
            content: "",
            data: null,
            metadata: {},
            apiResponse: null,
            displayData: null,
            allVariables: this.context.getAllVariables(),
          },
          context: this.context.getAllVariables(),
          executionPath,
          error: result.error || "Node execution failed",
        };
      }

      // Collect messages and continue execution until workflow ends or awaits input
      const messages: any[] = [];
      if (result.message) {
        if (Array.isArray(result.message)) {
          messages.push(...result.message);
        } else {
          messages.push(result.message);
        }
      }

      // If node awaits input, return current state
      if (result.awaitingInput) {
        return {
          success: true,
          data: {
            content: messages.map((m) => m.content).join("\n"),
            data: result.message,
            metadata: messages[0]?.metadata || {},
            apiResponse: this.context.getVariable("apiResponse"),
            displayData: this.context.getVariable("displayData"),
            allVariables: this.context.getAllVariables(),
          },
          context: this.context.getAllVariables(),
          executionPath,
        };
      }

      // Continue auto-execution
      if (result.action) {
        this.lastUserAction = result.action;
      }

      // Execute remaining nodes
      while (this.currentNode) {
        const nextNodeId =
          result.nextNodeId || this.getNextNodeId(this.currentNode.id);

        // Clear action after routing
        this.lastUserAction = null;
        this.context.setVariable("userAction", undefined);

        if (!nextNodeId) {
          // Workflow ended
          break;
        }

        this.currentNode = this.getNodeById(nextNodeId);
        if (!this.currentNode) break;

        this.context.currentNodeId = this.currentNode.id;
        executionPath.push(this.currentNode.id);

        // Skip inactive nodes
        if (this.currentNode.data?.active === false) {
          continue;
        }

        const nextHandler = this.handlers.get(this.currentNode.type);
        if (!nextHandler) {
          break;
        }

        result = await nextHandler.execute(this.currentNode, this.context);

        if (!result.success) {
          return {
            success: false,
            data: {
              content: messages.map((m) => m.content).join("\n"),
              data: result.message,
              metadata: {},
              apiResponse: this.context.getVariable("apiResponse"),
              displayData: this.context.getVariable("displayData"),
              allVariables: this.context.getAllVariables(),
            },
            context: this.context.getAllVariables(),
            executionPath,
            error: result.error || "Node execution failed",
          };
        }

        // Collect messages
        if (result.message) {
          if (Array.isArray(result.message)) {
            messages.push(...result.message);
          } else {
            messages.push(result.message);
          }
        }

        // If awaiting input, stop here
        if (result.awaitingInput) {
          break;
        }

        // Store action for next routing
        if (result.action) {
          this.lastUserAction = result.action;
        }
      }

      // Return final result
      return {
        success: true,
        data: {
          content: messages.map((m) => m.content).join("\n"),
          data: messages,
          metadata: messages[messages.length - 1]?.metadata || {},
          apiResponse: this.context.getVariable("apiResponse"),
          displayData: this.context.getVariable("displayData"),
          allVariables: this.context.getAllVariables(),
        },
        context: this.context.getAllVariables(),
        executionPath,
      };
    } catch (error: any) {
      return {
        success: false,
        data: {
          content: "",
          data: null,
          metadata: {},
          apiResponse: null,
          displayData: null,
          allVariables: this.context.getAllVariables(),
        },
        context: this.context.getAllVariables(),
        executionPath,
        error: error.message || "Unknown error during execution",
      };
    }
  }

  /**
   * Execute the current node
   */
  private async executeCurrentNode(): Promise<any> {
    if (!this.currentNode) {
      return this.createCompletionMessage();
    }

    // Skip inactive nodes — move to next node via default edge
    if (this.currentNode.data?.active === false) {
      console.log(
        `[WorkflowExecutor] Skipping inactive node: ${this.currentNode.id} (${this.currentNode.name})`,
      );
      const nextNodeId = this.getNextNodeId(this.currentNode.id);
      if (!nextNodeId) {
        return this.createCompletionMessage();
      }
      this.currentNode = this.getNodeById(nextNodeId);
      this.context.currentNodeId = nextNodeId;
      return await this.executeCurrentNode();
    }

    const handler = this.handlers.get(this.currentNode.type);
    if (!handler) {
      throw new Error(
        `No handler found for node type: ${this.currentNode.type}`,
      );
    }

    const result = await handler.execute(this.currentNode, this.context);

    if (!result.success) {
      return result.message || { error: result.error };
    }

    // If waiting for input, return message
    if (result.awaitingInput) {
      return result.message;
    }

    // If result has an action, use it for edge routing (e.g., "true"/"false" for conditions)
    if (result.action) {
      this.lastUserAction = result.action;
    }

    // No message or not waiting for input, continue to next node
    const nextNodeId =
      result.nextNodeId || this.getNextNodeId(this.currentNode.id);

    if (!nextNodeId) {
      return result.message || this.createCompletionMessage();
    }

    this.currentNode = this.getNodeById(nextNodeId);
    this.context.currentNodeId = nextNodeId;

    // Clear lastUserAction after moving to next node (for automatic execution)
    this.lastUserAction = null;
    this.context.setVariable("userAction", undefined);

    // Continue execution automatically and collect all messages
    return await this.executeCurrentNodeAndCollectMessages(result.message);
  }

  /**
   * Execute current node and collect all messages until we hit a node that awaits input
   */
  private async executeCurrentNodeAndCollectMessages(
    previousMessages: any = null,
  ): Promise<any> {
    // Clear lastUserAction at the start — the caller (handleUserResponse) already used it
    // for routing to the first node. Auto-executed nodes should use default edges.
    this.lastUserAction = null;
    this.context.setVariable("userAction", undefined);

    const collectedMessages: any[] = [];

    // Add any previous messages to the collection
    if (previousMessages) {
      if (Array.isArray(previousMessages)) {
        collectedMessages.push(...previousMessages);
      } else if (previousMessages) {
        collectedMessages.push(previousMessages);
      }
    }

    // Loop through nodes until we hit one that awaits input or end
    while (this.currentNode) {
      // Skip inactive nodes — move to next node via default edge
      if (this.currentNode.data?.active === false) {
        console.log(
          `[WorkflowExecutor] Skipping inactive node: ${this.currentNode.id} (${this.currentNode.name})`,
        );
        const nextNodeId = this.getNextNodeId(this.currentNode.id);
        this.lastUserAction = null;
        this.context.setVariable("userAction", undefined);
        if (!nextNodeId) {
          const returnValue =
            collectedMessages.length === 0
              ? this.createCompletionMessage()
              : collectedMessages.length === 1
                ? collectedMessages[0]
                : collectedMessages;
          return returnValue;
        }
        this.currentNode = this.getNodeById(nextNodeId);
        this.context.currentNodeId = nextNodeId;
        continue;
      }

      const handler = this.handlers.get(this.currentNode.type);
      if (!handler) {
        throw new Error(
          `No handler found for node type: ${this.currentNode.type}`,
        );
      }

      const result = await handler.execute(this.currentNode, this.context);

      if (!result.success) {
        return result.message || { error: result.error };
      }

      // Collect message if present OR if there are buttons (for button_list nodes with empty content)
      if (result.message) {
        // Inject node ID into message metadata for audit logging
        // Handle array of messages from multi-part nodes
        if (Array.isArray(result.message)) {
          for (const msg of result.message) {
            if (!msg.metadata) {
              msg.metadata = {};
            }
            msg.metadata.nodeId = this.currentNode.id;
            msg.metadata.nodeType = this.currentNode.type;
            collectedMessages.push(msg);
          }
        } else {
          // Single message (backward compatible)
          if (!result.message.metadata) {
            result.message.metadata = {};
          }
          result.message.metadata.nodeId = this.currentNode.id;
          result.message.metadata.nodeType = this.currentNode.type;
          collectedMessages.push(result.message);
        }
      } else if (result.awaitingInput) {
        // Create a placeholder message for nodes awaiting input with no message (like button_list)
        const placeholderMsg = this.createMessage("", []);
        // Inject node ID here too
        if (!placeholderMsg.metadata) {
          placeholderMsg.metadata = {};
        }
        placeholderMsg.metadata.nodeId = this.currentNode.id;
        placeholderMsg.metadata.nodeType = this.currentNode.type;
        collectedMessages.push(placeholderMsg);
      }

      // If this node awaits input, stop and return all collected messages
      if (result.awaitingInput) {
        return collectedMessages.length === 1
          ? collectedMessages[0]
          : collectedMessages;
      }

      // If result has an action, use it for edge routing (e.g., "Success", "Failure" for API calls)
      if (result.action) {
        console.log(`[WorkflowExecutor] Node ${this.currentNode.id} returned action: "${result.action}"`);
        this.lastUserAction = result.action;
      }

      // Move to next node
      const nextNodeId =
        result.nextNodeId || this.getNextNodeId(this.currentNode.id);

      // Clear lastUserAction immediately after using it for routing
      // so subsequent nodes in the auto-execution loop don't inherit it
      this.lastUserAction = null;
      this.context.setVariable("userAction", undefined);

      if (!nextNodeId) {
        // Workflow ended
        const returnValue =
          collectedMessages.length === 0
            ? this.createCompletionMessage()
            : collectedMessages.length === 1
              ? collectedMessages[0]
              : collectedMessages;

        return returnValue;
      }

      this.currentNode = this.getNodeById(nextNodeId);
      this.context.currentNodeId = nextNodeId;
    }

    // Clear lastUserAction and userAction after each node execution
    // This ensures the next node starts fresh without previous action context
    this.lastUserAction = null;
    this.context.setVariable("userAction", undefined);

    // Workflow completed
    const returnValue =
      collectedMessages.length === 0
        ? this.createCompletionMessage()
        : collectedMessages.length === 1
          ? collectedMessages[0]
          : collectedMessages;

    return returnValue;
  }
  /**
   * Helper to create a message object
   */
  private createMessage(content: string, buttons: any[] = []): any {
    this.messageIdCounter++;
    return {
      id: `${this.workflow.id}-${Date.now()}-${this.messageIdCounter}-${Math.random().toString(36).substring(2, 6)}`,
      type: "bot",
      content,
      timestamp: new Date(),
      buttons,
      metadata: {},
    };
  }

  /**
   * Get next node ID from edges
   * Handles edge conditions for routing based on user actions
   * IMPORTANT: Edges use node names, not IDs, so we need to resolve names to IDs
   */
  private getNextNodeId(currentNodeId: string): string | null {
    // Get current node to find its name
    const currentNode = this.workflow.nodes.find((n) => n.id === currentNodeId);
    const currentNodeName = currentNode?.name || currentNodeId;
    const currentNodeType = currentNode?.type || "";

    // Find all edges from current node (check both ID and name)
    const edgesFromCurrent = this.workflow.edges.filter(
      (e) => e.source === currentNodeId || e.source === currentNodeName,
    );

    console.log(`[WorkflowExecutor] getNextNodeId for ${currentNodeId} (${currentNodeType}). lastUserAction: "${this.lastUserAction}". Edges found: ${edgesFromCurrent.length}`);
    edgesFromCurrent.forEach(e => {
        console.log(`  -> Edge: ID=${e.id}, sourceHandle=${e.sourceHandle || 'none'}, label="${e.label || ''}", target=${e.target}`);
    });

    if (edgesFromCurrent.length === 0) {
      console.warn(
        `[WorkflowExecutor] No edges found from node ${currentNodeId}`,
      );
      return null;
    }

    // If we have a last user action, find matching edge
    if (this.lastUserAction) {
      let action = this.lastUserAction.toString();

      if (typeof action === "string" && action.startsWith("side-button:")) {
        // Extract just the action part: "side-button:<action>:<rowJson>"
        const afterPrefix = action.slice("side-button:".length);
        const actionEnd = afterPrefix.indexOf(":");
        action =
          actionEnd !== -1 ? afterPrefix.slice(0, actionEnd) : afterPrefix;
      }

      const actionLower = action.toLowerCase();

      // For condition nodes, match by sourceHandle (true/false)
      if (currentNodeType === "condition") {
        const sourceHandleMatchEdge = edgesFromCurrent.find((e) => {
          return e.sourceHandle === action;
        });

        if (sourceHandleMatchEdge) {
          return this.resolveNodeReference(sourceHandleMatchEdge.target);
        }

        console.warn(
          `[WorkflowExecutor] Condition node: No edge found with sourceHandle "${action}"`,
        );
        return null;
      }

      // Try sourceHandle match first (for nodes that route by handle e.g. checkbox_radio, apiCall)
      // Use case-insensitive comparison: APICallNodeHandler returns "Success" but edges have "success"
      const sourceHandleEdge = edgesFromCurrent.find(
        (e) => e.sourceHandle?.toLowerCase() === actionLower,
      );
      if (sourceHandleEdge) {
        return this.resolveNodeReference(sourceHandleEdge.target);
      }

      // First, try exact match with edge.label (new format - simple string like "flow_check_status_start")
      const exactMatchEdge = edgesFromCurrent.find((e: any) => {
        if (!e.label) return false;
        const edgeLabel = e.label.toString().toLowerCase();
        return edgeLabel == actionLower;
      });

      if (exactMatchEdge) {
        return this.resolveNodeReference(exactMatchEdge.target);
      }

      // Second, try matching with condition (backward compatibility)
      const conditionMatchEdge = edgesFromCurrent.find((e: any) => {
        if (!e.condition) return false;
        const edgeCondition = e.condition.toString().toLowerCase();
        return edgeCondition == actionLower;
      });

      if (conditionMatchEdge) {
        return this.resolveNodeReference(conditionMatchEdge.target);
      }

      // Third, try partial match with label (for flexible routing)
      const partialMatchEdge = edgesFromCurrent.find((e) => {
        if (!e.label) return false;
        const edgeLabel = e.label.toString().toLowerCase();
        return (
          edgeLabel.includes(actionLower) || actionLower.includes(edgeLabel)
        );
      });

      if (partialMatchEdge) {
        return this.resolveNodeReference(partialMatchEdge.target);
      }

      console.warn(
        `[WorkflowExecutor] ✗ No edge found matching action: "${action}"`,
      );
    }

    // If there's only one edge and it has no label (or "error"/"default" label), use it
    // Also accept if the edge label matches the current action (e.g. "Success" from apiCall)
    if (edgesFromCurrent.length === 1) {
      const edge = edgesFromCurrent[0];
      // EXCLUDE side-buttons edges — they should only be used when a side button is clicked
      if (edge.sourceHandle === "side-buttons") {
        // Still track the side-buttons target for later routing
        this.currubtSideButtonsNodeId = edge.target || null;
        // Do NOT auto-follow; fall through to default edge logic
      } else {
        const actionLower = this.lastUserAction?.toString().toLowerCase();
        if (
          !edge.label ||
          edge.label === "error" ||
          edge.label === "default" ||
          (actionLower && edge.label?.toString().toLowerCase() === actionLower)
        ) {
          return this.resolveNodeReference(edge.target);
        }
      }
    }

    // For button_list and buttons nodes with multiple edges but no user action,
    // stay on current node (don't transition) - wait for user to click a button
    if (currentNodeType === "button_list" && edgesFromCurrent.length > 1) {
      return null;
    }

    // Fall back to first edge without a label (default edge)
    // EXCLUDE side-buttons edges - those should only be used when a side button is clicked
    const defaultEdge = edgesFromCurrent.find(
      (e) =>
        (!e.label || e.label === "default") &&
        e.sourceHandle !== "side-buttons",
    );
    const sideButton = edgesFromCurrent.find(
      (e) =>
        (!e.label || e.label === "default") &&
        e.sourceHandle === "side-buttons",
    );
    this.currubtSideButtonsNodeId = sideButton?.target || null; // Track the current node ID for side-buttons routing

    if (defaultEdge) {
      return this.resolveNodeReference(defaultEdge.target);
    }

    console.warn(
      `[WorkflowExecutor] No matching edge found for node ${currentNodeId} with action ${this.lastUserAction}`,
    );
    // Return first non-side-buttons edge as fallback only if not a button list node
    if (currentNodeType !== "button_list") {
      const nonSideButtonEdge = edgesFromCurrent.find(
        (e) => e.sourceHandle !== "side-buttons",
      );
      if (nonSideButtonEdge) {
        return this.resolveNodeReference(nonSideButtonEdge.target);
      }
    }
    return null;
  }

  /**
   * Resolve node reference (name or ID) to node ID
   * This handles the case where edges use node names instead of IDs
   */
  private resolveNodeReference(reference: string): string | null {
    // First try to find by ID
    const nodeById = this.workflow.nodes.find((n) => n.id === reference);
    if (nodeById) {
      return nodeById.id;
    }

    // Then try to find by name
    const nodeByName = this.workflow.nodes.find((n) => n.name === reference);
    if (nodeByName) {
      return nodeByName.id;
    }

    console.warn(
      `[WorkflowExecutor] Could not resolve node reference: ${reference}`,
    );
    return null;
  }

  /**
   * Get node by ID or name
   */
  private getNodeById(nodeId: string): WorkflowNode | null {
    // Try to find by ID first
    const byId = this.workflow.nodes.find((n) => n.id === nodeId);
    if (byId) return byId;

    // Fall back to finding by name
    return this.workflow.nodes.find((n) => n.name === nodeId) || null;
  }

  /**
   * Get current node
   */
  getCurrentNode(): WorkflowNode | null {
    return this.currentNode;
  }

  /**
   * Get execution context
   */
  getContext(): ExecutionContext {
    return this.context;
  }

  /**
   * Get current workflow ID
   */
  getWorkflowId(): string {
    return this.workflow.id;
  }

  /**
   * Get current node ID
   */
  getCurrentNodeId(): string | undefined {
    return this.currentNode?.id;
  }

  /**
   * Save execution state
   */
  saveState(): any {
    return {
      workflowId: this.workflow.id,
      currentNodeId: this.currentNode?.id,
      context: this.context.getState(),
    };
  }

  /**
   * Restore execution state
   */
  restoreState(state: any): void {
    if (state.currentNodeId) {
      this.currentNode = this.getNodeById(state.currentNodeId);
      this.context.currentNodeId = state.currentNodeId;
    }

    if (state.context) {
      this.context.restoreState(state.context);
    }
  }

  /**
   * Create completion message
   */
  private createCompletionMessage(): any {
    this.messageIdCounter++;
    return {
      id: `${this.workflow.id}-${Date.now()}-${this.messageIdCounter}-complete`,
      type: "bot",
      content: "Workflow completed.",
      timestamp: new Date(),
      metadata: {
        workflowCompleted: true,
        journeySnapshot: this.context.userJourney,
      },
    };
  }

  /**
   * Reset executor
   */
  reset(): void {
    this.currentNode = null;
    this.lastUserAction = null;
    this.context.clear();
  }
}
