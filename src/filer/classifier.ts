import { App, TFile, TFolder, TAbstractFile } from "obsidian";
import { VaultFilerSettings } from "../settings";
import {
  LLMProvider,
  FilePayload,
  ClassificationResult,
} from "../llm/types";
import { AnthropicProvider } from "../llm/anthropic";
import { OllamaProvider } from "../llm/ollama";
import { extractPdfText } from "./pdf-reader";

const TEXT_EXTENSIONS = new Set([
  "md", "txt", "csv", "json", "yaml", "yml", "xml", "html", "htm",
  "css", "js", "ts", "py", "sh", "bat", "ini", "toml", "cfg", "log",
  "sql", "r", "tex", "bib",
]);

const MAX_CONTENT_CHARS = 8000;

export interface ClassifyResult {
  results: ClassificationResult[];
  fileMap: Map<string, TFile>;
}

export class Classifier {
  constructor(
    private app: App,
    private settings: VaultFilerSettings
  ) {}

  async classifyInbox(): Promise<ClassifyResult> {
    // Step 1: Read reference files
    const skillFile = this.app.vault.getAbstractFileByPath(
      this.settings.skillFilePath
    );
    if (!(skillFile instanceof TFile)) {
      throw new Error(
        `SKILL.md not found at: ${this.settings.skillFilePath}. Check your Vault Filer settings.`
      );
    }

    const indexFile = this.app.vault.getAbstractFileByPath(
      this.settings.indexStructurePath
    );
    if (!(indexFile instanceof TFile)) {
      throw new Error(
        `Index Structure not found at: ${this.settings.indexStructurePath}. Check your Vault Filer settings.`
      );
    }

    const skillContent = await this.app.vault.read(skillFile);
    const indexContent = await this.app.vault.read(indexFile);

    // Step 2: Discover files in inbox
    const inboxFolder = this.app.vault.getAbstractFileByPath(
      this.settings.inboxFolder
    );
    if (!(inboxFolder instanceof TFolder)) {
      throw new Error(
        `Inbox folder not found: ${this.settings.inboxFolder}. Check your Vault Filer settings.`
      );
    }

    const files = this.collectFiles(inboxFolder);
    if (files.length === 0) {
      return { results: [], fileMap: new Map() };
    }

    // Step 3: Build payloads
    const fileMap = new Map<string, TFile>();
    const payloads: FilePayload[] = [];

    for (const file of files) {
      fileMap.set(file.name, file);
      const payload = await this.buildPayload(file);
      payloads.push(payload);
    }

    // Step 4: Batch and send to LLM
    const provider = this.createProvider();
    const batches = this.createBatches(payloads);
    const allResults: ClassificationResult[] = [];

    // Process batches with concurrency limit
    const concurrency = this.settings.maxConcurrentRequests;
    for (let i = 0; i < batches.length; i += concurrency) {
      const chunk = batches.slice(i, i + concurrency);
      const promises = chunk.map((batch) =>
        provider.classify(batch, skillContent, indexContent)
      );
      const responses = await Promise.all(promises);
      for (const resp of responses) {
        allResults.push(...resp.classifications);
      }
    }

    // Step 5: Apply confidence threshold
    for (const result of allResults) {
      if (result.confidence < this.settings.confidenceThreshold) {
        const originalDest = result.destination;
        result.destination = this.settings.unfiledFolder;
        result.action = "UNCATEGORISED";
        result.reasoning = `Low confidence (${Math.round(result.confidence * 100)}%). Original suggestion: ${originalDest}. ${result.reasoning}`;
      }
    }

    return { results: allResults, fileMap };
  }

  private collectFiles(folder: TFolder): TFile[] {
    const files: TFile[] = [];
    this.walkFolder(folder, files);
    return files;
  }

  private walkFolder(folder: TFolder, collected: TFile[]): void {
    // Check for zIgnore.md — skip this entire subtree
    const hasZIgnore = folder.children.some(
      (child) => child instanceof TFile && child.name === "zIgnore.md"
    );
    if (hasZIgnore) return;

    for (const child of folder.children) {
      if (child instanceof TFile) {
        collected.push(child);
      } else if (child instanceof TFolder) {
        this.walkFolder(child, collected);
      }
    }
  }

  private async buildPayload(file: TFile): Promise<FilePayload> {
    const ext = file.extension.toLowerCase();
    const base: Omit<FilePayload, "content" | "isBinary"> = {
      filename: file.name,
      extension: ext,
      sizeBytes: file.stat.size,
    };

    // Text files
    if (TEXT_EXTENSIONS.has(ext)) {
      let content = await this.app.vault.read(file);
      if (content.length > MAX_CONTENT_CHARS) {
        content = content.slice(0, MAX_CONTENT_CHARS) + "\n[TRUNCATED]";
      }
      return { ...base, content, isBinary: false };
    }

    // PDF files — attempt text extraction
    if (ext === "pdf") {
      try {
        const buffer = await this.app.vault.readBinary(file);
        const text = await extractPdfText(buffer);
        if (text) {
          const truncated =
            text.length > MAX_CONTENT_CHARS
              ? text.slice(0, MAX_CONTENT_CHARS) + "\n[TRUNCATED]"
              : text;
          return { ...base, content: truncated, isBinary: false };
        }
      } catch {
        // Fall through to binary classification
      }
      return { ...base, content: null, isBinary: true };
    }

    // All other binary files
    return { ...base, content: null, isBinary: true };
  }

  private createBatches(payloads: FilePayload[]): FilePayload[][] {
    const MAX_BATCH_TOKENS = 80000;
    const batches: FilePayload[][] = [];
    let currentBatch: FilePayload[] = [];
    let currentTokens = 0;

    for (const payload of payloads) {
      const estimatedTokens =
        ((payload.content?.length ?? 0) / 4) + 200;

      if (
        currentBatch.length > 0 &&
        currentTokens + estimatedTokens > MAX_BATCH_TOKENS
      ) {
        batches.push(currentBatch);
        currentBatch = [];
        currentTokens = 0;
      }

      currentBatch.push(payload);
      currentTokens += estimatedTokens;
    }

    if (currentBatch.length > 0) {
      batches.push(currentBatch);
    }

    return batches;
  }

  private createProvider(): LLMProvider {
    if (this.settings.llmProvider === "anthropic") {
      if (!this.settings.anthropicApiKey) {
        throw new Error("Anthropic API key not set. Check your Vault Filer settings.");
      }
      return new AnthropicProvider(this.settings);
    }

    if (!this.settings.ollamaModel) {
      throw new Error("No Ollama model selected. Check your Vault Filer settings.");
    }
    return new OllamaProvider(this.settings);
  }
}
