export interface ClassificationResult {
  file: string;
  destination: string;
  reasoning: string;
  confidence: number;
  action: "MOVE" | "CREATE_AND_MOVE" | "UNCATEGORISED";
  newFolderName?: string | null;
}

export interface ClassificationResponse {
  classifications: ClassificationResult[];
  tokensUsed?: { input: number; output: number };
}

export interface FilePayload {
  filename: string;
  content: string | null;
  extension: string;
  sizeBytes: number;
  isBinary: boolean;
}

export interface LLMProvider {
  classify(
    files: FilePayload[],
    skillContent: string,
    indexContent: string
  ): Promise<ClassificationResponse>;
  testConnection(): Promise<boolean>;
}
