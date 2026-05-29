import {
  WorkflowNode,
  MessageNodeData,
  Workflow,
  WorkflowEdge,
} from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";
import { getValueByPath } from "@/utils/variableReplacer";
import {
  downloadKYAPDF,
  downloadApprovalSnippet,
  KYAResultsData,
  KYAAnswer,
  KYAApproval,
} from "@/Components/pdf-generator/KYAPDFGenerator";

interface PendingQuestion {
  text: string;
  placeholder?: string;
  saveAs?: string;
  nodeId: string;
  validation?: {
    required?: boolean;
    pattern?: string;
    errorMessage?: string;
    minLength?: number;
    maxLength?: number;
  };
}

interface PendingFileUpload {
  message: string; // The file upload message to display
  saveAs: string;
  allowedTypes: string[];
  maxSize: number;
  maxFiles: number;
  required?: boolean;
  nodeId: string;
}

interface PendingSideButtonClick {
  buttonAction: string; // The button action that was clicked
  rowData: any; // The row data that was clicked
  saveAs?: string; // Variable name to store the row data
  nodeId: string;
}

interface PendingCheckboxRadio {
  nodeId: string;
  saveAs: string;
  inputType: "checkbox" | "radio";
  options: Array<{ label: string; value: string }>;
  question?: string;
  minSelections?: number;
  maxSelections?: number;
  required?: boolean;
}

interface Button {
  label: string;
  action: string;
  icon?: string;
  data?: any;
}

/**
 * Extract entity information from accumulated KYA answers
 * Maps questionnaire answers to entity fields based on question content
 */
function extractEntityInfo(
  allAnswers: Record<string, Record<string, any>>,
  kyaQuestions: any[],
): {
  entityName?: string;
  entityType?: string;
  sector?: string;
  location?: string;
  investment?: string;
} {
  const entityInfo: any = {};

  if (!allAnswers || !kyaQuestions || kyaQuestions.length === 0) {
    return entityInfo;
  }

  // Helper to find answer by group and sub index
  const getAnswer = (groupIdx: number, subIdx: number): any => {
    return allAnswers[groupIdx]?.[subIdx];
  };

  // Helper to check if a string contains keywords (case-insensitive)
  const containsKeyword = (
    text: string | undefined,
    keywords: string[],
  ): boolean => {
    if (!text) return false;
    const lowerText = text.toLowerCase();
    return keywords.some((keyword) =>
      lowerText.includes(keyword.toLowerCase()),
    );
  };

  // Iterate through all question groups and sub-questions
  for (let groupIdx = 0; groupIdx < kyaQuestions.length; groupIdx++) {
    const group = kyaQuestions[groupIdx];

    // Check for entity type in group-level select content
    if (group.content?.type === "select" && group.content?.label) {
      const groupLabel = group.content.label;
      const groupAnswer = getAnswer(groupIdx, 0);

      if (
        containsKeyword(groupLabel, [
          "entity type",
          "type of entity",
          "business type",
          "legal structure",
        ])
      ) {
        entityInfo.entityType = groupAnswer;
      }
      if (containsKeyword(groupLabel, ["sector", "industry"])) {
        entityInfo.sector = groupAnswer;
      }
    }

    // Check sub-questions
    if (group.questions && Array.isArray(group.questions)) {
      for (let subIdx = 0; subIdx < group.questions.length; subIdx++) {
        const question = group.questions[subIdx];
        const answer = getAnswer(groupIdx, subIdx);

        if (!question.content || !answer) continue;

        const questionText = question.content.label || "";

        // Map question keywords to entity fields
        if (
          containsKeyword(questionText, [
            "entity type",
            "type of entity",
            "business type",
            "legal structure",
            "company type",
            "organization type",
          ])
        ) {
          entityInfo.entityType = Array.isArray(answer)
            ? answer.join(", ")
            : answer;
        } else if (
          containsKeyword(questionText, [
            "sector",
            "industry",
            "business sector",
          ])
        ) {
          entityInfo.sector = Array.isArray(answer)
            ? answer.join(", ")
            : answer;
        } else if (
          containsKeyword(questionText, [
            "location",
            "district",
            "state",
            "region",
            "where",
          ])
        ) {
          entityInfo.location = Array.isArray(answer)
            ? answer.join(", ")
            : answer;
        } else if (
          containsKeyword(questionText, [
            "investment",
            "capital",
            "amount",
            "range",
            "how much",
          ])
        ) {
          entityInfo.investment = Array.isArray(answer)
            ? answer.join(", ")
            : answer;
        } else if (
          containsKeyword(questionText, [
            "entity name",
            "company name",
            "business name",
            "organization name",
            "firm name",
          ])
        ) {
          entityInfo.entityName = Array.isArray(answer)
            ? answer.join(", ")
            : answer;
        }
      }
    }
  }

  console.log("[MessageNodeHandler] Extracted entity info:", entityInfo);
  return entityInfo;
}

/**
 * Recursively flatten a nested-array path with parent-property merging.
 *
 * Given a path like "approvalsData.unit.projects[?].approvals[?]", this:
 *   1. Evaluates the outer array (projects)
 *   2. For each project, evaluates the inner array (approvals)
 *   3. Merges parent properties into every child row, so that both
 *      "project_name" (from project) and "approval_name" (from approval)
 *      are available as flat keys on every returned row object.
 *
 * Works recursively for any number of [?] levels.
 *
 * @param context  - ExecutionContext used to resolve the outer array variable
 * @param pathToRowObjects - Full path ending at the deepest [?], e.g. "a[?].b[?]"
 */
function flattenNestedArrayWithParents(context: ExecutionContext, pathToRowObjects: string): any[] {
  const firstQIdx = pathToRowObjects.indexOf('[?]');
  if (firstQIdx === -1) {
    // No [?] — just resolve as a plain array
    const arr = context.evaluateExpression(`{{${pathToRowObjects}}}`);
    return Array.isArray(arr) ? arr : [];
  }

  // "approvalsData.unit.projects[?].approvals[?]"
  //  outerPath  = "approvalsData.unit.projects"
  //  remaining  = "approvals[?]"   (after [?].)
  const outerPath = pathToRowObjects.substring(0, firstQIdx);
  const remaining = pathToRowObjects.substring(firstQIdx + 3).replace(/^\./, ''); // skip [?] then optional dot

  const outerArray = context.evaluateExpression(`{{${outerPath}}}`);
  if (!Array.isArray(outerArray)) return [];

  if (!remaining || !remaining.includes('[?]')) {
    // Only one level of iteration — return the outer array as-is (simple path, nothing to merge)
    return outerArray;
  }

  return _flattenWithParentMerge(outerArray, remaining);
}

/**
 * Internal recursive helper used by flattenNestedArrayWithParents.
 * Iterates over outerArray, accesses each item's inner array, merges parent
 * properties into every child row, and recurses for deeper nesting levels.
 */
function _flattenWithParentMerge(outerArray: any[], remainingPath: string): any[] {
  // remainingPath e.g. "approvals[?]" or "approvals[?].subItems[?]"
  const qIdx = remainingPath.indexOf('[?]');
  if (qIdx === -1) return outerArray;

  const innerProp = remainingPath.substring(0, qIdx);                    // "approvals"
  const afterQ = remainingPath.substring(qIdx + 3).replace(/^\./, '');  // "" or "subItems[?]"
  const hasMoreNesting = afterQ.includes('[?]');

  return outerArray.flatMap((parentItem: any) => {
    if (parentItem == null || typeof parentItem !== 'object') return [parentItem];
    const innerArray = parentItem[innerProp];
    if (!Array.isArray(innerArray)) return [parentItem];

    // Merge parent fields into every child row (child wins on key conflict)
    const mergedItems = innerArray.map((innerItem: any) => ({ ...parentItem, ...innerItem }));

    if (hasMoreNesting) {
      return _flattenWithParentMerge(mergedItems, afterQ);
    }
    return mergedItems;
  });
}

export class MessageNodeHandler extends BaseNodeHandler {
  private workflow: Workflow | null = null;

  setWorkflow(workflow: Workflow): void {
    this.workflow = workflow;
  }

  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // Message nodes should have data with content, but we'll be lenient
    return { isValid: true };
  }

  /**
   * Resolve platform-specific data for this message node.
   * Returns null when showOn excludes the current platform (caller should skip node silently).
   * Otherwise returns flat data merged with any platform override block.
   */
  private resolvePlatformData(
    data: MessageNodeData,
    context: ExecutionContext,
  ): MessageNodeData | null {
    const platform = (context.getVariable("__platform") as string) ?? "web";
    const showOn = data.showOn ?? ["web", "whatsapp", "mobile"];
    if (!showOn.includes(platform as any)) {
      return null; // platform excluded — skip node
    }
    const override = data.platforms?.[platform as "whatsapp" | "mobile"];
    if (!override) return data;
    // If the platform override has no own parts array, clear inherited parts so
    // the merged node is treated as a single part (uses override content/config).
    let mergedParts: any[] = (override as any).parts ?? [];

    // For WA list_message parts without listDataVariable, inherit listConfig/listData
    // from the matching base (web) part so the list data is automatically reused.
    if (mergedParts.length > 0) {
      const baseParts: any[] = (data as any).parts ?? [];
      mergedParts = mergedParts.map((waPart: any, idx: number) => {
        if (waPart.interactiveType === "list_message" && !waPart.listDataVariable) {
          const basePart = baseParts[idx] ?? baseParts[0];
          if (basePart) {
            // Inherit list-related fields from the web part
            const inherited: any = {};
            if (basePart.listConfig) inherited.listConfig = basePart.listConfig;
            if (basePart.listDataSource) inherited.listDataSource = basePart.listDataSource;
            if (basePart.contentType === "list") inherited._baseContentType = "list";
            return { ...inherited, ...waPart };
          }
        }
        return waPart;
      });
    }

    return { ...data, ...override, parts: mergedParts } as unknown as MessageNodeData;
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any,
  ): Promise<NodeResult> {
    const rawData = (node.data as MessageNodeData) || ({} as MessageNodeData);
    const resolved = this.resolvePlatformData(rawData, context);
    if (!resolved) {
      // showOn excludes this platform — skip silently, advance to next node
      const skipEdge = this.workflow?.edges.find((e) => e.source === node.id);
      return { success: true, message: undefined, nextNodeId: skipEdge?.target, awaitingInput: false };
    }
    const data = resolved;

    console.log(`[MessageNodeHandler] ======================================`);
    console.log(`[MessageNodeHandler] EXECUTE called for node ${node.id}`);
    console.log(`[MessageNodeHandler] Node name: ${node.name || "unnamed"}`);
    console.log(
      `[MessageNodeHandler] UserInput:`,
      userInput,
      `typeof:`,
      typeof userInput,
    );
    console.log(
      `[MessageNodeHandler] Has parts array: ${!!(Array.isArray(data.parts) && data.parts.length > 0)}, length: ${Array.isArray(data.parts) ? data.parts.length : 0}`,
    );

    // If we have user input (button click), store it and move to next node
    if (userInput !== undefined) {
      // Check if there's a pending file upload (from a previous file_upload node)
      const pendingFileUpload = context.getVariable(
        "_pendingFileUpload",
      ) as PendingFileUpload;

      // Check if this is a button action (userInput is not an array and not a text input for question)
      const pendingQuestion = context.getVariable(
        "_pendingQuestion",
      ) as PendingQuestion;
      const isFileUpload = Array.isArray(userInput);
      const isQuestionInput =
        pendingQuestion && !isFileUpload && typeof userInput === "string";
      const isButtonAction = !isFileUpload && !isQuestionInput;

      // Special handling for ANY button click when there's a pending file upload
      // Clear the file upload and proceed with the button action
      if (pendingFileUpload && isButtonAction) {
        console.log(
          `[MessageNodeHandler] Button "${userInput}" clicked - clearing pending file upload and proceeding`,
        );
        if (pendingFileUpload.saveAs) {
          context.setVariable(pendingFileUpload.saveAs, []);
        }
        context.addToHistory(pendingFileUpload.nodeId, "file_upload", [], {
          savedAs: pendingFileUpload.saveAs,
          skipped: true,
          action: userInput,
        });
        context.setVariable("_pendingFileUpload", undefined);
        context.setVariable("_userInputExecuteAction", undefined);

        // Continue to button handling below to route correctly based on the clicked button
      }

      // Check if there's a user text input value (from ##user_input_execute## feature)
      const userTextInputValue = context.getVariable("_userTextInputValue");
      if (userTextInputValue && pendingQuestion) {
        console.log(
          `[MessageNodeHandler] Handling ##user_input_execute## - validating and storing text input "${userTextInputValue}" as ${pendingQuestion.saveAs}`,
        );

        // Validate the input using pending question's validation rules
        const validationResult = this.validatePendingQuestionInput(
          userTextInputValue,
          pendingQuestion,
        );
        if (!validationResult.isValid) {
          // Clear the invalid input
          context.setVariable("_userTextInputValue", undefined);
          // Return error message and wait for input again (don't clear pending question)
          const errorMessage = this.createMessage(
            validationResult.error || "Invalid input. Please try again.",
            [],
          );
          return this.success(errorMessage, undefined, true);
        }

        // Store the answer with the saveAs variable from the pending question
        if (pendingQuestion.saveAs) {
          context.setVariable(pendingQuestion.saveAs, userTextInputValue);
          console.log(
            `[MessageNodeHandler] Stored input as ${pendingQuestion.saveAs}: ${userTextInputValue}`,
          );
        }

        context.addToHistory(
          pendingQuestion.nodeId,
          "question",
          userTextInputValue,
          {
            savedAs: pendingQuestion.saveAs,
          },
        );

        // Clear the user text input value after using it
        context.setVariable("_userTextInputValue", undefined);
      }

      // Check if there's a pending checkbox/radio input
      const pendingCheckboxRadio = context.getVariable(
        "_pendingCheckboxRadio",
      ) as PendingCheckboxRadio;
      if (pendingCheckboxRadio && typeof userInput === "string") {
        console.log(
          `[MessageNodeHandler] Processing ${pendingCheckboxRadio.inputType} input: "${userInput}"`,
        );

        // Parse the input - checkbox inputs are comma-separated values, radio is single value
        let selections: string[];
        if (pendingCheckboxRadio.inputType === "checkbox") {
          // For checkbox, split by comma and trim
          selections = userInput
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s !== "");
        } else {
          // For radio, single value
          selections = [userInput.trim()];
        }

        console.log(`[MessageNodeHandler] Parsed selections:`, selections);

        // Validate selections
        const validationResult = this.validateCheckboxRadioSelections(
          selections,
          pendingCheckboxRadio,
        );

        if (!validationResult.isValid) {
          // Clear the invalid input but keep the pending state
          const errorMessage = this.createMessage(
            validationResult.error || "Invalid selection. Please try again.",
            [],
          );
          return this.success(errorMessage, undefined, true);
        }

        // Map selections to actual values from options
        const selectedValues = selections.map((selection) => {
          const option = pendingCheckboxRadio.options.find(
            (opt, idx) =>
              selection === (idx + 1).toString() ||
              selection === opt.value ||
              selection === opt.label,
          );
          return option ? option.value : selection;
        });

        // Store the result - for checkbox, store as array; for radio, store as single value
        const storedValue =
          pendingCheckboxRadio.inputType === "checkbox"
            ? selectedValues
            : selectedValues[0];
        context.setVariable(pendingCheckboxRadio.saveAs, storedValue);
        console.log(
          `[MessageNodeHandler] Stored ${pendingCheckboxRadio.inputType} selection as ${pendingCheckboxRadio.saveAs}:`,
          storedValue,
        );

        context.addToHistory(
          pendingCheckboxRadio.nodeId,
          pendingCheckboxRadio.inputType,
          storedValue,
          {
            saveAs: pendingCheckboxRadio.saveAs,
            selections: selectedValues,
          },
        );

        // Clear the pending state
        context.setVariable("_pendingCheckboxRadio", undefined);

        // Move to next node
        return this.success(undefined, undefined, false);
      }

      // Store the user's button action
      context.setVariable(`${node.id}_response`, userInput);
      context.addToHistory(node.id, node.type, userInput, {
        action: userInput,
      });

      // Clear the pending question if any
      if (pendingQuestion) {
        context.setVariable("_pendingQuestion", undefined);
      }

      // Check if this is a side button click (action format: "side-button:<buttonAction>:<rowDataJson>")
      const isSideButtonClick =
        typeof userInput === "string" && userInput.startsWith("side-button:");

      console.log(
        `[MessageNodeHandler] Checking for side button click. userInput:`,
        userInput,
        `typeof:`,
        typeof userInput,
        `startsWith:`,
        typeof userInput === "string" && userInput.startsWith("side-button:"),
      );

      if (isSideButtonClick) {
        // Parse the side button click: "side-button:<buttonAction>:<rowDataJson>"
        // Use indexOf to avoid truncating JSON that contains colons (e.g. URLs)
        const prefix = "side-button:";
        const afterPrefix = userInput.slice(prefix.length);
        const actionEnd = afterPrefix.indexOf(":");
        if (actionEnd === -1) {
          console.error(
            `[MessageNodeHandler] Invalid side button format: ${userInput}`,
          );
          return this.success("Invalid side button format", undefined, false);
        }
        const buttonAction = afterPrefix.slice(0, actionEnd);
        const rowDataJson = afterPrefix.slice(actionEnd + 1);
        console.log(
          `[MessageNodeHandler] Parsed - buttonAction: ${buttonAction}, rowDataJson length: ${rowDataJson?.length}`,
        );

        let rowData: any;
        try {
          rowData = JSON.parse(rowDataJson);
        } catch (e) {
          console.error(
            `[MessageNodeHandler] Failed to parse row data JSON: ${rowDataJson}`,
            e,
          );
          return this.success("Invalid row data", undefined, false);
        }

        console.log(
          `[MessageNodeHandler] Side button "${buttonAction}" clicked for node ${node.id} with row data:`,
          rowData,
        );

        // Save row data to sideButtonConfig.saveAs variable if configured
        if (data.sideButtonConfig?.saveAs) {
          context.setVariable(data.sideButtonConfig.saveAs, rowData);
          console.log(
            `[MessageNodeHandler] Saved side button row data to "${data.sideButtonConfig.saveAs}":`,
            rowData,
          );
        }
        // Also store in __sideButtonData for downstream nodes
        context.setVariable("__sideButtonData", rowData);

        // Add to history
        context.addToHistory(node.id, node.type, buttonAction, {
          rowData,
          sideButtonClick: true,
        });

        // Find the side-buttons edge → button_list node, then skip it and
        // resolve the button_list's outgoing edge matching buttonAction directly.
        // This avoids re-rendering the button_list node as a new quick-reply bubble.
        let nextNodeId: string | undefined = undefined;
        if (this.workflow) {
          const sideButtonEdge = this.workflow.edges.find(
            (e: WorkflowEdge) =>
              (e.source === node.id || e.source === node.name) &&
              e.sourceHandle === "side-buttons",
          );
          if (sideButtonEdge) {
            const buttonListNodeId = sideButtonEdge.target;
            console.log(
              `[MessageNodeHandler] Found side-buttons button_list: ${buttonListNodeId}, resolving action "${buttonAction}"`,
            );

            // Resolve button_list target to get both ID and name for edge matching
            const buttonListNode = this.workflow.nodes.find(
              (n: WorkflowNode) => n.id === buttonListNodeId || n.name === buttonListNodeId,
            );
            const btnListId = buttonListNode?.id || buttonListNodeId;
            const btnListName = buttonListNode?.name || buttonListNodeId;

            // Find the outgoing edge from button_list that matches buttonAction
            // Check both ID and name as edge source since they can differ
            const actionEdge = this.workflow.edges.find(
              (e: WorkflowEdge) =>
                (e.source === btnListId || e.source === btnListName) &&
                e.label?.toString().toLowerCase() ===
                  buttonAction.toLowerCase(),
            );

            if (actionEdge) {
              nextNodeId = actionEdge.target;
              console.log(
                `[MessageNodeHandler] Skipping button_list, routing directly to: ${nextNodeId}`,
              );
            } else {
              // Fallback: point to button_list and let executor handle routing
              nextNodeId = buttonListNodeId;
              context.setVariable("userAction", buttonAction);
              console.log(
                `[MessageNodeHandler] No matching edge found, falling back to button_list: ${buttonListNodeId}`,
              );
            }
          }
        }

        // Return nextNodeId so the executor transitions to the target node
        // and processes its parts array correctly (inline rendering doesn't handle parts)
        if (nextNodeId) {
          console.log(
            `[MessageNodeHandler] Side-button: returning nextNodeId=${nextNodeId} for executor to continue`,
          );
          return this.success(undefined, nextNodeId, false);
        }

        // Fallback: return confirmation message if no target node found
        const buttonLabel =
          buttonAction.charAt(0).toUpperCase() + buttonAction.slice(1);
        const confirmationMsg = this.createMessage(
          `${buttonLabel} action selected.`,
          [],
          {
            type: "text",
            sideButtonAction: true,
            action: buttonAction,
            rowData,
          },
        );

        console.log(
          `[MessageNodeHandler] No target node found, returning confirmation`,
        );
        return this.success(confirmationMsg, nextNodeId, false);
      }

      // Store the user's button action
      context.setVariable(`${node.id}_response`, userInput);
      context.addToHistory(node.id, node.type, userInput, {
        action: userInput,
      });

      // Clear pending question if any
      if (pendingQuestion) {
        context.setVariable("_pendingQuestion", undefined);
      }

      // Check if this input is a WA list_message row selection.
      // The message node showed a WA list whose rows carry button actions as IDs.
      // Route through the connected button_list node exactly like side-button routing.
      const isWAListReply =
        typeof userInput === "string" &&
        Array.isArray(data.parts) && data.parts.some((p: any) => p.interactiveType === "list_message");

      if (isWAListReply && this.workflow) {
        const noneEdge = this.workflow.edges.find(
          (e: WorkflowEdge) =>
            (e.source === node.id || e.source === node.name) &&
            e.sourceHandle !== "side-buttons",
        );
        if (noneEdge) {
          const btnListNode = this.workflow.nodes.find(
            (n: WorkflowNode) => n.id === noneEdge.target || n.name === noneEdge.target,
          );
          if (btnListNode && btnListNode.type === "button_list") {
            const btnListId = btnListNode.id;
            const btnListName = btnListNode.name || btnListId;
            const actionEdge = this.workflow.edges.find(
              (e: WorkflowEdge) =>
                (e.source === btnListId || e.source === btnListName) &&
                e.label?.toString().toLowerCase() === userInput.toLowerCase(),
            );
            const nextNodeId = actionEdge?.target ?? noneEdge.target;
            if (!actionEdge) {
              context.setVariable("userAction", userInput);
            }
            console.log(
              `[MessageNodeHandler] WA list row "${userInput}" → routing to ${nextNodeId}`,
            );
            return this.success(undefined, nextNodeId, false);
          }
        }
      }

      // Move to next node (let edge routing handle which node)
      return this.success(undefined, undefined, false);
    }

    // NEW: Handle parts array - process each part and collect messages
    const partsArray = Array.isArray(data.parts) ? data.parts : [];
    const partsToProcess = partsArray.length > 0 ? partsArray : [data];
    const messages: any[] = [];
    let hasAwaitingInput = false;

    console.log(
      `[MessageNodeHandler] Processing ${partsToProcess.length} part(s)`,
    );
    for (let i = 0; i < partsToProcess.length; i++) {
      const partData = partsToProcess[i];
      console.log(
        `[MessageNodeHandler] --- Part ${i + 1}/${partsToProcess.length} ---`,
      );
      console.log(
        `[MessageNodeHandler] Part contentType: ${partData.contentType || "text"}`,
      );
      console.log(
        `[MessageNodeHandler] Part content (raw): ${partData.content ? partData.content.substring(0, 100) + (partData.content.length > 100 ? "..." : "") : "(empty)"}`,
      );
      if (partData.listConfig) {
        console.log(
          `[MessageNodeHandler] Part has listConfig with ${partData.listConfig.fields?.length || 0} fields`,
        );
      }

      const result = await this.buildMessageFromPartData(
        partData,
        node,
        context,
      );
      messages.push(result.message);
      if (result.awaitingInput) {
        hasAwaitingInput = true;
      }
      console.log(
        `[MessageNodeHandler] Part ${i + 1} processed, awaitingInput: ${result.awaitingInput}`,
      );
    }
    // If the node has side buttons enabled, check whether a default (non-side-buttons)
    // edge also exists.  When a default edge is present the workflow should auto-continue
    // via that edge while side buttons remain clickable as detached actions.
    // Only block (awaitingInput) when side-buttons is the *only* exit from this node.
    if (data.sideButtonConfig?.enabled === true) {
      // Remember this node so the executor can route side-button clicks back here
      // even after the main flow has moved past it.
      context.setVariable("_lastSideButtonNodeId", node.id);

      const hasDefaultEdge =
        this.workflow &&
        this.workflow.edges.some(
          (e: WorkflowEdge) =>
            (e.source === node.id || e.source === node.name) &&
            e.sourceHandle !== "side-buttons",
        );

      if (!hasDefaultEdge) {
        // Side-buttons edge is the only exit — must wait for a click.
        hasAwaitingInput = true;
      }
      // else: default edge exists, workflow will auto-continue; side buttons
      // are handled as detached actions by the executor.
    }

    console.log(
      `[MessageNodeHandler] All parts processed. Total messages: ${messages.length}, hasAwaitingInput: ${hasAwaitingInput}`,
    );

    return this.success(
      messages.length === 1 ? messages[0] : messages,
      undefined,
      hasAwaitingInput,
    );
  }

  /**
   * Build a message from part data (extracted from execute for parts support)
   * @private
   */
  private async buildMessageFromPartData(
    partData: any,
    node: WorkflowNode,
    context: ExecutionContext,
  ): Promise<{ message: any; awaitingInput: boolean }> {
    // Pick a random content variant when multiple are defined (text type only)
    let rawContent = partData.content || "";
    const contentType = partData.contentType || "text";
    if (
      contentType === "text" &&
      partData.contentVariants &&
      Array.isArray(partData.contentVariants) &&
      partData.contentVariants.length > 1
    ) {
      const validVariants = partData.contentVariants.filter((v: string) => v && v.trim() !== "");
      if (validVariants.length > 1) {
        const randomIndex = Math.floor(Math.random() * validVariants.length);
        rawContent = validVariants[randomIndex];
        
      }
    }
    // Evaluate content with variables
    let content = context.evaluateExpression(rawContent);

    // Track journey
    context.trackJourneyStep("Message");

    // Handle table content type - extract and process table data
    let tableConfig: any = undefined;
    let tableData: any[] = [];

    if (contentType === "table" && partData.tableConfig) {
      tableConfig = { ...partData.tableConfig };

      // Determine if this is manual mode (has manualHeaders and manualRows)
      const isManualMode =
        tableConfig.mode === "manual" ||
        (tableConfig.manualHeaders && tableConfig.manualRows);

      // Process dynamic table data
      if (!isManualMode) {
        // Dynamic mode - extract data from content or auto-detect from column keys
        let dataSource: string | null = null;

        // First, try to get data source from raw content template (before evaluation)
        const rawContent = partData.content || "";
        if (rawContent && rawContent.trim()) {
          // Extract variable path from template like {{myApplications.applications}}
          const varMatch = rawContent.trim().match(/^\{\{([^}]+)\}\}$/);
          if (varMatch) {
            dataSource = varMatch[1];
          }
        }

        if (!dataSource) {
          // Auto-detect data source from column keys with [?] pattern.
          // Scan ALL columns to find the maximum [?] depth — not just the first column —
          // so that mixed tables (some cols simple, some nested) are handled correctly.
          const columnsWithPattern = (tableConfig.columns || []).filter(
            (c: any) => c.key && c.key.includes('[?]')
          );

          if (columnsWithPattern.length > 0) {
            // Find the column with the deepest nesting (most [?] markers)
            let maxDepth = 0;
            let maxDepthColKeyRaw = '';
            for (const col of columnsWithPattern) {
              const raw = col.key.replace(/^\{\{|\}\}$/g, '').trim();
              const depth = (raw.match(/\[\?\]/g) || []).length;
              if (depth > maxDepth) {
                maxDepth = depth;
                maxDepthColKeyRaw = raw;
              }
            }

            if (maxDepth >= 2) {
              // Nested [?]: flatten using parent-merge so every row carries
              // both outer (e.g. project_name) and inner (e.g. approval_name) properties.
              const lastQMarkEnd = maxDepthColKeyRaw.lastIndexOf('[?]') + 3;
              const pathToRowObjects = maxDepthColKeyRaw.substring(0, lastQMarkEnd);
              tableData = flattenNestedArrayWithParents(context, pathToRowObjects);
              console.log(`[MessageNodeHandler] Nested [?] table data (parent-merged): ${tableData.length} rows from "${pathToRowObjects}"`);
            } else {
              // Single [?]: extract path before the first [?] as the flat data source
              const firstQIdx = maxDepthColKeyRaw.indexOf('[?]');
              dataSource = maxDepthColKeyRaw.substring(0, firstQIdx);
              console.log(`[MessageNodeHandler] Auto-detected data source from column keys: ${dataSource}`);
            }
          }
        }

        // Extract data using the data source (set either from rawContent or single-[?] auto-detect above)
        if (dataSource) {
          if (dataSource.includes('[?]')) {
            // dataSource from rawContent contains [?] — can't use getValueByPath.
            // Use parent-merge flattening via evaluateExpression.
            const qMarkCount = (dataSource.match(/\[\?\]/g) || []).length;
            const lastQMarkEnd = dataSource.lastIndexOf('[?]') + 3;
            const pathToRowObjects = dataSource.substring(0, lastQMarkEnd);
            if (qMarkCount >= 2) {
              tableData = flattenNestedArrayWithParents(context, pathToRowObjects);
              console.log(`[MessageNodeHandler] Table data extracted via nested [?] parent-merge: ${tableData.length} rows`);
            } else {
              const resolvedData = context.evaluateExpression(`{{${pathToRowObjects}}}`);
              if (Array.isArray(resolvedData)) {
                tableData = resolvedData;
              }
              console.log(`[MessageNodeHandler] Table data extracted via single [?]: ${tableData.length} rows`);
            }
          } else {
            const rawData = getValueByPath(context.getAllVariables(), dataSource);
            if (Array.isArray(rawData)) {
              tableData = rawData;
            } else if (rawData && typeof rawData === "object") {
              tableData = rawData.data || [];
            }
            console.log(`[MessageNodeHandler] Table data extracted: ${tableData.length} rows from ${dataSource}`);
          }
        } else if (tableData.length === 0) {
          console.log(`[MessageNodeHandler] No data source found for dynamic table, tableData will be empty`);
        }
      }

      // Process manual table data - convert manualHeaders + manualRows to proper table format
      if (isManualMode && tableConfig.manualHeaders && tableConfig.manualRows) {
        // Convert manual rows (arrays of values) to objects with header keys, evaluating {{var}} patterns
        tableData = tableConfig.manualRows.map((row: any[]) => {
          const rowObj: any = {};
          tableConfig.manualHeaders.forEach((header: string, index: number) => {
            const val = row[index] || "";
            rowObj[header] =
              typeof val === "string" ? context.evaluateExpression(val) : val;
          });
          return rowObj;
        });

        // Also build columns from manual headers for the frontend
        if (
          !tableConfig.columns ||
          tableConfig.columns.length === 0 ||
          (tableConfig.columns.length === 1 &&
            !tableConfig.columns[0].key &&
            !tableConfig.columns[0].label)
        ) {
          tableConfig.columns = tableConfig.manualHeaders.map(
            (header: string) => ({
              key: header,
              label: header,
              align: "left",
            }),
          );
        }

        console.log(
          `[MessageNodeHandler] Manual table converted: ${tableData.length} rows, ${tableConfig.manualHeaders.length} columns`,
        );
      }

      // Set mode if not explicitly set
      if (!tableConfig.mode) {
        tableConfig.mode = isManualMode ? "manual" : "dynamic";
      }

      // Process columns for dynamic mode - extract field name from [?] patterns
      if (tableConfig.mode === "dynamic" && tableConfig.columns) {
        tableConfig.columns = tableConfig.columns.map((col: any) => {
          // If column key has [?] pattern, extract just the field name
          if (col.key && (col.key.includes("[?]") || col.key.includes("{{"))) {
            // Extract field name from pattern like {{apiResponsetest.data[?].id}}
            // or nested like {{a[?].b[?].field}} — always use the LAST [?]. occurrence
            // so that "approvals[?].approval_name" resolves to "approval_name", not "approvals[?].approval_name".
            const lastQMarkDotIdx = col.key.lastIndexOf('[?].');
            if (lastQMarkDotIdx !== -1) {
              // Take everything after the last "[?]." and strip any trailing }}
              const fieldName = col.key.substring(lastQMarkDotIdx + 4).replace(/\}\}.*$/, '').trim();
              return { ...col, key: fieldName, originalKey: col.key };
            }

            // Fallback: try to extract after the last dot
            let fallbackKey = col.key.replace(/\{\{|\}\}/g, "").trim();
            const lastDotMatch = fallbackKey.match(/\.([a-zA-Z0-9_]+)$/);
            if (lastDotMatch) {
              return { ...col, key: lastDotMatch[1], originalKey: col.key };
            }
          }
          return { ...col };
        });
        console.log(
          `[MessageNodeHandler] Processed columns:`,
          tableConfig.columns.map((c: any) => ({ key: c.key, label: c.label })),
        );
      }

      // Evaluate column labels for {{variable}} replacement
      if (tableConfig.columns) {
        tableConfig.columns = tableConfig.columns.map((col: any) => ({
          ...col,
          label:
            col.label && typeof col.label === "string"
              ? context.evaluateExpression(col.label)
              : col.label,
        }));
      }

      // Evaluate top-level table label for {{variable}} replacement
      if (tableConfig.label && typeof tableConfig.label === "string") {
        tableConfig.label = context.evaluateExpression(tableConfig.label);
      }

      console.log(
        `[MessageNodeHandler] Table config: mode=${tableConfig.mode || "dynamic"}, columns=${tableConfig.columns?.length || 0}, dataRows=${tableData.length}`,
      );
    }

    // Add to history
    context.addToHistory(node.id, node.type, null, { content, contentType });

    // Evaluate buttons if present - from partData.buttons array only
    let buttons: Button[] = [];
    if (partData.buttons && Array.isArray(partData.buttons)) {
      buttons = partData.buttons.map(
        (btn: any): Button => ({
          label: context.evaluateExpression(btn.label),
          action: context.evaluateExpression(btn.action),
          icon: btn.icon,
          data: btn.data,
        }),
      );
    }

    // console.log(`[MessageNodeHandler] Node ${node.id} (${node.name}) has ${buttons.length} buttons before filtering`);

    // Check for special ##user_input_execute## button - don't show it in UI, but remember it exists
    const userInputExecuteButton = buttons.find(
      (btn) => btn.label.trim() === "##user_input_execute##",
    );
    if (userInputExecuteButton) {
      console.log(
        `[MessageNodeHandler] Found ##user_input_execute## button - will not display but will use for text input. Action: ${userInputExecuteButton.action}`,
      );
      // Store the user input execute button action in context for later use
      context.setVariable(
        "_userInputExecuteAction",
        userInputExecuteButton.action,
      );
      // Remove from display buttons
      buttons = buttons.filter(
        (btn) => btn.label.trim() !== "##user_input_execute##",
      );
    }

    // Filter out buttons that point to inactive nodes
    if (this.workflow && buttons.length > 0) {
      const workflow = this.workflow; // Store reference to satisfy TypeScript
      buttons = buttons.filter((btn: Button) => {
        // Find the edge from current node that matches this button's action (use edge.label, not edge.condition)
        const matchingEdge = workflow.edges.find(
          (e: WorkflowEdge) =>
            (e.source === node.id || e.source === node.name) &&
            e.label === btn.action,
        );

        if (!matchingEdge) {
          // If no matching edge found, keep the button (might be handled differently)
          return true;
        }

        // Check if the target node is active (check both ID and name)
        const targetNode = workflow.nodes.find(
          (n: WorkflowNode) =>
            n.id === matchingEdge.target || n.name === matchingEdge.target,
        );
        if (!targetNode) {
          // If target node not found, keep the button
          return true;
        }

        // Only show button if target node is active
        const isActive = targetNode.data?.active !== false;
        if (!isActive) {
          console.log(
            `[MessageNodeHandler] Filtered out button "${btn.label}" - target node ${matchingEdge.target} is inactive`,
          );
        }
        return isActive;
      });
    }

    // Create message with content type in metadata
    // For all media types (image, audio, video, card, carousel), the URL is in content
    const messageMetadata: any = {
      contentType: contentType,
    };

    // Pass WA-specific fields through metadata so WAOutputConverter can read them
    if ((partData as any).interactiveType) {
      messageMetadata.interactiveType = (partData as any).interactiveType;
    }
    if ((partData as any).ctaUrl) {
      messageMetadata.ctaUrl = context.evaluateExpression((partData as any).ctaUrl);
    }
    if ((partData as any).ctaButtonLabel) {
      messageMetadata.ctaButtonLabel = (partData as any).ctaButtonLabel;
    }
    if ((partData as any).flowId) {
      messageMetadata.flowId = (partData as any).flowId;
    }
    if ((partData as any).flowCta) {
      messageMetadata.flowCta = (partData as any).flowCta;
    }
    if ((partData as any).buttonLabel) {
      messageMetadata.buttonLabel = (partData as any).buttonLabel;
    }
    if ((partData as any).listSectionTitle) {
      messageMetadata.listSectionTitle = (partData as any).listSectionTitle;
    }

    // WA media fields — explicit URL/caption/filename override for image/video/audio/document parts
    if ((partData as any).mediaUrl) {
      messageMetadata.mediaUrl = context.evaluateExpression((partData as any).mediaUrl);
    }
    if ((partData as any).caption) {
      messageMetadata.caption = context.evaluateExpression((partData as any).caption);
    }
    if ((partData as any).filename) {
      messageMetadata.filename = (partData as any).filename;
    }

    if (partData.mediaAlt) {
      messageMetadata.mediaAlt = partData.mediaAlt;
    }

    // Only add richCard/richCards if they exist
    if (
      partData.richCards &&
      Array.isArray(partData.richCards) &&
      partData.richCards.length > 0
    ) {
      // Multi-card: store full array + keep first card as richCard for backward-compat
      messageMetadata.richCards = partData.richCards;
      messageMetadata.richCard = partData.richCards[0];
    } else if (partData.richCard) {
      // Legacy single-card: promote to richCards array as well
      messageMetadata.richCards = partData.richCards;
      messageMetadata.richCards = [partData.richCard];
    }

    if (partData.richCard || partData.richCards) {
      const rc = messageMetadata.richCards;
      messageMetadata.richCards = {
        ...rc,
        title: rc.title ? context.evaluateExpression(rc.title) : rc.title,
        subtitle: rc.subtitle
          ? context.evaluateExpression(rc.subtitle)
          : rc.subtitle,
        formattedText: rc.formattedText
          ? context.evaluateExpression(rc.formattedText)
          : rc.formattedText,
        imageUrl: rc.imageUrl
          ? context.evaluateExpression(rc.imageUrl)
          : rc.imageUrl,
        imageAlt: rc.imageAlt
          ? context.evaluateExpression(rc.imageAlt)
          : rc.imageAlt,
        buttons: rc.buttons?.map((btn: any) => ({
          ...btn,
          title: btn.title ? context.evaluateExpression(btn.title) : btn.title,
          url: btn.url ? context.evaluateExpression(btn.url) : btn.url,
        })),
      };
    }

    // Add table config and data if this is a table message
    if (contentType === "table" && tableConfig) {
      messageMetadata.tableConfig = tableConfig;
      messageMetadata.tableData = tableData;
      // Use tableConfig.emptyMessage if set, otherwise fall back to global data missing message
      messageMetadata.dataMissingMessage =
        tableConfig.emptyMessage || (await context.getDataMissingMessage());
      console.log(
        `[MessageNodeHandler] Added table to message: ${tableData.length} rows, mode=${tableConfig.mode}`,
      );
    }

    // Handle list content type - extract and process list data
    let listConfig: any = undefined;
    let listData: any[] = [];

    // Also process list config when WA list_message inherits listConfig from the base web part
    const effectiveListContentType =
      contentType === "list" ||
      ((partData as any).interactiveType === "list_message" && !!(partData as any).listConfig && !(partData as any).listDataVariable)
        ? "list"
        : contentType;

    if (effectiveListContentType === "list" && partData.listConfig) {
      console.log(`[MessageNodeHandler] LIST processing started`);
      console.log(
        `[MessageNodeHandler] Raw listConfig:`,
        JSON.stringify(partData.listConfig, null, 2),
      );
      listConfig = { ...partData.listConfig };

      // Determine if this is manual mode (has items array)
      const isManualMode =
        listConfig.mode === "manual" ||
        (listConfig.items && Array.isArray(listConfig.items));

      if (isManualMode && listConfig.items) {
        // Manual mode: use items directly, evaluating {{var}} patterns in string fields
        listData = listConfig.items.map((item: any) => {
          if (typeof item === "string") return context.evaluateExpression(item);
          if (typeof item === "object" && item !== null) {
            const evaluated: any = { ...item };
            for (const [key, val] of Object.entries(evaluated)) {
              if (typeof val === "string")
                evaluated[key] = context.evaluateExpression(val);
            }
            return evaluated;
          }
          return item;
        });
        console.log(
          `[MessageNodeHandler] Manual list: ${listData.length} items`,
        );
      } else {
        // Dynamic mode - extract data from content or auto-detect from field keys
        let dataSource: string | null = null;
        console.log(
          `[MessageNodeHandler] LIST mode: dynamic (auto-detecting data source)`,
        );

        // First, try to get data source from raw content template (before evaluation)
        const rawContent = partData.content || "";
        console.log(
          `[MessageNodeHandler] Raw content for data source detection: "${rawContent}"`,
        );
        if (rawContent && rawContent.trim()) {
          // Extract variable path from template like {{generalFAQs.faqs}}
          const varMatch = rawContent.trim().match(/^\{\{([^}]+)\}\}$/);
          if (varMatch) {
            dataSource = varMatch[1];
            console.log(
              `[MessageNodeHandler] Data source from content: "${dataSource}"`,
            );
          }
        }

        if (!dataSource) {
          console.log(
            `[MessageNodeHandler] No data source in content, checking field keys for [?] pattern...`,
          );
          // Auto-detect data source from field keys with [?] pattern
          if (listConfig.fields && listConfig.fields.length > 0) {
            const firstField = listConfig.fields[0];
            console.log(
              `[MessageNodeHandler] First field key: "${firstField.key}"`,
            );
            if (firstField.key && firstField.key.includes("[?]")) {
              let fieldKey = firstField.key;

              // Extract data source from pattern
              // Handles both: {{apiResponsetest.data[?].id}} and apiResponsetest.data[?].id

              // First, remove {{ }} wrapper if present
              fieldKey = fieldKey.replace(/\{\{|\}\}/g, "");

              // Now extract the data source (everything before [?])
              const match = fieldKey.match(/^([a-zA-Z0-9_.]+)/);
              if (match) {
                dataSource = match[1]; // Extract "apiResponsetest.data"
                console.log(
                  `[MessageNodeHandler] ✓ Auto-detected data source from list field keys: "${dataSource}"`,
                );
              } else {
                console.log(
                  `[MessageNodeHandler] Failed to extract data source from field key pattern`,
                );
              }
            } else {
              console.log(
                `[MessageNodeHandler] First field key does not contain [?] pattern`,
              );
            }
          } else {
            console.log(`[MessageNodeHandler] No fields defined in listConfig`);
          }
        }

        // Extract data using the data source
        if (dataSource) {
          console.log(
            `[MessageNodeHandler] Extracting data from context using path: "${dataSource}"`,
          );
          const allVars = context.getAllVariables();
          console.log(
            `[MessageNodeHandler] Available context variables:`,
            Object.keys(allVars),
          );
          
          // Debug: Show the apiResponse structure if it exists
          if (allVars.apiResponse) {
            console.log(`[MessageNodeHandler] ✓ apiResponse variable exists in context`);
            console.log(`[MessageNodeHandler] apiResponse keys:`, Object.keys(allVars.apiResponse));
            console.log(`[MessageNodeHandler] apiResponse type:`, typeof allVars.apiResponse);
            if (allVars.apiResponse.applications) {
              console.log(`[MessageNodeHandler] ✓ apiResponse.applications exists`);
              console.log(`[MessageNodeHandler] apiResponse.applications is Array:`, Array.isArray(allVars.apiResponse.applications));
              console.log(`[MessageNodeHandler] apiResponse.applications.length:`, allVars.apiResponse.applications.length);
            } else {
              console.warn(`[MessageNodeHandler] ⚠️ apiResponse.applications is undefined/null!`);
              console.log(`[MessageNodeHandler] Full apiResponse structure:`, JSON.stringify(allVars.apiResponse, null, 2).substring(0, 800));
            }
          } else {
            console.warn(`[MessageNodeHandler] ⚠️ apiResponse variable does NOT exist in context!`);
          }
          
          const rawData = getValueByPath(allVars, dataSource);
          console.log(
            `[MessageNodeHandler] getValueByPath("${dataSource}") returned (type: ${typeof rawData}, isArray: ${Array.isArray(rawData)}):`,
            rawData
              ? JSON.stringify(rawData).substring(0, 200) + "..."
              : "null",
          );

          if (Array.isArray(rawData)) {
            listData = rawData;
          } else if (rawData && typeof rawData === "object") {
            listData = rawData.data || [];
          }

          console.log(
            `[MessageNodeHandler] ✓ List data extracted: ${listData.length} items from "${dataSource}"`,
          );
          if (listData.length > 0) {
            console.log(
              `[MessageNodeHandler] Sample item [0]:`,
              JSON.stringify(listData[0], null, 2),
            );
          } else {
            console.warn(`[MessageNodeHandler] ⚠️ listData is empty! Check if getValueByPath is working correctly for nested paths.`);
          }
        } else {
          console.log(
            `[MessageNodeHandler] ✗ No data source found for dynamic list, listData will be empty`,
          );
        }
      }

      // Set mode if not explicitly set
      if (!listConfig.mode) {
        listConfig.mode = isManualMode ? "manual" : "dynamic";
      }

      // If itemTemplate is defined but no fields, derive fields from the template
      // e.g. itemTemplate "{{question}}" → fields [{ key: "question" }]
      if (
        listConfig.mode === "dynamic" &&
        !listConfig.fields &&
        listConfig.itemTemplate
      ) {
        const templateVars = listConfig.itemTemplate.match(/\{\{([^}]+)\}\}/g);
        if (templateVars && templateVars.length > 0) {
          listConfig.fields = templateVars.map((v: string) => ({
            key: v.replace(/\{\{|\}\}/g, "").trim(),
          }));
        }
      }

      // Process list fields for dynamic mode - extract field names from [?] patterns
      if (listConfig.mode === "dynamic" && listConfig.fields) {
        console.log(
          `[MessageNodeHandler] Processing ${listConfig.fields.length} field(s) to extract field names from [?] patterns...`,
        );
        listConfig.fields = listConfig.fields.map((field: any, idx: number) => {
          console.log(
            `[MessageNodeHandler]   Field ${idx + 1}: original key="${field.key}"`,
          );
          // If field key has [?] pattern, extract just the field name
          if (
            field.key &&
            (field.key.includes("[?]") || field.key.includes("{{"))
          ) {
            let fieldKey = field.key;

            // Remove {{ }} wrapper if present
            fieldKey = fieldKey.replace(/\{\{|\}\}/g, "");
            console.log(
              `[MessageNodeHandler]     After removing {{ }}: "${fieldKey}"`,
            );

            // Extract field name after [?]. (e.g., "data[?].id" → "id")
            const fieldMatch = fieldKey.match(/\[\?\]\.([a-zA-Z0-9_]+)$/);
            if (fieldMatch) {
              console.log(
                `[MessageNodeHandler]     ✓ Extracted field after [?].: "${fieldMatch[1]}"`,
              );
              return { ...field, key: fieldMatch[1], originalKey: field.key };
            }
            // Fallback: try to extract after the last dot
            const lastDotMatch = fieldKey.match(/\.([a-zA-Z0-9_]+)$/);
            if (lastDotMatch) {
              console.log(
                `[MessageNodeHandler]     ✓ Extracted field after last dot: "${lastDotMatch[1]}"`,
              );
              return { ...field, key: lastDotMatch[1], originalKey: field.key };
            }
            console.log(
              `[MessageNodeHandler]     No extraction pattern matched, keeping original`,
            );
          }
          return { ...field };
        });
        console.log(
          `[MessageNodeHandler] ✓ Processed list fields:`,
          listConfig.fields.map((f: any) => ({
            key: f.key,
            originalKey: f.originalKey,
          })),
        );
      }

      // Evaluate list field labels for {{variable}} replacement
      if (listConfig.fields) {
        listConfig.fields = listConfig.fields.map((field: any) => ({
          ...field,
          label:
            field.label && typeof field.label === "string"
              ? context.evaluateExpression(field.label)
              : field.label,
        }));
      }

      // Evaluate top-level list label for {{variable}} replacement
      if (listConfig.label && typeof listConfig.label === "string") {
        listConfig.label = context.evaluateExpression(listConfig.label);
      }

      console.log(
        `[MessageNodeHandler] List config: mode=${listConfig.mode}, fields=${listConfig.fields?.length || 0}, dataItems=${listData.length}`,
      );
    }

    // Add list config and data if this is a list message
    if (effectiveListContentType === "list" && listConfig) {
      messageMetadata.listConfig = listConfig;
      messageMetadata.listData = listData;
      // Use listConfig.emptyMessage if set, otherwise fall back to global data missing message
      messageMetadata.dataMissingMessage =
        listConfig.emptyMessage || (await context.getDataMissingMessage());
      // For manual mode, also pass items
      if (listConfig.mode === "manual") {
        messageMetadata.listItems = listData;
      }
      console.log(
        `[MessageNodeHandler] Added list to message: ${listData.length} items, mode=${listConfig.mode}`,
      );
    }

    // Resolve WA list_message dynamic data variable (or use inherited list data)
    if ((partData as any).interactiveType === "list_message") {
      // When no listDataVariable is set and no inherited listData, fall back to the
      // connected button_list node's buttons so WA list rows carry the correct action IDs.
      // WAOutputConverter already converts buttons → WA list with id=action, title=label.
      if (!(partData as any).listDataVariable && !messageMetadata.listData?.length && this.workflow) {
        const noneEdge = this.workflow.edges.find(
          (e: WorkflowEdge) =>
            (e.source === node.id || e.source === node.name) &&
            e.sourceHandle !== "side-buttons",
        );
        if (noneEdge) {
          const btnListNode = this.workflow.nodes.find(
            (n: WorkflowNode) => n.id === noneEdge.target || n.name === noneEdge.target,
          );
          if (btnListNode && btnListNode.type === "button_list" && Array.isArray(btnListNode.data?.buttons)) {
            const btns: Button[] = btnListNode.data.buttons.map((b: any) => ({
              label: context.evaluateExpression(b.label || ""),
              action: context.evaluateExpression(b.action || ""),
              description: b.description,
            }));
            buttons = btns;
            messageMetadata.interactiveType = "list_message";
            console.log(`[MessageNodeHandler] WA list_message: loaded ${btns.length} rows from button_list node ${btnListNode.id}`);
          }
        }
      }

      if ((partData as any).listDataVariable) {
        // Explicit variable override
        // If the config used a field-accessor pattern like {{arr[?].field}}, extract just the base
        // array path so we get full objects (not just the mapped field values).
        const listDataVarRaw: string = (partData as any).listDataVariable ?? "";
        const listDataClean = listDataVarRaw.replace(/^\{\{|\}\}$/g, "");
        const bracketQIdx = listDataClean.indexOf("[?]");
        let rawListData: any;
        if (bracketQIdx !== -1) {
          // e.g. "questionList.faqs[?].question" → base = "questionList.faqs"
          const basePath = listDataClean.slice(0, bracketQIdx);
          rawListData = getValueByPath(context.getAllVariables(), basePath);
        } else {
          const varPath = context.evaluateExpression(listDataVarRaw);
          if (typeof varPath === "string") {
            rawListData = getValueByPath(context.getAllVariables(), varPath.replace(/^\{\{|\}\}$/g, ""));
          } else {
            rawListData = varPath; // already resolved to array/object
          }
        }
        const resolvedListData = Array.isArray(rawListData) ? rawListData : (rawListData?.data ?? []);
        if (resolvedListData.length > 0) {
          messageMetadata.listData = resolvedListData;
          messageMetadata.interactiveType = "list_message";
          if ((partData as any).listTitleField) {
            messageMetadata.listTitleField = (partData as any).listTitleField;
          }
          console.log(`[MessageNodeHandler] WA list_message: resolved ${resolvedListData.length} rows from listDataVariable, titleField="${(partData as any).listTitleField ?? "auto"}"`);
        }
      } else if (messageMetadata.listData && messageMetadata.listData.length > 0) {
        // Inherited list data from base web listConfig — mark as list_message for WAOutputConverter
        messageMetadata.interactiveType = "list_message";
        if ((partData as any).listTitleField) {
          messageMetadata.listTitleField = (partData as any).listTitleField;
        }
        console.log(`[MessageNodeHandler] WA list_message: using inherited list data (${messageMetadata.listData.length} rows) from web listConfig, titleField="${(partData as any).listTitleField ?? "auto"}"`);
      }
    }

    // Handle filtered_list content type - generic configurable list with search/filter/actions
    if (contentType === "filtered_list" && partData.filteredListConfig) {
      const flc = { ...partData.filteredListConfig };
      // Evaluate string fields for {{variable}} replacement
      if (flc.title) flc.title = context.evaluateExpression(flc.title);
      if (flc.emptyMessage)
        flc.emptyMessage = context.evaluateExpression(flc.emptyMessage);
      if (flc.columns) {
        flc.columns = flc.columns.map((col: any) => ({
          ...col,
          label:
            col.label && typeof col.label === "string"
              ? context.evaluateExpression(col.label)
              : col.label,
        }));
      }
      const rawData = getValueByPath(context.getAllVariables(), flc.dataSource);
      const flData: any[] = Array.isArray(rawData)
        ? rawData
        : rawData?.data || [];
      messageMetadata.filteredListConfig = flc;
      messageMetadata.filteredListData = flData;
      console.log(
        `[MessageNodeHandler] filtered_list: ${flData.length} items from "${flc.dataSource}"`,
      );
    }


    // Handle richList content type - custom templated list
    if (contentType === "richList" && partData.richListConfig) {
      const rlc = partData.richListConfig;
      const resolvedTemplate = rlc.template ? context.evaluateExpression(rlc.template) : "";
      const resolvedEmptyMsg = rlc.emptyMessage ? context.evaluateExpression(rlc.emptyMessage) : "";
      let richListData: any[] = [];
      if (rlc.mode === "dynamic" && rlc.dataSource) {
        const rawData = context.getAllVariables();
        const parts = rlc.dataSource.split(".");
        let val: any = rawData;
        for (const p of parts) {
          if (val && typeof val === "object") val = val[p];
          else { val = undefined; break; }
        }
        richListData = Array.isArray(val) ? val : (val?.data || []);
      } else if (rlc.mode === "static" && rlc.itemsJson) {
        try { richListData = JSON.parse(rlc.itemsJson); } catch { richListData = []; }
      }
      messageMetadata.richListConfig = { ...rlc, template: resolvedTemplate, emptyMessage: resolvedEmptyMsg };
      messageMetadata.richListData = richListData;
      console.log(`[MessageNodeHandler] richList: ${richListData.length} items, template=${resolvedTemplate.substring(0,60)}`);
    }


    // Handle richList content type - custom templated list
    if (contentType === "richList" && partData.richListConfig) {
      const rlc = partData.richListConfig;
      const resolvedTemplate = rlc.template ? context.evaluateExpression(rlc.template) : "";
      const resolvedEmptyMsg = rlc.emptyMessage ? context.evaluateExpression(rlc.emptyMessage) : "";
      let richListData: any[] = [];
      if (rlc.mode === "dynamic" && rlc.dataSource) {
        const rawData = context.getAllVariables();
        const parts = rlc.dataSource.split(".");
        let val: any = rawData;
        for (const p of parts) {
          if (val && typeof val === "object") val = val[p];
          else { val = undefined; break; }
        }
        richListData = Array.isArray(val) ? val : (val?.data || []);
      } else if (rlc.mode === "static" && rlc.itemsJson) {
        try { richListData = JSON.parse(rlc.itemsJson); } catch { richListData = []; }
      }
      messageMetadata.richListConfig = { ...rlc, template: resolvedTemplate, emptyMessage: resolvedEmptyMsg };
      messageMetadata.richListData = richListData;
      console.log(`[MessageNodeHandler] richList: ${richListData.length} items, template=${resolvedTemplate.substring(0,60)}`);
    }

    // Handle link content type - add link config to metadata
    // Fall back to node.data.linkConfig when linkConfig is on the top-level data object
    // instead of inside parts[i] (mixed format produced by some workflow editor versions)
    const resolvedLinkConfig = partData.linkConfig || node.data?.linkConfig;
    if (contentType === "link" && resolvedLinkConfig) {
      // Evaluate link properties to support variables
      messageMetadata.linkConfig = {
        url: context.evaluateExpression(resolvedLinkConfig.url || ""),
        label: context.evaluateExpression(
          resolvedLinkConfig.label || resolvedLinkConfig.url || "",
        ),
        openIn: resolvedLinkConfig.openIn || "newTab",
      };
      console.log(
        `[MessageNodeHandler] Added link to message:`,
        messageMetadata.linkConfig,
      );
    }

    // Handle progress content type - add progress bar configuration
    if (contentType === "progress" && partData.progressConfig) {
      const progressConfig: any = { ...partData.progressConfig };

      // Evaluate current and total values (they can be variables or direct values)
      if (progressConfig.current !== undefined) {
        const currentVal = context.evaluateExpression(
          String(progressConfig.current),
        );
        progressConfig.current = isNaN(Number(currentVal))
          ? currentVal
          : Number(currentVal);
      }
      if (progressConfig.total !== undefined) {
        const totalVal = context.evaluateExpression(
          String(progressConfig.total),
        );
        progressConfig.total = isNaN(Number(totalVal))
          ? totalVal
          : Number(totalVal);
      }
      if (progressConfig.percentage !== undefined) {
        const percentVal = context.evaluateExpression(
          String(progressConfig.percentage),
        );
        progressConfig.percentage = isNaN(Number(percentVal))
          ? 0
          : Number(percentVal);
      }

      // Calculate percentage if current and total are provided but percentage is not
      if (
        progressConfig.current !== undefined &&
        progressConfig.total !== undefined &&
        typeof progressConfig.current === "number" &&
        typeof progressConfig.total === "number" &&
        progressConfig.total > 0
      ) {
        progressConfig.calculatedPercentage = Math.min(
          100,
          Math.max(0, (progressConfig.current / progressConfig.total) * 100),
        );
      }

      // Evaluate label if it's a template
      if (progressConfig.label) {
        progressConfig.label = context.evaluateExpression(progressConfig.label);
      }

      messageMetadata.progressConfig = progressConfig;
      // console.log(`[MessageNodeHandler] Added progress bar to message:`, progressBar);
    }

    // Handle kya_pdf_download content type - generate PDF and provide download
    if (contentType === "kya_pdf_download") {
      console.log(
        `[MessageNodeHandler] Handling KYA PDF download for node ${node.id}`,
      );

      // Get configuration
      const pdfConfig = partData.kyaPDFConfig || {};
      const resultsVariable = pdfConfig.resultsVariable || "kyaResults";
      const answersVariable = pdfConfig.answersVariable || "allAnswers";
      const questionsVariable = pdfConfig.questionsVariable || "kyaQuestions";
      const includeDisclaimer = pdfConfig.includeDisclaimer !== false;
      const includeAnswers = pdfConfig.includeAnswers !== false;
      const filename = pdfConfig.filename || "KYA-Report.pdf";
      const title = pdfConfig.title || "Know Your Approvals Report";

      // Get results, answers, and questions from context
      const results = context.getVariable(resultsVariable) as
        | KYAResultsData
        | undefined;
      const allAnswers = context.getVariable(answersVariable) as
        | Record<string, Record<string, any>>
        | undefined;
      const kyaQuestions = context.getVariable(questionsVariable) as
        | any[]
        | undefined;

      console.log(
        `[MessageNodeHandler] KYA Results:`,
        results?.approvals?.length,
        `approvals`,
      );
      console.log(
        `[MessageNodeHandler] KYA Answers:`,
        allAnswers ? Object.keys(allAnswers).length : 0,
        `groups`,
      );

      if (results && results.approvals && results.approvals.length > 0) {
        try {
          // Extract entity information from answers and questions
          const entityInfo = extractEntityInfo(
            allAnswers || {},
            kyaQuestions || [],
          );

          // Convert allAnswers to KYAAnswer[] format for PDF generator
          const answers: KYAAnswer[] = [];
          if (allAnswers && kyaQuestions) {
            for (const [groupIdx, groupAnswers] of Object.entries(allAnswers)) {
              const group = kyaQuestions[parseInt(groupIdx)];
              if (!group) continue;

              if (group.questions) {
                for (const [subIdx, answer] of Object.entries(
                  groupAnswers as Record<string, any>,
                )) {
                  const question = group.questions[parseInt(subIdx)];
                  if (question?.content?.label) {
                    answers.push({
                      question: question.content.label,
                      answer: Array.isArray(answer)
                        ? answer.join(", ")
                        : String(answer),
                      category: group.content?.label,
                    });
                  }
                }
              }
            }
          }

          // Generate PDF blob for download with entity info
          const { generateKYAPDFBlob } =
            await import("@/Components/pdf-generator/KYAPDFGenerator");
            await import("@/Components/pdf-generator/KYAPDFGenerator");
          const pdfBlob = await generateKYAPDFBlob({
            results: {
              ...results,
              entityInfo:
                Object.keys(entityInfo).length > 0 ? entityInfo : undefined,
            },
            answers,
            includeDisclaimer,
            includeAnswers,
            title,
          });

          // Create object URL for the PDF blob
          const pdfUrl = URL.createObjectURL(pdfBlob);

          // Add PDF data to message metadata
          messageMetadata.pdfData = {
            url: pdfUrl,
            filename: filename,
            title: title,
          };

          console.log(
            `[MessageNodeHandler] Generated KYA PDF blob, URL:`,
            pdfUrl,
          );

          // Track journey
          context.trackJourneyStep("KYA PDF Generated");

          // Add to history
          context.addToHistory(node.id, node.type, null, {
            action: "kya_pdf_download",
            resultsCount: results.approvals.length,
            filename,
            entityInfo,
          });
        } catch (error) {
          console.error(
            `[MessageNodeHandler] Error generating KYA PDF:`,
            error,
          );
          messageMetadata.pdfError =
            "Failed to generate PDF. Please try again.";
        }
      } else {
        console.warn(
          `[MessageNodeHandler] No KYA results found in variable "${resultsVariable}"`,
        );
        messageMetadata.pdfError =
          "No KYA results available. Please complete the questionnaire first.";
      }

      // Add download message if configured
      if (pdfConfig.downloadMessage) {
        content = context.evaluateExpression(pdfConfig.downloadMessage);
      } else {
        content =
          "Your KYA Report is ready! Click the button below to download.";
      }

      // Add showPdfDownload flag
      messageMetadata.showPdfDownload = true;
    }

    // Handle customCode content type - custom HTML/JS component rendered in iframe
    if (contentType === "customCode" && partData.customCodeConfig) {
      const ccc = partData.customCodeConfig;
      const resolvedCode = ccc.code ? context.evaluateExpression(ccc.code) : "";
      messageMetadata.code = resolvedCode;
      messageMetadata.language = ccc.language || "html";
      messageMetadata.label = ccc.label || "Custom Component";
      console.log(`[MessageNodeHandler] customCode: language=${messageMetadata.language}, codeLength=${resolvedCode.length}`);
    }

    // Handle approval snippet generation (from side button action)
    // Check if there's side button data indicating snippet request
    const sideButtonData = context.getVariable("__sideButtonData");
    if (sideButtonData && sideButtonData._snippetRequest) {
      console.log(
        `[MessageNodeHandler] Handling approval snippet request for:`,
        sideButtonData,
      );

      const approval = sideButtonData as KYAApproval;
      const resultsVariable =
        partData.kyaPDFConfig?.resultsVariable || "kyaResults";
      const results = context.getVariable(resultsVariable) as
        | KYAResultsData
        | undefined;

      if (results && results.approvals) {
        // Find the index of this approval
        const approvalIndex = results.approvals.findIndex(
          (a) => a.id === approval.id,
        );

        if (approvalIndex >= 0) {
          try {
            const { generateApprovalSnippetBlob } =
              await import("@/Components/pdf-generator/KYAPDFGenerator");
              await import("@/Components/pdf-generator/KYAPDFGenerator");
            const snippetBlob = await generateApprovalSnippetBlob(
              approval,
              approvalIndex + 1,
            );
            const snippetUrl = URL.createObjectURL(snippetBlob);

            messageMetadata.pdfData = {
              url: snippetUrl,
              filename: `KYA-Snippet-${approvalIndex + 1}-${approval.form_title?.replace(/[^a-z0-9]/gi, "-")}.pdf`,
              title: `${approval.form_title} - Details`,
            };

            console.log(
              `[MessageNodeHandler] Generated approval snippet for:`,
              approval.form_title,
            );
          } catch (error) {
            console.error(
              `[MessageNodeHandler] Error generating approval snippet:`,
              error,
            );
            messageMetadata.pdfError =
              "Failed to generate snippet. Please try again.";
          }
        }
      }

      // Clear the snippet request flag
      context.setVariable("__sideButtonData", undefined);
    }

    // Add side button config to metadata if it exists.
    // For list/table parts, fall back to the parent node's sideButtonConfig if the part itself doesn't have one.
    // This is needed because the frontend reads message.metadata.sideButtonConfig.saveAs to store row data on click.
    const nodeData = node.data as MessageNodeData;
    const effectiveSideButtonConfig =
      partData.sideButtonConfig ||
      ((contentType === "list" || contentType === "table") ? nodeData?.sideButtonConfig : null);
    if (effectiveSideButtonConfig) {
      messageMetadata.sideButtonConfig = {
        enabled: true,
        saveAs: effectiveSideButtonConfig.saveAs || "",
        additionalJson: (effectiveSideButtonConfig as any).additionalJson || "",
      };
      console.log(
        `[MessageNodeHandler] Added sideButtonConfig to message:`,
        messageMetadata.sideButtonConfig,
      );
    }

    // Add nodeId to metadata so side button clicks can route back to the correct message node
    messageMetadata.nodeId = node.id;
    // console.log(`[MessageNodeHandler] Added nodeId to message metadata: ${nodeId}`);

    // Check for pending question and include its validation metadata for the input field
    const pendingQuestion = context.getVariable(
      "_pendingQuestion",
    ) as PendingQuestion;
    const pendingFileUpload = context.getVariable(
      "_pendingFileUpload",
    ) as PendingFileUpload;
    if (pendingQuestion && userInputExecuteButton) {
      // Add validation metadata to the message so the frontend can apply input restrictions
      messageMetadata.awaitingInput = true;
      messageMetadata.awaitingTextInput = true;
      messageMetadata.placeholder = pendingQuestion.placeholder;
      messageMetadata.validation = pendingQuestion.validation;
      console.log(
        `[MessageNodeHandler] Added validation metadata to message:`,
        messageMetadata.validation,
      );
    }

    // Handle checkbox/radio input type
    if (partData.inputType === "checkbox" || partData.inputType === "radio") {
      // Resolve options: use dynamicOptions expression first, fall back to static options array
      let options = partData.options || [];
      if (partData.dynamicOptions) {
        const resolved = context.evaluateExpression(partData.dynamicOptions);
        if (Array.isArray(resolved) && resolved.length > 0) {
          options = resolved;
          console.log(
            `[MessageNodeHandler] Resolved ${options.length} dynamic options from: ${partData.dynamicOptions}`,
          );
        }
      }
      const saveAs = partData.saveAs || `${node.id}_selection`;

      // Store the pending checkbox/radio state for later input processing
      context.setVariable("_pendingCheckboxRadio", {
        nodeId: node.id,
        saveAs,
        inputType: partData.inputType,
        options,
        question: content,
        minSelections: partData.minSelections,
        maxSelections: partData.maxSelections,
        required: partData.required,
      } as PendingCheckboxRadio);

      // Add checkbox/radio metadata to the message
      messageMetadata.inputType = partData.inputType;
      messageMetadata.inputOptions = options;
      messageMetadata.inputQuestion = content;
      messageMetadata.minSelections = partData.minSelections;
      messageMetadata.maxSelections = partData.maxSelections;
      messageMetadata.required = partData.required;
      messageMetadata.awaitingInput = true;

      console.log(
        `[MessageNodeHandler] Added ${partData.inputType} input to message with ${options.length} options`,
      );
    }

    // Check for pending file upload and include its metadata for the attachment button
    if (pendingFileUpload) {
      messageMetadata.awaitingFileUpload = true;
      messageMetadata.allowedTypes = pendingFileUpload.allowedTypes;
      messageMetadata.maxSize = pendingFileUpload.maxSize;
      messageMetadata.maxFiles = pendingFileUpload.maxFiles;
      messageMetadata.required = pendingFileUpload.required;
      console.log(`[MessageNodeHandler] Added file upload metadata to message`);
    }

    // Handle side buttons for table/list messages (also for WA list_message parts)
    let sideButtons: Button[] = [];
    if (this.workflow && (contentType === "table" || contentType === "list" ||
        (partData as any).interactiveType === "list_message")) {
      // Find edges connected to "side-buttons" handle from this node
      const sideButtonEdges = this.workflow.edges.filter(
        (e: WorkflowEdge) =>
          (e.source === node.id || e.source === node.name) &&
          e.sourceHandle === "side-buttons",
      );

      if (sideButtonEdges.length > 0) {
        // For each side button edge, find the target button node and extract its buttons
        for (const edge of sideButtonEdges) {
          const targetNode = this.workflow.nodes.find(
            (n: WorkflowNode) => n.id === edge.target || n.name === edge.target,
          );

          if (targetNode && targetNode.type === "button_list") {
            const targetButtons = targetNode.data?.buttons || [];
            // Add each button as a side button
            targetButtons.forEach((btn: any) => {
              sideButtons.push({
                label: context.evaluateExpression(btn.label || ""),
                action: context.evaluateExpression(btn.action || ""),
                icon: btn.icon,
                data: btn.data,
              });
            });
          }
        }
        console.log(
          `[MessageNodeHandler] Found ${sideButtons.length} side buttons for ${node.id}`,
        );
      }
    }

    const message = this.createMessage(content, buttons, messageMetadata);

    // Add side buttons to message metadata if they exist
    if (sideButtons.length > 0) {
      message.sideButtons = sideButtons;
      console.log(
        `[MessageNodeHandler] Added ${sideButtons.length} side buttons to message:`,
        sideButtons,
      );
    }

    // Debug: Log full message structure for link content type
    if (contentType === "link") {
      message.content = "";
      console.log(
        `[MessageNodeHandler] Full message object for link:`,
        JSON.stringify(message, null, 2),
      );
    }

    // Message nodes should NOT wait - continue workflow automatically
    // Only rich card nodes should wait (for button interaction)
    // Also wait for checkbox/radio input
    const hasRichListActions = contentType === 'richList';
    const hasCheckboxRadio =
      partData.inputType === "checkbox" || partData.inputType === "radio";
    // WA list_message must await — the row selection comes back as the button action
    const hasWAListMessage =
      (partData as any).interactiveType === "list_message" &&
      !!messageMetadata.interactiveType;
    // Web contentType:"list" with side buttons running on WA also must await —
    // WAOutputConverter encodes side button actions in row IDs, so engine must stay
    // at this node to receive the decoded side-button input when a row is selected.
    const platform = (context.getVariable("__platform") as string) ?? "web";
    const hasWANativeList =
      platform !== "web" &&
      contentType === "list" &&
      sideButtons.length > 0 &&
      !!messageMetadata.listData?.length;
    const awaitingInput = hasRichListActions || hasCheckboxRadio || hasWAListMessage || hasWANativeList;

    return { message, awaitingInput };
  }

  /**
   * Validate user input against pending question's validation rules
   */
  private validatePendingQuestionInput(
    input: any,
    pendingQuestion: PendingQuestion,
  ): { isValid: boolean; error?: string } {
    // Trim string input
    const inputValue = typeof input === "string" ? input.trim() : input;

    // Required check
    if (pendingQuestion.validation?.required && !inputValue) {
      return { isValid: false, error: "This field is required." };
    }

    // If empty and not required, skip other validations
    if (!inputValue) {
      return { isValid: true };
    }

    // Pattern validation (regex)
    if (pendingQuestion.validation?.pattern) {
      try {
        const regex = new RegExp(pendingQuestion.validation.pattern);
        if (!regex.test(inputValue)) {
          return {
            isValid: false,
            error: pendingQuestion.validation.errorMessage || "Invalid format.",
          };
        }
      } catch (e) {
        console.error(
          `[MessageNodeHandler] Invalid regex pattern: ${pendingQuestion.validation.pattern}`,
          e,
        );
        return {
          isValid: false,
          error: "Invalid validation pattern configuration.",
        };
      }
    }

    return { isValid: true };
  }

  /**
   * Validate uploaded files
   */
  private validateFiles(
    files: any[],
    pendingFileUpload: PendingFileUpload,
  ): { isValid: boolean; error?: string } {
    // Required check
    if (pendingFileUpload.required && (!files || files.length === 0)) {
      return { isValid: false, error: "File upload is required." };
    }

    // Check max files
    if (
      pendingFileUpload.maxFiles &&
      files.length > pendingFileUpload.maxFiles
    ) {
      return {
        isValid: false,
        error: `Maximum ${pendingFileUpload.maxFiles} file(s) allowed.`,
      };
    }

    // Validate each file
    for (const file of files) {
      // Check file type
      if (
        pendingFileUpload.allowedTypes &&
        pendingFileUpload.allowedTypes.length > 0
      ) {
        const fileExtension = this.getFileExtension(file.name || file.fileName);
        if (
          !pendingFileUpload.allowedTypes.includes(fileExtension.toLowerCase())
        ) {
          return {
            isValid: false,
            error: `File type .${fileExtension} is not allowed. Allowed types: ${pendingFileUpload.allowedTypes.join(", ").toUpperCase()}`,
          };
        }
      }

      // Check file size
      if (pendingFileUpload.maxSize && file.size > pendingFileUpload.maxSize) {
        const sizeMB = (pendingFileUpload.maxSize / (1024 * 1024)).toFixed(2);
        return {
          isValid: false,
          error: `File "${file.name || file.fileName}" exceeds maximum size of ${sizeMB} MB.`,
        };
      }
    }

    return { isValid: true };
  }

  /**
   * Get file extension
   */
  private getFileExtension(filename: string): string {
    return filename.slice(((filename.lastIndexOf(".") - 1) >>> 0) + 2);
  }

  /**
   * Validate checkbox/radio selections
   */
  private validateCheckboxRadioSelections(
    selections: string[],
    pending: PendingCheckboxRadio,
  ): { isValid: boolean; error?: string } {
    // Required check
    if (pending.required && selections.length === 0) {
      return {
        isValid: false,
        error: "This field is required. Please make a selection.",
      };
    }

    // If empty and not required, skip other validations
    if (selections.length === 0) {
      return { isValid: true };
    }

    // For checkbox, validate min/max selections
    if (pending.inputType === "checkbox") {
      if (pending.minSelections && selections.length < pending.minSelections) {
        return {
          isValid: false,
          error: `Please select at least ${pending.minSelections} option${pending.minSelections > 1 ? "s" : ""}.`,
        };
      }

      if (pending.maxSelections && selections.length > pending.maxSelections) {
        return {
          isValid: false,
          error: `Please select at most ${pending.maxSelections} option${pending.maxSelections > 1 ? "s" : ""}.`,
        };
      }
    }

    // For radio, ensure only one selection
    if (pending.inputType === "radio" && selections.length > 1) {
      return { isValid: false, error: "Please select only one option." };
    }

    // Validate that selections are valid options
    for (const selection of selections) {
      const isValidOption = pending.options.some(
        (opt, idx) =>
          selection === (idx + 1).toString() ||
          selection === opt.value ||
          selection === opt.label,
      );

      if (!isValidOption) {
        return {
          isValid: false,
          error: `"${selection}" is not a valid option. Please enter the option number or value.`,
        };
      }
    }

    return { isValid: true };
  }
}
