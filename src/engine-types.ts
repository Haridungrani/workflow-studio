// Workflow Builder Types

export type NodeType =
  | "trigger"
  | "message"
  | "button_list"
  | "question"
  | "condition"
  | "apiCall"
  | "displayData"
  | "ui"
  | "fileUpload"
  | "dropdown"
  | "checkbox"
  | "authentication"
  | "variable_transfer"
  | "end"
  | "subflow"
  | "session"
  | "checkbox_radio"
  | "aiAssistant"
  | "customCode";

export type UserType = "department_user" | "anonymous" | "investor";

export type UIType =
  | "card"
  | "accordion"
  | "tabs"
  | "stepper"
  | "progressbar"
  | "table"
  | "grid"
  | "timeline"
  | "tree"
  | "calendar"
  | "dropdown"
  | "multiselect"
  | "tags"
  | "colorpicker"
  | "toggle"
  | "file"
  | "video"
  | "audio"
  | "link"
  | "image"
  | "list"
  | "checkbox"
  | "radio"
  | "slider"
  | "rating"
  | "datepicker"
  | "switch"

export interface DropdownOption {
  label: string;
  value: string;
  icon?: string;
  disabled?: boolean;
}

export type WorkflowStatus = "under_development" | "draft" | "inactive" | "active" | "archived";

// Workflow-level types

export interface WorkflowViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface WorkflowVariable {
  name: string;
  type: string;
  default?: any;
  description?: string;
}

export interface SubflowInput {
  type: string;
  description: string;
  default?: any;
}

export interface SubflowOutput {
  type: string;
  description: string;
}

export interface WorkflowAction {
  name: string;
  type: "navigation" | "display" | "download" | "api" | "custom";
  description: string;
}

export interface AccessControl {
  allowedUserTypes: UserType[];
  requiresAuth: boolean;
  customPermissions?: string[];
}

export interface WorkflowMetadata {
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy?: string;
  tags: string[];
}

// Complete Workflow Interface
export interface Workflow {
  id: string;
  name: string;
  description: string;
  version: string;
  module: string;
  status: WorkflowStatus;
  accessControl: AccessControl;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  variables?: WorkflowVariable[];
  metadata?: WorkflowMetadata;
  viewport?: WorkflowViewport;
  type?: "main" | "subflow";
  inputs?: Record<string, SubflowInput>;
  outputs?: Record<string, SubflowOutput>;
  actions?: WorkflowAction[];
  subflows?: Record<string, Workflow>;
}

// Base Node Interface
export interface WorkflowNode {
  id: string;
  name: string; // Readable identifier used for logic connections
  type: NodeType;
  position: { x: number; y: number };
  data: any; // Node-specific data
  width?: number;
  height?: number;
  selected?: boolean;
}

// Edge/Connection Interface
export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  label?: string | any;
  condition?: any;
}

// Node Data Types for specific node types

export interface TriggerNodeData {
  label: string;
  description?: string;
  triggerAction?: string; // Single trigger action (legacy)
  triggers?: string[]; // Multiple trigger words/phrases (new format)
  name?: string; // Node name for reference
}

export interface MessageNodeData {
  parts: boolean;
  content: string;
  contentType?: "text" | "card" | "image" | "video" | "audio" | "carousel" | "list" | "filtered_list" | "table" | "link" | "progress" | "kya_pdf_download" | "richList" | "customCode";
  mediaAlt?: string; 
  media?: {
    url: string;
    type: "image" | "video" | "audio";
    alt?: string;
  };
  inputType?: "button" | "radio" | "checkbox";
  options?: Array<{ label: string; value: string }>;
  dynamicOptions?: string; // Expression like {{currentOptions}} that resolves to [{label, value}] at runtime
  saveAs?: string; // If inputs are used
  minSelections?: number; // For checkbox - minimum selections required
  maxSelections?: number; // For checkbox - maximum selections allowed
  required?: boolean; // Whether selection is required
  buttons?: Array<{
    label: string;
    action: string;
    icon?: string;
    data?: any;
  }>;
  richCard?: {
    title?: string;
    subtitle?: string;
    formattedText?: string;
    imageUrl?: string;
    imageAlt?: string;
    buttons?: Array<{
      title: string;
      url: string;
    }>;
  };
  richCards?: Array<{
    title?: string;
    subtitle?: string;
    formattedText?: string;
    imageUrl?: string;
    imageAlt?: string;
    buttons?: Array<{
      title: string;
      url: string;
    }>;
  }>;
  sideButtonConfig?: {
    enabled: boolean;
    saveAs?: string;
    additionalJson?: string;
  };
  listConfig?: {
    itemTemplate?: string;
    fields?: Array<{ key: string; label?: string }>;
    pagination?: {
      enabled: boolean;
      options?: string;
      itemsPerPage?: number;
      currentPageVar?: string;
      showPageNumbers?: boolean;
      maxPageButtons?: number;
      showPrevNext?: boolean;
      prevLabel?: string;
      nextLabel?: string;
      showInfo?: boolean;
      infoText?: string;
    };
    metadata?: {
      showSearchBar?: boolean;
      showBackButton?: boolean;
    };
  };
  /** Config for the generic filtered_list content type */
  filteredListConfig?: {
    title?: string;
    emptyMessage?: string;
    columns?: Array<{
      key: string;
      label: string;
    }>;
    /** Variable path to the data array, e.g. "kyaResults.approvals" */
    dataSource: string;
    /** Field key used as the primary title in each row */
    titleField: string;
    /** Field key used for the badge/tag label (optional) */
    badgeField?: string;
    /** Mapping of badge field values to display labels */
    badgeLabels?: Record<string, string>;
    /** Field key used as external link href (optional) */
    linkField?: string;
    /** Field key used as the unique id (optional, for side-button data) */
    idField?: string;
    /** Field key that determines which action button variant to show.
     *  When the value equals actionTriggerValue → show actionButton, else show linkButton */
    actionTriggerField?: string;
    actionTriggerValue?: string;
    /** Primary action button config (e.g. "Add to Dashboard") */
    actionButton?: {
      label: string;
      action: string;
    };
    /** External link button config (e.g. "Click here to apply") */
    linkButton?: {
      label: string;
    };
    /** Items per page */
    pageSize?: number;
    /** Show row index */
    showIndex?: boolean;
    /** Show search input */
    showSearch?: boolean;
    /** Show badge filter dropdown */
    showFilter?: boolean;
    /** Show PDF download button */
    showPdfDownload?: boolean;
    /** PDF document title */
    pdfTitle?: string;
  };
  customCodeConfig?: { code?: string; language?: string; label?: string };
  richListConfig?: { mode: string; template: string; dataSource?: string; itemsJson?: string; wrapperStyle?: string; emptyMessage?: string; actions?: { action: string; label: string; saveAs?: string }[] };
  tableConfig?: {
    columns: Array<{
      key: string;
      label: string;
      width?: string;
      align?: "left" | "center" | "right";
      statusType?: boolean;
    }>;
    pagination?: {
      enabled: boolean;
      options?: string;
      itemsPerPage?: number;
      currentPageVar?: string;
      showPageNumbers?: boolean;
      maxPageButtons?: number;
      showPrevNext?: boolean;
      prevLabel?: string;
      nextLabel?: string;
      showInfo?: boolean;
      infoText?: string;
    };
  };
  linkConfig?: {
    url?: string;
    label?: string;
    openIn?: "newTab" | "sameTab" | "currentWindow";
  };
  metadata?: {
    showSearchBar?: boolean;
    showBackButton?: boolean;
  };
  // Progress bar configuration
  progressConfig?: {
    current?: number | string; // Current step (number or variable reference like {{step}})
    total?: number | string; // Total steps (number or variable reference like {{total}})
    percentage?: number | string; // Direct percentage (0-100 or variable reference)
    label?: string; // Optional label like "Step 1 of 5"
    showPercentage?: boolean; // Show percentage text
    showStepCount?: boolean; // Show "X of Y" text
    color?: string; // Bar color (default: blue)
    height?: string; // Bar height (default: 8px)
    animated?: boolean; // Animate the progress bar
  };
  // KYA PDF Download configuration
  kyaPDFConfig?: {
    resultsVariable?: string; // Variable name containing KYA results (default: "kyaResults")
    questionsVariable?: string;  // Add this line
    answersVariable?: string; // Variable name containing user answers (default: "allAnswers")
    includeDisclaimer?: boolean; // Include disclaimer in PDF (default: true)
    includeAnswers?: boolean; // Include user answers in PDF (default: true)
    filename?: string; // PDF filename (default: "KYA-Report.pdf")
    title?: string; // PDF title (default: "Know Your Approvals Report")
    showDownloadLink?: boolean; // Show download link in message (default: true)
    downloadMessage?: string; // Message to show with download link
  };
  active?: boolean; // If false, node is inactive

  // Multi-platform support — Message node only
  // Which platforms should render this node. Omit = all platforms (web + whatsapp + mobile).
  showOn?: Array<"web" | "whatsapp" | "mobile">;

  // Platform-specific content overrides
  platforms?: {
    whatsapp?: {
      contentType?: "text" | "image" | "video" | "audio" | "document";
      content?: string;
      interactiveType?: "reply_buttons" | "list_message" | "cta_url" | "flow";
      buttons?: Array<{ label: string; action: string; description?: string }>;
      buttonLabel?: string;       // Required for list_message — opens the list
      listSectionTitle?: string;  // Section heading inside WA list
      listDataVariable?: string;  // Variable path for dynamic list data e.g. {{myVar.data}}
      ctaUrl?: string;            // For cta_url type
      ctaButtonLabel?: string;    // Button label for CTA URL
      flowId?: string;            // For flow type
      flowCta?: string;           // Flow button label
      mediaUrl?: string;
      caption?: string;
      filename?: string;          // For document type
    };
    mobile?: {
      content?: string;           // Text override only — content type stays the same
    };
  };
}

export interface ButtonNodeData {
  message?: string;
  buttons: Array<{
    label: string;
    action: string;
    icon?: string;
    data?: any;
  }>;
  buttonStyle?: "grid" | "list" | "dropdown";
  buttonMode?: "blur" | "chip"; // chip = hide buttons after click, blur = show disabled/blurred buttons after click (default)
  // Dynamic buttons generated at runtime from a context variable (array of {label, value})
  dynamicButtons?: {
    source: string;       // Expression like {{currentOptions}} that resolves to [{label, value}]
    action: string;       // The action string for all generated buttons
    inputType?: "select" | "checkbox"; // "select" = single pick buttons, "checkbox" = multi-select
    saveAs?: string;      // Variable name to store selected value(s) — for checkbox mode
    required?: boolean;
    minSelections?: number;
    maxSelections?: number;
  };
}

export interface QuestionNodeData {
  questionText: string;
  inputType:
  | "text"
  | "textarea"
  | "number"
  | "email"
  | "phone"
  | "video"
  | "audio"
  | "image"
  | "file"
  | "checkbox"
  | "radio"
  | "date"
  | "time"
  | "colorpicker"
  | "switch"
  | "slider"
  | "rangeslider"
  | "rating"
  | "datepicker"
  | "timepicker"
  | "autocomplete"
  | "tags"
  | "card"
  | "accordion"
  | "tabs"
  | "stepper"
  | "progressbar"
  | "table"
  | "grid"
  | "timeline"
  | "tree"
  | "calendar"
  | "dropdown"
  | "multiselect"
  | "tags"
  | "colorpicker"
  | "checkbox"
  | "toggle"
  | "link"
  | "list";
  saveAs?: string;
  placeholder?: string;
  required?: boolean;
  validation?: {
    pattern?: string;
    minLength?: number;
    maxLength?: number;
    min?: number;
    max?: number;
    required? : boolean;
    customMessage?: string;
  };
}

// Additional type definitions
export interface DropdownOption {
  label: string;
  value: string;
  icon?: string;
  disabled?: boolean;
}

export interface DisplayDataNodeData {
  displayType?: "text" | "table" | "list" | "cards" | "accordion" | "image" | "video" | "audio";
  title?: string;
  subtitle?: string;
  templateFormat?: string;
  emptyMessage?: string;
}

export interface APICallNodeData {
  url: string;
  method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  params?: Record<string, any>;
  headers?: Record<string, string>;
  body?: any;
  responseMapping?: {
    saveAs?: string;
    transformPath?: string;
  };
  usePredefinedErrors?: boolean;
}

export interface ConditionNodeData {
  conditionType?: "expression" | "variable";
  expression?: string;
  variable?: string;
  conditions?: Array<{
    operator: "equals" | "notEquals" | "contains" | "notContains" | "greaterThan" | "lessThan" | "startsWith" | "endsWith";
    value: any;
    targetNode?: string;
  }>;
  defaultNode?: string;
}

export interface FileUploadNodeData {
  content?: string;
  allowedTypes: string[];
  maxSize: number; // in bytes
  maxFiles: number;
  saveAs: string;
  required?: boolean;
}

export interface DropdownNodeData {
  saveAs: string;
  placeholder?: string;
  searchable?: boolean;
  multiSelect?: boolean;
  options?: DropdownOption[];
}

export interface AuthenticationNodeData {
  authType: "login" | "logout" | "register" | "reset_password" | "verify";
  provider?: string;
  redirectOnSuccess?: string;
  redirectOnFailure?: string;
  saveTokenAs?: string;
  requireVerified?: boolean;
}

export interface UINodeData {
  uiType: UIType;
  config: any;
  saveAs?: string;
  validation?: {
    required?: boolean;
    errorMessage?: string;
  };
  nextNode?: string;
}

export interface SubflowNodeData {
  workflowId: string;
  workflowName?: string;
  allowedUserTypes?: string[];
  inputs?: Record<string, any>;
  outputs?: Record<string, string>;
  waitForCompletion?: boolean;
  async?: boolean;
  transferMessage?: string;
}

export interface VariableNodeData {
  initialValue?: any;
  name: string;
}

export interface VariableTransferNodeData {
  targetVariable: string; // Variable name to store the transferred data
  sourceTemplate: string; // Template to extract data from (supports {{variable}} patterns)
  message?: string; // Optional message to show after transfer
  showMessage?: boolean; // Whether to show a message (default: true)
}

export interface CheckboxRadioNodeData {
  inputType: "checkbox" | "radio";
  question?: string;              // Label/question text (supports {{variables}})
  options?: Array<{ label: string; value: string }>;  // Static options
  dynamicOptions?: string;        // Expression resolving to [{label, value}] at runtime
  saveAs?: string;                // Variable name to store the answer
  required?: boolean;
  minSelections?: number;         // Checkbox only
  maxSelections?: number;         // Checkbox only
  backButton?: boolean;           // Show a back button
  backButtonLabel?: string;       // Back button label, default "← Back"
  backAction?: string;            // Edge action for back button
}

export interface EndNodeData {
  isActive?: boolean;
}

export interface SessionNodeData {
  action: "start" | "save" | "resume" | "end" | "check_timeout";
  // Session identifier (can be variable reference like {{sessionId}})
  sessionId?: string;
  // Where to store the session ID (variable name)
  saveSessionIdAs?: string;
  // Session timeout in minutes (default: 30)
  timeoutMinutes?: number;
  // Session data to save
  saveData?: {
    enabled: boolean;
    // Variables to include in session data (empty = all variables)
    includeVariables?: string[];
    // Custom data to include (supports {{variable}})
    customData?: Record<string, any>;
  };
  // API configuration for session persistence
  apiConfig?: {
    enabled: boolean;
    saveEndpoint?: string; // API endpoint to save session
    loadEndpoint?: string; // API endpoint to load session
    updateEndpoint?: string; // API endpoint to update session
    headers?: Record<string, string>; // Custom headers
  };
  // Resume configuration
  resumeConfig?: {
    enabled: boolean;
    // Where to store the loaded session data
    saveAs?: string;
    // Message to show when resuming
    resumeMessage?: string;
    // Whether to restore workflow position
    restorePosition?: boolean;
    // Variable name to store the node ID to resume from
    resumeNodeVariable?: string;
  };
  // Guest vs logged-in user handling
  guestHandling?: {
    enabled: boolean;
    // Where to store user type
    saveUserTypeAs?: string;
    // Different session IDs for guest vs logged-in
    useSeparateSessions?: boolean;
  };
  // Optional message to show after action
  message?: string;
  // Metadata for tracking
  metadata?: {
    workflowId?: string;
    workflowName?: string;
    userId?: string;
    userName?: string;
    startTime?: string;
    endTime?: string;
    status?: "active" | "paused" | "completed" | "expired";
  };
}

export interface AIAssistantNodeData {
  chatbotId?: number; // Chatbot ID for AI assistant (default: 698)
}

export interface CustomCodeNodeData {
  label?: string;          // Display label shown in the canvas node
  code: string;            // The code to render (HTML / JSX / JS)
  language: "html" | "jsx" | "js";  // Language selector
  description?: string;    // Optional description for documentation
}
