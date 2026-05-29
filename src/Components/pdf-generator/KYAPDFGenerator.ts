// Stub: KYAPDFGenerator — PDF generation is not available in the standalone studio.

export interface KYAResultsData {
  [key: string]: any;
}
export interface KYAAnswer {
  question: string;
  answer: any;
}
export interface KYAApproval {
  [key: string]: any;
}

export async function downloadKYAPDF(data: KYAResultsData): Promise<void> {
  console.warn("[KYAPDFGenerator] PDF download not available in standalone studio mode.");
}

export async function downloadApprovalSnippet(data: KYAApproval): Promise<void> {
  console.warn("[KYAPDFGenerator] Approval PDF not available in standalone studio mode.");
}
