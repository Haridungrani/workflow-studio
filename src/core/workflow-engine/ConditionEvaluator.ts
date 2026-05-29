import { ExecutionContext } from "./ExecutionContext";

export type ConditionOperator =
  | "equals"
  | "notEquals"
  | "contains"
  | "notContains"
  | "greaterThan"
  | "lessThan"
  | "greaterThanOrEqual"
  | "lessThanOrEqual"
  | "isEmpty"
  | "isNotEmpty"
  | "startsWith"
  | "endsWith";

export interface Condition {
  operator: ConditionOperator;
  value: any;
  targetNode?: string;
}

export class ConditionEvaluator {
  /**
   * Evaluate a single condition
   */
  evaluate(
    variable: any,
    condition: Condition,
    context: ExecutionContext
  ): boolean {
    const leftValue = variable;
    const rightValue = context.evaluateExpression(condition.value);

    switch (condition.operator) {
      case "equals":
        return this.equals(leftValue, rightValue);

      case "notEquals":
        return !this.equals(leftValue, rightValue);

      case "contains":
        return this.contains(leftValue, rightValue);

      case "notContains":
        return !this.contains(leftValue, rightValue);

      case "greaterThan":
        return this.greaterThan(leftValue, rightValue);

      case "lessThan":
        return this.lessThan(leftValue, rightValue);

      case "greaterThanOrEqual":
        return this.greaterThanOrEqual(leftValue, rightValue);

      case "lessThanOrEqual":
        return this.lessThanOrEqual(leftValue, rightValue);

      case "isEmpty":
        return this.isEmpty(leftValue);

      case "isNotEmpty":
        return !this.isEmpty(leftValue);

      case "startsWith":
        return this.startsWith(leftValue, rightValue);

      case "endsWith":
        return this.endsWith(leftValue, rightValue);

      default:
        console.warn(`Unknown operator: ${condition.operator}`);
        return false;
    }
  }

  /**
   * Evaluate multiple conditions (AND logic)
   */
  evaluateAll(
    variable: any,
    conditions: Condition[],
    context: ExecutionContext
  ): boolean {
    return conditions.every((condition) =>
      this.evaluate(variable, condition, context)
    );
  }

  /**
   * Evaluate multiple conditions (OR logic)
   */
  evaluateAny(
    variable: any,
    conditions: Condition[],
    context: ExecutionContext
  ): boolean {
    return conditions.some((condition) =>
      this.evaluate(variable, condition, context)
    );
  }

  /**
   * Find matching condition and return target node
   */
  findMatchingTarget(
    variable: any,
    conditions: Condition[],
    context: ExecutionContext
  ): string | null {
    for (const condition of conditions) {
      if (this.evaluate(variable, condition, context)) {
        return condition.targetNode || null;
      }
    }
    return null;
  }

  // Operator implementations

  private equals(left: any, right: any): boolean {
    // Handle case-insensitive string comparison
    if (typeof left === "string" && typeof right === "string") {
      return left.toLowerCase() === right.toLowerCase();
    }
    return left === right;
  }

  private contains(left: any, right: any): boolean {
    if (typeof left === "string" && typeof right === "string") {
      return left.toLowerCase().includes(right.toLowerCase());
    }
    if (Array.isArray(left)) {
      return left.includes(right);
    }
    return false;
  }

  private greaterThan(left: any, right: any): boolean {
    const leftNum = Number(left);
    const rightNum = Number(right);
    if (isNaN(leftNum) || isNaN(rightNum)) return false;
    return leftNum > rightNum;
  }

  private lessThan(left: any, right: any): boolean {
    const leftNum = Number(left);
    const rightNum = Number(right);
    if (isNaN(leftNum) || isNaN(rightNum)) return false;
    return leftNum < rightNum;
  }

  private greaterThanOrEqual(left: any, right: any): boolean {
    const leftNum = Number(left);
    const rightNum = Number(right);
    if (isNaN(leftNum) || isNaN(rightNum)) return false;
    return leftNum >= rightNum;
  }

  private lessThanOrEqual(left: any, right: any): boolean {
    const leftNum = Number(left);
    const rightNum = Number(right);
    if (isNaN(leftNum) || isNaN(rightNum)) return false;
    return leftNum <= rightNum;
  }

  private isEmpty(value: any): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value === "string") return value.trim() === "";
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === "object") return Object.keys(value).length === 0;
    return false;
  }

  private startsWith(left: any, right: any): boolean {
    if (typeof left === "string" && typeof right === "string") {
      return left.toLowerCase().startsWith(right.toLowerCase());
    }
    return false;
  }

  private endsWith(left: any, right: any): boolean {
    if (typeof left === "string" && typeof right === "string") {
      return left.toLowerCase().endsWith(right.toLowerCase());
    }
    return false;
  }

  /**
   * Evaluate complex expression
   * Example: "{{selectedGrievanceType.value}} == 'application'"
   */
  evaluateExpression(expression: string, context: ExecutionContext): boolean {
    // Replace variables with their values, wrapping strings in quotes
    const evaluatedExpr = this.replaceVariablesWithQuoting(expression, context);

    console.log(`[ConditionEvaluator] Original: ${expression}`);
    console.log(`[ConditionEvaluator] Evaluated: ${evaluatedExpr}`);

    try {
      const result = Boolean(eval(evaluatedExpr));
      console.log(`[ConditionEvaluator] Result: ${result}`);
      return result;
    } catch (error) {
      console.error("[ConditionEvaluator] Error:", error);
      return false;
    }
  }

  /**
   * Replace variables with their values, wrapping string values in quotes for proper evaluation
   * Delegates to ExecutionContext.evaluateExpression for full expression support
   * (nested paths, variable indices, arithmetic, helpers)
   */
  private replaceVariablesWithQuoting(expression: string, context: ExecutionContext): string {
    // Use brace-balanced scanning to find {{...}} tokens (handles nested {} inside)
    let result = '';
    let i = 0;

    while (i < expression.length) {
      if (expression[i] === '{' && expression[i + 1] === '{') {
        // Find matching }} with depth tracking
        let depth = 0;
        let j = i + 2;
        let found = false;
        while (j < expression.length) {
          const ch = expression[j];
          if (ch === '{') { depth++; j++; }
          else if (ch === '}') {
            if (depth > 0) { depth--; j++; }
            else if (expression[j + 1] === '}') {
              const varName = expression.slice(i + 2, j).trim();
              const value = context.evaluateExpression(`{{${varName}}}`);
              if (value === undefined || value === null) {
                result += "''";
              } else if (typeof value === "string") {
                result += `'${value.replace(/'/g, "\\'")}'`;
              } else if (typeof value === "number" || typeof value === "boolean") {
                result += String(value);
              } else if (typeof value === "object") {
                result += `'${JSON.stringify(value).replace(/'/g, "\\'")}'`;
              } else {
                result += `'${String(value).replace(/'/g, "\\'")}'`;
              }
              i = j + 2;
              found = true;
              break;
            } else { j++; }
          } else { j++; }
        }
        if (!found) {
          result += expression[i];
          i++;
        }
      } else {
        result += expression[i];
        i++;
      }
    }

    return result;
  }
}
