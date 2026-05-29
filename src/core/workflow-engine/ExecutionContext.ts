import { Session } from "next-auth";

export interface NodeHistory {
  nodeId: string;
  nodeType: string;
  timestamp: Date;
  userInput?: any;
  output?: any;
}

export class ExecutionContext {
  // Variables storage
  private variables: Map<string, any> = new Map();

  // User session
  public userSession: Session | null = null;

  // Current node being executed
  public currentNodeId: string | null = null;

  // Execution history
  public history: NodeHistory[] = [];

  // User journey tracking
  public userJourney: string[] = [];

  // Session metadata
  public sessionId?: string | number;
  public sessionStatus?: string;
  public workflowId?: string; // Added workflowId
  public workflowName?: string; // Name of the currently running workflow
  public chatbotConfig?: any; // Store chatbot configuration for error messages
  public dataMissingMessage?: string; // Cached "No results" error message
  public apiFailureMessage?: string; // Cached "API failure" error message
  public hasMissingVariables: boolean = false; // Track if any variables were missing during evaluation
  public departmentId?: string | number; // Department ID for iframe mode

  constructor(session?: Session, sessionId?: string | number, sessionStatus?: string, workflowId?: string, departmentId?: string | number) {
    this.userSession = session || null;
    this.sessionId = sessionId;
    this.sessionStatus = sessionStatus;
    this.workflowId = workflowId;
    this.departmentId = departmentId;
    // Set session_id in variables so it can be accessed via getVariable('session_id')
    if (sessionId !== undefined) {
      this.setVariable('session_id', sessionId);
    }
    // Set department_id in variables so it can be accessed via getVariable('department_id')
    if (departmentId !== undefined) {
      this.setVariable('department_id', departmentId);
    }
  }

  /**
   * Get user type based on session status
   * Returns: 'investor' | 'department_user' | 'anonymous'
   */
  getUserType(): 'investor' | 'department_user' | 'anonymous' {
    if (this.sessionStatus === 'department') return 'department_user';
    if (this.userSession?.user) return 'investor';
    return 'anonymous';
  }

  /**
   * Get current workflow ID
   */
  getWorkflowId(): string | undefined {
    return this.workflowId;
  }

  /**
   * Get data missing message for the current user type
   * Fetches from the error messages API using "No results" type
   */
  async getDataMissingMessage(): Promise<string> {
    // If not already cached, fetch from error messages API
    if (!this.dataMissingMessage) {
      try {
        const userType = this.getUserType();
        const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:3000';
        const response = await fetch(`${baseUrl}/api/configuration/error-messages/${userType}`);

        if (response.ok) {
          const result = await response.json();
          const { data } = result;

          if (data && Array.isArray(data)) {
            // Find the "No results" type error message
            const noResultsMsg = data.find((item: any) =>
              item.type?.toLowerCase() === 'no results'
            );

            if (noResultsMsg?.error_msg) {
              // Cache the message for future use
              this.dataMissingMessage = noResultsMsg.error_msg;
              return this.dataMissingMessage as string;
            }
          }
        }
      } catch (error) {
        console.error('[ExecutionContext] Failed to fetch data missing message:', error);
      }
    }

    // Return cached message or fallback
    return this.dataMissingMessage ?? "I coul`dn't find the information you're looking for. Could you please provide more details?";
  }

  /**
   * Get API failure message for the current user type
   * Fetches from the error messages API using "API failure" type
   */
  async getApiFailureMessage(): Promise<string> {
    // If not already cached, fetch from error messages API
    if (!this.apiFailureMessage) {
      try {
        const userType = this.getUserType();
        const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:3000';
        const response = await fetch(`${baseUrl}/api/configuration/error-messages/${userType}`);

        if (response.ok) {
          const result = await response.json();
          const { data } = result;

          if (data && Array.isArray(data)) {
            // Find the "API failure" type error message
            const apiFailureMsg = data.find((item: any) =>
              item.type?.toLowerCase() === 'api failure'
            );

            if (apiFailureMsg?.error_msg) {
              // Cache the message for future use
              this.apiFailureMessage = apiFailureMsg.error_msg;
              return this.apiFailureMessage as string;
            }
          }
        }
      } catch (error) {
        console.error('[ExecutionContext] Failed to fetch API failure message:', error);
      }
    }

    // Return cached message or fallback
    return this.apiFailureMessage ?? "Seems I can't fetch data now. Please try again.";
  }

  /**
   * Set a variable value
   */
  setVariable(key: string, value: any): void {
    this.variables.set(key, value);
  }

  /**
   * Get a variable value
   */
  getVariable(key: string): any {
    const value = this.variables.get(key);
    return value;
  }

  /**
   * Check if variable exists
   */
  hasVariable(key: string): boolean {
    return this.variables.has(key);
  }

  /**
   * Get all variables
   */
  getAllVariables(): Record<string, any> {
    return Object.fromEntries(this.variables);
  }

  /**
   * Set multiple variables at once
   */
  setVariables(vars: Record<string, any>): void {
    Object.entries(vars).forEach(([key, value]) => {
      this.variables.set(key, value);
    });
  }

  /**
   * Set a nested property in an object variable
   * Example: setNested('allAnswers', '0.1', 'Manufacturing')
   *          sets allAnswers["0"]["1"] = 'Manufacturing' (object with string keys)
   * IMPORTANT: This creates objects with STRING keys, not arrays with numeric indices
   */
  setNested(variableKey: string, path: string, value: any): void {
    let obj = this.getVariable(variableKey) || {};
    const keys = path.split('.');

    // Navigate/create each level, ensuring each is an object
    let current = obj;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];

      // If current is not an object, we need to convert it
      if (typeof current !== 'object' || current === null || Array.isArray(current)) {
        // This shouldn't happen with proper usage, but handle it gracefully
        current = {};
      }

      // If this is the last key, set the value
      if (i === keys.length - 1) {
        current[key] = value;
      } else {
        // If key doesn't exist or is not an object, create an object for it
        if (!(key in current) || typeof current[key] !== 'object' || current[key] === null || Array.isArray(current[key])) {
          current[key] = {};
        }
        current = current[key];
      }
    }

    this.setVariable(variableKey, obj);
  }

  /**
   * Check if a group should be displayed based on conditional logic
   * Looks at display_condition, depends_on, or similar fields in the group structure
   * Also checks question-level conditionals to determine if group should be shown
   */
  private shouldDisplayGroup(
    group: any,
    allAnswers: Record<string, Record<string, any>>,
    kyaQuestions: any[]
  ): boolean {
    // If no group, it's not visible
    if (!group) return false;

    const groupId = group.id || group.question_group_id || 'unknown';
    const groupLabel = group.content?.label || group.label || `Group ${groupId}`;

    

    // Check for various conditional display patterns at group level
    // Pattern 1: display_condition as a function/expression
    if (group.display_condition) {
      const result = this.evaluateDisplayCondition(group.display_condition, allAnswers, kyaQuestions);
      
      return result;
    }

    // Pattern 2: is_visible flag
    if (group.is_visible !== undefined) {
      const result = group.is_visible === true;
      
      return result;
    }

    // Pattern 3: depends_on - group depends on specific answers from previous groups
    if (group.depends_on && Array.isArray(group.depends_on)) {
      const result = this.checkDependencyConditions(group.depends_on, allAnswers, kyaQuestions);
      
      return result;
    }

    // Pattern 4: show_when - conditional logic object
    if (group.show_when) {
      const result = this.evaluateShowWhen(group.show_when, allAnswers, kyaQuestions);
      
      return result;
    }

    // Pattern 5: Filter groups based on user's approval parameter selection
    // Must run BEFORE question-level conditional check so param-filtered groups are skipped
    if (allAnswers && groupId !== undefined) {
      // Normalize text for matching (remove special chars, lowercase, trim)
      const normalizeText = (text: string): string => {
        return text.toLowerCase()
          .replace(/[^a-z0-9\s]/g, '') // Remove special characters
          .replace(/\s+/g, ' ') // Normalize whitespace
          .trim();
      };

      // Extract approval parameter selection from allAnswers.
      // allAnswers is a keyed map: { groupIndex: { subIndex: answer } }
      // The approval parameters are the answer at group 0, question 0 (first question-group).
      let userSelection: any = null;
      if (typeof allAnswers === 'string') {
        userSelection = allAnswers;
      } else if (Array.isArray(allAnswers) && allAnswers.length > 0) {
        userSelection = allAnswers;
      } else if (allAnswers && typeof allAnswers === 'object' && !Array.isArray(allAnswers)) {
        // Keyed map: allAnswers["0"]["0"] holds the approval parameter answer
        const firstGroup = allAnswers["0"] ?? allAnswers[0];
        if (firstGroup) {
          const firstAnswer = firstGroup["0"] ?? firstGroup[0];
          if (firstAnswer !== undefined && firstAnswer !== null && firstAnswer !== "") {
            userSelection = firstAnswer;
          }
        }
      }

      // Filter based on selection
      if (userSelection) {
        const selections = Array.isArray(userSelection) ? userSelection : [userSelection];
        const normalizedLabel = normalizeText(groupLabel);

        
        

        // Always show approval parameter question and general info
        if (normalizedLabel.includes('approval parameter') ||
          normalizedLabel.includes('choose your') ||
          normalizedLabel.includes('general information') ||
          normalizedLabel.includes('first question')) {
          
          return true;
        }

        // Check if any selection matches the group label exactly or partially
        const matches = selections.map((sel: any) => {
          const normalizedSelection = normalizeText(String(sel));
          const isExactMatch = normalizedLabel === normalizedSelection;
          const isPartialMatch = normalizedLabel.includes(normalizedSelection) || normalizedSelection.includes(normalizedLabel);
          return { sel, normalizedSelection, isExactMatch, isPartialMatch };
        });

        const hasMatch = matches.some(m => m.isExactMatch || m.isPartialMatch);

        if (!hasMatch) {
          console.info(`[KYA-DEBUG] Skipping group "${groupLabel}" (ID: ${groupId}) - No match for selections:`, selections);
          return false;
        } else {
          console.info(`[KYA-DEBUG] Showing group "${groupLabel}" (ID: ${groupId}) - Match found:`, matches.find(m => m.isExactMatch || m.isPartialMatch));
        }
        
      }
      
    }

    // Default: group is visible
    
    return true;
  }

  /**
   * Check if a specific question should be displayed
   */
  private shouldDisplayQuestion(
    question: any,
    allAnswers: Record<string, Record<string, any>>,
    kyaQuestions: any[]
  ): boolean {
    if (!question) return false;
    const qLabel = question.content?.label || question.label || "Unnamed Question";
    console.info(`[KYA-DEBUG] Checking visibility for question: "${qLabel}"`);

    // Check for display_if condition (root or nested in content)
    const displayIf = question.display_if || question.content?.display_if;
    if (displayIf) {
      console.info(`[KYA-DEBUG] Evaluating display_if for "${qLabel}"`);
      return this.evaluateDisplayCondition(displayIf, allAnswers, kyaQuestions);
    }

    // Check for depends_on (nested in content)
    const dependsOn = question.content?.depends_on;
    if (dependsOn && Array.isArray(dependsOn)) {
      console.info(`[KYA-DEBUG] Evaluating depends_on for "${qLabel}"`);
      return this.checkDependencyConditions(dependsOn, allAnswers, kyaQuestions);
    }

    // Check for data-is-conditional flag from API
    const isConditional = question.content?.['data-is-conditional'];
    if (isConditional == true || isConditional === 'true' || isConditional === '1') {
      const conditionalRules = question.content['data-conditional-rules'];
      if (conditionalRules) {
        try {
          // The conditional rules are URL-encoded JSON, need to decode
          let rulesStr = conditionalRules;
          // If it's already URL-encoded, decode it
          if (rulesStr.includes('%')) {
            rulesStr = decodeURIComponent(rulesStr);
          }
          const rules = JSON.parse(rulesStr);

          // Evaluate the conditional rules
          console.info(`[KYA-DEBUG] Evaluating data-conditional-rules for "${qLabel}"`);
          return this.evaluateConditionalRules(rules, allAnswers, kyaQuestions);
        } catch (e) {
          console.warn('[ExecutionContext.shouldDisplayQuestion] Failed to parse conditional rules:', conditionalRules, e);
          // Default to visible if parsing fails
          return true;
        }
      }
    }

    // Check for is_visible flag
    if (question.is_visible !== undefined) {
      const isVisible = question.is_visible === true;
      console.info(`[KYA-DEBUG] Using explicit is_visible flag: ${isVisible}`);
      return isVisible;
    }

    // Default: question is visible
    return true;
    return true;
  }

  /**
   * Evaluate conditional rules from API (data-conditional-rules)
   * Rules format: [{ question: "q-33", comparison: "equal_to", value: "Yes", condition: "||" }]
   * The "condition" field uses OR (||) logic - show if ANY rule matches
   */
  private evaluateConditionalRules(
    rules: any[],
    allAnswers: Record<string, Record<string, any>>,
    kyaQuestions: any[]
  ): boolean {
    if (!rules || !Array.isArray(rules) || rules.length === 0) {
      return true; // No rules means always show
    }

    // Rules use OR logic - show if ANY rule evaluates to true
    for (const rule of rules) {
      const questionRef = rule.question; 
      const comparison = rule.comparison; 
      const expectedValue = String(rule.value || "").trim().toLowerCase(); 

      const questionIdMatch = questionRef.match(/^q-(\d+)$/);
      if (!questionIdMatch) continue;

      const questionId = parseInt(questionIdMatch[1], 10);
      let labelValue: any = undefined;
      let rawValue: any = undefined;
      let found = false;

      // ID Discovery: Scan all groups and all questions for this ID
      for (let gIdx = 0; gIdx < kyaQuestions.length; gIdx++) {
        const group = kyaQuestions[gIdx];
        if (!group.questions) continue;

        const groupAnswers = allAnswers?.[String(gIdx)];
        const allAnswerValues = this.getVariable("allAnswerValues");
        const groupRawValues = allAnswerValues?.[String(gIdx)];

        // Scan all questions in this group to see where this ID might be stored
        for (let qIdx = 0; qIdx < group.questions.length; qIdx++) {
          const q = group.questions[qIdx];
          
          if (q.question_id == questionId || q.group_question_id == questionId || q.id == questionId) {
            // Check if an answer exists here. 
            const lVal = groupAnswers?.[String(qIdx)];
            const rVal = groupRawValues?.[String(qIdx)];

            if (lVal !== undefined && lVal !== null && lVal !== "") {
              // We found a non-empty answer! Keep it, but keep looking for a LATER one (more relevant)
              labelValue = lVal;
              rawValue = rVal;
              found = true;
              console.info(`[KYA-DEBUG] ID Discovery: Found non-empty answer for ${questionRef} at [${gIdx}][${qIdx}]. Continuing scan for latest...`);
            }
          }
        }
        // If we found a non-empty answer in this group, we can stop searching other groups
        if (found) break;
      }

      if (!found) {
        console.warn(`[KYA-DEBUG] Rule check: Question ${questionRef} not found in kyaQuestions`);
        continue;
      }

      const check = (val: any): boolean => {
        if (val === undefined || val === null) return false;
        
        // Unpack object if it has a 'value' or 'label' field
        let strVal = "";
        if (typeof val === 'object') {
          strVal = String(val.value ?? val.label ?? JSON.stringify(val));
        } else {
          strVal = String(val);
        }
        
        strVal = strVal.trim().toLowerCase();

        switch (comparison) {
          case "equal_to": return strVal === expectedValue;
          case "not_equal_to": return strVal !== expectedValue;
          case "contains": return strVal.includes(expectedValue);
          case "not_contains": return !strVal.includes(expectedValue);
          default: return false;
        }
      };

      const matchLabel = check(labelValue);
      const matchRaw = check(rawValue);
      const isMatch = matchLabel || matchRaw;

      console.info(`[KYA-DEBUG] Rule check for ${questionRef}: Expected "${expectedValue}", Label: "${labelValue}", Raw: ${JSON.stringify(rawValue)} -> Result: ${isMatch}`);

      if (isMatch) {
        return true; // OR logic - return true on first match
      }
    }

    return false;
  }

  /**
   * Evaluate a display condition expression
   * Supports conditions like:
   * - "allAnswers[0][0] === 'Yes'"
   * - Function-based conditions from API
   */
  private evaluateDisplayCondition(
    condition: any,
    allAnswers: Record<string, Record<string, any>>,
    kyaQuestions: any[]
  ): boolean {
    if (!condition) return true;

    // String-based condition (Legacy/Expression)
    if (typeof condition === 'string') {
      try {
        let evalCondition = condition;

        // Replace references like allAnswers[0][0] with actual values, with fallback to allAnswerValues
        evalCondition = evalCondition.replace(/allAnswers\[(\d+)\]\[(\d+)\]/g, (_, gIdx, qIdx) => {
          let val = allAnswers?.[gIdx]?.[qIdx] ?? allAnswers?.[String(gIdx)]?.[String(qIdx)];
          
          if (val === undefined || val === null || val === "") {
            const allAnswerValues = this.getVariable("allAnswerValues");
            val = allAnswerValues?.[gIdx]?.[qIdx] ?? allAnswerValues?.[String(gIdx)]?.[String(qIdx)];
          }

          if (val === undefined) return 'undefined';
          if (typeof val === 'string') return `'${val}'`;
          return String(val);
        });

        const normalize = (s: string) => s.replace(/['"]/g, "").trim().toLowerCase();

        let result = true;
        let op = "none";
        
        if (evalCondition.includes('===')) {
          const [left, right] = evalCondition.split('===').map(normalize);
          op = "===";
          result = left === right;
        } else if (evalCondition.includes('==')) {
          const [left, right] = evalCondition.split('==').map(normalize);
          op = "==";
          result = left === right;
        } else if (evalCondition.includes('!==')) {
          const [left, right] = evalCondition.split('!==').map(normalize);
          op = "!==";
          result = left !== right;
        } else if (evalCondition.includes('!=')) {
          const [left, right] = evalCondition.split('!=').map(normalize);
          op = "!=";
          result = left !== right;
        } else if (evalCondition.includes('includes')) {
          const match = evalCondition.match(/(.+?)\.includes\((.+)\)/);
          if (match) {
            op = "includes";
            const arrayStr = match[1].trim();
            const val = normalize(match[2]);
            // Simple array parser for common cases like ['Yes', 'No']
            const arrayMatch = arrayStr.match(/\[(.*?)\]/);
            if (arrayMatch) {
              const items = arrayMatch[1].split(',').map(normalize);
              result = items.includes(val);
            }
          }
        }

        console.info(`[KYA-DEBUG] Expression evaluation: "${condition}" -> "${evalCondition}" (op: ${op}) -> Result: ${result}`);
        return result;
      } catch (e) {
        console.warn('[KYA-DEBUG] Failed to evaluate display condition:', condition, e);
        return true; 
      }
    }

    // Object-based condition
    if (typeof condition === 'object' && condition !== null) {
      if (condition.question_id !== undefined || condition.group_question_id !== undefined) {
        return this.checkQuestionCondition(condition, allAnswers, kyaQuestions);
      }

      if (condition.any && Array.isArray(condition.any)) {
        return condition.any.some((c: any) => this.evaluateDisplayCondition(c, allAnswers, kyaQuestions));
      }
      if (condition.all && Array.isArray(condition.all)) {
        return condition.all.every((c: any) => this.evaluateDisplayCondition(c, allAnswers, kyaQuestions));
      }
    }

    if (typeof condition === 'function') {
      try {
        return condition(allAnswers, kyaQuestions);
      } catch (e) {
        return true;
      }
    }

    return true;
  }

  /**
   * Check dependency conditions
   */
  private checkDependencyConditions(
    dependencies: any[],
    allAnswers: Record<string, Record<string, any>>,
    kyaQuestions: any[]
  ): boolean {
    if (!dependencies || dependencies.length === 0) return true;
    console.info(`[KYA-DEBUG] Checking ${dependencies.length} dependencies...`);
    
    // All dependencies must be satisfied
    const allSatisfied = dependencies.every((dep: any) => {
      if (dep.question_id !== undefined || dep.group_question_id !== undefined) {
        return this.checkQuestionCondition(dep, allAnswers, kyaQuestions);
      }
      return true;
    });

    console.info(`[KYA-DEBUG] Dependencies satisfied: ${allSatisfied}`);
    return allSatisfied;
  }

  /**
   * Check if a specific question condition is met
   */
  private checkQuestionCondition(
    condition: any,
    allAnswers: Record<string, Record<string, any>>,
    kyaQuestions: any[]
  ): boolean {
    const { question_id, group_question_id, operator, value } = condition;
    const targetId = question_id || group_question_id;

    // ID Discovery: Scan all groups and all questions for this ID
    for (let gIdx = 0; gIdx < kyaQuestions.length; gIdx++) {
      const group = kyaQuestions[gIdx];
      if (!group?.questions) continue;

      const groupAnswers = allAnswers?.[String(gIdx)];
      const allAnswerValues = this.getVariable("allAnswerValues");
      const groupRawValues = allAnswerValues?.[String(gIdx)];

      for (let qIdx = 0; qIdx < group.questions.length; qIdx++) {
        const subQuestion = group.questions[qIdx];

        if (subQuestion?.question_id == targetId || subQuestion?.group_question_id == targetId || subQuestion?.id == targetId) {
          // Attempt to get the answer from both labels and values
          let actualValue = groupAnswers?.[String(qIdx)];
          if (actualValue === undefined || actualValue === null || actualValue === "") {
            actualValue = groupRawValues?.[String(qIdx)];
          }

          // If this specific instance has no answer, keep looking (resilience against duplicates/shifting)
          if (actualValue === undefined || actualValue === null || actualValue === "") {
             continue;
          }

          const res = (op: string, act: any, exp: any): boolean => {
            // Unwrap object if necessary
            let val = act;
            if (typeof act === 'object' && act !== null) {
              val = act.value ?? act.label ?? JSON.stringify(act);
            }

            const a = String(val ?? "").trim().toLowerCase();
            const e = String(exp ?? "").trim().toLowerCase();
            switch (op || "equals") {
              case "equals":
              case "===":
              case "==":
                return a === e;
              case "not_equals":
              case "!==":
              case "!=":
                return a !== e;
              case "contains":
              case "includes":
                return a.includes(e);
              default:
                return a === e;
            }
          };

          const matched = res(operator, actualValue, value);
          console.info(`[KYA-DEBUG] ID Discovery Match for Q:${targetId} (at [${gIdx}][${qIdx}]): Expected ${operator} "${value}", Actual "${JSON.stringify(actualValue)}" -> Result: ${matched}`);
          return matched;
        }
      }
    }

    console.info(`[KYA-DEBUG] Question ${targetId} not found or not answered yet for condition check.`);
    return false;
  }

  /**
   * Evaluate show_when condition object
   */
  private evaluateShowWhen(
    showWhen: any,
    allAnswers: Record<string, Record<string, any>>,
    kyaQuestions: any[]
  ): boolean {
    // show_when can be a direct condition or an object with and/or logic
    if (showWhen.and && Array.isArray(showWhen.and)) {
      return showWhen.and.every((c: any) => this.evaluateDisplayCondition(c, allAnswers, kyaQuestions));
    }
    if (showWhen.or && Array.isArray(showWhen.or)) {
      return showWhen.or.some((c: any) => this.evaluateDisplayCondition(c, allAnswers, kyaQuestions));
    }
    return this.evaluateDisplayCondition(showWhen, allAnswers, kyaQuestions);
  }

  /**
   * Evaluate expression with {{variable}} syntax
   * Example: "Hello {{userName}}" => "Hello John"
   * For objects/arrays, returns the value directly (not stringified)
   */
  evaluateExpression(expression: string): any {
    if (typeof expression !== "string") {
      return expression;
    }

    // Extract all {{...}} tokens from the expression, properly handling nested braces
    // e.g. {{mergeArrays([12,5], mapValues(x, {'a': 1})).length}} has nested } inside
    const tokens = this.extractTemplateTokens(expression);

    // Check if the entire expression is just a single {{...}} token
    if (tokens.length === 1 && tokens[0].type === 'var' && tokens[0].raw === expression.trim()) {
      const varName = tokens[0].content;
      const value = this.getVariableValue(varName);

      // If the value is an object or array, return it directly
      if (value !== null && (typeof value === 'object' || Array.isArray(value))) {
        
        return value;
      }

      // For primitives, return the value (will be used in string context)
      if (value !== undefined) {
        return value;
      } else {
        this.hasMissingVariables = true;
        return "";
      }
    }

    // For JSON strings (looks like an object), parse and evaluate recursively
    // This handles cases like: '{"name": "{{userName}}", "files": {{fileData}}}'
    // IMPORTANT: Skip if it starts with {{ (that's a template, not raw JSON)
    if ((expression.trim().startsWith('{') || expression.trim().startsWith('[')) && !expression.trim().startsWith('{{')) {
      try {
        const result = this.evaluateJsonTemplate(expression);
        if (result !== null) {
          return result;
        }
      } catch (e) {
        
      }
    }

    // Multiple variables or mixed content - replace {{vars}} in string using brace-balanced tokens
    
    let result = '';
    for (const token of tokens) {
      if (token.type === 'literal') {
        result += token.content;
      } else {
        const varName = token.content;
        
        const value = this.getVariableValue(varName);
        // For objects/arrays in mixed content, stringify to avoid [object Object]
        if (value !== null && (typeof value === 'object' || Array.isArray(value))) {
          
          result += JSON.stringify(value);
        } else if (value !== undefined) {
          
          result += String(value);
        } else {
          
          this.hasMissingVariables = true;
          result += "";
        }
      }
    }
    
    return result;
  }

  /**
   * Extract template tokens from an expression, properly handling nested braces inside {{...}}.
   * Returns an array of {type: 'literal'|'var', content: string, raw: string} objects.
   * Example: "Hello {{name}}!" → [{literal:"Hello "}, {var:"name"}, {literal:"!"}]
   * Example: "{{mapValues(x, {'a':1})}}" → [{var:"mapValues(x, {'a':1})"}]
   */
  private extractTemplateTokens(expression: string): Array<{ type: 'literal' | 'var'; content: string; raw: string }> {
    const tokens: Array<{ type: 'literal' | 'var'; content: string; raw: string }> = [];
    let i = 0;
    let literalStart = 0;

    while (i < expression.length) {
      // Look for {{ opening
      if (expression[i] === '{' && expression[i + 1] === '{') {
        // Flush literal before this {{
        if (i > literalStart) {
          tokens.push({ type: 'literal', content: expression.slice(literalStart, i), raw: expression.slice(literalStart, i) });
        }

        // Find the matching }} accounting for nested braces
        // depth tracks brace nesting inside the {{ ... }} expression
        let depth = 0;
        let j = i + 2; // start after opening {{
        let found = false;

        while (j < expression.length) {
          const ch = expression[j];
          if (ch === '{') {
            depth++;
            j++;
          } else if (ch === '}') {
            if (depth > 0) {
              depth--;
              j++;
            } else {
              // depth === 0: check for closing }}
              if (expression[j + 1] === '}') {
                // Found closing }}
                const raw = expression.slice(i, j + 2);
                const content = expression.slice(i + 2, j).trim();
                tokens.push({ type: 'var', content, raw });
                i = j + 2;
                literalStart = i;
                found = true;
                break;
              } else {
                // Single } at depth 0 inside the expression content — skip it
                j++;
              }
            }
          } else {
            j++;
          }
        }

        // If we didn't find closing }}, treat remaining as literal
        if (!found) {
          tokens.push({ type: 'literal', content: expression.slice(i), raw: expression.slice(i) });
          i = expression.length;
          literalStart = i;
        }
      } else {
        i++;
      }
    }

    // Flush remaining literal
    if (literalStart < expression.length) {
      tokens.push({ type: 'literal', content: expression.slice(literalStart), raw: expression.slice(literalStart) });
    }

    return tokens;
  }

  /**
   * Check if any variables were missing during evaluation and reset the flag
   * Returns true if variables were missing
   */
  checkAndResetMissingVariables(): boolean {
    const missing = this.hasMissingVariables;
    this.hasMissingVariables = false;
    return missing;
  }

  /**
   * Evaluate a JSON template string, properly handling variables that are objects/arrays
   * Example: '{"name": "John", "files": {{fileArray}}}' where fileArray is an array
   *
   * Handles both quoted and unquoted variables for objects/arrays:
   * - "files": {{fileArray}} -> inserts array as-is
   * - "files": "{{fileArray}}" -> removes quotes and inserts array (auto-unquote)
   */
  private evaluateJsonTemplate(template: string): any {
    // Tokenize the template to identify variable positions
    const tokens: Array<{ type: 'string' | 'variable'; value: string }> = [];
    let lastIndex = 0;
    const varPattern = /\{\{([^}]+)\}\}/g;
    let match;

    while ((match = varPattern.exec(template)) !== null) {
      // Add preceding string
      if (match.index > lastIndex) {
        tokens.push({ type: 'string', value: template.substring(lastIndex, match.index) });
      }
      // Add variable
      tokens.push({ type: 'variable', value: match[1].trim() });
      lastIndex = match.index + match[0].length;
    }

    // Add remaining string
    if (lastIndex < template.length) {
      tokens.push({ type: 'string', value: template.substring(lastIndex) });
    }

    // Reconstruct the template by replacing variables with their values
    let result = '';
    let prevTokenWasString = false;

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type === 'string') {
        result += token.value;
        prevTokenWasString = true;
      } else {
        // Variable token
        const value = this.getVariableValue(token.value);
        const isObjectOrArray = value !== null && (typeof value === 'object' || Array.isArray(value));

        if (isObjectOrArray) {
          // Check if this variable is surrounded by quotes in the original template
          // If yes, we need to remove those quotes
          let beforeChar = '';
          let afterChar = '';

          if (i > 0 && tokens[i - 1].type === 'string') {
            const prevStr = tokens[i - 1].value;
            beforeChar = prevStr.charAt(prevStr.length - 1);
          }
          if (i < tokens.length - 1 && tokens[i + 1].type === 'string') {
            afterChar = tokens[i + 1].value.charAt(0);
          }

          // If surrounded by quotes, remove them by not adding them back
          if ((beforeChar === '"' || beforeChar === "'") && (afterChar === '"' || afterChar === "'")) {
            // Remove the closing quote from the previous string
            if (result.length > 0) {
              result = result.slice(0, -1);
            }
            // Add the JSON value (not stringified again)
            result += JSON.stringify(value);
            // Skip the opening quote from the next string
            if (tokens[i + 1].type === 'string') {
              tokens[i + 1].value = tokens[i + 1].value.substring(1);
            }
          } else {
            // Not surrounded by quotes, add the JSON value
            result += JSON.stringify(value);
          }
        } else if (value !== undefined) {
          result += String(value);
        } else {
          result += 'null';
        }
        prevTokenWasString = false;
      }
    }

    
    // Parse the result as JSON
    return JSON.parse(result);
  }

  /**
   * Get variable value by name (handles nested properties)
   */
  private getVariableValue(varName: string): any {
    const trimmedVarName = varName.trim();

    // Handle special variables
    if (trimmedVarName === "today") {
      return new Date().toISOString().split("T")[0];
    }

    if (trimmedVarName.startsWith("today+")) {
      const days = parseInt(trimmedVarName.replace("today+", "").replace("days", ""));
      const date = new Date();
      date.setDate(date.getDate() + days);
      return date.toISOString().split("T")[0];
    }

    // Handle uuid() helper
    if (trimmedVarName === "uuid()") {
      return crypto.randomUUID();
    }

    // Handle ternary: <condition> ? <trueVal> : <falseVal>
    // Split at the first '?' and ':' that are at depth 0
    {
      const ternaryQ = this.findOperatorAtDepthZero(trimmedVarName, '?');
      if (ternaryQ !== -1) {
        const condPart = trimmedVarName.slice(0, ternaryQ).trim();
        const rest = trimmedVarName.slice(ternaryQ + 1).trim();
        const ternaryC = this.findOperatorAtDepthZero(rest, ':');
        if (ternaryC !== -1) {
          const truePart = rest.slice(0, ternaryC).trim();
          const falsePart = rest.slice(ternaryC + 1).trim();
          const condResult = this.evaluateCondition(condPart);
          return this.resolveArgument(condResult ? truePart : falsePart);
        }
      }
    }

    // Generic Helpers
    if (trimmedVarName.startsWith("findItem(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "findItem");
      if (args.length >= 3) {
        const array = this.resolveVariable(args[0]);
        const key = args[1].replace(/['"]/g, "");
        const value = this.parseValue(args[2]);
        if (Array.isArray(array)) return array.find((item: any) => item[key] == value);
      }
      return null;
    }

    if (trimmedVarName.startsWith("mapOptions(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "mapOptions");
      if (args.length >= 3) {
        const array = this.resolveArgument(args[0]);
        const labelKey = args[1].replace(/['"]/g, "");
        const valueKey = args[2].replace(/['"]/g, "");
        if (Array.isArray(array)) {
          return array.map((item: any) => ({
            label: item[labelKey] || item[valueKey],
            value: item[valueKey]
          }));
        }
      }
      return [];
    }

    if (trimmedVarName.startsWith("mapValues(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "mapValues");
      if (args.length >= 2) {
        const sourceArray = this.resolveArgument(args[0]);
        const mapping = this.resolveArgument(args[1]);
        if (Array.isArray(sourceArray) && typeof mapping === 'object') {
          return sourceArray.map((item: any) => mapping[item]).filter((val: any) => val !== undefined);
        }
      }
      return [];
    }

    if (trimmedVarName.startsWith("mergeArrays(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "mergeArrays");
      if (args.length >= 2) {
        const arr1 = this.resolveArgument(args[0]);
        const arr2 = this.resolveArgument(args[1]);
        return [...(Array.isArray(arr1) ? arr1 : []), ...(Array.isArray(arr2) ? arr2 : [])];
      }
      return [];
    }

    // Handle helper().length pattern — e.g. mergeArrays(...).length
    const helperLengthMatch = trimmedVarName.match(/^(.+\))\s*\.\s*length$/);
    if (helperLengthMatch) {
      const helperExpr = helperLengthMatch[1].trim();
      const helperResult = this.getVariableValue(helperExpr);
      if (Array.isArray(helperResult) || typeof helperResult === 'string') {
        return helperResult.length;
      }
      return 0;
    }

    if (trimmedVarName.startsWith("mergeObjects(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "mergeObjects");
      if (args.length >= 2) {
        const obj1 = this.resolveArgument(args[0]);
        const obj2 = this.resolveArgument(args[1]);
        console.log('[mergeObjects] obj1:', obj1);
        console.log('[mergeObjects] obj2:', obj2);
        const base = (obj1 && typeof obj1 === "object" && !Array.isArray(obj1)) ? obj1 : {};
        const patch = (obj2 && typeof obj2 === "object" && !Array.isArray(obj2)) ? obj2 : {};
        const result = { ...base, ...patch };
        console.log('[mergeObjects] result:', result);
        return result;
      }
      return {};
    }

    // Handle setNested helper for nested object property assignment
    // Syntax: setNested(variableKey, path, value)
    // path can be: "0.1" (dot notation), or [groupIndex, subIndex] (array notation)
    if (trimmedVarName.startsWith("setNested(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "setNested");
      if (args.length >= 3) {
        const varKey = args[0].replace(/['"]/g, "");
        const pathArg = this.resolveArgument(args[1]);
        const value = this.resolveArgument(args[2]);

        console.log(`[setNested] varKey=${varKey}, pathArg=${JSON.stringify(pathArg)}, value=${JSON.stringify(value)}`);

        // Convert path to dot notation string
        let path: string;
        if (Array.isArray(pathArg)) {
          // Array notation: [0, 1] -> "0.1"
          path = pathArg.map(String).join('.');
        } else if (typeof pathArg === 'number') {
          path = String(pathArg);
        } else {
          path = String(pathArg);
        }

        // Debug: Log kyaQuestions structure when groupIndex is 0
        if (varKey === 'kyaQuestions' && pathArg === 'groupIndex') {
          const groupIndexVal = this.getVariable('groupIndex');
          console.log(`[setNested] DEBUG: groupIndex=${groupIndexVal}, kyaQuestions.length=${this.getVariable('totalGroups')}, kyaQuestions=`, this.getVariable('kyaQuestions'));
          if (groupIndexVal === 0 && this.getVariable('kyaQuestions')) {
            const kyaQuestions = this.getVariable('kyaQuestions');
            console.log(`[setNested] DEBUG kyaQuestions[0]:`, JSON.stringify(kyaQuestions[0]));
            console.log(`[setNested] DEBUG kyaQuestions[0].questions:`, kyaQuestions[0]?.questions);
            if (kyaQuestions[0]?.questions) {
              console.log(`[setNested] DEBUG First group has ${kyaQuestions[0].questions.length} questions`);
            }
          }
        }

        console.log(`[setNested] Setting ${varKey}[${path}] = ${JSON.stringify(value)}`);

        // setNested modifies the variable in place, return the modified object
        this.setNested(varKey, path, value);
        const result = this.getVariable(varKey);
        console.log(`[setNested] Result: ${varKey} =`, result);
        return result; // Return the modified object (not the value)
      }
      return undefined;
    }

    // Handle formatKYASubmission helper for KYA API submission
    // Returns a plain object with form field names as keys for proper qs.stringify() encoding
    // Syntax: formatKYASubmission(allAnswers, kyaQuestions)
    if (trimmedVarName.startsWith("formatKYASubmission(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "formatKYASubmission");
      if (args.length >= 2) {
        const allAnswers = this.resolveArgument(args[0]);
        const kyaQuestions = this.resolveArgument(args[1]);

        console.log('[formatKYASubmission] allAnswers:', allAnswers);
        console.log('[formatKYASubmission] kyaQuestions count:', kyaQuestions?.length);

        if (allAnswers && kyaQuestions && Array.isArray(kyaQuestions)) {
          const formDataObj: Record<string, any> = {};

          // Iterate through all answer groups
          for (const [groupIdx, groupAnswers] of Object.entries(allAnswers as Record<string, any>)) {
            const questionGroup = kyaQuestions[parseInt(groupIdx)];

            if (!questionGroup || !groupAnswers) continue;

            console.log(`[formatKYASubmission] Processing group ${groupIdx}, questionGroup.id=${questionGroup.id}`);

            // Check if this is a group-level select (stored with key "0" but from group content)
            if (questionGroup.content?.type === 'select' && groupAnswers['0'] !== undefined) {
              const answer = groupAnswers['0'];
              if (answer && answer !== 'undefined') {
                const fieldName = `kya[question][${questionGroup.id}][answer]`;
                formDataObj[fieldName] = answer;
              }
            }

            // Process sub-questions
            if (questionGroup.questions && Array.isArray(questionGroup.questions)) {
              for (const [subIdx, answer] of Object.entries(groupAnswers as Record<string, any>)) {
                const subQuestion = questionGroup.questions[parseInt(subIdx)];

                if (!subQuestion) {
                  console.log(`[formatKYASubmission] No subQuestion at index ${subIdx}`);
                  continue;
                }

                console.log(`[formatKYASubmission] SubQuestion ${subIdx}: id=${subQuestion.id}, group_question_id=${subQuestion.group_question_id}`);

                if (answer && answer !== 'undefined' && answer !== null) {
                  let fieldName: string;

                  // Case 1: Sub-question with group_question_id (nested qg format)
                  if (subQuestion.group_question_id) {
                    fieldName = `kya[question][${questionGroup.id}][qg][${subQuestion.group_question_id}][answer]`;
                  }
                  // Case 2: Sub-question with just id (direct format)
                  else if (subQuestion.id) {
                    fieldName = `kya[question][${subQuestion.id}][answer]`;
                  }
                  // Case 3: Fallback using question_id
                  else if (subQuestion.question_id) {
                    fieldName = `kya[question][${questionGroup.id}][qg][${subQuestion.question_id}][answer]`;
                  }
                  else {
                    console.log(`[formatKYASubmission] Skipping - no id found for subQuestion at index ${subIdx}`);
                    continue;
                  }

                  // Extract value from object if needed (e.g. from DropdownNodeHandler storing full option objects)
                  let answerValue = answer;
                  if (!Array.isArray(answer) && typeof answer === 'object' && answer !== null && 'value' in answer) {
                    answerValue = answer.value;
                  }

                  // Handle array answers (checkbox) - keep as array for qs.stringify to handle
                  formDataObj[fieldName] = Array.isArray(answerValue) ? answerValue : String(answerValue);
                  console.log(`[formatKYASubmission] Added: ${fieldName} =`, formDataObj[fieldName]);
                }
              }
            }
          }

          console.log('[formatKYASubmission] result:', formDataObj);
          return formDataObj;
        }
      }
      return {};
    }

    // Handle unwrapValue helper for extracting single values from arrays
    // If value is a single-element array, returns the first element; otherwise returns value as-is
    // Syntax: unwrapValue(value)
    if (trimmedVarName.startsWith("unwrapValue(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "unwrapValue");
      if (args.length >= 1) {
        const value = this.resolveArgument(args[0]);
        if (Array.isArray(value) && value.length === 1) {
          return value[0];
        }
        return value;
      }
      return undefined;
    }

    // Handle count helper for getting number of items in an array or 1 for single values
    // Syntax: count(value)
    if (trimmedVarName.startsWith("count(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "count");
      if (args.length >= 1) {
        const value = this.resolveArgument(args[0]);
        if (value === null || value === undefined) return 0;
        if (Array.isArray(value)) return value.length;
        return 1;
      }
      return 0;
    }

    // Handle titleCase helper for converting strings to Title Case
    // Syntax: titleCase(value)
    if (trimmedVarName.startsWith("titleCase(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "titleCase");
      if (args.length >= 1) {
        const value = String(this.resolveArgument(args[0]) || "");
        return value.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
      }
      return "";
    }

    // Handle getNextVisibleGroup helper for conditional group rendering in KYA
    // Finds the next group that should be displayed based on conditional logic
    // Syntax: getNextVisibleGroup(kyaQuestions, allAnswers, currentGroupIndex)
    if (trimmedVarName.startsWith("getNextVisibleGroup(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "getNextVisibleGroup");
      if (args.length >= 3) {
        const kyaQuestions = this.resolveArgument(args[0]);
        const allAnswers = this.resolveArgument(args[1]);
        const currentGroupIndex = this.resolveArgument(args[2]);

        

        // Convert string groupIndex to number if needed
        const groupIndexNum = typeof currentGroupIndex === 'string' ? parseInt(currentGroupIndex, 10) : currentGroupIndex;

        if (kyaQuestions && Array.isArray(kyaQuestions) && typeof groupIndexNum === 'number' && !isNaN(groupIndexNum)) {
          // Start from the next group
          for (let i = groupIndexNum + 1; i < kyaQuestions.length; i++) {
            const group = kyaQuestions[i];

            // Check if group has display conditions
            if (this.shouldDisplayGroup(group, allAnswers, kyaQuestions)) {
              
              return i;
            } else {
              
            }
          }

          // No more visible groups found
          
          return -1; // Indicates no more visible groups
        }
      }
      // Fallback: return the current group index if we can't determine the next one
      // This will cause the workflow to stop (no more groups)
      return -1;
    }

    // Handle getPrevVisibleGroup helper for conditional group rendering in KYA
    // Finds the previous group that should be displayed based on conditional logic
    // Syntax: getPrevVisibleGroup(kyaQuestions, allAnswers, currentGroupIndex)
    if (trimmedVarName.startsWith("getPrevVisibleGroup(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "getPrevVisibleGroup");
      if (args.length >= 3) {
        const kyaQuestions = this.resolveArgument(args[0]);
        const allAnswers = this.resolveArgument(args[1]);
        const currentGroupIndex = this.resolveArgument(args[2]);

        // Convert string groupIndex to number if needed
        const groupIndexNum = typeof currentGroupIndex === 'string' ? parseInt(currentGroupIndex, 10) : currentGroupIndex;

        if (kyaQuestions && Array.isArray(kyaQuestions) && typeof groupIndexNum === 'number' && !isNaN(groupIndexNum)) {
          // Start from the previous group
          for (let i = groupIndexNum - 1; i >= 0; i--) {
            const group = kyaQuestions[i];

            // Check if group has display conditions
            if (this.shouldDisplayGroup(group, allAnswers, kyaQuestions)) {
              return i;
            }
          }

          // No visible previous groups found
          return -1;
        }
      }
      return -1;
    }

    // Handle getNextVisibleQuestionIndex helper for conditional question rendering in KYA
    // Finds the next question that should be displayed based on conditional logic
    // Syntax: getNextVisibleQuestionIndex(questions, allAnswers, kyaQuestions, currentQuestionIndex)
    if (trimmedVarName.startsWith("getNextVisibleQuestionIndex(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "getNextVisibleQuestionIndex");
      if (args.length >= 4) {
        const questions = this.resolveArgument(args[0]);
        const allAnswers = this.resolveArgument(args[1]);
        const kyaQuestions = this.resolveArgument(args[2]);
        const currentQuestionIndex = this.resolveArgument(args[3]);

        // Convert string index to number if needed
        const questionIndexNum = typeof currentQuestionIndex === 'string' ? parseInt(currentQuestionIndex, 10) : currentQuestionIndex;

        if (questions && Array.isArray(questions) && typeof questionIndexNum === 'number' && !isNaN(questionIndexNum)) {
          // Start from the next question
          for (let i = questionIndexNum + 1; i < questions.length; i++) {
            const question = questions[i];
            const qId = question.question_id || question.id;
            const groupQId = question.group_question_id;

            // Check if question should be displayed
            const visible = this.shouldDisplayQuestion(question, allAnswers, kyaQuestions);
            if (visible) {
              console.info(`[KYA-DEBUG] getNextVisibleQuestionIndex: Found visible question "${question.content?.label}" at index ${i} (ID: ${qId}, GroupQID: ${groupQId})`);
              return i;
            }
          }

          // No more visible questions found
          
          return -1; // Indicates no more visible questions
        }
      }
      // Fallback: return the argument directly if we can't process it
      return args.length >= 4 ? this.resolveArgument(args[3]) : -1;
    }

    // Handle getPrevVisibleQuestionIndex helper for backwards navigation in KYA
    // Finds the previous question (before currentQuestionIndex) that should be displayed
    // Syntax: getPrevVisibleQuestionIndex(questions, allAnswers, kyaQuestions, currentQuestionIndex)
    if (trimmedVarName.startsWith("getPrevVisibleQuestionIndex(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "getPrevVisibleQuestionIndex");
      if (args.length >= 4) {
        const questions = this.resolveArgument(args[0]);
        const allAnswers = this.resolveArgument(args[1]);
        const kyaQuestions = this.resolveArgument(args[2]);
        const currentQuestionIndex = this.resolveArgument(args[3]);

        // Convert string index to number if needed
        const questionIndexNum = typeof currentQuestionIndex === 'string' ? parseInt(currentQuestionIndex, 10) : currentQuestionIndex;

        if (questions && Array.isArray(questions) && typeof questionIndexNum === 'number' && !isNaN(questionIndexNum)) {
          // Walk backwards from the question before current
          for (let i = questionIndexNum - 1; i >= 0; i--) {
            const question = questions[i];
            if (this.shouldDisplayQuestion(question, allAnswers, kyaQuestions)) {
              return i;
            }
          }
          // No previous visible question found — already at first question
          return -1;
        }
      }
      return -1;
    }

    // Handle buildPath helper for constructing dot-separated paths
    // Usage: buildPath(groupIndex, subIndex) returns "0.0"
    // Usage: buildPath(groupIndex, subIndex, nextIndex) returns "0.0.1"
    if (trimmedVarName.startsWith("buildPath(") && trimmedVarName.endsWith(")")) {
      const args = this.parseHelperArgs(trimmedVarName, "buildPath");
      if (args.length >= 2) {
        const parts = args.map(arg => String(this.resolveArgument(arg)));
        return parts.join('.');
      }
      return '';
    }

    // Handle arithmetic expressions: e.g. "subIndex + 1", "groupIndex - 1", "arr.length - 1"
    // Detect simple binary arithmetic: <expr> <op> <number>
    // Try to match patterns like: <propertyPath> <op> <number>
    // Use a more specific pattern that won't match property paths with dots
    // Match: <anything without spaces at end> <space?> <operator> <space?> <right operand>
    const arithmeticMatch = trimmedVarName.match(/^(.+?)\s*([+\-*/])\s*(.+)$/);
    if (arithmeticMatch) {
      const leftExpr = arithmeticMatch[1].trim();
      const op = arithmeticMatch[2];
      const rightExpr = arithmeticMatch[3].trim();

      // Only process if right side is a simple number or single variable (not a complex path)
      // This prevents infinite recursion on property paths
      const isRightSimpleNumber = /^\d+(?:\.\d+)?$/.test(rightExpr);
      const isRightSimpleVar = /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(rightExpr);

      if (isRightSimpleNumber || isRightSimpleVar) {
        // Evaluate right side (could be a number or a variable)
        let rightVal: any;
        if (isRightSimpleNumber) {
          rightVal = parseFloat(rightExpr);
        } else {
          rightVal = this.getVariableValue(rightExpr);
        }

        // Evaluate left side (could be property path like "arr.length")
        const leftVal = this.getVariableValue(leftExpr);

        const leftNum = parseFloat(String(leftVal));
        const rightNum = parseFloat(String(rightVal));

        if (!isNaN(leftNum) && !isNaN(rightNum)) {
          
          switch (op) {
            case '+': return leftNum + rightNum;
            case '-': return leftNum - rightNum;
            case '*': return leftNum * rightNum;
            case '/': return rightNum !== 0 ? leftNum / rightNum : 0;
          }
        }
      }
      // If arithmetic matched but didn't evaluate, fall through to property path resolution
    }

    // Handle nested properties with array indices (e.g., {{user.name}}, {{data[0]}}, {{data[varName]}})
    // Split by dots, but preserve array brackets within parts
    const parts = this.parsePropertyPath(trimmedVarName);
    let value: any = this.variables.get(parts[0]);

    // DEBUG: log session variable resolution
    if (parts[0] === 'session') {
      console.log(`[ExecutionContext] Resolving {{${trimmedVarName}}}:`);
      console.log(`  variables.get("session") =`, value);
      console.log(`  userSession =`, this.userSession);
    }

    for (let i = 1; i < parts.length; i++) {
      if (value == null) {
        
        return undefined;
      }

      // Handle array access: data[0], data[varName], or array[0][1]
      // Match bracket expressions — index can be digit or variable name
      const arrayMatch = parts[i].match(/^([^\[\]]*?)(\[.+)$/);
      if (arrayMatch) {
        // Extract the property name before brackets (if any)
        const propPart = arrayMatch[1];

        // First access the property if exists (e.g., "data" in "data[0]")
        if (propPart) {
          if (typeof value === 'object' && propPart in value) {
            value = value[propPart];
            
          } else {
            
            return undefined;
          }
        }

        // Extract all bracket contents: [0], [varName], etc.
        const bracketContents = arrayMatch[2].match(/\[([^\[\]]+)\]/g);
        if (bracketContents) {
          for (const bracket of bracketContents) {
            const inner = bracket.slice(1, -1).trim();

            // [?] = iterate over array and collect results for remaining path
            if (inner === "?") {
              if (!Array.isArray(value)) return undefined;
              const remainingParts = parts.slice(i + 1);
              const results = value.flatMap((item: any) => {
                if (remainingParts.length === 0) return [item];
                const itemResult = this.traversePartsFromValue(item, remainingParts);
                if (Array.isArray(itemResult)) return itemResult;
                return itemResult !== undefined ? [itemResult] : [];
              });
              return results;
            }

            // Resolve the index — could be a quoted string key, number, or a variable
            // Handle quoted string property keys: ['data-ftype'] or ["data-ftype"]
            const quotedStringMatch = inner.match(/^['"](.*)['"]$/);
            if (quotedStringMatch) {
              const propKey = quotedStringMatch[1];
              if (value !== null && typeof value === 'object' && propKey in value) {
                value = (value as any)[propKey];
              } else {
                return undefined;
              }
              continue;
            }

            let index: number;
            if (/^\d+$/.test(inner)) {
              index = parseInt(inner, 10);
            } else {
              const resolved = this.variables.get(inner);
              index = parseInt(String(resolved), 10);
            }

            if (Array.isArray(value) && !isNaN(index) && index >= 0 && index < value.length) {
              value = value[index];
              
            } else {
              
              return undefined;
            }
          }
        }
      } else if (parts[i] === 'length') {
        // .length on array or string
        if (Array.isArray(value) || typeof value === 'string') {
          value = value.length;
        } else {
          return undefined;
        }
      } else {
        // Simple property access
        if (typeof value === "object" && parts[i] in value) {
          value = value[parts[i]];
          
        } else {
          
          return undefined;
        }
      }
    }

    
    return value;
  }

  /**
   * Traverse a list of pre-parsed path parts starting from a given value (not from context variables).
   * Supports [?] iteration the same way getVariableValue does.
   */
  private traversePartsFromValue(initialValue: any, parts: string[]): any {
    let value = initialValue;
    for (let i = 0; i < parts.length; i++) {
      if (value == null) return undefined;

      const arrayMatch = parts[i].match(/^([^\[\]]*?)(\[.+)$/);
      if (arrayMatch) {
        const propPart = arrayMatch[1];
        if (propPart) {
          if (typeof value === 'object' && propPart in value) {
            value = value[propPart];
          } else {
            return undefined;
          }
        }
        const bracketContents = arrayMatch[2].match(/\[([^\[\]]+)\]/g);
        if (bracketContents) {
          for (const bracket of bracketContents) {
            const inner = bracket.slice(1, -1).trim();
            if (inner === "?") {
              if (!Array.isArray(value)) return undefined;
              const remainingParts = parts.slice(i + 1);
              const results = value.flatMap((item: any) => {
                if (remainingParts.length === 0) return [item];
                const itemResult = this.traversePartsFromValue(item, remainingParts);
                if (Array.isArray(itemResult)) return itemResult;
                return itemResult !== undefined ? [itemResult] : [];
              });
              return results;
            }
            // Handle quoted string property keys: ['data-ftype'] or ["data-ftype"]
            const quotedStringMatchB = inner.match(/^['"](.*)['"]$/);
            if (quotedStringMatchB) {
              const propKey = quotedStringMatchB[1];
              if (value !== null && typeof value === 'object' && propKey in value) {
                value = (value as any)[propKey];
              } else {
                return undefined;
              }
              continue;
            }

            let index: number;
            if (/^\d+$/.test(inner)) {
              index = parseInt(inner, 10);
            } else {
              const resolved = this.variables.get(inner);
              index = parseInt(String(resolved), 10);
            }
            if (Array.isArray(value) && !isNaN(index) && index >= 0 && index < value.length) {
              value = value[index];
            } else {
              return undefined;
            }
          }
        }
      } else if (parts[i] === 'length') {
        if (Array.isArray(value) || typeof value === 'string') {
          value = value.length;
        } else {
          return undefined;
        }
      } else {
        if (typeof value === 'object' && parts[i] in value) {
          value = value[parts[i]];
        } else {
          return undefined;
        }
      }
    }
    return value;
  }

  private parsePropertyPath(path: string): string[] {
    const parts: string[] = [];
    let currentPart = "";
    let inBrackets = false;
    let bracketDepth = 0;

    for (let i = 0; i < path.length; i++) {
      const char = path[i];

      if (char === '[') {
        bracketDepth++;
        inBrackets = true;
        if (currentPart) {
          parts.push(currentPart);
          currentPart = "";
        }
        currentPart += char;
      } else if (char === ']') {
        bracketDepth--;
        currentPart += char;
        if (bracketDepth === 0) {
          inBrackets = false;
        }
      } else if (char === '.' && !inBrackets) {
        if (currentPart) {
          parts.push(currentPart);
          currentPart = "";
        }
      } else {
        currentPart += char;
      }
    }

    if (currentPart) {
      parts.push(currentPart);
    }

    return parts;
  }

  /**
   * Evaluate object/array with expressions
   */
  evaluateObject(obj: any): any {
    if (typeof obj === "string") {
      return this.evaluateExpression(obj);
    }

    if (Array.isArray(obj)) {
      return obj.map((item) => this.evaluateObject(item));
    }

    if (typeof obj === "object" && obj !== null) {
      const result: any = {};
      Object.entries(obj).forEach(([key, value]) => {
        result[key] = this.evaluateObject(value);
      });
      return result;
    }

    return obj;
  }

  /**
   * Add node to execution history
   */
  addToHistory(
    nodeId: string,
    nodeType: string,
    userInput?: any,
    output?: any
  ): void {
    this.history.push({
      nodeId,
      nodeType,
      timestamp: new Date(),
      userInput,
      output,
    });
  }

  /**
   * Track user journey step
   */
  trackJourneyStep(step: string): void {
    // Avoid duplicate consecutive steps
    if (this.userJourney[this.userJourney.length - 1] !== step) {
      this.userJourney.push(step);
    }
  }

  /**
   * Get execution state for persistence
   */
  getState(): any {
    return {
      variables: this.getAllVariables(),
      currentNodeId: this.currentNodeId,
      history: this.history,
      userJourney: this.userJourney,
      sessionId: this.sessionId,
    };
  }

  /**
   * Restore execution state
   */
  restoreState(state: any): void {
    if (state.variables) {
      this.setVariables(state.variables);
    }
    if (state.currentNodeId) {
      this.currentNodeId = state.currentNodeId;
    }
    if (state.history) {
      this.history = state.history;
    }
    if (state.userJourney) {
      this.userJourney = state.userJourney;
    }
    if (state.sessionId) {
      this.sessionId = state.sessionId;
    }
  }

  /**
   * Clear context
   */
  clear(): void {
    this.variables.clear();
    this.currentNodeId = null;
    this.history = [];
    this.userJourney = [];
  }

  // Helper to parse arguments safely handling nested parenthesis, brackets, and commas
  private parseHelperArgs(expression: string, helperName: string): string[] {
    const content = expression.substring(helperName.length + 1, expression.length - 1);
    const args: string[] = [];
    let depth = 0; // tracks (), {}, []
    let current = '';

    for (let i = 0; i < content.length; i++) {
      const ch = content[i];
      if (ch === '(' || ch === '{' || ch === '[') {
        depth++;
        current += ch;
      } else if (ch === ')' || ch === '}' || ch === ']') {
        depth--;
        current += ch;
      } else if (ch === ',' && depth === 0) {
        args.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) args.push(current.trim());
    return args;
  }

  /**
   * Resolve an argument that may be a variable name OR an inline object/array literal
   * e.g. "{[currentGroupQuestionId]: currentAnswer}" — evaluates keys/values as variables
   */
  private resolveArgument(arg: string): any {
    const trimmed = arg.trim();

    // Inline object literal: { key: value } or { [computedKey]: value }
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const inner = trimmed.slice(1, -1).trim();
      const result: Record<string, any> = {};
      // Split by comma at depth 0
      const pairs = this.splitAtDepthZero(inner, ',');
      for (const pair of pairs) {
        const colonIdx = this.findColonAtDepthZero(pair);
        if (colonIdx === -1) continue;
        let keyPart = pair.slice(0, colonIdx).trim();
        const valPart = pair.slice(colonIdx + 1).trim();

        // Computed key: [varName]
        let resolvedKey: string;
        if (keyPart.startsWith('[') && keyPart.endsWith(']')) {
          const keyVar = keyPart.slice(1, -1).trim();
          resolvedKey = String(this.resolveVariable(keyVar) ?? keyVar);
        } else {
          // Strip quotes from string keys
          resolvedKey = keyPart.replace(/^['"]|['"]$/g, '');
        }

        result[resolvedKey] = this.resolveArgument(valPart);
      }
      return result;
    }

    // Inline array literal: [ val1, val2 ]
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      const items = this.splitAtDepthZero(inner, ',');
      return items.map(item => this.resolveArgument(item.trim()));
    }

    // Fall back to plain variable / literal resolution
    return this.resolveVariable(trimmed);
  }

  private splitAtDepthZero(str: string, sep: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '(' || ch === '{' || ch === '[') depth++;
      else if (ch === ')' || ch === '}' || ch === ']') depth--;
      if (ch === sep && depth === 0) {
        parts.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) parts.push(current);
    return parts;
  }

  private findColonAtDepthZero(str: string): number {
    let depth = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '(' || ch === '{' || ch === '[') depth++;
      else if (ch === ')' || ch === '}' || ch === ']') depth--;
      else if (ch === ':' && depth === 0) return i;
    }
    return -1;
  }

  private findOperatorAtDepthZero(str: string, op: string): number {
    let depth = 0;
    let inStr = false;
    let strChar = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inStr) {
        if (ch === strChar && str[i - 1] !== '\\') inStr = false;
        continue;
      }
      if (ch === '"' || ch === "'") { inStr = true; strChar = ch; continue; }
      if (ch === '(' || ch === '{' || ch === '[') depth++;
      else if (ch === ')' || ch === '}' || ch === ']') depth--;
      else if (depth === 0 && str[i] === op) return i;
    }
    return -1;
  }

  /**
   * Evaluate a boolean condition expression
   * Supports: ==, !=, ===, !==, >, <, >=, <=
   */
  private evaluateCondition(condition: string): boolean {
    const ops = ['===', '!==', '==', '!=', '>=', '<=', '>', '<'];
    for (const op of ops) {
      const idx = condition.indexOf(op);
      if (idx !== -1) {
        const left = this.resolveArgument(condition.slice(0, idx).trim());
        const right = this.resolveArgument(condition.slice(idx + op.length).trim());
        switch (op) {
          case '===': return left === right;
          case '!==': return left !== right;
          // eslint-disable-next-line eqeqeq
          case '==': return left == right;
          // eslint-disable-next-line eqeqeq
          case '!=': return left != right;
          case '>=': return Number(left) >= Number(right);
          case '<=': return Number(left) <= Number(right);
          case '>': return Number(left) > Number(right);
          case '<': return Number(left) < Number(right);
        }
      }
    }
    // Plain truthy check
    const val = this.resolveArgument(condition);
    return !!val;
  }

  // Helper to resolve variable or literal
  private resolveVariable(varName: string): any {
    const trimmed = varName.trim();
    if (!isNaN(Number(trimmed))) return Number(trimmed);
    if (trimmed.startsWith("'") || trimmed.startsWith('"')) return trimmed.replace(/^['"]|['"]$/g, "");
    // Delegate to getVariableValue which handles nested paths, variable indices, and arithmetic
    return this.getVariableValue(trimmed);
  }

  // Helper to parse value
  private parseValue(valStr: string): any {
    if (!isNaN(Number(valStr))) return Number(valStr);
    return valStr.replace(/['"]/g, "");
  }
}
