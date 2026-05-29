/**
 * WAOutputConverter
 *
 * Converts engine message objects → Meta Graph API JSON payloads.
 *
 * Auto-convert rules (applied in order):
 *  - interactiveType "cta_url"        → interactive/cta_url
 *  - interactiveType "flow"           → interactive/flow
 *  - interactiveType "list_message" + listData → interactive/list (using listData)
 *  - contentType image/video/audio    → media payload
 *  - contentType document             → document payload
 *  - carousel/table/filtered_list/progress → SKIP silently
 *  - contentType "list"               → interactive/list (from listData)
 *  - buttons.length 0                 → type: "text"
 *  - buttons.length 1–3               → interactive/button (reply buttons)
 *  - buttons.length 4–10              → interactive/list (1 section)
 *  - buttons.length > 10              → interactive/list PAGE 1 only (stored in __waPagination)
 *
 * Side-button encoding:
 *  When a list message has sideButtons, each row's ID is encoded as:
 *    "sb:<sideButtonAction>:<itemId>"
 *  The simulate/webhook routes decode this back to side-button format before passing to engine.
 *
 * Pagination:
 *  Only page 1 is returned as a WA payload. Additional pages are returned via
 *  `buildPaginatedListPage(store, pageNum)` called directly from simulate/webhook
 *  when input is "__wa_next_N" or "__wa_prev_N".
 *
 * WA limits enforced:
 *  - button title: max 20 chars (truncated)
 *  - button id (action): max 256 chars
 *  - list row title: max 24 chars
 *  - list row description: max 72 chars
 *  - message body: max 1024 chars
 */

export interface WAApiPayload {
  messaging_product: "whatsapp";
  to: string;
  type: string;
  [key: string]: any;
}

/** Stored pagination data for a list that exceeds 10 rows (keyed by list body hash) */
export interface WAPaginationStore {
  body: string;
  btnLabel: string;
  secTitle: string;
  chunks: Array<Array<{ id: string; title: string; description?: string }>>;
}


// 8 items per page: leaves room for both ← Prev and Next → nav rows (max 10 per section, Meta limit)
const ITEMS_PER_SECTION = 8;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function trunc(str: string | undefined, max: number): string {
  if (!str) return "";
  return str.length > max ? str.slice(0, max - 1) + "…" : str;
}

/** Strip HTML tags and convert <br> to newlines for WhatsApp plain-text messages */
function sanitizeForWA(str: string): string {
  return str
    .replace(/<br\s*\/?>/gi, "\n")   // <br> / <br/> → newline
    .replace(/<[^>]+>/g, "");        // strip remaining HTML tags
}

function truncBody(str: string): string {
  return trunc(sanitizeForWA(str), 4096); // Meta limit: 4096 chars for text/list body
}

function truncCaption(str: string): string {
  return trunc(sanitizeForWA(str), 1024); // Meta limit: 1024 chars for media captions
}

function makeTextPayload(to: string, body: string): WAApiPayload {
  return {
    messaging_product: "whatsapp",
    to,
    type: "text",
    text: { body: truncBody(body) },
  };
}

function makeReplyButtons(
  to: string,
  body: string,
  buttons: Array<{ label: string; action: string }>,
): WAApiPayload {
  return {
    messaging_product: "whatsapp",
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: truncBody(body) },
      action: {
        buttons: buttons.slice(0, 3).map((b) => ({
          type: "reply",
          reply: {
            id: b.action.slice(0, 256),
            title: trunc(b.label, 20),
          },
        })),
      },
    },
  };
}

function makeListMessage(
  to: string,
  body: string,
  buttonLabel: string,
  sections: Array<{ title: string; rows: Array<{ id: string; title: string; description?: string }> }>,
): WAApiPayload {
  return {
    messaging_product: "whatsapp",
    to,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: truncBody(body) },
      action: {
        button: trunc(buttonLabel || "View Options", 20),
        sections: sections.map((s) => ({
          title: trunc(s.title, 24),
          rows: s.rows.map((r) => ({
            id: r.id.slice(0, 256),
            title: trunc(r.title, 24),
            description: trunc(r.description, 72),
          })),
        })),
      },
    },
  };
}

/**
 * Build a single page from a WAPaginationStore.
 * Page numbers are 1-based.
 */
export function buildPaginatedListPage(
  store: WAPaginationStore,
  to: string,
  pageNum: number,
): WAApiPayload {
  const idx = pageNum - 1;
  const chunk = store.chunks[idx];
  if (!chunk) {
    return makeTextPayload(to, "Page not found.");
  }
  const isFirst = idx === 0;
  const isLast = idx === store.chunks.length - 1;
  const pageRows = [...chunk];
  if (!isFirst) pageRows.unshift({ id: `__wa_prev_${idx}`, title: "← Previous" });
  if (!isLast) pageRows.push({ id: `__wa_next_${idx + 2}`, title: "Next →" });
  const pageBody = `${truncBody(store.body)}\n\n(Page ${pageNum} of ${store.chunks.length})`;
  return makeListMessage(to, pageBody, store.btnLabel, [
    { title: `${store.secTitle} (${pageNum}/${store.chunks.length})`, rows: pageRows },
  ]);
}

/**
 * Build rows from listData using field config.
 * When sideButtonAction is provided, encodes it into the row ID: "sb:<action>:<itemId>"
 * Also returns a dataMap: {itemId → full item} for session-side enrichment.
 */
function buildListRows(
  listData: any[],
  fields: any[],
  sideButtonAction?: string,
  titleField?: string,
): { rows: Array<{ id: string; title: string; description?: string }> } {
  const rows = listData.map((item: any, idx: number) => {
    let rowTitle = "";
    let rowDesc: string | undefined = undefined;
    let itemId = String(idx);

    if (Array.isArray(item)) {
      rowTitle = String(item[0] ?? "");
      rowDesc = item[1] ? String(item[1]) : undefined;
      itemId = String(item[item.length - 1] ?? idx);
    } else if (typeof item === "object" && item !== null) {
      // titleField (from WA list config) takes priority, then fields array, then auto-detect
      const titleKey = titleField ?? fields[0]?.name ?? fields[0]?.key;
      const resolvedTitleKey = titleKey ?? (() => {
        // Auto-detect: prefer question/title/name/label, fallback to first non-id string field
        const preferred = ["question", "title", "name", "label"];
        return preferred.find((k) => typeof item[k] === "string") ?? Object.keys(item)[0];
      })();
      const secondKey = fields[1]?.name ?? fields[1]?.key ?? "";
      rowTitle = trunc(sanitizeForWA(item[resolvedTitleKey] !== undefined ? String(item[resolvedTitleKey]) : String(Object.values(item)[0] ?? "")), 24);
      const rawDesc = secondKey && item[secondKey] !== undefined ? String(item[secondKey]) : undefined;
      rowDesc = rawDesc ? trunc(sanitizeForWA(rawDesc), 72) : undefined;
      // Always use 'id' field for row IDs — keeps IDs short, enables context lookup
      itemId = item["id"] !== undefined ? String(item["id"]) : String(idx);
    } else {
      rowTitle = String(item ?? "");
      // For string items, use index as ID (keeps row IDs short, avoids 256-char overflow)
      itemId = String(idx);
    }

    // If this list is driven by side buttons, encode the action + item ID into the row ID
    // Decode: "sb:<action>:<itemId>" → side-button:<action>:{id:'<itemId>'}
    const rowId = sideButtonAction
      ? `sb:${sideButtonAction}:${itemId}`.slice(0, 200) // Meta list row ID limit: 200 chars
      : itemId;

    return { id: rowId, title: rowTitle, description: rowDesc };
  });
  return { rows };
}

// ─── Main converter ───────────────────────────────────────────────────────────

export interface ConvertResult {
  payloads: WAApiPayload[];
  /** Pagination store to save in session when list > 10 items */
  paginationStore?: WAPaginationStore;
}

/**
 * Convert a single engine message object to WA API payloads + optional pagination store.
 */
export function convertEngineMsgToWAWithPagination(
  msg: any,
  to: string,
): ConvertResult {
  // Engine stores most fields in msg.metadata; fall back to top-level for direct payloads
  const meta = msg.metadata ?? {};
  const contentType: string = msg.contentType ?? meta.contentType ?? msg.type ?? "text";
  const content: string = msg.content ?? msg.text ?? "";
  const buttons: Array<{ label: string; action: string; description?: string }> =
    msg.buttons ?? msg.options ?? [];

  // ── WA-specific interactive type overrides ──────────────────────────────────
  const interactiveType: string | undefined = msg.interactiveType ?? meta.interactiveType;

  if (interactiveType === "cta_url") {
    return {
      payloads: [
        {
          messaging_product: "whatsapp",
          to,
          type: "interactive",
          interactive: {
            type: "cta_url",
            body: { text: truncBody(content) },
            action: {
              name: "cta_url",
              parameters: {
                display_text: trunc(msg.ctaButtonLabel ?? meta.ctaButtonLabel ?? "Click here", 20),
                url: msg.ctaUrl ?? meta.ctaUrl ?? "",
              },
            },
          },
        },
      ],
    };
  }

  if (interactiveType === "flow") {
    return {
      payloads: [
        {
          messaging_product: "whatsapp",
          to,
          type: "interactive",
          interactive: {
            type: "flow",
            body: { text: truncBody(content) },
            action: {
              name: "flow",
              parameters: {
                flow_message_version: "3",
                flow_token: "unused",
                flow_id: msg.flowId ?? meta.flowId ?? "",
                flow_cta: trunc(msg.flowCta ?? meta.flowCta ?? "Open", 20),
                flow_action: "navigate",
              },
            },
          },
        },
      ],
    };
  }

  // ── Media types ─────────────────────────────────────────────────────────────
  // Engine stores the media URL in message.content (rawContent = the URL).
  // msg.mediaUrl / msg.metadata.mediaUrl are checked first for explicit overrides,
  // then fall back to content (which IS the URL for image/video/audio/document parts).
  const mediaLink: string = msg.mediaUrl ?? meta.mediaUrl ?? content ?? "";

  if (contentType === "image") {
    // caption = separate caption field if provided, otherwise empty (don't repeat the URL as caption)
    const imageCaption = msg.caption ?? meta.caption ?? "";
    return {
      payloads: [
        {
          messaging_product: "whatsapp",
          to,
          type: "image",
          image: { link: mediaLink, ...(imageCaption ? { caption: truncCaption(imageCaption) } : {}) },
        },
      ],
    };
  }

  if (contentType === "video") {
    const videoCaption = msg.caption ?? meta.caption ?? "";
    // Streaming platform URLs (YouTube, Vimeo, etc.) cannot be fetched as raw video files by Meta.
    // Send as plain text so WhatsApp auto-generates a link preview card (thumbnail + title).
    // User taps → opens in YouTube app / browser.
    const isStreamingUrl = /youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com/i.test(mediaLink);
    if (isStreamingUrl) {
      const body = videoCaption ? `${videoCaption}\n${mediaLink}` : mediaLink;
      return { payloads: [makeTextPayload(to, body)] };
    }
    return {
      payloads: [
        {
          messaging_product: "whatsapp",
          to,
          type: "video",
          video: { link: mediaLink, ...(videoCaption ? { caption: truncCaption(videoCaption) } : {}) },
        },
      ],
    };
  }

  if (contentType === "audio") {
    return {
      payloads: [
        {
          messaging_product: "whatsapp",
          to,
          type: "audio",
          audio: { link: mediaLink },
        },
      ],
    };
  }

  if (contentType === "document" || contentType === "kya_pdf_download") {
    const docCaption = msg.caption ?? meta.caption ?? "";
    return {
      payloads: [
        {
          messaging_product: "whatsapp",
          to,
          type: "document",
          document: {
            link: mediaLink,
            ...(docCaption ? { caption: truncCaption(docCaption) } : {}),
            filename: msg.filename ?? meta.filename ?? "document.pdf",
          },
        },
      ],
    };
  }

  // ── list_message interactiveType with dynamic variable data ─────────────────
  if (interactiveType === "list_message") {
    const dynListData: any[] = msg.listData ?? meta.listData ?? [];
    const dynListConfig: any = msg.listConfig ?? meta.listConfig ?? {};
    if (dynListData.length > 0) {
      // Re-use list logic below by recursing with contentType=list.
      // Must clear interactiveType in BOTH top-level and metadata to avoid infinite recursion.
      return convertEngineMsgToWAWithPagination({
        ...msg,
        contentType: "list",
        interactiveType: undefined,
        listData: dynListData,
        listConfig: dynListConfig,
        metadata: msg.metadata ? { ...msg.metadata, interactiveType: undefined } : undefined,
      }, to);
    }
    // No dynamic data — fall through to button auto-convert (static buttons → list)
  }

  // ── List contentType — convert listData to WA interactive list ──────────────
  if (contentType === "list") {
    const listData: any[] = msg.listData ?? meta.listData ?? [];
    const listConfig: any = msg.listConfig ?? meta.listConfig ?? {};
    const fields: any[] = listConfig.fields ?? [];

    // Detect side buttons — encode action into row ID so engine can route correctly
    const sideButtons: Array<{ label: string; action: string }> = msg.sideButtons ?? [];
    const primarySideButtonAction = sideButtons[0]?.action;

    if (!listData.length) {
      return { payloads: [makeTextPayload(to, msg.dataMissingMessage ?? meta.dataMissingMessage ?? content ?? "No data available")] };
    }

    const listTitleField: string | undefined = msg.listTitleField ?? meta.listTitleField;
    const { rows } = buildListRows(listData, fields, primarySideButtonAction, listTitleField);
    const btnLabel = msg.buttonLabel ?? meta.buttonLabel ?? "View List";
    const secTitle = msg.listSectionTitle ?? meta.listSectionTitle ?? "Options";

    if (rows.length <= 10) {
      return {
        payloads: [makeListMessage(to, content || "Select an option", btnLabel, [{ title: secTitle, rows }])],
      };
    }

    // Paginated — only return PAGE 1, store rest in paginationStore
    const chunks: Array<typeof rows> = [];
    for (let i = 0; i < rows.length; i += ITEMS_PER_SECTION) {
      chunks.push(rows.slice(i, i + ITEMS_PER_SECTION));
    }
    const store: WAPaginationStore = {
      body: content || "Select an option",
      btnLabel,
      secTitle,
      chunks,
    };
    const firstPagePayload = buildPaginatedListPage(store, to, 1);
    return { payloads: [firstPagePayload], paginationStore: store };
  }

  // ── Link contentType — PDF sent as document, other URLs sent as text ───────
  if (contentType === "link") {
    const linkConfig = meta.linkConfig ?? {};
    const url: string = linkConfig.url ?? content ?? "";
    const label: string = sanitizeForWA(linkConfig.label ?? "");

    if (!url) {
      return { payloads: [] };
    }

    const urlLower = url.toLowerCase();
    const isPdf = urlLower.endsWith(".pdf") || urlLower.includes(".pdf?");

    if (isPdf) {
      // Send PDF as downloadable document in WhatsApp
      const rawFilename = url.split("/").pop()?.split("?")[0] ?? "document.pdf";
      return {
        payloads: [
          {
            messaging_product: "whatsapp",
            to,
            type: "document",
            document: {
              link: url,
              ...(label ? { caption: truncCaption(label) } : {}),
              filename: rawFilename,
            },
          },
        ],
      };
    }

    // Non-PDF: send URL as clickable text (WA shows link preview automatically)
    const body = label ? `${label}\n${url}` : url;
    return { payloads: [makeTextPayload(to, body)] };
  }

  // ── Unsupported types — skip silently ───────────────────────────────────────
  const skip = ["carousel", "table", "filtered_list", "progress", "card", "accordion"];
  if (skip.includes(contentType)) {
    return { payloads: [] };
  }

  // ── Text / button auto-convert ───────────────────────────────────────────────
  if (buttons.length === 0) {
    return { payloads: [makeTextPayload(to, content)] };
  }

  if (buttons.length <= 3) {
    return { payloads: [makeReplyButtons(to, content, buttons)] };
  }

  // ── 4–10 buttons → single-section list ──────────────────────────────────────
  if (buttons.length <= 10) {
    const rows = buttons.map((b) => ({
      id: b.action,
      title: b.label,
      description: b.description,
    }));
    return {
      payloads: [
        makeListMessage(to, content, msg.buttonLabel ?? meta.buttonLabel ?? "View Options", [
          { title: msg.listSectionTitle ?? meta.listSectionTitle ?? "Options", rows },
        ]),
      ],
    };
  }

  // ── >10 buttons → paginated list, PAGE 1 only ────────────────────────────────
  const btnLabel = msg.buttonLabel ?? meta.buttonLabel ?? "View Options";
  const secTitle = msg.listSectionTitle ?? meta.listSectionTitle ?? "Options";
  const chunks: Array<Array<{ id: string; title: string; description?: string }>> = [];
  for (let i = 0; i < buttons.length; i += ITEMS_PER_SECTION) {
    chunks.push(
      buttons.slice(i, i + ITEMS_PER_SECTION).map((b) => ({
        id: b.action,
        title: b.label,
        description: b.description,
      })),
    );
  }
  const store: WAPaginationStore = {
    body: content,
    btnLabel,
    secTitle,
    chunks,
  };
  return { payloads: [buildPaginatedListPage(store, to, 1)], paginationStore: store };
}

/**
 * Convert a single engine message (legacy — returns payloads only, no pagination store).
 * Use convertEngineMsgToWAWithPagination for full pagination support.
 */
export function convertEngineMsgToWA(msg: any, to: string): WAApiPayload[] {
  return convertEngineMsgToWAWithPagination(msg, to).payloads;
}

/**
 * Convert an array of engine messages → WA payloads + merged pagination stores.
 * Returns { payloads, paginationStores } where paginationStores is keyed by message index.
 */
export function convertEngineMessagesToWAFull(
  messages: any[],
  to: string,
): { payloads: WAApiPayload[]; paginationStores: Record<number, WAPaginationStore> } {
  const payloads: WAApiPayload[] = [];
  const paginationStores: Record<number, WAPaginationStore> = {};

  messages.forEach((msg, idx) => {
    const result = convertEngineMsgToWAWithPagination(msg, to);
    payloads.push(...result.payloads);
    if (result.paginationStore) {
      paginationStores[idx] = result.paginationStore;
    }
  });

  return { payloads, paginationStores };
}

/**
 * Simple converter — just returns payloads (no pagination store).
 * Kept for backward compatibility with webhook handler.
 */
export function convertEngineMessagesToWA(messages: any[], to: string): WAApiPayload[] {
  return messages.flatMap((msg) => convertEngineMsgToWA(msg, to));
}

/**
 * Decode a WhatsApp user input that may be a side-button encoded row ID.
 *
 * "sb:<action>:<itemId>"  → "side-button:<action>:{\"id\":\"<itemId>\"}"
 * "__wa_next_N"           → pagination signal (handle separately)
 * other                   → return as-is
 */
/**
 * Search all array-valued context variables for an item whose id (or any field) matches itemId.
 * Returns the full item object if found, or null.
 */
function findItemInContext(contextVars: Record<string, any>, itemId: string): Record<string, any> | null {
  // Collect all candidate arrays from a value (handles plain array, {data:[]}, {key:[],...})
  function arraysFrom(val: any): any[][] {
    if (Array.isArray(val)) return [val];
    if (val && typeof val === "object") {
      const result: any[][] = [];
      for (const v of Object.values(val)) {
        if (Array.isArray(v)) result.push(v);
      }
      return result;
    }
    return [];
  }

  function flattenItem(item: any): Record<string, any> {
    const flat: Record<string, any> = {};
    Object.entries(item).forEach(([k, v]) => {
      if (v === null || (typeof v !== "object" && !Array.isArray(v))) flat[k] = v;
    });
    return flat;
  }

  // First pass: find by item.id field
  for (const val of Object.values(contextVars)) {
    for (const arr of arraysFrom(val)) {
      for (const item of arr) {
        if (item && typeof item === "object" && String(item.id) === itemId) {
          return flattenItem(item);
        }
      }
    }
  }

  // Second pass: index-based fallback (for items without an id field)
  // If itemId is a pure non-negative integer string, treat it as an array index
  const idx = parseInt(itemId, 10);
  if (!isNaN(idx) && idx >= 0 && String(idx) === itemId) {
    for (const val of Object.values(contextVars)) {
      for (const arr of arraysFrom(val)) {
        const item = arr[idx];
        if (item && typeof item === "object" && item.id === undefined) {
          // Only use index fallback when item has no id field (to avoid ambiguity)
          return flattenItem(item);
        }
      }
    }
  }

  return null;
}

export function decodeWAInput(input: string, contextVarsOrDataMap?: Record<string, any>): string {
  if (input.startsWith("sb:")) {
    // sb:<action>:<itemId>
    const withoutPrefix = input.slice(3);
    const colonIdx = withoutPrefix.indexOf(":");
    if (colonIdx === -1) return input; // malformed
    const action = withoutPrefix.slice(0, colonIdx);
    const itemId = withoutPrefix.slice(colonIdx + 1);
    // Try to find the full item in context variables (already stored in session)
    const fullItem = contextVarsOrDataMap ? findItemInContext(contextVarsOrDataMap, itemId) : null;
    const rowData = fullItem ? { id: itemId, ...fullItem } : { id: itemId };
    return `side-button:${action}:${JSON.stringify(rowData)}`;
  }
  return input;
}

/**
 * Returns true if the input is a pagination nav signal (__wa_next_N or __wa_prev_N).
 */
export function isWAPaginationInput(input: string): { isPagination: boolean; direction?: "next" | "prev"; page?: number } {
  if (input.startsWith("__wa_next_")) {
    return { isPagination: true, direction: "next", page: parseInt(input.replace("__wa_next_", ""), 10) };
  }
  if (input.startsWith("__wa_prev_")) {
    return { isPagination: true, direction: "prev", page: parseInt(input.replace("__wa_prev_", ""), 10) };
  }
  return { isPagination: false };
}
